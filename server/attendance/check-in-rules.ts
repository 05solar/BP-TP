import type { DocumentSnapshot } from 'firebase-admin/firestore'
import { sessionFrom } from '../courses/courses.ts'
import { modelVersion, preprocessingVersion } from '../face/face-verifier.ts'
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
const approvedFace:Handler = ({profile,course,uid,member,t},next) => {
  if (!profile.exists || profile.get('courseId') !== course.id || profile.get('studentUid') !== uid ||
      profile.get('periodId') !== member.get('periodId') || profile.get('expiresAt').toMillis() <= Math.max(t,Date.now()) ||
      profile.get('modelVersion') !== modelVersion || profile.get('preprocessingVersion') !== preprocessingVersion ||
      profile.get('dimension') !== 128) return reject('FACE_UNAPPROVED',422,'담당 교수의 기준 얼굴 승인이 필요합니다.')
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
  OUT_OF_RANGE:'지정 장소에서 다시 측정하세요.', LOCATION_STALE:'위치를 다시 측정하세요.',
  LOCATION_INACCURATE:'위치 정확도가 부족합니다. 다시 측정하세요.', INVALID_LOCATION:'위치 측정값을 확인하세요.',
}
const position:Handler = ({location,session,t},next) => {
  if (location) {
    const result = validateLocation(sessionFrom(session),location,t)
    if (result.code !== 'OK') return reject(result.code,422,messages[result.code] ?? '위치와 시간을 확인하세요.')
  }
  return next()
}
const handlers = [membership,available,timeWindow,approvedFace,binding,position]
export function checkEligibility(facts:Facts) {
  const dispatch = (at:number):Outcome | undefined => handlers[at]?.(facts,() => dispatch(at+1))
  return dispatch(0)
}
