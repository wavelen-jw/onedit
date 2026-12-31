# 온편집 공동편집 임베드 v1
온편집 2.2.18, Host 1.0, wire 2. SDK, runtime, Link Workspace를 같은 릴리스에서 설치한다. 개인 /ai/editor/와 독립판은 기존 연동을 유지한다. 사용 가능한 기능은 연결 후 getCapabilities()로 확인한다. 예제는 qa/host-embed/example.ts에 있다.

## Host 프록시
전용 편집기 origin의 /ai/live/ 에 runtime index를 제공한다. URL 인자와 fragment 없음. 개인판과 같은 절대 정적 자산 경로를 유지하고 meta onedit-host-origins 에 정확한 부모 origin 하나, onedit-embed-chrome 에 modern-v1을 넣는다. 이 경로만 CSP frame-ancestors에 그 부모를 허용하며 connect-src에는 self와 이 편집기 wss origin을 허용한다. 독립판 frame-ancestors 'none' 유지. HTTPS 또는 개발용 127.0.0.1. iframe load 뒤 example.ts의 connect를 한 번만 호출한다. 패널 숨김 시 iframe 유지, 문서 교체 시 미전송 입력 확인 후 client.close()와 iframe 제거. 같은 iframe 재인증 금지. 접속 실패 시 새 입장권과 새 iframe 사용. 미지원이면 별도 탭 또는 저장본 열람.

편집기 origin에서 /r/{room}/live 웹소켓(바이너리 포함, enter의 ticket과 alias를 바꾸지 않음), /r/{room}/shared/redeem 및 P2의 preview, apply, operation POST만 추가 중계한다. room은 소문자 36 hex. 상류 요청의 Host와 Origin은 기존 Link 서버 값으로 맞춘다. 실제 브라우저 Origin, 세션 및 방 소속은 중계 전에 확인한다. Authorization과 JSON 본문, Content-Length, X-Onedit-Room: 1 유지. 응답의 X-*와 Content-Type 보존. 브라우저에는 owner, launcher, invite를 전달하지 않는다. 기존 별도 탭과 이 임베드의 프록시를 분리한다. 민감 헤더·본문 기록 및 캐시 금지. 강등·탈퇴시 서버 revoke 및 프록시 연결 종료, 새 역할로 재입장.

## 서버 간 POST 전용
기존 /workspace/new 및 /shared/start 그대로 사용. 아래는 /r/{room}/shared/ 뒤의 이름이다. 호스트 서버가 계정 ACL과 승인 의사를 검사하고 각 방 owner Bearer, X-Onedit-Room: 1, 올바른 Origin, Content-Type application/json, 고정 길이 JSON으로 호출한다. 브라우저에 이 경로를 프록시하지 않는다. 시간은 Unix ms. 정수 이력은 0부터. 식별자는 ASCII 영숫자와 ._- 1~96자, UUID 권장. 사용자와 문서 ID는 개인정보 없는 안정적인 호스트 내부 키를 쓴다.

* status {} → {room,source,generation,edition,revision,head,closed}. source는 시작 HWPX SHA-256 소문자 hex. generation은 링크 세대, edition은 복원 세대, revision은 그 세대의 공동 명령 수, head는 방의 누적 이력. Host 판본 번호 및 iframe의 binding.mutationRevision과 다르다. 호스트는 방과 문서의 매핑과 source를 저장해 대조한다.
* admit {"userId":"u1","documentId":"doc1","alias":"정민","role":"editor","origin":"https://chat.example.org","sessionId":"브라우저와 합의한 UUID","source":"64hex","generation":0,"edition":0,"expiresAt":현재시각+3600000} → {sessionProof,expiresAt,joinUntil}. alias 1~14자 문자·숫자·공백·._- 허용. 관리자도 editor, 검토·열람은 viewer. 최대 8시간, 방 만료 우선. 60초 이내 1회 교환. proof는 URL·저장소에 넣지 않는다. 프레임 안에서만 재접속 자격을 보유한다. 계정당 방 한 창. 별도 탭에서 같은 사용자가 이미 접속 중인지 호스트도 확인한다.
* revoke {"userId":"u1"} → {revoked:number}. 미교환 입장권과 접속·재접속 권한을 함께 폐기한다. 만료, 복원 및 방 종료 후에도 새 권한이 필요하다.
* P2 approve {userId,sessionId,operationId,proposalId,previewDigest} → 기존 Approval 그대로 {subjectId,digest,binding,sessionId,kind:"edit",expiresAt,proof}. 호스트 서버는 사용자에게 그대로 보여 준 미리보기의 ID·지문·세션·작업 ID를 서버에 고정하고 명시적 적용 클릭 때만 호출한다. 모델이 지정하지 않는다. 승인 수명 최대 60초, 제안 만료 우선. 사용자별 불투명 원문·서식·대체문·세대·공동 시점이 일치할 때만 처리한다. 같은 세션 getOperation({operationId}) 우선. 서버 간 P2 lookup {userId,operationId,edition} → {status:"committed"|"unknown",revision?:number}. 응답 유실·재시작 시 unknown을 실패로 간주하거나 자동 재전송하지 않는다. 최신 원문과 이력을 확인한다.
* P3 export {source,generation,edition,revision,head} → application/octet-stream HWPX. X-Source, X-Generation, X-Edition, X-Revision, X-Head, X-Room, X-Original: 1, X-Sha 및 Content-Length 대조 후 호스트에 해당 시점만 저장한다. 좌석과 presence 변화 없음. 작업본 저장 완료는 호스트의 영속화 성공 후 표시한다. 방의 문서 ID는 호스트 매핑과 대조한다. P3 finish는 영속화 성공한 동일 다섯 필드 → {closed:true}. 최신 이력이 다르면 409로 종료 보류. 복원 시 새 방을 만들거나 기존 복원 절차 후 status 재확인.
* 400 BAD_REQUEST 입력 확인, 403 DENIED 권한 재확인, 410 EXPIRED 재입장, 409 STALE 최신 시점 재조회·재검토, 409 LIMIT/DUPLICATE_WINDOW 다른 창 확인, 422 EXPORT_CHECK_FAILED 원본 유지, 503 OFFLINE/CAPACITY 읽기만 재시도. 오류 본문은 코드 문자열. 쓰기 불명 시 결과 조회 우선.

