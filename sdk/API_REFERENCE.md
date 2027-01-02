# 온편집 외부 Host API 1.0

패키지 버전은 `2.2.27`이며 wire 버전은 `onedit-host / 2 / 1.0`입니다. 설치용 SDK의 `METADATA.json`에 정확한 온편집·WASM과 빌드 지문이 있습니다.

- ESM: `import { OneditHostClient, openApprovalDigest } from 'onedit-ai-host-sdk'`. 설치용 SDK의 `dist/index.d.ts`에서 `Input`, `Output`, `Binding`, `Snapshot`, `Prepared`, `Proposal` 등을 제공합니다. `createFromChat`과 `revisePinnedSelection`은 SDK 편의 함수입니다.
- JSON Schema 2020-12: [요청](schema/request.schema.json), [응답·이벤트](schema/response.schema.json), [scope·오류·한도](schema/surface.json). `x-transferable`은 구조화 복제의 `ArrayBuffer`를 뜻합니다. 파일 길이·SHA·네이티브 검사와 승인은 스키마 외에 실제 코드에서 확인합니다.


## 선택 기능과 판본 확인

먼저 `getCapabilities().notes`에 아래 항목이 있는지 확인합니다. 미지원 키트에 추가 필드를 보내지 않습니다. 기존 호출에는 결과 필드도 추가되지 않습니다.

- 개인 편집의 `document-name-v1`은 `prepareDocument`에 `fileName`을 선택적으로 받습니다. 경로 없는 .hwpx 이름을 사용합니다. 반환된 이름은 사용자에게 검토할 후보와 함께 보여 줍니다. 이름을 바꾸려면 다시 준비하고 승인합니다. 최초 저장 등에서 `acknowledgeSave`에 서버가 확정한 `fileName`을 포함하면 인가 서버도 `receipt.fileName`을 저장 기록과 대조해야 합니다. 오래된 판본에 새 이름을 적용하지 않습니다. `source.fileName`은 열었던 원본의 기록입니다.
- 개인 편집의 `saved-match-v1`은 read와 save 권한이 모두 필요합니다. 호스트 서버에서 현재 문서·작업본의 최신 정식 저장본을 확인한 경우에만 `getState({compareSaved:{binding,exportId,hostVersion,sha256}})`을 요청합니다. binding과 exportId는 현재 내보내기에서, hostVersion과 sha256은 서버의 최신 정식 저장본에서 가져옵니다. 인가 서버에는 `getState`의 binding과 comparison이 전달됩니다. HWPX 열기 또는 승인된 실제 저장을 기준으로 전체 파일의 SHA-256이 일치한 경우에만 matchesSaved가 true입니다. 임시본이나 복구본을 정식 저장본으로 간주하지 마세요. 판본 변경이나 불확실한 결과는 즉시 `getState({compareSaved:{binding,clear:true}})`로 표시를 해제합니다. 비교 후 내보내기 핸들은 releaseExport로 반환합니다. 실제 dirty, 이탈 보호, Undo, 저장 영수증은 바뀌지 않습니다.
- 개인·공동의 `selection-status-v1`은 `getState({selectionStatus:true})`로 현재 binding, selectionRevision과 함께 selectionStatus의 canAsk, canEdit, askReason, editReason을 반환합니다. 사유는 SDK SelectionReason을 참조하세요. 상태 이벤트에는 선택 원문을 싣지 않습니다. 선택, 조합, 동기화나 판본이 바뀌면 앞선 응답을 폐기하고 다시 조회합니다. 질문용 `captureSelection({selectionRevision,purpose:'question'})`은 수정 제안이나 블록 누적에 사용할 수 없습니다. 수정용은 purpose를 생략합니다. 둘 다 조회한 binding을 사용하고 readSelection 시 재확인하며 전송 확인과 변경안 승인을 생략하지 않습니다. 여러 문단이나 셀의 지원 여부는 실제 선택 구조와 편집 환경에 따릅니다. 조판 및 제안의 최종 판정은 previewEdits와 applyProposal에서 이뤄집니다.
## 연결과 상태

`onedit-host` / `transportVersion: 2` / `apiVersion: '1.0'`의 명시적 opt-in입니다. 구성된 편집기 HTML의 `meta[name=onedit-host-origins]`와 CSP `frame-ancestors`에 정확한 부모 origin을 설정해야 합니다. 즉시 부모만 연결할 수 있고, 세션은 하나의 `MessagePort`에 결속됩니다. `targetOrigin: '*'`는 사용하지 않습니다. `checkedOpen: true`를 요청해도 검증된 네이티브 검사기가 없거나 `lifecycle` 권한이 없으면 열기는 광고되지 않습니다. 두 구세대/신세대 opt-in을 한 HTML에 동시에 설정하면 닫힙니다. 기존 `onedit-ai/1.0` 및 legacy embed는 이 계약과 별개입니다.

Binding은 `documentId, documentInstanceId, workingCopyId, mutationRevision, hostVersion`입니다. 같은 파일을 다시 열어도 instance가 달라집니다. 문서가 바뀌면 이전 선택, 초안, 승인을 다시 사용하지 않습니다. `hostVersion`은 Host가 제공하는 별도 버전입니다. 생성 확정, 선택 수정 적용, 파일 열기에는 안정적인 `operationId`가 필요합니다. 연결 이후의 이벤트는 sequence가 있는 메타데이터이며 문서 원문·프롬프트를 담지 않습니다. 누락 신호 `resync-required`를 받으면 `getState`로 다시 확인합니다. iframe의 `load`만으로 API 준비가 보장되지 않습니다. 샘플은 편집기가 표시된 뒤 명시적으로 연결합니다. `ready`는 연결 후 이벤트입니다.

일반 `getState({})`는 인가한 Binding과 일치하는 상태를 반환합니다. 인가 대기 중 같은 문서·인스턴스·작업본·저장본의 `mutationRevision`만 바뀌면 최신 판본으로 한 번 더 인가합니다. 재확인 중 판본이 다시 바뀌거나 문서·인스턴스·작업본·저장본이 바뀌면 `STALE_DOCUMENT`를 반환합니다. 입력이 안정되면 상태를 새로 조회하세요. 인가 거절은 재시도하지 않습니다. 반환 이후에도 편집이 가능하므로 후속 작업에는 기존 Binding 검사가 적용됩니다.

## 기본 20개와 선택 확장 6개

기존 세션의 메서드와 권한은 유지합니다. DTO에서 생략하지 않은 메서드는 현재 Binding을 옵션으로 받습니다.

