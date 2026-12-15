# 출석온

얼굴과 위치로 수업 출석을 확인하는 서비스다. **04단계**까지 이메일 가입·로그인·로그아웃, 프로필, 수업·수강생·회차 관리와 출석 조회를 구현했다. 기본 개발 환경은 Firebase 로컬 에뮬레이터다. 실제 얼굴 등록, 출석 제출과 자동 결석 확정은 후속 단계다.

[화면 흐름과 계정 준비](docs/DESIGN.md) · [데이터와 권한](docs/DATA.md) · [출석 규칙](docs/RULES.md) · [API 계약](docs/API.md) · [패턴 계획](docs/PATTERNS.md)

## 로컬 실행

Node.js 24.18.0, npm 11.16.0, JDK 21을 사용한다. 루트에서 실행한다. 처음에는 Firebase CLI 15.40.0과 Firestore 에뮬레이터 다운로드에 인터넷이 필요하다. Windows PowerShell 실행 정책이 npm.ps1을 차단하면 `npm.cmd`를 사용한다.

```sh
npm ci
npm run dev
```

1. [로그인 화면](http://localhost:5173/login)에서 회원가입을 연다. 테스트용 이메일과 별도의 비밀번호만 사용한다. 에뮬레이터에서는 실제 개인정보를 넣지 않는다.
2. 이름과 숫자 4~20자리 학번을 등록한다. 새 계정은 학생이다. 학번은 최초 저장 후 바꿀 수 없다. 프로필 저장 전에 새로고침해도 같은 계정으로 이어서 등록할 수 있다.
3. 내 수업과 내 프로필을 열고 새로고침·로그아웃·재로그인을 확인한다. 빈 에뮬레이터에는 수업이 없다. `npm run test:auth`는 격리된 테스트 수업을 임시로 만들어 두 역할의 화면을 검증한다.
4. [기기 점검](http://localhost:5173/check)에서 카메라·위치를 확인한다. 확인한 트랙은 바로 종료하고 사진·좌표는 저장하거나 전송하지 않는다.

개발 명령은 demo-bp-tp의 Auth(9099), Firestore(8080), [API](http://127.0.0.1:3000/api/health), Vite(5173)를 실행한다. Ctrl+C로 종료하면 에뮬레이터 데이터가 초기화된다. 이전 로그인 세션이 남았으면 다시 로그인을 눌러 정리한다. 실제 Firebase 프로젝트와 분리된 로컬 세션이다.

## 교수 권한 부여와 회수

본인 확인 후 [내 프로필](http://localhost:5173/profile)의 ‘내 계정 UID 확인’에서 UID를 확인한다. 가입 직후 프로필 입력 전에도 확인할 수 있다. 개발 서버를 켠 채 별도 터미널에서 아래 UID를 대상 값으로 바꿔 실행한다.

```sh
npm run teacher -- --emulators demo-bp-tp grant-teacher UID
```

로그아웃 후 다시 로그인하면 새 ID 토큰으로 교수 대시보드가 열린다. 회수할 때는 `grant-teacher`를 `revoke-teacher`로 바꾼다. 운영에서는 별도 관리 환경에서 아래 실제 설정을 준비하고 `--live 실제프로젝트ID`를 사용한다. 관리 명령은 프로젝트와 UID를 확인하고 대상의 다른 claims를 보존한다. 웹에는 승격 경로가 없다.

## 수업 운영을 확인하는 순서

1. 브라우저 일반 창과 시크릿 창에 별도의 계정으로 가입한다. 한 계정만 위 절차로 교수 권한을 부여하고 재로그인한다.
2. 교수 창에서 **수업 만들기 → 초안 저장** 후 제목을 눌러 수업을 연다. 미사용 초안은 실제 삭제할 수 있다. **수업 활성화 → 수업 ID 복사**로 신청을 받는다.
3. 학생 창에서 **수강 신청**을 누르고 수업 ID를 입력한다. 교수 창에서 새로고침 후 **수강생**을 열어 이름·학번·UID를 확인한 뒤 승인한다. 비활성화하면 학생의 새 요청과 인증은 제한되고, 재신청·재승인 시 새 수강 기간이 시작된다.
4. 교수 창의 **수업 회차 → 회차 추가**에서 장소명, 좌표, 반경과 정확도 기준, 한국 시간의 시작·지각·종료 시각을 입력한다. 좌표를 직접 입력하거나 브라우저의 **현재 위치로 지정**을 쓴다. 위치 권한을 허용해도 저장 버튼을 누르기 전에는 좌표를 전송하지 않는다.
5. 초안에서 수정·삭제를 확인한다. **회차 개설**을 누르면 그 시점의 수강 명단과 설정이 고정된다. 추가 등록 학생은 다음 회차부터 대상이다. 학생 창을 새로고침해 회차와 본인 상태를 확인한다. 교수 화면에는 상태별 기록 수와 개설 명단이 표시된다.
6. 종료 시각 이후 **회차 종료**를 누른다. 변경이 필요하면 **회차 취소**에서 사유를 남긴 뒤 새로 만든다. 취소한 회차의 기록은 집계에서 제외한다. 진행 중인 회차가 없으면 **수업 보관**으로 이력을 읽기 전용으로 유지할 수 있다.

## 실제 Firebase 연결 준비

실제 프로젝트 연결과 배포는 아직 검증하지 않았다. Firebase 콘솔에서 웹 앱과 Email/Password 제공자, 승인 도메인, Firestore 기본 데이터베이스를 준비한다. 서버 환경 변수 `FIREBASE_PROJECT_ID`, `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_APP_ID`를 등록한다. 필요하면 `GOOGLE_APPLICATION_CREDENTIALS`로 저장소 밖의 서버 자격 파일을 지정하거나 관리 환경의 ADC를 사용한다. `GET /api/config`는 웹 공개 설정과 로컬 모드 표시만 반환한다.

운영 환경에서는 두 에뮬레이터 호스트 변수를 제거하고 프로젝트를 확인한 뒤 `npx firebase-tools@15.40.0 deploy --only firestore:rules,firestore:indexes --project 실제프로젝트ID`로 [Rules](firestore.rules)와 [색인](firestore.indexes.json)을 배포한다. `npm run build` 후 `npm start`로 API를 실행한다. 프런트엔드는 dist/web에서 제공하며 /api 프록시와 SPA 경로 새로고침 처리가 필요하다. 실제 배포 시 HTTPS와 외부 실기기 권한은 별도로 확인한다.

## 빌드와 검증

| 명령 | 실행 조건과 결과 |
|---|---|
| `npm run check` | 웹·서버·테스트 타입 검사 |
| `npm test` | 상태 API, 코사인 유사도, 모델 해시 오류 테스트 |
| `npm run test:browser` | 개발 서버 실행 중 로컬 Chrome 필요. Playwright 격리 세션에서 가상 장치로 권한, 종료, 네트워크, 화면 폭, API 복구 확인 |
| `npm run test:emulators` | 개발 서버를 끈 뒤 실행. Auth·Firestore 에뮬레이터와 임시 API로 프로필, 권한, 직접 요청, 교수 관리 명령 검증 |
| `npm run test:auth` | 개발 서버를 끈 뒤 실행. 빌드·에뮬레이터 검증과 Chrome 로그인·권한·수업 운영 화면 검사(4193)를 함께 수행 |
| `npm run build` | 타입 검사 후 dist/web 및 dist/api 생성 |
| `npm start` | 실제 Firebase 설정에서 빌드된 API 실행. 설정 누락 시 시작 거절 |
| `npm run preview` | 별도 터미널에서 웹 빌드 [미리보기](http://localhost:4173) 실행. 검증은 세 번째 터미널에서 `npm run test:browser -- --preview` |

개발과 미리보기는 /api 요청을 127.0.0.1:3000으로 전달한다. 이 프로세스의 health 응답은 Node API에 한정된다. 실제 Firebase, 얼굴 모델, 배포 상태를 보증하지 않는다.

## 서버 얼굴 비교 실험

```sh
npm run models
npm run face:poc
```

첫 명령은 고정한 OpenCV Zoo 버전의 YuNet과 SFace를 받아 SHA-256을 검사한다. 약 39 MB의 모델은 models/에만 두며 재실행 시 일치하는 파일을 재사용한다. 다음 명령은 CPU에서 합성 도안 A, A의 6° 회전, 도안 B, 빈 배경을 처리한다. 검출 수·검출 점수·특징 길이·코사인 유사도·시간만 출력한다. 입력은 메모리에서 생성한다. 점수로 출석을 판정하지 않는다.

실인물 실험에는 당사자들이 이 용도에 동의한 자료만 사용한다. 저장소 **밖**의 폴더에 같은 사람의 다른 촬영본 두 장을 `a.jpg`, `a-shift.jpg`, 다른 사람 한 장을 `b.jpg`로 둔다. JPEG 각 8 MiB, 1,600만 픽셀 이내다. 빈 배경은 자동 생성한다. PowerShell 예시는 아래와 같다.

```powershell
$env:FACE_SAMPLE_DIR = 'D:\consented-samples'
try { npm.cmd run face:poc } finally { Remove-Item Env:FACE_SAMPLE_DIR }
```

표본과 벡터를 저장소나 로그에 넣지 않는다. 모델 없이 실행하거나 사진에서 한 명을 검출할 수 없으면 성공으로 처리하지 않는다. 측정 후 보관 합의에 따라 표본을 정리한다.

## 진행 문서

- [단계별 현황과 외부 준비 사항](docs/PROGRESS.md)
- [요구사항 추적표](docs/REQUIREMENTS.md)
- [기술 선택과 한계](docs/DECISIONS.md)
- [실행 기록과 측정값](docs/VERIFICATION.md)
- [직접 작성 범위와 출처](docs/ATTRIBUTION.md)