## SDK
connect에 read 및 편집자만 edit 요청. connected.state 및 getState()와 subscribe의 state.live로 동기화한다. live는 {room,documentId,generation,edition,revision,head,actor,role,status,pending,peers:[{actor,name,cursor}]}. cursor는 원격 커서 활성 여부이며 위치는 편집기에서 표시한다. status는 connecting, online, reconnecting, revoked, ended, restored, error 중 하나. pending은 미반영 건수. 포커스나 화면 너비 변경으로 재입장하지 않는다. 연결 종료 시 더 이상 이전 세션 이벤트를 사용하지 않는다.
getCapabilities().notes에서 live-embed-v1, live-editor-v1 또는 live-viewer-v1, P2 live-selection-v1 및 live-apply-v1, P3 live-server-export-v1 확인. methods에 없는 메서드는 사용 금지. 임베드에서 개인 저장·열기·전체문서 교체 및 listTargets/pinTarget 미지원. 취소·재실행은 공동편집 도구모음/단축키로 수행한다.
### 공동 선택 수정 1.7.24

기존 live-selection-v1, live-apply-v1에 live-rich-selection-v1, live-paragraph-rebase-v1을 추가했다. 호출 형식은 같다. 스냅숏은 최대 5분, 제안은 최대 3분, 승인은 최대 60초다. 제안과 승인 수명은 상위 증거의 잔여 시간 이내다.

1. getState에서 live.status가 online, pending이 0, role이 editor인 상태에서 선택을 읽는다. captureSelection({includeCellInfo:true},{binding}) 당시의 binding을 해당 요청의 마지막 단계까지 보관한다. 다른 문단에 공동 입력이 들어와도 readSelection, previewEdits, applyProposal, discardProposal, releaseSnapshot에는 같은 binding을 전달한다. 최신 상태로 바꿔 끼우거나 판본을 추측하지 않는다.
2. readSelection의 text가 편집 가능한 원문이다. context는 읽기 전용이다. 일반 텍스트의 format은 첫 글자 요약이며 블록 선택에서는 포커스 셀의 요약이다. 전체 선택이 같은 서식이라는 뜻은 아니다. 사용자가 선택한 범위에 따라 아래 규칙을 적용한다. 서버와 브라우저 모두 공동편집 원본의 실제 경계를 확인한다.
3. 줄마다 기존 문자 서식을 적용한다. 혼합 서식이면 동일한 글자 묶음을 우선 대응시키고, 달라진 구간은 원문 구간의 상대 위치에 따라 기존 서식을 배분한다. 삽입은 앞 글자, 맨 앞에서는 첫 글자의 서식을 따른다. 단어의 의미에 따라 강조를 새로 판단하지 않는다. 미리보기의 before, after, layout을 요청자에게만 보여 준다. 취소하면 discardProposal, 종료할 때 releaseSnapshot. 명시적 적용 클릭 후 서버가 approve를 호출하며, 같은 operationId로 한 번만 적용한다.
4. 문서와 방의 세대, 실제 소유 위치, 선택 문단 전체의 문자·서식·경계, 미리보기의 전후 쪽수를 검증한다. 앞 문단의 길이만 바뀐 경우에도 원래 문단을 다시 찾는다. 같은 문단의 다른 부분을 수정했거나 구조·관련 서식·조판 증거가 달라지면 재선택을 요구할 수 있다. 원래 위치를 증명하지 못하면 중단한다. 서버에서 실제 쓰기 직전 최종 확인한다. 실행 취소 한 번으로 한 변경을 되돌린다.
5. STALE_DOCUMENT, SOURCE_MISMATCH, STALE 등은 최신 원문으로 재선택·재승인한다. 조합 또는 동기화 중 BUSY는 안정 후 재조회한다. UNSUPPORTED_SELECTION은 본문이나 한 셀의 일반 텍스트로 좁혀 재선택한다. INVALID_APPROVAL은 승인 상태를 점검한다. OUTCOME_UNKNOWN은 같은 operationId로 조회한다. 재전송이나 개인 문서 덮어쓰기로 우회하지 않는다.

## 1.7.24 추가 계약

Host API 1.0, wire 2와 23개 메서드를 유지한다. 공동 편집자 getCapabilities().notes에 live-cell-block-v1, live-nested-text-v1, live-paragraph-edit-v1이 추가됐다. SDK·runtime·서버는 동일 버전으로 연결한다. 일반 개인 문서 경로는 변경하지 않았다.

- 일반 본문과 한 셀의 텍스트 선택은 기존 문자열 그대로 주고받는다. 중첩표 내부도 동일하다. 중첩된 텍스트 선택에는 최상위 표용 cellLocation을 만들지 않는다. 줄바꿈 LF로 일반 문단을 추가하거나 합칠 수 있다. 선택에 인접한 글자는 유지한다. 컨트롤을 포함한 위치나 중첩표를 지탱하는 문단은 건드리지 않는다.
- F5 셀 블록이나 표 전체가 선택된 경우 captureSelection 응답에 선택 항목 cellBlock이 들어온다. 각 항목에 row, column, rowSpan, columnSpan을 담는다. 행·열은 해당 표에서 1부터 센다. 합쳐진 셀은 한 번만 포함하고 위에서 아래, 왼쪽에서 오른쪽으로 정렬한다. 직사각형 경계에 걸친 병합셀은 편집기의 셀 선택과 같은 방식으로 확장한다. 선택한 모든 셀이 편집 가능할 때만 진행한다.
- 블록의 readSelection.text와 previewEdits.replacement는 문자열 배열을 JSON.stringify한 문자열이다. 배열의 각 값은 한 셀의 전체 일반 텍스트다. 빈 셀은 빈 문자열, 문단 구분은 셀 값 내부의 LF다. JSON.parse로 읽은 후 동일한 개수와 순서를 유지하고, 바꾸지 않는 항목에도 원문을 넣는다. 모델에 셀 ID나 편집 좌표를 정하도록 맡기지 않는다. 호스트에서 응답을 검증한 뒤 JSON.stringify로 직렬화한다. 기존 단일 텍스트에 우연히 JSON이 있어도 cellBlock이 없으면 문자열로 취급한다. before와 after를 같은 방식으로 풀고 셀 위치별 변경을 표시한다.
- 한 번에 같은 표의 물리 셀 64개 이내, 셀당 또는 단일 텍스트의 선택·대체 문단 각각 64개 이내다. 원문 및 대체문은 각각 JSON 표현을 포함해 4,000 코드포인트 이내다. 공동편집 자체의 조판·자원 한도도 유지한다. 바꾸려는 문단 수가 달라질 때 겹치는 문단 경계를 유지하고 나머지 경계는 편집기의 분할·결합으로 처리한다. 문자열 배열 수정은 병합 관계·행·열·표 구조를 변경하지 않는다.
- 선택한 어느 한 셀의 원문·서식·소유 경계가 달라졌거나 권한, 조판, 배열 길이 또는 원소 형식이 맞지 않으면 해당 제안을 중단한다. 부분 적용하지 않는다. 다른 참여자 변경은 보존한다. 고정한 당시 binding과 SDK·서버의 원래 승인 절차를 사용한다.

