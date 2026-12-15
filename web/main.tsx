import { useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import {
  createUserWithEmailAndPassword, signInWithEmailAndPassword, onAuthStateChanged, signOut,
  type User, type Auth,
} from 'firebase/auth'
import { ArrowRight, Camera, Check, CircleUserRound, Eye, EyeOff, LoaderCircle, LockKeyhole, Mail } from 'lucide-react'
import { studentNoPattern, validName, type Account } from '../shared/account'
import { api, connect, message, type Client } from './auth/firebase'
import { DeviceCheck } from './devices/DeviceCheck'
import { Dashboard } from './courses/Dashboard'
import { FacePanel } from './face/FacePanel'
import 'pretendard/dist/web/variable/pretendardvariable.css'
import './style.css'
import './auth/account.css'
import './courses/courses.css'

const path = location.pathname.replace(/\/+$/, '') || '/'
const signup = path === '/signup'
const authPage = signup || path === '/login'

function Credentials({ auth }: { auth: Auth }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [shown, setShown] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email')).trim()
    const password = String(form.get('password'))
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError('올바른 이메일 주소를 입력해 주세요.')
    if (password.length < 6) return setError('비밀번호는 6자 이상 입력해 주세요.')
    if (signup && password !== form.get('confirmation')) return setError('비밀번호가 일치하지 않아요.')
    setError('')
    setBusy(true)
    try {
      await (signup ? createUserWithEmailAndPassword : signInWithEmailAndPassword)(auth, email, password)
    } catch (cause) {
      setError(message(cause))
      setBusy(false)
    }
  }

  return <main className="auth-layout">
    <section className="welcome">
      <img src="/scan.svg" alt="" />
      <h1>얼굴과 위치로<br /><strong>간편하게 출석</strong>하세요.</h1>
      <p>수업별 출석 기록을 한곳에서 확인하세요.</p>
    </section>
    <form className="account-card" noValidate onSubmit={submit}>
      <h2>{signup ? '회원가입' : '로그인'}</h2>
      <p>{signup ? '가입 후 이름과 학번을 등록해 주세요.' : '출석온 계정으로 수업을 확인하세요.'}</p>
      <label htmlFor="email">이메일</label>
      <div className="field"><Mail /><input id="email" type="email" name="email" autoComplete="email" placeholder="name@example.com" required /></div>
      <label htmlFor="password">비밀번호</label>
      <div className="field"><LockKeyhole />
        <input id="password" type={shown ? 'text' : 'password'} name="password" required
          autoComplete={signup ? 'new-password' : 'current-password'} placeholder={signup ? '6자 이상 입력' : '비밀번호 입력'} />
        <button type="button" aria-label={shown ? '비밀번호 숨기기' : '비밀번호 보기'} onClick={() => setShown(!shown)}>
          {shown ? <EyeOff /> : <Eye />}
        </button>
      </div>
      {signup && <><label htmlFor="confirmation">비밀번호 확인</label>
        <div className="field"><LockKeyhole />
          <input id="confirmation" name="confirmation" type="password" autoComplete="new-password" placeholder="비밀번호 다시 입력" required />
        </div></>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>
        {busy ? '확인 중…' : signup ? '회원가입' : '로그인'}<ArrowRight size={19} />
      </button>
      <p className="change-mode">{signup ? '이미 계정이 있나요?' : '처음 이용하시나요?'}
        <a href={signup ? '/login' : '/signup'}>{signup ? '로그인' : '회원가입'}</a>
      </p>
    </form>
  </main>
}

function ProfileForm({ user, account, auth }: { user: User; account: Account; auth: Auth }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { profile, role } = account
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const displayName = String(form.get('displayName')).trim()
    const studentNo = String(form.get('studentNo') ?? '').trim()
    if (!validName(displayName)) return setError('이름을 1~40자로 입력해 주세요.')
    if (!profile && role === 'student' && !studentNoPattern.test(studentNo)) return setError('학번은 숫자 4~20자리로 입력해 주세요.')
    setError('')
    setBusy(true)
    try {
      await api('/me/profile', user, {
        displayName, ...(profile ? { expectedVersion: profile.version } : role === 'student' && { studentNo }),
      })
      if (user === auth.currentUser) {
        if (!profile && role === 'student') { location.replace('/profile?registered=1#face'); return }
        location.replace('/' + role)
      }
    } catch (cause) {
      setError(message(cause))
      setBusy(false)
    }
  }

  return <main className="profile-layout">
    <form className="account-card" onSubmit={submit} noValidate>
      <h1>{profile ? '내 프로필' : '프로필 등록'}</h1>
      <p>{profile ? '이름을 변경할 수 있어요.' : '수업에서 사용할 정보를 입력해 주세요.'}</p>
      <label htmlFor="name">이름</label>
      <div className="field"><input id="name" autoComplete="name" name="displayName" defaultValue={profile?.displayName} required /></div>
      {role === 'student' && <><label htmlFor="studentNo">학번</label>
        <div className="field"><input id="studentNo" inputMode="numeric" name="studentNo" defaultValue={profile?.studentNo} readOnly={!!profile} required /></div>
        <small>학번은 등록 후 직접 변경할 수 없어요.</small></>}
      <details><summary>내 계정 UID 확인</summary><code>{user.uid}</code></details>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{busy ? '저장 중…' : '저장하기'}</button>
      {profile && <p className="change-mode"><a href={'/' + role}>내 수업으로 돌아가기</a></p>}
    </form>
    {role === 'student' && profile && <FacePanel user={user} />}
  </main>
}

