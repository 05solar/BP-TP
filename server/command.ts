import type { Transaction } from 'firebase-admin/firestore'

export interface TransactionCommand<Result> {
  replay(tx:Transaction):Promise<Result | undefined>
  apply(tx:Transaction):Promise<Result>
}
// Both the receipt lookup and the mutation run on the caller's transaction.
// Returning a prior result skips every write, including the audit event.
export async function invokeCommand<Result>(tx:Transaction, command:TransactionCommand<Result>) {
  const previous = await command.replay(tx)
  return previous === undefined ? command.apply(tx) : previous
}
