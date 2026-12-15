import type { AttendanceStatus } from '../../shared/attendance.ts'
import { isAttendanceStatus } from '../../shared/attendance.ts'
import { validText } from '../../shared/courses.ts'
import { invalid } from '../auth/accounts.ts'

type AttendancePolicy<Input, Status extends AttendanceStatus> = (input:Input) => Status
export function decideAttendance<Input, Status extends AttendanceStatus>(policy:AttendancePolicy<Input,Status>, input:Input):Status {
  return policy(input)
}

export const autoAttendancePolicy:AttendancePolicy<{received:number;lateAt:number},'present'|'late'> =
  ({received,lateAt}) => received >= lateAt ? 'late' : 'present'

export const manualCorrectionPolicy:AttendancePolicy<{status:unknown;reason:unknown},AttendanceStatus> =
  ({status,reason}) => {
    if (!isAttendanceStatus(status) || !validText(reason,500)) throw invalid()
    return status
  }
