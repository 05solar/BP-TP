import { initializeApp } from 'firebase/app'
import { connectAuthEmulator, getAuth, type User } from 'firebase/auth'
import type { ApiError, FirebaseConfig } from '../../shared/account'

const authMessages: Record<string, string> = {
  'auth/email-already-in-use': '이미 가입한 이메일이에요. 로그인해 주세요.',
  'auth/invalid-email': '올바른 이메일 주소를 입력해 주세요.',
  'auth/weak-password': '비밀번호는 6자 이상으로 입력해 주세요.',
  'auth/password-does-not-meet-requirements': '비밀번호가 가입 조건에 맞지 않아요.',
  'auth/invalid-credential': '이메일 또는 비밀번호가 올바르지 않아요.',
  'auth/wrong-password': '이메일 또는 비밀번호가 올바르지 않아요.',
  'auth/user-not-found': '이메일 또는 비밀번호가 올바르지 않아요.',
  'auth/user-disabled': '사용이 중지된 계정입니다. 담당자에게 문의해 주세요.',
  'auth/too-many-requests': '요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요.',
  'auth/network-request-failed': '네트워크 연결을 확인해 주세요.',
  'permission-denied': '이 정보를 볼 권한이 없습니다.',
}

export function message(error: unknown): string {
  if (error instanceof RequestError) return error.message
  const code = (error as { code?: string })?.code ?? ''
  if (['auth/user-token-expired', 'auth/invalid-user-token', 'unauthenticated'].includes(code)) {
    return '인증이 만료됐어요. 로그아웃 후 다시 로그인해 주세요.'
  }
  return authMessages[code] ?? '요청을 완료하지 못했어요. 연결 상태를 확인하고 다시 시도해 주세요.'
}

export class RequestError extends Error {
  code: string
  constructor(error: ApiError) {
    super(error.message)
    this.code = error.code
  }
}

export async function api<T>(path: string, user?: User, body?: object,
    method = body ? 'PUT' : 'GET', extraHeaders: Record<string, string> = {}): Promise<T> {
  const res = await fetch('/api' + path, {
    method,
    headers: {
      ...(user && { Authorization: 'Bearer ' + await user.getIdToken() }),
      ...(body && { 'Content-Type': 'application/json' }),
      ...extraHeaders,
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
    cache: 'no-store',
  })
  if (res.status === 204) return undefined as T
  const result = await res.json()
  if (!res.ok && result.error?.code) throw new RequestError(result.error)
  if (!res.ok || !('data' in result)) throw new Error()
  return result.data
}

export async function connect() {
  const { emulators, ...config } = await api<FirebaseConfig>('/config')
  if (emulators && !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) throw new Error()
  const app = initializeApp(config)
  const auth = getAuth(app)
  if (emulators) connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  return { auth, emulators }
}

export type Client = Awaited<ReturnType<typeof connect>>
export type SignedIn = { emulators: boolean; user: User }
