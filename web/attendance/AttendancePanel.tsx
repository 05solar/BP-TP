import { useEffect, useState, type FormEvent } from 'react'
import type { User } from 'firebase/auth'
import { attendanceLabels, type AttendanceStatus, type AttendanceView, type AuditEntry } from '../../shared/attendance'
import type { JoinRequest } from '../../shared/courses'
import { api, message, RequestError } from '../auth/firebase'
import { koreanTime } from '../courses/CourseDialog'

type Props = {path:string; user:User; roster:JoinRequest[]; records:Record<string,AttendanceView>; editable:boolean}
const time = (iso:string|null) => iso ? koreanTime(iso).replace('T',' ')+' KST' : '—'

function Correction({path,user,studentName,initial,latest,close}:{path:string;studentName:string;user:User;initial:AttendanceView;latest:AttendanceView;close:()=>void}) {
  const [version,setVersion] = useState(initial.version)
  const [choice,setChoice] = useState<AttendanceStatus | ''>('')
  const [reason,setReason] = useState('')
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const [conflict,setConflict] = useState(false)
  const [key,setKey] = useState(() => crypto.randomUUID())
  async function save(e:FormEvent) {
    e.preventDefault()
    if (busy || !choice || !reason.trim()) return
    setBusy(true)
    try {
      await api(path,user,{status:choice,expectedVersion:version,reason:reason.trim()},'POST',{'Idempotency-Key':key})
      close()
    } catch (err) {
      setError(message(err))
      if (err instanceof RequestError && err.code === 'VERSION_CONFLICT') setConflict(true)
    } finally { setBusy(false) }
  }
  return <form className="correction-form" onSubmit={save}>
    <h4>{studentName} 출석 정정</h4>
    <p>현재 {attendanceLabels[latest.status]} · 버전 {latest.version}</p>
    <label>정정 상태<select autoFocus value={choice} onChange={e => {setChoice(e.target.value as AttendanceStatus);setKey(crypto.randomUUID())}}>
      <option value="">상태 선택</option>{Object.entries(attendanceLabels).filter(([k]) => k !== latest.status).map(([k,v]) =>
        <option key={k} value={k}>{v}</option>)}</select></label>
    <label>정정 사유<textarea maxLength={500} required value={reason} onChange={e => {setReason(e.target.value);setKey(crypto.randomUUID())}} /></label>
    {error && <p role="alert">{error}</p>}
    {conflict && <button type="button" disabled={latest.version === version} onClick={() => {
      setVersion(latest.version);setConflict(false);setChoice('');setError('');setKey(crypto.randomUUID())
    }}>최신 상태 재확인</button>}
    <button disabled={busy || conflict || !reason.trim() || !choice || choice === latest.status}>정정 저장</button>
    <button type="button" className="secondary" disabled={busy} onClick={close}>닫기</button>
  </form>
}

export function AttendancePanel({path,user,roster,records,editable}:Props) {
  const [editor,setEditor] = useState<{uid:string;initial:AttendanceView}>()
  const [audit,setAudit] = useState<string>()
  const [entries,setEntries] = useState<AuditEntry[]>()
  const [error,setError] = useState('')
  const auditVersion = audit && records[audit]?.version
  useEffect(() => {
    let active = true
    setEntries(undefined);setError('')
    if (audit) api<{items:AuditEntry[]}>(path+'/attendance/'+audit+'/corrections',user)
      .then(r => active && setEntries(r.items)).catch(e => active && setError(message(e)))
    return () => { active=false }
  },[path,user,audit,auditVersion])
  const counts = {present:0,late:0,absent:0,excused:0,pending:0,excluded:0}
  let newest = ''
  for (const person of roster) {
    const r = records[person.studentUid]
    counts[r?.status ?? (person.excluded ? 'excluded' : 'pending')]++
    if (r?.updatedAt && r.updatedAt > newest) newest = r.updatedAt
  }
  return <section aria-label="학생별 출석 현황">
    <p>{Object.entries({...attendanceLabels,pending:'미인증',excluded:'대상 제외'}).map(([k,v]) =>
      v+' '+counts[k as keyof typeof counts]+'명').join(' · ')}</p>
    <p>최근 변경 {time(newest)}</p>
    <div className="attendance-table"><table><caption>회차 출석부</caption><thead><tr>
      <th>학생</th><th>상태</th><th>변경 시각</th><th>관리</th></tr></thead><tbody>
      {roster.map(person => {
        const uid=person.studentUid, r=records[uid]
        return <tr key={uid}><th scope="row">{person.displayName}<small>{person.studentNo}</small></th>
          <td>{r ? attendanceLabels[r.status] : person.excluded ? '대상 제외' : '미인증'}</td><td>{time(r?.updatedAt ?? null)}</td>
          <td>{r && <>{editable && <button onClick={() => setEditor({uid,initial:r})}>출석 정정</button>}
            <button className="secondary" onClick={() => setAudit(audit===uid ? undefined : uid)}>정정 이력</button></>}</td></tr>
      })}</tbody></table></div>
    {editable && editor && records[editor.uid] && <Correction key={editor.uid} path={path+'/attendance/'+editor.uid+'/corrections'}
      studentName={roster.find(p => p.studentUid===editor.uid)?.displayName ?? ''} user={user} initial={editor.initial} latest={records[editor.uid]} close={() => setEditor(undefined)} />}
    {audit && <section aria-label="감사 기록"><h4>{roster.find(r => r.studentUid===audit)?.displayName} 정정 이력</h4>
      {error ? <p role="alert">{error}</p> : !entries ? <p>조회 중…</p> : entries.length===0 ? <p>정정 이력이 없습니다.</p> :
        entries.map(e => <p key={e.requestId}>{attendanceLabels[e.before]} → {attendanceLabels[e.after]} · {e.reason}
          <small>{time(e.createdAt)} · 교수 {e.actorUid} · 요청 {e.requestId}</small></p>)}</section>}
  </section>
}
