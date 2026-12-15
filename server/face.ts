import { InferenceSession, Tensor } from 'onnxruntime-node'
import sharp from 'sharp'
import { models, readModel } from './models.ts'

const size = 640
const crop = 112
// OpenCV FaceRecognizerSF의 오른눈, 왼눈, 코, 양쪽 입꼬리 기준점
const template = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366],
  [41.5493, 92.3655], [70.7299, 92.2041]]
type Face = { score: number, x: number, y: number, w: number, h: number, points: number[][] }

function overlap(a: Face, b: Face) {
  const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
  const h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
  return w * h / (a.w * a.h + b.w * b.h - w * h)
}

function detect(output: InferenceSession.ReturnType) {
  const candidates: Face[] = []
  for (const stride of [8, 16, 32]) {
    const cols = size / stride
    const data = (name: string) => output[name + '_' + stride].data as Float32Array
    const cls = data('cls'), obj = data('obj'), bbox = data('bbox'), kps = data('kps')
    for (let i = 0; i < cls.length; i++) {
      const score = Math.sqrt(Math.min(1, Math.max(0, cls[i])) * Math.min(1, Math.max(0, obj[i])))
      if (!(score >= 0.7)) continue
      const col = i % cols, row = Math.floor(i / cols)
      const w = Math.exp(bbox[4*i+2]) * stride, h = Math.exp(bbox[4*i+3]) * stride
      const x = (col + bbox[4*i]) * stride - w / 2
      const y = (row + bbox[4*i+1]) * stride - h / 2
      const points = template.map((_, k) => [
        (col + kps[10*i+2*k]) * stride, (row + kps[10*i+2*k+1]) * stride,
      ])
      candidates.push({ score, x, y, w, h, points })
    }
  }
  const faces: Face[] = []
  for (const face of candidates.sort((a, b) => b.score - a.score)) {
    if (!faces.some(other => overlap(face, other) > 0.3)) faces.push(face)
  }
  return faces
}

// 다섯 점의 최소제곱 유사 변환을 구해 출력 픽셀에서 원본 좌표로 역매핑한다.
function align(rgb: Buffer, points: number[][]) {
  const mean = (p: number[][], axis: number) => p.reduce((sum, v) => sum + v[axis], 0) / p.length
  const cx = mean(points, 0), cy = mean(points, 1)
  const tx = mean(template, 0), ty = mean(template, 1)
  let dot = 0, cross = 0, norm = 0
  for (const [i, point] of points.entries()) {
    const dx = point[0] - cx, dy = point[1] - cy
    const u = template[i][0] - tx, v = template[i][1] - ty
    dot += dx*u + dy*v
    cross += dx*v - dy*u
    norm += dx*dx + dy*dy
  }
  const scale = norm / (dot*dot + cross*cross)
  if (!Number.isFinite(scale)) throw new Error('ALIGNMENT_FAILED')
  const a = dot*scale, b = cross*scale
  const pixels = new Float32Array(3 * crop * crop)
  for (let i = 0; i < crop * crop; i++) {
    const u = i % crop - tx, v = Math.floor(i / crop) - ty
    const x = cx + a*u + b*v, y = cy - b*u + a*v
    if (x < 0 || x >= size-1 || y < 0 || y >= size-1) continue
    const p = (Math.floor(y) * size + Math.floor(x)) * 3
    const fx = x % 1, fy = y % 1
    for (let c = 0; c < 3; c++) {
      const top = p + c, bottom = top + size * 3
      pixels[c*crop*crop+i] = (1-fy) * ((1-fx)*rgb[top] + fx*rgb[top+3])
        + fy * ((1-fx)*rgb[bottom] + fx*rgb[bottom+3])
    }
  }
  return new Tensor('float32', pixels, [1, 3, crop, crop])
}

export function cosine(a: Float32Array, b: Float32Array) {
  if (a.length !== b.length) throw new Error('INVALID_DIMENSION')
  const dot = a.reduce((sum, x, i) => sum + x * b[i], 0)
  const value = dot / (Math.hypot(...a) * Math.hypot(...b))
  if (!Number.isFinite(value)) throw new Error('INVALID_VECTOR')
  return value
}

export async function loadFaceModels() {
  const options = { executionProviders: ['cpu'], intraOpNumThreads: 2, logSeverityLevel: 3 } as const
  const detector = await InferenceSession.create(await readModel(models.detector), options)
  const recognizer = await readModel(models.recognizer)
    .then(bytes => InferenceSession.create(bytes, options))
    .catch(async error => { await detector.release(); throw error })
  return {
    async extract(bytes: Buffer) {
      if (bytes.length > 8 * 1024 * 1024) throw new Error('FILE_TOO_LARGE')
      const image = sharp(bytes, { limitInputPixels: 16_000_000 })
      const { format } = await image.metadata()
      if (format !== 'jpeg' && format !== 'png') throw new Error('INVALID_FORMAT')
      const rgb = await image.autoOrient().resize(size, size, { fit: 'contain' })
        .removeAlpha().toColourspace('srgb').raw().toBuffer()
      const bgr = new Float32Array(rgb.length)
      for (let i = 0; i < size * size; i++) {
        for (let c = 0; c < 3; c++) bgr[c*size*size+i] = rgb[3*i+2-c]
      }
      const input = new Tensor('float32', bgr, [1, 3, size, size])
      const faces = detect(await detector.run({ input }))
      if (faces.length !== 1) return { count: faces.length }
      const result = await recognizer.run({ data: align(rgb, faces[0].points) })
      const vector = result.fc1.data as Float32Array
      if (vector.length !== 128 || !Number.isFinite(Math.hypot(...vector)) || !Math.hypot(...vector)) {
        throw new Error('INVALID_VECTOR')
      }
      return { count: 1, score: faces[0].score, faceSize: Math.min(faces[0].w, faces[0].h), vector }
    },
    async close() {
      await Promise.all([detector.release(), recognizer.release()])
    },
  }
}
