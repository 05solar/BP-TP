import test from 'node:test'
import assert from 'node:assert/strict'
import type { DocumentSnapshot } from 'firebase-admin/firestore'
import { autoAttendancePolicy, decideAttendance, manualCorrectionPolicy } from '../../server/attendance/attendance-policy.ts'
import { checkEligibility } from '../../server/attendance/check-in-rules.ts'
import { modelVersion, preprocessingVersion } from '../../server/face/face-verifier.ts'

test('공통 판정기는 주입된 정책에 따라 서버 시각 또는 정정 사유를 확인한다', () => {
  assert.equal(decideAttendance(autoAttendancePolicy,{received:99,lateAt:100}),'present')
  assert.equal(decideAttendance(autoAttendancePolicy,{received:100,lateAt:100}),'late')
  assert.equal(decideAttendance(manualCorrectionPolicy,{status:'excused',reason:'담당자 확인'}),'excused')
  for (const [status,reason] of [['pending','확인'],['present',' '],['late','가'.repeat(501)]]) {
    assert.throws(() => decideAttendance(manualCorrectionPolicy,{status,reason}),{code:'INVALID_INPUT'})
  }
})

test('자격 체인은 첫 거절에서 멈추고 정상 발급은 마지막 검사까지 통과한다', () => {
  const reads:string[]=[]
  function snapshot(id:string,fields:Record<string,unknown>,exists=true) {
    return {id,exists,get:(key:string) => {reads.push(id+'.'+key);return fields[key]}} as DocumentSnapshot
  }
  const uid='a', t=Date.now()
  const session=snapshot('s',{openJobId:'job',status:'open',startsAt:{toMillis:()=>t},endsAt:{toMillis:()=>t+1000}})
  const course=snapshot('c',{status:'active'})
  const member=snapshot('m',{status:'active',studentUid:uid,periodId:'p'})
  const row=snapshot('r',{studentUid:uid,periodId:'p',openJobId:'job'})
  const profile=snapshot('f',{courseId:'c',studentUid:uid,periodId:'p',expiresAt:{toMillis:()=>t+60000},
    modelVersion,preprocessingVersion,dimension:128})
  const facts={uid,t,session,course,member,row,profile,record:snapshot('attendance',{},false)}
  assert.equal(checkEligibility({...facts,course:snapshot('c',{status:'archived'})})?.resultCode,'NOT_ENROLLED')
  assert.deepEqual(reads,['c.status'])
  assert.equal(checkEligibility({...facts,t:t-1})?.resultCode,'NOT_STARTED')
  assert(!reads.includes('f.dimension'))
  assert.equal(checkEligibility(facts),undefined)
  assert(reads.includes('f.dimension'))
})
