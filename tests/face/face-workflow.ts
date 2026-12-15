import assert from 'node:assert/strict'
import { illustration } from './fixtures.ts'
import { Timestamp, type Firestore } from 'firebase-admin/firestore'
import { faceRefs, purgeExpiredFaces } from '../../server/face/face-store.ts'

export async function verifyFaces(base:string, db:Firestore, a:string, b:string, teacher:string, other:string, uid:string) {
  const course = db.doc('courses/c1')
  await course.collection('members').doc(uid).update({ periodId:'p',displayName:'학생',studentNo:'20260001' })
  const refs = faceRefs(course,uid)
  async function call(token:string, method:string, path:string, status:number, body?:string | FormData) {
    const res = await fetch(base + '/api/courses/c1/face/' + path, {method,body,headers:{
      Authorization:'Bearer ' + token,...(typeof body === 'string' && {'Content-Type':'application/json'}),
    }})
    assert.equal(res.status,status,method + ' ' + path + ' got ' + res.status)
    if (res.headers.get('Content-Type') === 'image/jpeg') {
      assert((await res.arrayBuffer()).byteLength > 0)
      return {}
    }
    type Result = { enrollmentId?:string; profileId?:string; items?:unknown[]; code?:string }
    const json = await res.json() as { data: Result; error: Result }
    assert(!/embedding|photoBytes/.test(JSON.stringify(json)))
    return json.data ?? json.error
  }
  async function upload(enroll:boolean, variant:'a'|'a-shift'|'blank' = 'a') {
    const form = new FormData()
    form.set('photo',new Blob([new Uint8Array(await illustration(variant))],{type:'image/png'}),'capture.png')
    if (enroll) { form.set('consent','true'); form.set('consentVersion','1') }
    return form
  }
  const decide = (id:string, decision:string, checked:boolean, code:number) =>
    call(teacher,'POST','enrollments/' + id + '/decision',code,JSON.stringify({decision,inPersonChecked:checked}))
  const forged = await upload(true)
  forged.set('similarity','1')
  await call(b,'POST','enrollments',400,forged)
  const noConsent = await upload(true)
  noConsent.set('consent','false')
  await call(b,'POST','enrollments',400,noConsent)
  const oversized = await upload(true)
  oversized.set('photo',new Blob([new Uint8Array(2108000)]),'large.jpg')
  assert.equal((await call(b,'POST','enrollments',413,oversized)).code,'FILE_TOO_LARGE')
  const own = await call(b,'POST','enrollments',200,await upload(true))
  await call(b,'DELETE','enrollments/' + own.enrollmentId,200)
  for (let i = 0; i < 6; i++) await call(b,'POST','enrollments',400,noConsent)
  await call(b,'POST','enrollments',429,noConsent)
  assert.equal((await call(a,'POST','compare',422,await upload(false))).code,'FACE_UNAPPROVED')
  assert.equal((await call(a,'POST','enrollments',422,await upload(true,'blank'))).code,'FACE_MISSING')
  const { enrollmentId:id } = await call(a,'POST','enrollments',200,await upload(true))
  await call(a,'POST','enrollments',409,await upload(true))
  await call(a,'POST','compare',422,await upload(false))
  for (const token of [a,b,other]) await call(token,'GET','enrollments/' + id + '/photo',403)
  await call(b,'DELETE','enrollments/' + id,404)
  assert.equal((await call(b,'GET','me',200)).enrollmentId,null)
  assert.equal((await call(teacher,'GET','enrollments',200)).items?.length,1)
  await call(teacher,'GET','enrollments/' + id + '/photo',200)
  await decide(id!,'approve',false,400)
  await decide(id!,'approve',true,200)
  assert.equal((await refs.candidate.get()).exists,false)
  assert.equal((await refs.profile.get()).get('photoBytes'),undefined)
  assert.deepEqual(await call(a,'POST','compare',200,await upload(false,'a-shift')), { matched:true })
  const p = await refs.profile.get()
  const vector = p.get('embedding') as number[]
  await refs.profile.update({embedding:vector.map(x => -x)})
  assert.equal((await call(a,'POST','compare',422,await upload(false))).code,'FACE_MISMATCH')
  await refs.profile.update({embedding:vector})
  const old = (await call(a,'GET','me',200)).profileId
  await call(b,'DELETE','profiles/' + old,404)
  const replacement = await call(a,'POST','enrollments',200,await upload(true))
  assert.equal((await call(a,'GET','me',200)).profileId,old)
  await decide(replacement.enrollmentId!,'reject',false,200)
  assert.equal((await refs.profile.get()).get('profileId'),old)
  const next = await call(a,'POST','enrollments',200,await upload(true))
  await decide(next.enrollmentId!,'approve',true,200)
  await call(a,'DELETE','profiles/' + old,404)
  const current = (await call(a,'GET','me',200)).profileId
  await call(a,'DELETE','profiles/' + current,200)
  const expiring = await call(a,'POST','enrollments',200,await upload(true))
  await refs.candidate.update({expiresAt:Timestamp.fromMillis(1)})
  await call(teacher,'GET','enrollments/' + expiring.enrollmentId + '/photo',404)
  await purgeExpiredFaces(db)
  assert.equal((await refs.candidate.get()).exists,false)
  console.log('Face API OK: enrollment, isolation, in-person approval, real inference, replacement, deletion, expiry')
}
