import { deleteApp } from 'firebase-admin/app'
import { FieldValue } from 'firebase-admin/firestore'
import { connectAdmin } from '../server/firebase.ts'

const [mode, projectId, action, uid, ...extra] = process.argv.slice(2)
if (!['--emulators', '--live'].includes(mode) || !projectId ||
    projectId !== (mode === '--emulators' ? 'demo-bp-tp' : process.env.FIREBASE_PROJECT_ID) ||
    !['grant-teacher', 'revoke-teacher'].includes(action) || !uid || uid.includes('/') || extra.length) {
  console.error('npm run teacher -- (--emulators|--live) PROJECT_ID (grant-teacher|revoke-teacher) UID')
  process.exit(1)
}

const { app, auth, db } = connectAdmin(mode === '--emulators')
try {
  const account = await auth.getUser(uid)
  if (account.disabled && action === 'grant-teacher') throw new Error()
  const claims = { ...account.customClaims }
  const access = db.collection('teacherAccess').doc(uid)
  const active = (await access.get()).data()?.active === true
  const setActive = (value: boolean) => access.set({ active: value, updatedAt: FieldValue.serverTimestamp() })
  if (action === 'grant-teacher') {
    if (claims.teacher !== true) await auth.setCustomUserClaims(uid, { ...claims, teacher: true })
    if (!active) await setActive(true)
  } else {
    if (active) await setActive(false)
    if ('teacher' in claims) {
      delete claims.teacher
      await auth.setCustomUserClaims(uid, claims)
    }
    await auth.revokeRefreshTokens(uid)
  }
  console.log(new Date().toISOString(), projectId, uid, action, '완료. 대상 계정은 다시 로그인하세요.')
} catch {
  console.error('교수 권한 변경을 완료하지 못했습니다. 프로젝트와 UID, 관리 권한을 확인하세요.')
  process.exitCode = 1
} finally {
  await deleteApp(app)
}
