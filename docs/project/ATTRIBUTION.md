# 자료 활용과 작성 범위

## 07단계

Codex가 기존 얼굴 추론과 위치 검사를 챌린지 발급, 원자적 출석 저장, 결과 복구 및 종료 작업과 연결했다. Firestore의 트랜잭션 재시도와 비동기 TTL 삭제 동작을 확인했다. 만료 여부는 요청 경로에서 검사하고 개인정보가 포함된 사진·좌표 원문은 시도 기록에 저장하지 않는다. [트랜잭션](https://firebase.google.com/docs/firestore/manage-data/transactions) · [TTL](https://firebase.google.com/docs/firestore/ttl)

## 08단계

Codex가 정정 API와 트랜잭션 테스트, 교수 출석부와 학생 이력 화면을 작성했다. Firestore 리스너의 초기 캐시 응답·서버 응답과 해제 수명을 구분해 연결 상태 및 오류를 표시했다. [Firebase 실시간 구독·해제·오류 처리](https://firebase.google.com/docs/firestore/query-data/listen)

## 06단계

Codex가 기존 YuNet·SFace 구현을 등록·승인·비교 API와 역할별 화면에 연결하고 테스트를 작성했다. LFW 원본 JPEG와 개발·평가 쌍 파일은 scikit-learn 로더에 명시된 Figshare 사본을 사용했고 세 파일의 SHA-256을 로더와 대조했다. 원본 이미지는 로컬에만 두고 점수와 처리불가 수만 집계했다. [LFW 쌍 로더](https://scikit-learn.org/stable/modules/generated/sklearn.datasets.fetch_lfw_pairs.html) · [파일 출처·체크섬](https://github.com/scikit-learn/scikit-learn/blob/main/sklearn/datasets/_lfw.py)

## 05단계

OpenAI Codex가 촬영 UI, 위치 점검 API, Haversine 계산 및 테스트를 작성했다. 트랙 종료 수명과 측정 시각 단위는 MDN 설명을 참고했다. [MediaStreamTrack.stop](https://developer.mozilla.org/en-US/docs/Web/API/MediaStreamTrack/stop) · [GeolocationPosition.timestamp](https://developer.mozilla.org/en-US/docs/Web/API/GeolocationPosition/timestamp)

## 04단계

OpenAI Codex가 기존 인증 API와 대시보드를 확장해 수업·수강 신청·명단·회차 관리, 상태별 규칙, 충돌 안내, 통계 및 테스트를 작성했다. 새 패키지는 추가하지 않았다. [Firestore 트랜잭션](https://firebase.google.com/docs/firestore/manage-data/transactions)과 [하위 컬렉션 삭제 동작](https://firebase.google.com/docs/firestore/manage-data/delete-data)을 확인해 읽기 후 쓰기 순서와 의존 자료 확인을 반영했다. [위치 요청 API](https://developer.mozilla.org/en-US/docs/Web/API/Geolocation/getCurrentPosition)를 교수 장소 지정에도 사용했다. V16~V19에 에뮬레이터·Chrome 결과를 구분해 기록했다.

## 03단계

OpenAI Codex가 기존 점검 화면을 보존하면서 로그인·프로필·대시보드, 공통 오류 안내, 서버 인가, 교수 관리 CLI, Rules·색인과 에뮬레이터·브라우저 검사를 작성했다. 임시 계정 비밀번호는 실행 중 생성해 메모리에서 사용했다. [V11~V15](VERIFICATION.md)에 결과를 기록했다.

| 출처 | 직접 연결한 부분 |
|---|---|
| Firebase JS SDK 13.5.1 Apache-2.0 · [이메일 가입과 로그인](https://firebase.google.com/docs/auth/web/password-auth), [사용자 상태](https://firebase.google.com/docs/auth/web/manage-users) | 가입·로그인·오류 분류, onAuthStateChanged 기반 복원과 보호 화면 |
| Firebase Admin SDK 14.6.0 Apache-2.0 · [초기화](https://firebase.google.com/docs/admin/setup), [세션 회수](https://firebase.google.com/docs/auth/admin/manage-sessions), [권한 부여](https://firebase.google.com/docs/auth/admin/custom-claims) | 검증한 UID, 활성 권한, 수업 소유·수강 검사와 로컬 관리 명령 |
| [Auth 에뮬레이터](https://firebase.google.com/docs/emulator-suite/connect_auth), [Firestore 에뮬레이터](https://firebase.google.com/docs/emulator-suite/connect_firestore), [Rules 조건](https://firebase.google.com/docs/firestore/security/rules-conditions) | 실제 웹 SDK로 임시 가입하고 다섯 주체의 허용·거절을 API와 Rules에서 따로 검증 |

## 02단계

OpenAI Codex가 사용자 프롬프트와 이전 실행 결과를 바탕으로 화면·데이터·권한·판정·API·패턴 설계 문서를 작성했다. 초기 위치 설정, 보관 기간, 수업별 승인, 신청 절차, 충돌 처리 순서는 프로젝트 설계 선택이다. Firebase 공식 문서는 동작 제약을 대조하는 데 사용했다. 학생의 직접 구현 기여와 실서비스 검증은 후속 기록 대상이다.

| 공식 자료 | 반영 범위 |
|---|---|
| [Custom claims](https://firebase.google.com/docs/auth/admin/custom-claims), [토큰 확인](https://firebase.google.com/docs/auth/admin/verify-id-tokens), [세션 관리](https://firebase.google.com/docs/auth/admin/manage-sessions) | 기존 claim 보존, 새 토큰 발급 및 회수 확인 절차 |
| [Rules 조건](https://firebase.google.com/docs/firestore/security/rules-conditions), [필드별 제어](https://firebase.google.com/docs/firestore/security/rules-fields), [쿼리](https://firebase.google.com/docs/firestore/security/rules-query) | 서버 인가, 문서 분리, 조회 범위 제한 |
| [트랜잭션](https://firebase.google.com/docs/firestore/manage-data/transactions), [삭제](https://firebase.google.com/docs/firestore/manage-data/delete-data), [TTL](https://firebase.google.com/docs/firestore/ttl) | 재시도 시 부작용 분리, 하위 문서 정리, 만료 시각 직접 검사 |
| [Mermaid](https://mermaid.js.org/) 12.4.1, 기존 Playwright Core | 로컬 Chrome에서 문서 그림 세 개를 렌더링했다. Mermaid는 검증용 임시 폴더에만 두었다 |

## 01단계

- 사용자가 제공한 단계별 프롬프트, 안내문 정리, Term_Project_안내문 (1).pdf 8쪽을 대조해 필수 요건과 서비스 선택을 구분했다. 원문과 개인 경로는 Git에 추가하지 않았다.
- OpenAI Codex가 요구 분석, 코드·화면·SVG·테스트·문서 작성 및 로컬 검증을 수행했다. 개발자는 이후 직접 검토·수정한 범위와 커밋을 추가해야 한다. 개별 학생의 기여 여부는 아직 확인하지 않았다.
- 템플릿 프로젝트를 복제하지 않았다. 직접 작성한 UI는 서버 상태, 진행률, 개별 권한 요청과 재시도, 종료 처리다. 테스트 도안은 tests/fixtures.ts에서 도형으로 만든다. 외부 인물 사진과 실제 학생 데이터는 사용하지 않았다.

| 출처·버전 | 활용·수정 | 확인 |
|---|---|---|
| [React / react-dom 19.3.1](https://react.dev/reference/react-dom/client/createRoot) MIT, [Vite 8.4.3](https://vite.dev/guide/) 및 plugin-react 6.3.1 MIT | 렌더링, 개발 프록시·빌드 설정 | V01·V03 |
| [Node 24.18.0](https://nodejs.org/api/typescript.html), [TypeScript 7.0.2](https://www.typescriptlang.org/) Apache-2.0, [concurrently 10.1.0](https://github.com/open-cli-tools/concurrently) MIT | HTTP·테스트 러너, TS 검사와 동시 실행 | V01·V02 |
| [Lucide React 1.91.0](https://lucide.dev/license) ISC, [Pretendard 1.3.9](https://github.com/orioncactus/pretendard) OFL-1.1 | 아이콘과 한국어 가변 글꼴, 점검 일러스트는 별도 작성 | V03 |
| MDN [카메라](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)·[위치](https://developer.mozilla.org/en-US/docs/Web/API/Geolocation/getCurrentPosition), [Playwright Core 1.66.0](https://playwright.dev/docs/emulation) Apache-2.0 | 사용자 동작 기반 권한 요청과 Chrome 자동화 | V03 |
| [Firebase CLI 15.40.0](https://firebase.google.com/docs/emulator-suite/install_and_configure), [데모 프로젝트](https://firebase.google.com/docs/emulator-suite/connect_firestore), [Email/Password](https://firebase.google.com/docs/auth/web/password-auth) | 데모 기동, 실제 프로젝트 준비 사항 정리 | V04 |
| [ONNX Runtime Node 1.31.1](https://onnxruntime.ai/docs/get-started/with-javascript/node.html) MIT, [sharp 0.35.6](https://sharp.pixelplumbing.com/install/) Apache-2.0 | CPU 세션과 디코딩, 입력·출력 텐서 연결 | V05·V06 |
| [YuNet 2023mar](https://github.com/opencv/opencv_zoo/tree/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/face_detection_yunet) · [MIT, Shiqi Yu](https://github.com/opencv/opencv_zoo/blob/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/face_detection_yunet/LICENSE) | 수정하지 않은 얼굴 검출 모델 | V05 |
| [SFace 2021dec](https://github.com/opencv/opencv_zoo/tree/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/face_recognition_sface) · [Apache-2.0](https://github.com/opencv/opencv_zoo/blob/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/face_recognition_sface/LICENSE) | 수정하지 않은 특징 추출 모델 | V05 |
| [OpenCV 4.x 검출](https://github.com/opencv/opencv/blob/4.x/modules/objdetect/src/face_detect.cpp)·[정렬](https://github.com/opencv/opencv/blob/4.x/modules/objdetect/src/face_recognize.cpp) | 검출 수식과 다섯 기준점·채널 순서 참고. TS로 겹침 제거, 최소제곱 정렬·보간, 코사인 비교 구현 | V02·V05·V06 |
| [Human 모델 자료](https://github.com/vladmandic/human/wiki/Models) | 후보와 모델별 라이선스 검토 | 설치·실행 미수행 |

버전 근거는 package.json, package-lock.json, 설치된 패키지 메타데이터다. 모델은 코드 저장소에서 제외했다. 배포 시 글꼴·아이콘·네이티브 모듈·모델에 동봉된 저작권 표시와 라이선스를 보존해야 한다. [검증 기록](VERIFICATION.md)
