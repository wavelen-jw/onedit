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
