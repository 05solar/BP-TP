import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import test from 'node:test'
import { createApi } from '../../server/api.ts'

test('상태 확인은 GET만 허용하고 다른 API를 노출하지 않는다', async t => {
  const server = createApi().listen(0, '127.0.0.1')
  t.after(() => { server.close() })
  await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address !== 'string')
  const base = `http://127.0.0.1:${address.port}/api/`
  const res = await fetch(base + 'health')
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await res.json(), { status: 'ok' })
  assert.equal((await fetch(base + 'health', { method: 'POST' })).status, 405)
  assert.equal((await fetch(base + 'attendance')).status, 404)
})
