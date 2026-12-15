import assert from 'node:assert/strict'
import test from 'node:test'
import { cosine } from '../../server/face/face.ts'
import { verify } from '../../server/face/models.ts'

test('코사인 유사도는 방향을 비교하고 유효하지 않은 특징을 거절한다', () => {
  const x = Float32Array.of(1, 0)
  assert.equal(cosine(x, Float32Array.of(2, 0)), 1)
  assert.equal(cosine(x, Float32Array.of(0, 1)), 0)
  assert.equal(cosine(x, Float32Array.of(-1, 0)), -1)
  assert.throws(() => cosine(x, Float32Array.of(1)), /INVALID_DIMENSION/)
  assert.throws(() => cosine(x, Float32Array.of(0, 0)), /INVALID_VECTOR/)
  assert.throws(() => cosine(x, Float32Array.of(NaN, 0)), /INVALID_VECTOR/)
})

test('다른 해시의 모델을 로딩 전에 거절한다', () => {
  assert.throws(() => verify(Buffer.from('corrupt'), '0'.repeat(64)), /SHA-256/)
})
