import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import type { Health } from '../shared/health.ts'
import type { ApiError } from '../shared/account.ts'
import type { Services } from './firebase.ts'
import { ApiFailure, authenticate, forbidden, invalid, saveProfile } from './auth/accounts.ts'
import {
  assertOwner, changeCourse, changeMember, courseFor, coursesFor, createCourse, list, peopleFor,
  readSessions, requestSeat, teacherOnly, type Body,
} from './courses/courses.ts'
import { AttendanceWorkflow } from './attendance/attendance-workflow.ts'
import { invokeCommand } from './shared/command.ts'
import { changeDraft, sessionCommand, newSession } from './courses/sessions.ts'
import { AutoCheckInWorkflow, issueChallenge, myAttempt, myAttendance } from './attendance/check-in.ts'
import { ManualCorrectionWorkflow, correctionHistory, studentHistory } from './attendance/corrections.ts'
import { finalizeSession } from './attendance/finalize.ts'
import { personalFace } from './face/face-routes.ts'
import { evaluateLocation } from './attendance/location.ts'
import { only, sessionFrom } from './courses/courses.ts'

async function readBody(req: IncomingMessage): Promise<Body> {
  if (!req.headers['transfer-encoding'] && !Number(req.headers['content-length'])) return {}
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw invalid()
  const parts: Buffer[] = []
  let length = 0
  for await (const chunk of req) {
    length += chunk.length
    if (length > 4096) throw new ApiFailure(413, 'INPUT_TOO_LARGE', '입력 용량을 초과했습니다.')
    parts.push(chunk)
  }
  try {
    const body = JSON.parse(Buffer.concat(parts).toString('utf8'))
    if (body && typeof body === 'object' && !Array.isArray(body)) return body
  } catch { /* 아래에서 공통 입력 오류로 처리 */ }
  throw invalid()
}

const missing = () => new ApiFailure(404, 'NOT_FOUND', '요청한 경로가 없습니다.')

