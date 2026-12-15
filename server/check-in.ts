import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import { Timestamp, type DocumentReference, type Firestore, type Transaction } from 'firebase-admin/firestore'
import { ApiFailure, forbidden, invalid } from './accounts.ts'
import { only, now, sessionFrom } from './courses.ts'
import { evaluateLocation } from './location.ts'
import { cosine } from './face.ts'
import { faceRefs } from './face-store.ts'
import { extractPhoto, modelVersion, preprocessingVersion, readMultipart, threshold, withFaceSlot } from './face-input.ts'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const day = 86400000
const hash = (s:string) => createHash('sha256').update(s).digest('hex')
type Outcome = { resultCode:string; http:number; message:string; status?:string; attendanceVersion?:number }
const reject = (resultCode:string,http:number,message:string):Outcome => ({resultCode,http,message})
function unwrap(result:Outcome, requestId:string) {
  if (result.http >= 400) throw new ApiFailure(result.http,result.resultCode,result.message,requestId)
  return { ...result,requestId }
}
function requestId(session:DocumentReference,uid:string,key:unknown) {
  if (typeof key !== 'string' || !uuid.test(key)) throw invalid()
  return hash(JSON.stringify([uid,'check-ins',session.path,key]))
}

async function context(tx:Transaction,s:DocumentReference,uid:string) {
  const c = s.parent.parent!
  const [course,session,member,row,profile,record] = await tx.getAll(c,s,c.collection('members').doc(uid),
    s.collection('roster').doc(uid),faceRefs(c,uid).profile,s.collection('attendance').doc(uid))
  return { course,session,member,row,profile,record }
}
type Context = Awaited<ReturnType<typeof context>>
function eligible(x:Context,uid:string,t:number) {
  const {course,member,row,session,record,profile} = x
  if (course.get('status') !== 'active' || member.get('status') !== 'active' || member.get('studentUid') !== uid ||
      row.get('studentUid') !== uid || !row.get('periodId') || row.get('periodId') !== member.get('periodId') ||
      !row.get('openJobId') || row.get('openJobId') !== session.get('openJobId')) {
    return reject('NOT_ENROLLED',403,'이 회차 개설 당시의 수강 자격을 확인하세요.')
  }
  if (record.exists) return reject('DUPLICATE',409,'이미 확정된 출석 기록이 있습니다. 결과를 확인하세요.')
  if (session.get('status') !== 'open') return reject('SESSION_NOT_OPEN',409,'진행 중인 회차에서만 인증할 수 있습니다.')
  if (t < session.get('startsAt').toMillis()) return reject('NOT_STARTED',409,'아직 인증 시작 전입니다.')
  if (t >= session.get('endsAt').toMillis()) return reject('WINDOW_ENDED',409,'인증 시간이 종료됐습니다.')
  if (!profile.exists || profile.get('courseId') !== course.id || profile.get('studentUid') !== uid ||
      profile.get('periodId') !== member.get('periodId') || profile.get('expiresAt').toMillis() <= Math.max(t,Date.now()) ||
      profile.get('modelVersion') !== modelVersion || profile.get('preprocessingVersion') !== preprocessingVersion ||
      profile.get('dimension') !== 128) return reject('FACE_UNAPPROVED',422,'담당 교수의 기준 얼굴 승인이 필요합니다.')
}