예시는 `example.ts`에 있다. 새 계약을 지원하지 않는 세션은 1.7.23의 문단 수 유지 원칙을 따른다.

## 1.7.25 선택 확장

공동 편집자만 지원한다. SDK와 임베드 runtime 및 방 서버를 한 세트로 연결한다. 세션을 시작할 때 getCapabilities().notes에서 아래 기능을 각각 확인한다. 기존 1.7.24 호출은 그대로 사용한다.

### 여러 블록 · live-multi-block-v1

- F5로 첫 범위를 고른 뒤 captureSelection을 호출한다. 다음 범위를 F5로 고르면 같은 binding으로 captureSelection({appendSnapshotId: 직전 snapshotId})을 호출한다. 응답이 선택 전체를 새로 고정한다. 이전 핸들은 새 응답을 받은 다음 releaseSnapshot으로 해제한다. 같은 작업본과 판본에서만 추가하고 기존 셀과 중복되면 다시 선택한다.
- cellBlock[].group은 선택 순서이며 1부터 시작한다. 단일 선택에서 생략하면 1이다. 행·열은 그룹이 속한 표 내부 좌표다. 그룹 순서와 셀 순서대로 하나의 문자열 배열로 미리보기하고 한 번만 승인한다. 이전 선택이 바뀌면 모두 거절한다.
- 사용자가 제외를 명시한 경우에만 skipUnavailable:true를 보낸다. 보호 셀과 중첩표를 담는 셀 등 일반 텍스트로 쓸 수 없는 위치가 excludedCells로 분리된다. 이 좌표를 검토 화면에 표시한다. 제외된 원문은 배열에 없으며 사용자에게 변경 여부를 다시 확인한다. 선택이 전부 제외되면 거부한다. 이 옵션은 구조 변경과 함께 쓸 수 없다.
- extendedBlock:true는 제외한 셀까지 합쳐 128셀, 원문과 대체문 각각 JSON 문자열 기준 8,192 코드포인트까지 허용한다. 다음 추가 선택에도 이어진다. 기존 기본값은 64셀과 4,000자다. 단일 셀당 4,000자, 64문단과 기존 조판·자원 검사는 그대로다.

### 구조 변경 · live-table-edit-v1

한 표에서 F5로 고른 한 블록에만 사용한다. captureSelection({tableEdit: operation}) 응답의 tableEdit, cellBlock과 readSelection의 원문 전체를 검토 화면에 표시한다. previewEdits의 replacement에는 JSON.stringify({operation})만 넣는다. 예를 들어 {"operation":"merge"}로 보낸다. 기존 before는 셀 배열 문자열이고 after는 연산 문자열이다. 문안 교체 화면과 구분해 대상과 연산, 특히 삭제할 내용을 명확히 표시한다. 표 구조 변경은 원래 판본에서만 승인할 수 있다. 다른 편집이 들어오면 다시 선택해 새 승인을 받는다. 적용 후에는 새 좌표로 다시 조회한다.

| operation | 필요한 선택 및 결과 |
|---|---|
| merge | 두 셀 이상을 빈틈 없는 사각형으로 병합 |
| split-row, split-col | 한 셀을 두 행 또는 두 열로 분할 |
| row-add, col-add | 한 셀 기준으로 아래 한 행 또는 오른쪽 한 열 추가 |
| row-delete, col-delete | 삭제할 행 전체 또는 열 전체 선택. 연속 1~16개, 최소 한 행·열 유지 |

구조 변경은 해당 위치에서 편집기 고유 명령이 지원되고 보존·조판 검사를 통과하는 경우만 가능하다. 여백 밖으로 나가는 열 추가처럼 실패하는 경우 기존 문서를 유지한다. 승인·취소·저장·재접속은 기존 계약을 따른다. 일반 입력이나 모델 응답에 연산 모양의 문자열이 있다고 해서 구조 변경을 실행하지 않는다.

## 1.7.26 여러 표와 셀 문안의 동시 승인
에디터의 getCapabilities().notes에 live-combined-table-v1이 있을 때만 사용한다. 각 F5 블록을 captureSelection({combined:true,tableEdit})으로 읽고 다음 선택은 이전 snapshot의 binding 및 appendSnapshotId로 연결한다. tableEdit 생략은 해당 그룹의 글만 수정한다. Snapshot.operations 배열은 그룹 순서대로 연산 또는 null을 담는다. 원문은 readSelection.text의 JSON 배열이다. 마지막 snapshot의 cellBlock 순서로 병합 소유 셀당 한 값씩 유지한다. previewEdits의 replacement는 반드시 JSON.stringify({operations:snap.operations,values})로 직렬화한다. 원문과 순서, 제외 셀, 변경값 및 구조 연산을 모두 보여 주고 반환된 제안에만 새 승인을 받는다. 모델에게 연산·좌표·승인 결정을 위임하지 않는다. 거절 시 discardProposal, 사용 후 모든 snapshot은 releaseSnapshot으로 정리한다.

본문 값은 원래 격자에 먼저 기록한 뒤 구조를 바꾼다. 삭제할 셀은 원문 그대로 보내야 한다. 1.7.26에서는 표당 구조 변경 한 번, 서로 다른 표 최대 16개, 제외 셀 포함 256셀, 원문 배열과 교체 JSON 각각 16,384 코드포인트 이내다. 긴 일반 셀도 원문 전체를 비교하며 실제 치환하는 연속 구간은 기존 계산 한도 내에서 처리한다. 구조 변경 그룹은 skipUnavailable을 사용할 수 없고 판본이 바뀌면 다시 선택한다. 보호·중복·부분 행열 삭제·조판 실패 시 전체를 적용하지 않는다. 승인 한 번, 실행 취소 한 번으로 처리한다. 기존 단일 구조 연산 및 기존 값 배열은 종전 계약을 따른다.

live-fit-column-v1이 있을 때 명시적으로 col-add-fit을 선택하면 열 삽입 후 기존 표 전체 폭에 맞춰 열 너비를 비례 조정한다. 정규 격자를 확인할 수 없거나 조판 검사를 통과하지 못하면 거절한다. 기존 col-add와 구분해 너비 조정 여부를 승인 화면에 표시한다.

