import assert from 'node:assert/strict'
import { Timestamp, type Firestore } from 'firebase-admin/firestore'
import { purgeExpiredFaces } from '../../server/face/face-store.ts'
import { illustration } from './fixtures.ts'

export async function verifyFaces(base:string, db:Firestore, a:string, b:string, teacher:string, uid:string) {
  const profile=db.doc('personalFaceProfiles/'+uid)
  async function call(token:string,method:string,status:number,body?:FormData,compare=false,id?:string) {
    const response=await fetch(base+'/api/me/face'+(compare?'/compare':''),{method,body,headers:{
      Authorization:'Bearer '+token,...(id && {'If-Match':'"'+id+'"'})}})
    assert.equal(response.status,status)
    const json=await response.json() as {data?:{profileId?:string;registered?:boolean;matched?:boolean};error?:{code:string}}
    assert(!/embedding|photoBytes/.test(JSON.stringify(json)))
    return json
  }
  async function upload(register:boolean, variant:'a'|'a-shift'|'blank'='a') {
    const form=new FormData()
    form.set('photo',new Blob([new Uint8Array(await illustration(variant))],{type:'image/png'}),'capture.png')
    if(register){form.set('consent','true');form.set('consentVersion','2')}
    return form
  }
  await call(teacher,'GET',403)
  await call(b,'POST',400,await upload(false))
  const oversized=await upload(true)
  oversized.set('photo',new Blob([new Uint8Array(2108000)]),'large.jpg')
  await call(b,'POST',413,oversized)
  await call(a,'POST',422,await upload(false),true)
  assert.equal((await call(a,'POST',422,await upload(true,'blank'))).error?.code,'FACE_MISSING')
  const first=(await call(a,'POST',200,await upload(true))).data!.profileId!
  assert((await call(a,'GET',200)).data?.registered)
  assert.equal((await call(b,'GET',200)).data?.registered,false)
  await call(b,'DELETE',409,undefined,false,first)
  assert.equal((await profile.get()).get('photoBytes'),undefined)
  assert((await call(a,'POST',200,await upload(false,'a-shift'),true)).data?.matched)
  const vector=(await profile.get()).get('embedding') as number[]
  await profile.update({embedding:vector.map(x=>-x)})
  assert.equal((await call(a,'POST',422,await upload(false),true)).error?.code,'FACE_MISMATCH')
  const second=(await call(a,'POST',200,await upload(true))).data!.profileId!
  await call(a,'DELETE',409,undefined,false,first)
  await call(a,'DELETE',200,undefined,false,second)
  assert(!(await profile.get()).exists)
  await call(a,'POST',200,await upload(true))
  await profile.update({expiresAt:Timestamp.fromMillis(1)})
  assert.equal((await call(a,'GET',200)).data?.registered,false)
  await purgeExpiredFaces(db)
  assert(!(await profile.get()).exists)
  console.log('Personal face API OK: immediate registration, isolation, replacement, comparison, deletion and expiry')
}