export async function issueChallenge(s:DocumentReference,uid:string) {
  const id = randomUUID(), nonce = randomBytes(32).toString('base64url')
  return s.firestore.runTransaction(async tx => {
    const x = await context(tx,s,uid)
    const t = Date.now()
    const failure = eligible(x,uid,t)
    if (failure) throw new ApiFailure(failure.http,failure.resultCode,failure.message)
    const window = x.row.get('challengeWindow') ?? 0
    const count = t-window < 60000 ? x.row.get('challengeCount') ?? 0 : 0
    if (count >= 5) throw new ApiFailure(429,'RATE_LIMITED','1분에 다섯 번까지 인증할 수 있습니다. 잠시 후 시도하세요.')
    const expires = Math.min(t+60000,x.session.get('endsAt').toMillis())
    tx.update(x.row.ref,{ challengeWindow:count ? window : t, challengeCount:count+1 })
    tx.create(s.firestore.collection('attendanceChallenges').doc(id),{
      studentUid:uid, sessionPath:s.path, sessionVersion:x.session.get('version'), periodId:x.row.get('periodId'),
      profileId:x.profile.get('profileId'), nonceHash:hash(nonce), issuedAt:Timestamp.fromMillis(t),
      expiresAt:Timestamp.fromMillis(expires), purgeAt:Timestamp.fromMillis(expires+day),
    })
    return {challengeId:id,nonce,expiresAt:new Date(expires).toISOString()}
  })
}

async function submission(req:IncomingMessage) {
  const {fields,received} = await readMultipart(req)
  const raw = fields.get('metadata'), photo = fields.get('photo')
  if ([...fields.keys()].length !== 2 || typeof raw !== 'string' || !(photo instanceof File) || raw.length > 4096) throw invalid()
  let m
  try { m = JSON.parse(raw) } catch { throw invalid() }
  if (!m || typeof m !== 'object' || !m.location || typeof m.location !== 'object') throw invalid()
  only(m,['challengeId','nonce','location'])
  only(m.location,['latitude','longitude','accuracyM','measuredAt'])
  if (typeof m.challengeId !== 'string' || !uuid.test(m.challengeId) || typeof m.nonce !== 'string' ||
      !/^[\w-]{43}$/.test(m.nonce)) throw invalid()
  const {latitude,longitude,accuracyM,measuredAt} = m.location
  if (![latitude,longitude,accuracyM,measuredAt].every(v => typeof v === 'number' && Number.isFinite(v))) throw invalid()
  const location = {latitude,longitude,accuracy:accuracyM,timestamp:measuredAt}
  const bytes = Buffer.from(await photo.arrayBuffer())
  const digest = createHash('sha256').update(JSON.stringify([m.challengeId,m.nonce,location])).update(bytes).digest()
  return {id:m.challengeId as string,nonce:m.nonce as string,location,bytes,digest,received}
}
const macKeys = new WeakMap<Firestore, Promise<Buffer>>()
function serverKey(db:Firestore) {
  let key = macKeys.get(db)
  if (!key) {
    const ref = db.doc('serverSecrets/checkInMac')
    const fresh = randomBytes(32)
    key = db.runTransaction(async tx => {
      const stored = await tx.get(ref)
      if (stored.exists) return Buffer.from(stored.get('key'))
      tx.create(ref,{key:fresh})
      return fresh
    }).catch(e => { macKeys.delete(db); throw e })
    macKeys.set(db,key)
  }
  return key
}
const locationMessages:Record<string,string> = {
  OUT_OF_RANGE:'지정 장소에서 다시 측정하세요.', LOCATION_STALE:'위치를 다시 측정하세요.',
  LOCATION_INACCURATE:'위치 정확도가 부족합니다. 다시 측정하세요.', INVALID_LOCATION:'위치 측정값을 확인하세요.',
}

