import { useEffect, useRef, useState } from 'react'
import type { User } from 'firebase/auth'
import { api, message } from '../auth/firebase'
import { locationCheck } from '../devices/checks'

const verdict: Record<string,string> = {
  INVALID_LOCATION: '측정값을 읽을 수 없어요. 위치를 다시 측정하세요.',
  LOCATION_INACCURATE: '위치 정확도가 부족해요. 창가나 실외에서 다시 측정하세요.',
  LOCATION_STALE: '위치 측정 시각을 확인하고 다시 측정하세요.',
  WINDOW_CLOSED: '인증 가능 시간이 지났거나 회차가 닫혔어요.',
  OUT_OF_RANGE: '허용 반경 밖이에요. 지정 장소에서 다시 측정하세요.',
}

import { attendanceFacade, type Challenge } from './check-in'
import { submitPhoto } from '../face/face-client'

export function Capture({ user, path, enrollment, attendance, onSaved }: { user: User; path: string; attendance?:boolean; enrollment?: boolean; onSaved?: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const generation = useRef(0)
  const [phase, setPhase] = useState<'idle'|'waiting'|'live'>('idle')
  const [photo, setPhoto] = useState('')
  const [cameraStatus, setCameraStatus] = useState('')
  const [locationStatus, setLocationStatus] = useState('')
  const [measuring, setMeasuring] = useState(false)
  const [consent,setConsent] = useState(false)
  const [sending,setSending] = useState(false)
  const challenge = useRef<Challenge | null>(null)
  const submitting = useRef(false)
  async function send() {
    if (submitting.current) return
    submitting.current = true
    setSending(true)
    try {
      if (attendance) {
        if (!challenge.current) return setCameraStatus('새로 촬영하여 인증을 시작하세요.')
        const issued = challenge.current
        challenge.current = null
        setCameraStatus('위치 측정 및 출석 확인 중…')
        setCameraStatus(await attendanceFacade.submit(path,user,issued,photo))
        onSaved?.()
        return
      }
      const destination = enrollment ? path + '/enrollments' : path.split('/sessions/')[0] + '/face/compare'
      await submitPhoto(user,destination,photo,!!enrollment)
      setPhoto('')
      setCameraStatus(enrollment ? '담당 교수에게 승인을 요청했어요.' : '승인 얼굴과 일치합니다.')
      onSaved?.()
    } catch (e) { setCameraStatus((e instanceof Error ? e.message : message(e)) + (attendance ? ' 아래에서 서버 결과를 조회할 수 있어요.' : '')) }
    finally { if (attendance) setPhoto(''); submitting.current = false; setSending(false) }
  }
  function release() {
    stream.current?.getTracks().forEach(t => t.stop())
    stream.current = null
    if (video.current) video.current.srcObject = null
  }
  useEffect(() => {
    const leave = () => { generation.current++; release(); setPhase('idle'); setPhoto(''); setMeasuring(false); setLocationStatus('') }
    window.addEventListener('pagehide', leave)
    return () => { generation.current++; release(); window.removeEventListener('pagehide',leave) }
  }, [])
  async function start() {
    if (phase !== 'idle') return
    const current = generation.current
    setPhase('waiting')
    setCameraStatus('')
    try {
      if (attendance) challenge.current = await attendanceFacade.begin(path,user)
      if (current !== generation.current) return
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported')
      const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal:'user' } }, audio:false })
      if (current !== generation.current || !video.current) { media.getTracks().forEach(t => t.stop()); return }
      stream.current = media
      video.current.srcObject = media
      setPhoto('')
      await video.current.play()
      if (current === generation.current) setPhase('live')
    } catch (e) {
      if (current !== generation.current) return
      release()
      setPhase('idle')
      setCameraStatus(attendance && e instanceof Error && 'code' in e && !(e instanceof DOMException) ? e.message : e instanceof DOMException && e.name === 'NotAllowedError'
        ? '카메라 권한을 허용한 후 다시 시도하세요.' : '카메라 연결과 브라우저 권한을 확인하세요.')
    }
  }
  function shoot() {
    const v = video.current
    if (!v?.videoWidth || !v.videoHeight) return setCameraStatus('영상 준비 중이에요. 잠시 후 다시 촬영하세요.')
    const canvas = document.createElement('canvas')
    canvas.width = v.videoWidth
    canvas.height = v.videoHeight
    const context = canvas.getContext('2d')
    if (!context) return setCameraStatus('사진을 만들 수 없어요.')
    context.drawImage(v,0,0)
    setPhoto(canvas.toDataURL('image/jpeg',0.85))
    setCameraStatus('촬영했어요. 사진을 확인하세요.')
    release()
    setPhase('idle')
  }
  async function measure() {
    const current = generation.current
    setMeasuring(true)
    setLocationStatus('현재 위치를 측정하고 있어요.')
    try {
      const position = await locationCheck()
      if (current !== generation.current) return
      const {latitude,longitude,accuracy} = position.coords
      const r = await api<{code:string; distance?:number; timeStatus?:string}>(path + '/location-check',user,
        {latitude,longitude,accuracy,timestamp:position.timestamp},'POST')
      if (current !== generation.current) return
      const result = r.code === 'OK' ? '위치 조건 충족 · ' + (r.timeStatus === 'late' ? '지각 시간대' : '출석 시간대') : verdict[r.code]
      setLocationStatus((result ?? '다시 측정하세요.') + ' · 정확도 ' + Math.ceil(accuracy) + 'm' +
        (r.distance === undefined ? '' : ' · 지정 장소까지 ' + Math.round(r.distance) + 'm'))
    } catch (e) {
      if (current === generation.current) setLocationStatus(e instanceof Error && !(e instanceof TypeError) ? e.message : message(e))
    } finally { if (current === generation.current) setMeasuring(false) }
  }
  return <section className="capture-panel">
    {enrollment ? <label><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} />
      이 수업의 출석 본인 확인에 동의합니다. 후보 사진은 담당 교수의 대면 확인용으로 최대 24시간 보관하고,
      승인된 특징값은 최대 90일 보관합니다. 이 화면에서 신청 취소와 기준 얼굴 삭제가 가능합니다.</label> :
      <p>{attendance ? '카메라를 켜면 60초 동안 인증할 수 있어요. 촬영 후 현재 위치와 사진을 함께 제출하세요.' : '촬영 후 얼굴 비교와 위치를 각각 점검할 수 있어요. 출석 기록은 생성되지 않습니다.'}</p>}
    <video ref={video} muted playsInline hidden={phase === 'idle'} aria-label="전면 카메라 미리보기" />
    {photo && <img src={photo} alt="방금 촬영한 사진" />}
    <div className="actions">
      {phase === 'live' ? <><button onClick={shoot}>촬영</button>
        <button className="secondary" onClick={() => { release(); setPhase('idle') }}>카메라 끄기</button></> :
        <button onClick={start} disabled={sending || phase === 'waiting'}>{phase === 'waiting' ? '카메라 준비 중…' : photo ? '재촬영' : '카메라 켜기'}</button>}
      {photo && <button disabled={sending || (enrollment && !consent)} onClick={send}>
        {sending ? '처리 중…' : enrollment ? '얼굴 등록 요청' : attendance ? '현재 위치로 출석 제출' : '승인 얼굴과 비교'}</button>}
      {!enrollment && !attendance && <button className="secondary" disabled={measuring} onClick={measure}>{measuring ? '측정 중…' : '현재 위치 측정'}</button>}
    </div>
    <p role="status">{cameraStatus}</p><p role="status">{locationStatus}</p>
  </section>
}
