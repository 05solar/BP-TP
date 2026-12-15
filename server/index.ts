import { createApi } from './api.ts'
import { connectAdmin } from './firebase.ts'

import { closeDueSessions } from './attendance/finalize.ts'
import { purgeExpiredFaces } from './face/face-store.ts'
import { readyFaceModels } from './face/face-verifier.ts'

const services = connectAdmin(process.argv.includes('--emulators'))
if (!services.config.emulators) {
  await readyFaceModels()
  // The worker needs live Firestore access before it can serve attendance traffic.
  await services.db.collection('teacherAccess').limit(1).select().get()
}
async function clean() {
  try { await purgeExpiredFaces(services.db) }
  catch { console.error('얼굴 자료 만료 정리를 재시도합니다.') }
  finally { setTimeout(clean, 60000).unref() }
}
async function closeDue() {
  try { await closeDueSessions(services.db) }
  catch { console.error('회차 종료 및 결석 확정을 재시도합니다.') }
  finally { setTimeout(closeDue,15000).unref() }
}
void closeDue()
void clean()
createApi(services).listen(3000, '127.0.0.1', () => {
  console.log('API http://127.0.0.1:3000/api/health')
})
