import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

export const models = {
  detector: {
    file: 'face_detection_yunet_2023mar.onnx',
    hash: '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4',
  },
  recognizer: {
    file: 'face_recognition_sface_2021dec.onnx',
    hash: '0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79',
  },
}

export function verify(bytes: Uint8Array, hash: string) {
  if (createHash('sha256').update(bytes).digest('hex') !== hash) {
    throw new Error('모델 SHA-256 불일치')
  }
  return bytes
}

export async function readModel(model: typeof models.detector) {
  return verify(await readFile('models/' + model.file), model.hash)
}
