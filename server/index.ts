import { createApi } from './api.ts'
import { connectAdmin } from './firebase.ts'

const services = connectAdmin(process.argv.includes('--emulators'))
createApi(services).listen(3000, '127.0.0.1', () => {
  console.log('API http://127.0.0.1:3000/api/health')
})