| 메서드 | 권한 | 요청 → 응답 | 범위 |
| --- | --- | --- | --- |
| `getCapabilities` | read | `{}` → `Capabilities` | 현재 연결의 메서드, 형식, 한도, 선택 범위. 실제 권한/지원 여부는 메서드 목록과 상태를 함께 확인. |
| `listMemos` | memo-v1 + read | `{start:0}` | 현재 판본의 메모 조회 |
| `selectMemo` | memo-v1 + read | `{id}` | 인용 위치로 이동 |
| `editMemo` | memo-v1 + edit | `{action,...}` | 메모 생성·수정·삭제 |
| `listTargets` | targets-v1 + read + edit | `{kind:"body" 또는 "cell",start,count,includeCellInfo?,exactText?}` → `{binding,entries,expiresAt,more}` | 1부터 시작, 1~8문단. 제목도 본문 순서로 조회. 기본 조회에서 미지원 항목은 원문과 ID 미제공. |
| `pinTarget` | targets-v1 + read + edit | `{id, includeCellInfo?}` → `Snapshot` | 마지막 조회의 지원 문단 또는 정확한 구절 하나. 세션·Binding 변경 또는 만료 시 재조회. 같은 문구가 여럿이면 사용자 확인 없이 자동 지정 금지. |
| `getState` | read | `{}` → `State` | 현재 Binding, selection revision, readonly/dirty, Undo/Redo, 열기 형식. |
| `openDocument` | lifecycle (+edit for edit scope) | `FileTransfer + OpenMetadata + OpenApproval` → `{state,displayRefreshed}` | 검사기가 연결된 opt-in. HWP5/HWPX 일부, `edit`/명시 `readonly`. 새 작업본만, 미저장 덮어쓰기 금지. |
| `getLayoutReport` | read | `{}` → `Layout` | 현재 쪽 수. 일반 조회의 `overflow:null`은 미확인, 글꼴 경고는 네이티브 한/글 일치 증명이 아님. |
| `listTemplates` | read | `{}` → `{templates}` | `public-report` v1. |
| `getStyleCatalog` | read | `{templateId,templateVersion}` → `{templateId,templateVersion,styles}` | title/subtitle/body/bullet/table. |
| `prepareDocument` | lifecycle | `{markdown \| spec,destination,replaceDirty?}` → `Prepared` | 분리 문서, blocks·layout·warnings·bytesHash·만료·previewDigest. 현재 편집기 무변경. |
| `commitPreparedDocument` | lifecycle | `{candidateId,approval}` → `{state,displayRefreshed}` | 정확한 미리보기 승인. 미저장 작업본 교체는 `replaceDirty:true`를 검토·승인한 해당 초안만. |
| `captureSelection` | read | `{}` → `Snapshot` | 실제 선택 고정. 한 본문 영역 또는 최상위 셀(병합 포함) 안의 연속 문단. 선택된 문자 서식은 동일해야 함. |
| `readSelection` | read | `{snapshotId,context?}` → `ReadSelection` | 정확한 원문·opaque segmentKey·최소 서식. 문맥 기본 없음, 요청 시 앞뒤 각 500 code point 이내. |
| `previewEdits` | edit | `{snapshotId,targetId,replacement}` → `Proposal` | 분리 조판; before/after, layout, target/source/format 증거와 digest. 라이브 변경 없음. |
| `applyProposal` | edit | `{proposalId,approval}` → `{applied,state,displayRefreshed}` | 검토했던 결과만 적용. 새 위치나 수정문을 받지 않음. 실제 변경 한 건당 Undo 한 번. |
| `discardProposal` | edit | `{proposalId}` → `{discarded}` | 현재 제안 폐기. |
| `releaseSnapshot` | read | `{snapshotId}` → `{released}` | 현재 선택 핸들 해제. |
| `getOperation` | read | `{operationId}` → `Operation` | 같은 세션에서 진행/확정/실패/취소와 원래 receipt 조회. |
| `cancelOperation` | edit | `{operationId}` → `Operation` | 확정 전만 취소. 이미 적용됐으면 `ALREADY_COMMITTED`와 receipt. 실행 중 동기 네이티브 작업의 강제 중단 API는 아님. |
| `undo` | edit | `{operationId?}` → `{changed,state,displayRefreshed}` | 현재 History의 Undo. 작업 지정 시 최신 작업이 아니면 거부. |
| `redo` | edit | `{}` → `{changed,state,displayRefreshed}` | 현재 History의 Redo. |
| `exportDocument` | save | `{format:'hwpx'}` → `Export` | 검사된 ArrayBuffer, byteLength, SHA-256, exportId, exportRevision. 다운로드는 dirty를 지우지 않음. |
| `releaseExport` | release-export-v1 + save | `{exportId}` → `{released:boolean}` | 현재 Binding 사용. 다운로드 전용 또는 저장 실패 확정 시 해당 티켓만 해제. 이미 없으면 false. 서버는 method, exportId, binding과 세션 권한을 확인. 저장 확인과 중복 사용 금지. |
| `acknowledgeSave` | save | `{exportId,sha256,hostVersion,proof}` → `{state,savedRevision,displayRefreshed}` | Host가 별도로 저장한 결과를 온편집에 알리는 선택 기능. 현재 작업본·해시·버전에 묶임. 내려받기만 할 때 호출하지 않음. |

`getCapabilities/getState/listTemplates/getStyleCatalog/getOperation/cancelOperation`에는 Binding 옵션을 보내지 않습니다. Operation receipt는 세션 종료 후 영속 보관되지 않습니다. `OUTCOME_UNKNOWN`이면 같은 세션의 `getOperation`을 확인하고 새 키로 자동 재적용하지 않습니다.

## 지원 범위와 거부

- 생성: Markdown의 제목·본문·인용문·목록·일반 표 및 `DocumentSpec`의 등록 스타일과 검증된 병합 격자. Markdown은 보고서 서식 경고를 검토 화면에 올립니다. 복합 HTML, 외부 자원, 인용문 안의 표·코드 블록 등 이 경로가 받지 않는 구조는 `INVALID_SPEC` 등으로 거부합니다. 병합 격자 **생성**과 기존 병합 셀 **선택 수정**은 다릅니다.
- 선택: 역방향 선택은 정규화합니다. 반개구간 code point 오프셋과 grapheme 경계를 검증하며 원문을 정규화하지 않습니다. 한 본문 영역 또는 같은 최상위 셀(병합 포함)의 연속 문단을 지원합니다. 반환 text의 LF는 기존 문단 경계이며 replacement는 같은 수의 LF로 대응해야 합니다. 최대 64문단, 전체 선택 4,000 code point이며 빈 문단 구간은 거부합니다. 기본적으로 선택 범위의 문자 서식이 같아야 하며 범위 밖 혼합 서식과 각 문단 속성은 보존합니다. 캐럿만, 다중 셀·중첩 표·필드/컨트롤 혼합·선택 안의 혼합 문자 서식·문단 수 변경은 UNSUPPORTED_SELECTION 등으로 거부합니다. 개인 편집에서 notes에 `mixed-paragraph-edit-v1`이 있으면 현재 selectionRevision을 전달해 직접 선택한 단일 문단 안의 혼합 문자 서식도 미리보기에서 서식 경계를 보존할 수 있을 때 수정 가능합니다. `cell-question-v1`은 개인 편집에서 일반 표 셀 블록의 질문만 허용합니다. `captureSelection({purpose:"question",selectionRevision})`의 cellBlock은 1부터 시작하는 row, column과 rowSpan, columnSpan을 행 우선 순으로 담습니다. readSelection의 text를 LF로 나누면 빈 셀을 포함해 항목별로 대응합니다. 최대 64셀, 셀당 한 문단, 구분자 포함 총 4,000자이며 수정에는 새 선택이 필요합니다. snapshot의 start/end는 캡처한 문단들을 LF로 연결한 문자열의 code point 반개구간이며 native 주소가 아닙니다. 문서 변경 후 자동 rebase하지 않습니다. IME 조합 중에는 완료까지 기다립니다.
- 외부 파일: 바이트 길이·해시·실제 서명·요청 형식 일치를 확인하고, HWP5/CFB 또는 HWPX/ZIP 네이티브 검사로 실제 구조와 자원 한도를 확인합니다. 확인된 범위는 기존 공개판의 합성 HWP5 본문과 HWPX 일반/병합 셀 및 해당 거부군입니다. 정상 서명도 전 파일 호환을 뜻하지 않습니다. 암호/배포용·DRM·스크립트·위험한 경로/리소스, 불량 미리보기 등은 해당 검사기가 허용하지 않습니다. `UNSUPPORTED_CAPABILITY`는 기능이 연결되지 않은 상태, `UNSUPPORTED_UNSAFE_FILE`은 검사에서 구조·지원 범위·한도·내용을 승인할 수 없는 상태, `FORMAT_MISMATCH`는 초기 서명과 요청 형식 불일치입니다. `fileName`은 승인에 묶이는 선택 표시 이름이며 경로가 아닙니다. `hwpOverwrite:false`; **HWP 원본을 덮어쓰지 않으며 HWPX만 내보냅니다**. SWP는 지원하지 않습니다.
- 보고서 작성 후보에서 `prepareDocument`는 GFM과 DocumentSpec에 같은 512 KiB UTF-8·16,000 조판 작업 단위 예산을 적용합니다. 작업량에는 블록·문자 서식 조각·표 슬롯이 포함됩니다. GFM 미리보기는 최대 1,200블록, DocumentSpec은 변환 후 최대 1,000블록을 지원합니다. 미리보기 응답은 기존 JSON 바이트·노드 한도도 적용받습니다. 표 하나의 구조와 문서 조판·시간 안전 검사는 별도로 적용됩니다. 자원 한도를 넘으면 원본 문서와 받은 GFM이 유지됩니다. 장문은 호환되는 최신 클라이언트와 편집기를 함께 사용하세요.
- v1 `getCapabilities().limits`는 기존 클라이언트의 wire 검증을 위해 기존 값을 담습니다. JSON 2 MiB, 파일 30 MiB, 선택 4,000 code point, 문맥 각 500자와 기존 스냅샷·제안·승인 만료 규칙은 유지합니다. 보고서 준비 중 조판은 최대 150초이며 1,000블록을 넘는 GFM에만 최대 720초가 적용됩니다. SDK 응답 대기는 위 최대치에 15초를 더한 값입니다.
- 오류는 `code/message/retryable/recovery`. 오류 분기는 한국어 메시지가 아니라 [정본 코드](schema/surface.json) 기준으로 하세요. 충돌(`STALE_DOCUMENT`, `SOURCE_MISMATCH`)은 재선택·검토, 권한·승인(`PERMISSION_DENIED`, `APPROVAL_REQUIRED`, `INVALID_APPROVAL`)은 신뢰된 승인 경로 재확인, `RECOVERY_REQUIRED`는 복구용 사본 안내. 미지원 인자는 wire에서 `INVALID_REQUEST`로 먼저 거부될 수 있습니다(예: `format:'hwp'` 내보내기). 어떠한 거부도 빈 문서로 폴백하지 않습니다.

