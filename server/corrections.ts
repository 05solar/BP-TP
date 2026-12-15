import { createHash } from 'node:crypto'
import type { DocumentReference, DocumentSnapshot, Firestore } from 'firebase-admin/firestore'
import type { Account } from '../shared/account.ts'
import { isAttendanceStatus, type HistoryRow } from '../shared/attendance.ts'
import { validText } from '../shared/courses.ts'
import { ApiFailure, forbidden, invalid } from './accounts.ts'
import { activeOnly, assertOwner, conflict, now, only, teacherOnly, type Body } from './courses.ts'

export async function corrections(session:DocumentReference, uid:string, account:Account, body?:Body, key?:unknown) {
  teacherOnly(account)
  const db = session.firestore
  const course = session.parent.parent!
  const record = session.collection('attendance').doc(uid)
  return db.runTransaction(async tx => {
    const [c,access,s,row,current] = await tx.getAll(course,db.doc('teacherAccess/'+account.uid),session,
      session.collection('roster').doc(uid),record)
    assertOwner(c,account)
    if (access.get('active') !== true) throw forbidden()
    if (!row.get('openJobId') || row.get('openJobId') !== s.get('openJobId') ||
        row.get('studentUid') !== uid || current.get('studentUid') !== uid) throw forbidden()
    const logs = db.collection('auditLogs')
    if (!body) {
      const entries = await tx.get(logs.where('recordPath','==',record.path))
      return {items:entries.docs.sort((a,b) => b.get('after').version-a.get('after').version).map(d => ({
        before:d.get('before').status,after:d.get('after').status,reason:d.get('reason'),
        actorUid:d.get('actorUid'),createdAt:d.get('createdAt').toDate().toISOString(),requestId:d.id,
      }))}
    }
    only(body,['status','reason','expectedVersion'])
    if (!isAttendanceStatus(body.status) || !validText(body.reason,500) ||
        typeof body.expectedVersion !== 'number' || !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 1 ||
        typeof key !== 'string' || !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(key)) throw invalid()
    const id = createHash('sha256').update(JSON.stringify([account.uid,'correction',record.path,key])).digest('hex')
    const event = logs.doc(id)
    const prior = await tx.get(event)
    const reason = body.reason.trim()
    if (prior.exists) {
      if (prior.get('after').status !== body.status || prior.get('before').version !== body.expectedVersion ||
          prior.get('reason') !== reason) throw new ApiFailure(409,'KEY_REUSED','다른 정정 요청에 사용한 키입니다.')
      return { ...prior.get('after'),eventId:id }
    }
    activeOnly(c)
    if (!(s.get('status') === 'open' || (s.get('status') === 'closed' && s.get('finalizeState') === 'done'))) {
      throw conflict('진행 중이거나 결석 확정이 끝난 회차만 정정할 수 있습니다.')
    }
    const before = { status:current.get('status'),source:current.get('source') ?? null,version:current.get('version') ?? 1 }
    if (before.version !== body.expectedVersion) throw new ApiFailure(409,'VERSION_CONFLICT','다른 화면에서 정정했습니다. 최신 상태를 확인하고 다시 선택하세요.')
    if (!isAttendanceStatus(before.status) || before.status === body.status) throw invalid()
    const after = { status:body.status,source:'manual',version:before.version+1 }
    tx.update(record,{ ...after,decidedAt:now(),committedAt:now(),verification:null })
    tx.create(event,{ actorUid:account.uid,courseId:c.id,sessionId:s.id,studentUid:uid,recordPath:record.path,
      action:'correct',requestId:id,before,after,reason,createdAt:now() })
    return { ...after,eventId:id }
  })
}

export async function studentHistory(db:Firestore, account:Account) {
  if (account.role !== 'student') throw forbidden()
  const records = await db.collectionGroup('attendance').where('studentUid','==',account.uid).get()
  const own = records.docs.filter(d => d.id === account.uid &&
    /^courses\/[^/]+\/sessions\/[^/]+\/attendance\/[^/]+$/.test(d.ref.path) && isAttendanceStatus(d.get('status')))
  const refs = new Map<string,DocumentReference>()
  for (const d of own) {
    const session = d.ref.parent.parent!
    refs.set(session.path,session)
    refs.set(session.parent.parent!.path,session.parent.parent!)
  }
  const parents = new Map<string,DocumentSnapshot>()
  const unique = [...refs.values()]
  for (let i=0;i<unique.length;i+=100) {
    for (const d of await db.getAll(...unique.slice(i,i+100))) parents.set(d.ref.path,d)
  }
  const rows:HistoryRow[] = []
  for (const d of own) {
    const session = d.ref.parent.parent!
    const s = parents.get(session.path)!, c = parents.get(session.parent.parent!.path)!
    if (!s.exists || !c.exists || s.get('status') === 'draft') continue
    rows.push({ courseId:c.id,title:c.get('title'),archived:c.get('status') === 'archived',sessionId:s.id,
      number:s.get('number'),cancelled:s.get('status') === 'cancelled',status:d.get('status'),
      version:d.get('version') ?? 1,corrected:d.get('source') === 'manual',updatedAt:d.get('committedAt')?.toDate().toISOString() ?? null })
  }
  return {items:rows.sort((a,b) => a.title.localeCompare(b.title,'ko') || b.number-a.number)}
}
