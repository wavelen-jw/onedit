import { editorFeedbackText } from "./editor-feedback-text.js";
import { closeEditorDialog, showDocumentEditingDialog } from "./editor-popup-focus.js";
import type { HwpBodyClipboard, HwpDocument, OneditPrivateFormatSnapshotV1 } from "../development/core/rhwp.js";
import { RhwpAdapter } from "./adapter.js";
import { coreRuntimeIdentity, fragmentForDocument, siblingDocument } from "./core-runtime.js";
import { formatSnapshotCoreSha256, formatSnapshotOptIn } from "./format-snapshot-binding.js";
import { hasSelectedCoreAdmission } from "./root-editor-core-binding.js";
import {activeWorkset} from './active-workset.js';
import type { SelectionRead } from "./menu-read.js";
import type { Interaction } from "./interaction.js";
import {recordTableRefusal,UnsupportedTableOperation} from './table-capability.js';
import { type Position, type Props, nested, ordered, samePosition } from "./model.js";
import { formatInputGuard, sameFormatTarget } from "./integration/a-format-input-guard.js";

export type FormatCopyMode = "char" | "paragraph" | "both" | "cell";
type CellCopyParts = { properties: boolean; border: boolean; background: boolean };
type TextFormatTransfer = { mode: Exclude<FormatCopyMode, "cell">; bytes: Uint8Array };
type FormatClipboardEntry = { stamp: number; transfer?: TextFormatTransfer };
const MAX_FORMAT_TRANSFER_BYTES = 64 * 1024;

export type FormatCopySample = {
  documentId: string; revision: number; mode: FormatCopyMode;
  source?: Readonly<{position:Position; cell?: CellCopyParts}>;
  character?: Props; paragraph?: Props;
  transfer?: TextFormatTransfer;
  snapshot?: Readonly<{ native: HwpDocument; transfer?: HwpBodyClipboard; value?: OneditPrivateFormatSnapshotV1;
    paragraphOnly?: OneditPrivateFormatSnapshotV1; cell?: OneditPrivateFormatSnapshotV1 }>;
};
function allowsFormatSnapshot(editor: SelectionRead) {
  return formatSnapshotOptIn() &&
    coreRuntimeIdentity(editor.adapter.doc)?.sha256 === formatSnapshotCoreSha256;
}
export function formatCopySelectionReason(editor: SelectionRead) {
  const s = editor.selection;
  if (s.kind === "object" || s.kind === "table")
    return "본문이나 표 셀에서 모양을 복사할 위치 또는 적용할 블록을 선택하세요.";
  if (nested(s.focus) && !allowsFormatSnapshot(editor))
    return "이 문서 편집 환경에서는 중첩 셀의 모양을 복사할 수 없습니다.";
  return "";
}

function formatAddress(a: RhwpAdapter, p: Position) {
  const owner = a.clipboardTarget(p);
  return {
    section: owner.sectionIndex, paragraph: owner.parentParaIndex,
    path: owner.path, expectedTargetId: owner.expectedTargetId,
  };
}

function captureTextFormatTransfer(a: RhwpAdapter, p: Position, mode: TextFormatTransfer["mode"]) {
  const capture = (doc: HwpDocument, target: ReturnType<typeof formatAddress>, offset: number) => {
    const clip = doc.oneditPrivateCaptureTextFormatTransferV1(JSON.stringify({target, mode, offset}));
    try { return clip.toFragmentBytes(); }
    finally { clip.free(); }
  };
  const offset = a.textOffset(p);
  try { return capture(a.doc, formatAddress(a, p), offset); }
  catch (error) {
    if (p.kind !== "body" || !a.text(p) || a.hasBodyLayoutObject(p) ||
        !["unsupportedFont", "unsupportedTab", "unsupportedRawDefinition"].includes(editorFeedbackText(error))) throw error;

    // New documents start from a native HWP template. Its raw format records
    // can be normalized by the same bounded text-fragment export as Ctrl+C.
    // The temporary character stays local; only the resulting style is shared.
    const start = Math.max(0, offset - 1);
    const clip = a.doc.captureBodyClipboard(p.sec, p.para, a.logical(p, start), p.para, a.logical(p, start + 1));
    try {
      const view = siblingDocument(a.doc, clip.toFragmentBytes());
      try {
        const probe = new RhwpAdapter(view), first = {kind:"body" as const, sec:0, para:0, offset:0};
        return capture(view, formatAddress(probe, first), 1);
      } finally { view.free(); }
    } finally { clip.free(); }
  }
}