### 간단한 LaTeX 기호 (2.1.13)

개인 임베드의 `getCapabilities().notes`에 `inline-latex-symbols-v1`이 있으면 `prepareDocument`가 아래 규칙을 자동 적용합니다. Host 1.0 / wire 2 요청 스키마와 승인 방식은 같습니다.

- Markdown 기본 모드와 `public-report-v1`, DocumentSpec의 제목·문단·목록 및 표(`rows`, 병합 `grid.cells`)에서 달러 한 쌍 안의 단일 명령을 문자로 바꿉니다. 예를 들어 `$\downarrow$ 120명`은 `↓ 120명`입니다. 숫자·단위·바깥 공백은 유지합니다.
- 지원 명령은 대소문자를 구분합니다. `rightarrow leftarrow leftrightarrow uparrow downarrow Rightarrow Leftarrow Leftrightarrow`는 각각 → ← ↔ ↑ ↓ ⇒ ⇐ ⇔ 로 변환됩니다. `times div cdot pm mp le leq ge geq ne neq approx infty`는 × ÷ ⋅ ± ∓ ≤ ≤ ≥ ≥ ≠ ≠ ≈ ∞ 로 변환됩니다. 명령에는 역슬래시 하나를 붙입니다.
- 이스케이프한 달러, 인라인 코드, 주소, 이중 달러, 복합·미완성·미지원 수식은 변환하지 않습니다. 기존 Markdown 구조 제한은 유지합니다. 코드 블록, 외부 링크 등 기존 미지원 입력은 계속 거부될 수 있습니다. 문자 표시가 필요한 경우 지원되는 DocumentSpec의 일반 텍스트를 사용하세요.
- 실제 변환 시 `Prepared.warnings`에 `LATEX_SYMBOLS`가 한 번 들어갑니다. 예상 원문과 후보를 비교할 때 지원되는 위치의 위 치환만 허용하고, 그 밖의 차이가 있으면 승인하지 마세요. 경고 자체는 원문 일치의 증거가 아닙니다. 실제 후보의 `blocks`와 `layout`을 검토한 뒤 같은 `candidateId`와 `previewDigest`로 승인합니다. 재생성하면 새 승인이 필요합니다.
- 기존 문서 열기, 선택 수정과 저장에는 이 규칙을 적용하지 않습니다. 공동편집 서버는 같은 버전을 사용하세요. 새 Markdown 붙여넣기는 필요한 경우에만 내부 명령에 `latex:true`를 기록하며 과거 명령은 당시 방식으로 재생합니다.

### GFM 인용문과 짧은 마지막 줄
`getCapabilities().notes`에 `gfm-blockquote-v1`이 있는 런타임에서 일반 Markdown과 `public-report-v1` 모두 기존 호출을 사용합니다.

```ts
const markdown = "> **중요** 확인\n> 다음 줄\n>\n> 두 번째 문단";
const draft = await client.request("prepareDocument", {markdown, destination, replaceDirty:false}, {binding});
```

각 인용 문단은 왼쪽 여백을 둔 편집 가능한 본문 문단입니다. 줄바꿈은 문단 안에 남고 빈 인용 줄은 문단을 나눕니다. 굵기 등 인라인 강조를 유지합니다. `warnings`에 `QUOTE_PRESENTATION`을 포함합니다. 구분선(`RULE_LITERAL`)과 미해석 이름 문자 참조(`ENTITY_LITERAL`)는 문자로 남겨 미리보기와 승인에 포함합니다. HTML·링크·이미지·코드 블록·인용문 안의 표 등은 자동 변환하지 않습니다. 경고는 종류별로 한 번 표시합니다.

본문 자동 줄바꿈은 2~3줄 문단의 마지막 줄이 5자 이하일 때 한 줄 줄어드는 최소 자간 조정(−1%~−10%)을 적용합니다. 인용·코드·강제 줄바꿈에는 적용하지 않습니다. `DocumentSpec`은 기존 동작을 유지합니다.

## 공공보고서 생성 및 미리보기 교체

`getCapabilities().notes`에서 `public-report-v1` 지원을 확인한 후 사용합니다. 첫 `##`는 번호 없는 제목으로 유지합니다. `layout.blockLines`의 index는 blocks의 인덱스입니다. lineCount가 null이면 조판 줄 수를 측정할 수 없습니다. 승인 지문을 확인할 때 layout 전체를 보존합니다.

```ts
const {binding} = await client.request('getState', {});
const draft = await client.request('prepareDocument', {
  markdown, destination, replaceDirty:false, reportMode:'public-report-v1'
}, {binding});
```

`supersede-public-report-v1`도 지원하면 사용자가 내용을 바꾼 뒤 다음 prepareDocument에 `supersedesPreparedId: draft.candidateId`를 넣어 재생성할 수 있습니다. 같은 세션과 문서 상태에서 요청을 순서대로 보내세요. 교체 후에는 새 미리보기에 대한 승인이 필요합니다.

