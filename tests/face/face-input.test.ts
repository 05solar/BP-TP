import assert from 'node:assert/strict'
import test from 'node:test'
import { tmpdir } from 'node:os'
import { mkdtemp, rmdir } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { extractPhoto } from '../../server/face/face-input.ts'
import { illustration } from './fixtures.ts'

test('잘못된 이미지, 형식, 픽셀 수와 모델 누락을 구분한다', async () => {
  await assert.rejects(extractPhoto(Buffer.from('invalid')), {code:'DECODE_FAILED'})
  await assert.rejects(extractPhoto(Buffer.alloc(2 * 1024 * 1024 + 1)), {code:'FILE_TOO_LARGE'})
  const raw = { width:16,height:16,channels:3 as const,background:'white' }
  await assert.rejects(extractPhoto(await sharp({create:raw}).webp().toBuffer()), {code:'INVALID_FORMAT'})
  const oversized = await sharp({create:{...raw,width:4001,height:4000}}).png().toBuffer()
  await assert.rejects(extractPhoto(oversized), {code:'PIXEL_LIMIT'})
  const empty = await mkdtemp(join(tmpdir(),'face-models-'))
  const cwd = process.cwd()
  try {
    process.chdir(empty)
    await assert.rejects(extractPhoto(await illustration('a')), {code:'MODEL_UNAVAILABLE'})
  } finally { process.chdir(cwd); await rmdir(empty) }
})

test('두 얼굴이 있는 합성 입력은 실제 검출기로 거절한다', async () => {
  const face = await illustration('a')
  const pair = await sharp({create:{width:1280,height:640,channels:3,background:'white'}})
    .composite([{input:face,left:0,top:0},{input:face,left:640,top:0}]).png().toBuffer()
  await assert.rejects(extractPhoto(pair), {code:'FACE_MULTIPLE'})
})
