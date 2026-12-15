# 디자인 패턴 적용 계획

04단계 기준 **8종 설계, State 1종 실행 경로 확인**. 아래 표는 원래 계획이다. 실제 이름과 근거는 각 구현 기록을 따른다. 경로 ID는 [API 계약](API.md)을 따른다.

## 08단계 Observer 실행 근거

7단계의 수업 상세는 화면을 열 때 출석을 한 번 읽었다. 8단계의 `web/useAttendance.ts`는 화면에 표시할 회차 경로에 Firestore 리스너를 등록한다. 학생은 본인 문서, 교수는 담당 회차의 출석 컬렉션을 관찰한다. 동일 스냅샷으로 학생별 상태와 합계를 계산하므로 수동 새로고침 간격에 의존하지 않는다. 조회 회차 변경·탭 이동·로그아웃 시 effect 정리가 리스너를 해제한다. 전체 회차를 동시에 열면 표시하는 회차 수만큼 구독이 필요하다. [Firestore 실시간 구독](https://firebase.google.com/docs/firestore/query-data/listen)

## 04단계 State 실행 근거

회차 개설 후 설정 변경과 취소 후 재개설을 화면과 서버가 다르게 처리하지 않도록 상태별 전이 결정을 공유한다. `shared/courses.ts`의 `transition`은 `states[session.status].transition(...)`으로 위임한다. 각 객체는 가능한 다음 상태 또는 거절 사유를 반환한다. 초기 구현 a61095d부터 적용했으며 이전 버전 48b586a에는 전이 기능이 없었다.

```text
web/CoursePanels.tsx Sessions.actions ─┐
                                     ├─ shared/courses.ts transition
server/sessions.ts changeSession ─────┘             │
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
