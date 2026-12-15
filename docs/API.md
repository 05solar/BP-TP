# 출석 API 계약

[화면 흐름](DESIGN.md) · [데이터·권한](DATA.md) · [상태·시간·경합](RULES.md)

04단계 기준 `GET /api/health`, 웹 설정 `GET /api/config`, P01~P02, C01~C05, M01~M06, S01~S09를 구현했다. 목록은 한 번에 반환하고 nextCursor는 null이다. C01은 학생의 활성 수업과 별도 pending 목록, 교수의 담당 수업과 summary를 제공한다. 가입·로그인·로그아웃·인증 상태 복원은 Firebase 웹 SDK를 사용한다. API는 로그인 비밀번호를 받지 않는다.

04단계 범위에서는 과거 수강 이력, 얼굴 데이터 삭제 연동, 자동 종료·결석 확정, 페이지 단위 조회를 구현하지 않았다. 학생 회차의 eligible은 개설 시점 수강 기간 일치 여부이고 canCheckIn은 이에 서버 시간 창까지 적용한 값이다. 얼굴·위치 판정 및 출석 성공을 뜻하지 않는다. 개설·종료·취소는 UUID v4 키와 버전이 필수이며, 종료 응답은 현재 closed와 version이다. 아직 얼굴 자료가 없는 04단계의 명령 영수증은 버전과 사유의 SHA-256 해시를 사용한다. 07단계 A02는 파일 바이트와 정규화된 입력의 해시에 서버 전용 HMAC을 적용한다. 키는 최초 사용 시 트랜잭션으로 생성해 클라이언트 접근이 차단된 serverSecrets/checkInMac에 보관한다.

## 공통 형식

