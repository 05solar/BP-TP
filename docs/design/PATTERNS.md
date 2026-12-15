# 디자인 패턴 적용 기록

## 09단계 실구현 비교

기준은 8단계 완료 커밋 `71a3878`이다. 서버와 정책 테스트는 `364a8fe`, 프런트엔드는 `ba94177`에 기록했다. 비교에는 실제 저장소의 코드만 사용했다. [서버 변경](https://github.com/05solar/BP-TP/compare/71a3878...364a8fe) · [화면 변경](https://github.com/05solar/BP-TP/compare/364a8fe...ba94177)

| 패턴 | 이전의 문제와 검토한 대안 | 실제 협력 관계·핵심 코드 | 결과·검증 | 이점과 비용·한계 |
|---|---|---|---|---|
| Adapter | 06단계 `86aa47f`부터 전처리와 SDK 오류 변환은 있었지만 등록 점검과 제출이 각각 배열을 변환해 코사인을 비교했다. 각 API가 ONNX 형식을 직접 처리하면 임계값 변경 지점이 늘어난다. | A02·F02·얼굴 비교 → [FaceVerifier.describe / matches](../../server/face/face-verifier.ts) → [loadFaceModels, detector.run, recognizer.run](../../server/face/face.ts). 단일 어댑터가 정상 벡터·처리 불가 이유·모델 장애를 구분한다. | `tests/face/face-input.test.ts`와 `tests/face/face-workflow.ts`에서 모델 누락·동일인 판정·불일치·철회를 확인했다. | 수치 연산과 모델 계약이 한 곳에 있다. 엔진과 어댑터 경계를 이해해야 하며 실촬영 성능 자체는 달라지지 않는다. |
| Strategy | 자동 결과는 위치 함수의 삼항식, 수동 입력은 정정 트랜잭션의 검사였다. 두 방식을 하나의 mode 분기로 합치면 좌표 입력에 수동 사유까지 섞인다. | 자동 제출·위치 점검 / 수동 정정 → [decideAttendance(policy,input)](../../server/attendance/attendance-policy.ts) → autoAttendancePolicy / manualCorrectionPolicy. 서버 수신 시각과 지각 경계 또는 허용 상태와 유효 사유를 받는다. | `tests/attendance/attendance-patterns.test.ts`에서 같은 호출자로 지각 시작 전후·공결·빈 사유·501자·미지원 상태를 확인했다. | 정책만 독립 검사할 수 있다. 각 정책의 입력 타입이 다르고 수강·권한 검사는 호출 경로에 남는다. |
| Chain of Responsibility | 발급과 제출이 eligible을 공유했지만 챌린지·위치 분기는 제출 내부에 따로 있었다. 모든 결과를 수집하면 첫 거절 뒤에도 검사를 수행한다. | 발급·제출 사전 검사·저장 직전 → [checkEligibility](../../server/attendance/check-in-rules.ts) → membership → available → timeWindow → approvedFace → binding → position. 각 handler는 거절 또는 next()를 반환한다. nonce 귀속과 재전송 영수증은 이 체인에 진입하기 전에 검사한다. | `tests/attendance/attendance-patterns.test.ts`가 앞 단계 거절 뒤 스냅샷 접근이 중단되는지 확인한다. `tests/attendance/check-in.ts`가 위치·만료·수강 중단과 정상 경로를 검증한다. | 최초 오류 순서를 보존했다. 순서를 바꾸면 반환 오류와 추론 실행 여부가 달라질 수 있다. |
| State | 회차 관리는 최초 구현 `a61095d`부터 상태별 전이표를 썼다. 그 이전에 같은 기능을 여러 조건문으로 구현한 버전은 없다. | 교수 화면·서버 → [transition → states[session.status].transition](../../shared/courses.ts) → 다음 상태 또는 사유. 9단계에서도 같은 전이 객체를 사용한다. | `tests/courses/session.test.ts`, `tests/courses/courses.ts`에서 초안·개설·종료·취소 경계 및 초안 삭제를 확인했다. | 화면과 서버가 규칙을 공유한다. 실제 권한·시간·명단은 서버에서 다시 확인해야 한다. |
| Command | `71a3878`에서 회차 변경과 정정은 각자 재전송 분기를 처리했다. 단순 함수 호출만으로는 요청 재실행 시 쓰기 생략 규약이 드러나지 않았다. | HTTP 개설·종료·취소 / 예약 종료 → [sessionCommand](../../server/courses/sessions.ts), 수동 정정 → [정정 명령](../../server/attendance/corrections.ts) → [invokeCommand(tx, command)](../../server/shared/command.ts) → replay 또는 apply. | `tests/courses/courses.ts`, `tests/attendance/check-in.ts`에서 같은 키 결과 재사용·키 충돌·정정 이벤트 개수와 종료 재시작을 확인했다. | 이미 열린 트랜잭션에서 조회와 쓰기를 실행한다. 회차 영수증과 정정 감사 이벤트의 보관 기간·내용은 각각 관리한다. |
| Observer | 최초 브라우저 구독은 `653c884`. 훅이 Firebase 수명과 React 상태 발행을 함께 담당했다. 주기적 재조회는 유휴 상태에서도 읽기 비용을 낸다. | Firebase onSnapshot → [createAttendanceStore](../../web/attendance/attendance-observer.ts) → subscribe / getSnapshot → [useSyncExternalStore](../../web/attendance/useAttendance.ts) → 대시보드 행·합계 / 학생 이력. 마지막 구독 해제 시 원본 리스너와 저장된 값을 정리한다. | `tests/integration/login.ts`, `tests/courses/course-browser.ts`에서 회차 전환, 두 교수 화면의 충돌·학생 재연결 후 최신 공결 표시를 확인했다. | 한 스토어의 소비자가 같은 스냅샷을 사용한다. 서로 다른 화면 인스턴스에는 독립 스토어가 있고 전체 회차 보기의 리스너 수는 회차 수에 비례한다. |
| Facade | `048b302`에서 제출·결과 조회를 묶었지만 챌린지 발급은 촬영 컴포넌트가 API 주소를 직접 구성했다. 전체 촬영을 자동화하면 사용자 재촬영 동작을 보존하기 어렵다. | 카메라 켜기 / 제출 / 결과 조회 → [attendanceFacade.begin / submit / result](../../web/attendance/check-in.ts) → 토큰·위치·multipart·요청 키·본인 결과 API. 화면은 사용자 촬영 시점과 미리보기를 관리한다. | `tests/courses/course-browser.ts`가 실제 모델과 가상 카메라를 이용해 제출하고, 응답 유실 후 원래 키로 결과를 조회한다. | 컴포넌트가 인증 프로토콜을 직접 조립할 일이 줄었다. 기기 권한·네트워크 오류는 여전히 사용자에게 안내해야 한다. |
| Template Method | 자동 출석 함수와 수동 정정 함수가 라우트의 역할 검사 및 각자의 저장 트랜잭션에 의존했다. 하나의 거대 분기나 공통 상위 트랜잭션 안에서 얼굴 추론을 하면 재시도 시 추론을 반복할 수 있다. | 두 POST 라우트 → [AttendanceWorkflow.execute](../../server/attendance/attendance-workflow.ts) → 인증된 주체·역할 → 수업 범위 → input → evaluate → 트랜잭션 내 범위 재검사와 persist → result. [AutoCheckInWorkflow](../../server/attendance/check-in.ts)는 추론·챌린지, [ManualCorrectionWorkflow](../../server/attendance/corrections.ts)는 정책·대상·감사를 확장한다. | `tests/attendance/check-in.ts`에서 얼굴 교체·종료 경합·저장 실패·정정 충돌·권한 거절을 확인했다. 기준과 변경 후 모두 실패 시 부분 저장이 없었다. | 두 라우트가 상위 클래스의 정적 execute를 직접 호출해 훅이 제출 순서나 커밋 경계를 생략하지 못한다. 역할 확인용 읽기가 늘고 방식별 저장 불변식은 각 persist의 책임이다. |

```mermaid
flowchart LR
  UI[촬영 화면] --> F[AttendanceFacade]
  F --> A[자동 제출 API]
  M[교수 정정 API] --> W[AttendanceWorkflow.execute]
  A --> W
  W --> C[자동 검사 체인]
  C --> V[FaceVerifier]
  V --> ONNX[YuNet / SFace]
  W --> S[자동 또는 수동 판정 정책]
  W --> T[Firestore 트랜잭션]
  M2[교수 회차 변경 / 예약 종료] --> CMD[명령 실행기]
  CMD --> ST[회차 State]
  T -->|정정 명령| CMD
  CMD --> DB[(Firestore)]
  T --> DB
  DB --> O[AttendanceStore]
  O --> Views[회차 출석부 / 학생 이력]
```

아래 02~08단계 기록은 당시 설계와 최초 적용 근거다. 09단계의 최종 이름과 실행 경로는 위 표를 따른다.

## 08단계 Observer 실행 근거

7단계의 수업 상세는 화면을 열 때 출석을 한 번 읽었다. 8단계의 `web/attendance/useAttendance.ts`는 화면에 표시할 회차 경로에 Firestore 리스너를 등록한다. 학생은 본인 문서, 교수는 담당 회차의 출석 컬렉션을 관찰한다. 동일 스냅샷으로 학생별 상태와 합계를 계산하므로 수동 새로고침 간격에 의존하지 않는다. 조회 회차 변경·탭 이동·로그아웃 시 effect 정리가 리스너를 해제한다. 전체 회차를 동시에 열면 표시하는 회차 수만큼 구독이 필요하다. [Firestore 실시간 구독](https://firebase.google.com/docs/firestore/query-data/listen)

## 04단계 State 실행 근거

회차 개설 후 설정 변경과 취소 후 재개설을 화면과 서버가 다르게 처리하지 않도록 상태별 전이 결정을 공유한다. `shared/courses.ts`의 `transition`은 `states[session.status].transition(...)`으로 위임한다. 각 객체는 가능한 다음 상태 또는 거절 사유를 반환한다. 초기 구현 a61095d부터 적용했으며 이전 버전 48b586a에는 전이 기능이 없었다.

```text
web/courses/CoursePanels.tsx Sessions.actions ─┐
                                     ├─ shared/courses.ts transition
server/courses/sessions.ts changeSession ─────┘             │
                                      draft / open / closed / cancelled
                                                  │
                                       다음 상태 또는 거절 사유
```

웹은 버튼과 사유를 표시하고 서버는 소유권과 버전을 확인한 후 서버 시각·실제 활성 회원 수로 재판정한다. 장점은 동일한 상태에서 같은 입력을 받으면 같은 결정을 내린다는 점이다. 상태가 늘어나면 각 동작의 정의와 경계 검사가 늘어난다. 브라우저 시각과 마지막 조회 시각은 서버와 달라질 수 있다. V16·V17·V18이 단위·API·화면 증거다. 명령 영수증과 감사 기록만으로 Command 패턴까지 집계하지 않는다.

## 02단계 계획

| 패턴·단계 | 해결할 문제와 선택 이유 | 호출 진입점 → 참여 요소와 협력 | 장점과 비용 | 검증 방법 |
|---|---|---|---|---|
| Adapter · 06 | 모델마다 전처리·출력·실패 형식이 달라 업무 코드가 SDK에 결합됨 | F02·F07·A02 → FaceVerifier → OnnxFaceVerifier → server/face.ts. 검출 수와 특징을 서비스 결과·오류 코드로 변환 | 모델 교체를 한곳에 격리. 모델·전처리 버전 호환 검사 필요 | 실제 모델로 0·1·복수 검출, 손상 모델 거절, 특징을 응답에서 제외 |
| Strategy · 07·08 | 자동 시간 판정과 수동 정정의 상태 결정 기준이 다름 | A02·A05 → AttendanceDecision.decide → 주입된 AutoAttendancePolicy 또는 ManualCorrectionPolicy. 공통 호출자가 결과 상태를 받음 | 정책별 독립 검증. 입력 유형과 정책 조합을 제한해야 함 | 같은 호출자에서 지각 경계와 공결·빈 사유 거절 대조 |
| Chain of Responsibility · 07 | 모든 검사에 실패 처리와 다음 단계 호출이 중복됨 | A02 → EligibilityHandler → SessionHandler → TimeHandler → LocationHandler → ChallengeHandler → FaceHandler. 각 handle(ctx,next)는 거절하거나 next를 한 번 호출 | 첫 거절 뒤 비싼 추론 생략. 검사 순서가 오류 우선순위에 영향 | 첫 실패별 이후 호출 0회, 정상 끝까지 1회, 순서 기록 |
| State · 04 | 개설 이후 설정 변경과 취소 후 재개설을 여러 화면·API에서 다르게 허용할 위험 | S04~S08 → Session.transition → DraftState / OpenState / ClosedState / CancelledState. 현재 객체가 명령 허용 여부·다음 상태·거절 사유 결정 | 상태별 규칙 공유. 상태 추가 시 전이표도 갱신 | 각 상태에서 edit/delete/open/close/cancel 조합, 서버 재검사 |
| Command · 04·07·08 | 화면 재전송과 종료 작업이 같은 변경을 반복할 위험 | S06~S08·A05 → CommandInvoker → OpenSessionCommand / CloseSessionCommand / CancelSessionCommand / CorrectAttendanceCommand. 실행자가 요청 키를 전달하고 해당 쓰기 트랜잭션에서 영수증·필수 감사를 기록 | HTTP와 예약 작업이 명령 재사용. 키 만료와 재시도 계약 필요 | 같은 키 중복 실행, 다른 입력의 키 재사용, 재시작과 감사 실패 롤백 |
| Observer · 08 | 명단·집계·학생 이력이 별도 구독으로 어긋남 | 교수 회차 화면·학생 이력 → AttendanceStore.subscribe → 권한별 Firestore onSnapshot → 구독자별 최신 스냅샷 전달. 마지막 unsubscribe에서 원본 구독 해제 | 한 범위 안에서 일관된 값. 계정·수업·회차별 구독 수명 관리 필요 | 두 화면 동기화, 구독 해제 후 갱신 0회, 로그아웃 후 캐시 제거 |
| Facade · 07 | 인증 버튼이 발급·촬영·위치·업로드·유실 복구 세부 절차를 모두 알아야 함 | 학생 인증 버튼 → AttendanceFacade.checkIn → A01 → 기기 수집 → A02 → 필요 시 A03·A04. UI에 준비·확정·미확정·재시도 상태 전달 | 화면의 분기 감소. 서버 규칙을 중복 구현하지 않도록 경계 유지 | 기기 거절 시 업로드 0회, 응답 유실 시 재조회, 미확정 성공 표시 금지 |
| Template Method · 07·08 | 자동·수동 처리의 인증·인가·저장 순서 누락 위험 | A02와 A05 명령 → AttendanceWorkflow.execute → AutoCheckInWorkflow / ManualCorrectionWorkflow의 근거 평가 훅 → 공통 저장·반환 | 순서와 원자성 일원화. 상속과 훅 범위를 좁게 유지해야 함 | 두 경로 모두 권한 실패 시 평가·저장 0회, 평가 실패 시 최종 쓰기 0회, 저장 오류 전파 |

## 함께 동작하는 방식

```mermaid
flowchart TD
  UI["학생 버튼"] --> F["AttendanceFacade"]
  F --> A["A02 자동 요청"]
  T["A05 교수 정정"] --> I["CommandInvoker"]
  I --> C["CorrectAttendanceCommand"]
  A --> W["AttendanceWorkflow.execute"]
  C --> W
  W -->|자동 근거| H["검사 체인"]
  H --> V["FaceVerifier 어댑터"]
  V --> P["AttendanceDecision"]
  W -->|수동 근거| M["대상과 사유 검사"]
  M --> P
  P -->|정책 결과| X["공통 저장 트랜잭션"]
  X --> D[("Firestore")]
  D --> O["AttendanceStore"]
  O --> L["권한별 명단과 집계 또는 본인 이력"]
```

- Template Method의 고정 순서는 인증 주체 확인 → 수업 권한 → 입력 검사 → 방식별 근거 평가 → 원자적 저장 → 결과 반환이다. 요청 파싱과 본문 크기 제한은 입구에서 먼저 한다. 하위 클래스는 근거 평가만 확장한다. 기반 클래스의 실행 함수를 진입점에 바인딩하고 저장소는 기반 클래스에만 제공한다. HTTP와 명령에서 하위 훅을 직접 호출하지 않는다.
- Strategy는 근거를 받은 뒤 최종 상태를 결정한다. 자동은 서버 시각, 수동은 허용 상태·사유를 사용한다. Command는 변경 의도와 키를 묶으며 별도 쓰기 트랜잭션을 중첩하지 않는다. State는 회차의 허용 전이를 결정한다.
- 09단계에서 경로별 실제 커밋 전후, 파일과 함수, 구조도, 핵심 코드, 테스트 결과·한계를 이 문서에 보강한다. 최초부터 쓰인 패턴은 최초 커밋을 근거로 기록한다. 계획만 있고 호출되지 않는 패턴은 적용 수에서 제외한다.
