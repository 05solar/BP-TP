import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Camera, Check, CircleCheck, CircleAlert, LoaderCircle, MapPin, RefreshCw, ShieldCheck } from 'lucide-react'
import type { Health } from '../shared/health'
import { camera, locationCheck } from './checks'
import 'pretendard/dist/web/variable/pretendardvariable.css'
import './style.css'

function ServerStatus() {
  const [state, setState] = useState('확인 중')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setState('확인 중')
    fetch('/api/health', { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]) })
      .then(async response => {
        const result: Health = await response.json()
        if (!response.ok || result.status !== 'ok') throw new Error()
        if (!controller.signal.aborted) setState('연결됨')
      }).catch(() => { if (!controller.signal.aborted) setState('연결 실패') })
    return () => controller.abort()
  }, [attempt])
  return <div className="server" role="status" data-state={state}>
    서버 {state}
    {state === '연결 실패' && <button aria-label="서버 다시 확인" onClick={() => setAttempt(n => n + 1)}><RefreshCw size={16} /></button>}
  </div>
}

const checks = [
  { name: '카메라', icon: Camera, check: camera, hint: '얼굴 인증에 사용할 카메라를 확인해요.' },
  { name: '위치', icon: MapPin, check: locationCheck, hint: '현재 위치를 가져올 수 있는지 확인해요.' },
]
type Status = 'idle' | 'busy' | 'ok' | 'error'
type Result = { status: Status, message?: string }

function App() {
  const [results, setResults] = useState<Result[]>(() => checks.map(() => ({ status: 'idle' })))
  const count = results.filter(r => r.status === 'ok').length
  const busy = results.some(r => r.status === 'busy')
  const secure = window.isSecureContext

  async function run(index: number) {
    const update = (result: Result) => setResults(prev => prev.map((r, i) => i === index ? result : r))
    update({ status: 'busy' })
    try {
      await checks[index].check()
      update({ status: 'ok' })
    } catch (error) {
      update({ status: 'error', message: error instanceof Error ? error.message : '다시 시도해 주세요.' })
    }
  }

  return <>
    <header><div className="bar">
      <div className="brand"><span><Check size={23} strokeWidth={3.5} /></span>출석온</div>
      <ServerStatus />
    </div></header>
    <main>
      <section className="intro">
        <div>
          <h1>출석 전 기기 점검</h1>
          <p>카메라와 위치 권한을 차례로 확인해 주세요.<br />이 화면에서는 출석이 기록되지 않아요.</p>
        </div>
        <img src="/scan.svg" width="256" height="184" alt="" />
      </section>
      {!secure && <p className="warning" role="alert">기기 권한을 요청하려면 HTTPS 주소 또는 localhost로 접속해 주세요.</p>}
      <section className="panel" aria-labelledby="title">
        <div className="progress">
          <h2 id="title">권한 확인</h2>
          <div role="status"><strong>{count}</strong> / {checks.length} 완료</div>
        </div>
        <progress max={checks.length} value={count} aria-label="점검 진행률" />
        {checks.map(({ name, icon: Icon, hint }, index) => {
          const { status, message } = results[index]
          return <div className="row" data-state={status} key={name}>
            <span className="icon"><Icon size={27} /></span>
            <div className="copy">
              <h3>{name}</h3>
              <p role="status">
                {status === 'ok' && <><CircleCheck size={17} />사용할 수 있어요.</>}
                {status === 'error' && <><CircleAlert size={17} />{message}</>}
                {status === 'idle' && hint}
                {status === 'busy' && '브라우저의 권한 요청을 확인해 주세요.'}
              </p>
            </div>
            <button disabled={busy || !secure} onClick={() => run(index)}
              aria-label={name + (status === 'idle' ? ' 확인' : ' 다시 확인')}>
              {status === 'busy' && <LoaderCircle className="spin" size={17} />}
              {status === 'busy' ? '확인 중' : status === 'idle' ? name + ' 확인' : '다시 확인'}
            </button>
          </div>
        })}
      </section>
      <p className="privacy"><ShieldCheck size={19} />점검 후 카메라는 바로 꺼지며, 사진과 위치 정보는 저장하거나 서버로 보내지 않아요.</p>
    </main>
  </>
}

createRoot(document.getElementById('root')!).render(<App />)
