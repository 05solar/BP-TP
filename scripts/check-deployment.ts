import assert from 'node:assert/strict'

const [site, project] = process.argv.slice(2)
const url = new URL(site)
assert(url.protocol === 'https:' && url.href === url.origin + '/' && project && !project.startsWith('demo-'),
  'HTTPS 원점과 운영 Firebase 프로젝트 ID를 입력하세요.')
async function get(path: string, status: number) {
  const res = await fetch(new URL(path, url), {redirect:'error', signal:AbortSignal.timeout(15000)})
  assert.equal(res.status, status, path)
  return res
}
const home = await get('/', 200)
const policy = home.headers.get('permissions-policy') ?? ''
for (const permission of ['camera','geolocation']) assert(policy.includes(permission + '=(self)'))
const html = await home.text()
assert(html.includes('id="root"'))
for (const path of ['/login','/student','/teacher']) assert.equal(await (await get(path,200)).text(),html)
const script = html.match(/<script\b[^>]*\bsrc="([^"]+)"/)?.[1]
assert(script && script.startsWith('/assets/'))
assert.match((await get(script,200)).headers.get('content-type') ?? '', /javascript/)
await get('/assets/missing-deployment-check.js',404)
const health = await (await get('/api/health',200)).json() as {status:unknown}
assert.equal(health.status,'ok')
const {data:config} = await (await get('/api/config',200)).json() as {data:Record<string,unknown>}
assert.deepEqual(Object.keys(config).sort(), ['apiKey','appId','authDomain','emulators','projectId'])
assert.equal(config.projectId, project)
assert.equal(config.emulators,false)
for (const [path,status,code] of [['/api/me',401,'UNAUTHENTICATED'],['/api/missing-deployment-check',404,'NOT_FOUND']] as const) {
  const body = await (await get(path,status)).json() as {error:{code:unknown}}
  assert.equal(body.error.code,code)
}
console.log('HTTPS, SPA routes, assets, camera/location policy, live project configuration and API status OK')
