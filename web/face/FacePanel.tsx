import { useEffect, useState } from 'react'
import type { User } from 'firebase/auth'
import { api, message } from '../auth/firebase'
import { faceFetch } from './face-client'
import { Capture } from '../attendance/Capture'

type Status = { approved: boolean; enrollmentId: string | null; profileId: string | null; decision: string | null }
type Candidate = { id: string; displayName: string; studentNo: string }

export function FacePanel({ user, courseId, teacher }: { user: User; courseId: string; teacher: boolean }) {
  const path = '/courses/' + courseId + '/face'
  const [status,setStatus] = useState<Status>()
  const [list,setList] = useState<Candidate[]>()
  const [review,setReview] = useState<{ id: string; url: string }>()
  const [checked,setChecked] = useState(false)
  const [version,refresh] = useState(0)
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const [camera,setCamera] = useState(false)
  useEffect(() => {
    let active = true
    setError('')
    if (teacher) api<{items:Candidate[]}>(path + '/enrollments',user).then(r => active && setList(r.items)).catch(e => active && setError(message(e)))
    else api<Status>(path + '/me',user).then(r => active && setStatus(r)).catch(e => active && setError(message(e)))
    return () => { active = false }
  }, [user,path,teacher,version])
  const [blob,setBlob] = useState<{id:string; photo:Blob}>()
  useEffect(() => {
    if (!blob) { setReview(undefined); return }
    const url = URL.createObjectURL(blob.photo)
    setReview({ id:blob.id,url })
    return () => URL.revokeObjectURL(url)
  },[blob])
  async function run(task: () => Promise<void>) {
    setBusy(true); setError('')
    try { await task() } catch (e) { setError(message(e)) } finally { setBusy(false) }
  }
  async function mutate(url:string, body?:object) {
    await api(path + url,user,body,body ? 'POST' : 'DELETE')
    setBlob(undefined); setChecked(false); setCamera(false); refresh(v => v + 1)
  }
  return <section className="panel"><h2>{teacher ? '기준 얼굴 승인' : '내 기준 얼굴'}</h2>
    {error && <p role="alert">{error}</p>}
    {teacher ? <>
      {list?.length === 0 && <p>승인 대기 중인 학생이 없습니다.</p>}
      {list?.map(c => <div key={c.id}><strong>{c.displayName} · {c.studentNo}</strong>
        <button disabled={busy} onClick={() => run(async () => {
          setBlob(undefined); setChecked(false)
          const response = await faceFetch(user,path + '/enrollments/' + c.id + '/photo')
          setBlob({ id:c.id,photo:await response.blob() })
        })}>후보 사진 보기</button>
        {review?.id === c.id && <div className="capture-panel"><img src={review.url} alt="대면 확인용 후보 사진" />
          <label><input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)} />학생의 신원과 사진을 대면 확인했습니다.</label>
          <div className="actions">{['approve','reject'].map(choice => <button key={choice}
            disabled={busy || (choice === 'approve' && !checked)} onClick={() => run(() =>
              mutate('/enrollments/' + c.id + '/decision',{decision:choice,inPersonChecked:checked}))}>
            {choice === 'approve' ? '얼굴 승인' : '얼굴 거절'}</button>)}
            <button onClick={() => setBlob(undefined)}>사진 닫기</button></div></div>}
      </div>)}</> : status && <>
      <p>{status.approved ? '승인된 기준 얼굴이 있습니다.' : '사용 가능한 기준 얼굴이 없습니다.'}
        {status.enrollmentId ? ' 새 후보가 승인 대기 중입니다.' : status.decision === 'reject' && ' 최근 등록 요청이 거절됐습니다.'}</p>
      <div className="actions">{status.enrollmentId ? <button disabled={busy} onClick={() => run(() =>
        mutate('/enrollments/' + status.enrollmentId))}>등록 요청 취소</button> :
        <button onClick={() => setCamera(!camera)}>{camera ? '등록 닫기' : status.profileId ? '얼굴 재등록' : '얼굴 등록'}</button>}
        {status.profileId && <button disabled={busy} onClick={() => {
          if (window.confirm('기준 얼굴과 대기 후보를 삭제할까요?')) void run(() => mutate('/profiles/' + status.profileId))
        }}>기준 얼굴 삭제</button>}</div>
      {camera && !status.enrollmentId && <Capture user={user} path={path} enrollment onSaved={() => {
        setCamera(false); refresh(v => v + 1)
      }} />}</>}
    <button className="secondary" disabled={busy} onClick={() => { setBlob(undefined); refresh(v => v + 1) }}>등록 상태 갱신</button>
  </section>
}
