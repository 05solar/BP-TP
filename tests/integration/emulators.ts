import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import { deleteApp as deleteAdmin } from 'firebase-admin/app'
import { initializeApp, deleteApp, type FirebaseApp } from 'firebase/app'
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword } from 'firebase/auth'
import {
  collection, getFirestore, connectFirestoreEmulator, doc, getDocFromServer, getDocsFromServer,
  setDoc, updateDoc, deleteDoc, query, where, setLogLevel, terminate,
} from 'firebase/firestore'
import { createApi } from '../../server/api.ts'
import { connectAdmin } from '../../server/firebase.ts'
import { verifyCheckIn } from '../attendance/check-in.ts'
import { verifyFaces } from '../face/face-workflow.ts'
import { verifyCourses } from '../courses/courses.ts'

assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099')
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080')
const services = connectAdmin(true)
const { db, config, auth } = services
const server = createApi(services).listen(0, '127.0.0.1')
await once(server, 'listening')
const address = server.address()
assert(address && typeof address !== 'string')
const base = 'http://127.0.0.1:' + address.port
const apps: FirebaseApp[] = []
setLogLevel('silent')

function client(name: string) {
  const app = initializeApp(config, name)
  apps.push(app)
  const store = getFirestore(app)
  connectFirestoreEmulator(store, '127.0.0.1', 8080)
  const login = getAuth(app)
  connectAuthEmulator(login, 'http://127.0.0.1:9099', { disableWarnings: true })
  return { store, login }
}

function role(uid: string, grant: boolean) {
  execFileSync(process.execPath, ['scripts/teacher.ts', '--emulators', config.projectId,
    grant ? 'grant-teacher' : 'revoke-teacher', uid], { stdio: 'pipe', timeout: 20000 })
}

async function register(name: string, teacher = false) {
  const { store, login } = client(name)
  const email = randomUUID() + '@example.test'
  const password = randomUUID()
  const { user } = await createUserWithEmailAndPassword(login, email, password)
  const uid = user.uid
  const first = await user.getIdToken()
  assert.equal((await api('/me', first, 200)).role, 'student')
  if (teacher) {
    await auth.setCustomUserClaims(uid, { badge: 'course' })
    role(uid, true)
    assert.equal((await auth.getUser(uid)).customClaims?.badge, 'course')
    assert.equal((await api('/me', first, 200)).role, 'student')
  }
  const token = await user.getIdToken(true)
  assert.equal((await api('/me', token, 200)).role, teacher ? 'teacher' : 'student')
  await api('/me/profile', token, 201, { displayName: name, ...(teacher ? {} : { studentNo: '20260001' }) })
  return { uid, user, store, token, email, password }
}

