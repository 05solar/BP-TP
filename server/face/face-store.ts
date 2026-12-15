import { createHash } from 'node:crypto'
import { Timestamp, type Firestore, type DocumentReference } from 'firebase-admin/firestore'

export function faceRefs(course: DocumentReference, uid: string) {
  const key = createHash('sha256').update(JSON.stringify([course.id, uid])).digest('hex')
  return {
    candidate: course.firestore.collection('faceEnrollments').doc(key),
    profile: course.firestore.collection('faceProfiles').doc(key),
  }
}

export async function purgeExpiredFaces(db: Firestore) {
  for (const name of ['faceEnrollments', 'faceProfiles','personalFaceProfiles']) {
    for (;;) {
      const expired = await db.collection(name).where('expiresAt', '<=', Timestamp.now()).limit(100).select().get()
      if (expired.empty) break
      await db.runTransaction(async tx => {
        for (const d of await tx.getAll(...expired.docs.map(d => d.ref))) {
          if (d.exists && d.get('expiresAt').toMillis() <= Date.now()) tx.delete(d.ref)
        }
      })
    }
  }
}
