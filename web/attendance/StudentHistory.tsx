import { useEffect, useState } from 'react'
import type { User } from 'firebase/auth'
import { attendanceLabels, type HistoryRow } from '../../shared/attendance'
import { api, message } from '../auth/firebase'
import { useAttendance } from './useAttendance'
import { koreanTime } from '../courses/CourseDialog'

export function StudentHistory({user,emulators}:{user:User;emulators:boolean}) {
  const [rows,setRows] = useState<HistoryRow[]>([])
  const [error,setError] = useState('')
  const [loading,setLoading] = useState(true)
  const [refresh,update] = useState(0)
  useEffect(() => {
    let active=true
    setLoading(true);setError('')
    api<{items:HistoryRow[]}>('/me/history',user).then(r => {if (active) setRows(r.items)})
      .catch(e => {if (active) setError(message(e))}).finally(() => {if (active) setLoading(false)})
    return () => {active=false}
  },[user,refresh])
  const path = (r:HistoryRow) => 'courses/'+r.courseId+'/sessions/'+r.sessionId
  const {feeds,online,retry} = useAttendance(rows.map(path),user.uid,false,emulators)
  return <section className="panel" aria-label="내 출석 이력"><h2>내 출석 이력</h2>
    <button onClick={() => {update(n=>n+1);retry()}}>이력 새로고침</button>
    {error ? <p role="alert">{error}</p> : loading ? <p>조회 중…</p> : !rows.length ? <p>확정된 출석 기록이 없습니다.</p> :
      rows.map(r => {
        const feed=feeds[path(r)], current=feed?.records[user.uid] ?? r
        return <article className="item" key={path(r)}><strong>{r.title} · {r.number}회차</strong>
          {r.archived && ' · 보관 수업'}{r.cancelled && ' · 취소 회차'}
          {feed?.error ? <p role="alert">{feed.error}</p> : <p>{attendanceLabels[current.status]}{current.corrected && ' · 교수 정정'}
            {current.updatedAt && ' · '+koreanTime(current.updatedAt).replace('T',' ')+' KST'}</p>}
          {(!online || feed?.connection !== '실시간 연결') && <small>{online ? feed?.connection ?? '연결 중' : '서버 재연결 중'}</small>}
        </article>})}
  </section>
}
