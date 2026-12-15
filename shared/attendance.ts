export const attendanceLabels = { present:'출석', late:'지각', absent:'결석', excused:'공결' } as const
export type AttendanceStatus = keyof typeof attendanceLabels
export const isAttendanceStatus = (value:unknown): value is AttendanceStatus =>
  typeof value === 'string' && Object.hasOwn(attendanceLabels,value)
export type AttendanceView = { status:AttendanceStatus; version:number; updatedAt:string | null; corrected:boolean }
export type HistoryRow = AttendanceView & { courseId:string; title:string; archived:boolean; sessionId:string; number:number; cancelled:boolean }
export type AuditEntry = { before:AttendanceStatus; after:AttendanceStatus; reason:string; actorUid:string; createdAt:string; requestId:string }
