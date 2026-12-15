export type CourseStatus = 'draft' | 'active' | 'archived'
export type Course = {
  id: string; title: string; status: CourseStatus; version: number
  summary?: { members: number; sessions: number; records: number; present: number; late: number; absent: number; excused: number }
}
export type JoinRequest = { excluded?:boolean; studentUid: string; studentNo: string; displayName: string }
export type Member = JoinRequest & { version: number; status: 'active' | 'inactive' }
export type PendingCourse = { id: string; title: string }
export type SessionStatus = 'draft' | 'open' | 'closed' | 'cancelled'
export type Settings = {
  number: number; placeName: string; latitude: number; longitude: number; radiusM: number
  maxAccuracyM: number; startsAt: string; lateAt: string; endsAt: string
}
export type Session = Omit<Settings, 'latitude' | 'longitude'> & {
  id: string; status: SessionStatus; version: number
  latitude?: number; longitude?: number; rosterCount?: number; finalizeState?: 'none' | 'running' | 'done'; eligible?: boolean; canCheckIn?: boolean
}
export const settingKeys = [
  'number', 'placeName', 'latitude', 'longitude', 'radiusM', 'maxAccuracyM', 'startsAt', 'lateAt', 'endsAt',
] as const

export function validText(value: unknown, max = 100): value is string {
  return typeof value === 'string' && !!value.trim() && [...value.trim()].length <= max &&
    !/[\u0000-\u001f\u007f]/.test(value)
}

export function validTime(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{3})?Z$/.test(value)) return false
  const ms = Date.parse(value)
  const canonical = value.includes('.') ? value : value.replace('Z', '.000Z')
  return Number.isFinite(ms) && new Date(ms).toISOString() === canonical
}

export function settingsError(s: Settings): string | undefined {
  const within = (v: number, min: number, max: number) => Number.isFinite(v) && v >= min && v <= max
  if (!Number.isSafeInteger(s.number) || s.number < 1) return '회차 번호는 1 이상의 정수로 입력해 주세요.'
  if (!validText(s.placeName)) return '장소명을 1~100자로 입력해 주세요.'
  if (!within(s.latitude, -90, 90) || !within(s.longitude, -180, 180)) return '위도는 -90~90, 경도는 -180~180 사이의 숫자로 입력해 주세요.'
  if (!within(s.radiusM, 1, 500)) return '허용 반경은 1~500m로 입력해 주세요.'
  if (!within(s.maxAccuracyM, 1, 100)) return '위치 정확도는 1~100m로 입력해 주세요.'
  if (![s.startsAt, s.lateAt, s.endsAt].every(validTime) ||
      !(Date.parse(s.startsAt) < Date.parse(s.lateAt) && Date.parse(s.lateAt) < Date.parse(s.endsAt))) {
    return '시작, 지각 시작, 종료 시각을 빠른 순서로 입력해 주세요.'
  }
}

export function inWindow(session: Session, now: number) {
  return session.status === 'open' && Date.parse(session.startsAt) <= now && now < Date.parse(session.endsAt)
}

export type Action = 'edit' | 'delete' | 'open' | 'close' | 'cancel'
type Transition = { next: SessionStatus | 'delete'; error?: never } | { error: string; next?: never }
type State = { transition(action: Action, session: Session, now: number, members: number): Transition }
const states: Record<SessionStatus, State> = {
  draft: {
    transition(action, session, now, members) {
      if (action === 'edit') return { next: 'draft' }
      if (action === 'delete') return { next: 'delete' }
      if (action === 'cancel') return { next: 'cancelled' }
      if (action !== 'open') return { error: '개설된 회차만 종료할 수 있어요.' }
      if (!members) return { error: '활성 수강생을 먼저 등록해 주세요.' }
      if (now >= Date.parse(session.endsAt)) return { error: '종료 시각이 지난 회차는 개설할 수 없어요.' }
      return { next: 'open' }
    },
  },
  open: {
    transition(action, session, now) {
      if (action === 'cancel') return { next: 'cancelled' }
      if (action !== 'close') return { error: '개설 후 설정은 잠깁니다. 변경하려면 취소 후 새 회차를 만드세요.' }
      if (now < Date.parse(session.endsAt)) return { error: '종료 시각부터 회차를 종료할 수 있어요.' }
      return { next: 'closed' }
    },
  },
  closed: {
    transition(action) {
      return action === 'cancel' ? { next: 'cancelled' } : { error: '종료한 회차는 취소만 할 수 있어요.' }
    },
  },
  cancelled: { transition: () => ({ error: '취소한 회차는 변경할 수 없어요.' }) },
}

export function transition(session: Session, action: Action, now: number, members: number) {
  return states[session.status].transition(action, session, now, members)
}