- 기본 경로는 `/api`다. 표에서 `C`는 `/courses/{courseId}`, `S`는 `C/sessions/{sessionId}`다. `{uid}`는 교수가 다루는 대상 학생이다. `me`는 검증한 요청자다.
- 모든 보호 요청에 `Authorization: Bearer <Firebase ID token>`을 보낸다. 서버는 [ID 토큰 검증](https://firebase.google.com/docs/auth/admin/verify-id-tokens)과 [회수 확인](https://firebase.google.com/docs/auth/admin/manage-sessions)을 거친다. 모든 수업별 요청은 부모부터 실제 소유·소속 관계를 확인한다. 교수 전용 요청은 claim과 활성 문서를 추가 확인한다.
- JSON 객체를 기본으로 한다. ID는 비어 있지 않은 단일 경로 구간, 시간은 UTC ISO 8601, 모든 version은 양의 정수다. 알 수 없는 필드와 요청자가 지정한 role, teacherUid, studentUid, distance, similarity, pass, isPresent, approval 등은 거절한다. 단, 교수의 정정 API에서만 허용된 출석 상태를 입력받는다.
- 읽기·수정 성공은 200, 새 리소스는 201, 삭제는 본문 없이 204다. 단건 JSON은 `{data: ...}`, 목록은 `{data: {items, nextCursor}}`다. 목록은 기본 30개, 최대 100개, 다음 페이지가 없으면 nextCursor=null이다. 오류는 `{error: {code, message, retryable, requestId}}`다. 내부 예외·토큰·민감 데이터 없이 한국어 안내를 준다.
- 요청 입력의 필수 필드는 표에 명시하며 `?`는 선택 사항이다. 버전이 있는 문서 수정에는 현재 `expectedVersion`을 전달한다. 초안 삭제 C05·S05에는 `If-Match` 헤더에 따옴표로 감싼 버전을 보낸다. 등록 후보는 enrollmentId, 승인 얼굴 삭제는 profileId로 버전을 대조한다. 정보 조회와 사진 응답에는 `Cache-Control: no-store`를 적용한다.

## 계정과 수업

05단계 사전 점검은 학생이 `POST /api/courses/{courseId}/sessions/{sessionId}/location-check`로 latitude, longitude, accuracy(m), timestamp(유닉스 밀리초)를 보낸다. 응답 data의 code는 OK, WINDOW_CLOSED, INVALID_LOCATION, LOCATION_STALE, LOCATION_INACCURATE, OUT_OF_RANGE 중 하나다. 거리 계산이 가능하면 distance(m), 통과하면 timeStatus(present/late)를 포함한다. 출석 문서 생성은 07단계에서 처리한다.

| ID | 메서드·경로 | 대상·입력 | 결과 |
|---|---|---|---|
| P01 | `GET /me` | 로그인 사용자 | uid, role, profile 또는 null. role은 서버에서 계산 |
| P02 | `PUT /me/profile` | 최초 displayName(1~40자), 학생 studentNo(숫자 4~20자). 갱신은 displayName, expectedVersion | 저장된 본인 프로필. 가입 상태에서 실패해도 재개 가능 |
| C01 | `GET /courses` | 교수는 담당 수업, 학생은 본인 신청·수강·이력 | 역할별 수업 요약과 상태 목록 |
| C02 | `POST /courses` | 교수, title(공백 제거 후 1~100자) | 새 draft 수업과 ID |
| C03 | `GET C` | 담당 교수 또는 수강생 | 교수는 상세, 학생은 공개 요약과 본인 수강 상태 |
| C04 | `PATCH C` | 담당 교수, title? 또는 status?, expectedVersion | 갱신된 수업. 활성화·보관 전이만 허용 |
| C05 | `DELETE C` | 담당 교수, 미사용 초안 | 삭제 완료 |
| M01 | `POST C/join-requests` | 프로필이 있는 학생, 본문 없음. 활성 수업 ID 필요 | 본인 신청 상태와 만료 시각 |
| M02 | `GET C/join-requests` | 담당 교수 | 이 수업에 신청한 유효 후보의 UID·표시 이름·학번 목록 |
| M03 | `DELETE C/join-requests/me` | 학생 본인, 본문 없음 | 신청 취소. 다른 사용자 신청 ID를 받지 않음 |
| M04 | `POST C/join-requests/{uid}/decision` | 담당 교수, decision=accept/reject, 확인한 studentNo | 신청과 UID·학번 재검사 후 신청 삭제와 등록/재활성화를 함께 처리. 거절 시 신청만 삭제하고 결정 반환 |
| M05 | `GET C/members` | 담당 교수 | 등록 UID·학번·이름·수강 상태·version 목록 |
| M06 | `PATCH C/members/{uid}` | 담당 교수, status=inactive, expectedVersion | 수강 종료, 기준·대기 얼굴 사용 차단, 갱신된 회원 |

신청자는 등록 전 C01에서 본인 신청 상태만 볼 수 있다. 신청 취소 M03은 버전 없는 본인 단일 신청에만 적용한다. 등록과 거절 시 담당 교수가 다른 수업의 신청 UID를 대입해도 해당 수업의 유효한 신청 없이는 처리하지 않는다.

## 회차

| ID | 메서드·경로 | 대상·입력 | 결과 |
|---|---|---|---|
| S01 | `GET C/sessions` | 담당 교수 또는 현재·과거 수강생 | 역할별 회차 목록. 과거 수강생은 이력용으로 제한 |
| S02 | `POST C/sessions` | 담당 교수, 회차 설정 전체 | 생성된 draft와 ID·version |
| S03 | `GET S` | 담당 교수 또는 해당 학생 | 교수는 설정 전체와 상태, 학생은 요약과 본인 인증 가능 여부 |
| S04 | `PATCH S` | 담당 교수, 변경할 설정과 expectedVersion | 전체 설정 재검증 후 갱신 |
| S05 | `DELETE S` | 담당 교수, 미사용 초안 | 삭제 완료 |
| S06 | `POST S/open` | 담당 교수, expectedVersion, 키 필수 | 명단 고정 후 open과 새 version |
| S07 | `POST S/close` | 담당 교수, expectedVersion, 키 필수 | closed, version, finalizeState. 처리 중 202이면 S03으로 최종 확인 |
| S08 | `POST S/cancel` | 담당 교수, expectedVersion, reason(1~500자), 키 필수 | cancelled와 새 version, 감사 기록 추가 |
| S09 | `GET S/roster` | 담당 교수 | 개설 명단과 집계 대상 여부. 출석은 별도 구독 |

회차 설정은 `number, placeName, latitude, longitude, radiusM, maxAccuracyM, startsAt, lateAt, endsAt`이다. 범위와 수정 가능 상태는 [규칙 표](RULES.md)를 적용한다. 자동 종료 작업은 서버 내부에서 S07의 명령을 시스템 주체로 호출하고 외부에 작업 전용 우회 경로를 만들지 않는다.

## 얼굴 등록과 승인

| ID | 메서드·경로 | 대상·입력 | 결과 |
|---|---|---|---|
| F01 | `GET C/face/me` | 수강생 본인 | 승인 여부·profileId·기한, 후보 enrollmentId·기한, 최근 결정. 벡터·사진 제외 |
| F02 | `POST C/face/enrollments` | 활성 수강생, multipart photo, consent=true, consentVersion | 단일 얼굴 확인 후 pending, enrollmentId, expiresAt. 대기 중 중복 제출은 409 |
| F03 | `DELETE C/face/enrollments/{enrollmentId}` | 해당 후보의 학생 | 본인 후보 취소 및 삭제 |
| F04 | `DELETE C/face/profiles/{profileId}` | 해당 기준의 학생 | 기준 철회 및 연관 후보 삭제, 이전 챌린지 사용 불가 |
| F05 | `GET C/face/enrollments` | 담당 교수 | 대기 후보 ID·UID·표시 이름·기한 목록 |
| F06 | `GET C/face/enrollments/{enrollmentId}/photo` | 담당 교수, 해당 수업 미만료 후보 | 200 image/jpeg 비공개 응답. 공개 파일 URL 없음 |
| F07 | `POST C/face/enrollments/{enrollmentId}/decision` | 담당 교수, decision=approve/reject, 승인 시 inPersonChecked=true | 결과·처리 시각. 대면 확인과 활성 수강 확인 후 교체, 후보 삭제 |

06단계에서는 활성 수강생이 `POST C/face/compare`에 multipart photo를 제출해 승인 기준과 비교할 수 있다. 일치하면 matched=true, 불일치는 FACE_MISMATCH, 기준 없음·만료·모델 변경은 FACE_UNAPPROVED로 응답한다. 출석 저장은 07단계에서 연결한다.

사진은 multipart 한 파일만 허용한다. 실제 형식은 JPEG/PNG, 크기는 2 MiB 이하, 해상도는 1,600만 픽셀 이하로 제한한다. 스트림 수신부터 용량·시간을 제한하고 실제 디코딩으로 검증한다. 파일명·업로드 본문·정확한 위치는 로그에 기록하지 않는다. 출석용은 메모리에서만 처리한다.

## 인증·조회·정정

| ID | 메서드·경로 | 대상·입력 | 결과 |
|---|---|---|---|
| A01 | `POST S/challenges` | 명단에 있는 승인 학생, 본문 없음 | challengeId, 서버 난수 nonce, expiresAt. 서버에는 nonce 해시만 저장 |
| A02 | `POST S/check-ins` | 학생, 키 필수, multipart photo와 JSON metadata | 201, 본인 확정 결과와 requestId. 서버가 주체·시간·위치·얼굴을 판정 |
| A03 | `GET S/attempts/me` | 동일 학생, A02의 Idempotency-Key 헤더 | 확정 시 resultCode, attendanceVersion?, requestId. 기록이 없으면 404 ATTEMPT_UNKNOWN |
| A04 | `GET S/attendance/me` | 본인, 과거 수강 이력 포함 | 최신 최종 결과 또는 null, 회차 취소 표시 |
| A05 | `POST S/attendance/{uid}/corrections` | 담당 교수, 키 필수, status, reason, expectedVersion | 바뀐 최종 결과, eventId. 감사와 함께 커밋 |
| A06 | `GET S/attendance/{uid}/corrections` | 담당 교수 | 변경 전후, 사유, 처리 교수 UID·시각·요청 ID 목록 |

08단계에서 A05·A06과 학생 전용 `GET /api/me/history`를 구현했다. 이력 API는 토큰 UID로 저장된 본인 최종 문서만 찾고 수업 제목·보관 여부·회차 번호·취소 여부·최종 상태·정정 여부·버전·변경 시각을 반환한다. 감사 사유는 A06에서만 제공한다. 정정은 발급한 UUID 요청 키와 같은 입력을 재전송하면 동일 감사 이벤트를 반환한다. 다른 입력의 키 재사용은 409, 오래된 expectedVersion도 409다.

07단계에서 A01~A04를 구현했다. 서버는 챌린지를 수강생·회차당 1분에 5개까지 발급한다. 판정 시각은 multipart 본문 수신이 끝난 시각이며 measuredAt은 브라우저 측정 시각의 Unix 밀리초다. 요청 결과의 status는 당시 값이며 A04는 정정까지 반영한 현재 값이다. A03은 24시간 이내 원래 요청의 키로 조회한다.

A02의 metadata는 `{challengeId, nonce, location: {latitude, longitude, accuracyM, measuredAt}}`이다. 실시간 화면은 [읽기 권한 표](DATA.md)에 따라 교수가 한 회차의 attendance 컬렉션, 학생이 각 회차 본인 문서만 구독한다. 학생은 현재 회차 또는 본인 이력 API가 반환한 회차의 본인 문서만 구독한다. 이 문서의 ID는 API 내부 식별자다.

### 재전송과 오류

- 표의 ‘키 필수’ 요청마다 클라이언트가 `Idempotency-Key`로 UUID v4를 생성한다. 서버 requestId는 요청자 UID·작업 종류·정규화 경로·키의 길이 구분 조합을 SHA-256으로 계산한다. A03은 A02의 경로·작업으로 복원한다. 키가 없는 일반 요청의 추적 ID는 서버가 생성한다.
- 동일 요청 확인용 payloadMac은 서버 전용 비밀로 정규화 입력과 파일 바이트에 대해 계산한 HMAC이다. multipart 경계 문자열은 제외한다. 같은 요청 ID와 다른 입력은 409 KEY_REUSED다. 24시간 안의 같은 입력은 원래 처리 결과와 당시 버전을 재사용하고 최신 상태는 별도 조회한다. 저장 후 응답을 잃으면 A03 → A04 순으로 확인한다. 기록이 없으면 잠시 후 재확인하고, 새 촬영에는 새 챌린지와 키를 쓴다.
- 인증·가입 실패, 만료, 서버 장애와 저장 결과 미확정을 화면에서 구분한다. 결과가 미확정일 때 성공·결석으로 표시하지 않는다.

| HTTP | 대표 코드 | 화면 처리 |
|---|---|---|
| 400 / 413 / 415 | INVALID_INPUT, FILE_TOO_LARGE, INVALID_FORMAT | 필드 수정 또는 재촬영 |
| 401 / 403 | UNAUTHENTICATED, FORBIDDEN, NOT_ENROLLED | 재로그인 또는 권한 안내. 타인 정보 없음 |
| 404 | NOT_FOUND, ATTEMPT_UNKNOWN | 대상·본인 기록 재확인. 권한 없는 대상 존재 여부는 숨김 |
| 409 | VERSION_CONFLICT, SESSION_NOT_OPEN, NOT_STARTED, WINDOW_ENDED, DUPLICATE, KEY_REUSED, CHALLENGE_USED | 최신 상태 확인 후 허용되는 동작만 재시도 |
| 410 | CHALLENGE_EXPIRED, ENROLLMENT_EXPIRED | 유효 시간 내 새 요청 |
| 422 | LOCATION_INACCURATE, LOCATION_STALE, CLOCK_SKEW, OUT_OF_RANGE | 위치·시각 점검 후 다시 측정 |
| 422 | FACE_MISSING, FACE_MULTIPLE, FACE_MISMATCH, FACE_UNAPPROVED, FACE_QUALITY | 재촬영 또는 승인 상태 확인 |
| 429 / 503 | RATE_LIMITED, MODEL_UNAVAILABLE, STORAGE_UNAVAILABLE | 재시도 가능 시각 안내 또는 저장 여부 재조회 |