export async function checkIn(req:IncomingMessage,s:DocumentReference,uid:string) {
  const id = requestId(s,uid,req.headers['idempotency-key'])
  const input = await submission(req)
  const db = s.firestore
  const attempt = db.collection('attendanceAttempts').doc(id)
  const challenge = db.collection('attendanceChallenges').doc(input.id)
  const payloadMac = createHmac('sha256',await serverKey(db)).update(input.digest).digest('hex')
  const t = input.received
  async function inspect(tx:Transaction, inference?:Outcome) {
    const [prior,ch] = await tx.getAll(attempt,challenge)
    if (prior.exists) {
      if (prior.get('expiresAt').toMillis() <= Date.now() || prior.get('payloadMac') !== payloadMac) {
        throw new ApiFailure(409,'KEY_REUSED','이미 사용된 요청 키입니다.')
      }
      return {result:prior.get('result') as Outcome}
    }
    if (ch.get('studentUid') !== uid || ch.get('sessionPath') !== s.path || ch.get('nonceHash') !== hash(input.nonce)) throw forbidden()
    if (ch.get('consumedAt')) throw new ApiFailure(409,'CHALLENGE_USED','이미 처리된 인증 요청입니다.')
    const x = await context(tx,s,uid)
    let result = eligible(x,uid,t)
    if (!result && (t < ch.get('issuedAt').toMillis() || t >= ch.get('expiresAt').toMillis())) {
      result = reject('CHALLENGE_EXPIRED',410,'인증 요청이 만료됐습니다. 새로 촬영하세요.')
    }
    if (!result && (ch.get('sessionVersion') !== x.session.get('version') || ch.get('periodId') !== x.row.get('periodId') ||
        ch.get('profileId') !== x.profile.get('profileId'))) result = reject('VERSION_CONFLICT',409,'인증 기준이 변경됐습니다. 다시 촬영하세요.')
    if (!result) {
      const location = evaluateLocation(sessionFrom(x.session),input.location,t)
      if (location.code !== 'OK') result = reject(location.code,422,locationMessages[location.code] ?? '위치와 시간을 확인하세요.')
      else if (!inference) return {embedding:x.profile.get('embedding') as number[]}
      else if (inference.http !== 201) result = inference
      else {
        result = {...inference,status:location.timeStatus,attendanceVersion:1}
        tx.create(x.record.ref,{ studentUid:uid,status:location.timeStatus,source:'auto',version:1,
          decidedAt:Timestamp.fromMillis(t),committedAt:now(),verification:{face:true,location:true,time:true} })
      }
    }
    tx.update(challenge,{consumedAt:now(),requestId:id})
    tx.create(attempt,{studentUid:uid,sessionPath:s.path,challengeId:input.id,payloadMac,
      receivedAt:Timestamp.fromMillis(t),committedAt:now(),expiresAt:Timestamp.fromMillis(Date.now()+day),result})
    return {result}
  }
  const pre = await db.runTransaction(tx => inspect(tx))
  if (pre.result) return unwrap(pre.result,id)
  let inference:Outcome
  try {
    const face = await withFaceSlot(uid,() => extractPhoto(input.bytes))
    inference = cosine(Float32Array.from(pre.embedding!),Float32Array.from(face.embedding)) >= threshold
      ? {http:201,resultCode:'OK',message:'출석이 확정됐습니다.'} : reject('FACE_MISMATCH',422,'승인 얼굴과 일치하지 않습니다. 다시 촬영하세요.')
  } catch (e) {
    if (!(e instanceof ApiFailure) || e.status >= 500 || e.status === 429) throw e
    inference = reject(e.code,e.status,e.message)
  }
  const final = await db.runTransaction(tx => inspect(tx,inference))
  return unwrap(final.result!,id)
}

export async function myAttempt(s:DocumentReference,uid:string,key:unknown) {
  const id = requestId(s,uid,key)
  const doc = await s.firestore.collection('attendanceAttempts').doc(id).get()
  if (!doc.exists || doc.get('expiresAt').toMillis() <= Date.now()) throw new ApiFailure(404,'ATTEMPT_UNKNOWN','아직 확정된 요청 결과가 없습니다.')
  return {...doc.get('result'),requestId:id}
}
export async function myAttendance(s:DocumentReference,uid:string) {
  const [session,row,member,record] = await s.firestore.getAll(s,s.collection('roster').doc(uid),
    s.parent.parent!.collection('members').doc(uid),s.collection('attendance').doc(uid))
  if (!session.exists || (row.get('studentUid') !== uid && member.get('studentUid') !== uid && record.get('studentUid') !== uid)) throw forbidden()
  if (!record.exists || record.get('studentUid') !== uid) return null
  return {status:record.get('status'),version:record.get('version') ?? 1,cancelled:session.get('status') === 'cancelled'}
}
