# 출석온

얼굴과 위치로 수업 출석을 확인하는 서비스다. **08단계**까지 수업·회차 관리, 개인 얼굴 등록, 위치와 얼굴을 함께 제출하는 출석 인증, 자동 결석 확정, 실시간 출석부·교수 정정과 학생 이력을 구현했다. 기본 개발 환경은 Firebase 로컬 에뮬레이터다.

[화면 흐름과 계정 준비](docs/design/DESIGN.md) · [데이터와 권한](docs/design/DATA.md) · [출석 규칙](docs/design/RULES.md) · [API 계약](docs/design/API.md) · [패턴 계획](docs/design/PATTERNS.md)

## 폴더 안내

| 찾는 기능 | 화면 | 서버 | 테스트 |
|---|---|---|---|
| 로그인·프로필 | [진입 화면](web/main.tsx) · [인증 연결](web/auth/) | [계정·권한](server/auth/) | [로그인·권한 통합 검사](tests/integration/) |
| 수업·수강생·회차 | [수업 화면](web/courses/) | [수업 관리](server/courses/) | [수업 테스트](tests/courses/) |
| 개인 얼굴 등록·비교 | [얼굴 등록 화면](web/face/) | [얼굴 모델·등록 처리](server/face/) | [얼굴 테스트](tests/face/) |
| 출석 인증·정정·이력 | [출석 화면](web/attendance/) · [장치 점검](web/devices/) | [출석 판정·저장](server/attendance/) | [출석 테스트](tests/attendance/) |

[shared](shared/)에는 화면과 서버가 공유하는 타입과 규칙이 있다. [config](config/)에는 Firestore 규칙·색인과 서버 빌드 설정, [deploy](deploy/)에는 JCloud 웹서버와 API 서비스 설정이 있다. 설계 문서는 [docs/design](docs/design/), 진행·검증 기록은 [docs/project](docs/project/)에서 찾을 수 있다.

## 출석 확인과 정정

교수는 담당 수업에서 **회차 출석부**를 열어 학생별 상태와 변경 시각을 확인한다. **출석 정정**에서 새 상태와 사유를 저장하면 학생 화면에도 반영된다. 다른 화면이 먼저 저장했으면 **최신 상태 재확인** 후 새 상태를 선택한다. 교수는 **정정 이력**에서 변경 전후, 사유와 수행자를 확인할 수 있다.

학생은 **내 출석 이력 보기**에서 수강 종료·보관·취소된 회차의 본인 확정 결과도 조회할 수 있다. 타인의 이력이나 정정 사유는 제공하지 않는다.

## 로컬 실행

Node.js 24.18.0, npm 11.16.0, JDK 21을 사용한다. 루트에서 실행한다. 처음에는 Firebase CLI 15.40.0과 Firestore 에뮬레이터 다운로드에 인터넷이 필요하다. Windows PowerShell 실행 정책이 npm.ps1을 차단하면 `npm.cmd`를 사용한다.

