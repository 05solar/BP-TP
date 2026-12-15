import { useEffect, useState } from 'react'
import { Copy, Plus } from 'lucide-react'
import { inWindow, transition, type Course, type Member, type JoinRequest, type Action } from '../../shared/courses'
import { koreanTime, type DialogSpec } from './CourseDialog'
import type { SessionRow } from './Dashboard'
import { attendanceFacade } from '../attendance/check-in'
import { message } from '../auth/firebase'
import { AttendancePanel } from '../attendance/AttendancePanel'
import { Capture } from '../attendance/Capture'
import type { User } from 'firebase/auth'

type Controls = { course: Course; open: (dialog: DialogSpec) => void }
const label = { draft: '초안', open: '진행 중', closed: '종료', cancelled: '취소' }

export function CourseTools({ course, open }: Controls) {
  const [copied, setCopied] = useState('')
  const path = '/courses/' + course.id
  const version = course.version
  const draft = course.status === 'draft'
  if (course.status === 'archived') return <p className="archive-note">보관된 수업은 조회만 가능합니다.</p>
  return <div className="actions course-tools">
    {draft ? <button onClick={() => open({ path, version, title: '수업을 활성화할까요?', method: 'PATCH',
      body: { status: 'active' }, submit: '활성화', hint: '활성화하면 수강 신청을 받을 수 있어요. 이후에는 삭제 대신 보관할 수 있어요.' })}>수업 활성화</button>
      : <button onClick={async () => {
        try { await navigator.clipboard.writeText(course.id); setCopied('복사 완료') }
        catch { setCopied('위의 수업 ID를 직접 복사하세요.') }
      }}><Copy size={16} />{copied || '수업 ID 복사'}</button>}
    <button className="secondary" onClick={() => open({ path, version, kind: 'title', method: 'PATCH',
      initial: course.title, title: '수업명 수정', submit: '변경 저장' })}>수업명 수정</button>
    <button className="secondary" onClick={() => open(draft ? { path, version, method: 'DELETE', danger: true,
      title: '수업 초안을 삭제할까요?', submit: '삭제하기', hint: '삭제한 수업은 복구할 수 없어요.' }
      : { path, version, method: 'PATCH', title: '수업을 보관할까요?', body: { status: 'archived' },
        submit: '보관하기', hint: '신청 대기 목록을 정리하고 수업을 읽기 전용으로 전환합니다. 출석 기록은 유지됩니다.' })}>
      {draft ? '수업 삭제' : '수업 보관'}</button>
  </div>
}

export function Members({ course, open, requests, members }: Controls & { requests: JoinRequest[]; members: Member[] }) {
  const [search, setSearch] = useState('')
  const path = '/courses/' + course.id
  const matches = (m: JoinRequest) => [m.studentNo, m.studentUid, m.displayName].some(x => x.includes(search.trim()))
  const identity = (m: JoinRequest) => <div><strong>{m.displayName} · {m.studentNo}</strong><small>UID {m.studentUid}</small></div>
  const decision = (m: JoinRequest, accept: boolean) => open({
    path: path + '/join-requests/' + m.studentUid + '/decision', method: 'POST',
    body: { decision: accept ? 'accept' : 'reject', studentNo: m.studentNo },
    title: accept ? '수강생으로 등록할까요?' : '신청을 거절할까요?',
    hint: m.displayName + ' · ' + m.studentNo + ' · UID ' + m.studentUid,
    submit: accept ? '등록하기' : '거절하기', danger: !accept,
  })
  const pending = requests.filter(matches)
  const enrolled = members.filter(matches)
  return <section className="people">
    <input type="search" placeholder="이름, 학번 또는 UID로 검색" aria-label="수강생 검색"
      value={search} onChange={e => setSearch(e.target.value)} />
    <h3>수강 신청 · {pending.length}</h3>
    {!pending.length && <p>대기 중인 신청이 없어요.</p>}
    {pending.map(m => <div className="line item" key={m.studentUid}>
      {identity(m)}
      <div className="actions"><button onClick={() => decision(m,true)}>승인</button>
        <button className="secondary" onClick={() => decision(m,false)}>거절</button></div>
    </div>)}
    <h3>등록 명단 · {enrolled.length}</h3>
    {!enrolled.length && <p>표시할 수강생이 없어요.</p>}
    {enrolled.map(m => <div key={m.studentUid} className="line item">{identity(m)}
      {m.status === 'inactive' ? <span>비활성</span> : course.status === 'active' &&
        <button className="secondary" onClick={() => open({
          path: path + '/members/' + m.studentUid, version: m.version, method: 'PATCH', body: { status: 'inactive' },
          title: '수강을 비활성화할까요?', hint: m.displayName + ' 학생의 출석 기록은 남고 새 인증은 중단됩니다.',
          danger: true, submit: '비활성화',
        })}>수강 비활성화</button>}
    </div>)}
  </section>
}

