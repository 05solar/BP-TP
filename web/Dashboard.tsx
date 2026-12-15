import { useEffect, useState } from 'react'
import type { Firestore } from 'firebase/firestore'
import { BookOpen, ChevronRight, RefreshCw } from 'lucide-react'
import type { Account, Course, Session } from '../shared/account'
import { api, message, type SignedIn } from './firebase'

const labels: Record<string, string> = {
  present: '출석', late: '지각', absent: '결석', excused: '공결', open: '진행 중',
  cancelled: '취소', closed: '종료', draft: '초안', active: '운영 중', archived: '보관',
}

type Detail = { title: string; rows: { id: string; name: string; result: string }[] }

let db: Firestore | undefined

async function detail({ emulators, user }: SignedIn, id: string, teacher: boolean): Promise<Detail> {
  const route = '/courses/' + id
  const course = await api<Course>(route, user)
  const { items } = await api<{ items: Session[] }>(route + '/sessions', user)
  const { getFirestore, connectFirestoreEmulator, collection, doc, getDocFromServer, getDocsFromServer } =
    await import('firebase/firestore')
  if (!db) {
    db = getFirestore()
    if (emulators) connectFirestoreEmulator(db, '127.0.0.1', 8080)
  }
  const store = db
  const rows = await Promise.all(items.map(async session => {
    const records = collection(store, 'courses', id, 'sessions', session.id, 'attendance')
    let result = labels[session.status]
    if (!['draft', 'cancelled'].includes(session.status)) {
      if (teacher) {
        const snapshot = await getDocsFromServer(records)
        result += ' · 기록 ' + snapshot.size + '건'
      } else {
        // 본인 문서 한 개만 요청한다. 전체 출석 목록을 내려받지 않는다.
        const snapshot = await getDocFromServer(doc(records, user.uid))
        result = snapshot.exists() ? labels[snapshot.get('status')] : '미인증'
      }
    }
    return { id: session.id, name: session.number + '회차 · ' + session.placeName, result }
  }))
  return { title: course.title, rows }
}

export function Dashboard({ account, path, emulators, user }: SignedIn & { account: Account; path: string }) {
  const [courses, setCourses] = useState<Course[]>()
  const [course, setCourse] = useState<Detail>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const teacher = account.role === 'teacher'
  const home = '/' + account.role
  const id = path === home ? null : path.slice((home + '/courses/').length)
  useEffect(() => {
    let active = true
    setError('')
    setCourse(undefined)
    setCourses(undefined)
    async function load() {
      if (id === null) {
        const { items } = await api<{ items: Course[] }>('/courses', user)
        if (active) setCourses(items)
      } else if (/^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
        const info = await detail({ user, emulators }, id, teacher)
        if (active) setCourse(info)
      } else setError('잘못된 수업 주소입니다.')
    }
    load().catch(e => { if (active) setError(message(e)) })
    return () => { active = false }
  }, [emulators, user, id, teacher, attempt])

  return <main className="dashboard">
    <section className="intro">
      <div>
        <a className="role" href={home}>{teacher ? '교수' : '학생'} · {account.profile?.displayName}</a>
        <h1>{id !== null ? course?.title ?? '수업 상세' : teacher ? '담당 수업' : '내 수업'}</h1>
        <p>{id !== null ? '회차별 출석 기록을 확인하세요.' :
          teacher ? '담당하는 수업의 출석 현황을 확인하세요.' : '수강 중인 수업의 출석 기록을 확인하세요.'}</p>
      </div>
      <img src="/scan.svg" alt="" />
    </section>
    <section className="panel">
      <div className="progress">
        <h2>{id !== null ? '수업 회차' : '수업 목록'}</h2>
        <button className="refresh" onClick={() => setAttempt(n => n + 1)}><RefreshCw size={16} />새로고침</button>
      </div>
      {error ? <p className="notice form-error" role="alert">{error}</p> :
        !courses && !course ? <p className="notice" role="status">불러오는 중…</p> :
        courses?.length === 0 || course?.rows.length === 0 ?
        <div className="notice"><BookOpen size={36} />
          <h3>{id !== null ? '등록된 회차가 없어요.' : teacher ? '담당 수업이 없어요.' : '수강 중인 수업이 없어요.'}</h3>
          <p>{id !== null ? '회차 추가 후 새로고침해 주세요.' : teacher ?
            '수업이 빠졌다면 관리자에게 계정 UID를 알려 주세요.' :
            '담당 교수님께 수강 등록을 요청해 주세요.'}</p>
          <a href="/profile">내 프로필 확인</a>
        </div> : <>
          {courses?.map(c => <a key={c.id} href={home + '/courses/' + c.id} className="course-row">
            <BookOpen /><strong>{c.title}</strong>{labels[c.status]}<ChevronRight /></a>)}
          {course?.rows.map(r => <div className="course-row" key={r.id}><strong>{r.name}</strong><span>{r.result}</span></div>)}
        </>}
    </section>
    {id !== null && <a className="back" href={home}>수업 목록으로 돌아가기</a>}
  </main>
}
