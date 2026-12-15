import { createServer } from 'node:http'
import type { Health } from '../shared/health.ts'

export function createApi() {
  return createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    if (req.url !== '/api/health') {
      res.writeHead(404).end(JSON.stringify({ error: 'NOT_FOUND' }))
    } else if (req.method !== 'GET') {
      res.writeHead(405, { Allow: 'GET' }).end(JSON.stringify({ error: 'METHOD_NOT_ALLOWED' }))
    } else {
      res.end(JSON.stringify({ status: 'ok' } satisfies Health))
    }
  })
}
