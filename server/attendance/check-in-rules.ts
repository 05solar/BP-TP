import type { DocumentSnapshot } from 'firebase-admin/firestore'
import { sessionFrom } from '../courses/courses.ts'
import { usableFace } from '../face/face-routes.ts'
import { validateLocation } from './location.ts'

export type Eligibility = {course:DocumentSnapshot;member:DocumentSnapshot;row:DocumentSnapshot;
  session:DocumentSnapshot;profile:DocumentSnapshot;record:DocumentSnapshot}
export type Outcome = {resultCode:string;http:number;message:string;status?:string;attendanceVersion?:number}
export const reject = (resultCode:string,http:number,message:string):Outcome => ({resultCode,http,message})
type Facts = Eligibility & {uid:string;t:number;challenge?:DocumentSnapshot;location?:Record<string,unknown>}
type Next = () => Outcome | undefined
type Handler = (facts:Facts,next:Next) => Outcome | undefined

const membership:Handler = ({course,member,row,session,uid},next) => {
  if (course.get('status') !== 'active' || member.get('status') !== 'active' || member.get('studentUid') !== uid ||
      row.get('studentUid') !== uid || !row.get('periodId') || row.get('periodId') !== member.get('periodId') ||
      !row.get('openJobId') || row.get('openJobId') !== session.get('openJobId')) {
    return reject('NOT_ENROLLED',403,'이 회차 개설 당시의 수강 자격을 확인하세요.')
  }
  return next()
}
const available:Handler = ({record,session},next) => {
  if (record.exists) return reject('DUPLICATE',409,'이미 확정된 출석 기록이 있습니다. 결과를 확인하세요.')
  if (session.get('status') !== 'open') return reject('SESSION_NOT_OPEN',409,'진행 중인 회차에서만 인증할 수 있습니다.')
  return next()
}
const timeWindow:Handler = ({t,session},next) => {
  if (t < session.get('startsAt').toMillis()) return reject('NOT_STARTED',409,'아직 인증 시작 전입니다.')
  if (t >= session.get('endsAt').toMillis()) return reject('WINDOW_ENDED',409,'인증 시간이 종료됐습니다.')
  return next()
}
const registeredFace:Handler = ({profile,uid,t},next) => {
  if (!usableFace(profile,uid,Math.max(t,Date.now()))) return reject('FACE_NOT_REGISTERED',422,'내 프로필에서 얼굴을 먼저 등록하거나 만료된 얼굴을 다시 등록하세요.')
  return next()
}
const binding:Handler = ({challenge,session,row,profile,t},next) => {
  if (challenge) {
    if (t < challenge.get('issuedAt').toMillis() || t >= challenge.get('expiresAt').toMillis())
      return reject('CHALLENGE_EXPIRED',410,'인증 요청이 만료됐습니다. 새로 촬영하세요.')
    if (challenge.get('sessionVersion') !== session.get('version') || challenge.get('periodId') !== row.get('periodId') ||
        challenge.get('profileId') !== profile.get('profileId')) return reject('VERSION_CONFLICT',409,'인증 기준이 변경됐습니다. 다시 촬영하세요.')
  }
  return next()
}
const messages:Record<string,string> = {
  LOCATION_NOT_CONFIGURED:'회차의 장소 또는 위치 기준이 설정되지 않았어요. 담당 교수에게 확인해 주세요.',
  LOCATION_STALE:'위치 측정 시각이 유효하지 않아요. 기기의 자동 날짜·시간을 확인하고 다시 측정하세요.',
  INVALID_LOCATION:'위치 측정값을 읽을 수 없어요. 다시 측정하세요.',
}
const position:Handler = ({location,session,t},next) => {
  if (location) {
    const settings = sessionFrom(session)
    const result = validateLocation(settings,location,t)
    if (result.code === 'OUT_OF_RANGE') return reject(result.code,422,`허용 반경 밖이에요. 지정 장소에서 약 ${Math.round(result.distance!)}m 떨어져 있고 허용 반경은 ${settings.radiusM}m입니다.`)
    if (result.code === 'LOCATION_INACCURATE') return reject(result.code,422,`위치 정확도가 부족해요. 측정 오차는 약 ${Math.ceil(Number(location.accuracy))}m이고 기준은 ${settings.maxAccuracyM}m 이내입니다. 정확한 위치를 켜고 다시 측정하세요.`)
    if (result.code !== 'OK') return reject(result.code,422,messages[result.code] ?? '위치와 시간을 확인하세요.')
  }
  return next()
}
const handlers = [membership,available,timeWindow,registeredFace,binding,position]
export function checkEligibility(facts:Facts) {
  const dispatch = (at:number):Outcome | undefined => handlers[at]?.(facts,() => dispatch(at+1))
  return dispatch(0)
}
