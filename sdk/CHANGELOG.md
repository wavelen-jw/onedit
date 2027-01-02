# Onedit Host SDK changelog

## 2.3.3

- 그림 표시와 모바일 도구 모음을 개선한 런타임과 함께 제공합니다. 기존 Host 계약을 유지합니다.

## 2.3.0

- HWPX 구역 수 처리와 파일별 오류 안내를 개선했습니다. 기존 Host 계약을 유지합니다.

## 2.2.27

- 구조화된 표의 가로 정렬 옵션을 지원합니다.

## 2.2.22

- 개인 편집에서 mixed-paragraph-edit-v1 및 cell-question-v1 기능을 지원합니다.

## 2.2.18

- 내보내기 시 첫 쪽 상단 미리보기와 개인 임베드 표시 옵션을 지원합니다.

## 2.2.5

- 각주와 꼬리말 간격 및 표·문단 편집을 개선했습니다. Host 1.0과 wire 2를 유지합니다.

## 2.2.2

- 메모 인용 범위·작성 시각과 문자표 표시를 개선했습니다. Host 1.0과 wire 2를 유지합니다.

## 2.2.0

- 각주·미주 편집과 메뉴를 개선한 런타임을 제공합니다. Host 1.0과 wire 2를 유지합니다.

## 2.1.23

- 공동편집의 첫 접속과 HTTPS 전송을 개선하고 방별 입력 반영 간격을 조절합니다. Host 1.0과 wire 2의 공개 메서드와 승인 계약을 유지합니다. 연결 설정은 공동편집 서버에 포함된 EMBED.md를 참조하세요.

## 2.1.20

- 임베드에서 문서 전환, 공동편집 입장 및 선택 영역 검증을 개선했습니다. Host 1.0과 wire 2의 공개 메서드 및 권한은 유지합니다.

## 2.1.19

- HWPX 본문 그림의 표시와 원본 보존 경로를 분리하고 문서 열기와 파일 드롭의 호스트 책임을 명시했습니다. 기존 요청 형식과 권한은 유지합니다.

## 2.1.14

- 새 문서 조판과 HWPX 재열기의 쪽 나눔을 일치시켰습니다. 간단한 LaTeX 기호 변환과 inline-latex-symbols-v1을 지원합니다.

## 2.1.12

- 공동편집 연결 시 입장 확인 단계와 문서 준비 단계에 서로 다른 제한 시간을 적용합니다. 기존 `OneditHostClient.connect`와 Host 1.0, wire 2를 유지합니다.
- 설치 글꼴 접근과 클립보드 권한 거절 시 동작은 [호스트 연동 안내](EXTERNAL-HOST.md)를 참고하세요.

## 2.1.1

- 일반 `getState({})` 응답의 바인딩이 인가받은 판본과 일치하도록 런타임을 수정했습니다. 같은 작업본에서 편집 판본만 변경되면 한 번 재확인합니다. 재확인 중 다시 편집되거나 문서·인스턴스·작업본·저장본이 바뀌면 `STALE_DOCUMENT`를 반환합니다.
- Host API 1.0과 wire 2를 유지합니다. 요청·응답 스키마와 권한 범위는 그대로입니다. 이번 수정은 편집기 런타임을 업데이트해야 적용됩니다.

## 2.1.0

- Host 1.0과 wire 2를 유지합니다. 연결된 편집기의 기능 목록에서 `document-name-v1`, `saved-match-v1`, `selection-status-v1`, `exact-text-target-v1` 지원 여부를 확인한 뒤 사용하세요.
- 공동편집에서 권한이 바뀌면 전송을 중지하고 대기 중인 본인 입력을 백업할 수 있습니다. [공동편집 계약](../development/link-workspace/EMBED.md)에서 방의 수명과 복구 절차를 확인하세요.

## 2.0.19

개인·공동편집과 임베드에서 HWPX의 표준 매크로 파일 쌍을 실행하거나 수정하지 않고 보존합니다. 본문을 편집해 저장할 때 매크로가 달라지면 저장을 중단합니다. 공유·다운로드한 파일의 매크로는 다른 프로그램에서 실행될 수 있습니다. 바이너리 HWP 정책은 유지합니다.

## 2.0.17

기존 연결과 승인 계약을 유지하며 메모 조회·선택·편집, 인쇄 및 호스트 파일 선택 창 연계를 선택적으로 지원합니다.

## 1.8.0

- 초대 링크로 최대 10명이 본문과 표를 함께 편집할 수 있습니다. 같은 셀에 동시에 입력하거나 각자의 작업을 실행 취소하고 다시 실행할 수 있습니다.
- 표의 여러 행과 열을 연속으로 수정하고 새로 만든 셀에 내용을 입력할 수 있습니다. 보호된 셀과 지원하지 않는 구조는 변경 대상에서 제외합니다.
- 탭으로 구분한 표 붙여넣기와 여러 구역이 있는 HWPX 취합을 개선했습니다.
- Host SDK는 기존 API 1.0과 wire 2를 유지합니다. 공동편집 서버에 연결된 편집기의 기능 목록을 확인한 뒤 선택 영역 수정과 승인을 진행하세요.

