import sharp from 'sharp'
import { ApiFailure } from '../auth/accounts.ts'
import { cosine, loadFaceModels } from './face.ts'
import { models } from './models.ts'

export const modelVersion = models.detector.hash + '/' + models.recognizer.hash
export const preprocessingVersion = 'letterbox640-five-point-rgb112-v1'
export const threshold = 0.40
export const photoLimit = 2 * 1024 * 1024
export const photoTooLarge = () => new ApiFailure(413, 'FILE_TOO_LARGE', '사진은 2MB 이하여야 합니다.')
let engine: ReturnType<typeof loadFaceModels> | undefined

export function readyFaceModels() {
  engine ??= loadFaceModels().catch(error => { engine = undefined; throw error })
  return engine
}

export interface FaceVerifier {
  describe(bytes:Buffer, enrollment?:boolean):Promise<{ embedding:number[]; photoBytes:Buffer | undefined }>
  matches(reference:number[], observed:number[]):boolean
}

async function describe(bytes: Buffer, enrollment = false) {
  const decode = () => new ApiFailure(422, 'DECODE_FAILED', '사진을 읽을 수 없습니다.')
  if (!bytes.length) throw decode()
  if (bytes.length > photoLimit) throw photoTooLarge()
  const meta = await sharp(bytes, { limitInputPixels: false }).metadata().catch(() => { throw decode() })
  if (!['png','jpeg'].includes(meta.format)) throw new ApiFailure(415, 'INVALID_FORMAT', 'JPEG 또는 PNG 사진을 사용하세요.')
  if (meta.width * meta.height > 16000000) throw new ApiFailure(413, 'PIXEL_LIMIT', '사진 해상도가 너무 큽니다.')
  if ((meta.pages ?? 1) !== 1) throw decode()
  // Strip metadata and bound the image kept for review. Both paths infer on the same encoding.
  const photo = await sharp(bytes).autoOrient().resize({ width: 960, height: 960, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 82 }).toBuffer().catch(() => { throw decode() })
  if (enrollment && photo.length > 900000) throw photoTooLarge()
  const result = await readyFaceModels().then(e => e.extract(photo)).catch(() => {
    throw new ApiFailure(503, 'MODEL_UNAVAILABLE', '얼굴 모델을 사용할 수 없습니다.')
  })
  if (!result.count) throw new ApiFailure(422, 'FACE_MISSING', '얼굴이 보이도록 다시 촬영하세요.')
  if (result.count > 1) throw new ApiFailure(422, 'FACE_MULTIPLE', '한 사람만 화면에 들어오도록 촬영하세요.')
  if (!result.vector || (result.score ?? 0) < 0.8 || (result.faceSize ?? 0) < 64 || Math.min(meta.width,meta.height) < 112) {
    throw new ApiFailure(422, 'FACE_QUALITY', '밝은 곳에서 얼굴을 가까이 두고 다시 촬영하세요.')
  }
  return { embedding: Array.from(result.vector), photoBytes: enrollment ? photo : undefined }
}

export const faceVerifier:FaceVerifier = {
  describe,
  matches(reference,observed) {
    return cosine(Float32Array.from(reference),Float32Array.from(observed)) >= threshold
  },
}
