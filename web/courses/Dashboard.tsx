import { useEffect, useState } from 'react'
import { useAttendance } from '../attendance/useAttendance'
import { StudentHistory } from '../attendance/StudentHistory'
import { attendanceLabels, type AttendanceView } from '../../shared/attendance'
import { BookOpen, ChevronRight, ChevronDown, CalendarCheck, Plus, RefreshCw } from 'lucide-react'
import type { Account } from '../../shared/account'
import type { Course, JoinRequest, Member, PendingCourse, Session } from '../../shared/courses'
import { api, message, type SignedIn } from '../auth/firebase'
import { CourseDialog, type DialogSpec } from './CourseDialog'
import { FacePanel } from '../face/FacePanel'
import { CourseTools, Members, Sessions } from './CoursePanels'

export type SessionRow = Session & { result?: string; records?:Record<string,AttendanceView>; corrected?:boolean; roster?: JoinRequest[] }
type Details = { course: Course; rows: SessionRow[]; members: Member[]; requests: JoinRequest[] }
type Listing = { items: Course[]; pending?: PendingCourse[] }


async function detail({ user }: SignedIn, id: string, teacher: boolean): Promise<Details> {
  const route = '/courses/' + id
  const course = await api<Course>(route, user)
  const [sessions, members, requests] = await Promise.all([
    api<{items: Session[]}>(route + '/sessions', user),
    teacher ? api<{items: Member[]}>(route + '/members', user) : { items: [] },
    teacher ? api<{items: JoinRequest[]}>(route + '/join-requests', user) : { items: [] },
  ])
  const rows = await Promise.all(sessions.items.map(async session => {
    if (!teacher || session.rosterCount === undefined || session.status === 'draft') return session
    const roster = await api<{items:JoinRequest[]}>(route + '/sessions/' + session.id + '/roster',user)
    return {...session,roster:roster.items}
  }))
  return { course, rows, members: members.items, requests: requests.items }
}

