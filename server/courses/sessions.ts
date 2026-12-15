import { createHash, randomUUID } from 'node:crypto'
import { Timestamp, type DocumentReference, type DocumentSnapshot, type Transaction } from 'firebase-admin/firestore'
import { settingKeys, settingsError, transition, validText, type Action, type Settings, type Session } from '../../shared/courses.ts'
import { ApiFailure, invalid } from '../auth/accounts.ts'
import { activeOnly, compareVersion, conflict, now, only, sessionFrom, type Body } from './courses.ts'

function parseSettings(body: Body, previous?: Session) {
  only(body, previous ? [...settingKeys, 'expectedVersion'] : settingKeys)
  if (!settingKeys.some(k => k in body)) throw invalid()
  const values = Object.fromEntries(settingKeys.map(key => [key, key in body ? body[key] : previous?.[key]])) as Settings
  const error = settingsError(values)
  if (error) throw new ApiFailure(400, 'INVALID_INPUT', error)
  return { ...values, placeName: values.placeName.trim() }
}

function persisted(input: Settings) {
  const time = (iso: string) => Timestamp.fromMillis(Date.parse(iso))
  return { ...input, startsAt: time(input.startsAt), lateAt: time(input.lateAt), endsAt: time(input.endsAt) }
}

async function ensureNumber(tx: Transaction, course: DocumentSnapshot, number: number, id: string) {
  const existing = await tx.get(course.ref.collection('sessions').where('number', '==', number))
  if (existing.docs.some(s => s.id !== id && s.get('status') !== 'cancelled')) {
    throw conflict('이미 사용 중인 회차 번호입니다.')
  }
}

export async function newSession(tx: Transaction, course: DocumentSnapshot, body: Body) {
  activeOnly(course)
  const settings = parseSettings(body)
  const ref = course.ref.collection('sessions').doc()
  await ensureNumber(tx, course, settings.number, ref.id)
  const initial = { status: 'draft', version: 1, finalizeState: 'none' }
  tx.create(ref, { ...persisted(settings), ...initial, createdAt: now(), updatedAt: now() })
  return { ...settings, ...initial, id: ref.id }
}

type SessionAction = 'open'|'close'|'cancel'
export function sessionCommand(course:DocumentSnapshot,sid:string,action:SessionAction,body:Body,uid:string,key?:string) {
  activeOnly(course)
  only(body,action === 'cancel' ? ['expectedVersion','reason'] : ['expectedVersion'])
  if (!key || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)) throw invalid()
  const ref = course.ref.collection('sessions').doc(sid)
  const id = createHash('sha256').update(JSON.stringify([uid,action,ref.path,key])).digest('hex')
  const receipt = ref.firestore.collection('commandReceipts').doc(id)
  const fingerprint = createHash('sha256').update(JSON.stringify([body.expectedVersion,body.reason])).digest('hex')
  return {
    async replay(tx:Transaction) {
      const existing = await tx.get(receipt)
      if (!existing.exists) return
      if (!(await tx.get(ref)).exists) throw new ApiFailure(404,'NOT_FOUND','회차가 없습니다.')
      if (existing.get('expiresAt').toMillis() <= Date.now()) throw conflict('이전 요청이 만료됐습니다. 새로고침해 주세요.')
      if (existing.get('payloadHash') !== fingerprint) throw new ApiFailure(409,'KEY_REUSED','다른 요청에 사용한 키입니다.')
      return existing.get('result')
    },
    apply:(tx:Transaction) => mutateSession(tx,course,sid,action,body,uid,{id,receipt,fingerprint}),
  }
}

export function changeDraft(tx:Transaction,course:DocumentSnapshot,sid:string,action:'edit'|'delete',body:Body,uid:string) {
  return mutateSession(tx,course,sid,action,body,uid)
}

async function mutateSession(tx: Transaction, course: DocumentSnapshot, sid: string,
  action: Action, body: Body, uid: string, command?: {id:string;receipt:DocumentReference;fingerprint:string}) {
  activeOnly(course)
  const ref = course.ref.collection('sessions').doc(sid)
  const doc = await tx.get(ref)
  if (!doc.exists) throw new ApiFailure(404, 'NOT_FOUND', '회차가 없습니다.')
  const previous = sessionFrom(doc)
  const version = compareVersion(doc, body.expectedVersion)
  const members = action === 'open'
    ? (await tx.get(course.ref.collection('members').where('status', '==', 'active'))).docs : []
  if (action === 'cancel' && doc.get('finalizeState') === 'running') throw conflict('결석 확정 중입니다. 잠시 후 다시 시도하세요.')
  const step = transition(previous, action, Date.now(), members.length)
  if (step.error) throw conflict(step.error)
  if (action === 'delete' || action === 'edit' || action === 'open') {
    for (const collection of ['attendance', 'roster']) {
      if (!(await tx.get(ref.collection(collection).limit(1))).empty) {
        throw conflict('이미 명단 또는 출석 기록이 있는 회차입니다.')
      }
    }
  }
  if (action === 'delete') {
    tx.delete(ref)
    return null
  }
  if (action === 'edit') {
    const settings = parseSettings(body, previous)
    await ensureNumber(tx, course, settings.number, sid)
    tx.update(ref, { ...persisted(settings), version, updatedAt: now() })
    return { ...previous, ...settings, version }
  }
  if (!command) throw invalid()
  const {id,receipt,fingerprint} = command
  const updates: Body = { status: step.next, version, updatedAt: now() }
  if (action === 'open') {
    const error = settingsError(previous as Settings)
    if (error) throw conflict(error)
    const openJobId = randomUUID()
    const rosterVersion = course.get('rosterVersion') ?? 0
    for (const member of members) {
      const { periodId, displayName, studentNo, studentUid } = member.data()
      if (!periodId || studentUid !== member.id) throw conflict('수강생 정보를 확인해 주세요.')
      tx.create(ref.collection('roster').doc(member.id), {
        studentUid, periodId, displayName, studentNo, rosterVersion, openJobId,
      })
    }
    Object.assign(updates, { openedAt: now(), openJobId, rosterVersion, rosterCount: members.length })
  } else if (action === 'cancel') {
    if (!validText(body.reason, 500)) throw new ApiFailure(400, 'INVALID_INPUT', '취소 사유를 1~500자로 입력해 주세요.')
    updates.cancelledAt = now()
  } else {
    updates.closedAt = now()
    updates.finalizeState = 'running'
  }
  const result = { id: sid, status: step.next, version }
  const event = { actorUid: uid, action, courseId: course.id, sessionId: sid, requestId: id }
  tx.update(ref, updates)
  tx.create(ref.firestore.collection('auditLogs').doc(id), {
    ...event, before: { status: previous.status, version: previous.version }, after: result,
    ...(action === 'cancel' && { reason: body.reason }), createdAt: now(),
    expiresAt: Timestamp.fromMillis(Date.now() + 30 * 86400000),
  })
  tx.create(receipt, { ...event, result, payloadHash: fingerprint, committedAt: now(),
    expiresAt: Timestamp.fromMillis(Date.now() + 86400000) })
  return result
}
