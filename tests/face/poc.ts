import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { cosine, loadFaceModels } from '../../server/face/face.ts'
import { illustration } from './fixtures.ts'

const directory = process.env.FACE_SAMPLE_DIR
const elapsed = (start: number) => +(performance.now() - start).toFixed(2)

async function sample(name: string) {
  const path = join(directory!, name + '.jpg')
  if ((await stat(path)).size > 8 * 1024 * 1024) throw new Error('FILE_TOO_LARGE')
  return readFile(path)
}

async function run() {
  const start = performance.now()
  const engine = await loadFaceModels()
  console.log({ input: directory ? 'local-files' : 'illustrations', loadMs: elapsed(start) })
  try {
    let reference: Float32Array | undefined
    for (const name of ['a', 'a-shift', 'b', 'blank'] as const) {
      const image = directory && name !== 'blank' ? await sample(name) : await illustration(name)
      const t = performance.now()
      const { count, score, vector } = await engine.extract(image)
      if (name === 'a') reference = vector
      const similarity = reference && vector && name !== 'a' ? cosine(reference, vector) : undefined
      console.log(JSON.stringify({ name, count, score, dimension: vector?.length, similarity, ms: elapsed(t) }))
      if (name === 'blank' ? count !== 0 : !vector) process.exitCode = 1
    }
  } finally {
    await engine.close()
  }
}

run().catch((error: NodeJS.ErrnoException) => {
  if (error.code === 'ENOENT') console.error('모델 또는 표본 누락. npm run models 및 FACE_SAMPLE_DIR을 확인하세요.')
  else if (/^[A-Z_]+$|^모델 SHA-256 불일치$/.test(error.message)) console.error(error.message)
  else console.error('추론 실패. CPU 런타임과 JPEG 형식, 해상도를 확인하세요.')
  process.exitCode = 1
})
