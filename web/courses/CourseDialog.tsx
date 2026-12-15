import { useEffect, useRef, useState, type FormEvent } from 'react'
import { MapPin, X } from 'lucide-react'
import type { User } from 'firebase/auth'
import { settingsError, validText, type Session, type Settings } from '../../shared/courses'
import { locationCheck } from '../devices/checks'
import { api, message } from '../auth/firebase'

export type DialogSpec = {
  title: string; submit: string; hint?: string; method: 'POST' | 'PATCH' | 'DELETE'
  path: string; kind?: 'title' | 'session' | 'join' | 'reason'
  initial?: string; session?: Session; number?: number; version?: number
  body?: object; command?: boolean; danger?: boolean
}

export function koreanTime(iso: string) {
  if (!iso) return ''
  return new Date(Date.parse(iso) + 9 * 3600000).toISOString().slice(0, 16)
}

function utc(value: FormDataEntryValue | null) {
  const ms = Date.parse(String(value) + ':00+09:00')
  return Number.isFinite(ms) ? new Date(ms).toISOString() : ''
}

function SessionFields({ spec }: { spec: DialogSpec }) {
  const s = spec.session
  const [latitude, setLatitude] = useState(String(s?.latitude ?? ''))
  const [longitude, setLongitude] = useState(String(s?.longitude ?? ''))
  const [locating, setLocating] = useState(false)
  const [hint, setHint] = useState('')
  async function locate() {
    setLocating(true)
    setHint('')
    try {
      const { coords } = await locationCheck()
      setLatitude(String(coords.latitude))
      setLongitude(String(coords.longitude))
      setHint('현재 위치를 입력했어요. 측정 오차는 약 '+Math.ceil(coords.accuracy)+'m입니다. 지정할 장소와 일치하는지 확인하세요.')
    } catch (error) {
      setHint(error instanceof Error ? error.message : '직접 좌표를 입력해 주세요.')
    } finally { setLocating(false) }
  }

  return <div className="session-inputs">
    <div className="pair">
      <label>회차 번호<input type="number" name="number" min={1} defaultValue={s?.number ?? spec.number} required /></label>
      <label>장소명<input name="placeName" defaultValue={s?.placeName} placeholder="예) 공학관 201호" required /></label>
    </div>
    <button type="button" className="locate" disabled={locating} onClick={locate}>
      <MapPin size={17} />{locating ? '위치 확인 중…' : '현재 위치로 지정'}
    </button>
    {hint && <p role="status">{hint}</p>}
    <div className="pair">
      <label>위도<input name="latitude" type="number" min="-90" max="90" step="any" required
        value={latitude} onChange={e => setLatitude(e.target.value)} placeholder="−90 ~ 90" /></label>
      <label>경도<input name="longitude" type="number" min="-180" max="180" step="any" required
        value={longitude} onChange={e => setLongitude(e.target.value)} placeholder="−180 ~ 180" /></label>
      <label>허용 반경 (m)<input name="radiusM" type="number" min="1" max="500" step="any" defaultValue={s?.radiusM ?? 50} required /></label>
      <label>위치 정확도 기준 (m)<input name="maxAccuracyM" type="number" min="1" max="100" step="any" defaultValue={s?.maxAccuracyM ?? 30} required /></label>
    </div>
    <fieldset disabled={locating}>
      <legend>출석 시간 · 한국 시간</legend>
      {(['startsAt', 'lateAt', 'endsAt'] as const).map((key, i) => <label key={key}>
        {['시작', '지각 시작', '종료'][i]}
        <input type="datetime-local" name={key} required defaultValue={s && koreanTime(s[key])} />
      </label>)}
    </fieldset>
  </div>
}

function sessionFields(data: FormData): Settings {
  function number(key: string) {
    const raw = String(data.get(key) ?? '').trim()
    return raw ? Number(raw) : NaN
  }
  return { number: number('number'), placeName: String(data.get('placeName') ?? '').trim(),
    latitude: number('latitude'), longitude: number('longitude'), radiusM: number('radiusM'),
    maxAccuracyM: number('maxAccuracyM'), startsAt: utc(data.get('startsAt')),
    lateAt: utc(data.get('lateAt')), endsAt: utc(data.get('endsAt')) }
}

export function CourseDialog({ spec, user, close, saved }: {
  spec: DialogSpec; user: User; close: () => void; saved: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [requestKey] = useState(() => crypto.randomUUID())
  useEffect(() => {
    const element = ref.current!
    element.showModal()
    return () => element.close()
  }, [])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const data = new FormData(event.currentTarget)
    let path = spec.path
    const body = { ...spec.body, ...(spec.version && { expectedVersion: spec.version }) }
    const headers: Record<string,string> = {}
    const input = String(data.get('value') ?? '').trim()
    if (spec.kind === 'title') {
      if (!validText(input)) return setError('수업명을 1~100자로 입력해 주세요.')
      Object.assign(body, { title: input })
    } else if (spec.kind === 'join') {
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(input)) return setError('수업 ID를 확인해 주세요.')
      path = '/courses/' + input + '/join-requests'
    } else if (spec.kind === 'session') {
      const settings = sessionFields(data)
      const issue = settingsError(settings)
      if (issue) return setError(issue)
      Object.assign(body, settings)
    } else if (spec.kind === 'reason') {
      if (!validText(input, 500)) return setError('취소 사유를 1~500자로 입력해 주세요.')
      Object.assign(body, { reason: input })
    }
    if (spec.command) headers['Idempotency-Key'] = requestKey
    if (spec.method === 'DELETE' && spec.version) headers['If-Match'] = '"' + spec.version + '"'
    setBusy(true)
    setError('')
    try {
      await api(path, user, spec.method === 'DELETE' ? undefined : body, spec.method, headers)
      saved()
    } catch (e) {
      setError(message(e))
      setBusy(false)
    }
  }

  return <dialog ref={ref} aria-labelledby="dialog-heading" className="course-dialog"
    onCancel={e => { e.preventDefault(); if (!busy) close() }}>
    <form onSubmit={submit} noValidate>
      <div className="line"><h2 id="dialog-heading">{spec.title}</h2>
        <button type="button" className="plain" aria-label="닫기" onClick={close} disabled={busy}><X size={21} /></button></div>
      {spec.hint && <p>{spec.hint}</p>}
      {spec.kind === 'session' ? <SessionFields spec={spec} /> : spec.kind &&
        <label>{spec.kind === 'title' ? '수업명' : spec.kind === 'reason' ? '취소 사유' : '수업 ID'}
          <input name="value" required defaultValue={spec.initial} autoComplete="off" />
        </label>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="actions">
        <button type="button" className="secondary" disabled={busy} onClick={close}>돌아가기</button>
        <button className={spec.danger ? 'danger' : ''} disabled={busy}>{busy ? '저장 중…' : spec.submit}</button>
      </div>
    </form>
  </dialog>
}
