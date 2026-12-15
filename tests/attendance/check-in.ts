import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mock } from 'node:test'
import { Timestamp, type Firestore, type Transaction } from 'firebase-admin/firestore'
import { extractPhoto, modelVersion, preprocessingVersion } from '../../server/face/face-input.ts'
import { faceRefs } from '../../server/face/face-store.ts'
import { closeDueSessions, finalizeSession } from '../../server/attendance/finalize.ts'
import { illustration } from '../face/fixtures.ts'

type Challenge = {challengeId:string; nonce:string}
type Reply = Challenge & {resultCode:string; status:string; requestId:string; code:string}
export async function verifyCheckIn(base:string,db:Firestore,student:{uid:string;token:string},teacherUid:string, teacherToken:string, outsiderToken:string) {
  const {uid,token} = student
  const course = db.collection('courses').doc('stage7')
  const member = course.collection('members').doc(uid)
  const profile = faceRefs(course,uid).profile
  const bytes = await illustration('a')
  const {embedding} = await extractPhoto(bytes)
  const stamp = (offset:number) => Timestamp.fromMillis(Date.now()+offset)
  await course.set({status:'active',teacherUid,title:'인증 테스트'})
  await member.set({status:'active',studentUid:uid,periodId:'p'})
  await member.collection('periods').doc('p').set({startedAt:stamp(-120000)})
  await profile.set({embedding,modelVersion,preprocessingVersion,profileId:'face1',periodId:'p',dimension:128,
    courseId:course.id,studentUid:uid,expiresAt:stamp(1000000)})
  async function session(id:string) {
    const s = course.collection('sessions').doc(id)
    await s.set({number:1,status:'open',version:2,startsAt:stamp(-100000),lateAt:stamp(-1000),endsAt:stamp(600000),
      latitude:0,longitude:0,maxAccuracyM:30,radiusM:50,openJobId:'job',finalizeState:'none'})
    await s.collection('roster').doc(uid).set({studentUid:uid,periodId:'p',openJobId:'job'})
    return s
  }
  let s = await session('first')
  const path = () => base+'/api/'+s.path
  async function call(action:string,method:string,key:string = randomUUID(),body?:FormData) {
    const response = await fetch(path()+'/'+action,{method,body,headers:{Authorization:'Bearer '+token,'Idempotency-Key':key}})
    const json = await response.json() as {data?:Reply;error?:Reply}
    return {http:response.status,data:json.data ?? json.error!}
  }
  async function issue() {
    const r = await call('challenges','POST')
    assert.equal(r.http,201,r.data.code)
    return r.data
  }
  const form = (ch:Challenge,latitude=0) => {
    const metadata = {challengeId:ch.challengeId,nonce:ch.nonce,location:{latitude,longitude:0,accuracyM:3,measuredAt:Date.now()}}
    const f = new FormData()
    f.set('photo',new Blob([new Uint8Array(bytes)]),'camera.png')
    f.set('metadata',JSON.stringify(metadata))
    return f
  }
  const record = () => s.collection('attendance').doc(uid)
  const submit = (body:FormData,key:string = randomUUID()) => call('check-ins','POST',key,body)
  const locationKey = randomUUID(), outside = form(await issue(),1)
  assert.equal((await submit(outside,locationKey)).data.code,'OUT_OF_RANGE')
  assert.equal((await submit(outside,locationKey)).data.code,'OUT_OF_RANGE')
  assert.equal((await call('attempts/me','GET',locationKey)).data.resultCode,'OUT_OF_RANGE')
  assert.equal((await record().get()).exists,false)
  const first = await issue(), second = await issue()
  const key = randomUUID(), payload = form(first)
  const same = await Promise.all([submit(payload,key),submit(payload,key)])
  assert(same.every(r => r.http === 201 && r.data.status === 'late'))
  assert.equal(same[0].data.requestId,same[1].data.requestId)
  assert.equal((await submit(form(second))).data.code,'DUPLICATE')
  assert.equal((await submit(form(second),key)).data.code,'KEY_REUSED')
  const editUrl = path()+'/attendance/'+uid+'/corrections'
  const correctionKey=randomUUID()
  const patch={status:'excused',expectedVersion:1,reason:'수업 담당자 확인'}
  function correct(auth:string,body:object,k:string=randomUUID()) {
    return fetch(editUrl,{method:'POST',headers:{Authorization:'Bearer '+auth,'Idempotency-Key':k,'Content-Type':'application/json'},body:JSON.stringify(body)})
  }
  for (const auth of [token,outsiderToken]) {
    assert.equal((await correct(auth,patch)).status,403)
    assert.equal((await fetch(editUrl,{headers:{Authorization:'Bearer '+auth}})).status,403)
  }
  assert.equal((await correct(teacherToken,{...patch,reason:' '})).status,400)
  const runTx=db.runTransaction.bind(db)
  const auditFailure=mock.method(db,'runTransaction',async (cb:(tx:Transaction)=>Promise<{eventId?:string}>) =>
    runTx(async tx => { const result=await cb(tx); if(result?.eventId) throw new Error('commit failed'); return result }))
  try { assert.equal((await correct(teacherToken,patch)).status,503) } finally { auditFailure.mock.restore() }
  const auditQuery=db.collection('auditLogs').where('recordPath','==',record().path)
  assert.equal((await auditQuery.get()).size,0)
  assert.equal((await record().get()).get('version'),1)
  const response=await correct(teacherToken,patch,correctionKey)
  assert.equal(response.status,200)
  assert.equal((await correct(teacherToken,patch,correctionKey)).status,200)
  assert.equal((await correct(teacherToken,{...patch,reason:'다른 사유'},correctionKey)).status,409)
  assert.equal((await auditQuery.get()).size,1)
  const log=(await auditQuery.get()).docs[0]
  assert.equal(log.get('actorUid'),teacherUid)
  assert.equal(log.get('before').status,'late')
  assert.equal(log.get('after').status,'excused')
  assert.equal(log.get('requestId'),log.id)
  assert(log.get('createdAt'))
  const history=await fetch(base+'/api/me/history',{headers:{Authorization:'Bearer '+token}})
  assert.equal(history.status,200)
  const safe=await history.json() as {data:{items:Record<string,unknown>[]}}
  assert.deepEqual(Object.keys(safe.data.items[0]).sort(),['archived','cancelled','corrected','courseId','number','sessionId','status','title','updatedAt','version'].sort())
  assert.equal((await submit(payload,key)).data.status,'late')
  assert.equal((await call('attendance/me','GET')).data.status,'excused')
  assert.equal((await s.collection('attendance').get()).size,1)
  await s.update({endsAt:stamp(-1)})
  // Span multiple pages, including a student whose original period ended early.
  const batch = db.batch()
  for (let i=0;i<43;i++) {
    const id='row'+i
    batch.set(s.collection('roster').doc(id),{studentUid:id,periodId:'original',openJobId:'job'})
    batch.set(course.collection('members').doc(id).collection('periods').doc('original'),
      {startedAt:stamp(-10000),...(i===0 && {endedAt:stamp(-5000)})})
  }
  await batch.commit()
  const run = db.runTransaction.bind(db)
  const stop = mock.method(db,'runTransaction',async (cb:(tx:Transaction)=>Promise<unknown>) => {
    const value = await run(cb)
    if (value === false) throw new Error('worker stopped after committed page')
    return value
  })
  try { await assert.rejects(closeDueSessions(db),/worker stopped/) } finally { stop.mock.restore() }
  assert.equal((await s.get()).get('finalizeState'),'running')
  assert((await s.get()).get('finalizeCursor'))
  await closeDueSessions(db)
  await finalizeSession(s)
  assert.equal((await s.get()).get('finalizeState'),'done')
  assert.equal((await s.collection('attendance').where('status','==','absent').get()).size,42)
  assert.equal((await record().get()).get('status'),'excused')
  const decisions=await Promise.all(['present','absent'].map(status => correct(teacherToken,{...patch,status,expectedVersion:2})))
  assert.deepEqual(decisions.map(r=>r.status).sort(),[200,409])
  assert.equal((await auditQuery.get()).size,2)
  await s.update({status:'cancelled'})
  assert.equal((await correct(teacherToken,{...patch,expectedVersion:3})).status,409)

  // Interleave real emulator operations immediately after preflight or before commit.
  // No test hooks or substitute face engine are exposed by the application.
  type Checked = {embedding?:number[];result?:{http:number}}
  const original = db.runTransaction.bind(db)
  async function interleave(mode:'close'|'replace'|'storage') {
    s = await session(mode)
    const ch = await issue(), data = form(ch), k = randomUUID()
    let triggered = false
    const hook = mock.method(db,'runTransaction',async (cb:(tx:Transaction)=>Promise<Checked>) => {
      const result = await original(async tx => {
        const value = await cb(tx)
        if (!triggered && mode === 'storage' && value?.result?.http === 201) {
          triggered = true
          throw new Error('simulated commit failure')
        }
        return value
      })
      if (!triggered && result?.embedding) {
        if (mode === 'close') {
          triggered = true
          await s.update({endsAt:stamp(-1)})
          await closeDueSessions(db)
        } else if (mode === 'replace') {
          triggered = true
          await profile.update({profileId:randomUUID()})
        }
      }
      return result
    })
    let reply
    try { reply = await submit(data,k) } finally { hook.mock.restore() }
    assert(triggered)
    if (mode === 'storage') {
      assert.equal(reply.http,503)
      assert.equal((await record().get()).exists,false)
      assert.equal((await call('attempts/me','GET',k)).http,404)
      assert(!(await db.collection('attendanceChallenges').doc(ch.challengeId).get()).get('consumedAt'))
      assert.equal((await submit(data,k)).http,201)
    } else if (mode === 'close') {
      assert.equal(reply.http,409)
      assert.equal((await record().get()).get('status'),'absent')
    } else {
      assert.equal(reply.data.code,'VERSION_CONFLICT')
      assert.equal((await record().get()).exists,false)
    }
  }
  s = await session('parallel')
  const contenders = [form(await issue()),form(await issue())]
  const replies = await Promise.all(contenders.map(f => submit(f)))
  assert.deepEqual(replies.map(r => r.http).sort(),[201,409])
  assert.equal((await s.collection('attendance').get()).size,1)
  s = await session('expiry')
  const expired = await issue()
  await db.collection('attendanceChallenges').doc(expired.challengeId).update({expiresAt:stamp(-1)})
  assert.equal((await submit(form(expired))).data.code,'CHALLENGE_EXPIRED')
  const revoked = await issue()
  await member.update({status:'inactive'})
  assert.equal((await submit(form(revoked))).data.code,'NOT_ENROLLED')
  await member.update({status:'active'})
  assert.equal((await record().get()).exists,false)
  await interleave('replace')
  await interleave('storage')
  await interleave('close')
  console.log('Check-in OK: real inference, idempotency, recovery, rollback, face replacement, paged close and races')
}
