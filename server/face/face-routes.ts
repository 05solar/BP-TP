import type { IncomingMessage } from 'node:http'
import { randomUUID } from 'node:crypto'
import { Timestamp, type Firestore, type DocumentSnapshot } from 'firebase-admin/firestore'
import type { Account } from '../../shared/account.ts'
import { ApiFailure, forbidden } from '../auth/accounts.ts'
import { faceVerifier } from './face-verifier.ts'
import { extractUpload, modelVersion, preprocessingVersion, consentVersion } from './face-input.ts'

export function usableFace(profile:DocumentSnapshot,uid:string,time:number) {
  return profile.exists && profile.get('studentUid') === uid && profile.get('expiresAt')?.toMillis() > time &&
    profile.get('modelVersion') === modelVersion && profile.get('preprocessingVersion') === preprocessingVersion &&
    profile.get('dimension') === 128
}

export async function personalFace(req:IncomingMessage,db:Firestore,account:Account,path:string) {
  if (account.role !== 'student') throw forbidden()
  const ref = db.collection('personalFaceProfiles').doc(account.uid)
  const before = await ref.get()
  const current = before.get('profileId') ?? null
  const registered = usableFace(before,account.uid,Date.now())
  if (req.method === 'GET') return {data:{registered,profileId:current}}
  if (req.method === 'DELETE') {
    await db.runTransaction(async tx => {
      const profile=await tx.get(ref)
      if (!profile.exists || req.headers['if-match'] !== '"'+profile.get('profileId')+'"') {
        throw new ApiFailure(409,'VERSION_CONFLICT','등록 상태가 바뀌었어요. 새로고침 후 다시 시도하세요.')
      }
      tx.delete(ref)
    })
    return {data:{deleted:true}}
  }
  const registering = path === '/api/me/face'
  if (!registering && !registered) throw new ApiFailure(422,'FACE_NOT_REGISTERED','내 프로필에서 얼굴을 먼저 등록하세요.')
  const {embedding} = await extractUpload(req,account.uid,registering)
  return db.runTransaction(async tx => {
    const latest = await tx.get(ref)
    if ((latest.get('profileId') ?? null) !== current) throw new ApiFailure(409,'VERSION_CONFLICT','처리 중 기준 얼굴이 변경됐어요. 다시 촬영하세요.')
    if (!registering) {
      if (!usableFace(latest,account.uid,Date.now())) throw new ApiFailure(422,'FACE_NOT_REGISTERED','내 프로필에서 얼굴을 다시 등록하세요.')
      if (!faceVerifier.matches(latest.get('embedding'),embedding)) throw new ApiFailure(422,'FACE_MISMATCH','등록한 얼굴과 일치하지 않아요. 정면을 보고 다시 촬영하세요.')
      return {data:{matched:true}}
    }
    const profileId=randomUUID()
    tx.set(ref,{studentUid:account.uid,profileId,embedding,modelVersion,preprocessingVersion,dimension:128,
      consentVersion,registeredAt:Timestamp.now(),expiresAt:Timestamp.fromMillis(Date.now()+90*86400000)})
    return {data:{registered:true,profileId}}
  })
}