type State = { status: 'loading' } | { status: 'anonymous' } |
  { status: 'ready'; user: User; account: Account } | { status: 'failed'; text: string }

function App() {
  const [client, setClient] = useState<Client>()
  const [state, setState] = useState<State>({ status: 'loading' })
  useEffect(() => {
    let generation = 0
    let stop: (() => void) | undefined
    const fail = (e: unknown) => setState({ status: 'failed', text: message(e) })
    connect().then(c => {
      setClient(c)
      stop = onAuthStateChanged(c.auth, async user => {
        const current = ++generation
        setState({ status: 'loading' })
        if (!user) {
          if (!authPage) location.replace('/login')
          else setState({ status: 'anonymous' })
          return
        }
        try {
          const account = await api<Account>('/me', user)
          if (generation !== current) return
          if (account.uid !== user.uid) throw new Error()
          const home = '/' + account.role
          if (!account.profile && path !== '/profile') return location.replace('/profile')
          if (path !== '/profile' && path !== home && !path.startsWith(home + '/courses/')) return location.replace(home)
          setState({ status: 'ready', account, user })
        } catch (cause) {
          if (generation === current) fail(cause)
        }
      }, fail)
    }).catch(fail)
    return () => { generation++; stop?.() }
  }, [])

  async function logout() {
    if (!client) return
    setState({ status: 'loading' })
    try {
      await signOut(client.auth)
      location.replace('/login')
    } catch (e) { setState({ status: 'failed', text: message(e) }) }
  }
  return <>
    <header><div className="bar topbar">
      <a className="brand" href="/"><span><Check size={23} strokeWidth={3.5} /></span>출석온</a>
      <nav>
        <a href="/check"><Camera size={18} />기기 점검</a>
        {state.status === 'ready' && <a href="/profile"><CircleUserRound size={18} />내 프로필</a>}
        {state.status === 'ready' && <button onClick={logout}>로그아웃</button>}
      </nav>
    </div></header>
    {state.status === 'loading' && <main className="notice" role="status"><LoaderCircle className="spin" />로그인 상태를 확인하고 있어요.</main>}
    {client && state.status === 'anonymous' && <Credentials auth={client.auth} />}
    {state.status === 'failed' && <main className="notice" role="alert"><p>{state.text}</p>
      <button className="primary" onClick={() => location.reload()}>다시 확인</button>
      {client?.auth.currentUser && <button className="primary" onClick={logout}>다시 로그인</button>}
    </main>}
    {client && state.status === 'ready' && (path === '/profile'
      ? <ProfileForm user={state.user} account={state.account} auth={client.auth} />
      : <Dashboard user={state.user} emulators={client.emulators} account={state.account} path={path} />)}
    {client?.emulators && <footer>로컬 테스트 환경 · 실제 비밀번호와 개인정보는 사용하지 마세요.</footer>}
  </>
}

createRoot(document.getElementById('root')!).render(path === '/check' ? <DeviceCheck /> : <App />)
