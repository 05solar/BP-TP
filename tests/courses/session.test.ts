import test from 'node:test'
import assert from 'node:assert/strict'
import { settingsError, transition, inWindow, type Session, type Settings } from '../../shared/courses.ts'
const valid: Settings = { number: 1, latitude: 90, longitude: -180, radiusM: 1, maxAccuracyM: 100,
  startsAt: '2026-12-15T01:00:00Z', lateAt: '2026-12-15T01:10:00Z', endsAt: '2026-12-15T02:00:00Z', placeName: '강의실' }
test('회차 설정은 잘못된 수치와 시간 역전을 거절한다', () => {
  assert.equal(settingsError(valid), undefined)
  for (const bad of [{latitude: 90.1}, {longitude: -181}, {latitude: NaN}, {radiusM: Infinity},
    {number: 1.1}, {maxAccuracyM: 0}, {startsAt: valid.lateAt}, {lateAt: valid.endsAt}, {endsAt: '2026-02-30T00:00:00Z'}]) {
    assert(settingsError({ ...valid, ...bad }))
  }
})
test('회차 상태 전이와 시작 포함·종료 제외 경계', () => {
  const s: Session = { ...valid, id: 's', status: 'open', version: 2 }
  const start = Date.parse(s.startsAt), end = Date.parse(s.endsAt)
  assert(!inWindow(s, start-1) && inWindow(s,start) && !inWindow(s,end))
  assert(!inWindow({ ...s, status: 'closed' }, start))
  assert(transition(s, 'edit', start, 1).error)
  assert(transition(s, 'close', end-1, 1).error)
  assert.equal(transition(s, 'close', end, 1).next, 'closed')
  assert(transition({ ...s, status: 'draft' }, 'open', start, 0).error)
  assert(transition({ ...s, status: 'cancelled' }, 'open', start, 1).error)
})
