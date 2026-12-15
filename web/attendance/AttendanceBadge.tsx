import { attendanceLabels } from '../../shared/attendance'

const colors: Record<string,string> = {
  [attendanceLabels.present]: 'present', [attendanceLabels.late]: 'late',
  [attendanceLabels.absent]: 'absent', [attendanceLabels.excused]: 'excused',
}

export function AttendanceBadge({label}:{label:string}) {
  return <span className={'attendance-badge '+(colors[label] ?? 'pending')}>{label}</span>
}
