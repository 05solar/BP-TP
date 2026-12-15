import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore'
export { collection, doc, onSnapshot } from 'firebase/firestore'
let store:Firestore | undefined
export function attendanceDb(emulators:boolean) {
  if (!store) {
    store = getFirestore()
    if (emulators) connectFirestoreEmulator(store,'127.0.0.1',8080)
  }
  return store
}