async function api(path: string, token: string, status: number, body?: unknown) {
  const res = await fetch(base + '/api' + path, {
    method: body ? 'PUT' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const json = await res.json() as {
    data: { role: string; profile: { displayName: string }; version: number; studentNo: string; items: object[] }
    error: { code: string; message: string; requestId: string; retryable: boolean }
  }
  assert.equal(res.status, status, path + ' HTTP ' + res.status + ' expected ' + status)
  if (status >= 400) {
    assert(json.error.code && json.error.message && json.error.requestId)
    assert.equal(typeof json.error.retryable, 'boolean')
  }
  return json.data
}
const denied = (p: Promise<unknown>) => assert.rejects(p, { code: 'permission-denied' })

try {
  const anon = client('anon').store
  const a = await register('studentA')
  const b = await register('studentB')
  const t = await register('teacherA', true)
  const other = await register('teacherB', true)
  const c = 'courses/c1', s = c + '/sessions/s1', attendance = s + '/attendance'
  const own = attendance + '/' + a.uid
  const second = attendance + '/' + b.uid
  const member = c + '/members/' + a.uid
  const batch = db.batch()
  batch.set(db.doc(c), { teacherUid: t.uid, title: '테스트 수업', status: 'active' })
  batch.set(db.doc('courses/c2'), { teacherUid: other.uid, title: '다른 수업', status: 'active' })
  batch.set(db.doc(s), { number: 1, status: 'open', placeName: '테스트 강의실', latitude: 0 })
  batch.set(db.doc(c + '/sessions/draft'), { number: 2, status: 'draft', placeName: '준비 중' })
  for (const u of [a, b]) {
    batch.set(db.doc(c + '/members/' + u.uid), { studentUid: u.uid, status: 'active', periodId:randomUUID(), displayName:'학생', studentNo:'20260001' })
    batch.set(db.doc(attendance + '/' + u.uid), { studentUid: u.uid, status: 'present' })
  }
  await batch.commit()

  await api('/me', '', 401)
  await api('/me', 'invalid.token.value', 401)
  await api('/me', a.token.split('.').slice(0,2).join('.'), 401)
  await api('/courses/c1', '', 401)
  const publicConfig = await api('/config', '', 200)
  assert.deepEqual(Object.keys(publicConfig).sort(), ['apiKey', 'appId', 'authDomain', 'emulators', 'projectId'])
  for (const body of [{ role: 'teacher' }, { teacherUid: t.uid }, { studentUid: b.uid },
      { uid: b.uid }, { studentNo: '20269999' }, { displayName: 0 }, { displayName: 'a'.repeat(41) }]) {
    await api('/me/profile', a.token, 400, { displayName: '학생', expectedVersion: 1, ...body })
  }
  const updated = await api('/me/profile', a.token, 200, { displayName: '학생 가', expectedVersion: 1 })
  assert.equal(updated.version, 2)
  assert.equal(updated.studentNo, '20260001')
  await api('/me/profile', a.token, 409, { displayName: '변경', expectedVersion: 1 })
  assert.equal((await api('/me', b.token, 200)).profile.displayName, 'studentB')
  assert.equal((await api('/courses', a.token, 200)).items.length, 1)
  assert.equal((await api('/courses', t.token, 200)).items.length, 1)
  for (const token of [a.token, b.token, t.token]) await api('/courses/c1', token, 200)
  await api('/courses/c1', other.token, 403)
  await api('/courses/c2', t.token, 403)
  await api('/courses/c2', b.token, 403)
  await api('/courses/c1/sessions', other.token, 403)
  const list = await api('/courses/c1/sessions', a.token, 200)
  assert.equal(list.items.length, 1)
  assert(!('latitude' in list.items[0]))
  await db.doc(member).update({ status: 'inactive' })
  await api('/courses/c1', a.token, 403)
  assert.equal((await api('/courses', a.token, 200)).items.length, 0)
  await db.doc(member).update({ status: 'active' })
  console.log('API OK: tokens, profile validation, UID, version, course ownership and active membership')

  const read = (store: typeof anon, path: string) => getDocFromServer(doc(store, path))
  await denied(read(anon, own))
  await denied(read(anon, 'users/' + a.uid))
  assert((await read(a.store, 'users/' + a.uid)).exists())
  await denied(read(b.store, 'users/' + a.uid))
  await denied(read(t.store, 'users/' + a.uid))
  assert((await read(a.store, own)).exists())
  assert((await read(b.store, second)).exists())
  assert(!(await read(a.store, c + '/sessions/empty/attendance/' + a.uid)).exists())
  await denied(read(a.store, second))
  await denied(read(b.store, own))
  await denied(read(a.store, member))
  await denied(read(a.store, s))
  await denied(getDocsFromServer(collection(a.store, attendance)))
  assert((await read(t.store, member)).exists())
  assert((await read(t.store, s)).exists())
  assert((await read(t.store, own)).exists())
  await denied(read(other.store, member))
  await denied(read(other.store, own))
  await denied(read(other.store, s))
  await denied(read(other.store, c))
  await denied(getDocsFromServer(collection(other.store, attendance)))
  assert.equal((await getDocsFromServer(collection(t.store, attendance))).size, 2)
  await denied(getDocsFromServer(collection(t.store, 'courses')))
  const mine = query(collection(t.store, 'courses'), where('teacherUid', '==', t.uid))
  assert.equal((await getDocsFromServer(mine)).size, 1)
  for (const store of [anon, a.store, b.store, t.store, other.store]) {
    await denied(deleteDoc(doc(store,'auditLogs/test')))
    await denied(setDoc(doc(store, own), { status: 'absent' }))
    await denied(deleteDoc(doc(store, own)))
    await denied(setDoc(doc(store, 'users/' + a.uid), { role: 'teacher' }))
    await denied(setDoc(doc(store, member), { status: 'active' }))
    await denied(setDoc(doc(store, c), { teacherUid: other.uid }))
    for (const path of ['teacherAccess/' + t.uid, 'faceProfiles/test', 'personalFaceProfiles/'+a.uid, 'faceEnrollments/test',
      'serverSecrets/checkInMac', 'attendanceChallenges/test', 'attendanceAttempts/test', 'auditLogs/test', 'commandReceipts/test',
      s + '/roster/' + a.uid]) {
      await denied(read(store, path))
      await denied(setDoc(doc(store, path), { active: true }))
    }
  }
  assert.equal((await db.doc(own).get()).get('status'), 'present')
  console.log('Rules OK: anonymous, student A/B, teacher A/B, private paths and write denial')

  await verifyFaces(base,db,a.token,b.token,t.token,a.uid)
  await verifyCourses(base, db, a, b, t, other)
  await verifyCheckIn(base,db,await register('checkInStudent'),other.uid,other.token,t.token)
  const event=(await db.collection('auditLogs').where('action','==','correct').limit(1).get()).docs[0]
  assert(event)
  for (const store of [a.store,b.store,t.store,other.store]) {
    const ref=doc(store,event.ref.path)
    await denied(getDocFromServer(ref))
    await denied(updateDoc(ref,{reason:'changed'}))
    await denied(deleteDoc(ref))
  }
  assert((await event.ref.get()).exists)
  const seed = () => execFileSync(process.execPath, ['scripts/seed-demo.ts','--emulators',config.projectId,t.uid,other.uid,a.uid,b.uid],
    {stdio:'pipe',timeout:20000})
  seed()
  const practice = db.doc('courses/grading-demo-a/sessions/practice/attendance/'+a.uid)
  assert.equal((await practice.get()).get('status'),'absent')
  await practice.update({status:'excused',version:2})
  seed()
  assert.equal((await practice.get()).get('version'),2)
  await api('/courses/grading-demo-b',t.token,403)
  await api('/courses/grading-demo-a',b.token,403)
  await denied(read(a.store,'deploymentSeeds/grading-v1'))
  console.log('Demo seed OK: isolated courses and repeat execution preserves edits')
  role(other.uid, false)
  await denied(read(other.store, 'courses/c2'))
  await api('/me', other.token, 401)
  assert.equal((await auth.getUser(other.uid)).customClaims?.badge, 'course')
  console.log('Teacher CLI OK: grant, refresh, revoke and stale token rejection')
  if (process.argv.includes('--browser')) {
    const { verifyBrowser } = await import('./login.ts')
    await verifyBrowser(base, a, t)
  }
} finally {
  server.close()
  for (const app of apps) {
    await terminate(getFirestore(app))
    await deleteApp(app)
  }
  await deleteAdmin(services.app)
}
