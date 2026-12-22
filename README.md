# 온편집 (Onedit)

브라우저에서 **HWP·HWPX 문서를 열고 편집한 결과를 HWPX로 저장**할 수 있는 한글 문서 편집기입니다. 독립 편집기와 다른 앱에 편집 화면을 연결하는 JavaScript·TypeScript Host SDK를 제공합니다.

[온라인 편집기](https://edit.govpress.cloud/) · [최신 버전 다운로드](https://github.com/wavelen-jw/onedit/releases/latest) · [패치노트](CHANGELOG.md) · [Host SDK](sdk/QUICKSTART.md)

## 주요 기능

- **검토 메모** — 본문·표 셀에서 의견을 남기고 공동편집으로 공유합니다. HWPX에 메모와 인용 범위를 저장합니다.

- **문서 편집** — 본문과 표 셀 편집, 글자·문단 서식, 찾기·바꾸기, 실행 취소·다시 실행
- **모바일 편집** — 두 번 탭 또는 길게 눌러 단어 선택, 선택 손잡이로 범위 확장, 본문·선택·표에 맞춘 하단 편집 도구
- **표 테두리** — 색·굵기·실선·파선·점선 설정. ‘하나의 셀처럼 적용’에서 ‘바깥 전체’를 선택하면 안쪽 선을 유지하며 바깥 네 방향을 설정할 수 있습니다.
- **작성과 저장** — Markdown 가져오기와 GFM 클립보드 붙여넣기, HWPX 저장, 파일 메뉴의 ‘HWPX로 내보내기’
- **작업 복구** — 브라우저에 보관한 미저장 작업을 다시 열 수 있습니다.

## 보고서 작성

- **한 쪽 맞춤** — 보고서가 한 쪽을 조금 넘을 때 **쪽 → 한 쪽 맞춤(줄 간격만)…**을 선택합니다. 원문과 글자 크기는 유지하면서 130% 이상에서 한 쪽에 맞는 가장 큰 줄 간격을 찾습니다. 적용 전 결과를 비교하거나 적용 후 한 번에 취소할 수 있습니다.
- **표 편집** — `/` 메뉴에서 3×3 표를 바로 넣거나 **표 → 표 만들기**에서 행과 열 수를 지정합니다. 탭으로 구분한 데이터를 붙여넣고 여러 행과 열을 한 번에 수정할 수 있습니다.
- **문서 취합** — 여러 HWPX 문서를 새 쪽에서 이어 붙일 수 있습니다.

## 공동편집

초대 링크로 최대 10명이 본문과 표를 함께 편집할 수 있습니다. 같은 셀에서 동시 입력이 가능하고 각자 자신의 작업을 실행 취소하거나 다시 실행할 수 있습니다.

1. `onedit-link-workspace.tar.gz`를 새 폴더에 풀고 Node.js 22.23.1에서 `node start-workspace.mjs --new`를 실행합니다. 다른 컴퓨터에서 연결하려면 전용 HTTPS 주소와 WebSocket 중계가 필요합니다.
2. 소유자 주소는 비공개로 보관하고 참여자에게는 편집기의 **공유 링크**만 전달하세요. 저장하지 않은 초안으로도 공동편집을 시작할 수 있습니다.
3. 소유자가 공유를 종료하면 참여자의 수정이 반영된 문서로 일반 편집을 이어갑니다. 종료 직전에 다른 참여자가 수정했다면 최신 내용을 확인하고 종료를 다시 시도하세요.

편집 모드를 전환하면 실행 취소 기록이 새로 시작됩니다. 기기에 사본이 필요하면 문서를 별도로 저장하세요.

## 로컬 실행

[최신 릴리스](https://github.com/wavelen-jw/onedit/releases/latest)에서 `onedit-browser-runtime.tar.gz`와 `SHA256SUMS`를 내려받으세요. Node.js 22 이상이 필요합니다.

```bash
sha256sum --check --ignore-missing SHA256SUMS
mkdir -p onedit-runtime
tar -xzf onedit-browser-runtime.tar.gz -C onedit-runtime
cd onedit-runtime
node start-ai-editor.mjs 4173
```

HWPX 파일을 열 때는 그림 한 장에 400만 화소, 미리보기를 포함한 전체 그림에 800만 화소 한도가 적용됩니다.

브라우저에서 [http://127.0.0.1:4173/](http://127.0.0.1:4173/)을 엽니다. 독립 편집기는 별도의 AI 서버 없이 실행됩니다.

## 다른 앱에 연결

[같은 릴리스의 Host SDK](https://github.com/wavelen-jw/onedit/releases/download/v2.0.24/onedit-ai-host-sdk-2.0.24.tgz)를 설치합니다.

```bash
npm install --ignore-scripts ./onedit-ai-host-sdk-2.0.24.tgz
```

승인된 파일 열기를 사용하는 SDK 예제는 같은 릴리스의 `onedit-sdk-editor-runtime.tar.gz`로 실행합니다. 독립 편집에는 `onedit-browser-runtime.tar.gz`를 사용합니다.

Host가 iframe의 온편집과 연결해 승인된 파일을 `openDocument`로 열고 `exportDocument({ format: "hwpx" })`로 편집 결과를 받습니다. Host가 사용자 인증, 열기·수정 승인과 저장을 담당합니다. SDK v1은 기본 메서드 20개와 선택 메서드 6개와 8개 이벤트를 제공합니다. [연동 예제](sdk/EXTERNAL-HOST.md) · [API 레퍼런스](sdk/API_REFERENCE.md)

보고서 생성 시 `fitPage: "uniform-line-spacing"`으로 한 쪽 맞춤을 요청하고 `layout.pageFit`에서 조정 결과를 확인할 수 있습니다.

## AI 데모

[온라인 AI 데모](https://edit.govpress.cloud/ai/)에서는 초대 코드를 입력하기 전에도 편집기를 쓸 수 있습니다. 코드 확인 후 AI 보고서 작성과 선택 문장 수정을 사용할 수 있습니다. 생성한 보고서는 적용 내용을 확인하고 문서에 넣습니다. 외부 앱에서 AI 보고서 작성이나 선택 문장 재작성을 제공하려면 해당 앱의 모델 API와 인증 서버를 연결해야 합니다.

## 소스 빌드

브라우저 자산을 재현하려면 실행 패키지와 같은 릴리스의 소스 압축 파일 또는 Git 태그에서 아래 명령을 실행하세요.

```bash
npm ci --ignore-scripts --no-audit --no-fund
node scripts/replay-public-release.mjs ../onedit-runtime
npm --prefix sdk run build
npm --prefix sdk run verify:release
npm --prefix sdk test
```

[빌드 가이드](BUILDING-PUBLIC.md) · [Core 출처](CORE-BUILD-PROVENANCE.md)

## 라이선스와 공개 범위

온편집 편집기, [Host SDK](sdk/LICENSE), 공동편집 도구, Core 바이너리 및 문서의 자체 개발 부분에는 [Onedit Source Available License 1.0](LICENSE)을 적용합니다.

| 이용자 | 허용 범위 |
|---|---|
| 누구나 | 공개 코드 열람·분석, GitHub 약관에 따른 포크 |
| 개인 | 비영리 학습·연구 목적의 시험용 복제·수정·실행 |
| 대한민국 중앙행정기관·지방자치단체·지정 공공기관 | 제공받은 버전의 영구 무상 사용, 자체 수정, 기관 간 공유 및 공동 운영 |
| 위탁사업자 | 계약기간 중 해당 기관을 위한 유상 구축·운영·유지보수 |
| 민간기업 | 자체 업무 사용, 제품 탑재, 서비스 제공 및 재판매에는 사전 서면 허락 필요 |

온편집 Core는 MIT 조건의 [RHWP](https://github.com/edwardkim/rhwp)를 기반으로 합니다. 자체 변경한 Rust 소스와 패치 이력은 비공개로 유지하고 WASM과 바인딩을 제공합니다. 글꼴과 라이브러리에는 개별 조건이 적용됩니다. [Core 고지](THIRD_PARTY_CORE_NOTICE.md) · [제3자 고지](THIRD_PARTY_NOTICES.md)