export function captureFormatCopy(editor: Interaction, mode: FormatCopyMode, cell?: CellCopyParts): FormatCopySample {
  if (!["char", "paragraph", "both", "cell"].includes(mode)) throw Error("지원하지 않는 모양 복사 항목입니다.");
  const reason = formatCopySelectionReason(editor); if (reason) throw Error(reason);
  const s = editor.selection;
  let p = s.focus;
  if (s.kind === "text" && !samePosition(s.anchor, s.focus)) {
    // The same first selected character is sampled for either drag direction.
    // Native snapshots take the position just after the sampled character.
    const [first, last] = ordered(s.anchor, s.focus);
    if (first.offset >= editor.adapter.length(first) || (first.para === last.para &&
        first.kind === "body" && editor.adapter.textOffset(first) === editor.adapter.textOffset(last)))
      throw Error("모양을 복사할 첫 글자를 선택하세요.");
    p = {...first, offset:first.offset + 1};
  } else if (s.kind !== "caret") throw Error("원본 글자 바로 뒤에 커서를 두세요.");
  // Retain text formatting locally, including the text-free shape fragment
  // needed when a native template cannot provide a document snapshot.
  // This does not enable inter-window sharing or cell-property capture.
  const localText = mode !== "cell" && !cell &&
    hasSelectedCoreAdmission(coreRuntimeIdentity(editor.adapter.doc)?.sha256, "editor-format-snapshot");
  return captureFormatAt(editor.adapter,p,mode,cell,formatSnapshotOptIn() || localText);
}

// A shared command carries the identity of an admitted source, never a
// process-local shape id, a native handle, or a foreign document snapshot.
export function captureFormatAt(a:RhwpAdapter,p:Position,mode:FormatCopyMode,cell:CellCopyParts|undefined,snapshot:boolean) {
  a.validate(p);
  if (mode !== "cell") a.assertTextOnly(p);
  if ((mode === "cell" && !cell) || (cell && (p.kind !== "cell" || !snapshot)))
    throw Error("셀 모양을 복사할 수 있는 표 셀에 커서를 두세요.");
  if (cell && !Object.values(cell).some(Boolean))
    throw Error("복사할 셀 모양을 하나 이상 선택하세요.");
  const sample: FormatCopySample = { documentId: a.documentId, revision: a.revision, mode,
    source:{position:structuredClone(p),...(cell?{cell:{...cell}}:{})} };
  if (mode === "char" || mode === "both") {
    // At the paragraph start, use its first character (or the existing empty
    // paragraph insertion format). Else keep the preceding-character rule.
    // Never cross a paragraph/cell boundary or subtract from offset zero.
    const at = p.offset === 0 ? 0
      : p.kind === "body" ? a.logical(p, a.textOffset(p) - 1) : p.offset - 1;
    sample.character = structuredClone(a.charProps({ ...p, offset: at }));
    if (!Number.isSafeInteger(sample.character.charShapeId)) throw Error("글자 모양 참조 조회 실패");
  }
  if (mode === "paragraph" || mode === "both") {
    sample.paragraph = structuredClone(a.paraProps(p));
    if (!Number.isSafeInteger(sample.paragraph.paraShapeId)) throw Error("문단 모양 참조 조회 실패");
  }
  if (snapshot) {
    if (coreRuntimeIdentity(a.doc)?.sha256 !== formatSnapshotCoreSha256) throw Error("이 버전에서는 모양을 보관할 수 없습니다.");
    const request = {
      target: formatAddress(a, p),
      mode, offset: p.kind === "body" ? a.textOffset(p) : p.offset,
    };
    let value: OneditPrivateFormatSnapshotV1 | undefined;
    let paragraphOnly: OneditPrivateFormatSnapshotV1 | undefined;
    let cellValue: OneditPrivateFormatSnapshotV1 | undefined;
    try {
      if (mode !== "cell") value = a.doc.oneditPrivateCaptureFormatSnapshotV1(JSON.stringify(request));
      if (mode === "both") paragraphOnly = a.doc.oneditPrivateCaptureFormatSnapshotV1(JSON.stringify({
        target: request.target, mode: "paragraph", offset: 0,
      }));
      if (cell) cellValue = a.doc.oneditPrivateCaptureFormatSnapshotV1(JSON.stringify({
        target: request.target, mode: "cell", offset: 0, cell,
      }));
      sample.snapshot = Object.freeze({ native: a.doc, value, paragraphOnly, cell: cellValue });
    } catch (error) {
      value?.free(); paragraphOnly?.free(); cellValue?.free();
      // Legacy documents can copy the exact shape IDs within the unchanged
      // document. Keep the revision guard used by that existing path.
      if (cell || nested(p) || editorFeedbackText(error) !== "unsupportedDocument") throw error;
    }
    if (mode !== "cell" && !cell) {
      try {
        const bytes = captureTextFormatTransfer(a, p, mode);
        if (bytes.length <= MAX_FORMAT_TRANSFER_BYTES) sample.transfer = { mode, bytes };
      } catch {
        // The exact same-document snapshot can still be used if its definitions
        // cannot be represented in the portable fragment.
      }
    }
  }
  return Object.freeze(sample);
}