## 1.7.27 같은 표에 구조 변경 여러 개 적용

공동편집자 getCapabilities().notes에서 live-same-table-v1과 live-combined-table-v1을 모두 확인한다. 기존 captureCombined, previewCombined 예제를 그대로 사용한다. 새 메서드나 좌표 인자는 없다. 사용자가 원래 표에서 서로 겹치지 않는 F5 블록을 순서대로 고른다. 각 블록마다 변경 하나를 선택한다. 문안 변경은 구조 변경 전에 적용한다. 한 승인에 구조 변경 총 16개까지 가능하며 같은 표와 다른 표를 섞어도 된다. 256셀 및 원문·교체 JSON 각각 16,384 코드포인트 한도는 유지한다.

두 번째 이후 작업은 원본에서 선택한 셀의 식별자를 따라간다. 앞에서 추가한 행이 뒤의 병합 범위에 끼어들거나 새 열까지 삭제하는 등 승인하지 않은 셀이 포함되면 미리보기에서 전체를 거절한다. 이전 변경으로 새로 생긴 셀이나 이미 선택한 셀에 다른 구조 변경을 하려면 적용 후 다시 선택한다. 판본이 바뀌면 새 미리보기와 승인이 필요하다. 같은 행·열 번호가 반복되더라도 Host에서 위치를 보정하거나 원문을 기준으로 대상을 추정하지 않는다.

## 1.7.28 같은 셀과 생성된 셀의 연속 작업

편집자 getCapabilities().notes에 live-table-steps-v1이 있을 때만 사용한다. Host 1.0과 wire 2를 유지한다. 마지막 F5 블록에서 combined:true, tableEdit과 함께 선택 필드 tableSteps를 지정한다. 최초 명령은 병합, 가로·세로 나누기 또는 행·열 추가다. 앞선 독립 블록의 원문과 연산은 기존 순서로 보존한다. tableSteps를 받은 선택에는 새 블록을 덧붙일 수 없다.

각 단계는 {from,cell,operation}이다. from=0은 마지막 원래 블록, 1은 그 블록의 최초 연산 결과, 2부터는 후속 단계별 결과다. cell은 해당 결과의 1부터 시작하는 물리 셀 순번이다. 셀은 위에서 아래로, 같은 행에서는 왼쪽부터 센다. 행·열 추가는 새 셀만, 나누기는 결과 두 칸, 병합은 한 칸, replace는 변경한 한 칸을 반환한다. 같은 원래 셀을 반복하려면 from=0을 사용한다. 셀이 사라졌거나 더는 같은 소유자로 확인되지 않으면 거절한다. 병합 후에는 그 결과를 참조한다.

후속 연산은 row-add, col-add, col-add-fit, split-row, split-col, merge, replace다. merge만 끝 순번 through를 추가한다. 같은 결과 안에서 연속된 순번이 실제 병합 영역과 정확히 일치해야 한다. 범위 밖의 셀, 미래 단계, 보호·복합 셀 및 후속 행·열 삭제는 허용하지 않는다. 구조 변경 총 16회, 후속 단계 256개, 원래 셀과 후속 입력 합계 256개, 기존 원문과 교체 JSON 각각 16,384 코드포인트 이내다. 후속 replace는 셀 전체 교체이며 4,000자·64문단 이내의 변경값을 사용한다.

previewEdits.replacement는 JSON.stringify({operations,values,tableSteps,stepValues})로 만든다. operations와 tableSteps는 Snapshot 값을 그대로 사용한다. values는 기존 셀 값 배열이다. stepValues는 replace 등장 순서의 문자열 배열이며 입력이 없으면 빈 배열이다. 사용자가 정한 연산과 대상만 허용하고 모델은 값만 제안한다. 모든 단계를 사본에서 검증하며 사본, 승인, 적용의 범위와 내용이 일치해야 한다. 한 단계라도 실패하면 전체를 적용하지 않는다. 구버전 요청은 추가 필드 없이 유지한다.

## 1.7.29 후속 삭제와 보호·복합 셀

아래 확장은 1.7.28의 제한을 해당 범위에서 갱신한다. 기존 23개 메서드와 Host 1.0, wire 2는 그대로다. 공동편집 권한이 있는 사용자가 선택한 셀에만 적용한다. 구버전 Host는 아래 선택 인자를 생략한다.

- live-table-step-delete-v1이 있으면 tableSteps에 {operation:'row-delete'|'col-delete',from,cell,through}를 넣을 수 있다. 양 끝은 같은 결과의 1부터 시작하는 물리 셀 순번으로 끝을 포함한다. 한 칸이어도 through가 필요하다. 합칠 때와 마찬가지로 실제 현재 셀 소유자를 재확인한다. 대상이 완전한 행 또는 열과 일치하고 최소 한 줄과 한 칸이 남아야 한다. 다른 병합 셀에 걸치거나 새로 추가된 셀이 승인 구간에 빠지면 거절한다. 삭제 단계의 결과는 빈 배열이다. 삭제된 셀을 다시 가리킬 수 없다. 후속 작업이 있으면 한 행의 여러 셀을 선택해 row-add를, 한 열의 여러 셀을 선택해 col-add 또는 col-add-fit을 한 번 실행할 수도 있다. from 0은 선택했던 원래 셀들이다.
- live-table-safe-scope-v1이 있으면 combined와 skipUnavailable을 함께 켜서, 보호 셀 등이 섞인 블록에서 제외 후 한 셀이 남을 때 그 셀에 나누기 또는 행·열 추가를 수행할 수 있다. excludedCells에 포함된 셀을 미리보기에서 명확히 구분한다. 원래 보호 셀의 순서·식별자·속성·텍스트를 확인하고, 추가한 행·열에 보호 설정이 복제된 빈칸도 계속 보호한다. 그 칸은 순번에는 포함되며 쓰기가 거절된다. 제외 셀을 걸치는 병합·삭제와 보호 칸까지 폭을 바꾸는 맞춤은 허용하지 않는다.
- live-cell-text-parts-v1이 있으면 captureSelection에 includeCellTextParts:true를 전달한다. 중첩 표 앞뒤에 분리된 일반 문단이 있을 때 편집할 수 있는 구간마다 cellBlock 한 항목과 readSelection 한 값을 받는다. paragraphStart는 셀 안의 1부터 시작하는 문단 번호, paragraphCount는 연속 문단 수다. 행과 열이 같아도 문단이 다른 항목을 합치지 않는다. 문단 수와 표를 담은 문단을 그대로 유지한다. 이 블록 자체에 tableEdit을 지정하지 않는다. combined:true로 먼저 선택한 뒤 다른 F5 블록에 appendSnapshotId로 연결해 한 번에 승인할 수 있다. 표 안의 표만 있으면 안쪽 셀을 직접 선택한다. 그림·필드 등 임의의 컨트롤을 텍스트로 바꾸지 않는다.
- 예제 captureCombined에서 다섯 번째 인자로 {includeCellTextParts:true} 또는 {skipUnavailable:true}를 사용한다. 원래 값 배열과 연산·새 값·제외 셀을 모두 사용자에게 표시한다. 삭제 단계에는 stepValues가 없다. 예전 판본의 승인은 다시 사용하지 않는다.


