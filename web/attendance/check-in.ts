import type { User } from 'firebase/auth'
import { api, RequestError } from '../auth/firebase'
import { locationCheck } from '../devices/checks'

export type Challenge = {challengeId:string;nonce:string;expiresAt:string}
const keyName = (path:string,user:User) => 'check-in:' + user.uid + ':' + path
const labels:Record<string,string> = {present:'출석',late:'지각',absent:'결석',excused:'공결'}

async function submitAttendance(path:string,user:User,challenge:Challenge,photo:string) {
  const pos = await locationCheck()
  const {latitude,longitude,accuracy} = pos.coords
  const form = new FormData()
  form.set('metadata',JSON.stringify({challengeId:challenge.challengeId,nonce:challenge.nonce,
    location:{latitude,longitude,accuracyM:accuracy,measuredAt:pos.timestamp}}))
  form.set('photo',await (await fetch(photo)).blob(),'camera.jpg')
  const token = await user.getIdToken()
  const key = crypto.randomUUID()
  sessionStorage.setItem(keyName(path,user),key)
  const res = await fetch('/api' + path + '/check-ins',{method:'POST',headers:{Authorization:'Bearer ' + token,
    'Idempotency-Key':key},body:form,cache:'no-store',signal:AbortSignal.timeout(35000)})
  const body = await res.json()
  if (!res.ok) throw new RequestError(body.error)
  return labels[body.data.status] + ' 확정'
}

async function checkResult(path:string,user:User) {
  const key = sessionStorage.getItem(keyName(path,user))
  let attempt: {message:string} | undefined
  if (key) {
    try { attempt = await api(path + '/attempts/me',user,undefined,'GET',{'Idempotency-Key':key}) }
    catch (e) { if (!(e instanceof RequestError && e.code === 'ATTEMPT_UNKNOWN')) throw e }
  }
  const record = await api<{status:string;cancelled:boolean} | null>(path + '/attendance/me',user)
  if (record) return (record.cancelled ? '취소된 회차 · ' : '') + labels[record.status] + ' 확정'
  return attempt?.message ?? (key ? '아직 확정된 결과가 없습니다. 잠시 후 다시 조회하세요.' : '아직 제출된 출석 기록이 없습니다.')
}

export const attendanceFacade = {
  begin(path:string,user:User) { return api<Challenge>(path+'/challenges',user,{},'POST') },
  submit:submitAttendance,
  result:checkResult,
}