## 한 쪽 맞춤으로 공공보고서 생성하기

온편집 개발 키트는 Host 1.0, wire 2의 기존 메서드·권한·승인 절차를 유지합니다. 편집기에서는 **쪽 → 한 쪽 맞춤(줄 간격만)…** 을 선택합니다. 현재 문서 전체를 사본에서 검토한 후 **적용**해야 편집 이력 한 건이 생깁니다. 미리보기 중 문서가 바뀌면 다시 실행하세요. 일반 저장과 다시 열기는 자동 맞춤을 실행하지 않습니다.

여러 문서를 취합할 때는 첫 장 요약을 별도로 생성하고 그 요약에만 맞춤을 요청하세요. 각 제출본과 이미 합친 문서에는 옵션을 생략합니다. Host는 생성용 Markdown에만 옵션을 지정할 수 있습니다. 기존 작업본을 임베드에서 직접 조정하려면 동일한 편집기 메뉴를 사용하세요.

```ts
import { schemaDocument, type OneditHostClient, type Destination } from 'onedit-ai-host-sdk'

async function prepareSummary(client: OneditHostClient, destination: Destination,
                              markdown: string, supersedesPreparedId?: string) {
  const caps = await client.request('getCapabilities', {})
  const schema = schemaDocument('request').anyOf.find(
    entry => entry.properties?.method?.const === 'prepareDocument')
  const accepts = schema?.properties?.params?.anyOf?.some(
    branch => branch.properties?.fitPage?.const === 'uniform-line-spacing')
  if (!accepts || !caps.notes.includes('public-report-v1') ||
      !caps.notes.includes('fit-one-page-v1')) throw Error('한 쪽 맞춤을 지원하는 SDK와 편집기가 필요합니다.')
  const { binding } = await client.request('getState', {})
  const draft = await client.request('prepareDocument', {
    markdown, destination, replaceDirty: false, reportMode: 'public-report-v1',
    fitPage: 'uniform-line-spacing',
    ...(supersedesPreparedId ? { supersedesPreparedId } : {})
  }, { binding })
  return { binding, draft }
}
```

`fitPage`를 생략하면 기존 동작과 응답을 유지합니다. 옵션을 `spec` 또는 일반 Markdown에 붙이면 요청이 거절됩니다. `layout.pageFit`은 이 옵션을 요청한 준비 응답에서만 제공됩니다. 아래 수치는 결과 형식 예시입니다.

```json
{
  "status": "fitted", "adjusted": true, "reason": null,
  "originalPages": 2, "originalPercent": 160,
  "resultPages": 1, "resultPercent": 157, "minPercent": 130
}
```

| status | reason | 표시 및 처리 |
|---|---|---|
| `unchanged` | `null` | 이미 안전한 한 쪽이므로 원래 서식 유지 |
| `fitted` | `null` | 원래 값보다 작은 정수 중 가장 큰 안전한 한 쪽 후보. 아직 미적용 |
| `unsupported` | `MIXED_SPACING`, `NON_PERCENT`, `COMPLEX_STRUCTURE`, `EXPLICIT_BREAK`, `LAYOUT_UNSAFE` | 혼합 간격, 고정 등 비율 이외 간격, 떠 있는 표·기타 개체·여러 구역·다단, 명시적 쪽·단 나눔, 영역 초과 등으로 원본 유지 |
| `unfit` | `MINIMUM_REACHED`, `LAYOUT_UNSAFE` | 하한에 도달했거나 안전하게 한 쪽에 들어가지 않아 원본 유지 |
| `unstable` | `REOPEN_MISMATCH`, `PRESERVATION_FAILED` | 저장·재열기 배치 또는 내용·서식 보존을 확인할 수 없어 원본 유지 |

한 쪽의 정상 원고는 구조와 무관하게 먼저 그대로 둡니다. 조정 대상은 한 구역·한 단에 있는 일반 본문입니다. 제목, 기호, 강조와 빈 문단도 모두 포함합니다. 하나의 백분율로 표시할 수 없는 경우, 지원하지 않는 구조인 경우 두 비율은 `null`입니다. 자동 하한은 이 개발본의 정책값 130%입니다. 수동 입력 하한과 구분하며 원래 값이 더 작으면 올리지 않습니다. 별도 문단에 글자처럼 배치한 표는 표 문단과 셀 내부를 그대로 둡니다. 일반 본문에 같은 비율을 적용하고 줄 간격 외 속성 및 본문 변경을 검사합니다. 요청별로 새 쪽 나눔을 추가하거나 삭제하지 않습니다. 공공보고서의 기존 생성 규칙은 맞춤 이전에 적용됩니다.

`resultPages`, `resultPercent`, `layout.pageCount`, `blockLines`, `overflow`와 `bytesHash`는 실제 승인 대상에 대응합니다. 맞춤이 불가능하면 보통대로 생성한 원래 보고서가 승인 후보입니다. `overflow`는 쪽 수 초과가 아닌 조판 영역 넘침입니다. 한 쪽이 필수이면 `fitted` 또는 `unchanged`이고 `pageCount === 1 && overflow === false`인지 확인하세요. 다른 상태라면 사유와 원래 쪽 수를 보여주고 전달을 멈추세요. 원문을 수정해 다시 준비할 때 기존 `supersedesPreparedId` 계약을 사용합니다.

검토 화면에 변경 전후 수치와 실제 `draft.blocks` 및 `draft.layout`을 표시하고, 취소 시 commit을 호출하지 않습니다. 승인 시 원래 바인딩과 새 `candidateId`, `previewDigest` 전부를 서버의 기존 생성 승인 증명에 결속합니다. 전체 layout과 실제 후보 바이트 해시가 그 지문에 포함됩니다. 새 미리보기에 이전 승인을 재사용할 수 없습니다. 아래 `approval`은 사용자가 승인한 후 신뢰하는 Host 서버가 발급·검증하는 기존 생성 승인입니다.

```ts
await client.request('commitPreparedDocument', {
  candidateId: draft.candidateId, approval
}, { binding, operationId: crypto.randomUUID() })
```

Host의 새 문서 개방은 기존 문서 전환 정책을 따릅니다. 기존 작업본의 편집기 메뉴 적용은 한 번의 실행 취소와 다시 실행을 지원합니다. 설치형 한/글과 로컬 글꼴 차이는 별도 검증 대상입니다.


## HWPX 내장 그림

Host SDK의 `checked-open-v1`은 HWPX에 내장된 PNG와 JPEG를 실제 형식으로 검사합니다. 두 형식의 확장자와 내용이 다르면 원래 압축 데이터를 유지하면서 사본의 형식 정보를 정정합니다.

| 검사 대상 | 화소 한도 |
|---|---|
| HWPX에 내장된 PNG·JPEG 한 장 | 500만 |
| HWP 그림 한 장 또는 미리보기 한 장 | 400만 |
| 미리보기를 포함한 전체 그림 | 800만 |

HWPX 본문에 내장된 PNG·JPEG를 원래 해상도로 표시할 때 한 변은 최대 12,288픽셀, 그 외에는 최대 4,096픽셀이고 디코더 할당 한도는 32 MiB입니다. 400만 화소가 넘는 그림은 디코딩 결과와 RGBA8 표시 크기 중 큰 값이 2,000만 바이트를 넘거나, 그 값과 압축 원본의 합이 32 MiB를 넘으면 원래 해상도로 표시하지 않습니다.