### 임베드 인쇄
서버 입장권의 editor 권한과 read, edit을 확인하고 호스트 정책이 허용하면 iframe sandbox에 allow-modals를 추가한 뒤 로드하고 connect 옵션에 print:true를 지정합니다. getCapabilities의 notes에 embed-print-v1이 있어야 합니다. 기존 호스트에 대한 기본값은 꺼짐이며 서버 문서 저장 API는 호출하지 않습니다. 상세 조건은 SDK API_REFERENCE.md를 참조하세요.

## 2.0.30 이후의 추가 계약

* status.extensions의 duplicate-view-v1 확인 후 같은 계정·출처의 편집 창이 연결된 경우에만 admit의 role을 viewer, duplicateView를 true로 두어 열람 창 한 개를 추가할 수 있다. 일반 권한 하향에는 이 옵션을 사용하지 않는다. revoke는 양쪽에 적용된다.
* draft-version-v1이 있으면 admit에 서버가 확인한 기준 판본 draftVersion을 항상 전달한다. 영숫자와 ._- 조합 1~96자. 기존 키와 분리되므로 미전송분을 먼저 확인한다. 동일 판본·원본·세대·작성자에 대한 재승인 후 사용자가 복구를 선택한다.
* 공동 read 연결의 getCapabilities().notes에서 suspend-live-v1 확인 후 await client.suspendLive(reason)을 호출한다. auth-expired, viewer, revoked, room-expired 중 하나를 사용한다. 현재 연결은 재개하지 않는다. queued, awaitingAck, parked, composing, reviewRequired, reason, backup을 반환한다. saved는 기기 암호화 보관, empty는 보관 대상 없음, unavailable 또는 시간 초과는 창 유지와 별도 확인이 필요하다. 이미 전송된 건은 확정 이력을 다시 확인한다. 실제 권한 변경은 서버에서 즉시 revoke한다. 권한 회수로 폐기된 키는 되살리지 않는다.

## 2.0.32 · 호스트 전용 방의 명시 종료

- 서버 간 인증된 빈 POST /workspace/rooms의 응답 헤더 X-Onedit-Lifetime 값이 explicit-close-v1일 때만 사용한다. 이전 서버는 알 수 없는 헤더를 무시할 수 있다.
- 빈 POST /workspace/new에 X-Onedit-Mode: host-only-v1 및 X-Onedit-Lifetime: explicit-close-v1을 함께 보낸다. 201 응답의 hostOnly가 true이고 lifetime이 explicit-close-v1인지 확인한 후 기존 shared/start를 한 번만 호출한다. 업로드 전까지는 기존 예약 기한을 적용한다. 생략 시 기존 유한 방으로 생성한다.
- 시작 후 status에 lifetime과 extensions의 explicit-close-v1이 표시된다. expiresAt, recoverUntil은 null이고 recoverable은 false다. 종료 여부는 closed와 reason으로 판단한다. 퇴장, 로그아웃, 사용자 만료, 서버 재시작은 관리자 종료가 아니다.
- 권한 확인 후 유한 expiresAt으로 admit 또는 refresh-session-v1의 refresh를 사용한다. roomUntil은 생략한다. 응답의 roomUntil은 null이다. 개별 권한 변경은 revoke로 처리한다. 사용자별 세션, 입장권, 승인, 로컬 백업 기한은 늘리지 않는다.
- 같은 빌드와 저장 경로로 --resume한 후 저장된 room과 owner를 사용해 status를 확인하고 새 admit로 입장한다. 이전 서버의 작업 디렉터리나 pin을 덮어쓰지 않는다.
- 명시 종료만 호스트 서버에서 관리자 권한을 확인하고 최신 상태로 export, 저장 검증, finish 순으로 처리한다. 아카이브 영수증을 사용하는 경우 원래의 archive-finished-v1 규칙을 유지한다. 서버 재시작이나 유휴 회수로 직전 내보내기 영수증이 없어지면 같은 최신 상태에서 다시 export해 SHA를 대조한다.

## 2.0.33 · 자리 비움과 재참여

- 새 수명 정책을 사용하는 hostOnly 방에서만 shared/status.extensions에 idle-session-v1이 있다. 생성 헤더와 권한 계약은 2.0.32와 같다.
- 편집기에서 본인이 입력·클릭·스크롤하지 않은 채 10분이 지나면 참여자 목록에 자리 비움이 표시된다. 30분에 계속 참여 안내를 띄우고 1분의 유예 뒤 해당 연결과 좌석을 반환한다. 동료 입력이나 probe는 활동으로 세지 않는다. 미반영 입력, 조합, 충돌 검토 및 보관 중인 작업은 보호한다. 보류 중에도 권한 만료·회수는 유효하다.
- 같은 버전 SDK의 connect에 liveIdle:true를 주면 state.live.idle에 active, away, warning, parked, resuming, full이 전달된다. 기존 연결 옵션에서는 이 필드를 보내지 않는다. parked, full, resuming에서는 기존 status가 reconnecting이다. 방 종료·저장·연장을 요청하지 말고 iframe을 유지한다. 자동 재접속은 사용자의 첫 동작으로 시작한다. 그 동작은 문서에 입력되지 않는다.
- WebSocket 프록시는 모든 재연결 때 계정 권한과 문서·방 매핑을 다시 확인하고 종료 코드를 유지한다. 서버는 기존 유한 세션 유효성, 좌석, 서명된 방 상태와 원본을 검사한다. 4008은 유휴 해제, 4009는 정원 초과다. 세션 만료·권한 변경·명시 종료는 기존 방식으로 처리한다. 사라진 권한은 복원하지 않는다. 유효한 새 권한이 있을 때만 새 admit와 iframe을 사용한다.

