import { FieldValue, Timestamp, type DocumentSnapshot, type DocumentReference, type Transaction } from 'firebase-admin/firestore'
import { faceRefs } from '../face/face-store.ts'
import { randomUUID } from 'node:crypto'
import { type Course, type JoinRequest, type Member, type Session, inWindow, validText } from '../../shared/courses.ts'
import type { Account } from '../../shared/account.ts'
import type { Services } from '../firebase.ts'
import { ApiFailure, forbidden, invalid } from '../auth/accounts.ts'

export type Body = Record<string, unknown>
export function only(body: Body, fields: readonly string[]) {
  if (Object.keys(body).some(k => !fields.includes(k))) throw invalid()
}
export const conflict = (message: string) => new ApiFailure(409, 'INVALID_STATE', message)
export function compareVersion(doc: DocumentSnapshot, value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) throw invalid()
  if (doc.get('version') !== value) {
    throw new ApiFailure(409, 'VERSION_CONFLICT', '다른 화면에서 변경했습니다. 새로고침 후 다시 확인해 주세요.')
  }
  return value + 1
}
export function teacherOnly(account: Account) {
  if (account.role !== 'teacher') throw forbidden()
}
export function activeOnly(course: DocumentSnapshot) {
  if (course.get('status') !== 'active') throw conflict('운영 중인 수업에서만 가능한 작업입니다.')
}
export function assertOwner(course: DocumentSnapshot, account: Account) {
  teacherOnly(account)
  if (!course.exists || course.get('teacherUid') !== account.uid) throw forbidden()
}
export function list<T>(items: T[]) {
  return { items, nextCursor: null }
}
export const now = () => FieldValue.serverTimestamp()

function courseFrom(d: DocumentSnapshot): Course {
  return { id: d.id, title: d.get('title'), status: d.get('status'), version: d.get('version') }
}

async function withSummary(course: DocumentSnapshot): Promise<Course> {
  const [members, sessions] = await Promise.all([
    course.ref.collection('members').where('status', '==', 'active').select().get(),
    course.ref.collection('sessions').select('status', 'openJobId').get(),
  ])
  const summary = { members: members.size, sessions: sessions.size, records: 0,
    present: 0, late: 0, absent: 0, excused: 0 }
  const recorded = sessions.docs.filter(s => ['open', 'closed'].includes(s.get('status')))
  await Promise.all(recorded.map(async s => {
    const job = s.get('openJobId')
    const roster = job ? await s.ref.collection('roster').where('openJobId', '==', job).select().get() : null
    const eligible = roster && new Set(roster.docs.map(row => row.id))
    const docs = await s.ref.collection('attendance').select('status', 'studentUid').get()
    for (const d of docs.docs) {
      if ((eligible && !eligible.has(d.id)) || d.get('studentUid') !== d.id) continue
      const state: unknown = d.get('status')
      if (state === 'present' || state === 'late' || state === 'absent' || state === 'excused') {
        summary[state]++
        summary.records++
      }
    }
  }))
  return { ...courseFrom(course), summary }
}

export async function coursesFor({ db }: Services, account: Account) {
  if (account.role === 'teacher') {
    const owned = await db.collection('courses').where('teacherUid', '==', account.uid).get()
    return list(await Promise.all(owned.docs.map(withSummary)))
  }
  const [members, requests] = await Promise.all(['members', 'joinRequests'].map(name =>
    db.collectionGroup(name).where('studentUid', '==', account.uid).get()))
  const refs = members.docs.filter(m => m.id === account.uid && m.get('status') === 'active' &&
    /^courses\/[^/]+\/members\/[^/]+$/.test(m.ref.path)).map(m => m.ref.parent.parent!)
  const active = refs.length ? (await db.getAll(...refs)).filter(c => c.exists && c.get('status') === 'active') : []
  const pending = requests.docs.filter(r => r.id === account.uid && r.get('expiresAt').toMillis() > Date.now())
    .map(r => ({ id: r.ref.parent.parent!.id, title: r.get('courseTitle') }))
  return { ...list(active.map(courseFrom)), pending }
}

export async function courseFor(ref: DocumentReference, account: Account, summary = true) {
  const course = await ref.get()
  if (!course.exists) throw forbidden()
  if (account.role === 'teacher') {
    assertOwner(course, account)
    return summary ? withSummary(course) : courseFrom(course)
  }
  const member = await ref.collection('members').doc(account.uid).get()
  if (!member.exists || member.get('status') !== 'active' ||
      member.get('studentUid') !== account.uid || course.get('status') !== 'active') throw forbidden()
  return courseFrom(course)
}