function applyTransferredFormat(editor: Interaction, transfer: TextFormatTransfer) {
  const a = editor.adapter, native = a.doc;
  const fragment = fragmentForDocument(native, transfer.bytes);
  try {
    // Read the same guards as a local sample from the checked, text-free carrier.
    const view = siblingDocument(native, fragment.toFragmentBytes());
    try {
      const probe = new RhwpAdapter(view), p = {kind:"body" as const, sec:0, para:0, offset:0};
      const mode = transfer.mode;
      editor.execute({ type: "format-copy", sample: {
        documentId: a.documentId, revision: a.revision, mode,
        character: mode === "paragraph" ? undefined : probe.charProps(p),
        paragraph: mode === "char" ? undefined : probe.paraProps(p),
        snapshot: { native, transfer: fragment },
      } }, editor.capture());
    } finally { view.free(); }
  } finally { fragment.free(); }
}

export function mountFormatCopy(doc: Document, editor: Interaction, hooks: {
  busy: () => boolean; changed: () => void; focus: () => void; feedback: (error: unknown) => void;
}) {
  let sample: FormatCopySample | undefined, target: ReturnType<Interaction["capture"]> | undefined;
  let shared: FormatClipboardEntry | undefined;
  const win = doc.defaultView;
  const channel = win && formatSnapshotOptIn(win) && typeof win.BroadcastChannel === "function"
    ? new win.BroadcastChannel("onedit:text-format-v1") : undefined;
  const discardSample = () => {
    const prior = sample?.snapshot; sample = undefined;
    prior?.value?.free(); prior?.paragraphOnly?.free(); prior?.cell?.free();
  };
  win?.addEventListener("pagehide", e => {
    if (!e.persisted) { discardSample(); channel?.close(); }
  });
  const dialog = doc.createElement("dialog"); dialog.id = "format-copy-dialog";
  dialog.setAttribute("aria-labelledby", "format-copy-title");
  dialog.innerHTML = `<form id="format-copy-form"><h2 id="format-copy-title">모양 복사</h2><fieldset id="format-copy-body"><legend>본문 모양</legend>
<label><input type="radio" name="mode" value="char" checked> 글자 모양</label>
<label><input type="radio" name="mode" value="paragraph"> 문단 모양</label>
<label><input type="radio" name="mode" value="both"> 글자 모양과 문단 모양 둘 다 복사</label></fieldset>
<fieldset id="format-copy-cell" hidden><legend>표 셀 모양</legend>
<label><input type="radio" name="cellScope" value="body" checked> 본문 모양만</label>
<label><input type="radio" name="cellScope" value="combined"> 본문 모양과 셀 모양 둘 다</label>
<label><input type="radio" name="cellScope" value="cell"> 셀 모양만</label>
<fieldset id="format-copy-cell-parts" disabled><legend>복사할 셀 모양</legend>
<label><input type="checkbox" name="properties" checked> 셀 속성</label>
<label><input type="checkbox" name="border" checked> 셀 테두리</label>
<label><input type="checkbox" name="background" checked> 셀 배경</label>
</fieldset></fieldset>
<p>범위를 선택한 뒤 모양 붙여넣기를 실행하세요. 문단 모양만 붙일 때는 해당 문단에 커서를 놓아도 됩니다.</p>
<p id="format-copy-note" role="status"></p><footer><button type="button" data-format-copy-cancel>취소</button><button type="submit">복사</button></footer></form>`;
  doc.body.append(dialog);
  const status = doc.createElement("span"); status.id = "format-copy-status"; status.setAttribute("role", "status");
  doc.getElementById("toolbar")?.append(status);
  const form = dialog.querySelector("form")!, guard = formatInputGuard(form);
  const bodyOptions = form.querySelector<HTMLFieldSetElement>("#format-copy-body")!;
  const cellOptions = form.querySelector<HTMLFieldSetElement>("#format-copy-cell")!;
  const cellParts = form.querySelector<HTMLFieldSetElement>("#format-copy-cell-parts")!;
  const updateScope = () => {
    const selected = new FormData(form).get("cellScope");
    bodyOptions.disabled = selected === "cell";
    cellParts.disabled = cellOptions.disabled || selected === "body";
  };
  cellOptions.addEventListener("change", updateScope);
  const confirm = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  // On mouse confirmation the dialog closes immediately after the button
  // takes focus. Keep the modal's current native focus until its normal
  // close restores the editor; a mouse click still submits the same form.
  let mousePress = false;
  confirm.addEventListener("pointerdown", (e) => {
    mousePress = e.isTrusted && e.pointerType === "mouse" && e.isPrimary && e.button === 0;
  });
  confirm.addEventListener("mousedown", (e) => {
    const pressed = mousePress; mousePress = false;
    if (!pressed || !e.isTrusted || e.button !== 0 || !e.cancelable ||
        !dialog.open || confirm.disabled || !guard.ready() || hooks.busy()) return;
    e.preventDefault();
  });
  // Portable captures own their definitions across edits to the source.
  const needsTransfer = (entry: FormatCopySample) => !entry.snapshot && entry.revision !== editor.adapter.revision;
  const update = () => {
    if (sample && (sample.documentId !== editor.adapter.documentId ||
        sample.snapshot && sample.snapshot.native !== editor.adapter.doc)) discardSample();
    if (!sample && shared?.transfer && allowsFormatSnapshot(editor)) {
      status.textContent = "복사한 모양 보관 중 · 대상 블록에서 Alt+C";
      return;
    }
    if(activeWorkset(doc)){
      status.textContent=sample?.snapshot || sample?.transfer ? "복사한 모양 보관 중 · 대상 블록에서 Alt+C"
        : sample ? "모양 붙여넣기는 대상 블록에서 Alt+C · 문서 변경 후에는 다시 가져오세요." : "";
      return;
    }
    status.textContent = sample?.transfer || sample?.snapshot
      ? sample.transfer ? "복사한 모양 보관 중 · 대상 블록에서 Alt+C" : "현재 문서의 대상 블록에서 Alt+C"
      : sample ? sample.revision === editor.adapter.revision
      ? `모양 가져옴 · ${sample.mode === "char" ? "글자" : sample.mode === "paragraph" ? "문단" : "글자·문단"} · 대상 블록에서 Alt+C`
      : "모양을 가져온 뒤 문서가 변경됐습니다. 원본에서 다시 가져오세요." : "";
  };
  if (channel) {
    channel.onmessage = ({data}) => {
      if (data?.kind === "request") {
        if (shared) channel.postMessage({kind:"entry", ...shared});
        return;
      }
      if (data?.kind !== "entry" || !Number.isFinite(data.stamp) || data.stamp <= (shared?.stamp ?? 0)) return;
      const transfer = data.transfer;
      if (transfer !== undefined && (
        !["char", "paragraph", "both"].includes(transfer?.mode) ||
        !(transfer.bytes instanceof Uint8Array) || !transfer.bytes.length || transfer.bytes.length > MAX_FORMAT_TRANSFER_BYTES
      )) return;
      shared = { stamp: data.stamp, transfer };
      discardSample();
      update();
    };
    channel.postMessage({kind:"request"});
  }
  dialog.addEventListener("close", () => { if (dialog.open) return; mousePress = false; guard.close(); target = undefined; });
  dialog.addEventListener("cancel", e => {
    if (!guard.ready()) e.preventDefault();
  });
  dialog.querySelector<HTMLButtonElement>("[data-format-copy-cancel]")!.onclick = () => { closeEditorDialog(dialog); update(); };
  form.onsubmit = e => {
    e.preventDefault();
    if (!guard.ready() || hooks.busy()) return;
    try {
      if (!target || !sameFormatTarget(target, editor.capture())) throw Error("원본 문서·선택이 변경되었습니다. 취소 후 다시 여세요.");
      const fields = new FormData(form);
      const cellScope = fields.get("cellScope");
      const mode = cellScope === "cell" ? "cell" : fields.get("mode") as FormatCopyMode;
      const parts = cellScope && cellScope !== "body"
        ? { properties: fields.has("properties"), border: fields.has("border"), background: fields.has("background") }
        : undefined;
      const next = captureFormatCopy(editor, mode, parts);
      guard.consume(); discardSample(); sample = next;
      if (channel) {
        shared = { stamp: performance.timeOrigin + performance.now(), transfer: next.transfer };
        channel.postMessage({kind:"entry", ...shared});
      }
      closeEditorDialog(dialog); update();
    } catch (error) {
      const text = editorFeedbackText(error);
      dialog.querySelector("#format-copy-note")!.textContent = text === "unsupportedCellBackground"
        ? "그라데이션·무늬·그림 배경은 복사할 수 없습니다. 셀 배경을 해제하고 복사하세요."
        : text === "unsupportedTarget" ? "이 위치의 모양을 복사할 수 없습니다. 일반 글자에 커서를 놓으세요." : text;
    }
  };
  dialog.addEventListener("keydown", e => {
    if (e.key !== "Tab" || e.isComposing || e.keyCode === 229) return;
    const controls = [...form.querySelectorAll<HTMLElement>('input:not(:disabled),button:not(:disabled)')]
      .filter(e => !e.closest('fieldset[disabled],fieldset[hidden]'));
    const first = controls[0], last = controls.at(-1);
    if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last?.focus(); }
    else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first?.focus(); }
  });
  const run = (action: "auto"|"copy"|"paste" = "auto") => {
    if (hooks.busy() || doc.querySelector("dialog[open]")) return;
    try {
      const reason = formatCopySelectionReason(editor);
      if(reason&&(nested(editor.selection.focus)||editor.selection.kind==='table')){
        recordTableRefusal(doc,new UnsupportedTableOperation('format-copy-table-scope',reason),editor.selection);
        const error=doc.getElementById('error');if(error)error.hidden=true;
        status.textContent='이 표 선택의 모양 복사는 아직 지원하지 않습니다.';hooks.focus();return;
      }
      if (reason) throw Error(reason);
      if (action === "copy" || (action === "auto" && (editor.selection.kind === "caret" ||
          editor.selection.kind === "text" && !sample && !shared?.transfer))) {
        target = editor.capture(); guard.open(); dialog.querySelector("#format-copy-note")!.textContent = "";
        cellOptions.hidden = cellOptions.disabled = editor.selection.focus.kind !== "cell" || !allowsFormatSnapshot(editor);
        updateScope();
        showDocumentEditingDialog(dialog);
        form.querySelector<HTMLInputElement>(bodyOptions.disabled ? 'input[name="cellScope"]:checked' : 'input[name="mode"]:checked')!.focus();
      } else {
        const reason = pasteReason();
        if (reason) throw Error(reason);
        if (sample?.transfer && needsTransfer(sample)) {
          applyTransferredFormat(editor, sample.transfer);
        } else if (sample) {
          editor.execute({ type: "format-copy", sample }, sample.snapshot ? editor.capture() : undefined);
          if (!sample.snapshot) sample = { ...sample, revision: editor.adapter.revision };
        } else {
          applyTransferredFormat(editor, shared!.transfer!);
        }
        hooks.changed(); hooks.focus(); update();
      }
    } catch (error) { hooks.feedback(error); hooks.focus(); update(); }
  };
  const pasteReason = () => {
    if (!sample && (!shared?.transfer || !allowsFormatSnapshot(editor))) return "원본 커서에서 모양을 먼저 가져오세요.";
    if (sample && (sample.documentId !== editor.adapter.documentId ||
        (sample.snapshot ? sample.snapshot.native !== editor.adapter.doc : needsTransfer(sample) && !sample.transfer)))
      return "원본 모양을 다시 가져오세요.";
    const reason = formatCopySelectionReason(editor);
    if (reason) return reason;
    const paragraphAtCaret = editor.selection.kind === "caret" &&
      (sample?.mode ?? shared?.transfer?.mode) === "paragraph";
    if (!paragraphAtCaret && !["text", "cells"].includes(editor.selection.kind)) return "대상 블록을 선택하세요.";
    if (sample?.snapshot?.cell && editor.selection.focus.kind !== "cell")
      return "셀 모양을 적용할 표 셀의 블록을 선택하세요.";
    if (sample && nested(editor.selection.focus) && !sample.snapshot) return "현재 복사한 모양은 중첩 셀에 적용할 수 없습니다.";
    return "";
  };
  const paste = () => { const reason = pasteReason(); if(reason){hooks.feedback(Error(reason));hooks.focus();return;}run("paste"); };
  return { run, copy: () => run(editor.selection.kind === "cells" ? "paste" : "copy"), paste, pasteReason, sync: update };
}