## 정식 판본을 보관하는 Host의 복구 이력 선택 사항

2.0.38의 Host 서버는 관리자 전용 `POST /workspace/rooms` 응답에
`X-Onedit-History: recovery-base-v1`을 광고한다. 같은 빌드의 클라이언트와
서버를 사용할 때만 새 방 생성에 다음 헤더를 함께 지정한다.

```http
X-Onedit-Mode: host-only-v1
X-Onedit-Lifetime: explicit-close-v1
X-Onedit-History: recovery-base-v1
```

생성 응답의 `history` 및 `shared/status`의 `history`·`extensions`를 확인한다.
기존 방과 독립판은 원래 판본·복원 정책을 유지한다. 이 방에서는 제출본과
정식 판본의 보관·복원을 Host가 담당한다. 세부 시점 복원은 제공하지 않는다.

1. Host 서버에서 방별 정식 저장을 직렬화한다. 현재 status의
   `room,source,generation,edition,revision,head`로 기존 `shared/export`를 호출하고
   반환 식별자와 실제 HWPX의 SHA-256을 확인한다. 내보내기는 저장 확인이 아니다.
2. 권한·기준 판본을 재확인하고 파일·판본·저장자·시각을 Host에서 확정한다.
   실패·취소 시 확인을 보내지 않는다.
3. 성공 후에만 같은 소유자 인증으로 `POST /r/{room}/shared/confirm-save`를
   호출한다. 기존 인증 및 Origin, `X-Onedit-Room: 1`과 JSON 형식을 유지한다.
   본문은 1번에서 고정한 여섯 필드와 `sha`(소문자 64자리)이다.
   응답은 `{confirmed:true,head,sha,base}`이다. base는 장애 복구 기준점이며
   더 뒤에서 이미 자동 확정될 수 있다. 같은 확인은 재시도할 수 있다.
   방당 마지막 내보내기 한 건만 확인 대기한다. 409 STALE_SAVE이면 이미 저장한
   판본을 재생성하지 말고 해당 영수증과 최신 상태를 대조한다. 확인을 재시도할
   때 새 head를 넣지 않는다. 사용자 세션·브라우저에 소유자 키를 주지 않는다.

head는 방 전체에서 증가한다. 새로 입장할 때 status에서 edition과 revision을
다시 읽는다. 기존 활성 세션과 이력이 없는 시점에는 복구한 head가 edition이 되고
revision은 0부터 이어진다. 원본 source는 유지한다. 과거 위치·선택·승인·미전송
연산을 새 기준점에 재적용하지 않는다. 같은 문서 및 권한으로 열리는 이전
기준점의 암호화 텍스트 임시본은 백업만 허용한다. 권한 회수나 draftVersion
변경 시 기존 접근 차단을 유지한다.

서버는 일반 입력 512건 또는 누적 약 1 MiB에 도달하면 검증한 HWPX와
후속 차이만 남긴다. 구조 변경, 여러 범위에 걸친 취소 등 단일 문단 차이로
정확히 표현할 수 없는 작업은 즉시 기준본을 만든다. SQLite 원장·기준본·
정리 작업은 같은 트랜잭션으로 확정한다. 자동 기준본은 정식 판본이 아니다.
활성 창에서만 자기 작업을 취소한다. 작업자 교체 시 동시 편집 검증에 필요한
현재 세션 기록을 메모리에 한시 보관한다. 재개 캐시 한도는 방당 64 MiB,
전체 128 MiB이다. 한도를 넘긴 상태에서 작업자가 교체되면 재입장이 필요하다.

### 2.0.39 서버 내부 처리

Host 계약과 저장 확인 절차는 2.0.38과 같다. 복구 기준본 정책을 선택한 방에서만
이미 대기하는 서로 다른 편집자의 짧은 일반 입력을 최대 다섯 건씩 순서대로
검증해 한 트랜잭션으로 기록한다. 기다리는 타이머를 추가하지 않는다.
각 작업의 식별자, 순번, 거절 결과와 취소 단위는 독립적이다. 모든 수락 건은
SQLite FULL 커밋 이후에만 알린다.

512건 또는 약 1 MiB에 이르면 확정된 변경분을 독립 문서에 투영한다.
실제 내보내기와 바이트가 일치하고 내용·서식과 재열기 검증을 통과한
접두 구간만 정리한다. 작업자가 바쁘거나 검증에 실패하면 기존 변경분을
유지한다. 1,024건 또는 약 2 MiB까지 완료되지 않으면 동기 검증으로
전환한다. 단일 문단에 표현할 수 없는 구조 변경은 계속 즉시 검증한다.

서버 내부 runtimeStats().pool의 bases는 지연 검증 완료·실패 및 즉시 검증
건수를 집계한다. commits.maxCommitMs와 commits.commitOver100Ms는
쓰기 전용 작업자의 SQLite COMMIT 최대 소요 시간과 100ms 이상 발생 횟수다.
문서 원문이나 사용자 식별자는 수집하지 않는다.

### 2.0.40 서버 내부 처리

이 절은 2.0.39의 동시 입력 처리와 주기적 기준본 정리를 갱신한다.
Host 요청과 응답은 유지한다. 같은 방에서 최근 입력이 겹친 경우에만
짧은 일반 입력을 최대 여섯 건까지 한 I/O 순회에서 모은다.
전송 순번과 권한은 개별 검사하고 SQLite FULL 확정 후 기존 프레임을 그대로 보낸다.

편집 작업자는 주기적 기준본을 검증한다. 검증된 구간의 저장과 정리는
전용 기록 작업자가 다음 입력과 같은 트랜잭션에서 수행한다. 후속 입력이
없으면 별도 기록으로 마무리한다. 정식 판본과 복구 기준본은 구분한다.
기준본 검증과 기록 사이에 종료되면 확정된 변경 기록으로 복구한다.

서버 내부 runtimeStats().pool.stages는 방 안의 순서 대기(mailbox),
작업자 큐(queue), 메시지 전달부터 실행 시작까지(dispatch), 실행(work),
스레드 CPU(cpu), 실행 중 CPU 외 경과시간(nonCpu), 회신 전달(return)을 집계한다.
commits.stages에는 기록 작업자의 각 구간과 SQLite 쓰기 잠금 획득(lock),
확정(commit)이 포함된다. 시간 단위는 ms이며 lock·commit은 work에 포함된다.
CPU 사용량을 제공하지 않는 Node 환경에서는 cpu와 nonCpu가 생략된다.
nonCpu에는 I/O와 스케줄링이 함께 포함되며 commit은 디스크 장치만의 시간이 아니다.
각 단계는 건수, 누적, 최대, 100ms 이상 횟수만 집계하며 문서 내용과 사용자 ID를 남기지 않는다.

