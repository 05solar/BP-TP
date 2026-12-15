import type { User } from 'firebase/auth'
import { api, RequestError } from '../auth/firebase'
import { locationCheck } from '../devices/checks'

export type Challenge = {challengeId:string;nonce:string;expiresAt:string}
const keyName = (path:string,user:User) => 'check-in:' + user.uid + ':' + path
const labels:Record<string,string> = {present:'출석',late:'지각',absent:'결석',excused:'공결'}

async function submitAttendance(path:string,user:User,challenge:Challenge,photo:string,maxAccuracyM?:number) {
  const token = await user.getIdToken()
  const bytes = await (await fetch(photo)).blob()
  const pos = await locationCheck(maxAccuracyM)
  const {latitude,longitude,accuracy} = pos.coords
  const form = new FormData()
  form.set('metadata',JSON.stringify({challengeId:challenge.challengeId,nonce:challenge.nonce,
    location:{latitude,longitude,accuracyM:accuracy,measuredAt:pos.timestamp}}))
  form.set('photo',bytes,'camera.jpg')
  const key = crypto.randomUUID()
  sessionStorage.setItem(keyName(path,user),key)
  try {
    const res = await fetch('/api' + path + '/check-ins',{method:'POST',headers:{Authorization:'Bearer ' + token,
      'Idempotency-Key':key},body:form,cache:'no-store',signal:AbortSignal.timeout(35000)})
    const body = await res.json()
    if (!res.ok) throw new RequestError(body.error)
    return labels[body.data.status] + ' 확정'
  } catch (error) {
    if (error instanceof RequestError) throw error
    return checkResult(path,user)
  }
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
  throw new Error(attempt?.message ?? '출석 확정을 확인하지 못했어요. 연결 상태를 확인해 주세요.')
}

export const attendanceFacade = {
  begin(path:string,user:User) { return api<Challenge>(path+'/challenges',user,{},'POST') },
  submit:submitAttendance,
  result:checkResult,
}
