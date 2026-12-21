# 온편집 (Onedit)

브라우저에서 **HWP·HWPX 문서를 열고 편집한 결과를 HWPX로 저장**할 수 있는 한글 문서 편집기입니다. 독립 편집기와 다른 앱에 편집 화면을 연결하는 JavaScript·TypeScript Host SDK를 제공합니다.

[온라인 편집기](https://edit.govpress.cloud/) · [최신 버전 다운로드](https://github.com/wavelen-jw/onedit/releases/latest) · [패치노트](CHANGELOG.md) · [Host SDK](sdk/QUICKSTART.md)

## 주요 기능

- **문서 편집** — 본문과 표 셀 편집, 글자·문단 서식, 찾기·바꾸기, 실행 취소·다시 실행
- **모바일 편집** — 두 번 탭 또는 길게 눌러 단어 선택, 선택 손잡이로 범위 확장, 본문·선택·표에 맞춘 하단 편집 도구
- **표 테두리** — 색·굵기·실선·파선·점선 설정. ‘하나의 셀처럼 적용’에서 ‘바깥 전체’를 선택하면 안쪽 선을 유지하며 바깥 네 방향을 설정할 수 있습니다.
- **작성과 저장** — Markdown 가져오기와 GFM 클립보드 붙여넣기, HWPX 저장, 파일 메뉴의 ‘HWPX로 내보내기’

- **작업 복구** — 브라우저에 보관한 미저장 작업을 다시 열 수 있습니다.

## 2.0.0

- 일반 편집에서 저장하지 않은 초안으로 공동편집을 시작할 수 있습니다. 소유자가 공유를 종료하면 동료의 수정까지 반영된 문서로 일반 편집을 이어갑니다. 실행 취소 기록은 전환 시 새로 시작하며 기기에 저장하려면 별도로 저장해야 합니다.
- 공동편집 중 연결이 끊겼을 때 입력 복구와 재접속 처리를 개선했습니다. 종료 직전에 다른 참여자의 수정이 반영되면 최신 내용을 확인한 뒤 종료를 다시 시도하세요.
- 공동편집 서버의 작업자와 자원 관리, 임베드 편집기의 복구 안내를 개선했습니다. Host API 1.0과 wire 2를 유지합니다.

## 1.8.0

- 초대 링크로 최대 10명이 본문과 표를 함께 편집할 수 있습니다. 같은 셀에 동시에 입력하거나 각자의 작업을 실행 취소하고 다시 실행할 수 있습니다.
- 표의 여러 행과 열을 연속으로 수정하고 새로 만든 셀에 내용을 입력할 수 있습니다. 보호된 셀과 지원하지 않는 구조는 변경 대상에서 제외합니다.
- 탭으로 구분한 표 붙여넣기와 여러 구역이 있는 HWPX 취합을 개선했습니다.
- Host SDK는 기존 API 1.0과 wire 2를 유지합니다. 공동편집 서버에 연결된 편집기의 기능 목록을 확인한 뒤 선택 영역 수정과 승인을 진행하세요.

일반 브라우저 실행본은 개인 편집용입니다. 공동편집은 별도 `onedit-link-workspace.tar.gz`를 새 폴더에 풀어 Node.js 22.23.1에서 `node start-workspace.mjs --new`로 시작하세요. 소유자 주소는 비공개로 보관하고 참여자에게는 편집기의 **공유 링크**만 전달하세요. 다른 컴퓨터에서 연결하려면 전용 HTTPS 주소와 WebSocket 중계가 필요합니다. 기존 방은 생성한 버전에서 마무리하세요.

## v1.7.0

보고서가 한 쪽을 조금 넘을 때 **쪽 → 한 쪽 맞춤(줄 간격만)…** 항목을 선택하세요. 현재 문서와 조정 결과를 나란히 확인한 뒤 적용할 수 있습니다.

- 본문 전체에 같은 줄 간격을 적용합니다. 130% 이상에서 한 쪽에 들어가는 가장 큰 정수 비율을 찾습니다. 글자 크기와 자간, 문단 위아래 간격, 용지 여백, 원문은 그대로 유지합니다.
- 이미 한 쪽인 문서는 그대로 둡니다. 직접 넣은 쪽 나눔, 혼합·고정 줄 간격, 표 등 복합 구조가 있거나 하한에서도 넘치면 원본을 유지하고 이유를 표시합니다. 적용한 변경은 한 번에 실행 취소하거나 다시 실행할 수 있습니다.
- 여러 HWPX 문서를 새 쪽에서 이어 붙일 때 뒤 문서의 첫 쪽에 다음 쪽 문단이 당겨지는 문제를 수정했습니다.
- `/` 메뉴의 **3×3 표 바로 삽입**은 즉시 표를 넣습니다. 행·열 수를 직접 지정하려면 **표 → 표 만들기**를 사용하세요.
- Host SDK는 공공보고서 생성 시 `fitPage: "uniform-line-spacing"`을 선택적으로 지원합니다. `layout.pageFit`에서 조정 전후의 쪽 수와 줄 간격, 적용 가능 여부를 확인합니다. Host API 1.0과 wire 2를 유지합니다.

## v1.6.0

온편집 1.6.0에서는 문서를 전환하고 표나 그림을 복사한 뒤 저장할 때 원래 배치를 더 안정적으로 유지합니다.

- 문서 전체가 표 하나인 경우에도 Ctrl+A로 선택해 다른 문서에 복사할 수 있습니다. 중첩 표와 병합 셀을 붙여넣고 다시 열 때의 배치를 개선했습니다.
- Markdown 인용문의 강조와 줄바꿈을 유지합니다. 본문이 두세 줄이고 끝 줄이 다섯 글자 이하일 때 자간을 조정해 한 줄을 줄일 수 있는지 확인합니다.
- Host SDK에서 공공보고서의 첫 제목을 번호 없이 작성하고 문단별 조판 줄 수를 확인할 수 있습니다. 수정한 보고서의 미리보기를 교체할 수 있습니다.
- HWPX를 열 때 비내장 대체 글꼴의 빈 참조를 처리합니다. PNG와 JPEG의 표기가 뒤바뀐 내장 그림은 실제 형식을 검사하고 사본 저장 시 압축 데이터를 보존합니다.
- 그림 한 장 400만 화소, 미리보기 포함 합계 800만 화소 한도를 유지합니다. SDK에서 한도 초과와 손상을 구분해 안내합니다.

Host API 1.0과 wire 2를 유지합니다. 임베딩할 때는 같은 릴리스의 SDK와 편집기 런타임을 함께 사용하세요.

## v1.5.0

온편집과 Host SDK를 같은 버전으로 제공합니다. 기존 Host API 1.0 기본 20개 메서드와 wire 2를 유지합니다.

- `targets-v1`에서 `listTargets`와 `pinTarget`으로 본문 또는 표 셀의 문단 하나를 지정합니다. 기존 미리보기와 승인 절차를 사용합니다.
- `release-export-v1`에서 `releaseExport`로 다운로드하거나 저장에 실패한 내보내기 핸들을 해제합니다. 저장 여부와 다른 핸들은 유지합니다.
- 임베드 화면 상단에 연결한 문서명과 변경 상태를 표시합니다.

## v1.4.0

여러 셀의 크기 조절, 중첩 표와 그림 배치, 실행 취소 후 커서 복원, 한영 단축키를 개선했습니다.

## 로컬 실행

[최신 릴리스](https://github.com/wavelen-jw/onedit/releases/latest)에서 `onedit-browser-runtime.tar.gz`와 `SHA256SUMS`를 내려받으세요. Node.js 22 이상이 필요합니다.

```bash
sha256sum --check --ignore-missing SHA256SUMS
mkdir -p onedit-runtime
tar -xzf onedit-browser-runtime.tar.gz -C onedit-runtime
cd onedit-runtime
node start-ai-editor.mjs 4173
```

브라우저에서 [http://127.0.0.1:4173/](http://127.0.0.1:4173/)을 엽니다. 독립 편집기는 별도의 AI 서버 없이 실행됩니다.

## 다른 앱에 연결

[같은 릴리스의 Host SDK](https://github.com/wavelen-jw/onedit/releases/download/v2.0.0/onedit-ai-host-sdk-2.0.0.tgz)를 설치합니다.

```bash
npm install --ignore-scripts ./onedit-ai-host-sdk-2.0.0.tgz
```

승인된 파일 열기를 사용하는 SDK 예제는 같은 릴리스의 `onedit-sdk-editor-runtime.tar.gz`로 실행합니다. 독립 편집에는 `onedit-browser-runtime.tar.gz`를 사용합니다.

Host가 iframe의 온편집과 연결해 승인된 파일을 `openDocument`로 열고 `exportDocument({ format: "hwpx" })`로 편집 결과를 받습니다. Host가 사용자 인증, 열기·수정 승인과 저장을 담당합니다. SDK v1은 20개 메서드와 8개 이벤트를 제공합니다. [연동 예제](sdk/EXTERNAL-HOST.md) · [API 레퍼런스](sdk/API_REFERENCE.md)

## AI 데모

[온라인 AI 데모](https://edit.govpress.cloud/ai/)에서는 초대 코드를 입력하기 전에도 편집기를 쓸 수 있습니다. 코드 확인 후 AI 보고서 작성과 선택 문장 수정을 사용할 수 있습니다. 생성한 보고서는 적용 내용을 확인하고 문서에 넣습니다. 외부 앱에서 AI 보고서 작성이나 선택 문장 재작성을 제공하려면 해당 앱의 모델 API와 인증 서버를 연결해야 합니다.

## 소스 빌드

브라우저 자산을 재현하려면 실행 패키지와 일치하는 릴리스 소스를 사용하세요. v2.0.0은 라이선스 변경 전의 패키지 정보와 글꼴 고지까지 검사하므로 [v2.0.0 태그](https://github.com/wavelen-jw/onedit/tree/v2.0.0)의 소스에서 아래 명령을 실행합니다.

```bash
npm ci --ignore-scripts --no-audit --no-fund
node scripts/replay-public-release.mjs ../onedit-runtime
npm --prefix sdk run build
npm --prefix sdk run verify:release
npm --prefix sdk test
```

[빌드 가이드](BUILDING-PUBLIC.md) · [Core 출처](CORE-BUILD-PROVENANCE.md)

## 라이선스와 공개 범위

이 이용허락서가 포함된 판본의 자체 개발 부분에는 [Onedit Source Available License 1.0](LICENSE)을 적용합니다. [Host SDK](sdk/LICENSE)도 같은 조건을 따릅니다.

| 이용자 | 허용 범위 |
|---|---|
| 누구나 | 공개 코드 열람·분석, GitHub 약관에 따른 포크 |
| 개인 | 비영리 학습·연구 목적의 시험용 복제·수정·실행 |
| 대한민국 중앙행정기관·지방자치단체·지정 공공기관 | 제공받은 버전의 영구 무상 사용, 자체 수정, 기관 간 공유 및 공동 운영 |
| 위탁사업자 | 계약기간 중 해당 기관을 위한 유상 구축·운영·유지보수 |
| 민간기업 | 자체 업무 사용, 제품 탑재, 서비스 제공 및 재판매에는 사전 서면 허락 필요 |

이미 MIT로 제공한 코드에는 기존 권리가 유지됩니다. [v2.0.0](https://github.com/wavelen-jw/onedit/tree/v2.0.0)의 MIT 적용 부분과 이 판본에 포함된 기존 MIT 코드는 라이선스 부록을 참고하세요.

온편집 Core는 MIT 조건의 [RHWP](https://github.com/edwardkim/rhwp)를 기반으로 합니다. 자체 변경한 Rust 소스와 패치 이력은 비공개로 유지하고 WASM과 바인딩을 제공합니다. 글꼴과 라이브러리에는 개별 조건이 적용됩니다. [Core 고지](THIRD_PARTY_CORE_NOTICE.md) · [제3자 고지](THIRD_PARTY_NOTICES.md)
