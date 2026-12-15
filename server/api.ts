import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import type { Health } from '../shared/health.ts'
import type { ApiError, Session } from '../shared/account.ts'
import type { Services } from './firebase.ts'
import { ApiFailure, authenticate, courseFor, coursesFor, invalid, saveProfile } from './accounts.ts'

async function readProfile(req: IncomingMessage) {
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
    if (body && typeof body === 'object' && !Array.isArray(body)) return body as Record<string, unknown>
  } catch { /* 아래에서 공통 입력 오류로 처리 */ }
  throw invalid()
}

async function route(req: IncomingMessage, res: ServerResponse, services?: Services) {
  const path = req.url
  const profile = path === '/api/me/profile'
  const course = /^\/api\/courses\/([a-zA-Z0-9_-]{1,128})(\/sessions)?$/.exec(path ?? '')
  if (!course && !profile && !['/api/health', '/api/config', '/api/me', '/api/courses'].includes(path ?? '')) {
    throw new ApiFailure(404, 'NOT_FOUND', '요청한 경로가 없습니다.')
  }
  const method = profile ? 'PUT' : 'GET'
  if (req.method !== method) {
    res.setHeader('Allow', method)
    throw new ApiFailure(405, 'METHOD_NOT_ALLOWED', '허용되지 않는 요청입니다.')
  }
  if (!profile && (req.headers['transfer-encoding'] || Number(req.headers['content-length']) > 0)) throw invalid()
  if (path === '/api/health') return { status: 'ok' } satisfies Health
  if (!services) throw new Error('API not configured')
  if (path === '/api/config') return { data: services.config }
  const account = await authenticate(services, req.headers.authorization)
  if (path === '/api/me') return { data: account }
  if (profile) {
    const data = await saveProfile(services, account, await readProfile(req))
    res.statusCode = data.version === 1 ? 201 : 200
    return { data }
  }
  if (!account.profile) throw new ApiFailure(403, 'PROFILE_REQUIRED', '먼저 프로필을 등록해 주세요.')
  if (!course) return { data: { items: await coursesFor(services, account), nextCursor: null } }
  const current = await courseFor(services, account, course[1])
  if (!course[2]) return { data: current }
  const sessions = await services.db.collection('courses').doc(current.id).collection('sessions').get()
  const items: Session[] = sessions.docs
    .filter(s => account.role === 'teacher' || s.get('status') !== 'draft')
    .map(s => ({ id: s.id, number: s.get('number'), placeName: s.get('placeName'), status: s.get('status') }))
    .sort((a,b) => a.number - b.number)
  return { data: { items, nextCursor: null } }
}

export function createApi(services?: Services) {
  return createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    try {
      res.end(JSON.stringify(await route(req, res, services)))
    } catch (cause) {
      const failure = cause instanceof ApiFailure ? cause :
        new ApiFailure(503, 'SERVICE_UNAVAILABLE', '서버 연결을 확인하고 다시 시도해 주세요.')
      const error: ApiError = {
        code: failure.code, message: failure.message, requestId: randomUUID(), retryable: failure.status >= 500,
      }
      res.writeHead(failure.status).end(JSON.stringify({ error }))
    }
  })
}
