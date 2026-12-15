import { mkdir, writeFile } from 'node:fs/promises'
import { models, readModel, verify } from '../server/face/models.ts'

const revision = '48b10fa505aeb51fbd127fc60a5c660040e823b7'
await mkdir('models', { recursive: true })
for (const model of Object.values(models)) {
  const dir = model.file.split('_20')[0]
  const path = 'models/' + model.file
  if (await readModel(model).catch(() => null)) {
    console.log('SHA-256 OK', path)
    continue
  }
  const url = `https://media.githubusercontent.com/media/opencv/opencv_zoo/${revision}/models/${dir}/${model.file}`
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) })
  if (!response.ok) throw new Error(`${path} 다운로드 실패 (HTTP ${response.status})`)
  const bytes = verify(new Uint8Array(await response.arrayBuffer()), model.hash)
  await writeFile(path, bytes)
  console.log('SHA-256 OK', path, bytes.length)
}
