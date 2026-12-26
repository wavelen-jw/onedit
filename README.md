# 온편집 (Onedit)

온편집은 브라우저에서 **HWP·HWPX 문서를 열고, 혼자 또는 동료와 함께 편집한 뒤 HWPX로 저장**하는 한글 문서 편집기입니다. PC와 모바일에서 바로 사용할 수 있고, Host SDK로 다른 서비스의 화면에 편집기를 넣을 수도 있습니다.

[온라인에서 시작하기](https://edit.govpress.cloud/) · [온편집 2.1.0 다운로드](https://github.com/wavelen-jw/onedit/releases/tag/v2.1.0) · [버전별 변경 사항](CHANGELOG.md) · [SDK 시작하기](sdk/QUICKSTART.md)

## 주요 기능

| 작업 | 할 수 있는 일 |
| --- | --- |
| 문서 열기와 저장 | 새 문서를 만들거나 HWP·HWPX 파일을 엽니다. 편집 결과를 HWPX로 저장하거나 인쇄하고, 브라우저에 남아 있는 미저장 작업을 복구합니다. |
| 본문과 서식 | 글꼴·크기·자간·강조, 문단 정렬·줄 간격·들여쓰기를 조절합니다. 글머리표와 문단 번호를 지정하고, 찾기·바꾸기와 모양 복사로 여러 곳의 표현을 통일합니다. |
| 표와 셀 | 표를 만들고 행·열을 추가하거나 삭제합니다. 셀을 합치거나 나누고, 크기·여백·테두리·배경을 조절합니다. 셀 안에 표를 넣거나 여러 셀을 한꺼번에 복사할 수 있습니다. |
| 그림과 개체 | 그림·글상자·도형을 넣고 위치와 크기를 조절합니다. 개체를 글자처럼 배치하거나 본문과 어울리게 놓을 수 있습니다. |
| 쪽 구성 | 편집 용지와 여백, 단과 쪽 나눔을 설정합니다. 머리말·꼬리말, 쪽 번호, 각주와 미주를 넣습니다. |
| 보고서 작성 | Markdown을 가져오거나 붙여넣어 제목·강조·목록·인용문·표를 편집 가능한 문서로 만듭니다. 공공보고서 서식을 적용하고 한 쪽 맞춤 결과를 미리 볼 수 있습니다. |
| 검토와 공동편집 | 본문이나 표 셀의 특정 구절에 메모를 연결하고 HWPX에 함께 저장합니다. 초대 링크로 동료와 동시에 편집하며 각자 자신의 작업을 취소하거나 다시 실행할 수 있습니다. 소유자는 이전 판본을 확인하고 복원할 수 있습니다. |
| 모바일 편집 | 두 번 탭하거나 길게 눌러 단어를 선택하고 손잡이로 범위를 조절합니다. 하단 도구모음에서 선택한 본문이나 표를 편집합니다. |
| 외부 서비스 연동 | Host SDK로 문서를 열고 저장하거나, 채팅에서 작성한 보고서와 선택 영역 수정안을 사용자가 검토하고 승인한 뒤 문서에 반영합니다. |

## 문서 작성과 검토

- **마크다운 가져오기** — 독립 편집기의 **파일 → 마크다운 가져오기**에서 파일을 열거나 본문에 Markdown을 붙여넣습니다. 제목, 굵은 글씨, 목록, 인용문과 GFM 표를 편집할 수 있습니다.
- **표 만들기** — 빈 줄에서 `/`를 입력하고 **3×3 표 바로 삽입**을 선택합니다. 행과 열 수를 정하려면 **표 → 표 만들기**를 사용합니다. 스프레드시트에서 복사한 탭 구분 데이터는 여러 셀에 나누어 붙여넣을 수 있습니다.
- **한 쪽 맞춤** — **쪽 → 한 쪽 맞춤(줄 간격만)…**에서 결과를 비교하고 적용합니다. 한 구역·한 단의 일반 본문에 같은 비율의 줄 간격을 썼을 때, 원문과 글자 크기를 유지하면서 130% 이상에서 한 쪽에 들어가는 가장 큰 값을 찾습니다. 표나 강제 쪽 나눔이 있거나 하한에서도 넘치면 원래 조판을 유지합니다.
- **메모** — 본문이나 한 셀 안에서 글을 선택하고 **입력 → 메모**로 의견을 남깁니다. **보기 → 메모**에서 목록을 열고 해당 구절로 이동할 수 있습니다.

### 파일을 열고 저장할 때

독립 편집기에서 파일을 직접 열 때 크기 상한은 HWP 30 MiB, HWPX 64 MiB입니다. 파일 크기 외에도 압축 해제 후 크기, 그림 처리에 필요한 메모리와 문서 구조를 확인합니다. 편집 결과는 HWPX로 저장합니다.

온편집은 지원하는 HWP 5·HWPX 매크로를 실행하거나 수정하지 않고 저장 사본에 보존합니다. 손상됐거나 안전하게 보존할 수 없는 구조는 열기가 제한될 수 있습니다. **공유한 사본에도 매크로가 남으므로** 다른 프로그램에서 열 때는 해당 프로그램의 실행 설정을 확인하세요.

## 공동편집

[온라인 편집기](https://edit.govpress.cloud/)에서 바로 시작할 수 있습니다. 한 문서에 **소유자 포함 최대 10명**이 동시에 참여할 수 있습니다.

1. 문서를 열고 **공동편집 시작 → 사본으로 시작**을 선택합니다. 저장 전 수정도 사본에 포함되며 기기의 원본 파일은 그대로 남습니다.
2. **공유 링크**를 복사해 동료에게 전달합니다. 링크를 받은 사람은 로그인 없이 **참여하기**를 눌러 문서를 읽고 편집할 수 있습니다. 신뢰하는 사람에게만 공유하세요. 링크는 기본 24시간 동안 유효합니다.
3. 같은 문장이나 표 셀을 함께 편집합니다. `Ctrl+Z`와 `Ctrl+Y`는 각자의 작업에 적용됩니다. 연결이 끊겨 **입력 백업**이 표시되면 창을 닫기 전에 미반영 글을 텍스트 파일로 보관할 수 있습니다.
4. **서버 자동 저장됨**은 변경이 공동 작업본에 반영됐다는 뜻입니다. 기기에 HWPX 사본을 받으려면 `Ctrl+S`를 누르세요. 소유자는 **버전 기록**에서 이전 사본을 내려받거나 참여자 모두의 문서를 해당 시점으로 복원할 수 있습니다.
5. 소유자가 **공유 링크 → 공유 종료**를 선택하면 동료의 수정이 반영된 문서로 개인 편집을 이어갑니다. 이후 개인 수정은 공유되지 않으며 실행 취소 기록은 새로 시작합니다.

공유 종료나 링크 만료 후에도 서버에 사본과 변경 이력이 남습니다. 소유자는 같은 브라우저의 **내 공동 문서**에서 다시 열 수 있습니다. 사이트 데이터를 지우면 관리 권한을 잃을 수 있습니다.

## 용도별 다운로드

[2.1.0 릴리스](https://github.com/wavelen-jw/onedit/releases/tag/v2.1.0)에서 필요한 파일과 `SHA256SUMS`를 함께 받으세요. 소스에서 빌드하려면 Node.js 22.23.1과 npm 10.9.8을 사용합니다.

| 용도 | 내려받을 파일 |
|---|---|
| 내 컴퓨터에서 개인 편집 | `onedit-browser-runtime.tar.gz` |
| 공동편집 서버 직접 운영 | `onedit-link-workspace.tar.gz` |
| 다른 앱에 편집기 연결 | `onedit-ai-host-sdk-2.1.0.tgz`와 `onedit-sdk-editor-runtime.tar.gz` |
| 브라우저 실행 파일 재빌드 | `onedit-app-source.tar.gz`와 `onedit-browser-runtime.tar.gz` |
| Core 바이너리 또는 문서만 열람 | `onedit-core-binary.tar.gz`, `onedit-release-documentation.tar.gz` |

### 로컬에서 개인 편집

Node.js 22 이상이 필요합니다. 아래는 Linux에서 다운로드한 파일을 검증하고 실행하는 예입니다.

```bash
sha256sum --check --ignore-missing SHA256SUMS
mkdir -p onedit-runtime
tar -xzf onedit-browser-runtime.tar.gz -C onedit-runtime
cd onedit-runtime
node start-ai-editor.mjs 4173
```

브라우저에서 [http://127.0.0.1:4173/](http://127.0.0.1:4173/)을 엽니다. 별도의 AI 서버 없이 실행됩니다.

### 공동편집 서버 직접 운영

Node.js 22.23.1을 준비하고, 다운로드한 폴더에서 다음 명령으로 새 작업 공간을 시작합니다.

```bash
sha256sum --check --ignore-missing SHA256SUMS
mkdir -p onedit-workspace
tar -xzf onedit-link-workspace.tar.gz -C onedit-workspace
cd onedit-workspace
node start-workspace.mjs --new
```

**소유자 전용 주소는 비공개로 보관**하고, 참여자에게는 문서별 공유 링크만 전달하세요. 다른 컴퓨터에서 접속하려면 전용 HTTPS 주소를 설정하고 WebSocket 연결을 허용해야 합니다.

기본 설정에서는 방 생성 개수를 제한하지 않습니다. 운영자는 `ONEDIT_ROOM_LIMIT`으로 상한을 지정할 수 있습니다. 동시 연결, 메모리에 유지하는 문서 수, 디스크 여유 공간에 대한 보호 기준은 별도로 적용됩니다. 재시작할 때는 같은 버전에서 터미널에 안내된 `--resume` 명령을 사용합니다. [공동편집 운영 안내](development/link-workspace/README.md)

## 다른 앱에 연결

같은 릴리스의 Host SDK와 SDK용 런타임을 준비합니다. 앱 프로젝트 폴더에 SDK 파일을 놓고 설치와 계약 검사를 실행하세요.

```bash
npm install --offline --ignore-scripts ./onedit-ai-host-sdk-2.1.0.tgz
node node_modules/onedit-ai-host-sdk/tests/contract.test.mjs
```

Host API 1.0과 전송 규약 2를 유지하며 기본 메서드 20개, 선택 메서드 6개, 표준 이벤트 8개를 제공합니다. 호스트 앱이 인증·권한·사용자 승인·정식 저장을 담당합니다.

`openDocument`로 승인된 파일을 열고 `exportDocument`로 HWPX를 받습니다. 실제 저장 후에만 `acknowledgeSave`를 호출합니다. 다운로드만 했거나 저장이 실패하면 지원 여부를 확인한 뒤 `releaseExport`로 내보내기 핸들을 해제합니다.

- **문서 생성과 수정** — Markdown이나 DocumentSpec으로 만든 초안 또는 선택 영역 수정안을 미리 보고 사용자 승인 후 반영합니다. 공공보고서 Markdown 생성 시 `reportMode: "public-report-v1"`과 `fitPage: "uniform-line-spacing"`을 함께 지정하면 `layout.pageFit`에서 한 쪽 맞춤 결과를 확인할 수 있습니다.
- **선택 기능** — `getCapabilities().notes`에서 지원 여부를 확인하세요. 문서 이름 지정, 저장본과 현재 내용 비교, 선택 영역의 질문·수정 가능 여부 조회, 혼합 서식 문단에서 중복되지 않는 동일 서식 구절 지정 등을 지원합니다.
- **공동편집 연동** — 호스트 전용 방을 만들 때 관리자 종료 방식과 복구 기준본 사용을 선택할 수 있습니다. 명시적 종료를 선택해도 참여자별 권한은 만료되며 재참여 시 다시 확인합니다. [공동편집 임베드 계약](development/link-workspace/EMBED.md)
- **문서 취합** — 신뢰할 수 있는 로컬 프로그램에서 여러 HWPX를 이어 붙이는 [개발자용 예제](development/append-checked-hwpx.mjs)를 제공합니다.

[SDK 빠른 시작](sdk/QUICKSTART.md) · [외부 앱 연결](sdk/EXTERNAL-HOST.md) · [API 레퍼런스](sdk/API_REFERENCE.md)

## 소스 빌드

실행 패키지와 같은 릴리스의 소스 압축 파일을 풀거나 해당 Git 태그를 체크아웃합니다. 소스 폴더에서 아래 명령을 실행합니다. `../onedit-runtime`은 실행 패키지를 푼 폴더로, 그 안에 `start-ai-editor.mjs`가 있어야 합니다.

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
