import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { createAttendanceStore } from './attendance-observer'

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
  const store=useMemo(() => createAttendanceStore(JSON.parse(signature),uid,teacher,emulators),
    [signature,uid,teacher,emulators,attempt])
  const feeds=useSyncExternalStore(store.subscribe,store.getSnapshot)
  return {feeds,online,retry:() => setAttempt(n => n+1)}
}
