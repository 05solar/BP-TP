import type { IncomingMessage, ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import { Timestamp, type DocumentReference, type DocumentSnapshot, type Transaction } from 'firebase-admin/firestore'
import type { Account } from '../shared/account.ts'
import { ApiFailure, forbidden, invalid } from './accounts.ts'
import { assertOwner, conflict, only, type Body } from './courses.ts'
import { cosine } from './face.ts'
import { extractUpload, modelVersion, preprocessingVersion, threshold, consentVersion } from './face-input.ts'
import { faceRefs } from './face-store.ts'

const day = 86400000
const valid = (d: DocumentSnapshot) => d.exists && d.get('expiresAt').toMillis() > Date.now()
const compatible = (d: DocumentSnapshot) => d.get('modelVersion') === modelVersion &&
  d.get('preprocessingVersion') === preprocessingVersion && d.get('dimension') === 128
const absent = () => new ApiFailure(404, 'NOT_FOUND', '현재 처리할 수 있는 얼굴 자료가 없습니다.')
const unapproved = () => new ApiFailure(422, 'FACE_UNAPPROVED', '기준 얼굴을 등록하고 담당 교수의 승인을 받으세요.')

export async function faceRoute(req: IncomingMessage, res: ServerResponse, course: DocumentReference, account: Account,
    path: string[], readBody: () => Promise<Body>) {
  const [resource, id, action] = path
  const method = req.method
  const db = course.firestore
  const candidates = db.collection('faceEnrollments').where('courseId', '==', course.id)
  async function authorize(tx: Transaction, uid: string) {
    const [c, m] = await tx.getAll(course, course.collection('members').doc(uid))
    if (c.get('status') !== 'active' || m.get('status') !== 'active' || m.get('studentUid') !== uid) throw forbidden()
    return m
  }
  if (account.role === 'teacher') {
    if (resource !== 'enrollments') throw forbidden()
    const decision = action === 'decision' && method === 'POST'
    const photo = action === 'photo' && method === 'GET'
    if (!(decision || photo || (!id && method === 'GET'))) throw absent()
    const body = decision ? await readBody() : {}
    only(body, ['decision','inPersonChecked'])
    if (decision && !(body.decision === 'reject' || (body.decision === 'approve' && body.inPersonChecked === true))) throw invalid()
    const result = await db.runTransaction(async tx => {
      const c = await tx.get(course)
      assertOwner(c, account)
      if (c.get('status') !== 'active' || (await tx.get(db.collection('teacherAccess').doc(account.uid))).get('active') !== true) throw forbidden()
      if (!id) {
        const docs = await tx.get(candidates.select('enrollmentId','studentUid','displayName','studentNo','expiresAt'))
        return { items: docs.docs.filter(valid).map(d => ({
          id: d.get('enrollmentId'), displayName: d.get('displayName'), studentNo: d.get('studentNo'),
          studentUid: d.get('studentUid'), expiresAt: d.get('expiresAt').toDate().toISOString(),
        })) }
      }
      const snapshot = await tx.get(db.collection('faceEnrollments').where('enrollmentId','==',id).limit(1))
      const d = snapshot.docs[0]
      if (!d || !valid(d) || d.get('courseId') !== course.id) throw absent()
      const uid = d.get('studentUid')
      const m = await authorize(tx, uid)
      if (m.get('periodId') !== d.get('periodId')) throw absent()
      if (photo) return Buffer.from(d.get('photoBytes'))
      if (body.decision === 'approve') {
        if (!compatible(d)) throw conflict('모델이 변경되었습니다. 새 사진을 요청하세요.')
        const { photoBytes, enrollmentId, expiresAt, ...approved } = d.data()
        tx.set(faceRefs(course, uid).profile, { ...approved, profileId: randomUUID(), approvedAt: Timestamp.now(),
          approvedBy: account.uid, expiresAt: Timestamp.fromMillis(Date.now() + 90 * day) })
      }
      tx.update(m.ref, { faceDecision: body.decision })
      tx.delete(d.ref)
      return { decision: body.decision, decidedAt: new Date().toISOString() }
    })
    if (Buffer.isBuffer(result)) {
      res.setHeader('Content-Type', 'image/jpeg')
      res.end(result)
      return
    }
    return { data: result }
  }

  const { candidate, profile } = faceRefs(course, account.uid)
  const enroll = resource === 'enrollments' && !id && method === 'POST'
  const verify = resource === 'compare' && !id && method === 'POST'
  if (action) throw forbidden()
  if (verify || enroll) {
    const current = await db.runTransaction(async tx => {
      const member = await authorize(tx, account.uid)
      const doc = await tx.get(enroll ? candidate : profile)
      if (enroll && valid(doc)) throw conflict('이미 승인 대기 중입니다.')
      if (verify && (!valid(doc) || !compatible(doc) || doc.get('periodId') !== member.get('periodId'))) throw unapproved()
      return { period: member.get('periodId'), profileId: doc.get('profileId') }
    })
    const extracted = await extractUpload(req, account.uid, enroll)
    return db.runTransaction(async tx => {
      const member = await authorize(tx, account.uid)
      if (member.get('periodId') !== current.period) throw forbidden()
      if (verify) {
        const p = await tx.get(profile)
        if (!valid(p) || !compatible(p) || p.get('profileId') !== current.profileId || p.get('periodId') !== current.period) throw unapproved()
        if (cosine(Float32Array.from(extracted.embedding), Float32Array.from(p.get('embedding'))) < threshold) {
          throw new ApiFailure(422, 'FACE_MISMATCH', '승인 얼굴과 일치하지 않습니다.')
        }
        return { data: { matched: true } }
      }
      if (valid(await tx.get(candidate))) throw conflict('이미 승인 대기 중입니다.')
      const enrollmentId = randomUUID()
      const expiresAt = Timestamp.fromMillis(Date.now() + day)
      tx.set(candidate, { ...extracted, enrollmentId, courseId: course.id, studentUid: account.uid,
        studentNo: member.get('studentNo'), displayName: member.get('displayName'), periodId: current.period,
        consentVersion, consentedAt: Timestamp.now(), createdAt: Timestamp.now(),
        expiresAt, modelVersion, preprocessingVersion, dimension: 128, format: 'float32[128]' })
      return { data: { enrollmentId, expiresAt: expiresAt.toDate().toISOString() } }
    })
  }
  return db.runTransaction(async tx => {
    const m = await authorize(tx, account.uid)
    const [c,p] = await tx.getAll(candidate,profile)
    if (resource === 'me' && !id && method === 'GET') return { data: {
      enrollmentId: valid(c) ? c.get('enrollmentId') : null, candidateExpiresAt: valid(c) ? c.get('expiresAt').toDate().toISOString() : null,
      profileId: valid(p) ? p.get('profileId') : null, approved: valid(p) && compatible(p) && p.get('periodId') === m.get('periodId'),
      profileExpiresAt: valid(p) ? p.get('expiresAt').toDate().toISOString() : null, decision: m.get('faceDecision') ?? null,
    } }
    if (method !== 'DELETE' || !id) throw forbidden()
    if (resource === 'profiles' && p.exists && p.get('profileId') === id) tx.delete(profile)
    else if (!(resource === 'enrollments' && c.exists && c.get('enrollmentId') === id)) throw absent()
    tx.delete(candidate)
    tx.update(m.ref, { faceDecision: null })
    return { data: { deleted: true } }
  })
}
