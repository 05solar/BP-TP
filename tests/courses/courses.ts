import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { Firestore } from 'firebase-admin/firestore'
import type { Course, Session, Member } from '../../shared/courses.ts'

type Actor = { token: string; uid: string }

export async function verifyCourses(base: string, db: Firestore, a: Actor, b: Actor, t: Actor, other: Actor) {
  async function call<T = Course>(actor: Actor, method: string, path: string, expected: number,
      body?: object, key = randomUUID()) {
    const response = await fetch(base + '/api/courses' + path, {
      method, headers: { Authorization: 'Bearer ' + actor.token, 'Content-Type': 'application/json',
        'Idempotency-Key': key,
        ...(method === 'DELETE' && body && 'expectedVersion' in body && { 'If-Match': '"' + body.expectedVersion + '"' }) },
      body: method === 'DELETE' ? undefined : JSON.stringify(body),
    })
    const result = response.status === 204 ? {} : await response.json() as { data?: T; error?: {code:string} }
    assert.equal(response.status, expected, method + ' ' + path + ' ' + response.status + ' ' + result.error?.code)
    return result.data as T
  }
  const get = <T>(actor: Actor, path: string) => call<T>(actor, 'GET', path, 200)
  const create = (title: string) => call(t, 'POST', '', 201, { title })
  const v = (expectedVersion: number) => ({ expectedVersion })
  const active = { ...v(1), status: 'active' }
  await call(a, 'POST', '', 403, { title: '수업' })
  await call(t, 'POST', '', 400, { title: ' ' })
  const unused = '/' + (await create('미사용')).id
  await call(other, 'DELETE', unused, 403, v(1))
  await call(t, 'DELETE', unused, 204, v(1))
  assert(!(await db.doc('courses' + unused).get()).exists)
  const c = '/' + (await create('실습')).id
  for (const actor of [other, a]) {
    await call(actor, 'PATCH', c, 403, active)
    await call(actor, 'DELETE', c, 403, v(1))
    await call(actor, 'GET', c + '/members', 403)
    await call(actor, 'GET', c + '/join-requests', 403)
  }
  await call(t, 'PATCH', c, 200, active)
  await call(t, 'PATCH', c, 409, { ...v(1), title: '오래된 요청' })
  await call(t, 'PATCH', c, 200, { ...v(2), title: '실습 변경' })
  const joins = c + '/join-requests'
  const members = c + '/members'
  const decision = { decision: 'accept', studentNo: '20260001' }
  const approve = (actor: Actor) => call(t, 'POST', joins + '/' + actor.uid + '/decision', 200, decision)
  await call(a, 'POST', joins, 201)
  await call(a, 'POST', joins, 409)
  await call(a, 'DELETE', joins + '/me', 204)
  await call(a, 'POST', joins, 201)
  const request = (await get<{items: Member[]}>(t, joins)).items[0]
  assert.deepEqual(Object.keys(request).sort(), ['displayName', 'studentNo', 'studentUid'])
  assert.equal(request.studentUid, a.uid)
  const confirm = joins + '/' + a.uid + '/decision'
  await call(other, 'POST', confirm, 403, decision)
  await call(b, 'POST', confirm, 403, decision)
  await call(t, 'POST', confirm, 400, { ...decision, studentNo: '9999' })
  await approve(a)
  assert.equal((await get<Course>(a, c)).title, '실습 변경')
  const sessions = c + '/sessions'
  const iso = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString()
  const fields = { number: 1, placeName: '강의실', latitude: 0, longitude: 0, radiusM: 50, maxAccuracyM: 30,
    startsAt: iso(-5), lateAt: iso(5), endsAt: iso(10) }
  for (const bad of [{ latitude: '' }, { longitude: 181 }, { radiusM: 0 }, { maxAccuracyM: 101 },
    { startsAt: fields.lateAt }, { placeName: ' ' }, { number: 0 }, { status: 'open' }]) {
    await call(t, 'POST', sessions, 400, { ...fields, ...bad })
  }
  const draft = sessions + '/' + (await call(t, 'POST', sessions, 201, fields)).id
  assert.equal((await get<{ items: Session[] }>(a, sessions)).items.length, 0)
  await call(a, 'GET', draft, 403)
  for (const actor of [other, a]) {
    await call(actor, 'POST', sessions, 403, fields)
    await call(actor, 'DELETE', draft, 403, v(1))
    await call(actor, 'PATCH', draft, 403, { ...v(1), radiusM: 5 })
    await call(actor, 'POST', draft + '/open', 403, v(1))
    await call(actor, 'GET', draft + '/roster', 403)
    await call(actor, 'PATCH', members + '/' + a.uid, 403, { ...v(1), status: 'inactive' })
  }
  await call(t, 'DELETE', draft, 204, v(1))
  assert(!(await db.doc('courses' + draft).get()).exists)
  const s = sessions + '/' + (await call(t, 'POST', sessions, 201, fields)).id
  const results = await Promise.all([51,52].map(radiusM => fetch(base + '/api/courses' + s, {
    method: 'PATCH', headers: { Authorization: 'Bearer ' + t.token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...v(1), radiusM }),
  })))
  assert.deepEqual(results.map(x => x.status).sort(), [200,409])
  const key = randomUUID()
  await call(t, 'POST', s + '/open', 200, v(2), key)
  await call(t, 'POST', s + '/open', 200, v(2), key)
  await call(t, 'POST', s + '/open', 409, v(3), key)
  await call(t, 'PATCH', s, 409, { ...v(3), placeName: '변경' })
  await call(t, 'DELETE', s, 409, v(3))
  await call(t, 'POST', s + '/close', 409, v(3))
  await call(t, 'PATCH', c, 409, { ...v(3), status: 'archived' })
  const safe = await get<Session>(a, s)
  assert(safe.canCheckIn && safe.eligible)
  const check = s + '/location-check'
  const raw = { latitude:0, longitude:0, accuracy:10, timestamp:Date.now() }
  assert.equal((await call<{code:string}>(a,'POST',check,200,raw)).code,'OK')
  await call(a,'POST',check,400,{...raw,distance:0,pass:true})
  await call(b,'POST',check,403,raw)
  await call(t,'POST',check,403,raw)
  assert.equal((await db.collection('courses'+s+'/attendance').get()).size,0)
  assert(!('latitude' in safe || 'longitude' in safe || 'rosterCount' in safe))
  await call(b, 'POST', joins, 201)
  await approve(b)
  assert.equal((await get<Session>(b, s)).eligible, false)
  const roster = (await get<{items: Member[]}>(t, s + '/roster')).items
  assert.deepEqual(roster.map(item => item.studentUid), [a.uid])
  await call(t, 'PATCH', members + '/' + a.uid, 200, { ...v(1), status: 'inactive' })
  await call(a, 'GET', c, 403)
  await call(a, 'POST', joins, 201)
  await approve(a)
  assert.equal((await get<Session>(a, s)).eligible, false)
  const record = db.doc('courses' + s + '/attendance/' + a.uid)
  await record.set({ studentUid: a.uid, status: 'present' })
  // 명단에 없는 학생의 잘못된 기록이 집계에 영향을 주지 않는지 확인한다.
  await db.doc('courses' + s + '/attendance/' + b.uid).set({ studentUid: b.uid, status: 'present' })
  assert.equal((await get<Course>(t,c)).summary?.present, 1)
  await call(t, 'POST', s + '/cancel', 400, v(3))
  await call(t, 'POST', s + '/cancel', 200, { ...v(3), reason: '일정 변경' })
  await call(t, 'POST', s + '/open', 409, v(4))
  assert.equal((await get<Course>(t,c)).summary?.present, 0)
  const end = sessions + '/' + (await call(t, 'POST', sessions, 201, fields)).id
  await call(t, 'POST', end + '/open', 200, v(1))
  // 시간 경과만 에뮬레이터의 관리 데이터로 재현한다.
  await db.doc('courses' + end).update({ endsAt: new Date(Date.now()-1000), lateAt: new Date(Date.now()-2000) })
  await call(t, 'POST', end + '/close', 200, v(2))
  assert.equal((await get<Session>(t, end)).status, 'closed')
  await call(t, 'DELETE', c, 409, v(3))
  await call(t, 'PATCH', c, 200, { ...v(3), status: 'archived' })
  await call(t, 'POST', sessions, 409, fields)
  assert.equal((await record.get()).get('status'), 'present')
  console.log('Courses OK: CRUD, role isolation, concurrency, roster, transitions and archive')
}