```sh
npm ci
npm run models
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

## 학생 촬영과 위치 점검

05단계에서 학생 계정으로 수업을 열고, 개설 명단에 포함된 진행 중 회차의 인증 시간에 **촬영·위치 점검**을 누른다. **카메라 켜기 → 촬영 → 재촬영**으로 사진을 확인한다. **현재 위치 측정**을 누르면 서버가 지정 장소까지의 거리와 정확도, 위치 신선도, 수신 시각을 검사한다. 정확도가 부족하면 재측정한다. 점검을 닫으면 사진을 비우고 카메라를 종료한다. 실제 제출은 **출석 인증 시작**에서 진행한다.

학생은 로그인 후 **내 프로필 → 출석용 얼굴**에서 동의하고 등록한다. 처음 프로필을 저장하면 얼굴 등록 화면으로 이어진다. 본인 계정의 수강 회차에서 즉시 사용하며 사진은 저장하지 않는다. 기존 수업별 기준은 다른 수업에 재사용하지 않으므로 업데이트 후 한 번 새로 등록한다. 등록·교체·삭제는 본인 프로필에서 처리한다. 인증 시간에 학생이 **출석 인증 시작 → 카메라 켜기 → 촬영 → 현재 위치로 출석 제출**을 누르면 서버가 출석 또는 지각을 확정한다. 제출 응답이 끊기면 서버 기록을 자동으로 확인한다. 학생은 수업 회차와 내 출석 이력에서 색상과 문구로 현재 상태를 확인할 수 있다. 회차 종료 후 서버는 종료 시각까지 원래 수강 기간을 유지한 미인증 학생의 결석을 확정한다.

## 운영 Firebase 설정

운영 서버는 Firebase Authentication과 Firestore를 사용한다. 같은 환경을 구성하려면 Firebase 콘솔에서 웹 앱과 Email/Password 제공자, 승인 도메인, Firestore 기본 데이터베이스를 준비한다. 서버 환경 변수 `FIREBASE_PROJECT_ID`, `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_APP_ID`를 등록한다. 필요하면 `GOOGLE_APPLICATION_CREDENTIALS`로 저장소 밖의 서버 자격 파일을 지정하거나 관리 환경의 ADC를 사용한다. `GET /api/config`는 웹 공개 설정과 로컬 모드 표시만 반환한다.

운영 환경에서는 두 에뮬레이터 호스트 변수를 제거하고 프로젝트를 확인한 뒤 `npx firebase-tools@15.40.0 deploy --only firestore:rules,firestore:indexes --project 실제프로젝트ID`로 [Rules](config/firebase/firestore.rules)와 [색인](config/firebase/firestore.indexes.json)을 배포한다. `npm run build` 후 `npm start`로 API를 실행한다. 프런트엔드는 dist/web에서 제공하며 /api 프록시와 SPA 경로 새로고침 처리가 필요하다. 배포 주소가 바뀌면 새 주소에서 로그인하고 카메라와 위치 권한을 확인한다.

## 빌드와 검증

| 명령 | 실행 조건과 결과 |
|---|---|
| `npm run check` | 웹·서버·테스트 타입 검사 |
| `npm run lint` | 웹·서버 타입 및 미사용 선언 검사 |
| `npm test` | 거리·시간·상태 전이·판정 정책·입력 체인·실제 얼굴 검출 및 모델 오류 검사 |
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

## JCloud 배포

서비스 주소 : https://chicken-attorney-navy-obj.trycloudflare.com/

JCloud의 Ubuntu 서버에서 Nginx가 React 빌드 결과물(`dist/web`)을 제공하고, 같은 주소의 `/api` 요청은 Node.js 서버로 전달한다. 외부에서는 Cloudflare 터널을 통해 HTTPS로 접속한다. 보고서와 배포 서버에서 확인한 서비스 코드의 커밋은 `dee0b2e`다.

운영 환경에서 브라우저 로그인과 수업 조회, 얼굴 등록 상태를 확인했다. 실제 휴대폰으로 위치를 측정하고 얼굴을 촬영해 최종 출석 기록이 저장되는 것까지 확인했다. 현재 데모 회차는 실내 위치 오차를 고려해 강의 장소에서 **반경 300m 이내**, GPS가 보고한 **위치 오차 100m 이내**일 때 위치 인증을 통과하도록 설정했다.

채점 기간에는 JCloud 서버와 터널을 계속 실행한다. 터널 주소가 바뀌면 README와 LMS 제출란의 접속 주소를 갱신하고, 새 주소에서도 로그인과 출석 제출이 되는지 확인한다.

### 별도 VM에 배포하는 예시 (Caddy와 systemd)

저장소에는 별도 Linux VM에서 HTTPS, 정적 파일 제공, API 연결을 구성할 때 참고할 Caddy 설정도 있다. 이 예시에서는 Caddy가 웹 요청을 받고 systemd가 Node.js 서버를 관리한다. [Caddy 설정 파일](deploy/Caddyfile)

1. DNS를 할당 VM에 연결하고 외부 TCP 80·443, 서버에서 Firebase·모델 저장소로 나가는 HTTPS를 허용한다. API는 127.0.0.1:3000에서만 수신한다. Caddy용 도메인과 인증서 저장소를 재시작 후에도 유지한다.
2. 운영 Firebase 프로젝트에 웹 앱과 기본 Firestore 데이터베이스를 만들고 Authentication의 Email/Password를 활성화한다. 승인 도메인에 실제 서비스 호스트를 추가한다. 권한 있는 CLI에서 대상 ID를 확인하고 `npx --no-install firebase deploy --only firestore:rules,firestore:indexes --project "$FIREBASE_PROJECT_ID"`를 실행한다. 색인 준비 상태와 TTL 정책을 콘솔에서 확인한다.
3. 검토한 커밋을 새 릴리스 디렉터리에 체크아웃하고 Linux 호스트에서 Node 24.18.0·npm 11.16.0으로 `npm ci && npm run models && npm run build && node scripts/check-web-build.ts && npm run face:poc`를 실행한다. 이 호스트에서 네이티브 CPU 추론까지 통과한 릴리스를 `/srv/attendance/current`가 가리키도록 설정한다. Caddy에는 dist/web 읽기 권한, 전용 서비스 사용자 attendance에는 릴리스 및 서버 자격 읽기 권한을 부여한다.
4. `/etc/attendance/api.env`는 관리자만 수정하도록 둔다. `FIREBASE_PROJECT_ID`, `FIREBASE_API_KEY`, `FIREBASE_APP_ID`, `FIREBASE_AUTH_DOMAIN`은 해당 웹 앱의 공개 설정이다. 서버는 Application Default Credentials로 Auth 관리·Firestore 접근을 수행한다. 파일 인증을 쓸 때만 `GOOGLE_APPLICATION_CREDENTIALS`에 웹 루트 밖의 보호된 자격 파일 경로를 지정한다. 에뮬레이터 변수는 비워 둔다. [Admin SDK 인증](https://firebase.google.com/docs/admin/setup)
5. 전용 VM에서 아래 명령을 사용한다. 기존 사이트가 있는 Caddy에는 저장소의 사이트 블록만 병합한다. Caddy 서비스에 `systemctl edit caddy`로 `[Service]` 아래 `Environment=ATTENDANCE_DOMAIN=실제호스트`를 설정한다. Node는 서비스의 PATH에서도 실행되어야 한다. Caddy는 인증서를 자동 발급·갱신한다. 프록시 본문 한도는 3 MiB, API의 사진 한도는 2 MiB, 프록시 응답 헤더 대기는 45초다. [서비스 유닛](deploy/attendance.service)

```sh
sudo install -m 644 deploy/attendance.service /etc/systemd/system/attendance.service
sudo install -m 644 deploy/Caddyfile /etc/caddy/Caddyfile
sudo env ATTENDANCE_DOMAIN="$ATTENDANCE_DOMAIN" caddy validate --config /etc/caddy/Caddyfile
sudo systemctl daemon-reload
sudo systemctl enable attendance caddy
sudo systemctl restart attendance caddy
systemctl is-active attendance caddy
curl --fail http://127.0.0.1:3000/api/health
node scripts/check-deployment.ts "https://$ATTENDANCE_DOMAIN" "$FIREBASE_PROJECT_ID"
```

운영 API는 모델 해시·CPU 런타임과 Firestore 읽기 확인 후 포트를 연다. 시작 실패 시 `journalctl -u attendance -n 50`로 확인한다. 재시작은 `sudo systemctl restart attendance`, 릴리스 복구는 이전에 검증한 릴리스로 current를 되돌린 후 같은 명령을 사용한다. 외부 확인 명령은 로그인 정보 없이 TLS, 하위 경로, 권한 헤더, 공개 프로젝트 ID, 비로그인 401, 없는 API 404를 검사한다.

### 채점용 계정과 현장 시연

1. 관리자가 전용 Auth 계정 네 개를 만든다. 실제 교수 A/B의 시연용 UID를 각각 `npm run teacher -- --live PROJECT_ID grant-teacher UID`로 지정하고 다시 로그인한다. 학생 A/B는 기본 학생 역할로 둔다. 네 계정에서 이름을, 학생 계정에서 서로 다른 시연 학번을 등록한다. 관리 명령은 운영 환경 변수와 ADC가 적용된 셸에서 실행한다. 비밀번호는 LMS 비공개 제출란에서만 전달한다.
2. `node scripts/seed-demo.ts --live PROJECT_ID TEACHER_A_UID TEACHER_B_UID STUDENT_A_UID STUDENT_B_UID`로 각 교수와 해당 학생의 **채점 연습 A·B** 수업을 만든다. 연습용 종료 회차의 결석을 정정하고 학생 화면에서 반영을 확인할 수 있다. 동일 UID 조합으로 재실행하면 기존 자료와 정정을 유지한다. 교수 B·학생 B로 A 수업의 상세 주소를 열면 접근이 거절된다.
3. 교수 A와 학생 A는 별도 브라우저 또는 기기에서 로그인한다. 교수 A는 **채점 연습 A**에 새 회차를 만들고 현재 위치로 장소를 지정한다. 시작은 현재보다 조금 전, 지각·종료는 현재 이후로 정하고 저장한 뒤 회차를 개설한다. 학생 A는 이 수업의 활성 명단에 이미 포함되어 있다.
4. 외부 HTTPS에 접속한 학생이 동의 후 **본인 얼굴**을 등록한다. 학생은 내 프로필의 등록 완료 표시를 확인한 뒤 현장에서 카메라와 위치를 허용하고 출석을 제출한다. 위치 권한 거절 시 설정에서 다시 허용하고, 정확도가 낮다고 표시되면 밝고 측위가 가능한 곳에서 재측정한다. 반경 밖이면 장소 설정과 실제 위치를 확인한다.
5. 교수는 회차 출석부를, 학생은 본인 결과를 확인한다. 교수 정정 시 사유를 입력하고 학생 화면의 변경·새로고침·로그아웃 후 재로그인을 확인한다. 얼굴 등록을 원하지 않는 채점자는 연습 회차에서 권한·조회·정정을 확인하고 동의한 참여자의 시연으로 얼굴 흐름을 확인할 수 있다. 채점 종료 뒤 운영 담당자가 테스트 계정 접근과 얼굴 보관 상태를 정리한다.

## 프로젝트 문서

수정을 마친 뒤 관련 커밋과 확인 방법을 이슈에 정리했다. [모바일 출석 이력](https://github.com/05solar/BP-TP/issues/7) · [위치 정확도](https://github.com/05solar/BP-TP/issues/8) · [촬영 후 실패 안내](https://github.com/05solar/BP-TP/issues/9)

- [단계별 현황과 외부 준비 사항](docs/project/PROGRESS.md)
- [요구사항 추적표](docs/project/REQUIREMENTS.md)
- [기술 선택과 한계](docs/design/DECISIONS.md)
- [실행 기록과 측정값](docs/project/VERIFICATION.md)
- [직접 작성 범위와 출처](docs/project/ATTRIBUTION.md)
