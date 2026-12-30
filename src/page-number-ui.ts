import { editorFeedbackText } from "./editor-feedback-text.js";
import { setViewAttribute } from "./view-menu-presentation.js";
import { hasOpenDialog } from "./dialog-support.js";
import { bindModalNavigation, closeEditorDialog, showDocumentEditingDialog } from "./editor-popup-focus.js";
import {menuControlDemanded} from './menu-lifetime.js';
import type { Interaction } from './interaction.js';
import { formatInputGuard, sameFormatTarget } from './integration/a-format-input-guard.js';
import { pageNumberReason, pageNumberTarget, type PageNumberChange } from './page-number.js';

export function mountPageNumber(doc: Document, editor: Interaction, actions: {
  busy: () => boolean; page: () => number; changed: () => void; focus: () => void; error: (e: unknown) => void;
}) {
  const launch = doc.getElementById('page-number-open') as HTMLButtonElement;
  const dialog = doc.createElement('dialog'); dialog.id = 'page-number-dialog'; dialog.className = 'manager-dialog'; dialog.setAttribute('aria-label', '쪽 번호 매기기');
  const form = doc.createElement('form'); form.id = 'page-number-form';
  const title = doc.createElement('h2'); title.textContent = '쪽 번호 매기기';
  const label = doc.createElement('label'); label.textContent = '번호 위치';
  const kind = doc.createElement('select'); kind.name = 'pageNumberPosition';
  for (const [value, text] of [
    ['1','위쪽 왼쪽'], ['2','위쪽 가운데'], ['3','위쪽 오른쪽'],
    ['4','아래쪽 왼쪽'], ['5','아래쪽 가운데'], ['6','아래쪽 오른쪽'],
  ]) {
    const option = doc.createElement('option'); option.value = value; option.textContent = text; kind.append(option);
  }
  label.append(kind);
  const startLabel=doc.createElement('label');startLabel.textContent='시작 번호';
  const start=doc.createElement('input');start.type='number';start.name='pageNumberStart';
  start.min='1';start.max='65535';start.step='1';start.placeholder='이전 구역에 이어서';
  startLabel.append(start);
  const preview = doc.createElement('p'); preview.setAttribute('role', 'status');
  const note = doc.createElement('p'); note.className = 'manager-note'; note.textContent = '현재 구역의 쪽 번호를 설정합니다. 시작 번호를 지정하지 않으면 기존 번호를 유지합니다.';
  const footer = doc.createElement('div'); footer.className = 'manager-footer';
  const ok = doc.createElement('button'); ok.type = 'submit'; ok.id = 'page-number-apply'; ok.textContent = '적용';
  const remove = doc.createElement('button'); remove.type = 'button'; remove.id = 'page-number-remove'; remove.textContent = '쪽 번호 지우기';
  const removeBody = doc.createElement('button'); removeBody.type = 'button'; removeBody.id = 'page-number-remove-body'; removeBody.textContent = '본문 번호 지우기';
  const cancel = doc.createElement('button'); cancel.type = 'button'; cancel.textContent = '취소'; cancel.id = 'page-number-cancel'; footer.append(removeBody, remove, cancel, ok);
  form.append(title, label, startLabel, preview, note, footer); dialog.append(form); doc.body.append(dialog);
  const guard = formatInputGuard(form);
  let captured: ReturnType<Interaction['capture']> | undefined;
  let target: ReturnType<typeof pageNumberTarget> | undefined;
  const blocked = () => actions.busy() || hasOpenDialog(doc, "page-number-dialog");
  const stale = () => !captured || !sameFormatTarget(captured, editor.capture());
  const sync = (force=false) => {
    if(!force&&!dialog.open&&!menuControlDemanded(launch)){
      launch.toggleAttribute('disabled', blocked());
      setViewAttribute(launch, 'title', note.textContent!);
      return;
    }
    const reason = blocked() ? '입력·저장·열린 대화상자를 먼저 마치세요.' : pageNumberReason(editor.adapter, editor.selection);
    launch.toggleAttribute('disabled', !!reason);
    setViewAttribute(launch, 'title', reason || note.textContent!);
    if (!dialog.open) return;
    const message = stale() ? '문서·리비전·선택이 변경되었습니다. 취소 후 다시 여세요.' : reason;
    ok.disabled = kind.disabled = start.disabled = !!message; ok.title = message;
    remove.hidden = target?.state.position == null;
    removeBody.hidden = target?.bodyOffset === undefined;
    remove.disabled = removeBody.disabled = !!message;
    preview.textContent = message || (target
      ? `${target.p.sec + 1}구역 · 현재 ${actions.page() + 1}쪽` : '');
  };
  launch.onclick = () => {
    sync(true); if (launch.disabled || dialog.open) return;
    try {
      captured = editor.capture();
      target = pageNumberTarget(editor.adapter, captured.selection);
      start.value=String(target.state.start??'');
      start.placeholder=target.p.sec===0?'기본값 1':'이전 구역에 이어서';
      kind.value = [1, 2, 3, 4, 5, 6].includes(target.state.position ?? 0) ? String(target.state.position) : '5';
      guard.open();
      doc.querySelectorAll('#main-menu details[open]').forEach(d => d.removeAttribute('open'));
      showDocumentEditingDialog(dialog); sync(); kind.focus();
    } catch (error) { actions.error(error); }
  };
  const close = () => { guard.close(); captured = undefined; target = undefined; closeEditorDialog(dialog); };
  guard.bindCancel(cancel, close);
  dialog.addEventListener('close', () => { if (dialog.open) return; guard.close(); captured = undefined; target = undefined; sync(); });
  const apply = (change: PageNumberChange) => {
    if (!guard.ready()) return;
    try {
      if (blocked() || stale()) throw Error('문서·선택 또는 처리 상태가 변경되었습니다. 다시 여세요.');
      editor.execute({ type: 'page-number', change }, captured);
      guard.consume(); close(); actions.changed();
    } catch (error) { preview.textContent = editorFeedbackText(error); }
  };
  form.onsubmit = event => {
    event.preventDefault();
    const position=Number(kind.value) as 1 | 2 | 3 | 4 | 5 | 6;
    if(!start.reportValidity())return;
    apply(start.value ? {position,start:start.valueAsNumber} : {position});
  };
  remove.onclick = () => apply({position: 0});
  removeBody.onclick = () => {
    if (target?.bodyOffset !== undefined) apply({removeBody: target.bodyOffset});
  };
  bindModalNavigation(form, dialog);
  const observer = new MutationObserver(()=>sync()); observer.observe(doc.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
  sync(); return { sync };
}
