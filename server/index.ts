import { createApi } from './api.ts'
import { connectAdmin } from './firebase.ts'

import { purgeExpiredFaces } from './face-store.ts'

const services = connectAdmin(process.argv.includes('--emulators'))
async function clean() {
  try { await purgeExpiredFaces(services.db) }
  catch { console.error('얼굴 자료 만료 정리를 재시도합니다.') }
  finally { setTimeout(clean, 60000).unref() }
}
void clean()
createApi(services).listen(3000, '127.0.0.1', () => {
  console.log('API http://127.0.0.1:3000/api/health')
})
