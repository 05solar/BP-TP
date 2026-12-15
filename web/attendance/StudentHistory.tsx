import { useEffect, useState } from 'react'
import type { User } from 'firebase/auth'
import { attendanceLabels, type HistoryRow } from '../../shared/attendance'
import { api, message } from '../auth/firebase'
import { useAttendance } from './useAttendance'
import { AttendanceBadge } from './AttendanceBadge'
import { RefreshCw } from 'lucide-react'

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
  const courses = new Map<string,HistoryRow[]>()
  for (const row of rows) {
    const group = courses.get(row.courseId)
    if (group) group.push(row)
    else courses.set(row.courseId,[row])
  }
  return <section className="history-body" aria-label="내 출석 이력">
    <button className="refresh history-refresh" aria-label="이력 새로고침" disabled={loading}
      onClick={() => {update(n=>n+1);retry()}}><RefreshCw size={16} aria-hidden="true" /></button>
    {error ? <p role="alert">{error}</p> : loading ? <p>조회 중…</p> : !rows.length ? <p>확정된 출석 기록이 없습니다.</p> :
      Array.from(courses,([id,group]) => <section key={id} className="history-course">
        <h3>{group[0].title}{group[0].archived && <small>보관 수업</small>}</h3>
        <ul>{group.map(r => {
        const feed=feeds[path(r)], current=feed?.records[user.uid] ?? r
        return <li key={path(r)}><div className="history-entry"><span>{r.number}회차{r.cancelled && <small>취소 회차</small>}</span>
          {feed?.error ? <p role="alert">{feed.error}</p> : <AttendanceBadge label={attendanceLabels[current.status]} />}</div>
          {(!online || feed?.connection !== '실시간 연결') && <small>{online ? feed?.connection ?? '연결 중' : '서버 재연결 중'}</small>}
        </li>})}</ul></section>)}
  </section>
}
