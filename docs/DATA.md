# Firestore 데이터와 접근 권한

[설계 개요](DESIGN.md) · [서비스 규칙](RULES.md) · [API 계약](API.md)

## 문서 구조

`c`는 수업 ID, `s`는 해당 수업의 회차 ID, `u`는 Firebase UID다. ID는 경로 한 구간으로 검증한다. 제목·학번·회차 번호는 식별키로 사용하지 않는다. 시각은 UTC Timestamp, 버전은 1부터 시작하는 정수다. `?`는 생략 가능한 필드다.

```text
users/{uid}
teacherAccess/{uid}
courses/{courseId}
├── joinRequests/{studentUid}
├── members/{studentUid}
│   └── periods/{periodId}
└── sessions/{sessionId}
    ├── roster/{studentUid}
    └── attendance/{studentUid}
faceProfiles/{scopeId}
faceEnrollments/{scopeId}
attendanceChallenges/{challengeId}
attendanceAttempts/{requestId}
commandReceipts/{requestId}
auditLogs/{eventId}
```

`scopeId`는 수업 ID와 학생 UID의 길이 구분 조합을 SHA-256으로 만든 키다. 기준 얼굴은 수업별로 분리한다. 같은 학생도 다른 수업에서는 별도 대면 확인이 필요하다. `requestId` 생성 규칙은 [API 계약](API.md)에 둔다.

### 기본 데이터

| 경로 (C = courses/{courseId}, S = C/sessions/{sessionId}) | 필드 | 생성·갱신 규칙 |
|---|---|---|
| `users/{uid}` | studentNo?, displayName, createdAt, updatedAt, version | 학생 학번은 최초 등록 후 본인 수정 금지. 교수는 학번 생략 가능. 인증 이메일·역할은 중복 저장하지 않음 |
| `teacherAccess/{uid}` | active, updatedAt | 관리 전용 회수 확인값. claim 없이 활성 문서만으로 권한 없음 |
| `C` | teacherUid, title, status, createdAt, updatedAt, version, rosterVersion, archivedAt? | 생성 시 소유자 고정. draft → active → archived. 수강 자격 변경마다 rosterVersion 증가 |
| `C/joinRequests/{u}` | studentUid, studentNo, displayName, courseTitle, requestedAt, expiresAt | 신청자 본인 프로필과 신청 당시 수업명 복사. 7일 후 만료. 등록·취소·거절·보관 시 삭제 |
| `C/members/{u}` | studentUid, studentNo, displayName, status, joinedAt, periodId, deactivatedAt?, version | 교수만 API로 active/inactive 전환. 프로필은 등록 당시 표시용 사본 |
| `C/members/{u}/periods/{p}` | startedAt, endedAt? | 활성화마다 새 기간. 비활성 시 해당 기간을 닫아 재가입과 구분 |
| `S` | number, placeName, latitude, longitude, radiusM, maxAccuracyM, startsAt, lateAt, endsAt, status, version, createdAt, updatedAt, openedAt?, closedAt?, cancelledAt?, rosterVersion?, openJobId?, rosterCount?, finalizeState | draft/open/closed/cancelled. 설정·상태 변경 시 version 증가. 결석 처리 진행은 none/running/done |
| `S/roster/{u}` | studentUid, periodId, displayName, studentNo, rosterVersion, openJobId | 개설 당시 활성 명단. 확정된 작업 ID의 행만 유효하다. 서버 전용으로 보존하고 교수에게만 API로 제공 |
| `S/attendance/{u}` | studentUid, status, source, decidedAt, committedAt, verification, version | 최종 결과 한 건. status는 present/late/absent/excused, source는 auto/close/manual. verification은 자동일 때 face·location·time의 통과 여부만, 나머지는 null |

최종 문서 전체 경로는 `courses/{courseId}/sessions/{sessionId}/attendance/{studentUid}`다. 정정 내역은 `auditLogs`에서 수업·회차·학생·결과 버전으로 연결한다. 담당 교수 식별자·사유·원시 점수·좌표·기기 정보는 학생이 읽는 결과에 넣지 않는다. 취소 및 보관 표시는 부모 상태에서 계산한다. 학생별 결과를 다른 경로에 복제하지 않는다.

### 서버 전용 데이터와 보관

