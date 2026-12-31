# Connect an existing chat service

Use the Onedit Host SDK and compatible editor runtime from the same distribution. The editor opens and edits the document in its iframe. The chat service owns authentication, the user approval screen and the call to its model.

Run the SDK package's local reference example with the packaged browser runtime.

```sh
node sample/stage-editor.mjs /path/to/onedit-runtime/runtime ./editor
node sample/local.mjs ./editor
```

The example serves two loopback origins, uses synthetic fixtures and simulates the model. Open the URL printed by the server and select **연결**. Use the **파일 열기** and **파일 열기 검토** controls to approve a fixture, edit it in the iframe, select text, capture the selection, review the proposal, and download HWPX.

## Bring your own server

Use the exact editor and host origins. Issue a short-lived session proof and authorize the requested scopes on the editor server. Enable checked open on the server and include `checkedOpen: true` in `OneditHostClient.connect`. Check `getCapabilities` for `openDocument` before enabling the file action.

For `openDocument`, calculate the byte length and SHA-256 of the original file. Use `openApprovalDigest` with the operation ID, current binding, file metadata and expiry. Have your server issue the proof after the user confirms. The native checked parser must accept the file before the iframe adopts it. An unsuitable file leaves the current document in place.

After the user edits and selects text, provide the current binding to `captureSelection`, then call `readSelection`. Pass the selected text and any user-authorized context to your existing model server. Keep its credentials on that server. Use the returned replacement in `previewEdits` and show the before/after text to the user. Issue approval bound to the exact proposal digest and document revision, then call `applyProposal`. `revisePinnedSelection` in the local example uses these same methods and accepts a callback for your model server.

The supported multi-paragraph selection stays in one body flow or one cell, including a merged cell. Supply one replacement line per selected paragraph. Each paragraph keeps its own character and paragraph formatting. A range spanning different character styles within one paragraph, separate cells, or structural controls is refused. Use a fresh capture after another edit changes the document revision.

Use `undo` and `redo` with a fresh binding. With `exportDocument({format: 'hwpx'})`, verify the returned byte length and SHA-256 before persisting. Send `acknowledgeSave` only after your own persistent storage accepts that revision. A browser download alone does not acknowledge the save. The local example's `tests/browser.mjs` exercises the SDK and browser with synthetic files.

## 1.5.0 선택 확장

세션을 연결할 때 필요한 권한만 추가하고 서버에서 메서드별로 허가하세요. 기존 선택 수정은 추가 권한 없이 그대로 동작합니다.

- `targets-v1`과 `read`, `edit`가 모두 필요합니다. 서버가 허용한 범위에서만 `listTargets`를 호출하고 사용자가 확인한 문단 하나의 ID를 `pinTarget`으로 고정하세요. 문서가 바뀌거나 대상이 모호하면 다시 조회합니다. 기존 Snapshot 미리보기와 승인 절차를 유지합니다.
- `release-export-v1`과 `save`를 허용한 세션에서만 다운로드 후 또는 저장 실패가 확정된 경우 다음처럼 처리합니다. 서버는 세션과 현재 문서 및 exportId를 검증합니다. 실제 저장에 성공한 경우에는 서버의 저장 증명으로 `acknowledgeSave`를 호출합니다.

```ts
const {binding} = await client.request('getState', {});
const file = await client.request('exportDocument', {format:'hwpx'}, {binding});
try {
  await download(file.bytes);
} finally {
  const current = await client.request('getState', {});
  await client.request('releaseExport', {exportId:file.exportId}, {binding:current.binding});
}
```

### 공동편집 최초 연결의 문서 준비 시간 (2.1.10)

기존 `OneditHostClient.connect` 호출을 그대로 사용합니다. `/ai/live/`에서 입장 응답의 원본 해시, 문서, 권한과 티켓 형식이 일치하면 편집기는 현재 전용 포트에 한 번만 `{...version, type: "live-load-v1", sessionId, connectId}`를 전송합니다. `connectId`는 연결 요청 ID이며 이 신호에는 `requestId`가 없습니다. SDK가 같은 포트로 같은 식별자의 `live-load-ack-v1`을 회신해야 준비 시간이 연장됩니다. 이 메시지는 포트 제어용으로, 입장 완료나 편집 권한을 뜻하지 않습니다. SDK가 처리하므로 호스트는 `connect`의 성공 응답을 기다립니다.