## 2.0.44 공동편집 서버

기본 설정에서는 브라우저별 보관 개수, 서버 등록 누계, 활성 방 수에 고정 상한을 적용하지 않는다. 기존 `roomLimit` 또는 `ONEDIT_ROOM_LIMIT`을 설정한 운영자는 기존 정책을 유지한다. 기본 동작을 사용하려면 이 설정을 생략한다. 방별 참여자 수, 권한, 초대 만료와 저장 정책은 유지한다.

`startWorkspace`의 `connectionLimit`은 서버의 동시 WebSocket 연결 예산이다. 독립 웹 개발 후보는 기존 연결 예산 3,300개와 상주 문서 상한 300개를 유지한다. 등록 및 입장 가능 여부는 디스크, 짧은 시간의 요청량, 전송량과 실행 중인 작업 등 실제 자원 상황의 영향을 받는다. 이는 동시 처리 성능을 보장하지 않는다.

## 2.0.43 공동편집 서버

호스트 요청 형식과 저장 승인 절차는 그대로다. 서버는 공용 Core 컴파일과 작업자 초기화를 병행한다. 검증을 마친 모듈을 받기 전에는 문서를 열지 않는다. 편집 중 단일 쪽의 일반 셀에서 양 끝의 커서 위치를 확인할 때 그 검사 안에서만 같은 조판 결과를 읽는다. 수정과 저장 사이에는 공유하지 않는다.

복구 기준본이 확정된 방은 재시작 시 원본 해시, 문서와 권한 결속, 기준본과 후속 입력의 검증을 거친다. 이때 사용하지 않는 초기 원본을 다시 내보내는 과정만 생략한다. 매크로나 첨부 개체가 있는 원본, 복구 기준본이 없는 방에는 기존 검증을 모두 적용한다. 기존 운영 방의 런타임 고정 및 버전 전환 규칙은 변경하지 않는다.

### Linux glibc 서버의 메모리 회수 설정

Linux glibc에서 새 서버를 시작할 때 `sh start-workspace-linux.sh --new`, 같은 서버를 다시 열 때 `sh start-workspace-linux.sh --resume work-XXXXXX`로 실행할 수 있다. 기존 Node 실행 파일과 인자·시그널을 그대로 사용한다. 이미 정한 환경 변수는 우선하며 glibc를 확인하지 못하면 추가 설정을 적용하지 않는다.

별도의 Host 실행기가 서버를 불러오는 경우 같은 효과를 내려면 해당 Node 프로세스를 시작하기 전에 그 프로세스에만 `MALLOC_ARENA_MAX=2`, `MALLOC_TRIM_THRESHOLD_=131072`를 설정한다. glibc가 여러 스레드에 따로 잡는 메모리 영역 수와 사용이 끝난 힙을 돌려주는 기준이다. 문서, 작업자 수, 전체 메모리의 상한을 정하는 값은 아니다. 프로세스 시작 후 JS에서 바꿔도 이미 할당자가 초기화돼 있다. 다른 할당자나 많은 CPU를 쓰는 환경은 효과와 경합을 따로 측정한다. 기존 `node start-workspace.mjs` 실행법과 배포 설정은 그대로 유지한다.

### 기본 상주 수와 최대 상주 수

기존 `maxDocs` 또는 `slots`는 계속 절대 상한이다. 기본값은 기존과 같다. `startWorkspace` 호출 시 선택적으로 `residentTarget`을 더 작게 지정하면 문서 수만으로 최근 작업을 밀어내는 현상을 줄일 수 있다. 단독 웹 실행 설정의 개발 후보는 작업자 2개, 기본 96문서, 최대 300문서, 각 240MiB를 사용한다. 갈피 호스트 설정은 자동 변경되지 않는다.

작업자별 문서 추정 비용과 WASM 용량, 사용 중인 JS 힙을 보수적으로 더한다. 합계가 예산의 절반 이하면 추가 보관을 허용하고 75% 이상이면 기본 수로 축소한다. 중간 구간에서는 직전 정책을 유지한다. 총합은 중복 계상이 가능하고 프로세스 RSS 보장값이 아니다. 기존 추정 비용 상한은 항상 적용한다. 기본 수를 넘은 문서는 유휴 시간의 3분의 1이 지나면 다음 정리 시 사용이 오래된 순서로 회수한다. 대기·기록·복구 기준본 확정 중인 방은 이 정리에서 제외한다.

상한에 도달하면 새로 읽은 문서 한 개를 먼저 교체 후보로 두고, 다시 입력이 들어오면 일반 문서처럼 유지한다. 오래된 문서를 계속 보호하지 않도록 연속 교체가 작업자의 최대 문서 수에 도달하면 가장 오래 사용하지 않은 문서로 교체 대상을 바꾼다. 서버의 저널, 실행 취소 정보, 저장 검증, 권한 및 방별 처리 순서는 유지한다.

### 2.1.11 글꼴과 클립보드

공동편집 iframe도 개인 편집과 같은 [설치 글꼴 및 붙여넣기 정책](../../sdk/EXTERNAL-HOST.md)을 사용합니다. 공개판에는 시험용 글꼴이 포함되지 않습니다. 사용자 동작으로 시작한 감지는 취소·재시도가 가능하며 클립보드 읽기 권한이 없으면 편집기가 붙여넣기 단축키를 안내합니다.

## 2.1.21 · 공동편집 HTTPS 대체 연결

Host 1.0 / wire 2와 입장권·승인·저장 절차를 유지한다. 신규 런타임에서는 별도의 WebSocket 대체 스크립트를 삽입하지 않는다. 편집기와 같은 출처에서 기존 WSS 업그레이드와 같은 경로로 POST도 프록시한다. 일반 방은 `/r/{36자리 소문자 hex}/live`, 단일 방은 `/live`를 쓴다. 브라우저는 HTTPS와 루프백 시험 환경에서만 대체 경로를 사용한다.

