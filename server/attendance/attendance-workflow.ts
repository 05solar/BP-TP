import type { DocumentReference, Transaction } from 'firebase-admin/firestore'
import type { Account } from '../../shared/account.ts'
import { forbidden } from '../auth/accounts.ts'
import { assertOwner } from '../courses/courses.ts'

// HTTP authentication supplies the verified account. Both forms of attendance
// use this entry point; the base owns the scope checks and commit boundary.
export abstract class AttendanceWorkflow<Input,Evidence,Stored,Result> {
  protected readonly account:Account
  protected readonly session:DocumentReference
  private readonly role:Account['role']
  protected constructor(account:Account, session:DocumentReference, role:Account['role']) {
    this.account=account
    this.session=session
    this.role=role
  }
  private async authorize(tx:Transaction) {
    const {account,session} = this
    const course = session.parent.parent!
    if (this.role === 'teacher') {
      const [c,access] = await tx.getAll(course,course.firestore.doc('teacherAccess/'+account.uid))
      assertOwner(c,account)
      if (access.get('active') !== true) throw forbidden()
    } else {
      // Ended members can replay their original receipt. Active status and
      // period are checked separately before any new automatic attendance.
      const member = await tx.get(course.collection('members').doc(account.uid))
      if (member.get('studentUid') !== account.uid) throw forbidden()
    }
  }
  static async execute<I,E,S,R>(workflow:AttendanceWorkflow<I,E,S,R>):Promise<R> {
    const {account,session} = workflow
    if (!account.uid || !account.profile || account.role !== workflow.role) throw forbidden()
    const db = session.firestore
    await db.runTransaction(tx => workflow.authorize(tx))
    const input = await workflow.input()
    const evidence = await workflow.evaluate(input)
    const stored = await db.runTransaction(async tx => {
      await workflow.authorize(tx)
      return workflow.persist(tx,input,evidence)
    })
    return workflow.result(input,stored)
  }
  protected abstract input():Promise<Input>
  protected abstract evaluate(input:Input):Promise<Evidence> | Evidence
  protected abstract persist(tx:Transaction,input:Input,evidence:Evidence):Promise<Stored>
  protected abstract result(input:Input,stored:Stored):Result
}
