import { FieldValue, type DocumentSnapshot } from 'firebase-admin/firestore'
import type { Services } from '../firebase.ts'
import { studentNoPattern, validName, type Account, type Profile } from '../../shared/account.ts'

export class ApiFailure extends Error {
  status: number
  code: string
  requestId?: string
  constructor(status: number, code: string, message: string, requestId?: string) {
    super(message)
    this.status = status
    this.code = code
    this.requestId = requestId
  }
}
export const invalid = () => new ApiFailure(400, 'INVALID_INPUT', '입력값을 확인해 주세요.')
export const forbidden = () => new ApiFailure(403, 'FORBIDDEN', '접근 권한이 없습니다.')
const expired = () => new ApiFailure(401, 'UNAUTHENTICATED', '로그인이 필요합니다. 다시 로그인해 주세요.')

function profileFrom(snapshot: DocumentSnapshot): Profile | null {
  const data = snapshot.data()
  if (!data) return null
  return { displayName: data.displayName, version: data.version,
    ...(data.studentNo && { studentNo: data.studentNo }) }
}

export async function authenticate({ auth, db }: Services, authorization?: string): Promise<Account> {
  const token = /^Bearer ([^\s]+)$/.exec(authorization ?? '')?.[1]
  if (!token) throw expired()
  const decoded = await auth.verifyIdToken(token, true).catch((error: { code?: string }) => {
    if (['auth/internal-error', 'auth/network-request-failed', 'app/network-error'].includes(error.code ?? '')) throw error
    throw expired()
  })
  const uid = decoded.uid
  if (!uid || uid.includes('/')) throw expired()
  const teacher = decoded.teacher === true
  if (teacher && (await db.doc('teacherAccess/' + uid).get()).data()?.active !== true) throw expired()
  const profile = profileFrom(await db.doc('users/' + uid).get())
  return { uid, role: teacher ? 'teacher' : 'student', profile }
}

export async function saveProfile({ db }: Services, account: Account, body: Record<string, unknown>) {
  const { displayName, studentNo, expectedVersion } = body
  if (!validName(displayName)) throw invalid()
  const ref = db.collection('users').doc(account.uid)
  return db.runTransaction(async transaction => {
    const previous = profileFrom(await transaction.get(ref))
    const fields = previous ? ['displayName', 'expectedVersion']
      : account.role === 'student' ? ['displayName', 'studentNo'] : ['displayName']
    if (Object.keys(body).some(k => !fields.includes(k))) throw invalid()
    const name = displayName.trim()
    const now = FieldValue.serverTimestamp()
    if (previous) {
      if (!Number.isSafeInteger(expectedVersion)) throw invalid()
      if (previous.version !== expectedVersion) {
        throw new ApiFailure(409, 'VERSION_CONFLICT', '다른 화면에서 변경했습니다. 새로고침 후 다시 확인해 주세요.')
      }
      const changes = { displayName: name, version: previous.version + 1 }
      transaction.update(ref, { ...changes, updatedAt: now })
      return { ...previous, ...changes }
    }
    if (account.role === 'student' && (typeof studentNo !== 'string' || !studentNoPattern.test(studentNo))) {
      throw invalid()
    }
    const profile: Profile = { displayName: name, version: 1,
      ...(typeof studentNo === 'string' && { studentNo }) }
    transaction.create(ref, { ...profile, createdAt: now, updatedAt: now })
    return profile
  })
}
