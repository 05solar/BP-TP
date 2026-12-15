import type { Session } from '../../shared/courses.ts'
import { autoAttendancePolicy, decideAttendance } from './attendance-policy.ts'
export const maxAgeMs = 30_000
const finite = (n: unknown, min: number, max: number): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max

export function distanceM(lat: number, lon: number, targetLat: number, targetLon: number) {
  if (![lat,targetLat].every(x => finite(x,-90,90)) || ![lon,targetLon].every(x => finite(x,-180,180))) throw new RangeError('INVALID_COORDINATES')
  const rad = Math.PI / 180
  const a = Math.sin((targetLat-lat)*rad/2)**2 +
    Math.cos(lat*rad)*Math.cos(targetLat*rad)*Math.sin((targetLon-lon)*rad/2)**2
  const bounded = Math.min(1, Math.max(0,a))
  return 12742000 * Math.atan2(Math.sqrt(bounded), Math.sqrt(1-bounded))
}

export function validateLocation(s: Session, input: Record<string,unknown>, received: number) {
  const { latitude, longitude, accuracy, timestamp } = input
  if (!finite(s.latitude,-90,90) || !finite(s.longitude,-180,180) ||
      !finite(s.radiusM,1,500) || !finite(s.maxAccuracyM,1,100)) return {code:'LOCATION_NOT_CONFIGURED'}
  if (!finite(latitude,-90,90) || !finite(longitude,-180,180) ||
      !finite(accuracy,0,Number.MAX_VALUE) || !finite(timestamp,0,Number.MAX_SAFE_INTEGER)) return { code: 'INVALID_LOCATION' }
  const start = Date.parse(s.startsAt), late = Date.parse(s.lateAt), end = Date.parse(s.endsAt)
  if (s.status !== 'open' || !(start < late && late < end && start <= received && received < end)) return { code: 'WINDOW_CLOSED' }
  if (received-timestamp > maxAgeMs || timestamp-received > 5000) return { code: 'LOCATION_STALE' }
  if (!(accuracy <= s.maxAccuracyM)) return { code: 'LOCATION_INACCURATE' }
  const distance = distanceM(latitude,longitude,s.latitude!,s.longitude!)
  if (!(distance <= s.radiusM)) return { code: 'OUT_OF_RANGE', distance }
  return { code: 'OK', distance }
}

export function evaluateLocation(s:Session,input:Record<string,unknown>,received:number) {
  const result = validateLocation(s,input,received)
  return {...result,timeStatus:result.code === 'OK' ? decideAttendance(autoAttendancePolicy,{received,lateAt:Date.parse(s.lateAt)}) : undefined}
}
