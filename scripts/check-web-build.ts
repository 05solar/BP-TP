import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

async function inspect(dir: string) {
  for (const entry of await readdir(dir,{withFileTypes:true})) {
    const path = join(dir,entry.name)
    if (entry.isDirectory()) { await inspect(path); continue }
    if (/\.(?:pem|key|map|env|onnx)$/i.test(path)) throw new Error('Unexpected public file: '+path)
    if (!/\.(?:js|json|html|css|svg)$/i.test(path)) continue
    const text = await readFile(path,'utf8')
    if (/-----BEGIN (?:RSA |EC )?PRIVATE KEY-----|["']private_key["']\s*:|["']type["']\s*:\s*["']service_account["']/.test(text)) {
      throw new Error('Credential material in '+path)
    }
  }
}
await inspect('dist/web')
console.log('Public build checked for credential material')
