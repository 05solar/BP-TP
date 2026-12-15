import type { IncomingMessage } from 'node:http'
import sharp from 'sharp'
import { ApiFailure, invalid } from './accounts.ts'
import { loadFaceModels } from './face.ts'
import { models } from './models.ts'

export const modelVersion = models.detector.hash + '/' + models.recognizer.hash
export const preprocessingVersion = 'letterbox640-five-point-rgb112-v1'
export const consentVersion = '1'
export const threshold = 0.40
const limit = 2 * 1024 * 1024
const large = () => new ApiFailure(413, 'FILE_TOO_LARGE', '사진은 2MB 이하여야 합니다.')
let engine: ReturnType<typeof loadFaceModels> | undefined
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
  if (Number(req.headers['content-length']) > limit + 8192) throw large()
  let total = 0
  const chunks: Buffer[] = []
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    total += chunk.length
    if (total > limit + 8192) throw large()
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
    if (file.size > limit) throw large()
    const bytes = Buffer.from(await file.arrayBuffer())
    return await extractPhoto(bytes,enrollment)
  })
}

export async function extractPhoto(bytes: Buffer, enrollment = false) {
  const decode = () => new ApiFailure(422, 'DECODE_FAILED', '사진을 읽을 수 없습니다.')
  if (!bytes.length) throw decode()
  if (bytes.length > limit) throw large()
  const meta = await sharp(bytes, { limitInputPixels: false }).metadata().catch(() => { throw decode() })
  if (!['png','jpeg'].includes(meta.format)) throw new ApiFailure(415, 'INVALID_FORMAT', 'JPEG 또는 PNG 사진을 사용하세요.')
  if (meta.width * meta.height > 16000000) throw new ApiFailure(413, 'PIXEL_LIMIT', '사진 해상도가 너무 큽니다.')
  if ((meta.pages ?? 1) !== 1) throw decode()
  // Strip metadata and bound the image kept for review. Both paths infer on the same encoding.
  const photo = await sharp(bytes).autoOrient().resize({ width: 960, height: 960, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 82 }).toBuffer().catch(() => { throw decode() })
  if (enrollment && photo.length > 900000) throw large()
  engine ??= loadFaceModels().catch(e => { engine = undefined; throw e })
  const result = await engine.then(e => e.extract(photo)).catch(() => {
    throw new ApiFailure(503, 'MODEL_UNAVAILABLE', '얼굴 모델을 사용할 수 없습니다.')
  })
  if (!result.count) throw new ApiFailure(422, 'FACE_MISSING', '얼굴이 보이도록 다시 촬영하세요.')
  if (result.count > 1) throw new ApiFailure(422, 'FACE_MULTIPLE', '한 사람만 화면에 들어오도록 촬영하세요.')
  if (!result.vector || (result.score ?? 0) < 0.8 || (result.faceSize ?? 0) < 64 || Math.min(meta.width,meta.height) < 112) {
    throw new ApiFailure(422, 'FACE_QUALITY', '밝은 곳에서 얼굴을 가까이 두고 다시 촬영하세요.')
  }
  return { embedding: Array.from(result.vector), photoBytes: enrollment ? photo : undefined }
}
