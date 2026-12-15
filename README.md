# 출석온

얼굴과 위치로 수업 출석을 확인하는 서비스다. **02단계 설계까지 완료**했다. 현재 실행되는 01단계 화면은 서버 연결, 카메라와 위치 사용 가능 여부만 확인한다. 로그인, 사진 촬영·등록, 실제 출석 기록은 이후 단계에 구현한다.

[화면 흐름과 계정 준비](docs/DESIGN.md) · [데이터와 권한](docs/DATA.md) · [출석 규칙](docs/RULES.md) · [API 계약](docs/API.md) · [패턴 계획](docs/PATTERNS.md)

## 로컬 실행

Node.js 24.18.0, npm 11.16.0으로 확인했다. 루트 폴더에서 실행한다. Windows PowerShell 실행 정책이 npm.ps1을 차단하면 `npm.cmd`를 사용한다.

```sh
npm ci
npm run dev
```

[점검 화면](http://localhost:5173)에서 서버 연결 상태를 확인하고 각 버튼을 눌러 권한을 요청한다. 카메라 트랙은 열리는 즉시 종료한다. 웹 앱은 사진을 만들지 않으며 좌표를 저장하거나 전송하지 않는다. 권한을 거절했다면 해당 사이트의 브라우저 권한을 변경한 뒤 다시 확인한다. 개발 서버와 [API](http://127.0.0.1:3000/api/health)는 Ctrl+C로 함께 종료한다.

## 빌드와 검증

| 명령 | 실행 조건과 결과 |
|---|---|
| `npm run check` | 웹·서버·테스트 타입 검사 |
| `npm test` | 상태 API, 코사인 유사도, 모델 해시 오류 테스트 |
| `npm run test:browser` | 개발 서버 실행 중 로컬 Chrome 필요. Playwright 격리 세션에서 가상 장치로 권한, 종료, 네트워크, 화면 폭, API 복구 확인 |
| `npm run test:emulators` | JDK 21과 인터넷 필요. npx로 Firebase CLI 15.40.0을 불러와 demo-bp-tp에서 Auth·Firestore 기동과 TCP 연결 확인 후 종료 |
| `npm run build` | 타입 검사 후 dist/web 및 dist/api 생성 |
| `npm start` | 개발 서버 종료 후 빌드된 API 실행 |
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
