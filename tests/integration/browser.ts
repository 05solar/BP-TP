import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const origin = process.env.DEVICE_CHECK_ORIGIN ?? (process.argv.includes('--preview') ? 'http://localhost:4173' : 'http://localhost:5173')
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-fake-device-for-media-stream'] })
try {
  console.log('Chrome', browser.version(), origin)
  const context = await browser.newContext({ geolocation: { latitude: 0, longitude: 0 } })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.name))
  await page.addInitScript(() => {
    const stop = MediaStreamTrack.prototype.stop
    MediaStreamTrack.prototype.stop = function () {
      stop.call(this)
      document.documentElement.dataset.track = this.readyState
    }
  })
  await page.goto(origin + '/check')
  await page.getByText('서버 연결됨').waitFor()
  assert(await page.evaluate(() => window.isSecureContext))
  const cdp = await context.newCDPSession(page)
  const { targetInfo: { browserContextId } } = await cdp.send('Target.getTargetInfo')
  for (const setting of ['denied', 'granted'] as const) {
    for (const name of ['camera', 'geolocation']) {
      await cdp.send('Browser.setPermission', { permission: { name }, setting, origin, browserContextId })
      assert.equal(await page.evaluate(async key =>
        (await navigator.permissions.query({ name: key as PermissionName })).state, name), setting)
    }
    const requests: string[] = []
    const capture = (req: { url(): string }) => { requests.push(new URL(req.url()).pathname) }
    page.on('request', capture)
    for (const [i, label] of ['카메라', '위치'].entries()) {
      const row = page.locator('.row').nth(i)
      await row.getByRole('button', { name: new RegExp(label) }).click()
      await row.getByText(setting === 'denied' ? /사이트 설정/ : /사용할 수 있어요/).waitFor()
    }
    page.off('request', capture)
    assert.deepEqual(requests, [])
    assert.equal(await page.locator('progress').getAttribute('value'), setting === 'denied' ? '0' : '2')
    console.log(setting, 'OK')
  }
  assert.equal(await page.locator('html').getAttribute('data-track'), 'ended')
  for (const width of [320, 375, 1280]) {
    await page.setViewportSize({ width, height: 820 })
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  await page.route('**/api/health', route => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await page.reload()
  await page.getByText('서버 연결 실패').waitFor()
  await page.getByRole('button', { name: '서버 다시 확인' }).click()
  await page.getByText('서버 연결됨').waitFor()
  assert.deepEqual(errors, [])
  console.log('camera stop, layout, API recovery OK')
} finally {
  await browser.close()
}