- 최초 개통 전 네트워크 실패 또는 연결 중 2.5초 경과 시에만 전환한다. 업그레이드를 미리 시도해도 기존 승인 전에는 입장 요청을 보내지 않는다. 개통 후 장애와 적용 여부가 불명확한 작업은 기존 편집기 복구 절차로 넘긴다. 브라우저가 업그레이드 실패 사유를 감출 수 있으므로 프록시는 POST에도 세션·방·권한과 Origin 검사를 적용해야 한다.
- `Content-Type: application/octet-stream`과 `X-Galpi-Live: enter`로 첫 프레임을 보낸다. 201 응답의 `X-Galpi-Channel` 64자리 소문자 hex를 후속 요청 헤더에 사용한다. 입장 요청과 응답에 모두 `X-Galpi-Batch: 1`이 있을 때만 batch를 사용한다. 그 외에는 text/binary 단건 전송을 유지한다.
- 동시 요청은 poll 한 건과 쓰기 한 건까지다. `X-Galpi-Seq`는 각 방향에서 1부터 시작해 요청마다 1 증가한다. 읽기는 200 및 종류 헤더 또는 유휴 204, 쓰기는 204를 반환한다. 편집 확정은 기존 commit으로 확인한다. 프록시에서 POST 재시도와 캐시를 끄고 유휴 poll은 10초 내에 반환한다.
- batch는 종류 1바이트(1 UTF-8 text, 2 binary), 원문 바이트 수 4바이트(big endian), 원문 순서로 반복한다. 헤더 포함 512KiB와 32프레임 이내다. 큰 단건은 기존 개별 한도를 따른다. 손상된 묶음은 전체를 거부한다.
- `close`는 순번 없이 채널을 해제하고 204로 응답한다. 취소한 poll과 미완료 입장을 정리한다. 401/403은 인증·권한 거절이다. 선택적으로 409와 `X-Galpi-Close`의 4008(자리 비움)·4009(정원 초과)를 전달할 수 있다. 정상 방 종료는 인증된 대기 poll에 한해 200, text, `X-Galpi-Close: 1000`과 기존 closed 제어 메시지 한 건을 반환할 수 있다. 종료 시 대기 중이던 문서 데이터는 전송하지 않는다.

## 2.1.22 · 선택적 HTTPS 연속 수신

입장과 전송의 기준은 2.1.21과 같다. 기존 프록시도 사용하는 `X-Galpi-Batch: 1` 방식에는 연속된 일반 본문 편집의 중복 화면 갱신을 줄였다. 이때도 편집별 순번·검증·승인 및 개인 실행 취소 단위는 유지한다.

- enter 요청과 201 응답에 `X-Galpi-Batch: 1`과 `X-Galpi-Stream: 1`이 모두 있어야 연속 수신을 사용할 수 있다. 그 뒤에도 개별 poll에 `X-Galpi-Stream: 1`이 있을 때만 허용한다. 첫 poll은 기존 형식을 사용한다. 별도 새 경로와 추가 입장은 없다. 전송과 poll의 순번은 각각 HTTP 요청마다 1씩 증가한다.
- 일반 poll과 동일하게 첫 데이터가 준비될 때까지 기다린다. 응답은 200, `X-Galpi-Live: stream`, `Content-Type: application/octet-stream`, `Cache-Control: no-store, no-transform`, `X-Accel-Buffering: no`를 사용한다. 프록시 압축·버퍼링·재시도를 끈다. 전달 직전에 권한을 매번 확인한다. 전체 응답이 한 청크로만 도착하면 클라이언트는 같은 채널에서 다음 요청부터 일반 poll을 사용한다.
- 1바이트 종류와 4바이트 big-endian 바이트 수 다음에 해당 길이의 내용을 보낸다. 종류 1은 UTF-8 text, 2는 binary, 3은 기존 batch이다. 레코드가 HTTP 청크 경계에서 나뉠 수 있다. 각 레코드가 완전하면 즉시 전달한다. 각 batch의 기존 한도를 지키며 첫 전송 후 900ms, 데이터 레코드 64개, 페이로드 합계 1MiB 중 먼저 도달한 한도에서 응답을 끝낸다. 이를 넘는 큰 단건은 별도 일반 poll로 보낸다. 유휴 204, 기존 단건 및 batch 응답도 계속 지원한다.
- 정상 수신 주기 종료는 종류 0과 길이 0으로 알린다. 방 종료는 4와 기존 closed JSON 한 건(최대 1,024바이트), 권한 회수·유휴·정원은 5와 ASCII 4003·4008·4009 중 하나로 알린다. 종료 레코드를 끝으로 HTTP 응답을 마친다. 종류 4·5를 받으면 새 쓰기와 poll을 중단한다. 종료 표시 없이 끊어진 응답은 기존 끊김·이력 대조 경로를 따른다. 응답을 시작하기 전 거부에는 기존 HTTP 오류 코드를 사용한다.

## 2.2.18 · 공동편집 반영 주기

- WSS와 HTTPS가 같은 처리 정책을 쓴다. 일반 쓰기를 확정한 뒤 서버는 해당 방의 처리 시간과 뒤에 기다리는 작업 수에 따라 commit의 선택 속성 `pressure`에 1 또는 2를 보낼 수 있다. 사용자가 입력한 내용, 다른 방 정보, 권한, 작업 원장에 포함되지 않는다. 기존 클라이언트는 이를 무시할 수 있다. Host 1.0 / wire 2의 호출 및 승인 계약은 그대로다.
- 첫 입력은 즉시 보낸다. 같은 문단·서식·실행 취소 묶음에서 연속으로 입력한 미전송 문자만 합친다. 다른 사람이 함께 입력하거나 방이 혼잡할 때는 첫 미전송 글자부터 시간을 잰다. 추가 입력이 전송 기한을 늦추지 않는다. 이미 도착한 동료의 일반 문자 삽입은 해당 전송 시점까지 함께 기다릴 수 있다. 저장 전에는 대기 중인 전송을 깨우되 확정되지 않은 변경을 저장 처리하지 않는다. 취소·재실행, 구조 변경, 한글 조합 확정, 권한 회수에 타이머를 추가하지 않는다.
- 여유·동시 입력·혼잡 시 전송과 동료 화면 갱신의 기준 간격은 각각 100/200/300ms, 커서 이동의 간격은 350/500/750ms다. 최근 확정 응답이 늦었으면 동료 화면 갱신 추가 대기를 줄인다. 클라이언트의 실제 조판 시간과 네트워크·서버 대기는 보장할 수 없다.
- 작업자 한 명에 상주 방 편집과 다른 작업이 함께 대기하면 일반적으로 편집을 최대 8번 먼저 처리한다. 앞서 도착한 다른 실행 가능 작업이 100ms 이상 기다렸으면 편집을 최대 4번 처리하고 차례를 넘긴다. 같은 방의 기록 순서와 디스크 확정 조건은 유지한다.
