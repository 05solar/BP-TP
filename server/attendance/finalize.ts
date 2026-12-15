import { randomUUID } from 'node:crypto'
import { FieldPath, Timestamp, type DocumentReference, type Firestore } from 'firebase-admin/firestore'
import { invokeCommand } from '../shared/command.ts'
import { sessionCommand } from '../courses/sessions.ts'
import { now } from '../courses/courses.ts'

// The cursor and its page of absence records commit together, including on worker restarts.
export async function finalizeSession(s:DocumentReference) {
  const db = s.firestore
  const course = s.parent.parent!
  for (;;) {
    const done = await db.runTransaction(async tx => {
      const session = await tx.get(s)
      if (session.get('status') !== 'closed' || session.get('finalizeState') !== 'running') return true
      let query = s.collection('roster').orderBy(FieldPath.documentId()).limit(40)
      const cursor = session.get('finalizeCursor')
      if (cursor) query = query.startAfter(cursor)
      const page = await tx.get(query)
      const rows = page.docs.filter(d => d.get('studentUid') === d.id && d.get('periodId') &&
        d.get('openJobId') === session.get('openJobId'))
      const endsAt = session.get('endsAt')
      if (rows.length) {
        const records = await tx.getAll(...rows.map(d => s.collection('attendance').doc(d.id)))
        const periods = await tx.getAll(...rows.map(d => course.collection('members').doc(d.id).collection('periods').doc(d.get('periodId'))))
        rows.forEach((row,i) => {
          const period = periods[i]
          if (records[i].exists || !period.exists || period.get('endedAt')?.toMillis() < endsAt.toMillis()) return
          tx.create(records[i].ref,{studentUid:row.id,status:'absent',source:'close',decidedAt:endsAt,
            committedAt:now(),version:1,verification:null})
        })
      }
      const last = page.size < 40
      tx.update(s,{finalizeState:last ? 'done' : 'running',finalizeCursor:page.docs.at(-1)?.id ?? cursor ?? null})
      return last
    })
    if (done) return
  }
}

export async function closeDueSessions(db:Firestore) {
  const due = await db.collectionGroup('sessions').where('status','==','open').where('endsAt','<=',Timestamp.now()).limit(30).get()
  for (const session of due.docs) {
    const course = session.ref.parent.parent!
    const key = randomUUID()
    await db.runTransaction(async tx => {
      const [c,s] = await tx.getAll(course,session.ref)
      if (c.get('status') === 'active' && s.get('status') === 'open' && s.get('endsAt').toMillis() <= Date.now()) {
        await invokeCommand(tx,sessionCommand(c,s.id,'close',{expectedVersion:s.get('version')},'system',key))
      }
    })
  }
  const pending = await db.collectionGroup('sessions').where('finalizeState','==','running').limit(30).get()
  for (const s of pending.docs) await finalizeSession(s.ref)
}
