import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import { Timestamp, type DocumentReference, type Firestore, type Transaction } from 'firebase-admin/firestore'
import { ApiFailure, forbidden, invalid } from '../auth/accounts.ts'
import { only, now } from '../courses/courses.ts'
import type { Account } from '../../shared/account.ts'
import { AttendanceWorkflow } from './attendance-workflow.ts'
import { checkEligibility, reject, type Outcome } from './check-in-rules.ts'
import { autoAttendancePolicy, decideAttendance } from './attendance-policy.ts'
import { faceVerifier } from '../face/face-verifier.ts'
import { faceRefs } from '../face/face-store.ts'
import { readMultipart, withFaceSlot } from '../face/face-input.ts'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const day = 86400000
const hash = (s:string) => createHash('sha256').update(s).digest('hex')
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
export async function issueChallenge(s:DocumentReference,uid:string) {
  const id = randomUUID(), nonce = randomBytes(32).toString('base64url')
  return s.firestore.runTransaction(async tx => {
    const x = await context(tx,s,uid)
    const t = Date.now()
    const failure = checkEligibility({...x,uid,t})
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
async function checkInInput(req:IncomingMessage,s:DocumentReference,uid:string) {
  const id = requestId(s,uid,req.headers['idempotency-key'])
  const submitted = await submission(req)
  const db = s.firestore
  return {...submitted, requestId:id, attempt:db.collection('attendanceAttempts').doc(id),
    challenge:db.collection('attendanceChallenges').doc(submitted.id),
    payloadMac:createHmac('sha256',await serverKey(db)).update(submitted.digest).digest('hex')}
}
type CheckInInput = Awaited<ReturnType<typeof checkInInput>>
type Preflight = {result:Outcome;embedding?:never} | {embedding:number[];result?:never}
type Evidence = {inference:Outcome} | {replay:true}

export class AutoCheckInWorkflow extends AttendanceWorkflow<CheckInInput,Evidence,{result:Outcome},ReturnType<typeof unwrap>> {
  private readonly req:IncomingMessage
  constructor(req:IncomingMessage,session:DocumentReference,account:Account) {
    super(account,session,'student')
    this.req=req
  }
  protected input() { return checkInInput(this.req,this.session,this.account.uid) }

  private async inspect(tx:Transaction,input:CheckInInput,evidence?:Evidence):Promise<Preflight> {
    const {attempt,challenge,payloadMac,received:t,requestId:id} = input
    const uid=this.account.uid, s=this.session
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
    let result = checkEligibility({...x,uid,t,challenge:ch,location:input.location})
    if (!evidence) return result ? {result} : {embedding:x.profile.get('embedding')}
    if ('replay' in evidence) throw new ApiFailure(409,'KEY_REUSED','이전 요청 결과를 확인할 수 없습니다.')
    result ??= evidence.inference
    if (result.http === 201) {
      const status = decideAttendance(autoAttendancePolicy,{received:t,lateAt:x.session.get('lateAt').toMillis()})
      result = {...result,status,attendanceVersion:1}
      tx.create(x.record.ref,{studentUid:uid,status,source:'auto',version:1,decidedAt:Timestamp.fromMillis(t),
        committedAt:now(),verification:{face:true,location:true,time:true}})
    }
    tx.update(challenge,{consumedAt:now(),requestId:id})
    tx.create(attempt,{studentUid:uid,sessionPath:s.path,challengeId:input.id,payloadMac,receivedAt:Timestamp.fromMillis(t),
      committedAt:now(),expiresAt:Timestamp.fromMillis(Date.now()+day),result})
    return {result}
  }
  protected async evaluate(input:CheckInInput):Promise<Evidence> {
    const pre = await this.session.firestore.runTransaction(tx => this.inspect(tx,input))
    if (pre.result) return pre.result.http === 201 ? {replay:true} : {inference:pre.result}
    try {
      const face = await withFaceSlot(this.account.uid,() => faceVerifier.describe(input.bytes))
      const matched = faceVerifier.matches(pre.embedding,face.embedding)
      return {inference:matched ? {http:201,resultCode:'OK',message:'출석이 확정됐습니다.'}
        : reject('FACE_MISMATCH',422,'승인 얼굴과 일치하지 않습니다. 다시 촬영하세요.')}
    } catch (e) {
      if (!(e instanceof ApiFailure) || e.status >= 500 || e.status === 429) throw e
      return {inference:reject(e.code,e.status,e.message)}
    }
  }
  protected async persist(tx:Transaction,input:CheckInInput,evidence:Evidence) {
    const checked = await this.inspect(tx,input,evidence)
    if (!checked.result) throw new Error('Missing attendance decision')
    return {result:checked.result}
  }
  protected result(input:CheckInInput,stored:{result:Outcome}) { return unwrap(stored.result,input.requestId) }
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
