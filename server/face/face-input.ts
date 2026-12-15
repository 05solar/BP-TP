import type { IncomingMessage } from 'node:http'
import { ApiFailure, invalid } from '../auth/accounts.ts'
import { faceVerifier, photoLimit, photoTooLarge } from './face-verifier.ts'
export { modelVersion, preprocessingVersion, threshold } from './face-verifier.ts'
export const extractPhoto = faceVerifier.describe
export const consentVersion = '1'
let running = 0
const attempts = new Map<string, { start: number; count: number }>()

let uploads = 0
export async function readMultipart(req: IncomingMessage) {
  if (uploads >= 8) throw new ApiFailure(429,'RATE_LIMITED','잠시 후 다시 제출하세요.')
  uploads++
  try { return await parseMultipart(req) } finally { uploads-- }
}

async function parseMultipart(req: IncomingMessage) {
  const type = req.headers['content-type'] ?? ''
  if (!type.startsWith('multipart/form-data;')) throw invalid()
  if (Number(req.headers['content-length']) > photoLimit + 8192) throw photoTooLarge()
  let total = 0
  const chunks: Buffer[] = []
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    total += chunk.length
    if (total > photoLimit + 8192) throw photoTooLarge()
    chunks.push(chunk)
  }
  const received = Date.now()
  const fields = await new Response(Buffer.concat(chunks), { headers: { 'Content-Type': type } })
    .formData().catch(() => { throw invalid() })
  return { fields, received }
}

export async function withFaceSlot<T>(uid: string, task: () => Promise<T>) {
  const now = Date.now()
  for (const [id, rate] of attempts) if (now - rate.start >= 60000) attempts.delete(id)
  const rate = attempts.get(uid) ?? { start: now, count: 0 }
  if (rate.count >= 10 || running >= 2) throw new ApiFailure(429, 'FACE_BUSY', '잠시 후 다시 시도하세요.')
  attempts.set(uid, { ...rate, count: rate.count + 1 })
  running++
  try { return await task() } finally { running-- }
}

export async function extractUpload(req: IncomingMessage, uid: string, enrollment: boolean) {
  return withFaceSlot(uid, async () => {
    const {fields} = await readMultipart(req)
    const keys = enrollment ? ['photo','consent','consentVersion'] : ['photo']
    if ([...fields.keys()].length !== keys.length || keys.some(k => fields.getAll(k).length !== 1)) throw invalid()
    if (enrollment && (fields.get('consent') !== 'true' || fields.get('consentVersion') !== consentVersion)) throw invalid()
    const file = fields.get('photo')
    if (!(file instanceof File)) throw invalid()
    if (file.size > photoLimit) throw photoTooLarge()
    const bytes = Buffer.from(await file.arrayBuffer())
    return await extractPhoto(bytes,enrollment)
  })
}