2.2.27부터 HWPX 본문에 내장된 PNG·JPEG가 표시 한도를 초과하면 원본을 분리해 보관합니다. 제한된 범위에서 축소 표시하며 처리 예산을 초과하거나 디코딩에 실패하면 회색 가위표로 표시합니다. 이 경우 화면·인쇄 결과는 원본과 다를 수 있습니다. HWPX 저장은 원본 그림 바이트를 사용합니다. 사용자가 해당 그림을 삭제하거나 교체한 경우는 제외합니다. 전체 파일·압축 해제·경로·참조·메타데이터·형식 검사는 그대로 적용하며 형식을 확인할 수 없거나 컨테이너가 깨진 자료는 거부할 수 있습니다.

2.2.14부터 검사에 실패한 HWPX의 선택적 PNG 미리보기(`Preview/PrvImage.png`)는 본문과 분리합니다. PNG 형식이 식별되고 정책 및 자원 검사를 통과한 경우에 한해 손상된 미리보기를 버리고 저장 시 안전한 기본 그림을 기록합니다. 본문 그림(`BinData/`)은 별도로 처리합니다. PNG의 구조와 크기를 확인했으나 디코더 초기화에서 실패한 경우에도 대체 표시하며, HWPX 저장 시 원본 바이트를 유지합니다.

2.2.15부터 한/글이 문자 글머리표에 기록하는 선택적 그림 자리의 빈 참조를 독립판·개인 임베드·공동편집에서 동일하게 처리합니다. 문자가 없는 글머리표, 실제 그림의 빈 참조와 누락된 연결은 계속 거부합니다. 화면용으로 대체하거나 축소한 그림 자원은 편집기와 인쇄 전에 안내합니다. 파일의 그림 자원 수는 같은 그림을 재사용한 횟수와 다를 수 있습니다.

열기 실패 시 `UNSUPPORTED_UNSAFE_FILE`과 함께 제공되는 `message`에서 손상과 자원 한도 초과를 구분할 수 있습니다. 독립 편집기에서 사용자가 직접 선택한 HWPX는 별도 검사 기준을 적용합니다.

## exact-text-target-v1

개인 편집에서 사용자가 수정할 원문을 정확히 지정했을 때만 사용한다. SDK와 런타임 모두 이 확장을 지원하고 연결에 `targets-v1`, `read`, `edit` 권한이 있어야 한다. `getCapabilities().notes`에 `exact-text-target-v1`이 없거나 공동편집·이전 SDK이면 기존의 사용자 직접 선택 경로를 사용한다. 읽기 전용 문서는 수정할 수 없다.

`listTargets`의 `exactText`를 생략하면 종전 문단 조회와 응답을 그대로 유지한다. 지정한 경우 다음 규칙을 적용한다.

- `kind`, `start`, `count`는 호스트가 허가한 본문 또는 최상위 셀 문단 창이다. `start`는 1부터, `count`는 1~8이다. `entries`는 이 창에서 찾은 **구절 한 개 또는 빈 배열**이다. `ordinal`은 기존 문단 순번이다. 응답의 `more`는 현재 종류의 다음 문단이 있다는 뜻이다. 다음 허용 창은 `start + count`로 진행한다. 대상을 발견하면 다음 조회 전에 즉시 `pinTarget`으로 고정한다.
- 구절은 1~4,000 유니코드 코드포인트다. 대소문자·공백·정규화 형태를 그대로 대조한다. 공백뿐인 요청, 개행, 제어문자 및 잘못된 유니코드는 거절한다. 위치나 정규식은 받지 않는다. 문단·셀 경계에서 텍스트를 연결하지 않는다.
- 문서 본문과 셀의 다른 문단, 보호된 셀과 중첩 셀 등 편집기가 식별하는 텍스트에서도 중복을 확인한다. 겹치는 출현도 중복이다. 고유성을 증명하지 못하거나 구절 내부 서식이 섞인 경우, 보호·중첩·구조 개체·메모 등 지원 밖의 위치이거나 글자 경계를 쪼갠 경우에는 편집 ID를 발급하지 않는다. 구절 양옆의 다른 서식은 허용한다.
- 기존 인가 요청의 `targetRequest`에 조회 창 및 `exactTextOnly:true`가 들어간다. 구절 원문은 인가 서버에 보내지 않는다. 정책이 이 선택 필드를 거절하면 권한을 우회하지 않는다. `pinTarget` 인가는 기존 ID를 사용한다.
- 예시의 `binding`은 사용자가 요청한 문서나 사본에서 고정한 값이다. `documentId`, `documentInstanceId`, `workingCopyId`, `mutationRevision`, `hostVersion`을 유지한다. 중간에 판본이 바뀌면 이전 제안과 승인을 폐기하고 사용자가 다시 확인한다. ID는 현재 세션과 마지막 조회에서만 유효하다. 누락·중복·다른 서식은 수동 선택을 요청한다. 저장은 기존 계약을 따른다.

```ts
// 예시는 허가된 첫 8개 본문 문단을 조회한다. 호스트가 요청과 원문을 확인한 뒤 호출한다.
const caps = await client.request("getCapabilities", {})
if (!caps.notes.includes("exact-text-target-v1")) throw Error("직접 선택 필요")
const page = await client.request("listTargets",
  {kind: "body", start: 1, count: 8, exactText}, {binding})
const hit = page.entries[0]
if (!hit?.supported || hit.text !== exactText) throw Error("이 범위에서 직접 선택 필요")
const snap = await client.request("pinTarget", {id: hit.id}, {binding})
const result = await client.revisePinnedSelection(snap,
  async ({text, segmentKey}) => {
    if (text !== exactText) throw Error("원문 재확인 필요")
    return {segmentKey, replacement}
  },
  draft => reviewAndRequestApproval(draft, binding, client.sessionId))
```

`reviewAndRequestApproval`은 기존 호스트 확인 화면에서 변경 전후를 보여준다. 취소하면 `null`, 명시적 승인 뒤에만 신뢰된 서버가 발급한 해당 제안의 `Approval`을 반환한다. `revisePinnedSelection`은 원문 확인, 미리보기, 승인 적용, 정리를 처리한다. 취소 뒤에는 구절을 다시 조회한다.
## HWPX 내장 그림

Host SDK의 `checked-open-v1`은 HWPX에 내장된 PNG와 JPEG를 실제 형식으로 검사합니다. 두 형식의 확장자와 내용이 다르면 원래 압축 데이터를 유지하면서 사본의 형식 정보를 정정합니다.

| 검사 대상 | 화소 한도 |
|---|---|
| HWPX에 내장된 PNG·JPEG 한 장 | 500만 |
| HWP 그림 한 장 또는 미리보기 한 장 | 400만 |
| 미리보기를 포함한 전체 그림 | 800만 |

HWPX 본문에 내장된 PNG·JPEG를 원래 해상도로 표시할 때 한 변은 최대 12,288픽셀, 그 외에는 최대 4,096픽셀이고 디코더 할당 한도는 32 MiB입니다. 400만 화소가 넘는 그림은 디코딩 결과와 RGBA8 표시 크기 중 큰 값이 2,000만 바이트를 넘거나, 그 값과 압축 원본의 합이 32 MiB를 넘으면 원래 해상도로 표시하지 않습니다.