일반 브라우저 실행본은 개인 편집용입니다. 공동편집은 별도 `onedit-link-workspace.tar.gz`를 새 폴더에 풀어 Node.js 22.23.1에서 `node start-workspace.mjs --new`로 시작하세요. 소유자 주소는 비공개로 보관하고 참여자에게는 편집기의 **공유 링크**만 전달하세요. 다른 컴퓨터에서 연결하려면 전용 HTTPS 주소와 WebSocket 중계가 필요합니다. 기존 방은 생성한 버전에서 마무리하세요.

## 1.7.0

- 공공보고서 Markdown의 `prepareDocument`에서 `fitPage: "uniform-line-spacing"`을 지원합니다. 사용 전 요청 스키마와 `getCapabilities().notes`의 `fit-one-page-v1`을 확인하세요.
- `layout.pageFit`으로 후보의 쪽 수와 줄 간격, 조정 여부와 사유를 제공합니다. 미리보기와 저장·재열기 결과를 대조합니다.
- 전체 레이아웃과 후보 바이트를 기존 승인 지문에 결속합니다. Host 1.0, wire 2, 기존 23개 메서드와 권한을 유지합니다.

## 1.6.0

온편집 1.6.0에서는 문서를 전환하고 표나 그림을 복사한 뒤 저장할 때 원래 배치를 더 안정적으로 유지합니다.

- 문서 전체가 표 하나인 경우에도 Ctrl+A로 선택해 다른 문서에 복사할 수 있습니다. 중첩 표와 병합 셀을 붙여넣고 다시 열 때의 배치를 개선했습니다.
- Markdown 인용문의 강조와 줄바꿈을 유지합니다. 본문이 두세 줄이고 끝 줄이 다섯 글자 이하일 때 자간을 조정해 한 줄을 줄일 수 있는지 확인합니다.
- Host SDK에서 공공보고서의 첫 제목을 번호 없이 작성하고 문단별 조판 줄 수를 확인할 수 있습니다. 수정한 보고서의 미리보기를 교체할 수 있습니다.
- HWPX를 열 때 비내장 대체 글꼴의 빈 참조를 처리합니다. PNG와 JPEG의 표기가 뒤바뀐 내장 그림은 실제 형식을 검사하고 사본 저장 시 압축 데이터를 보존합니다.
- 그림 한 장 400만 화소, 미리보기 포함 합계 800만 화소 한도를 유지합니다. SDK에서 한도 초과와 손상을 구분해 안내합니다.

Host API 1.0과 wire 2를 유지합니다. 임베딩할 때는 같은 릴리스의 SDK와 편집기 런타임을 함께 사용하세요.

## 1.5.0

온편집과 Host SDK를 같은 버전으로 제공합니다. 기존 Host API 1.0 기본 20개 메서드와 wire 2를 유지합니다.

- `targets-v1`에서 `listTargets`와 `pinTarget`으로 본문 또는 표 셀의 문단 하나를 지정합니다. 기존 미리보기와 승인 절차를 사용합니다.
- `release-export-v1`에서 `releaseExport`로 다운로드하거나 저장에 실패한 내보내기 핸들을 해제합니다. 저장 여부와 다른 핸들은 유지합니다.
- 임베드 화면 상단에 연결한 문서명과 변경 상태를 표시합니다.

## 1.4.0

- 1.4.0 편집기와 함께 사용합니다. 공개 Host API 1.0 계약은 유지합니다.

## 1.3.3

- 1.3.3 편집기 실행 패키지와 함께 사용합니다.

## 1.3.2

- 1.3.2 편집기 실행 패키지와 함께 사용합니다. SDK v1 계약은 동일합니다.

## 1.3.1

- 1.3.1 편집기 실행 패키지와 함께 사용합니다. SDK v1 계약은 동일합니다.

## 1.3.0

- 1.3.0 편집기 실행 패키지와 함께 사용합니다. SDK v1 계약은 동일합니다.

## 1.2.2

- 1.2.2 편집기 실행 패키지와 함께 사용합니다. SDK 계약은 동일합니다.

## 1.2.1

- 1.2.1 편집기 실행 패키지와 함께 사용합니다. SDK 계약은 동일합니다.

## 1.2.0

- 1.2.0 실행 패키지에서 임베딩 예제를 실행할 수 있습니다. 공개 메서드 20개와 이벤트 8개, 전송 버전은 유지됩니다.

## 1.1.0

- Provide the checked-open SDK sample runtime as a companion archive. The 20 methods, eight events and wire version are retained.

## 1.0.0-rc7

- Update the sample runtime inventory for the RC7 notices. The 20 methods, eight events and wire version are unchanged.

## 1.0.0-rc6

- Pair with the RC6 browser runtime and wider bounded GFM preparation. The 20 methods, eight events and wire version are retained.

## 1.0.0-rc4

## v1.0.0-rc5

- Update the paired browser editor and Core. The Host SDK protocol and client API are unchanged.

- Checked HWPX opening with the supplied browser runtime.
- Continuous multi-paragraph selections in the body or one top-level cell, including merged cells, with preview and one Undo/Redo per apply.
- The existing 20 methods, 8 events and transport remain compatible.

## 1.0.0-rc3

- Metadata and sample runtime updated for the RC3 editor. The SDK methods, events, and compiled API implementation are unchanged.

## 1.0.0-rc2

- Onedit package identity, client, protocol and application contract.
- 20 methods, eight events, JSON Schemas, explicit file-open approvals and save acknowledgments.
- TypeScript source, a local sample and synthetic contract fixtures. The separately supplied browser runtime is required for sample editor execution.
