import test from 'node:test'
import assert from 'node:assert/strict'
import {distanceM,evaluateLocation} from '../../server/attendance/location.ts'
import type {Session} from '../../shared/courses.ts'
const t = Date.UTC(2026,0,1)
const iso = (offset:number) => new Date(t+offset).toISOString()
const s:Session = {id:'s',number:1,placeName:'A',status:'open',version:1,latitude:0,longitude:0,
  startsAt:iso(-60000),lateAt:iso(1000),endsAt:iso(120000),radiusM:50,maxAccuracyM:30}
const point = {latitude:0,longitude:0,accuracy:30,timestamp:t}
test('동일 좌표, 거리 단위, 반경 양쪽과 정확히 경계',()=>{
  assert.equal(distanceM(0,0,0,0),0)
  assert(Math.abs(distanceM(0,0,0,1)-111194.93)<0.1)
  const p = {...point,longitude:0.0001}
  const distance = distanceM(0,0,p.latitude,p.longitude)
  for (const [delta,code] of [[-0.001,'OUT_OF_RANGE'],[0,'OK'],[0.001,'OK']] as const)
    assert.equal(evaluateLocation({...s,radiusM:distance+delta},p,t).code,code)
})
test('좌표·정확도·시각의 형식과 경계',()=>{
  assert.equal(evaluateLocation({...s,latitude:undefined},point,t).code,'LOCATION_NOT_CONFIGURED')
  for(const bad of [{latitude:91},{longitude:-181},{accuracy:-1},{accuracy:NaN},
    {latitude:Infinity},{longitude:'0'},{timestamp:null}])
    assert.equal(evaluateLocation(s,{...point,...bad},t).code,'INVALID_LOCATION')
  assert.equal(evaluateLocation(s,{...point,accuracy:30.01},t).code,'LOCATION_INACCURATE')
  for(const age of [-5001,-5000,30000,30001])
    assert.equal(evaluateLocation(s,{...point,timestamp:t-age},t).code, age < -5000 || age > 30000 ? 'LOCATION_STALE':'OK')
})
test('서버 수신 시각의 시작·지각·종료 경계',()=>{
  for(const [offset,expected] of [[-60001,'WINDOW_CLOSED'],[-60000,'present'],[999,'present'],[1000,'late'],
    [119999,'late'],[120000,'WINDOW_CLOSED']] as const){
    const r=evaluateLocation(s,{...point,timestamp:t+offset},t+offset)
    assert.equal(r.timeStatus ?? r.code,expected)
  }
})