export function Dashboard({ account, path, emulators, user }: SignedIn & { account: Account; path: string }) {
  const [listing, setListing] = useState<Listing>()
  const [details, setDetails] = useState<Details>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const [dialog, setDialog] = useState<DialogSpec>()
  const [tab, setTab] = useState<'sessions'|'members'>('sessions')
  const teacher = account.role === 'teacher'
  const home = '/' + account.role
  const id = path === home ? null : path.slice((home + '/courses/').length)
  const course = details?.course
  const [history,setHistory] = useState(false)
  const [sessionFilter,setSessionFilter] = useState('')
  const visible = details?.rows.filter(s => !sessionFilter || s.id === sessionFilter) ?? []
  const subscribed = !loading && details?.course.id === id && tab !== 'members' ? visible.filter(s => s.status !== 'draft') : []
  const pathFor = (sid:string) => 'courses/'+id+'/sessions/'+sid
  const {feeds,online,retry} = useAttendance(subscribed.map(s => pathFor(s.id)),user.uid,teacher,emulators)
  const rows = visible.map(s => {
    const feed=feeds[pathFor(s.id)]
    if (feed?.error) return {...s,records:undefined,result:undefined,corrected:false}
    if (!feed || feed.connection !== '실시간 연결') return s
    const mine=feed.records[user.uid]
    const count=s.roster ? s.roster.filter(p => feed.records[p.studentUid]).length : Object.keys(feed.records).length
    return {...s,records:feed.records,corrected:mine?.corrected,result:teacher ? '기록 '+count+'건' :
      mine ? attendanceLabels[mine.status] : s.finalizeState === 'running' && s.eligible ? '결석 확정 중' : s.eligible ? '미인증' : '명단 제외'}
  })
  let summary = sessionFilter ? undefined : course?.summary
  if (summary && subscribed.length && subscribed.every(s => feeds[pathFor(s.id)]?.connection === '실시간 연결')) {
    summary = {...summary,present:0,late:0,absent:0,excused:0}
    for (const row of rows) {
      if (!row.records || row.status === 'cancelled') continue
      const ids = row.roster?.map(p => p.studentUid) ?? Object.keys(row.records)
      for (const uid of ids) { const record=row.records[uid]; if (record) summary[record.status]++ }
    }
  }
  const feedError=Object.values(feeds).find(f => f.error)?.error
  const connecting=!online || subscribed.some(s => feeds[pathFor(s.id)]?.connection !== '실시간 연결')
  function reload() {
    setSessionFilter('')
    setDialog(undefined)
    setAttempt(n => n + 1)
  }
  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    async function load() {
      if (id === null) {
        const data = await api<Listing>('/courses', user)
        if (active) setListing(data)
      } else if (/^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
        const data = await detail({ user, emulators }, id, teacher)
        if (active) setDetails(data)
      } else setError('잘못된 수업 주소입니다.')
    }
    load().catch(e => {
      if (active) { setDetails(undefined); setListing(undefined); setError(message(e)) }
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [emulators, user, id, teacher, attempt])

  const create = () => setDialog(teacher ? { title: '새 수업 만들기', submit: '초안 저장', kind: 'title',
    method: 'POST', path: '/courses', hint: '초안을 만든 뒤 수업을 활성화하면 수강 신청을 받을 수 있어요.' }
    : { title: '수강 신청', submit: '신청하기', kind: 'join', method: 'POST', path: '',
      hint: '교수님이 공유한 수업 ID를 입력하세요. 담당 교수님이 승인하면 수업 목록에 표시됩니다.' })

  return <main className="dashboard courses">
    <section className="intro">
      <div>
        <a className="role" href={home}>{teacher ? '교수' : '학생'} · {account.profile?.displayName}</a>
        <h1>{id !== null ? course?.title ?? '수업 상세' : teacher ? '담당 수업' : '내 수업'}</h1>
        {!id && <p>{teacher ? '수강생과 회차별 출석 현황을 관리하세요.' : '수강 중인 수업의 출석 기록을 확인하세요.'}</p>}
        {course && <p>{course.status === 'draft' ? '초안' : course.status === 'archived' ? '보관' : '운영 중'}
          {teacher && <> · 수업 ID <code>{course.id}</code></>}</p>}
      </div>
      {!id && <img src="/scan.svg" alt="" />}
    </section>
    {!id && !teacher && <section className="history-card">
      <button className="history-toggle" aria-expanded={history} aria-controls="student-history" onClick={() => setHistory(!history)}>
        <CalendarCheck aria-hidden="true" size={21} /><span>내 출석 이력</span><ChevronDown aria-hidden="true" size={18} />
      </button>
      <div id="student-history" hidden={!history}>{history && <StudentHistory user={user} emulators={emulators} />}</div>
    </section>}
    {course && teacher && <CourseTools course={course} open={setDialog} />}
    {summary && <div className="stats">
      <div>수강생<strong>{summary.members}명</strong></div><div>회차<strong>{summary.sessions}회</strong></div>
      <div>출석<strong>{summary.present}건</strong></div><div>지각<strong>{summary.late}건</strong></div>
      <div>결석<strong>{summary.absent}건</strong></div><div>공결<strong>{summary.excused}건</strong></div>
    </div>}
    <section className="panel">
      <div className="line toolbar">
        {id && teacher && course ? <div className="tabs">
          <button aria-pressed={tab === 'sessions'} onClick={() => setTab('sessions')}>수업 회차</button>
          <button aria-pressed={tab === 'members'} onClick={() => setTab('members')}>수강생
            {!!details?.requests.length && <b>{details.requests.length}</b>}</button>
        </div> : <h2>{id ? '수업 회차' : '수업 목록'}</h2>}
        <div className="actions">
          <button className="refresh" disabled={loading} onClick={reload} aria-label="새로고침"><RefreshCw size={17} /></button>
          {!id && <button onClick={create}><Plus size={17} />{teacher ? '수업 만들기' : '수강 신청'}</button>}
        </div>
      </div>
      {details && tab === 'sessions' && details.rows.length > 1 && <label className="session-filter">조회 회차 <select value={sessionFilter}
        onChange={e => setSessionFilter(e.target.value)}><option value="">전체 회차</option>
        {details.rows.map(s => <option key={s.id} value={s.id}>{s.number}회차 · {s.placeName}</option>)}</select></label>}
      {feedError ? <p role="alert">{feedError} <button onClick={retry}>다시 연결</button></p> :
        subscribed.length > 0 && <small role="status">{connecting ? '서버 연결 확인 중…' : '실시간 연결'}</small>}
      {error ? <p className="notice form-error" role="alert">{error}</p> :
        loading ? <p className="notice" role="status">불러오는 중…</p> :
        listing ? <>
          {listing.pending?.map(p => <div className="line item" key={p.id}>
            <strong>{p.title}</strong><span>승인 대기</span>
            <button className="secondary" onClick={() => setDialog({ title: '신청을 취소할까요?', submit: '신청 취소',
              method: 'DELETE', path: '/courses/' + p.id + '/join-requests/me', danger: true })}>신청 취소</button>
          </div>)}
          {listing.items.length === 0 && !listing.pending?.length && <div className="notice"><BookOpen size={36} />
            <h3>{teacher ? '담당 수업이 없어요.' : '수강 중인 수업이 없어요.'}</h3>
            <p>{teacher ? '수업 만들기로 첫 수업을 등록해 주세요.' : '교수님이 공유한 수업 ID로 수강 신청을 해 주세요.'}</p>
          </div>}
          {listing.items.map(c => <a key={c.id} href={home + '/courses/' + c.id} className="course-row">
            <BookOpen /><div><strong>{c.title}</strong>
              {c.summary && <small>수강생 {c.summary.members}명 · 회차 {c.summary.sessions}개 · 출석 기록 {c.summary.records}건</small>}
            </div><span className={'badge ' + c.status}>{c.status === 'draft' ? '초안' : c.status === 'archived' ? '보관' : '운영 중'}</span><ChevronRight /></a>)}
        </> : details && (tab === 'members'
          ? <Members {...details} open={setDialog} />
          : <Sessions {...details} rows={rows} reload={reload} user={user} teacher={teacher} open={setDialog} />)}
    </section>
    {course?.status === 'active' && (!teacher || tab === 'members') && <FacePanel key={course.id} courseId={course.id} user={user} teacher={teacher} />}
    {id !== null && <a className="back" href={home}>수업 목록으로 돌아가기</a>}
    {dialog && <CourseDialog spec={dialog} user={user} close={() => setDialog(undefined)}
      saved={() => dialog.method === 'DELETE' && dialog.path === '/courses/' + id ? location.replace(home) : reload()} />}
  </main>
}
