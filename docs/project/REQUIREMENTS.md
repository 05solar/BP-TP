# 요구사항 추적표

A는 과제 안내문 1~8쪽의 요구, S는 출석 서비스의 추가 요구와 구현 선택이다. 단계 번호는 예정 위치이다. 미착수 행의 테스트와 보고서 칸은 앞으로 확보할 근거를 뜻한다. [V 번호](VERIFICATION.md)는 실제 수행 기록이다.

보고서 장 번호는 ① 서비스 소개, ② 화면·데이터 설계, ③ 디자인 패턴, ④ 검증 결과, ⑤ 개발 과정·기여 순서다.

## 과제 필수

| ID | 요구 | 구현 위치·단계 | 테스트 | 보고서 근거 | 상태 |
|---|---|---|---|---|---|
| A01 | React/Vue, JS/TS, 역할별 컴포넌트·이벤트, Streamlit 금지 | web/main.tsx, web/courses/Dashboard.tsx, web/devices/DeviceCheck.tsx | V01·V03·V14 | ② 점검·로그인·역할별 화면 | 로컬 확인 |
| A02 | Firebase 로그인·로그아웃 및 상태별 기능 | web/main.tsx, web/auth/firebase.ts | V14 복원·로그아웃·실패 | ② 인증 흐름, ④ 계정 결과 | 에뮬레이터 통과 |
| A03 | Firebase 주요 데이터 CRUD 및 삭제 대체 사유 | server/courses/courses.ts, server/courses/sessions.ts | V17·V18 초안 삭제, 취소·보관 전후 대조 | ② 구조도와 정책 | [수업·회차 로컬 통과](../design/DECISIONS.md) |
| A04 | 새로고침·재로그인 후 영속성 | server/auth/accounts.ts, web/courses/Dashboard.tsx | V14·V18 저장 후 재접속 | ④ 전후 기록 | 로컬 프로필·수업·회차 확인 |
| A05 | Security Rules로 허용되지 않은 읽기·쓰기 차단 | config/firebase/firestore.rules, tests/integration/emulators.ts | V13 비로그인·본인·타인 허용/거절 및 원본 유지 | ② 권한 표·Rules, ④ 결과 | 로컬 대표 사례 통과 |
| A06 | 서비스 규칙 적용 | shared/courses.ts, 05~08 | V16·V17 경계·상태·버전 | ② 규칙, ④ 결과 | 회차·인증·교수 정정 로컬 통과 |
| A07 | 입력·로그인·로딩·빈 목록·저장 실패 안내 및 거짓 성공 방지 | web/main.tsx, web/courses/CourseDialog.tsx | V03·V14·V18, 오류·재시도 | ④ 실패 화면 | 인증·조회·설정 저장 확인 |
| A08 | 서로 다른 패턴 8종 이상 실행, 화면·규칙·데이터 책임 분리 | shared/courses.ts, 09 | V16~V18, 실제 호출과 변경 전후 동작 비교 | ③ 목록·문제·선택·대안·참여자·구조도·핵심 코드 위치·장단점·한계 | [09단계 8종 실행 경로·전후 비교 확인](../design/PATTERNS.md) |
| A09 | 핵심 규칙 자동 테스트, 실제 화면과 권한 확인 | tests/, 05~11 | V02~V06·V11~V15, 이후 통합·실기기 | ④ 조건·기대·결과·실패 | [10단계 자동·Chrome·권한 결과](VERIFICATION.md) |
| A10 | GitHub 개발 이력과 최종 SHA Actions 빌드·핵심 검사 | Git, 10·13 | 커밋·PR·실행 링크 | ⑤ 이력, ④ CI | [10단계 브랜치 CI](https://github.com/05solar/BP-TP/actions/runs/49476422270), 제출 SHA는 13단계 |
| A11 | JCloud 프런트 배포·외부 로그인·저장, 채점 기간 유지 | 11 | 외부 새로고침·이동·로그인·저장 | ④ 배포 URL·기기 | 11단계 JCloud 배포 URL·실기기 검증 대기 |
| A12 | 전체 소스·README·Firebase 설정·Rules·테스트·Actions·채점 안내 및 교수 열람 | README.md, firebase.json, config/firebase/firestore.rules, 11~13 | V11 설치, 이후 타 계정 열람 | ⑤ 저장소와 재현 절차 | [워크플로와 설치·재현](VERIFICATION.md), 교수 계정 열람은 제출 전 확인 |
| A13 | AI·외부 자료 출처, 직접 수정과 검증, 개인/팀별 기여 | docs/project/ATTRIBUTION.md, 12 | 커밋·기능·검증 매핑 | ⑤ 기여표 | [출처·기여 기록](ATTRIBUTION.md), 최종 기여표는 12단계 |
| A14 | 5개 장 보고서 PDF 및 8종 패턴 각각 설명 | 12 | PDF 렌더·코드와 근거 대조 | ①~⑤ | 12단계 PDF 생성·렌더 확인 대기 |
| A15 | 1~3분 JCloud 시연, 예외·구조 설명 | 12 | 길이·링크 열람·민감정보 확인 | ④ 시연 결과 | 외부 배포 후 12단계 시연 녹화 대기 |
| A16 | LMS 이름·학번·팀원·GitHub·SHA·배포·로그인·영상·PDF, 팀이면 양쪽 제출 | 13 | 마감 전 제출·첨부 확인 | ⑤ 제출 버전 | 제출자 확인 및 13단계 LMS 제출 대기 |
| A17 | 비밀번호·서버 키 비공개 | .gitignore, 03~13 | V07, 이후 번들·로그·Git 검사 | ② 비밀 분리 | V07 및 10단계에서 비공개 파일 무시·추적 제외, 임시 계정 생성 확인. 운영 비밀 검사는 배포 대기 |

## 출석 서비스

| ID | 요구 | 구현 위치·단계 | 테스트 | 보고서 근거 | 상태 |
|---|---|---|---|---|---|
| S01 | Vite 웹과 Node TS API, 공통 타입 | web/, server/api.ts, shared/health.ts | V01~V03 | ① 범위, ② 구성 | 로컬 검증 |
| S02 | HTTPS에서 카메라·위치 권한과 트랙 해제 | web/devices/checks.ts, 05·11 | V03, 외부 실기기 재검사 | ④ 환경별 결과 | 가상 장치만 |
| S03 | 서버 얼굴 검출·특징 추출·1대1 비교, 모델 무결성 | server/face/face.ts, server/face/face-input.ts, tests/face/face-pairs.ts | LFW 개발·평가 각 100쌍 | ④ 점수·처리불가 분모 | LFW 확인, 실촬영 대기 |
| S04 | 이메일·비밀번호, 학생 기본 역할, 교수 claim, 인증 토큰과 요청별 권한 | server/auth/accounts.ts, scripts/teacher.ts | V12~V14 UID·역할 변경 및 담당 외 접근 거절 | ② 권한 표, ④ API | 로컬 통과 |
| S05 | 담당 수업·수강생·회차 CRUD, 초안 삭제와 이력 보관, 개설 명단·버전 | server/courses/courses.ts, server/courses/sessions.ts, web/courses/CoursePanels.tsx | V16~V18 다른 교수·상태 충돌·설정 잠금 | ② 상태와 소유권 | [에뮬레이터·브라우저 통과](VERIFICATION.md) |
| S06 | 서버 시간·거리·정확도·신선도·수강 자격, 재측정 | server/attendance/location.ts, server/api.ts, web/attendance/Capture.tsx | tests/attendance/location.test.ts, tests/courses/courses.ts, tests/courses/course-browser.ts | ② 규칙, ④ 자동 테스트 | 05단계 사전 검사 구현 |
| S07 | 동의·대면 승인·재등록·폐기, 벡터 서버 전용, 임계값 평가 | server/face/face-routes.ts, web/face/FacePanel.tsx | tests/face/face-workflow.ts, tests/courses/course-browser.ts | ② 보관 주기, ④ LFW·권한 | 로컬 구현, 직접 촬영 표본 대기 |
| S08 | 일회용 챌린지와 중복 요청 제어, 원자적 저장, 결과 재조회 | server/attendance/check-in.ts, server/attendance/finalize.ts, web/attendance/check-in.ts | tests/attendance/check-in.ts, tests/courses/course-browser.ts | ② 트랜잭션, ④ 경합·응답 유실 | [로컬 검증](VERIFICATION.md) |
| S09 | 지각·출석·결석·공결, 종료와 정정, 감사 로그 | 07·08 | 종료 경합·정정 사유·담당자 검사 | ② 변경 이력 | server/attendance/corrections.ts, tests/check-in.ts에서 정정·권한·원자성 확인 |
| S10 | 교수 실시간 집계, 학생 본인 최종 기록 읽기, 모든 클라이언트 직접 쓰기 차단 | web/courses/Dashboard.tsx, config/firebase/firestore.rules, 08·10 | V13·V14 교수 A/B·학생 A/B·비로그인 교차 검사 | ④ 실시간·권한 | web/attendance/useAttendance.ts, tests/course-browser.ts에서 실시간 갱신·충돌 확인 |
| S11 | 민감 데이터 제외, 테스트 대역 운영 차단, 모델 장애 시 성공 금지 | .gitignore, tests/, 06·11 | V06·V07, 운영 시작 검사 | ① 한계, ④ 오류 | [부분·보관 설계](../design/DATA.md) |
| S12 | Adapter, Strategy, Chain of Responsibility, State, Command, Observer, Facade, Template Method | 02·09·12 | 각 패턴 호출 경로·관계·회귀 검사 | ③ 실제 커밋별 비교 | [09단계 호출 경로와 회귀 결과](../design/PATTERNS.md) |