- 기존 입장 요청의 8초, 승인 확인의 9초, 신호 전 SDK 대기의 10초는 유지합니다. 확인된 문서의 열기와 동기화에는 편집기 30초, SDK는 신호 수신 후 32초를 한 번 허용합니다. 기존의 소켓 입장 응답 대기 20초, 일반 요청, 자격과 입장권 만료 시각은 그대로입니다. 구 SDK 또는 구 런타임과 조합하면 기존 10초 대기가 적용됩니다.
- 호스트 자체의 짧은 연결 타이머로 SDK를 앞서 취소하지 마세요. 취소 시 대기 중인 iframe을 폐기하고, 원시 포트 사용 시 같은 세션의 기존 `disconnect`도 전송합니다. 포트만 닫아서는 취소를 보장할 수 없습니다. 실패한 연결을 자동으로 재시도하거나 입장권을 재사용하지 마세요. 사용자가 다시 요청할 때 새 프레임과 새 인가를 사용합니다.
- `PERMISSION_DENIED`는 입장 거절, 만료 또는 회수를 포함합니다. `TIMEOUT`은 제한 시간 초과, `SESSION_CLOSED`는 연결 중단, `SOURCE_MISMATCH`는 원본 확인 실패, `UNSUPPORTED_UNSAFE_FILE`은 안전하게 열 수 없는 문서를 나타냅니다. 실패 시 편집을 시작하지 마세요.

### 설치 글꼴 및 붙여넣기 (2.1.11)

일반 임베드는 별도 옵션이 필요 없습니다. 설치 글꼴은 환경 설정에서 사용자가 다시 확인을 누르면 조회합니다. 로컬 글꼴을 허용하는 호스트는 iframe의 기존 allow 정책에 local-fonts를 추가하고 브라우저와 상위 응답 정책에서 허용하세요. 거절하거나 지원하지 않으면 이름 기반 조회와 제공 가능한 대체 글꼴을 사용합니다. 원래 문서의 글꼴 지정은 바뀌지 않습니다. 목록 확인은 취소하거나 닫을 수 있고 15초가 지나면 다시 시도할 수 있습니다. 브라우저 자체의 권한창은 브라우저에서 닫아야 할 수 있습니다.

2.2.22에서는 브라우저가 반환한 계열명·전체 이름·PostScript 이름을 기존 목록 정책에 따라 검색할 수 있습니다. 이름표를 읽을 때는 문서에서 쓰는 계열의 대표 스타일과 직접 지정한 이름을 우선 확인합니다. 설치 목록은 매번 다시 조회합니다. 현재 탭에서 본 글꼴의 계열명·전체 이름·PostScript 이름·스타일이 모두 같으면 검증한 별칭을 다시 사용합니다. 실제 파일을 등록할 때는 별도로 내용과 식별자를 확인합니다. 파일을 교체했는데 네 이름이 그대로이고 지역화 별칭만 바뀌었다면 감지 목록을 초기화한 뒤 다시 확인하세요.

공개판은 사용자가 허용한 로컬 글꼴과 배포용 글꼴을 사용합니다.

클립보드 읽기 거절 시 편집기가 Ctrl+V 또는 ⌘V를 안내합니다. 부모 화면에서 같은 안내를 추가할 필요가 없습니다. SDK, 저장 및 승인 계약은 그대로입니다.

### Optional host document bar (2.2.9)

For a personal editor whose parent already displays the file name, dirty state and Save button, include both tags in the iframe response before startup.

```html
<meta name="onedit-host-save" content="request-v1">
<meta name="onedit-host-document-bar" content="external-v1">
```

Use the normal allowed origin and a granted read/edit/save connection. Keep the existing
onedit-save-request-v1 listener with origin, frame and session checks. Only the duplicate
title row and toolbar Save icon disappear in an editable personal session. Exceptional
file status remains available. Read-only, standalone, disconnected and live workspaces
keep their normal chrome. Older runtimes ignore the new tag. No SDK method or permission
changes. The host must continue to handle Ctrl+S, export, acknowledgement and dirty protection.
