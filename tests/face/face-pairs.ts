import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { extractPhoto, threshold } from '../../server/face/face-input.ts'
import { ApiFailure } from '../../server/auth/accounts.ts'
import { cosine } from '../../server/face/face.ts'

const root = process.argv[2] ?? '.private'
async function evaluate(pairs: { same: boolean; a: string; b: string }[]) {
  const groups: number[][] = [[],[]]
  const failures: Record<string,number> = {}
  for (const pair of pairs) {
    try {
      const a = await extractPhoto(await readFile(pair.a))
      const b = await extractPhoto(await readFile(pair.b))
      groups[Number(pair.same)].push(cosine(Float32Array.from(a.embedding),Float32Array.from(b.embedding)))
    } catch (e) {
      if (!(e instanceof ApiFailure) || e.status >= 500) throw e
      failures[e.code] = (failures[e.code] ?? 0) + 1
    }
  }
  for (const [i,scores] of groups.entries()) {
    scores.sort((a,b) => a-b)
    console.log({same: !!i, total:pairs.filter(p => p.same === !!i).length, scored:scores.length,
      min:scores[0],median:scores[Math.floor(scores.length/2)],max:scores.at(-1), accepted:scores.filter(s => s >= threshold).length})
  }
  console.log({failures, threshold})
}
if (process.argv[3] === 'camera') {
  for (const condition of ['front','light','angle']) {
    console.log(condition)
    const pairs = ['a','b'].flatMap(person => ['a','b'].map(reference => ({
      same:person === reference,a:join(root,reference + '-reference.jpg'),
      b:join(root,person + '-' + condition + '.jpg'),
    })))
    await evaluate(pairs)
  }
} else {
  const path = (name:string,index:string) => join(root,'lfw',name,name + '_' + index.padStart(4,'0') + '.jpg')
  for (const split of ['Train','Test']) {
    const rows = (await readFile(join(root,'pairsDev' + split + '.txt'),'utf8')).trim().split(/\r?\n/).slice(1).map(s => s.split(/\s+/))
    const pairs = [3,4].flatMap(n => rows.filter(row => row.length === n).slice(0,50).map(row =>
      ({same:n === 3,a:path(row[0],row[1]), b:n === 3 ? path(row[0],row[2]) : path(row[2],row[3])})))
    console.log(split)
    await evaluate(pairs)
    if (process.argv[3] === 'calibrate') break
  }
}
