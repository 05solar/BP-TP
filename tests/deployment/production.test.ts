import assert from 'node:assert/strict'
import test from 'node:test'
import { connectAdmin } from '../../server/firebase.ts'

test('운영 설정과 섞인 에뮬레이터를 네트워크 접근 전에 거절한다', () => {
  const previous = {...process.env}
  try {
    Object.assign(process.env,{NODE_ENV:'production',FIREBASE_PROJECT_ID:'release-fixture',
      FIREBASE_API_KEY:'public',FIREBASE_APP_ID:'app',FIREBASE_AUTH_DOMAIN:'release-fixture.firebaseapp.com'})
    assert.throws(() => connectAdmin(true),/환경 불일치/)
    process.env.FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:9099'
    assert.throws(() => connectAdmin(false),/운영 설정/)
    delete process.env.FIREBASE_AUTH_EMULATOR_HOST
    process.env.FIREBASE_PROJECT_ID='demo-bp-tp'
    assert.throws(() => connectAdmin(false),/운영 설정/)
  } finally {
    for (const key of ['NODE_ENV','FIREBASE_PROJECT_ID','FIREBASE_API_KEY','FIREBASE_APP_ID','FIREBASE_AUTH_DOMAIN','FIREBASE_AUTH_EMULATOR_HOST']) {
      if (previous[key] === undefined) delete process.env[key]
      else process.env[key] = previous[key]
    }
  }
})
