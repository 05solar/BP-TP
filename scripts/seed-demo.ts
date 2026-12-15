import { deleteApp } from 'firebase-admin/app'
import { Timestamp } from 'firebase-admin/firestore'
import { connectAdmin } from '../server/firebase.ts'

// Use existing, separately provisioned demo identities. Never assign a role from seed input.
const [mode,project,...uids] = process.argv.slice(2)
if (!['--live','--emulators'].includes(mode) || project !== (mode === '--live' ? process.env.FIREBASE_PROJECT_ID : 'demo-bp-tp')
    || !project || uids.length !== 4 || new Set(uids).size !== 4 || uids.some(uid => !uid || uid.includes('/'))) {
  throw new Error('seed-demo (--live|--emulators) PROJECT TEACHER_A TEACHER_B STUDENT_A STUDENT_B')
}
const {app,auth,db} = connectAdmin(mode === '--emulators')
try {
  const users = await Promise.all(uids.map(uid => auth.getUser(uid)))
  for (const [i,user] of users.entries()) {
    if (user.disabled || (user.customClaims?.teacher === true) !== (i < 2)) throw new Error('시연 계정 역할을 확인하세요.')
  }
  const result = await db.runTransaction(async tx => {
    const courses = ['a','b'].map(name => db.doc('courses/grading-demo-'+name))
    const marker = db.doc('deploymentSeeds/grading-v1')
    const existing = await tx.get(marker)
    if (existing.exists) {
      if (JSON.stringify(existing.get('uids')) !== JSON.stringify(uids)) throw new Error('다른 계정으로 구성한 시연 자료가 있습니다.')
      return '기존 시연 데이터 유지'
    }
    const profiles = await tx.getAll(...uids.map(uid => db.doc('users/'+uid)))
    const access = await tx.getAll(...uids.slice(0,2).map(uid => db.doc('teacherAccess/'+uid)))
    if (access.some(doc => doc.get('active') !== true) || profiles.some(p => !p.get('displayName')) ||
        profiles.slice(2).some(p => !p.get('studentNo'))) throw new Error('계정 프로필과 교수 승인을 먼저 완료하세요.')
    if ((await tx.getAll(...courses)).some(doc => doc.exists)) throw new Error('시연 수업 ID가 사용 중입니다.')
    const stamp = Timestamp.now()
    const past = (minutes:number) => Timestamp.fromMillis(stamp.toMillis()-minutes*60000)
    for (const [i,course] of courses.entries()) {
      const uid = uids[i+2]
      const displayName = profiles[i+2].get('displayName'), studentNo = profiles[i+2].get('studentNo')
      const member = course.collection('members').doc(uid)
      const period = member.collection('periods').doc()
      const session = course.collection('sessions').doc('practice')
      const row = {studentUid:uid, studentNo, displayName, periodId:period.id}
      tx.create(course,{title:'채점 연습 '+(i===0?'A':'B'), teacherUid:uids[i],status:'active',version:1,
        rosterVersion:1,createdAt:past(90),updatedAt:stamp})
      tx.create(period,{startedAt:past(80)})
      tx.create(member,{...row,status:'active',joinedAt:past(80),version:1})
      tx.create(session,{number:1,placeName:'정정 연습용 종료 회차',status:'closed',finalizeState:'done',
        version:3,latitude:0,longitude:0,radiusM:50,maxAccuracyM:30,startsAt:past(60),lateAt:past(50),
        endsAt:past(40),openedAt:past(65),closedAt:past(40),createdAt:past(70),updatedAt:past(40),
        openJobId:period.id,rosterVersion:1,rosterCount:1})
      tx.create(session.collection('roster').doc(uid),{...row,openJobId:period.id,rosterVersion:1})
      tx.create(session.collection('attendance').doc(uid),{studentUid:uid,status:'absent',source:'close',
        decidedAt:past(40),committedAt:past(40),version:1,verification:null})
    }
    tx.create(marker,{uids,createdAt:stamp})
    return '시연 수업 2개 생성'
  })
  console.log(result)
} finally { await deleteApp(app) }
