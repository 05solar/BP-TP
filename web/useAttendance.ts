import { useEffect, useState } from 'react'
import type { DocumentSnapshot } from 'firebase/firestore'
import { isAttendanceStatus, type AttendanceView } from '../shared/attendance'
import { message } from './firebase'

type Feed = {records:Record<string,AttendanceView>; connection:string; error?:string}
function record(d:DocumentSnapshot):AttendanceView | undefined {
  const status = d.get('status')
  if (d.get('studentUid') !== d.id || !isAttendanceStatus(status)) return
  return {status,version:d.get('version') ?? 1,updatedAt:d.get('committedAt')?.toDate().toISOString() ?? null,corrected:d.get('source') === 'manual'}
}

// Bind exactly the document (student) or collection (course owner) the screen can read.
export function useAttendance(paths:string[], uid:string, teacher:boolean, emulators:boolean) {
  const signature = JSON.stringify(paths)
  const [online,setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const sync = () => setOnline(navigator.onLine)
    window.addEventListener('online',sync)
    window.addEventListener('offline',sync)
    return () => { window.removeEventListener('online',sync); window.removeEventListener('offline',sync) }
  },[])
  const [attempt,setAttempt] = useState(0)
  const [feeds,setFeeds] = useState<Record<string,Feed>>({})
  useEffect(() => {
    let active = true
    setFeeds({})
    function publish(path:string,documents:DocumentSnapshot[],fromCache:boolean) {
      if (!active) return
      const records:Record<string,AttendanceView> = {}
      for (const d of documents) {
        const value = record(d)
        if (value) records[d.id] = value
      }
      setFeeds(last => ({...last,[path]:{records:fromCache ? last[path]?.records ?? {} : records,
        connection:fromCache ? '서버 재연결 중' : '실시간 연결'}}))
    }
    const paths:string[] = JSON.parse(signature)
    const stops:(() => void)[] = []
    if (paths.length) void import('./attendance-store').then(({attendanceDb,collection,doc,onSnapshot}) => {
      if (!active) return
      for (const path of paths) {
        const ref = collection(attendanceDb(emulators),path+'/attendance')
        const fail = (e:Error) => {
          if (active) setFeeds(last => ({...last,[path]:{records:{},connection:'구독 중단',error:message(e)}}))
        }
        const options = {includeMetadataChanges:true}
        const stop = teacher ? onSnapshot(ref,options,s => publish(path,s.docs,s.metadata.fromCache || s.metadata.hasPendingWrites),fail)
          : onSnapshot(doc(ref,uid),options,s => publish(path,s.exists() ? [s] : [],s.metadata.fromCache || s.metadata.hasPendingWrites),fail)
        stops.push(stop)
      }
    }).catch(e => { if (active) setFeeds(Object.fromEntries(paths.map(p => [p,{records:{},connection:'구독 중단',error:message(e)}]))) })
    return () => { active = false; stops.forEach(stop => stop()) }
  },[signature,uid,teacher,emulators,attempt])
  return {feeds,online,retry:() => setAttempt(n => n+1)}
}