export function Sessions({ course, rows, teacher, open, user, reload }: Controls & { rows: SessionRow[]; teacher: boolean; user: User; reload: () => void }) {
  const path = '/courses/' + course.id + '/sessions'
  const active = course.status === 'active'
  const [now, setNow] = useState(Date.now)
  const [report,setReport] = useState<string>()
  const [checking,setChecking] = useState<string>()
  const [results,setResults] = useState<Record<string,string>>({})
  const [selected, setSelected] = useState<string>()
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(interval)
  }, [])
  function actions(s: SessionRow) {
    const base = { path: path + '/' + s.id, version: s.version }
    function reason(action: Action) {
      return transition(s, action, now, course.summary?.members ?? 0).error
    }
    const draft = s.status === 'draft'
    const blocked = draft ? reason('open') : s.status === 'open' ? reason('close') : null
    const command = (action: 'open' | 'close' | 'cancel', title: string, submit: string, hint?: string) =>
      open({ ...base, path: base.path + '/' + action, title, submit, hint, command: true, method: 'POST',
        ...(action === 'cancel' && { kind: 'reason', danger: true }) })
    return <>
      <div className="actions">
        {draft && <>
          <button disabled={!!blocked} onClick={() => command('open', '회차를 개설할까요?', '개설하기',
            '현재 활성 수강생을 확정합니다. 개설 후에는 설정을 변경할 수 없으며, 이후 추가한 학생은 다음 회차부터 참여합니다.')}>회차 개설</button>
          <button className="secondary" onClick={() => open({ ...base, kind: 'session', session: s, method: 'PATCH',
            title: '회차 수정', submit: '변경 저장' })}>수정</button>
          <button className="secondary" onClick={() => open({ ...base, method: 'DELETE', danger: true,
            title: '회차 초안을 삭제할까요?', submit: '삭제하기' })}>삭제</button>
        </>}
        {s.status === 'open' && <button disabled={!!blocked} onClick={() => command('close', '회차를 종료할까요?', '종료하기')}>회차 종료</button>}
        {!reason('cancel') && <button className="secondary" onClick={() =>
          command('cancel', '회차를 취소할까요?', '취소 확정', '기록은 유지하고 집계에서 제외합니다.')}>회차 취소</button>}
      </div>
      {blocked && <small>{blocked}</small>}
      {!draft && <small>{reason('edit')}</small>}
    </>
  }
  return <>
    {teacher && active && <div className="line add-session"><small>한국 시간 기준</small>
      <button onClick={() => open({ path, method: 'POST', kind: 'session', title: '새 회차 만들기',
        number: Math.max(0, ...rows.map(s => s.number)) + 1, submit: '회차 저장' })}>
        <Plus size={17} />회차 추가</button></div>}
    {!rows.length && <div className="notice">
      <h3>등록된 회차가 없어요.</h3>
      {teacher && !active && course.status === 'draft' && <p>먼저 수업을 활성화해 주세요.</p>}
    </div>}
    {rows.map(s => <article key={s.id} className="session-row">
      <div className="line"><h3>{s.number}회차 · {s.placeName}</h3>
        <span className={'badge ' + s.status}>{label[s.status]}{teacher && s.status !== 'cancelled' && s.result && ' · ' + s.result}</span>
      </div>
      <small>시작 {koreanTime(s.startsAt).replace('T',' ')} · 지각 {koreanTime(s.lateAt).replace('T',' ')} · 종료 {koreanTime(s.endsAt).replace('T',' ')}</small>
      <small>반경 {s.radiusM}m · 정확도 {s.maxAccuracyM}m 이내
        {teacher && s.rosterCount !== undefined && ' · 개설 명단 ' + s.rosterCount + '명'}</small>
      {teacher && <small>위도 {s.latitude} · 경도 {s.longitude}</small>}
      {teacher && s.roster && <details className="roster">
        <summary>개설 당시 명단 보기</summary>
        {s.roster.map(m => <small key={m.studentUid}>{m.displayName} · {m.studentNo} · UID {m.studentUid}</small>)}
      </details>}
      {teacher && s.roster && <div><button className="secondary" aria-expanded={report===s.id}
        onClick={() => setReport(report===s.id ? undefined : s.id)}>회차 출석부</button>
        {report===s.id && (s.records ? <AttendancePanel key={s.id} user={user} roster={s.roster} records={s.records}
          path={path+'/'+s.id} editable={active && (s.status==='open' || (s.status==='closed' && s.finalizeState==='done'))} /> :
          <p>서버 연결을 확인하고 있습니다.</p>)}</div>}
      {!teacher && s.corrected && <small>교수 정정</small>}
      {!teacher && s.result && <div className="course-row"><strong>내 출석</strong><span>{s.result}</span></div>}
      {!teacher && s.status === 'open' && <small>{!s.eligible ? '개설 당시 수강 명단에 포함되지 않았어요.' :
        inWindow(s,now) ? '인증 시간 내' : '인증 시간 외'}</small>}
      {s.finalizeState === 'running' && <small>결석 확정 중</small>}
      {teacher && active && actions(s)}
      {!teacher && s.eligible && <div className="actions">
        {inWindow(s,now) && s.result === '미인증' && <button onClick={() => {
          setSelected(undefined); setChecking(checking === s.id ? undefined : s.id)
        }}>{checking === s.id ? '인증 닫기' : '출석 인증 시작'}</button>}
        <button className="secondary" onClick={async () => {
          try { const result = await attendanceFacade.result(path + '/' + s.id,user); setResults(v => ({...v,[s.id]:result})) }
          catch (e) { setResults(v => ({...v,[s.id]:message(e)})) }
        }}>서버 결과 조회</button>
      </div>}
      {results[s.id] && <p role="status">{results[s.id].endsWith(' 확정') && s.records?.[user.uid] ?
        (s.status === 'cancelled' ? '취소된 회차 · ' : '') + s.result + ' 확정' : results[s.id]}</p>}
      {checking === s.id && inWindow(s,now) && <Capture user={user} path={path + '/' + s.id} attendance onSaved={reload} />}
      {!teacher && s.eligible && inWindow(s,now) && <div>
        <button onClick={() => { setChecking(undefined); setSelected(selected === s.id ? undefined : s.id) }}>
          {selected === s.id ? '점검 닫기' : '촬영·위치 점검'}</button>
        {selected === s.id && <Capture user={user} path={path + '/' + s.id} />}
      </div>}
    </article>)}
  </>
}
