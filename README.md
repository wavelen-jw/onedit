# 온편집 (Onedit)

온편집은 브라우저에서 **HWP·HWPX 문서를 열고, 혼자 또는 동료와 함께 편집한 뒤 HWPX로 저장**하는 한글 문서 편집기입니다. PC와 모바일에서 바로 사용할 수 있고, Host SDK로 다른 서비스의 화면에 편집기를 넣을 수도 있습니다.

[온라인에서 시작하기](https://edit.govpress.cloud/) · [실행 파일 다운로드](https://github.com/wavelen-jw/onedit/releases/latest) · [버전별 변경 사항](CHANGELOG.md) · [SDK 시작하기](sdk/QUICKSTART.md)

## 주요 기능

| 작업 | 할 수 있는 일 |
| --- | --- |
| 문서 열기와 저장 | 새 문서를 만들거나 HWP·HWPX 파일을 엽니다. 편집 결과를 HWPX로 저장하거나 인쇄하고, 브라우저에 남아 있는 미저장 작업을 복구합니다. |
| 본문과 서식 | 글꼴·크기·자간·강조, 문단 정렬·줄 간격·들여쓰기를 조절합니다. 글머리표와 문단 번호를 지정하고, 찾기·바꾸기와 모양 복사로 여러 곳의 표현을 통일합니다. |
| 표와 셀 | 표를 만들고 행·열을 추가하거나 삭제합니다. 셀을 합치거나 나누고, 크기·여백·테두리·배경을 조절합니다. 셀 안에 표를 넣거나 여러 셀을 한꺼번에 복사할 수 있습니다. |
| 그림과 개체 | 그림·글상자·도형을 넣고 위치와 크기를 조절합니다. 개체를 글자처럼 배치하거나 본문과 어울리게 놓을 수 있습니다. |
| 쪽 구성 | 편집 용지와 여백, 단과 쪽 나눔을 설정합니다. 머리말·꼬리말, 쪽 번호, 각주와 미주를 넣습니다. |
| 보고서 작성 | Markdown을 가져오거나 붙여넣어 제목·강조·목록·인용문·표를 편집 가능한 문서로 만듭니다. 여러 HWPX 문서를 취합하고 한 쪽 맞춤 결과를 미리 볼 수 있습니다. |
| 검토와 공동편집 | 본문이나 표 셀의 특정 구절에 메모를 연결하고 HWPX에 함께 저장합니다. 초대 링크로 동료와 동시에 편집하며 각자 자신의 작업을 취소하거나 다시 실행할 수 있습니다. |
| 모바일 편집 | 두 번 탭하거나 길게 눌러 단어를 선택하고 손잡이로 범위를 조절합니다. 하단 도구모음에서 선택한 본문이나 표를 편집합니다. |
| 외부 서비스 연동 | Host SDK로 문서를 열고 저장하거나, 채팅에서 작성한 보고서와 선택 영역 수정안을 사용자가 검토하고 승인한 뒤 문서에 반영합니다. |

## 보고서 작성

- **표 만들기** — 빈 줄에서 `/`를 입력해 3×3 표를 바로 넣습니다. 행과 열 수를 직접 정하려면 **표 → 표 만들기**를 선택합니다. 스프레드시트에서 복사한 탭 구분 데이터는 여러 셀에 나누어 붙여넣을 수 있습니다.
- **한 쪽 맞춤** — 보고서가 한 쪽을 조금 넘으면 **쪽 → 한 쪽 맞춤(줄 간격만)…**을 선택합니다. 원문과 글자 크기를 유지하면서 130% 이상에서 한 쪽에 맞는 가장 큰 줄 간격을 찾습니다. 미리보기에서 비교한 뒤 적용할 수 있습니다.
- **문서 취합** — 여러 부서가 제출한 HWPX 파일을 각 문서가 새 쪽에서 시작하도록 이어 붙입니다.

## 공동편집

[온라인 편집기](https://edit.govpress.cloud/)에서 문서를 열고 공동편집을 시작한 뒤 **공유 링크**를 참여자에게 전달하세요. 저장하지 않은 초안으로도 시작할 수 있습니다. 최대 10명이 동시에 접속해 같은 문장이나 표 셀을 편집할 수 있습니다.

소유자가 공유를 종료하면 동료의 수정이 반영된 문서로 개인 편집을 이어갑니다. 종료 직전에 다른 참여자가 수정했다면 최신 내용을 확인하고 종료를 다시 시도하세요.

편집 모드를 전환하면 실행 취소 기록이 새로 시작됩니다. 기기에 사본이 필요하면 문서를 별도로 저장하세요.

### 공동편집 서버를 직접 운영하려면

[릴리스](https://github.com/wavelen-jw/onedit/releases/latest)에서 `onedit-link-workspace.tar.gz`를 내려받아 새 폴더에 풀고 Node.js 22.23.1에서 `node start-workspace.mjs --new`를 실행합니다. 다른 컴퓨터에서 접속하려면 전용 HTTPS 주소와 WebSocket 중계가 필요합니다. 소유자 주소는 비공개로 보관하세요. [공동편집 운영 안내](development/link-workspace/README.md)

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

[릴리스 페이지](https://github.com/wavelen-jw/onedit/releases/latest)에서 같은 버전의 Host SDK와 편집기 런타임을 내려받으세요. SDK 압축 파일 하나만 있는 폴더에서 다음 명령을 실행합니다.

```bash
npm install --ignore-scripts ./onedit-ai-host-sdk-*.tgz
```

승인된 파일 열기를 사용하는 SDK 예제는 같은 릴리스의 `onedit-sdk-editor-runtime.tar.gz`로 실행합니다. 독립 편집에는 `onedit-browser-runtime.tar.gz`를 사용합니다.

Host가 iframe의 온편집과 연결해 승인된 파일을 `openDocument`로 열고 `exportDocument({ format: "hwpx" })`로 편집 결과를 받습니다. Host가 사용자 인증, 열기·수정 승인과 저장을 담당합니다. SDK v1은 기본 메서드 20개, 선택 메서드 6개, 8개 이벤트를 제공합니다. [연동 예제](sdk/EXTERNAL-HOST.md) · [API 레퍼런스](sdk/API_REFERENCE.md)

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