2.2.27부터 HWPX 본문에 내장된 PNG·JPEG가 표시 한도를 초과하면 원본을 분리해 보관합니다. 제한된 범위에서 축소 표시하며 처리 예산을 초과하거나 디코딩에 실패하면 회색 가위표로 표시합니다. 이 경우 화면·인쇄 결과는 원본과 다를 수 있습니다. HWPX 저장은 원본 그림 바이트를 사용합니다. 사용자가 해당 그림을 삭제하거나 교체한 경우는 제외합니다. 전체 파일·압축 해제·경로·참조·메타데이터·형식 검사는 그대로 적용하며 형식을 확인할 수 없거나 컨테이너가 깨진 자료는 거부할 수 있습니다.

 열기 실패 시 `UNSUPPORTED_UNSAFE_FILE`과 함께 제공되는 `message`에서 손상과 자원 한도 초과를 구분할 수 있습니다. 독립 편집기에서 사용자가 직접 선택한 HWPX는 별도 검사 기준을 적용합니다.

## 링크 공동편집

전용 공동편집 서버에서 실행한 편집기에 연결한 뒤 getCapabilities()로 지원 기능을 확인합니다. 서버 소유자 자격과 사용자에게 발급하는 일회성 입장권을 분리합니다. 선택 수정 승인과 공유본 내보내기는 현재 방과 판본에 결속됩니다. 개인 편집기 URL에서는 공동편집 기능을 요청하지 마세요.