async function route(req: IncomingMessage, res: ServerResponse, services?: Services) {
  const path = req.url ?? ''
  const method = req.method
  const courseRoute = path === '/api/courses' || path.startsWith('/api/courses/')
  const faceMethods = path === '/api/me/face' ? ['GET','POST','DELETE'] : path === '/api/me/face/compare' ? ['POST'] : null
  if (faceMethods && !faceMethods.includes(method ?? '')) {
    res.setHeader('Allow',faceMethods.join(', '))
    throw new ApiFailure(405,'METHOD_NOT_ALLOWED','허용되지 않는 요청입니다.')
  }
  if (!courseRoute && !faceMethods && !['/api/me/profile', '/api/me/history', '/api/health', '/api/config', '/api/me'].includes(path)) throw missing()
  if (!courseRoute && !faceMethods && method !== (path === '/api/me/profile' ? 'PUT' : 'GET')) {
    res.setHeader('Allow', path === '/api/me/profile' ? 'PUT' : 'GET')
    throw new ApiFailure(405, 'METHOD_NOT_ALLOWED', '허용되지 않는 요청입니다.')
  }
  if ((method === 'GET' || method === 'DELETE') &&
      (req.headers['transfer-encoding'] || Number(req.headers['content-length']) > 0)) throw invalid()
  if (path === '/api/health') return { status: 'ok' } satisfies Health
  if (!services) throw new Error('API not configured')
  if (path === '/api/config') return { data: services.config }
  const account = await authenticate(services, req.headers.authorization)
  if (path === '/api/me') return { data: account }
  if (path === '/api/me/profile') {
    const data = await saveProfile(services, account, await readBody(req))
    res.statusCode = data.version === 1 ? 201 : 200
    return { data }
  }
  if (!account.profile) throw new ApiFailure(403, 'PROFILE_REQUIRED', '먼저 프로필을 등록해 주세요.')
  if (faceMethods) return personalFace(req,services.db,account,path)
  if (path === '/api/me/history') return {data:await studentHistory(services.db,account)}
  const parts = path.split('/').slice(3)
  const correction = parts.length === 6 && parts[1] === 'sessions' && parts[3] === 'attendance' && parts[5] === 'corrections'
  if (parts.length > (correction ? 6 : parts[1] === 'face' || (['attempts','attendance'].includes(parts[3]) && parts[4] === 'me') ? 5 : 4) || parts.some(p => !/^[a-zA-Z0-9_-]{1,128}$/.test(p))) throw missing()
  const [id, kind, target, action] = parts
  const created = (data: unknown) => { res.statusCode = 201; return { data } }
  if (!id) {
    if (method === 'GET') return { data: await coursesFor(services, account) }
    if (method === 'POST') return created(await createCourse(services, account, await readBody(req)))
    throw missing()
  }
  const ref = services.db.collection('courses').doc(id)
  if (correction) {
    if (method !== 'POST' && method !== 'GET') throw missing()
    teacherOnly(account)
    const session=ref.collection('sessions').doc(target)
    if (method === 'GET') return {data:await correctionHistory(session,parts[4],account)}
    return {data:await AttendanceWorkflow.execute(new ManualCorrectionWorkflow(session,parts[4],account,
      () => readBody(req),req.headers['idempotency-key']))}
  }
  if (kind === 'sessions' && target && ['challenges','check-ins','attempts','attendance'].includes(action)) {
    if (account.role !== 'student') throw forbidden()
    const s = ref.collection('sessions').doc(target)
    if (method === 'POST' && action === 'challenges') {
      only(await readBody(req),[])
      return created(await issueChallenge(s,account.uid))
    }
    if (method === 'POST' && action === 'check-ins') return created(await AttendanceWorkflow.execute(new AutoCheckInWorkflow(req,s,account)))
    if (method === 'GET' && parts[4] === 'me') {
      return {data:action === 'attempts' ? await myAttempt(s,account.uid,req.headers['idempotency-key']) : await myAttendance(s,account.uid)}
    }
    throw missing()
  }
  if (kind === 'face') throw missing()
  if (method === 'GET') {
    if (!kind) return { data: await courseFor(ref, account) }
    if (kind === 'sessions' && !action) {
      await courseFor(ref, account, false)
      return { data: await readSessions(ref, account, target) }
    }
    assertOwner(await ref.get(), account)
    if (!target && (kind === 'members' || kind === 'join-requests')) {
      return { data: await peopleFor(ref, kind === 'join-requests') }
    }
    if (kind === 'sessions' && action === 'roster') {
      const session = ref.collection('sessions').doc(target)
      const snapshot = await session.get()
      if (!snapshot.exists) throw missing()
      if (!snapshot.get('openJobId')) return { data: list([]) }
      const docs = await session.collection('roster').where('openJobId', '==', snapshot.get('openJobId')).get()
      const people = await Promise.all(docs.docs.map(async d => {
        const period = d.get('periodId') && await ref.collection('members').doc(d.id).collection('periods').doc(d.get('periodId')).get()
        const endedAt = period?.get('endedAt')?.toMillis()
        return {studentUid:d.id,studentNo:d.get('studentNo'),displayName:d.get('displayName'),
          excluded:typeof endedAt === 'number' && endedAt < snapshot.get('endsAt').toMillis()}
      }))
      return {data:list(people)}
    }
    throw missing()
  }

  if (kind === 'sessions' && target && action === 'location-check' && method === 'POST') {
    if (account.role !== 'student') throw forbidden()
    const body = await readBody(req)
    const received = Date.now()
    only(body, ['latitude', 'longitude', 'accuracy', 'timestamp'])
    return services.db.runTransaction(async tx => {
      const session = ref.collection('sessions').doc(target)
      const [course, member, row, snapshot] = await tx.getAll(ref, ref.collection('members').doc(account.uid),
        session.collection('roster').doc(account.uid), session)
      if (course.get('status') !== 'active' || member.get('status') !== 'active' ||
          member.get('studentUid') !== account.uid || row.get('studentUid') !== account.uid ||
          !row.get('periodId') || member.get('periodId') !== row.get('periodId') ||
          !row.get('openJobId') || snapshot.get('openJobId') !== row.get('openJobId')) throw forbidden()
      return { data: evaluateLocation(sessionFrom(snapshot), body, received) }
    })
  }
  const apply = kind === 'join-requests' && method === 'POST' && !target
  const withdraw = kind === 'join-requests' && method === 'DELETE' && target === 'me' && !action
  if (!apply && !withdraw) teacherOnly(account)
  const body = await readBody(req)
  if (method === 'DELETE' && !withdraw) {
    const match = /^"([1-9]\d*)"$/.exec(req.headers['if-match'] ?? '')
    if (!match) throw invalid()
    body.expectedVersion = Number(match[1])
  }
  const data = await services.db.runTransaction(async tx => {
    const course = await tx.get(ref)
    if (apply || withdraw) {
      if (Object.keys(body).length) throw invalid()
      return requestSeat(tx, course, account, withdraw)
    }
    assertOwner(course, account)
    const access = await tx.get(services.db.collection('teacherAccess').doc(account.uid))
    if (access.get('active') !== true) throw forbidden()
    if (!kind && (method === 'PATCH' || method === 'DELETE')) return changeCourse(tx, course, body, method === 'DELETE')
    if (kind === 'members' && target && !action && method === 'PATCH') {
      return changeMember(tx, course, target, body, false)
    }
    if (kind === 'join-requests' && action === 'decision' && method === 'POST') {
      return changeMember(tx, course, target, body, true)
    }
    if (kind === 'sessions') {
      if (!target && method === 'POST') return newSession(tx, course, body)
      if (target && !action && (method === 'PATCH' || method === 'DELETE')) {
        return changeDraft(tx, course, target, method === 'PATCH' ? 'edit' : 'delete', body, account.uid)
      }
      if (target && method === 'POST' && (action === 'open' || action === 'close' || action === 'cancel')) {
        return invokeCommand(tx,sessionCommand(course,target,action,body,account.uid,req.headers['idempotency-key'] as string))
      }
    }
    throw missing()
  })
  if (kind === 'sessions' && action === 'close') await finalizeSession(ref.collection('sessions').doc(target))
  if (method === 'DELETE') { res.statusCode = 204; return undefined }
  return apply || (kind === 'sessions' && !target) ? created(data) : { data }
}

export function createApi(services?: Services) {
  return createServer({ requestTimeout: 30000, headersTimeout: 15000, connectionsCheckingInterval: 5000 }, async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    try {
      const result = await route(req, res, services)
      if (!res.writableEnded) res.end(JSON.stringify(result))
    } catch (cause) {
      const failure = cause instanceof ApiFailure ? cause :
        new ApiFailure(503, 'SERVICE_UNAVAILABLE', '서버 연결을 확인하고 다시 시도해 주세요.')
      const error: ApiError = {
        code: failure.code, message: failure.message, requestId: failure.requestId ?? randomUUID(), retryable: failure.status >= 500 || failure.status === 429,
      }
      res.writeHead(failure.status).end(JSON.stringify({ error }))
    }
  })
}
