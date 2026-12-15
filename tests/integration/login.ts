import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { verifyCourseUI } from '../courses/course-browser.ts'

type Credentials = { email: string; password: string }

export async function verifyBrowser(base: string, student: Credentials, teacher: Credentials) {
  const web = await preview({ preview: { port: 4193, strictPort: true, host: '127.0.0.1', proxy: { '/api': base } } })
  const origin = 'http://127.0.0.1:4193'
  const browser = await chromium.launch({ channel: 'chrome', args: ['--use-fake-device-for-media-stream'] })
  try {
    await mkdir('.private', {recursive:true})
    const devices = await promisify(execFile)(process.execPath, ['tests/integration/browser.ts'], {env:{...process.env,DEVICE_CHECK_ORIGIN:origin}})
    console.log(devices.stdout.trim())
    const page = await browser.newPage({ viewport: { width: 1280, height: 820 } })
    const errors: string[] = []
    page.on('pageerror', err => errors.push(err.name))
    page.setDefaultTimeout(10000)
    const go = (path: string) => page.goto(origin + path)
    const at = (path: string) => page.waitForURL(origin + path)
    const see = (text: string) => page.getByText(text, { exact: true }).waitFor()
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
    async function enter({ email, password }: Credentials, signup = false) {
      await page.locator('#email').fill(email)
      await page.locator('#password').fill(password)
      if (signup) await page.locator('#confirmation').fill(password)
      await click(signup ? '회원가입' : '로그인')
    }
    async function logout() {
      await click('로그아웃')
      await at('/login')
      await page.locator('#email').waitFor()
    }
    await go('/teacher/courses/c1')
    await at('/login')
    await page.locator('#email').waitFor()
    await page.evaluate('document.fonts.ready')
    await page.screenshot({ path: '.private/stage3-login.png' })
    await click('로그인')
    await see('올바른 이메일 주소를 입력해 주세요.')
    await enter({ ...student, password: randomUUID() })
    await see('이메일 또는 비밀번호가 올바르지 않아요.')
    await page.getByRole('link', { name: '회원가입' }).click()
    await enter(student, true)
    await see('이미 가입한 이메일이에요. 로그인해 주세요.')
    await page.setViewportSize({ width: 375, height: 812 })
    const fresh = { email: randomUUID() + '@example.test', password: randomUUID() }
    await enter(fresh, true)
    await at('/profile')
    await page.reload()
    await see('프로필 등록')
    await page.locator('#name').fill('테스트 학생')
    await page.locator('#studentNo').fill('12')
    await click('저장하기')
    await see('학번은 숫자 4~20자리로 입력해 주세요.')
    await page.locator('#studentNo').fill('20260002')
    await click('저장하기')
    await page.getByRole('button',{name:'얼굴 등록',exact:true}).waitFor()
    await page.getByRole('link',{name:'내 수업으로 돌아가기'}).click()
    await at('/student')
    await see('수강 중인 수업이 없어요.')
    await page.reload()
    await see('학생 · 테스트 학생')
    assert(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
    await page.screenshot({ path: '.private/stage3-mobile.png' })
    await page.getByRole('link', { name: '내 프로필', exact: true }).click()
    assert(await page.locator('#studentNo').getAttribute('readonly') !== null)
    await page.locator('#name').fill('이름 수정')
    await click('저장하기')
    await see('학생 · 이름 수정')
    await logout()
    await go('/student')
    await at('/login')
    await enter(fresh)
    await see('학생 · 이름 수정')
    await logout()
    console.log('Browser OK: validation, duplicate, signup, profile resume, persistence and sign-out')

    await enter(student)
    await see('테스트 수업')
    await go('/teacher')
    await at('/student')
    await page.getByText('테스트 수업').click()
    await at('/student/courses/c1')
    await page.locator('.student-session .attendance-badge.present').waitFor()
    assert.deepEqual(await page.locator('.student-session .attendance-badge').allTextContents(), ['출석'])
    await go('/student/courses/c2')
    await see('접근 권한이 없습니다.')
    await logout()
    await page.setViewportSize({ width: 1280, height: 820 })
    await enter(teacher)
    await see('담당 수업')
    await go('/student')
    await at('/teacher')
    await page.getByText('테스트 수업').click()
    await see('진행 중 · 기록 2건')
    await see('초안')
    await page.getByLabel('조회 회차').selectOption('draft')
    assert.equal(await page.getByText('진행 중 · 기록 2건',{exact:true}).count(),0)
    await page.getByLabel('조회 회차').selectOption('s1')
    await see('실시간 연결')
    await see('진행 중 · 기록 2건')
    await go('/teacher/courses/c2')
    await see('접근 권한이 없습니다.')
    await page.route('**/api/me', route => route.fulfill({ status: 401, json: {
      error: { code: 'UNAUTHENTICATED', message: '다시 로그인해 주세요.', retryable: false, requestId: 'test' },
    } }), { times: 1 })
    await page.reload()
    await see('다시 로그인해 주세요.')
    await click('다시 로그인')
    await at('/login')
    assert.deepEqual(errors, [])
    console.log('Browser OK: student/teacher URLs, course scope, Firestore reads and reauthentication UI')
    await verifyCourseUI(browser, origin, fresh, teacher)
  } finally {
    await browser.close()
    await web.close()
  }
}