[임베드 계약과 실행 조건](https://github.com/wavelen-jw/onedit/blob/v2.2.27/development/link-workspace/EMBED.md)

저장소의 `development/append-checked-hwpx.mjs`(단일 파일로 복사할 때는 구현 파일 `src/append-checked-hwpx.js`를 .mjs로 사용) 또는 같은 버전으로 별도 제공되는 취합 모듈에서 `await appendCheckedHwpx(HwpDocument, inputs)`를 호출합니다. 승인된 HWPX 바이트 배열을 원래 순서로 넣으면 검증 후 `{bytes,pages}`를 반환합니다. 같은 버전의 Core를 초기화한 로컬 환경에서 사용합니다. iframe API에 편집기 핸들을 전달하지 않습니다. 다중 구역, 홀짝 쪽과 첫 쪽, 표·그림을 포함한 머리말·꼬리말을 보존 검사합니다. 바탕쪽, 제출본별 전체 쪽수 필드, 본문 책갈피를 지원합니다. 제출본 단위 쪽수와 누락된 줄 배치의 복원 기준은 온편집 확장 속성입니다. 다른 편집기는 이를 무시할 수 있습니다. 자세한 조건은 해당 버전의 인계 문서에 있습니다. 이 함수는 Host RPC가 아니며 SDK 단독 설치에는 포함되지 않을 수 있습니다. 취합 직후와 독립 재열기에서 구역별 용지·여백 및 원래 쪽별 원문·표시·배치를 비교합니다. 실패 시 결과를 저장하거나 다른 경로로 강제 병합하지 마세요.

### Optional shared editor sync details (2.0.6)
With matching SDK and runtime, pass `liveSync:true` to OneditHostClient.connect for a shared frame.
getState and state events then include `live.sync`. queued counts local operations awaiting dispatch or retry, awaitingAck counts dispatched operations awaiting acknowledgement (0 or 1), receiving counts inbound entries awaiting replay. These are local observations and do not prove delivery. reviewRequired indicates unresolved review, recoveryPending indicates a local recovery decision, parked counts locally retained drafts. Continue to require online status, correct binding, editor authority and pending === 0 before exporting. A confirmed same-range replacement is informational and does not block saving. Older clients omit the flag and receive the original shape.

### 개인·공동 편집 위치 전달 (2.0.7)

동일 부모 창의 같은 편집기 출처에서 개인 창과 공동 창을 따로 연결합니다. 양쪽 모두 읽기 권한과 `view-handoff-v1`이 필요합니다. 아래 함수는 두 창을 연결하고 호스트가 저장 영수증, 문서 ID, 접근 권한, 방의 원본과 최신 작업 상태를 확인한 후 호출합니다.

```ts
import type {OneditHostClient as Client, Binding} from 'onedit-ai-host-sdk'

async function transfer(from:Client, to:Client, source:Binding, target:Binding,
                        version:string, sha256:string) {
  for (const c of [from, to]) {
    const caps = await c.request('getCapabilities', {})
    if (!caps.notes.includes('view-handoff-v1')) return false
  }
  const saved = {version, sha256}
  const a = await from.request('getState', {handoff:{...saved, binding:source}})
  if (!a.handoff || !('token' in a.handoff)) throw Error('KEEP_SOURCE')
  const b = await to.request('getState', {
    handoff:{...saved, binding:target, token:a.handoff.token}
  })
  return !!(b.handoff && 'restored' in b.handoff && b.handoff.restored)
}
```

각 창에서 따로 받은 전체 binding을 사용합니다. version은 개인 정식 저장본의 hostVersion이고 sha256은 그 HWPX의 소문자 SHA-256입니다. 공동 작업 번호를 정식 저장 판본으로 해석하지 마세요. 개인 창에서는 검사 후 연 HWPX 또는 서버 저장 확인 직후, 공동 창에서는 최초 원본 상태에서만 지원합니다. 기존 방에 내용을 다시 올리지 마세요.

토큰은 메모리에서 30초 동안 한 번만 유효합니다. 기록하거나 모델로 전송하지 마세요. false는 위치 복원을 생략했다는 뜻입니다. 개체나 셀 블록 선택은 지원하지 않습니다. 오류가 발생하면 원래 창을 유지하고 저장·조합·연결 및 권한 상태를 다시 확인하세요. 전환 중에는 호스트에서 추가 편집을 막고 완료 직전 원래 판본이 바뀌지 않았는지 확인하세요. 위치 전달로 편집 권한이 부여되지 않습니다. 선택 수정과 승인은 새 창에서 다시 진행하세요.


### 임베드 브라우저 인쇄 · 2.0.8
개인 및 공동 편집기에서 호스트가 인쇄를 허용할 때만 `OneditHostClient.connect`의 기존 옵션에 `print: true`를 추가합니다. 선택 항목이며 기본값은 꺼짐입니다. sandbox 적용 시 iframe을 처음 로드하기 전부터 `allow-modals`가 필요합니다. 기존 개인 `allow-scripts allow-same-origin`과 공동의 추가 `allow-downloads`를 유지합니다. 모든 상위 sandbox와 CSP에도 인쇄를 막는 제한이 없어야 합니다. 인쇄를 위해 팝업, 다운로드, 최상위 탐색 권한을 새로 추가할 필요는 없습니다.

세션에서 `getCapabilities` 응답의 `notes.includes("embed-print-v1")`로 협상 여부를 확인합니다. 인쇄가 준비된 상태인지는 편집기가 별도로 판단합니다. 읽기와 편집 권한이 모두 필요하며 열람 전용·권한 회수·미동기화·미전송 백업 상태에서는 인쇄할 수 없습니다. 개인 세션은 출력 직전 기존 getState 권한 검사를 다시 수행합니다. 호스트에서 인쇄 권한을 철회할 때에는 기존 세션을 종료하고 새 권한으로 다시 연결합니다. 인쇄는 도구모음, 파일 메뉴 또는 편집기 포커스에서 Ctrl+P로 사용자가 직접 실행합니다. 이 동작은 저장이나 내보내기 영수증을 발급하지 않습니다.

### Embedded file navigation (2.0.9)

Opt in on the editor HTML with `<meta name="onedit-host-open" content="request-v1">`.
Check for `host-open-request-v1` in getCapabilities().notes after connecting with read access.
The toolbar, File menu and focused Ctrl/Command+O send exactly
`{type:"onedit-open-request-v1",sessionId}` to the admitted parent origin.
Check event.origin, event.source and the active sessionId. Coalesce requests while choosing.
This is navigation intent only. Check dirty state, pending synchronization and permissions
before switching. Cancellation requires no reply. Never replace a live room's original.
Without the marker keep the host's own navigation. No change to approval or wire methods.

### 검토 메모 (memo-v1)
연결 옵션 memos:true, memoAuthor(개인 표시명). getCapabilities().notes에 memo-v1이 있을 때만 사용한다.
현재 binding으로 listMemos({start:0}), selectMemo({id}), editMemo({action:'create',selectionRevision,text}), editMemo({action:'update',id,text}), editMemo({action:'delete',id})를 호출한다.
쓰기에는 편집 권한과 편집창 확인이 필요하다. 변경 후 상태와 목록을 다시 조회한다. id는 세션과 판본을 넘겨 재사용하지 않는다.
한 문단 본문이나 단일 일반 셀의 비어 있지 않은 범위만 지원한다. 의견 본문은 LF로 나눈 일반 문단 최대 64개, 전체 UTF-16 코드 단위 4000개 이내다. 단순한 중첩 셀은 3단까지 의견을 편집할 수 있다. AI 인용문 교체는 본문 및 최상위 표의 일반 셀을 지원한다. 표시명은 인증 증명이 아니다.

### 메모 원문 수정 (memo-range-edit-v1)

memos 옵션을 협상하고 listMemos에서 현재 작업본의 id와 quote를 확인한다. selectMemo 직후 captureSelection, readSelection으로 해당 판본과 인용문을 확인한다. 정확히 일치하는 한 문단 메모 전체만 비어 있지 않은 단일 문단으로 교체한다. previewEdits 후 현재 변경안에 대한 새 사용자 승인과 기존 applyProposal이 필요하다. 공동 작업본은 같은 서버 revision에서만 적용한다. 이전 핸들이나 동명 문구로 대체하지 않는다. editable은 메모 의견의 변경 권한을 뜻하며 AI 본문 변경 가능 여부는 별도 검증한다.

2.0.13에서는 한/글 HWP5의 섹션 끝 메모 목록을 번호로 연결한다. 인용 원문이나 화면의 순서로 대응시키지 않는다. 이진 HWP의 원래 명령에 포함된 FILETIME은 UTC로 해석하며, HWPX에 명시된 작성 시각 문자열은 그대로 둔다. 두 형식의 시각 표기를 동일성 판정의 유일한 근거로 사용하지 않는다. 공동편집은 기존대로 승인을 거쳐 HWPX로 변환한 사본을 사용한다.

메모 원문을 바꿀 때는 기존 일치 문자의 서식을 먼저 따른다. 결과에서 원래 서식 구간 하나가 통째로 사라지고 대체문에 구간 수만큼의 글자소가 있으면 각 구간에 한 글자소 이상을 확보하여 원문 비율로 나눈다. 구간 수보다 짧은 대체문은 기존 문자 매핑을 유지한다. 이 규칙은 일반 선택 수정이나 메모 의견 내용에는 적용되지 않는다.

### HWP 및 HWPX 매크로 보존



개인 편집, 공동편집, 임베드의 문서 열기는 한/글 HWPX의 UTF-16LE 헤더 및 소스 매크로 쌍을 읽기 전용으로 보관합니다. 각 파일은 최대 1 MiB이며 기존 패키지 한도도 적용됩니다. 매크로 실행·수정 요청은 제공하지 않습니다. 문서 사본과 공동편집 참여자가 받는 파일에도 원본 매크로가 남습니다. 다른 프로그램에서 열면 그 프로그램의 실행 설정이 적용될 수 있으므로 신뢰할 수 있는 문서만 공유하세요. HWP 5의 표준 DefaultJScript와 JScriptVersion 스트림도 같은 정책을 적용합니다. HWPX 사본에는 헤더와 소스의 UTF-16LE 원문을 보존합니다. 알 수 없는 스크립트 구조, 손상된 데이터와 용량 초과는 거부합니다.
# 온편집 2.2.27 진단 계약 · diagnostics-v1

Host 1.0 / wire 2. 기존 connect 인자 변경 없음. 인증된 read 권한의 기존 MessagePort에서만 사용. 아래 subscribe 직후 openDocument를 순서대로 보낸다. 한 클라이언트 한 구독. 구버전은 생략한다.

```ts
const caps = await client.request('getCapabilities', {})
const finish = caps.notes.includes('diagnostics-v1') &&
  typeof client.subscribeDiagnostics === 'function'
  ? client.subscribeDiagnostics(summary => collect(summary))
  : undefined
// 종료 직전 iframe과 포트가 살아 있을 때
await finish?.('close') // 'switch' | 'close' | 'disconnect' | 'unsubscribe'
client.close()
```

콜백은 아래 객체만 받는다. 저장 여부와 작업본 상태는 기존 계약을 사용한다.

```ts
type Stats = {count:number,p50:number,p95:number,max:number} // ms, 표본 없으면 모두 0
type DiagnosticSummary = {
 mode:'personal'|'shared'
 reason:'interval'|'switch'|'close'|'disconnect'|'unsubscribe'|'pagehide'|'replaced'
 durationMs:number
 participantsMax:number
 load:Stats
 render:Stats
 queue:Stats
 ack:Stats
 receiveToFrame:Stats
 cursorMissingMs:number
 reconnects:number
 holds:number
 conflicts:number
 failures:number
 detail?:{loadSlow:number,renderSlow:number,queueSlow:number,ackSlow:number,receiveSlow:number,disconnects:number}
}
```

30초 간격과 종료 시 잔여 구간. detail은 2000ms 초과 또는 장애 구간에서만 포함. 연결 전 시간은 호스트가 별도 측정한다. iframe 강제 폐기와 네트워크 단절 시 마지막 전달은 보장하지 않으므로 종료 분류는 호스트에서도 보완한다. 키별 로그, 문구, 좌표, 식별자, 인증값, 임의 문자열 및 외부 수집기 없음. 호스트는 콜백 객체만 사용하고 포트 봉투와 원문은 수집하지 않는다.

## 측정 규칙

- 구독 시작 이후만 측정한다. 정상 종료는 finish가 true를 반환할 때 전달 완료다. 1.5초 안에 응답이 없으면 false다. client.close()나 iframe 제거 전에 호출한다. 강제 종료는 마지막 집계가 소실될 수 있다.
- load는 openDocument·commitPreparedDocument 요청 처리 시작부터 응답 준비까지다. 검증·권한 확인·동기 렌더를 포함하며 사용자가 승인 버튼을 기다린 시간은 제외한다. render는 편집기 전체 render 호출의 동기 처리 시간이며 개별 글자 부분 갱신이나 물리 모니터 표시 시간과 다르다.
- queue는 대기 작업 생성부터 WebSocket 송신까지, ack는 송신부터 본인 commit 수신까지다. 재연결 시 재전송 ACK는 마지막 송신 기준이다. 아직 완료하지 않은 작업은 백분위에 넣지 않는다. receiveToFrame은 보이는 문서에서 동료 변경 묶음의 최초 수신부터 그 변경을 반영한 갱신 다음 requestAnimationFrame까지다. 같은 프레임의 변경은 한 번 센다.
- participantsMax는 자신 포함 구간 최고 인원이다. cursorMissingMs는 전달받은 동료 커서를 현재 문서에 매핑하지 못한 시간의 합집합이다. 화면 밖 커서, 처음 위치가 오기 전, 명시적 blur, 숨긴 탭은 제외한다. 전송 자체가 없었던 커서나 물리 화면의 가림은 판별할 수 없다.
- reconnects는 재접속 성공, holds는 편집 보류, conflicts는 충돌 검토·겹친 교체·대체 알림 건수다. 같은 상황에서도 복수 분류가 가능하다. failures는 열기·작성 적용 실패, 렌더 예외, 공동 반영 거절·중단 건수다. 단절은 detail.disconnects로 집계한다.
- 정수 ms 도수분포의 nearest-rank 백분위다. 60초 초과 구간은 백분위에서 60000으로 모으고 max는 실제값을 남긴다. detail은 완료 지연 2초 초과, 보류·충돌·단절·실패 구간에서만 나온다. 타이머는 브라우저에서 지연될 수 있어 durationMs를 사용한다.

## Shared room inactivity (2.0.33, Host 1.0, wire 2)

In a matching 2.0.33 kit, the collaboration server advertises `idle-session-v1` in
`shared/status.extensions` for started `explicit-close-v1` Host rooms only.
The policy is automatic in these rooms. For lifecycle reporting also pass
`liveIdle:true` to `OneditHostClient.connect`. This optional field requires a
matching runtime. Existing clients receive no extra state field. No new methods.

Inspect `state.live.idle` in getState and operation-progress events. Values are
`active`, `away` (10 min), `warning` (30 min), `parked` (connection and seat
released), `resuming` (user returned), and `full` (retry when a seat opens).
While parked, full or resuming the shared status is reconnecting. Keep the iframe
and the room. Do not refresh a disconnected grant, save on its behalf, finish
the room or infer loss of access from idleness. Keep enforcing login expiry
and immediate revoke. Revalidate ACL on every proxy upgrade. The server checks
the current finite grant and the room before resuming. Expired or invalidated
credentials require a fresh authorized admit and frame. Never replay the
first wake gesture or a previous approval as a new edit.


### 문서 열기와 드롭의 환경별 차이

- 일반 HWPX의 본문 PNG·JPEG는 독립 편집, Host, 공동편집 모두 같은 Core의 크기 판정과 디코더 상한을 사용합니다. 한 변이 12,288픽셀 이하여도 전체 자원 검사를 통과해야 합니다.
- Host openDocument는 위의 개별·합산 화소, 압축 해제 및 디코딩 한도를 적용합니다. 일반 열기로 Host 권한을 얻을 수 없습니다. 독립판 대용량 열기와 공동편집 작업본은 기존의 별도 누적 디코딩 바이트 예산을 유지하며, 공동편집은 참여 권한과 독립 재열기 등 입장 검증도 필요합니다. 미리보기, HWP 스트림, BMP, GIF에는 본문 PNG·JPEG의 확대된 범위를 적용하지 않습니다.
- 독립 창에서 HWP/HWPX 한 개를 본문이나 상단 도구 영역에 놓으면 파일 선택과 같은 열기 절차를 거칩니다. 그림 삽입은 유효한 본문 글줄에서만 가능합니다.
- 임베드의 파일 선택·드롭은 호스트 소관입니다. 개인 편집 프레임을 확인하고 송신 창과 출처를 모두 검증한 다음 파일 선택과 같은 승인 및 미저장 보호 절차를 사용합니다. 공동 방의 원본은 드롭으로 교체할 수 없습니다. SDK 메서드와 메시지 계약은 그대로입니다.
- 출하 전 check:candidate의 sdk-host 검사에 포함된 embedded-raster.test.mjs에서 실제 선택된 WASM 한 개로 Host·소유자·공동 참여자·기본 작업본의 경계와 저장 후 재열기를 대조합니다.

### Optional export thumbnail (personal iframe, save scope)

With the matching SDK and `getCapabilities().notes.includes('export-thumbnail-v1')`,
request `exportDocument({format:'hwpx', thumbnail:'first-page-top'})` with the current binding.
Optional `thumbnail` is `{mime:'image/png', width:480, height:number, base64:string}`.
The top crop of page one is at most 240 pixels tall and 256 KiB decoded, without UI or selection.
It belongs only to that response's binding, exportRevision and HWPX sha256. Cache privately
only after the corresponding save succeeds. Absence is normal on failure. Never retry a save
to obtain a thumbnail. Older SDKs must omit the option. Save acknowledgement and release are unchanged.

### 구조화 표 가로 정렬 (table-alignment-v1)
2.2.26 SDK와 런타임의 개인 생성 경로에서 getCapabilities().notes에 table-alignment-v1이 있을 때만 사용합니다. prepareDocument의 spec.blocks 중 원하는 표 블록에 alignment를 넣습니다. rows 또는 grid와 같은 깊이입니다. left, center, right는 병합 셀과 첫 행을 포함한 표 전체 문단에 적용됩니다. 생략하면 기존 첫 행 가운데, 이후 행 왼쪽 정렬입니다. 표의 위치와 셀 세로 정렬은 바꾸지 않습니다.

    {kind:"table",styleId:"table",alignment:"center",rows:[["구분","시간"],["온라인","10시"]]}
    {kind:"table",styleId:"table",alignment:"center",grid}

Prepared.blocks는 기존 원문·격자 확인용이며 요청의 정렬 옵션을 반환하지 않습니다. 표시용 설정은 요청에서 유지하고 새 미리보기와 승인 지문을 사용하세요. 구버전에는 필드를 보내지 마세요.

### 제출본 구역 수와 용량 (2.2.27)
검사 후 열기에서 HWPX는 구역별로 ZIP 항목을 하나씩 계산하며 별도의 128구역 상한은 없습니다. HWP는 종전 최대 64구역입니다. HWPX의 ZIP 항목 수(256), 일반 입력(30 MiB), 압축 해제 누계(24 MiB), XML과 그림 자원 검사를 별도로 적용합니다. 구역 수만으로 수용 여부를 판단할 수 없습니다. exportHwpx가 바이트를 반환한 뒤에도 반드시 검사 후 재열기와 원본 대조를 완료한 경우에만 취합본을 전달하세요. 제출본 단위 취합은 appendCheckedHwpx의 구역 보존 경로를 권장합니다.

`appendCheckedHwpx`는 입력별 용지·여백을 보존합니다. 원문, 표 구조, 그림 및 서식 대조를 통과한 뒤 쪽 수나 배치가 달라지면 결과와 함께 `warnings`에 `LAYOUT_REFLOW`와 단계, 원래 쪽 수, 결과 쪽 수, 첫 차이 쪽을 반환합니다. `pages`는 기존 입력 기준이며 결과 화면 대조는 `savedPages`를 사용하세요. 저장 후 검사 열기 실패나 내용 불일치 시 파일을 반환하지 않습니다.

취합 시 파일명 표시를 위해 브라우저의 File 배열 또는 `[{name:"기획과.hwpx",bytes:buf1},{name:"총무과.hwpx",bytes:buf2}]`를 appendCheckedHwpx에 전달하세요. 기존 Uint8Array 배열은 파일명을 알 수 없어 순번만 표시합니다. 오류의 message를 해당 사용자에게 텍스트로 표시하세요. 경로와 방향 제어 문자는 제거됩니다. 파일명을 공용 로그에 남기지 마세요.

- inputIndex는 0부터, 화면 순번은 1부터 시작합니다. fileName은 선택 값이며 stage는 실패 단계입니다.
- scope가 input이면 해당 입력 처리 중 실패, comparison이면 최초 차이가 확인된 원본 범위입니다. 원본 파일 손상을 의미하지 않습니다.
- combined는 취합본 전체 문제입니다. 누적 한도에 도달한 시점의 입력은 별도로 안내하되, 저장·재열기 실패를 마지막 입력 파일 탓으로 표시하지 않습니다.
