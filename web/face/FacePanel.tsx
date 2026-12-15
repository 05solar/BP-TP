import { useEffect, useState } from 'react'
import type { User } from 'firebase/auth'
import { api, message } from '../auth/firebase'
import { Capture } from '../attendance/Capture'

type Status = {registered:boolean; profileId:string|null}
export function FacePanel({user}:{user:User}) {
  const [status,setStatus]=useState<Status>()
  const [version,refresh]=useState(0)
  const [error,setError]=useState('')
  const [camera,setCamera]=useState(false)
  const [deleting,setDeleting]=useState(false)
  useEffect(() => {
    let active=true
    setError('')
    api<Status>('/me/face',user).then(v=>{if(active)setStatus(v)})
      .catch(e=>{if(active)setError(message(e))})
    return ()=>{active=false}
  },[user,version])
  async function remove() {
    if (!status?.profileId || !window.confirm('내 모든 수업에서 사용하는 기준 얼굴을 삭제할까요?')) return
    setDeleting(true)
    try {
      await api('/me/face',user,undefined,'DELETE',{'If-Match':'"'+status.profileId+'"'})
      setStatus({registered:false,profileId:null});setCamera(false);setError('')
    } catch(e) {setError(message(e))} finally {setDeleting(false)}
  }
  return <section className="panel profile-face" id="face" aria-labelledby="face-heading">
    <h2 id="face-heading">출석용 얼굴</h2>
    {status && <p role="status">{status.registered ? '등록 완료 · 수강 중인 수업에서 바로 인증할 수 있어요.' : '출석 인증에 사용할 본인의 얼굴을 등록하세요.'}</p>}
    {error && <p role="alert">{error} <button onClick={()=>refresh(n=>n+1)}>다시 확인</button></p>}
    {status && <div className="actions">
      <button disabled={deleting} aria-expanded={camera} onClick={()=>setCamera(!camera)}>{camera?'촬영 닫기':status.registered?'얼굴 다시 등록':'얼굴 등록'}</button>
      {status.profileId && <button className="secondary" disabled={deleting} onClick={remove}>등록 삭제</button>}
    </div>}
    {camera && <Capture user={user} path="/me/face" enrollment onSaved={()=>{setCamera(false);refresh(n=>n+1)}} />}
  </section>
}
