import type { User } from 'firebase/auth'
import { RequestError } from '../auth/firebase'

export async function faceFetch(user: User, path: string, body?: FormData) {
  const response = await fetch('/api' + path, {
    method: body ? 'POST' : 'GET', body, cache: 'no-store',
    headers: { Authorization: 'Bearer ' + await user.getIdToken() },
    signal: AbortSignal.timeout(30000),
  })
  if (!response.ok) throw new RequestError((await response.json()).error)
  return response
}

export async function submitPhoto(user: User, path: string, photo: string, enrollment: boolean) {
  const body = new FormData()
  body.set('photo', await (await fetch(photo)).blob(), 'camera.jpg')
  if (enrollment) { body.set('consent','true'); body.set('consentVersion','2') }
  await faceFetch(user,path,body)
}