export async function createCourse({ db }: Services, account: Account, body: Body) {
  teacherOnly(account)
  only(body, ['title'])
  if (!validText(body.title)) throw invalid()
  const ref = db.collection('courses').doc()
  const course = { title: body.title.trim(), status: 'draft', version: 1 }
  await ref.create({ ...course, teacherUid: account.uid, rosterVersion: 0, createdAt: now(), updatedAt: now() })
  return { ...course, id: ref.id }
}

export async function changeCourse(tx: Transaction, course: DocumentSnapshot, body: Body, remove: boolean) {
  const ref = course.ref
  const version = compareVersion(course, body.expectedVersion)
  const state = course.get('status')
  if (remove) {
    if (state !== 'draft') throw conflict('미사용 초안만 삭제할 수 있습니다. 사용한 수업은 보관해 주세요.')
    for (const name of ['sessions', 'members', 'joinRequests']) {
      if (!(await tx.get(ref.collection(name).limit(1))).empty) throw conflict('연결된 데이터가 있어 삭제할 수 없습니다.')
    }
    tx.delete(ref)
    return null
  }
  only(body, ['expectedVersion', 'status', 'title'])
  if (state === 'archived') throw conflict('보관한 수업은 변경할 수 없습니다.')
  const updates: Body = { version, updatedAt: now() }
  if ('title' in body) {
    if (!validText(body.title) || 'status' in body) throw invalid()
    updates.title = body.title.trim()
  } else if (body.status === 'active' && state === 'draft') {
    updates.status = 'active'
  } else if (body.status === 'archived' && state === 'active') {
    const sessions = await tx.get(ref.collection('sessions'))
    if (sessions.docs.some(s => s.get('status') === 'open' || s.get('finalizeState') === 'running')) {
      throw conflict('진행 중인 회차를 종료하거나 취소한 후 보관해 주세요.')
    }
    const pendingFaceRefs: DocumentReference[] = []
    const pending = await tx.get(ref.collection('joinRequests'))
    for (const name of ['faceProfiles','faceEnrollments']) {
      const faces = await tx.get(ref.firestore.collection(name).where('courseId','==',ref.id).select())
      // Read both collections before scheduling any deletes.
      pendingFaceRefs.push(...faces.docs.map(d => d.ref))
    }
    for (const face of pendingFaceRefs) tx.delete(face)
    for (const item of pending.docs) tx.delete(item.ref)
    updates.status = 'archived'
    updates.archivedAt = now()
  } else throw conflict('허용되지 않는 수업 변경입니다.')
  tx.update(ref, updates)
  return { ...courseFrom(course), version, title: updates.title ?? course.get('title'),
    status: updates.status ?? course.get('status') }
}

export async function requestSeat(tx: Transaction, course: DocumentSnapshot, account: Account, cancel: boolean) {
  if (account.role !== 'student' || !account.profile?.studentNo || !course.exists ||
      course.get('status') !== 'active') throw forbidden()
  const ref = course.ref.collection('joinRequests').doc(account.uid)
  const pending = await tx.get(ref)
  if (cancel) {
    if (!pending.exists) throw conflict('신청이 이미 처리됐습니다.')
    tx.delete(ref)
    return null
  }
  if (pending.exists && pending.get('expiresAt').toMillis() > Date.now()) throw conflict('이미 신청한 수업입니다.')
  const membership = await tx.get(course.ref.collection('members').doc(account.uid))
  if (membership.get('status') === 'active') throw conflict('이미 수강 중입니다.')
  const expiresAt = Date.now() + 7 * 86400000
  tx.set(ref, { studentUid: account.uid, studentNo: account.profile.studentNo,
    displayName: account.profile.displayName, courseTitle: course.get('title'),
    requestedAt: now(), expiresAt: Timestamp.fromMillis(expiresAt) })
  return { status: 'pending', expiresAt: new Date(expiresAt).toISOString() }
}

function identity(doc: DocumentSnapshot): JoinRequest {
  return { studentUid: doc.id, studentNo: doc.get('studentNo'), displayName: doc.get('displayName') }
}