아래 기간은 과제 시연용 설계값이다. 운영 전 학교의 보관 기준과 동의 내용을 확인한다. 연관 데이터는 각 기간 또는 계정·수업 정리 시점 중 먼저 도달한 삭제 조건을 따른다. 만료를 매 요청에서 검사하고 정리 작업은 5분 간격으로 재시도한다. [Firestore TTL](https://firebase.google.com/docs/firestore/ttl)은 즉시 삭제를 보장하지 않으므로 보조 수단으로만 쓴다.

| 경로 | 주요 필드 | 접근 주체와 목적 | 만료·삭제 |
|---|---|---|---|
| `faceProfiles/{scopeId}` | courseId, studentUid, profileId, embedding, modelVersion, preprocessingVersion, dimension, approvedBy, approvedAt, consentVersion, expiresAt | 서버의 해당 학생 1대1 비교. 본인·담당 교수에게 상태만 제공 | 승인 90일 후 만료. 철회·수강 비활성·수업 보관 시 사용 즉시 차단 및 삭제. 교체 승인 시 새 profileId로 대체 |
| `faceEnrollments/{scopeId}` | courseId, studentUid, enrollmentId, photoBytes, modelVersion, consentVersion, consentedAt, createdAt, expiresAt | 수업당 본인 후보 한 건. 담당 교수만 검토 API로 사진 일시 열람 | 24시간. 승인·거절·취소·철회·비활성·보관 시 삭제. 기존 기준은 교체 승인 때만 변경 |
| `attendanceChallenges/{challengeId}` | courseId, sessionId, studentUid, nonceHash, sessionVersion, profileId, issuedAt, expiresAt, consumedAt?, requestId? | 서버가 발급·소모. 해당 학생에게 최초 발급 시에만 nonce 전달 | 60초와 회차 종료 중 이른 시각까지 유효. 만료 24시간 후 삭제 |
| `attendanceAttempts/{requestId}` | courseId, sessionId, studentUid, challengeId, payloadMac, receivedAt, resultCode, attendanceVersion?, committedAt, expiresAt | 성공·거절 결과 및 중복 확인. 본인은 결과 코드와 본인 결과 버전만 조회 | 확정 후 24시간. 사진·벡터·상세 좌표·nonce 원문 없음 |
| `commandReceipts/{requestId}` | actorUid, operation, resourcePath, payloadMac, resultVersion, committedAt, expiresAt | 개설·종료·취소·정정 명령의 중복 처리. 원래 호출자의 재요청만 | 24시간 후 삭제. 감사 이력과 분리 |
| `auditLogs/{eventId}` | action, courseId, sessionId?, studentUid?, actorUid, requestId, before, after, reason?, createdAt, expiresAt? | 서버가 추가만 수행. 담당 교수에게 해당 수업 정정 이력만 API 제공 | 정정은 출석 이력과 함께 보관. 다른 사건은 30일. 전후 값은 상태·출처·버전만 |

등록 후보는 서버에서 방향 보정·메타데이터 제거 후 512 KiB 이하 JPEG로 재인코딩해 비공개 문서에 저장한다. 크기·품질을 충족하지 못하면 재촬영한다. 승인 시 **교수가 확인한 동일한 후보**에서 특징을 추출하고 트랜잭션에서 enrollmentId·기한·담당 권한·수강 상태를 재검사해 기준 교체와 후보 삭제를 함께 커밋한다. 거절과 취소도 후보 ID를 대조한다. 승인·거절 이후에는 비식별 처리 결과 코드와 시각만 본인에게 보여주도록 해당 회원 문서에 `lastEnrollmentDecision?`, `decidedAt?`를 둔다. 인증용 사진은 추론 후 폐기한다. 벡터와 사진 필드는 색인에서 제외한다.

사용하지 않은 초안 회차는 종속 데이터가 없을 때 삭제한다. 수업은 미사용 초안이고 신청·회원·회차가 모두 없을 때 삭제한다. 생성·삭제 명령 모두 부모 상태를 트랜잭션으로 대조해 고아 문서를 막는다. 이력 있는 수업은 보관하고 회차는 취소한다. 시연용 수업과 출석·정정·명단은 채점 종료와 보관이 모두 끝난 시점부터 30일 뒤 정리한다. 종료일 미정이면 운영자가 보관 만료일을 먼저 지정한다. [부모 삭제는 하위 컬렉션을 삭제하지 않으므로](https://firebase.google.com/docs/firestore/manage-data/delete-data) 하위 기록과 별도 서버 경로를 먼저 정리하고 누락 여부를 검사한다.

## 권한 표

대상은 교수 A의 C1과 그 수업의 학생 A 데이터다. 학생 B도 C1 회원이다. 교수 B는 C2만 담당한다. 다른 수업과 학생에는 같은 기준을 대칭 적용한다. **읽기/쓰기** 순서로 `직접`은 웹 Firestore SDK, `API`는 서버가 인가한 제한된 작업, `—`는 거절을 뜻한다. 모든 웹 Firestore 쓰기는 거절한다. 공개 health와 Firebase Auth 가입·로그인은 표 밖이다.

| 대상 | 학생 A | 학생 B | 교수 A | 교수 B | 비로그인 |
|---|---|---|---|---|---|
| A 프로필 원본 | 직접/API | —/— | —/— | —/— | —/— |
| C1 수업·회차 원본 | —/— | —/— | 직접/API | —/— | —/— |
| C1 학생용 수업·회차 요약 | API/— | API/— | API/— | —/— | —/— |
| A 신청 | API/API | —/— | API/API | —/— | —/— |
| A 수강 상태·등록 | API/— | —/— | 직접/API | —/— | —/— |
| C1 전체 명단·개설 명단 | —/— | —/— | API/— | —/— | —/— |
| A 승인 상태·후보 제출/취소·기준 삭제 | API/API | —/— | API/— | —/— | —/— |
| A 대기 후보 사진·승인/거절 | —/— | —/— | API/API | —/— | —/— |
| A 승인 벡터·원본 서버 문서 | —/— | —/— | —/— | —/— | —/— |
| A 챌린지·인증 요청·시도 결과 | API/API | —/— | —/— | —/— | —/— |
| A 최종 출석·사유 있는 정정 | 직접/— | —/— | 직접/API | —/— | —/— |
| A 정정 이력 | —/— | —/— | API/— | —/— | —/— |
| 교수 활성 문서·수강 기간·명령 영수증·감사 원본 | —/— | —/— | —/— | —/— | —/— |

- 본인 프로필과 본인 최종 출석은 `get` 및 단일 문서 구독만 허용한다. 본인 출석은 경로 UID와 토큰 UID를 대조한다. `list`와 전체 출석 collection group 요청은 거절한다. 이전 수강생도 본인의 확정 이력만 계속 열람한다.
- 교수는 `teacher === true`, 활성 문서, `C.teacherUid === uid`를 모두 충족해야 한다. 수업 목록은 본인 소유 쿼리만 허용한다. 회원 문서는 단건 조회만, 전체 명단은 API로 조회한다. 담당 회차 출석 컬렉션은 목록 구독 가능하다.
- 학생용 요약은 서버가 본인 수강 관계를 확인한 뒤 수업 ID·제목·상태, 회차 ID·번호·장소명·반경·정확도 기준·시각·상태·신청 가능 여부만 반환한다. 비활성 회원에게는 이력용 제목·회차 번호·상태·시각만 제공한다. 좌표·다른 UID·명단·사유는 제외한다. [Rules는 문서 단위로 읽기를 허용하고](https://firebase.google.com/docs/firestore/security/rules-fields) [쿼리 결과를 사후 필터링하지 않는다](https://firebase.google.com/docs/firestore/security/rules-query).
- 명시하지 않은 경로는 전부 거절한다. [Admin SDK는 Rules를 우회](https://firebase.google.com/docs/firestore/security/rules-conditions)하므로 API는 경로를 바꿔 호출해도 동일한 제한을 적용한다. 요청자와 정정 대상 UID를 구분한다.
- 조회 계획은 서버의 `members`·`joinRequests` 컬렉션 그룹별 studentUid 색인, 담당 교수별 courses(teacherUid, updatedAt), 종료 작업용 sessions(status, endsAt), 정정 이력용 auditLogs(courseId, sessionId, studentUid, createdAt)이다. 실제 인덱스 배포·쿼리 검증은 후속 단계다.
