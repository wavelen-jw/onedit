import { bindModalNavigation, closeEditorDialog, showDocumentEditingDialog } from './editor-popup-focus.js';
import type { InlineTableRecoveryRequired } from './inline-table-recovery.js';

export function mountInlineTableRecoveryDialog(doc: Document, execute: (action: () => void) => void) {
  const dialog = doc.createElement('dialog');
  dialog.id = 'inline-table-recovery';
  dialog.setAttribute('aria-labelledby', 'inline-table-recovery-title');
  dialog.setAttribute('aria-describedby', 'inline-table-recovery-description');
  dialog.innerHTML = `
    <form>
      <h2 id="inline-table-recovery-title">잘린 표 복구</h2>
      <p id="inline-table-recovery-description">표를 여러 쪽에 나누려면 ‘글자처럼 취급’을 해제해야 합니다. 복구하면 셀 크기를 그대로 두고 표 앞뒤 본문을 별도 문단에 배치합니다.</p>
      <menu>
        <button type="button" data-dialog-initial>취소</button>
        <button type="submit" class="primary">복구</button>
      </menu>
    </form>`;
  doc.body.append(dialog);
  const form = dialog.querySelector('form')!;
  bindModalNavigation(form, dialog);
  let pending: InlineTableRecoveryRequired | undefined;
  form.querySelector<HTMLButtonElement>('button[type="button"]')!.onclick = () => closeEditorDialog(dialog);
  dialog.addEventListener('close', () => { if (!dialog.open) pending = undefined; });
  form.onsubmit = event => {
    event.preventDefault();
    if (!dialog.open || !pending) return;
    const action = pending.apply;
    pending = undefined;
    closeEditorDialog(dialog);
    execute(action);
  };
  return (recovery: InlineTableRecoveryRequired) => {
    if (dialog.open) return;
    pending = recovery;
    showDocumentEditingDialog(dialog);
  };
}