export async function peopleFor(ref: DocumentReference, requests: boolean) {
  if (requests) {
    const docs = await ref.collection('joinRequests').where('expiresAt', '>', Timestamp.now()).get()
    return list(docs.docs.map(identity))
  }
  const members = await ref.collection('members').get()
  return list(members.docs.map((d): Member => ({ ...identity(d), status: d.get('status'), version: d.get('version') })))
}

export async function changeMember(tx: Transaction, course: DocumentSnapshot, uid: string, body: Body, decision: boolean) {
  activeOnly(course)
  const ref = course.ref.collection('members').doc(uid)
  const member = await tx.get(ref)
  const version = (member.get('version') ?? 0) + 1
  if (decision) {
    only(body, ['decision', 'studentNo'])
    if (body.decision !== 'accept' && body.decision !== 'reject') throw invalid()
    const request = await tx.get(course.ref.collection('joinRequests').doc(uid))
    if (!request.exists || request.get('expiresAt').toMillis() <= Date.now()) throw conflict('신청이 만료됐거나 이미 처리됐습니다.')
    if (request.get('studentUid') !== uid || request.get('studentNo') !== body.studentNo) throw invalid()
    const student = await tx.get(course.ref.firestore.collection('users').doc(uid))
    const access = await tx.get(course.ref.firestore.collection('teacherAccess').doc(uid))
    if (!student.exists || student.get('studentNo') !== body.studentNo || access.get('active') === true) throw forbidden()
    tx.delete(request.ref)
    if (body.decision === 'reject') return { status: 'rejected' }
    if (member.get('status') === 'active') throw conflict('이미 수강 중입니다.')
    const periodId = randomUUID()
    tx.create(ref.collection('periods').doc(periodId), { startedAt: now() })
    tx.set(ref, { ...identity(request), status: 'active', joinedAt: now(), periodId, version })
  } else {
    only(body, ['status', 'expectedVersion'])
    if (body.status !== 'inactive') throw invalid()
    if (!member.exists || member.get('status') !== 'active') throw conflict('활성 수강생이 아닙니다.')
    compareVersion(member, body.expectedVersion)
    const faces = faceRefs(course.ref, uid)
    tx.delete(faces.candidate)
    tx.delete(faces.profile)
    tx.update(ref, { status: 'inactive', deactivatedAt: now(), version })
    tx.set(ref.collection('periods').doc(member.get('periodId')), { endedAt: now() }, { merge: true })
  }
  tx.update(course.ref, { rosterVersion: FieldValue.increment(1), updatedAt: now() })
  return { status: decision ? 'active' : 'inactive', version }
}

export function sessionFrom(d: DocumentSnapshot): Session {
  const time = (key: string) => d.get(key)?.toDate().toISOString() ?? ''
  return { id: d.id, number: d.get('number'), placeName: d.get('placeName'), status: d.get('status'),
    version: d.get('version'), finalizeState:d.get('finalizeState'), rosterCount: d.get('rosterCount'), latitude: d.get('latitude'),
    longitude: d.get('longitude'), radiusM: d.get('radiusM'), maxAccuracyM: d.get('maxAccuracyM'),
    startsAt: time('startsAt'), lateAt: time('lateAt'), endsAt: time('endsAt') }
}

export async function readSessions(ref: DocumentReference, account: Account, sid?: string) {
  const sessions = ref.collection('sessions')
  const docs = sid ? [await sessions.doc(sid).get()] : (await sessions.get()).docs
  const teacher = account.role === 'teacher'
  const visible = docs.filter(s => s.exists && (teacher || s.get('status') !== 'draft'))
  if (sid && !visible.length) throw forbidden()
  const member = teacher ? null : await ref.collection('members').doc(account.uid).get()
  const items = await Promise.all(visible.map(async s => {
    const full = sessionFrom(s)
    if (teacher) return full
    const { latitude, longitude, rosterCount, ...safe } = full
    const snapshot = await s.ref.collection('roster').doc(account.uid).get()
    const eligible = !!(snapshot.exists && s.get('openJobId') && s.get('openJobId') === snapshot.get('openJobId') &&
      snapshot.get('studentUid') === account.uid && member?.get('status') === 'active' &&
      member.get('periodId') && snapshot.get('periodId') === member.get('periodId'))
    return { ...safe, eligible, canCheckIn: eligible && inWindow(full, Date.now()) }
  }))
  return sid ? items[0] : list(items.sort((a, b) => a.number - b.number))
}
