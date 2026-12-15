import { createHash } from 'node:crypto'
import type { DocumentReference, DocumentSnapshot, Firestore, Transaction } from 'firebase-admin/firestore'
import type { Account } from '../../shared/account.ts'
import { isAttendanceStatus, type AttendanceStatus, type HistoryRow } from '../../shared/attendance.ts'
import { AttendanceWorkflow } from './attendance-workflow.ts'
import { decideAttendance, manualCorrectionPolicy } from './attendance-policy.ts'
import { invokeCommand, type TransactionCommand } from '../shared/command.ts'
import { ApiFailure, forbidden, invalid } from '../auth/accounts.ts'
import { activeOnly, assertOwner, conflict, now, only, teacherOnly, type Body } from '../courses/courses.ts'

async function correctionTarget(tx:Transaction,session:DocumentReference,uid:string) {
  const record=session.collection('attendance').doc(uid)
  const [s,row,current] = await tx.getAll(session,session.collection('roster').doc(uid),record)
  if (!row.get('openJobId') || row.get('openJobId') !== s.get('openJobId') ||
      row.get('studentUid') !== uid || current.get('studentUid') !== uid) throw forbidden()
  return {s,current,record}
}
export async function correctionHistory(session:DocumentReference,uid:string,account:Account) {
  teacherOnly(account)
  const db=session.firestore
  return db.runTransaction(async tx => {
    const [c,access]=await tx.getAll(session.parent.parent!,db.doc('teacherAccess/'+account.uid))
    assertOwner(c,account)
    if (access.get('active') !== true) throw forbidden()
    const {record}=await correctionTarget(tx,session,uid)
    const entries=await tx.get(db.collection('auditLogs').where('recordPath','==',record.path))
    return {items:entries.docs.sort((a,b) => b.get('after').version-a.get('after').version).map(d => ({
      before:d.get('before').status,after:d.get('after').status,reason:d.get('reason'),
      actorUid:d.get('actorUid'),createdAt:d.get('createdAt').toDate().toISOString(),requestId:d.id,
    }))}
  })
}

type CorrectionInput = {version:number;status:unknown;reason:unknown;key:string}
type Decision = {status:AttendanceStatus;reason:string}
type Corrected = {status:AttendanceStatus;source:string;version:number;eventId:string}
export class ManualCorrectionWorkflow extends AttendanceWorkflow<CorrectionInput,Decision,Corrected,Corrected> {
  private readonly uid:string
  private readonly readBody:() => Promise<Body>
  private readonly key:unknown
  constructor(session:DocumentReference,uid:string,account:Account,body:() => Promise<Body>,key:unknown) {
    super(account,session,'teacher')
    this.uid=uid
    this.readBody=body
    this.key=key
  }
  protected async input():Promise<CorrectionInput> {
    const body=await this.readBody()
    only(body,['status','reason','expectedVersion'])
    if (typeof body.expectedVersion !== 'number' || !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 1 ||
        typeof this.key !== 'string' || !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(this.key)) throw invalid()
    return {version:body.expectedVersion,status:body.status,reason:body.reason,key:this.key}
  }
  protected evaluate(input:CorrectionInput):Decision {
    const status=decideAttendance(manualCorrectionPolicy,input)
    return {status,reason:String(input.reason).trim()}
  }
  protected async persist(tx:Transaction,input:CorrectionInput,decision:Decision) {
    const session=this.session
    const course=session.parent.parent!
    const {s,current,record}=await correctionTarget(tx,session,this.uid)
    const id=createHash('sha256').update(JSON.stringify([this.account.uid,'correction',record.path,input.key])).digest('hex')
    const event=session.firestore.collection('auditLogs').doc(id)
    const {status,reason}=decision
    const command:TransactionCommand<Corrected> = {
      async replay(transaction) {
        const prior=await transaction.get(event)
        if (!prior.exists) return
        if (prior.get('after').status !== status || prior.get('before').version !== input.version || prior.get('reason') !== reason) {
          throw new ApiFailure(409,'KEY_REUSED','다른 정정 요청에 사용한 키입니다.')
        }
        return {...prior.get('after'),eventId:id}
      },
      apply:async transaction => {
        activeOnly(await transaction.get(course))
        if (!(s.get('status') === 'open' || (s.get('status') === 'closed' && s.get('finalizeState') === 'done'))) {
          throw conflict('진행 중이거나 결석 확정이 끝난 회차만 정정할 수 있습니다.')
        }
        const before={status:current.get('status'),source:current.get('source') ?? null,version:current.get('version') ?? 1}
        if (before.version !== input.version) throw new ApiFailure(409,'VERSION_CONFLICT','다른 화면에서 정정했습니다. 최신 상태를 확인하고 다시 선택하세요.')
        if (!isAttendanceStatus(before.status) || before.status === status) throw invalid()
        const after={status,source:'manual',version:before.version+1}
        transaction.update(record,{...after,decidedAt:now(),committedAt:now(),verification:null})
        transaction.create(event,{actorUid:this.account.uid,courseId:course.id,sessionId:s.id,studentUid:this.uid,recordPath:record.path,
          action:'correct',requestId:id,before,after,reason,createdAt:now()})
        return {...after,eventId:id}
      },
    }
    return invokeCommand(tx,command)
  }
  protected result(_input:CorrectionInput,stored:Corrected) { return stored }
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
