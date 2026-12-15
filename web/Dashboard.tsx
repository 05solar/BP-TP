import { useEffect, useState } from 'react'
import type { Firestore } from 'firebase/firestore'
import { BookOpen, ChevronRight, Plus, RefreshCw } from 'lucide-react'
import type { Account } from '../shared/account'
import type { Course, JoinRequest, Member, PendingCourse, Session } from '../shared/courses'
import { api, message, type SignedIn } from './firebase'
import { CourseDialog, type DialogSpec } from './CourseDialog'
import { FacePanel } from './FacePanel'
import { CourseTools, Members, Sessions } from './CoursePanels'

const results: Record<string, string> = {
  present: '출석', late: '지각', absent: '결석', excused: '공결',
}
export type SessionRow = Session & { result?: string; roster?: JoinRequest[] }
type Details = { course: Course; rows: SessionRow[]; members: Member[]; requests: JoinRequest[] }
type Listing = { items: Course[]; pending?: PendingCourse[] }
let store: Firestore | undefined

async function detail({ emulators, user }: SignedIn, id: string, teacher: boolean): Promise<Details> {
  const route = '/courses/' + id
  const course = await api<Course>(route, user)
  const [sessions, members, requests] = await Promise.all([
    api<{items: Session[]}>(route + '/sessions', user),
    teacher ? api<{items: Member[]}>(route + '/members', user) : { items: [] },
    teacher ? api<{items: JoinRequest[]}>(route + '/join-requests', user) : { items: [] },
  ])
  const { getFirestore, connectFirestoreEmulator, collection, doc, getDocFromServer, getDocsFromServer } =
    await import('firebase/firestore')
  if (!store) {
    store = getFirestore()
    if (emulators) connectFirestoreEmulator(store, '127.0.0.1', 8080)
  }
  const db = store
  const rows = await Promise.all(sessions.items.map(async session => {
    if (session.status === 'draft') return session
    const roster = teacher && session.rosterCount !== undefined
      ? (await api<{items: JoinRequest[]}>(route + '/sessions/' + session.id + '/roster', user)).items : undefined
    if (session.status === 'cancelled') return { ...session, roster }
    const records = collection(db, 'courses', id, 'sessions', session.id, 'attendance')
    if (teacher) {
      const snapshot = await getDocsFromServer(records)
      const ids = roster && new Set(roster.map(r => r.studentUid))
      const count = snapshot.docs.filter(d => (!ids || ids.has(d.id)) && d.get('studentUid') === d.id).length
      return { ...session, roster, result: '기록 ' + count + '건' }
    }
    const snapshot = await getDocFromServer(doc(records, user.uid))
    return { ...session, result: snapshot.exists() ? results[snapshot.get('status')] :
      session.finalizeState === 'running' && session.eligible ? '결석 확정 중' : session.eligible ? '미인증' : '명단 제외' }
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
  const summary = course?.summary
  function reload() {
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
          : <Sessions {...details} reload={reload} user={user} teacher={teacher} open={setDialog} />)}
    </section>
    {course?.status === 'active' && (!teacher || tab === 'members') && <FacePanel key={course.id} courseId={course.id} user={user} teacher={teacher} />}
    {id !== null && <a className="back" href={home}>수업 목록으로 돌아가기</a>}
    {dialog && <CourseDialog spec={dialog} user={user} close={() => setDialog(undefined)}
      saved={() => dialog.method === 'DELETE' && dialog.path === '/courses/' + id ? location.replace(home) : reload()} />}
  </main>
}
