export type FirebaseConfig = {
  projectId: string
  apiKey: string
  authDomain: string
  appId: string
  emulators: boolean
}
export type Profile = { displayName: string; studentNo?: string; version: number }
export type Account = { uid: string; role: 'student' | 'teacher'; profile: Profile | null }
export type Course = { id: string; title: string; status: string }
export type Session = { id: string; number: number; placeName: string; status: string }
export type ApiError = { code: string; message: string; requestId: string; retryable: boolean }
export const studentNoPattern = /^[0-9]{4,20}$/
export const validName = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0 && [...value.trim()].length <= 40 &&
  !/[\u0000-\u001f\u007f]/.test(value)
