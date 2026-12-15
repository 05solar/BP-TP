import { applicationDefault, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import type { FirebaseConfig } from '../shared/account.ts'

const demo = 'demo-bp-tp'

export function connectAdmin(emulators: boolean) {
  const env = process.env
  let config: FirebaseConfig
  if (emulators) {
    if (env.NODE_ENV === 'production' ||
        (env.GCLOUD_PROJECT && env.GCLOUD_PROJECT !== demo) ||
        (env.FIREBASE_AUTH_EMULATOR_HOST && env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9099') ||
        (env.FIRESTORE_EMULATOR_HOST && env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080')) {
      throw new Error('로컬 Firebase 환경 불일치')
    }
    env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099'
    env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080'
    config = { emulators, projectId: demo, apiKey: 'demo-key', appId: 'demo-app', authDomain: demo + '.firebaseapp.com' }
  } else {
    const { FIREBASE_PROJECT_ID: projectId, FIREBASE_API_KEY: apiKey,
      FIREBASE_APP_ID: appId, FIREBASE_AUTH_DOMAIN: authDomain } = env
    if (!projectId || projectId.startsWith('demo-') || !apiKey || !authDomain || !appId ||
        Object.keys(env).some(key => key.endsWith('_EMULATOR_HOST') && env[key]) ||
        (env.GCLOUD_PROJECT && env.GCLOUD_PROJECT !== projectId)) {
      throw new Error('Firebase 운영 설정을 확인하세요. 로컬 개발은 npm run dev를 사용하세요.')
    }
    config = { emulators, projectId, apiKey, appId, authDomain }
  }
  const app = initializeApp({ projectId: config.projectId, ...(!emulators && { credential: applicationDefault() }) })
  return { app, config, auth: getAuth(app), db: getFirestore(app) }
}
export type Services = ReturnType<typeof connectAdmin>
