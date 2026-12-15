import type { DocumentSnapshot } from 'firebase/firestore'
import { isAttendanceStatus, type AttendanceView } from '../../shared/attendance'
import { message } from '../auth/firebase'

type Feed = {records:Record<string,AttendanceView>; connection:string; error?:string}
function record(d:DocumentSnapshot):AttendanceView | undefined {
  const status = d.get('status')
  if (d.get('studentUid') !== d.id || !isAttendanceStatus(status)) return
  return {status,version:d.get('version') ?? 1,updatedAt:d.get('committedAt')?.toDate().toISOString() ?? null,corrected:d.get('source') === 'manual'}
}

export function createAttendanceStore(paths:string[],uid:string,teacher:boolean,emulators:boolean) {
  const observers=new Set<() => void>()
  let feeds:Record<string,Feed>={}
  let stop:(() => void) | undefined
  function update(change:(last:Record<string,Feed>) => Record<string,Feed>) {
    feeds=change(feeds)
    for (const notify of observers) notify()
  }
  function listen() {
    let active=true
    function publish(path:string,documents:DocumentSnapshot[],fromCache:boolean) {
      if (!active) return
      const records:Record<string,AttendanceView> = {}
      for (const d of documents) {
        const value = record(d)
        if (value) records[d.id] = value
      }
      update(last => ({...last,[path]:{records:fromCache ? last[path]?.records ?? {} : records,
        connection:fromCache ? '서버 재연결 중' : '실시간 연결'}}))
    }
    const stops:(() => void)[] = []
    if (paths.length) void import('./attendance-store').then(({attendanceDb,collection,doc,onSnapshot}) => {
      if (!active) return
      for (const path of paths) {
        const ref = collection(attendanceDb(emulators),path+'/attendance')
        const fail = (e:Error) => {
          if (active) update(last => ({...last,[path]:{records:{},connection:'구독 중단',error:message(e)}}))
        }
        const options = {includeMetadataChanges:true}
        const stop = teacher ? onSnapshot(ref,options,s => publish(path,s.docs,s.metadata.fromCache || s.metadata.hasPendingWrites),fail)
          : onSnapshot(doc(ref,uid),options,s => publish(path,s.exists() ? [s] : [],s.metadata.fromCache || s.metadata.hasPendingWrites),fail)
        stops.push(stop)
      }
    }).catch(e => { if (active) update(() => Object.fromEntries(paths.map(p => [p,{records:{},connection:'구독 중단',error:message(e)}]))) })
    return () => {active=false;stops.forEach(unsubscribe => unsubscribe())}
  }
  return {
    getSnapshot:() => feeds,
    subscribe(notify:() => void) {
      observers.add(notify)
      stop ??= listen()
      return () => {
        observers.delete(notify)
        if (!observers.size) {stop?.();stop=undefined;feeds={}}
      }
    },
  }
}
