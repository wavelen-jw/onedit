import {diagnostics} from './editor-diagnostics.js';
import {mountReviewMemos} from "./review-memo-ui.js";
import { sameSelection } from "./selection-identity.js";
import { assertTableEntry, quickTableEntries, quickTableCommand, directTableReason } from "./table-command-access.js";
import { directTableEdit } from "./table-menu-items.js";
import { publishEditorChanges } from "./editor-state-adapter.js";
import { approvedLocalWorkspace } from "./approved-embed-chrome.js";
import { lineBreakCommand } from "./text-edit-commands.js";
import { characterStyleCommand } from "./character-style-commands.js";
import { mountedPaperBoxes } from "./paper-boxes.js";
import { hasOpenDialog } from "./dialog-support.js";
import { editorFeedbackText } from "./editor-feedback-text.js";
import { bindEditorDialogFormSubmit, bindEditorPopupFocus, closeEditorDialog, showDocumentEditingDialog } from "./editor-popup-focus.js";
import {coreRuntimeScreenInputEpoch as screenInputDispatchEpoch} from "./core-runtime.js";
import {activeWorkset, activePageRange} from "./active-workset.js";
import { withQaReadPhase, qaReadPhaseSnapshot } from "./cursor-model-memo.js";
import { studioTableClickScopedEnabled } from "./b338-focused-owner-trial.js";
import { configureEditorDisplay, publishEditorDisplay, readEditorDisplay } from "./editor-state-coordinator.js";
import { f5Render, f5SliceEnabled, ordinaryF5Grid, type F5Epoch } from "./f5-render-transaction.js";
import { cellDialogFor } from "./cell-dialog-command.js";
import { editMenuState } from "./integration/a-edit-menu.js";
import {screenSelection,visibleSelectionPages as readVisibleSelectionPages} from './screen-selection-projection.js';
import type {OwnerProjection} from './owner-projection.js';
import {configureReporting,declareReportingRuntime} from './diagnostics/report-ui.js';
import {freezeDiagnostic,freezeDiagnosticFor,knownDiagnosticError} from './diagnostics/runtime.js';
import {documentFontNames,hasIncompleteFontStyles} from './font-provider.js';
import {mountTypingFormatPresentation,keepTypingFormatPresentation,checkpointFormatPresentation,withFormatPresentationRead,readFormatPresentation} from './typing-format-presentation.js';
import { connectConfiguredAIHost } from "./ai-integration/channel.js";
import { installMarkdownImport } from './markdown-import-ui.js';
import {mountMenuLabels} from './menu-labels.js';
import { initializeBlankDocument } from './blank-document-defaults.js';
import { createPagePresenter, type ScreenReceiptView } from "./page-presenter.js";
import {mountCaretVisibility} from './caret-visibility.js';
import {compositionCursorBoxes,paintCompositionCursor} from './composition-cursor.js';
import {mountExternalFileDrop} from './external-file-drop.js';
import {compositionCommitKey} from './composition-commit-key.js';
import { characterStatistics } from "./document-statistics.js";
import { specialEditingStatus } from "./status-statistics.js";
import {startupMark} from './startup-timing.js';
import { applyUserMenuDecisions } from './user-menu-decisions.js';
import {pointerTextRange} from "./pointer-text-selection.js";
import {appendSelectionMark, clearSelectionMarks} from "./page-layers.js";
import {paintBodyCorners, type BodyPageInfo} from './body-corner-guides.js';
import { clipboardPasteTarget, prepareClipboardWrite } from "./clipboard-edit.js";
import {UnsupportedTableOperation,recordTableRefusal,tableOperationNotice} from './table-capability.js';
import {authorizeLocalResize,localResizeCommand} from './cell-local-resize.js';
import { mountTextboxEditor } from "./textbox-edit-ui.js";
import { hasHancomClipboardMetadata, pasteCompletion } from "./external-text-format.js";
import { latexSymbols } from "./latex-symbols.js";
import { clipboardMarkdownFallback, clipboardMarkdownPlan, prepareClipboardPaste } from "./clipboard-paste.js";
import { hasClipboardMarker } from "./clipboard-envelope.js";
import { mountPasteResult } from "./paste-result-ui.js";
import {tabularPaste} from "./tabular-paste.js";
import { confirmTabularPaste, confirmPreviousClipboard, offerPlainPaste, PasteFormatUnavailable } from "./paste-format-fallback.js";
import { chooseCellPaste, type CellPasteMode } from "./cell-paste-dialog.js";
import { nestedTablePastePosition } from "./clipboard.js";
import { invalidatePaintedGlyphs, selectionPaintBoxes } from "./selection-display.js";
import { viewportPoint,pagePoint } from "./integration/a-view-menu.js";
import { paintTableGuides } from "./table-guides.js";
import { applyViewMarkers } from "./view-markers.js";
import { mountFormatAdditions } from "./format-additions-menu.js";
import { formatUIBlockReason } from "./format-ui-state.js";
import { formatToggleState, markFormatToggle } from "./format-value-state.js";
import { cellToolbarContext, rememberCellToolbar, projectToolbarAdmission, syncCommandToolbar, runHistory, revealCommandSelection } from "./command-state-integration.js";
import {
  clipboardSupport,
  mayRestoreClipboardFocus,
} from "./clipboard-ui-state.js";
import { FileLifecycle, downloadHwpx } from "./file-lifecycle.js";
import { type FormatKind, type FormatState } from "./formatting.js";
import { formatInputGuard } from "./integration/a-format-input-guard.js";
import { submitFormatDraft } from "./format-draft-submit.js";
import { mountFields } from "./format-dialog.js";
import { NextHostAdapter } from "./host.js";
import { mountCompositionInput } from "./composition-input.js";
import { mountQaInputBoundary } from "./qa-input-boundary.js";
import { mountKeyboardInput } from "./keyboard-input.js";
import { InlineTableRecoveryRequired } from "./inline-table-recovery.js";
import { mountInlineTableRecoveryDialog } from "./inline-table-recovery-dialog.js";
import { mountObjectDeleteConfirmation } from "./inline-picture-delete.js";
import { mountNativeClipboardInput } from "./native-clipboard-input.js";
import { writeClipboard, type NativePastePayload } from "./clipboard-transport.js";
import { loadCoreRuntime,coreRuntimeSha256,coreRuntimeIdentity } from "./core-runtime.js";
import type { LiveComposition } from "./live-composition.js";
import { RhwpAdapter } from "./adapter.js";
import { ClippedTextEdit, Interaction } from "./interaction.js";
import { mountShortcutResults } from "./shortcut-results.js";
import { mountMenuSettings } from "./menu-settings.js";
import {localFontState} from './local-font-access.js';
import {mountLocalFontSettings} from './local-font-settings.js';
import { mountHeaderFooter } from "./header-footer-ui.js";
import { mountPageNumber } from "./page-number-ui.js";
import { mountColumns } from "./columns-ui.js";
import { formatMenuState as settingsCommandState } from "./integration/a-format-menu.js";
import { type Props, type Run, copy, nested, sameContainer, samePosition } from "./model.js";
import {hostRoom} from "./live-host.js";
import { startFontSupply, loadOpenFonts, prepareLocalOpenDisplay, refreshLocalOpenDisplay, requestPageFonts, hasPendingFontSupply, applyFontEnvironment, requestedFontDescriptions, requestedFontFailures, fontSupplyRevision, unverifiedSymbolFonts } from "./font-provider.js";
const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const input = $<HTMLTextAreaElement>("input"),
  pages = $("pages"),
  viewport = $("viewport"),
  dialog = $<HTMLDialogElement>("format");
mountCaretVisibility(input,pages);
startupMark('ui-start');
startFontSupply(!hostRoom);
declareReportingRuntime(coreRuntimeSha256);
// Recovery is standalone-only. Start it alongside the runtime on that
// surface and keep its storage/UI module out of both embedded boot graphs.
const [core, recoveryUI] = await Promise.all([
  loadCoreRuntime(),
  window.top === window ? import("./working-copy-recovery.js") : undefined,
]);
// Private local-edit/IME trial only; adoption depends on the fixed Core proof.
const adapter = new RhwpAdapter(core.createDocument(), {localBodyText: true, passiveOwnerBatchFor:core.ownerBatchPortFor, focusedCellPortFor:core.focusedCellPortFor,
  localBodyEnvironment: () => `${fontSupplyRevision()}:${devicePixelRatio}`});
if(!hostRoom)initializeBlankDocument(adapter);
const inertPlaceholderId=hostRoom ? adapter.documentId : undefined;
const editor = new Interaction(adapter);
let tableNoticeOwner:{id:string;revision:number}|undefined;
document.addEventListener("rhwp:table-track-resize", event => {
  const detail = (event as CustomEvent).detail;
  const notice = detail?.notice;
  if (detail?.status !== "applied" || !notice?.visibility || notice.id !== adapter.documentId ||
      notice.revision !== adapter.revision) return;
  const { belowPage, narrowCells } = notice.visibility;
  const message = belowPage && narrowCells
    ? "좁아진 셀의 글자와 쪽 아래의 행이 일부 보이지 않습니다."
    : belowPage ? "표가 길어져 쪽 아래의 행이 일부 보이지 않습니다."
      : "좁아진 셀의 글자가 일부 보이지 않습니다.";
  $("table-operation-status").textContent = message + " 열을 넓히거나 실행 취소하세요.";
  tableNoticeOwner = { id: notice.id, revision: notice.revision };
});
function clearStaleTableNotice() {
  if(tableNoticeOwner&&(tableNoticeOwner.id!==adapter.documentId||tableNoticeOwner.revision!==adapter.revision)){
    $("table-operation-status").textContent="";
    tableNoticeOwner=undefined;
  }
}
function showTableNotice(error:unknown) {
  if(!(error instanceof UnsupportedTableOperation))return false;
  const message=tableOperationNotice(error);if(!message)return false;
  clearStaleTableNotice();
  const notice=$("table-operation-status");
  if(notice.textContent!==message){
    recordTableRefusal(document,error,editor.selection);
    notice.textContent=message;
  }
  tableNoticeOwner={id:adapter.documentId,revision:adapter.revision};
  $("error").hidden=true;
  return true;
}
const pasteResult = mountPasteResult(document, () => ({ documentId: adapter.documentId, revision: adapter.revision }), () => requestedFontDescriptions(adapter));
const localWorkspace = approvedLocalWorkspace(document);
const files = new FileLifecycle(adapter, editor, {
  standalone: window.parent === window || localWorkspace,
  localWorkspace,
  confirm: (message) => confirm(message),
  prompt: (message, name) => prompt(message, name),
  download: downloadHwpx,
  loadOpenFonts,
  prepareDisplay: (candidate, localOpen) => {
    if (localOpen) {
      prepareLocalOpenDisplay(candidate);
      applyViewMarkers(adapter,candidate);
    }
    else applyFontEnvironment(candidate);
  },
  tableDragLayout: stableTableDragLayout,
  clickTableScope: withStudioTableClick,
  paintedCellFormats: () => {
    const painted = paintedCellSelection;
    if (!painted?.formats || painted.native !== adapter.doc || files.busy || clipboardBusy ||
        composing || adapter.transientEdit || deferredCompositionPages ||
        pages.querySelector("[data-ime-canvas],[data-resize-canvas]") || painted.stamp !== selectionPaintStamp()) return;
    return painted.formats;
  },
  change: (replaced, changedCellClose, committedCellApply) => {
    clearStaleTableNotice();
    if (!replaced) return paint();
    if (!committedCellApply && publishCellInsert()) return;
    return render(false, bodyPastePresentation, resizePresentation, changedCellClose, undefined, committedCellApply);
  },
  error: (error) => {
    if(showTableNotice(error))return;
    knownDiagnosticError(error);
    $("error").textContent = editorFeedbackText(error);
    $("error").hidden = false;
  },
});
let menuSettings: ReturnType<typeof mountMenuSettings> | undefined;
let headerFooter: ReturnType<typeof mountHeaderFooter> | undefined;
let pageNumber: ReturnType<typeof mountPageNumber> | undefined;
let columns: ReturnType<typeof mountColumns> | undefined;
let clipboardBusy = false;
let clipboardWriteFailed = false;
let syncFormatAdditions = () => {};
let renderedDocument: string | undefined;
let renderedCore: RhwpAdapter['doc'] | undefined;
let composing = false;
let qaInputBoundary: ReturnType<typeof mountQaInputBoundary>;
bindEditorPopupFocus(document, () => composing || clipboardBusy || files.busy || adapter.transientEdit, () => {
  const native = adapter.doc, docId = adapter.documentId, revision = adapter.revision,
    selection = editor.currentSelectionGeneration;
  return () => editor.adapter === adapter && adapter.doc === native && adapter.documentId === docId &&
    adapter.revision === revision && editor.currentSelectionGeneration === selection;
});
bindEditorDialogFormSubmit(document.getElementById("format-form") as HTMLFormElement);
function projectSaveNotice() {
  const panel = $("file-notice"), message = files.notice;
  const routineDownload = !!files.pending || message.endsWith(" 다운로드 파일 저장 확인됨") ||
    message === "원본과 같은 파일을 사본으로 내려받았습니다." || message.startsWith("다운로드 확인 취소됨");
  const viewerRestriction = !!adapter.viewerOnlyReason && !files.canDownloadOriginal &&
    message.startsWith("읽기 전용 표시 · ");
  panel.toggleAttribute("hidden", !message || routineDownload || viewerRestriction);
  projectText("file-status", panel.hidden ? "" : message);
}
const reportSaveState = {
  preparing: "start", "awaiting-file": "waiting_ack", completed: "success", failed: "fail", canceled: "cancel",
} as const;
configureReporting({
  scope: () => adapter.documentId,
  wasmDeclared: coreRuntimeSha256,
  wasmObserved: () => coreRuntimeIdentity(adapter.doc)?.sha256 ?? null,
  state: () => {
    const { selection } = editor, request = files.state().request;
    const save = request?.documentId === adapter.documentId && request.status !== "superseded"
      ? reportSaveState[request.status] : undefined;
    return {
      revision: adapter.revision, undoCount: editor.history.undoDepth,
      redoCount: editor.history.redoDepth, dirty: files.dirty, save,
      selection: selection.kind === "caret" ? "caret" : selection.kind === "text" ? "range"
        : selection.kind === "object" || selection.kind === "objects" ? "object" : "cell",
      // Counting a cell block or text range would require an additional Core query.
      selectionCount: selection.kind === "objects" ? selection.members.length
        : selection.kind === "caret" || selection.kind === "object" ? 1 : 0,
    };
  },
});
mountTypingFormatPresentation(editor,input,
  () => `${fontSupplyRevision()}:${devicePixelRatio}:${adapter.presentationDpi()}`,
  () => files.busy || clipboardBusy || hasOpenDialog(document));
let dragging = false;
// IME edits the current document inside a pending transaction. Only commit
// publishes its single History entry; cancellation restores the original state.
let composition: LiveComposition | undefined;
const compositionKeys = compositionCommitKey(input, () => JSON.stringify([
  adapter.documentId, adapter.revision, editor.selection,
]), () => { if (!composing && !files.busy && !clipboardBusy && !hasOpenDialog(document)) safe(() => editor.execute(lineBreakCommand()), true); });
let bodyPastePresentation = false;
let textEditPresentation = false;
let resizePresentation = false;
let resizeCompletion: number | undefined;
type PresentationTarget = Pick<ReturnType<Interaction["capture"]>, "documentId" | "revision" | "selection">;
function presentationTarget(): PresentationTarget {
  // Reveal compares the selection and revision only. Commands capture and
  // validate their own native paths before editing.
  return { documentId: adapter.documentId, revision: adapter.revision, selection: structuredClone(editor.selection) };
}
function publishBodyPaste(before: PresentationTarget, eligible: boolean) {
  // Only a completed body edit may defer offscreen presentation. Admission,
  // Core mutation, rollback and History have already run synchronously.
  textEditPresentation = eligible && before.documentId === adapter.documentId &&
    before.revision !== adapter.revision && editor.selection.kind === "caret";
  bodyPastePresentation = textEditPresentation && before.selection.focus.kind === "body" &&
    (before.selection.kind === "caret" || before.selection.kind === "text") &&
    editor.selection.kind === "caret" && editor.selection.focus.kind === "body";
  try { files.ui.change(true); }
  finally { bodyPastePresentation = false; textEditPresentation = false; }
}
function cancelComposition() {
  compositionKeys.cancel();
  composition?.cancel();
  composition = undefined;
  delete input.dataset.imePreview;
}
function presentSafeCommand(before: PresentationTarget, visibleBodyEdit = false, resizing = false) {
  if (adapter.revision !== before.revision) qaInputBoundary?.("native-command-committed");
  // A resize at its content floor restored the entire snapshot/selection.
  // There is no new document, History, format or ink to publish or rebuild.
  if (resizing && before.documentId === adapter.documentId && before.revision === adapter.revision) return;
  qaRenderCause?.("edit-dispatch");
  if (visibleBodyEdit) publishBodyPaste(before, true);
  else {
    resizePresentation = resizing;
    try { files.ui.change(true); }
    finally { resizePresentation = false; }
  }
  return revealCommandSelection(document, before, presentationTarget());
}
const confirmInlineTableRecovery = mountInlineTableRecoveryDialog(document, action => safe(action, false, true));
function safe(action: () => void, visibleBodyEdit = false, resizing = false) {
  try {
    $("error").hidden = true;
    const before = presentationTarget();
    action();
    return presentSafeCommand(before, visibleBodyEdit, resizing);
  } catch (e) {
    if (e instanceof ClippedTextEdit) {
      $("error").textContent = e.message;
      $("error").hidden = false;
      return;
    }
    if (e instanceof InlineTableRecoveryRequired) { confirmInlineTableRecovery(e); return; }
    if(showTableNotice(e))return;
    if(e instanceof UnsupportedTableOperation){recordTableRefusal(document,e,editor.selection);$("error").hidden=true;$("clipboard-status").textContent=editorFeedbackText(e);return;}
    knownDiagnosticError(e);
    $("error").textContent = editorFeedbackText(e);
    $("error").hidden = false;
    files.ui.change(false);
  }
}
document.addEventListener('rhwp:shortcut-ui',event=>{
 const action=(event as CustomEvent).detail;
 if(typeof action!=='string'||!action.startsWith('local-'))return;
 const command=localResizeCommand(action.slice(6));if(!command||files.busy||clipboardBusy||composing||hasOpenDialog(document))return;
 $("error").hidden=true;focus();const origin=document.activeElement;
 void authorizeLocalResize(editor,command).then(plan=>{if(!plan)return;const {captured,command:validated}=plan;if(files.busy||clipboardBusy||composing||hasOpenDialog(document)||document.activeElement!==origin&&document.activeElement!==input){console.debug('현재 셀 조절 대기 중 입력 문맥 변경: 취소');return;}safe(()=>editor.execute(validated,captured),false,true);focus();},error=>{files.ui.error(error);if(document.activeElement===origin||document.activeElement===input)focus();});
});
function focus() {
  input.focus({ preventScroll: true });
}
mountExternalFileDrop(document,pages,files,editor,{
  blocked:()=>files.busy||clipboardBusy||composing||adapter.transientEdit||hasOpenDialog(document),
  imageBusy:value=>{clipboardBusy=value;files.ui.change(false);},focus,
});
// Optional loopback QA attribution only: no new getter, timer or decision.
type FontRefreshSource = "font-event" | "composition-end" | "dialog-close" |
  "render-tail" | "selection-surfaces" | "deferred-drain";
type RenderCause = "edit-dispatch" | "render-entry" | "font-render-entry" |
  "font-queued" | "font-coalesced" | "font-run" | "font-blocked" | "font-result";
const qaRenderCause = (() => {
  const u = new URL(location.href);
  if (window.parent !== window || u.protocol !== "http:" || u.hostname !== "127.0.0.1" ||
      u.searchParams.getAll("oneditQaRenderCause").join("/") !== "1") return;
  type Row = {cause: RenderCause; source?: FontRefreshSource; changed?: boolean;
    revision: number; selectionGeneration: number; fontEpoch: number; renderGeneration: number};
  let rows: Row[] = [], dropped = 0;
  Object.defineProperty(window, "__oneditQaRenderCause", {value: (reset = false) => {
    const result = {rows: rows.map(row => ({...row})), dropped};
    if (reset) { rows = []; dropped = 0; }
    return result;
  }});
  return (cause: RenderCause, source?: FontRefreshSource, changed?: boolean) => {
    if (rows.length === 256) { dropped++; return; }
    rows.push({cause, source, changed, revision: adapter.revision,
      selectionGeneration: editor.currentSelectionGeneration,
      fontEpoch: fontSupplyRevision(), renderGeneration});
  };
})();
let fontRefreshTask: number | undefined;
let fontRefreshRunning = false;
let appliedFontLayout: {doc: typeof adapter.doc; revision:number}|undefined;
function stableTableDragLayout(page:HTMLElement): string | undefined {
  const fonts=fontSupplyRevision();
  if(fontRefreshTask!==undefined || fontRefreshRunning || hasPendingFontSupply() ||
     appliedFontLayout?.doc!==adapter.doc || appliedFontLayout.revision!==fonts ||
     document.fonts.status!=='loaded' || composing || clipboardBusy ||
     adapter.transientEdit || adapter.hasPendingLocalBodyFlow() ||
     renderedDocument!==adapter.documentId || page.parentElement!==pages ||
     page.matches('[data-render-pending],[data-ime-canvas],[data-resize-canvas]') ||
     !page.querySelector(':scope > svg')) return;
  return `${fonts}:${renderGeneration}:${devicePixelRatio}`;
}
// Presentation policy, not a retained layout/geometry receipt. Every render
// still completes Core layout and reads current dimensions. A new document
// still starts with full font discovery. Large admitted room documents
// can use the same on-demand SVG path immediately after that check.
let fontViewportDocument: {doc: RhwpAdapter['doc']; id: string} | undefined;
function fontViewportActive() {
  const owner = fontViewportDocument;
  return owner !== undefined && owner.doc === adapter.doc && owner.id === adapter.documentId;
}
const fontNoticeVisibleMs = 8000;
let fontNoticeOwner: string | undefined;
let fontNoticeTimer: number | undefined;
function syncFontNotice() {
  const families=files.ui.standalone?unverifiedSymbolFonts(adapter):[];
  const names=families.slice(0,3).join(", ")+(families.length>3?` 외 ${families.length-3}개`:"");
  const notice=$("font-notice"), text=$("font-notice-text"), button=$("font-notice-settings");
  const supported=localFontState().supported;
  const message=names
    ? `일부 문서 글꼴을 불러오지 못했습니다 (${names}). 기호 배치가 원본과 다를 수 있습니다.`
    : files.ui.standalone && hasIncompleteFontStyles(adapter)
      ? "일부 글꼴 정보를 확인하지 못했습니다. 화면의 글꼴이나 줄바꿈이 원본과 다를 수 있습니다."
      : "";
  if(fontNoticeOwner===adapter.documentId && text.textContent===message) {
    button.toggleAttribute("hidden",!message||!supported);
    return; // Repaints and font callbacks must not reopen an expired notice.
  }
  window.clearTimeout(fontNoticeTimer);
  fontNoticeOwner=adapter.documentId;
  text.textContent=message;
  notice.hidden=!message;
  button.toggleAttribute("hidden",!message||!supported);
  fontNoticeTimer=message ? window.setTimeout(()=>{
    notice.hidden=true;
    fontNoticeTimer=undefined;
  },fontNoticeVisibleMs) : undefined;
}
function scheduleFontRefresh(source: FontRefreshSource) {
  if(hostRoom && adapter.documentId===inertPlaceholderId)return;
  if (fontRefreshTask !== undefined) { qaRenderCause?.("font-coalesced", source); return; }
  qaRenderCause?.("font-queued", source);
  fontRefreshTask = window.setTimeout(() => {
    fontRefreshTask = undefined;
    qaRenderCause?.("font-run", source);
    // Do not recompose underneath a command, IME preview or open modal draft.
    if (files.busy || composing || hasOpenDialog(document)) {
      qaRenderCause?.("font-blocked", source);
      return;
    }
    fontRefreshRunning = true;
    appliedFontLayout = undefined;
    try {
      const revision = fontSupplyRevision(), doc = adapter.doc;
      const changed = refreshLocalOpenDisplay(adapter, () => scheduleFontRefresh("font-event"));
      syncFontNotice();
      qaRenderCause?.("font-result", source, changed);
      if (changed) {
        editor.refreshFontGeometry(); formatViewKey = "";
        fontViewportDocument = {doc: adapter.doc, id: adapter.documentId};
        render(false, false, false, undefined, source);
        document.dispatchEvent(new CustomEvent("rhwp:font-layout"));
      }
      appliedFontLayout = {doc, revision};
    }
    catch (e) { console.error('글꼴 표시 갱신 실패',e); files.ui.error('글꼴 표시를 갱신하지 못했습니다. 문서를 다시 열어 주세요.'); }
    finally { fontRefreshRunning = false; }
  }, 0);
}
document.addEventListener("rhwp:fonts-updated", () => scheduleFontRefresh("font-event"));
document.addEventListener("compositionend", () => scheduleFontRefresh("composition-end"));
document.addEventListener("close", () => scheduleFontRefresh("dialog-close"), true);
let deferredCompositionPages = false;
let renderGeneration = 0;
// Current committed screen policy only: no document/layout/output cache.
let bodyPresentation: {doc:RhwpAdapter["doc"];id:string;revision:number;generation:number;
  environment:string;epoch:string;fonts:number;dpr:number;dimensions:{width:number;height:number}[]}|undefined;
let deferredFrame: number | undefined, deferredTask: number | undefined;
function stopDeferredPages() {
  if (deferredFrame !== undefined) cancelAnimationFrame(deferredFrame);
  if (deferredTask !== undefined) clearTimeout(deferredTask);
  deferredFrame = deferredTask = undefined;
}
function prepareBodySelectionSurfaces():boolean {
  const owner=bodyPresentation,selection=editor.selection;
  if(!owner||composing||adapter.transientEdit||files.busy||document.fonts.status==='loading'||
      !adapter.localBodyTextIdentified||owner.doc!==adapter.doc||owner.id!==adapter.documentId||
      owner.revision!==adapter.revision||owner.generation!==renderGeneration||
      owner.fonts!==fontSupplyRevision()||owner.dpr!==devicePixelRatio||
      !['caret','text'].includes(selection.kind)||selection.focus.kind!=='body'||
      selection.kind==='text'&&(selection.anchor.kind!=='body'||selection.anchor.sec!==selection.focus.sec||selection.anchor.para!==selection.focus.para)||
      pages.querySelector('[data-render-pending]:not([data-render-pending="body-edit"])'))return false;
  // Native layout remains synchronous/current. A restored/pending generation
  // must be completed before any page metadata or selected geometry is read.
  adapter.completeLocalBodyFlow();
  if(owner.environment!==adapter.localBodyEnvironmentToken())return false;
  const count=adapter.pageCount;
  if(count!==owner.dimensions.length||pages.children.length!==count)return false;
  const bounds=viewport.getBoundingClientRect();
  if(![bounds.top,bounds.bottom,bounds.left,bounds.right].every(Number.isFinite)||bounds.width<=0||bounds.height<=0)return false;
  const epoch=adapter.localBodyEnvironmentToken(true);
  if(epoch===undefined)return false;
  const changed=epoch!==owner.epoch;
  const info=changed?Array.from({length:count},(_,page)=>adapter.readLayout('getPageInfo',page)):undefined;
  const needed=new Set<number>(),current=editor.cursorRect().pageIndex;
  if(!Number.isSafeInteger(current)||current<0||current>=count)return false;
  needed.add(current);
  for(let page=0;page<count;page++){
    const div=pages.children[page] as HTMLElement,dimensions=info?.[page]??owner.dimensions[page];
    if(div.dataset.page!==String(page)||!div.classList.contains('page')||
       ![dimensions.width,dimensions.height].every(n=>Number.isFinite(n)&&n>0))return false;
    if(changed){
      if(div.style.width!==`${dimensions.width}px`)div.style.width=`${dimensions.width}px`;
      if(div.style.height!==`${dimensions.height}px`)div.style.height=`${dimensions.height}px`;
    }else if(div.style.width!==`${dimensions.width}px`||div.style.height!==`${dimensions.height}px`)return false;
    const rect=div.getBoundingClientRect();
    if(rect.bottom>bounds.top&&rect.top<bounds.bottom&&rect.right>bounds.left&&rect.left<bounds.right)needed.add(page);
  }
  stopDeferredPages();
  adapter.withUpdateReads(()=>{
    for(const page of needed){
      const div=pages.children[page] as HTMLElement;
      if(changed||div.hasAttribute('data-render-pending'))
        renderPage(page,info?.[page]??adapter.readLayout('getPageInfo',page),div,owner.fonts,true);
    }
  });
  if(info)owner.dimensions=info.map(value=>({width:value.width,height:value.height}));
  owner.epoch=adapter.localBodyEnvironmentToken(true)!;
  deferredCompositionPages=!!pages.querySelector('[data-render-pending]');
  if(!deferredCompositionPages)bodyPresentation=undefined;
  requestPageFonts(adapter,pages);scheduleFontRefresh("selection-surfaces");
  return true;
}
// Only the physical paper rectangle is needed to reserve an offscreen page.
// Core enumerates the current pagination; equal total page counts alone do
// not guarantee that a portrait/landscape section boundary stayed in place.
const paperBoxes = mountedPaperBoxes(pages);
function readPaperSizes(count: number, allowMounted: boolean) {
  if (typeof adapter.doc.getPageSizeRuns !== "function") return;
  const runs = adapter.readLayout("getPageSizeRuns");
  const mounted = allowMounted ? paperBoxes.current(count, runs) : undefined;
  if (mounted) return {sizes: mounted, runs, mounted: true};
  const sizes = new Array<Pick<BodyPageInfo, "width" | "height">>(count);
  let start = 0;
  for (const [end, width, height] of runs) {
    if (!Number.isInteger(end) || end <= start || end > count ||
        !Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) return;
    sizes.fill({width, height}, start, end);
    start = end;
  }
  return start === count ? {sizes, runs, mounted: false} : undefined;
}
function render(visibleComposition = false, visibleBodyEdit = false, visibleResize = false,
    changedCellClose?: () => void, fontSource?: FontRefreshSource, committedCellApply=false, repairCellFrame=false):void {
  const meter=diagnostics,started=meter?performance.now():0;
  try{
  qaRenderCause?.(fontSource ? "font-render-entry" : "render-entry", fontSource);
  if (resizeCompletion !== undefined) clearTimeout(resizeCompletion);
  resizeCompletion = undefined;
  stopDeferredPages();
  bodyPresentation=undefined;
  renderGeneration++;
  // Cancel obsolete presentation first, including when completion fails.
  // This path reads whole-document metadata; local replies have no page patch.
  adapter.completeLocalBodyFlow();
  const split=committedCellApply&&adapter.canSplitCellApplyReads();
  const checkCellFrame=split||repairCellFrame;
  const pageJob=()=>{
  const viewAdapter = adapter;
  applyViewMarkers(viewAdapter);
  const replaced = renderedDocument !== undefined && (renderedDocument !== adapter.documentId || renderedCore !== adapter.doc);
  if (replaced) $("clipboard-status").textContent = "";
  const fontRevision = fontSupplyRevision();
  // A peer edit has no local typing event. Let the presenter compare the
  // fresh Core SVG with the mounted page under its usual identity, font,
  // mutation and geometry checks. This does not enable offscreen deferral.
  const pageCount = viewAdapter.pageCount;
  const reusePages = pageCount > 1;
  const reusePageSurfaces = reusePages || pageCount === 1 &&
    (editor.liveText || (textEditPresentation && activeWorkset(document))) &&
    !replaced && renderedDocument === viewAdapter.documentId &&
    !composing && !viewAdapter.transientEdit && !files.busy && document.fonts.status === "loaded";
  // A single fixed sheet cannot change the scroll range when only its
  // text changes. Avoid forcing layout twice (before and after SVG updates).
  // Other documents, page size changes and IME keep explicit restoration.
  const sheet = editor.liveText && pageCount===1 && reusePageSurfaces && pages.childElementCount===1
    ? viewAdapter.readLayout("getPageInfo",0) : undefined;
  const fixed = sheet && pagePresenter.samePaper(pages.firstElementChild as HTMLElement, sheet);
  const previous = fixed ? undefined : {top:viewport.scrollTop,left:viewport.scrollLeft};
  if (fontViewportDocument && !fontViewportActive()) fontViewportDocument = undefined;
  // The admitted source already passed the complete native, structure
  // and font checks. For long documents use the existing viewport renderer
  // before the socket handshake, not hundreds of synchronous offscreen SVGs.
  // Only the display policy changes. Keep short documents eager, and never
  // re-arm the viewport path on its hidden-frame fallback.
  if (hostRoom && replaced && files.publishingLocalOpen && pageCount > 16 &&
      editor.selection.kind === "caret" && adapter.scope === "edit") {
    const bounds = viewport.getBoundingClientRect();
    if (bounds.width > 0 && bounds.height > 0 &&
        [bounds.top, bounds.bottom, bounds.left, bounds.right].every(Number.isFinite))
      fontViewportDocument = {doc: adapter.doc, id: adapter.documentId};
  }
  // Ordinary input must not immediately drain the offscreen work left by a
  // font update. Keep the current document in this demand presentation mode.
  // Non-caret/unknown cases retain the authoritative full renderer.
  const fontPresentation = fontViewportActive() && editor.selection.kind === 'caret' && reusePages;
  // Core supplies every current page's dimensions even when only visible ink
  // is consumed first. Body paste reuses the existing guarded IME page drain,
  // but remain SVG; Canvas/composition policy is unchanged.
  const resize = visibleResize && !composing && document.fonts.status !== "loading" &&
    (editor.selection.kind === "cells" || editor.selection.kind === "table") && reusePages;
  const selection=editor.selection;
  const sameBodyParagraph = selection.kind === "text" && selection.anchor.kind === "body" &&
    selection.focus.kind === "body" && selection.anchor.sec === selection.focus.sec &&
    selection.anchor.para === selection.focus.para;
  // An empty preedit restores the original paragraph selection. It needs
  // current SVG for the highlight, but no offscreen ink.
  const compositionSurface = visibleComposition && composing &&
    (selection.kind === "caret" || composition?.text === "" && sameBodyParagraph);
  // Exact local BODY range display is viewport-driven too. Whole Core flow
  // already completed above; cells, mixed/cross-paragraph, unknown/transient,
  // loading fonts and first-document presentation retain the full path.
  let localTextScreen=reusePages&&!composing&&!adapter.transientEdit&&!files.busy&&document.fonts.status!=="loading"&&
    !hasOpenDialog(document)&&adapter.localBodyTextIdentified&&renderedDocument===adapter.documentId&&
    sameBodyParagraph;
  if(localTextScreen)try{editor.capture();}catch{localTextScreen=false;}
  const openingWorkset=replaced&&files.publishingLocalOpen&&activeWorkset(document)&&reusePages;
  // Core has completed layout above. A caret or live composition requires
  // fresh ink for the viewport and focused page, including while fonts load.
  // Font and scroll listeners republish current ink when their inputs change.
  const textRange = selection.kind === "text" && sameContainer(selection.anchor, selection.focus);
  const standaloneText = activeWorkset(document) && reusePages && !visibleResize && !files.busy &&
    ((!composing && !adapter.transientEdit && (selection.kind === "caret" || textRange)) ||
      (selection.kind === "caret" && composing && !!composition));
  const worksetPresentation=openingWorkset || standaloneText;
  const prioritize = worksetPresentation || fontPresentation || resize || localTextScreen ||
    reusePages && (compositionSurface || visibleBodyEdit && !composing && selection.kind === "caret");
  const paperSizes = worksetPresentation || resize ? readPaperSizes(pageCount, !!worksetPresentation && reusePageSurfaces) : undefined;
  const mounted = paperSizes?.mounted;
  // A room can attach after the first sheet was drawn. Remember this new
  // sanitized surface for the next edit even on initial open. Passing an
  // existing page to the presenter still requires the reuse checks above.
  const rememberSurface = reusePageSurfaces || !!editor.liveText || !!hostRoom || activeWorkset(document);
  const previousPages = reusePageSurfaces && !mounted ? Array.from(pages.children) as HTMLElement[] : [];
  const fullInfos = prioritize && !paperSizes
    ? Array.from({length: pageCount}, (_, page) => viewAdapter.readLayout("getPageInfo", page)) : undefined;
  const infos = paperSizes?.sizes ?? fullInfos;
  let needed: Set<number> | undefined;
  let editedFocusPage: number | undefined;
  if (infos) {
    if (!mounted) {
      for (let page = 0; page < infos.length; page++) {
        let div = previousPages[page];
        if (!div) {
          div = document.createElement("div");
          div.className = "page"; div.dataset.page = String(page);
          const overlay = document.createElement("div"); overlay.className = "overlay";
          div.append(overlay); pages.append(div); previousPages[page] = div;
        }
        if (div.style.width !== `${infos[page].width}px`) div.style.width = `${infos[page].width}px`;
        if (div.style.height !== `${infos[page].height}px`) div.style.height = `${infos[page].height}px`;
      }
      while (pages.children.length > infos.length) pages.lastElementChild!.remove();
      if (worksetPresentation && paperSizes) paperBoxes.remember(paperSizes.runs, paperSizes.sizes);
    }
    const bounds = viewport.getBoundingClientRect();
    if (fontPresentation && (![bounds.top,bounds.bottom,bounds.left,bounds.right].every(Number.isFinite) ||
        bounds.width <= 0 || bounds.height <= 0)) {
      fontViewportDocument = undefined; render(visibleComposition,visibleBodyEdit,visibleResize); return;
    }
    const focusPage = editor.cursorRect().pageIndex;
    if (visibleBodyEdit) editedFocusPage = focusPage;
    if (worksetPresentation) {
      // An edit only needs the visible viewport and caret. Scroll retains
      // the adjacent-page buffer and fills pending pages on demand.
      needed = activePageRange(pages, viewport, focusPage, bounds, openingWorkset || textEditPresentation || compositionSurface ? 0 : 1) ?? new Set(infos.map((_, i) => i));
    } else if (resize) {
      needed = activePageRange(pages, viewport, focusPage, bounds, 0) ?? new Set(infos.map((_, i) => i));
      for (const r of editor.rectangles()) needed.add(r.pageIndex);
    } else {
      needed = new Set([focusPage]);
      for (let page = 0; page < infos.length; page++) {
        const rect = previousPages[page].getBoundingClientRect();
        if (rect.bottom > bounds.top && rect.top < bounds.bottom && rect.right > bounds.left && rect.left < bounds.right)
          needed.add(page);
      }
    }
    // Canvas is already supported for current-document screen composition.
    // Restrict resize use to table/text pages, with exact Core cell boxes on
    // every selected page. Objects keep the ordinary validated SVG route.
    if (resize) {
      const controls = [...needed].flatMap(page => adapter.readModel("getPageControlLayout", page).controls ?? []);
      const roots = controls.filter((c: any) => c.type === "table");
      const cellLists = new Set(adapter.readModel("getCursorModel").lists.filter((l) =>
        l.isCell && l.hostListId === 0 && roots.some((t: any) =>
          l.sectionIndex === t.secIdx && l.hostPara === t.paraIdx && l.controlIndex === t.controlIdx)).map((l: any) => l.listId));
      if (needed.size > 2 || controls.some((c: any) => c.type !== "table") ||
          adapter.readModel("getControls").some(c => cellLists.has(c.list))) {
        render(); return;
      }
    }
  }
  deferredCompositionPages = false;
  // B receipts decide only pre-SVG reuse for already visible/required pages.
  // The font demand branch already determines these same required pages;
  // pending pages, Canvas/composition and all geometry keep the old renderer.
  const receiptPages = !repairCellFrame && reusePages && !replaced && (!prioritize || fontPresentation) &&
    !resize && !visibleComposition && !composing && !adapter.transientEdit && document.fonts.status === "loaded"
    ? (needed ?? visibleSelectionPages()) : undefined;
  const renderDoc = adapter.doc, renderId = adapter.documentId,
    revision = adapter.revision, generation = renderGeneration, selectionGeneration = editor.currentSelectionGeneration,
    zoom = pages.style.zoom;
  const receiptView: ScreenReceiptView = {pageCount, current: () =>
    adapter.doc === renderDoc && adapter.documentId === renderId && adapter.revision === revision &&
    generation === renderGeneration && selectionGeneration === editor.currentSelectionGeneration &&
    !composing && !adapter.transientEdit && fontRevision === fontSupplyRevision() &&
    document.fonts.status === "loaded" && zoom === pages.style.zoom};
  const screenInputs=checkCellFrame?adapter.cellApplyScreenInputs():undefined;
  const fontStatus=document.fonts.status, dpr=devicePixelRatio;
  const frameCurrent=()=>screenInputs?.()===true && generation===renderGeneration &&
    document.fonts.status===fontStatus && fontRevision===fontSupplyRevision() && dpr===devicePixelRatio &&
    zoom===pages.style.zoom && renderedDocument===renderId;
  const workset = worksetPresentation && needed;
  const targets = workset ? [...workset].filter(page => page >= 0 && page < pageCount).sort((a, b) => a - b) : undefined;
  if (workset && targets) {
    // Already-empty workset placeholders need neither hiding nor release.
    for (const div of pages.querySelectorAll<HTMLElement>(':scope > .page:not([data-render-pending="workset"])')) {
      if (!workset.has(Number(div.dataset.page))) hideWorksetPage(div);
    }
    deferredCompositionPages = pages.children.length > targets.length;
  }
  for (let i = 0; i < (targets?.length ?? pageCount); i++) {
    const page = targets?.[i] ?? i;
    let div = mounted ? pages.children[page] as HTMLElement : previousPages[page];
    if (needed && !needed.has(page)) {
      // Keep the validated DOM for byte comparison at flush, but do not expose
      // stale ink/geometry as the current page. Scroll/resize flush before use.
      // Only the already-hidden, fixed-size pending surface may skip its
      // descendant style/layout/paint. Fresh visible pages never retain this.
      if (div.style.contentVisibility !== "hidden") div.style.contentVisibility = "hidden";
      if (div.style.visibility !== "hidden") div.style.visibility = "hidden";
      const pending = fontPresentation ? "font" : resize ? "resize" : visibleBodyEdit || localTextScreen ? "body-edit" : "composition";
      if (div.dataset.renderPending !== pending) div.dataset.renderPending = pending;
      deferredCompositionPages = true;
      continue;
    }
    try {
      // Render the edited page directly. Compare only neighboring pages.
      const compare = receiptPages?.has(page) && page !== editedFocusPage;
      const info = sheet ?? fullInfos?.[page] ?? viewAdapter.readLayout("getPageInfo", page);
      renderPage(page, info, div, fontRevision, rememberSurface, prioritize && visibleComposition && !!composition?.text, resize,
        compare ? receiptView : undefined);
    } catch (error) {
      // Presentation fallback only: never replay the already committed command.
      if (resize) { render(); return; }
      throw error;
    }
  }
  while (pages.children.length > pageCount) pages.lastElementChild!.remove();
  if (previous) {
    viewport.scrollTop = previous.top;
    viewport.scrollLeft = previous.left;
  }
  renderedDocument = adapter.documentId;
  renderedCore = adapter.doc;
  qaInputBoundary?.("screen-published");
  if(infos&&deferredCompositionPages&&!fontPresentation&&!resize&&!composing&&!adapter.transientEdit&&
      (visibleBodyEdit||localTextScreen)&&adapter.localBodyTextIdentified&&document.fonts.status!=="loading"){
    const environment=adapter.localBodyEnvironmentToken(),epoch=adapter.localBodyEnvironmentToken(true);
    if(environment!==undefined&&epoch!==undefined)bodyPresentation={doc:adapter.doc,id:adapter.documentId,
      revision:adapter.revision,generation:renderGeneration,environment,epoch,fonts:fontRevision,dpr:devicePixelRatio,
      dimensions:infos.map(info=>({width:info.width,height:info.height}))};
  }
  if (!hostRoom || adapter.documentId !== inertPlaceholderId)
    requestPageFonts(adapter, pages, textEditPresentation && !files.busy);
  // A standalone file open has now validated and published every page and
  // collected its font demand. Retire offscreen ink before accepting input.
  if(replaced && files.busy && !prioritize && reusePages && activeWorkset(document) &&
      editor.selection.kind==='caret' && adapter.scope==='edit' && !adapter.transientEdit && !composing){
    const visible=activePageRange(pages,viewport,editor.cursorRect().pageIndex);
    if(visible)for(const div of Array.from(pages.children) as HTMLElement[]){
      if(visible.has(Number(div.dataset.page)))continue;
      hideWorksetPage(div);
      deferredCompositionPages=true;
    }
  }
  syncFontNotice();
  scheduleFontRefresh("render-tail");
  if (replaced) $("error").hidden = true;
  // Page finalization ends above. Hold only live scalar/identity witnesses,
  // not a model, owner receipt, DPI receipt or page transaction.
  const focus=editor.selection;
  const selectionCurrent=split?editor.cellApplySelectionWitness():undefined;
  const current=()=>receiptView.current() && editor.selection===focus &&
    selectionCurrent?.()===true && focus.kind==="caret" &&
    focus.focus.kind==="cell"&&!nested(focus.focus) && !replaced && !resize &&
    !visibleBodyEdit && !visibleResize && !visibleComposition && !files.busy && !clipboardBusy &&
    !deferredCompositionPages && !pages.querySelector("[data-render-pending],[data-ime-canvas],[data-resize-canvas]");
  return () => {
  if(checkCellFrame&&!frameCurrent()){
    // The displayed page cannot lend geometry to a different native document
    // generation. Re-render once without page receipt reuse; never redo Apply.
    if(!repairCellFrame)
      return withQaReadPhase(adapter.doc,"cell-frame-repair",()=>render(false,false,false,undefined,undefined,false,true));
    pages.replaceChildren();
    renderedDocument=undefined;
    throw Error("Current cell display could not be verified after rerender");
  }
  const display=()=>paint(replaced ? undefined : changedCellClose, (!!infos && compositionSurface && sameBodyParagraph) || (standaloneText && textRange));
  const fence=split?adapter.cellApplyDisplayFence(current):undefined;
  withQaReadPhase(adapter.doc,"ui-display",()=>split?adapter.withUpdateReads(display,fence??(()=>false)):display());
  if (resize) {
    // Only presentation is coalesced. Every key has already completed its own
    // Core command, validation, snapshot and History entry synchronously.
    // A normal render/scroll/selection/font/document transition cancels this
    // generation. Completion reads the current document, never queued edits.
    const generation = renderGeneration, doc = adapter.doc, id = adapter.documentId;
    resizeCompletion = window.setTimeout(() => {
      resizeCompletion = undefined;
      if (generation === renderGeneration && doc === adapter.doc && id === adapter.documentId) {
        finishResizePages();
      }
    }, 300);
  }
  if (visibleBodyEdit && !fontPresentation) finishCompositionPages();
  if (replaced) document.dispatchEvent(new CustomEvent("rhwp:reveal-selection"));
  };
  };
  if(checkCellFrame){
    // Close the actual page-owned transaction before invoking the display.
    const publish=withQaReadPhase(adapter.doc,"page-job",()=>adapter.withUpdateReads(pageJob));
    return publish?.();
  }
  return withQaReadPhase(adapter.doc,"legacy-render",()=>adapter.withUpdateReads(()=>pageJob()?.()));
  }catch(error){if(meter)meter.metrics.failures++;throw error}
  finally{if(meter)meter.metrics.render.add(performance.now()-started)}
}
type ActivePageProof={doc:typeof adapter.doc;id:string;revision:number;generation:number;
  native:number;fonts:number;environment:string;dpi:number;zoom:string;svg:Element};
const activePageProofs=new WeakMap<HTMLElement,ActivePageProof>();
function hideWorksetPage(div:HTMLElement){
  if(div.style.contentVisibility!=='hidden')div.style.contentVisibility='hidden';
  if(div.style.visibility!=='hidden')div.style.visibility='hidden';
  if(div.dataset.renderPending!=='workset')div.dataset.renderPending='workset';
  activePageProofs.delete(div);
  pagePresenter.release(div);
}
function activePageReady(page:HTMLElement):boolean {
  const p=activePageProofs.get(page);
  return !!p&&p.doc===adapter.doc&&p.id===adapter.documentId&&p.revision===adapter.revision&&
    p.generation===renderGeneration&&p.native===screenInputDispatchEpoch(adapter.doc)&&
    p.fonts===fontSupplyRevision()&&p.environment===adapter.observedLocalBodyEnvironment()&&
    p.dpi===devicePixelRatio&&p.zoom===pages.style.zoom&&p.svg===page.querySelector(':scope > svg')&&
    !page.matches('[data-render-pending],[data-ime-canvas],[data-resize-canvas]')&&
    !adapter.hasPendingLocalBodyFlow()&&!adapter.transientEdit&&document.fonts.status==='loaded';
}
function renderPage(page: number, info: BodyPageInfo, div: HTMLElement | undefined, fontRevision: number, reusePages: boolean, hangulUpdate = false, resizeCanvas = false, receiptView?: ScreenReceiptView) {
  const native=screenInputDispatchEpoch(adapter.doc),environment=adapter.observedLocalBodyEnvironment();
  try {
    pagePresenter.renderPage(page, info, div, fontRevision, reusePages, hangulUpdate, resizeCanvas, receiptView);
  } catch (error) {
    freezeDiagnosticFor(error, 'RENDER_FAILED', 'page-presenter');
    throw error;
  }
  const mounted=pages.children[page] as HTMLElement|undefined,svg=mounted?.querySelector(':scope > svg');
  if (mounted) paintBodyCorners(mounted, info);
  if(activeWorkset(document)&&mounted&&svg&&native!==undefined&&native===screenInputDispatchEpoch(adapter.doc)&&
    environment!==undefined&&environment===adapter.observedLocalBodyEnvironment()&&!adapter.hasPendingLocalBodyFlow())
    activePageProofs.set(mounted,{doc:adapter.doc,id:adapter.documentId,revision:adapter.revision,
      generation:renderGeneration,native,fonts:fontRevision,environment,dpi:devicePixelRatio,zoom:pages.style.zoom,svg});
}
// B resize-drain: yield only committed presentation, never input/History.
// Uses A's existing cancellation slots and validated renderPage, no scene/cache prerequisite.
function finishResizePages() {
  stopDeferredPages();
  const generation = renderGeneration, doc = adapter.doc, id = adapter.documentId;
  const revision = adapter.revision, fonts = fontSupplyRevision(), dpi = devicePixelRatio;
  const schedule = () => { deferredFrame = requestAnimationFrame(() => {
    deferredFrame = undefined; deferredTask = window.setTimeout(run, 0);
  }); };
  const run = () => {
    deferredTask = undefined;
    if (generation !== renderGeneration || doc !== adapter.doc || id !== adapter.documentId ||
        revision !== adapter.revision || composing) return;
    if (fonts !== fontSupplyRevision() || dpi !== devicePixelRatio) { render(); return; }
    try {
      const visible = pages.querySelector<HTMLElement>("[data-resize-canvas]");
      const div = visible ?? pages.querySelector<HTMLElement>("[data-render-pending]");
      if (!div) { deferredCompositionPages = false; return; }
      const page = Number(div.dataset.page);
      adapter.withUpdateReads(() => {
        renderPage(page, adapter.readLayout("getPageInfo", page), div, fonts, true);
      });
      // Multiple visible pieces of a selected table must all have fresh ink
      // before paint(), which otherwise correctly falls back to a full render.
      if (!pages.querySelector("[data-resize-canvas]")) paint();
      deferredCompositionPages = !!pages.querySelector("[data-render-pending]");
      if (deferredCompositionPages || pages.querySelector("[data-resize-canvas]")) schedule();
      else requestPageFonts(adapter, pages);
    } catch (error) { files.ui.error(error); render(); }
  };
  schedule();
}
// These callbacks always read the current document/composition, never a queued
// revision (IME may reuse revision numbers). A new visible page must not expose
// old SVG. No Core cache or input/Command coalescing is added.
function flushCompositionPages() {
  if (!deferredCompositionPages) return;
  try {
    if(activeWorkset(document)&&!composing&&!adapter.transientEdit&&
      !pages.querySelector('[data-render-pending]:not([data-render-pending="workset"])')&&
      pages.querySelector('[data-render-pending="workset"]')){
      // Re-enter the ordinary complete-layout renderer on demand; its workset
      // branch selects viewport+buffer and the current caret before publication.
      const needed=activePageRange(pages,viewport,editor.cursorRect().pageIndex);
      if(!needed){render();return;}
      const visible=[...pages.children] as HTMLElement[];
      const fresh=visible.filter(p=>!p.hasAttribute('data-render-pending'));
      if(!fresh.length||fresh.some(p=>!activePageReady(p))){render();return;}
      adapter.withUpdateReads(()=>{for(const n of needed){const div=visible[n];
        if(div?.hasAttribute('data-render-pending'))renderPage(n,adapter.readLayout('getPageInfo',n),div,fontSupplyRevision(),true);}});
      for(const div of visible)if(!needed.has(Number(div.dataset.page))&&!div.contains(document.activeElement)){
        hideWorksetPage(div);
      }
      deferredCompositionPages=!!pages.querySelector('[data-render-pending]');
      requestPageFonts(adapter,pages,true);scheduleFontRefresh('deferred-drain');return;
    }
    if(prepareBodySelectionSurfaces())return;
    if (fontViewportActive() && editor.selection.kind === 'caret' &&
        !pages.querySelector('[data-render-pending]:not([data-render-pending="font"])')) {
      // Scroll/zoom consumes only newly exposed pending font surfaces. It must
      // not invalidate already current pages or restart an all-page drain.
      const bounds = viewport.getBoundingClientRect();
      if (![bounds.top,bounds.bottom,bounds.left,bounds.right].every(Number.isFinite) ||
          bounds.width <= 0 || bounds.height <= 0) {
        fontViewportDocument = undefined; render(); return;
      }
      const caretPage = editor.cursorRect().pageIndex;
      const needed = [...pages.querySelectorAll<HTMLElement>('[data-render-pending="font"]')].filter(div => {
        const rect = div.getBoundingClientRect();
        return Number(div.dataset.page) === caretPage ||
          rect.bottom > bounds.top && rect.top < bounds.bottom && rect.right > bounds.left && rect.left < bounds.right;
      });
      if (!needed.length) return;
      adapter.completeLocalBodyFlow();
      adapter.withUpdateReads(() => {
        for (const div of needed) {
          const page = Number(div.dataset.page);
          renderPage(page, adapter.readLayout('getPageInfo',page), div, fontSupplyRevision(), true);
        }
      });
      deferredCompositionPages = !!pages.querySelector('[data-render-pending]');
      requestPageFonts(adapter,pages,true); scheduleFontRefresh("deferred-drain");
      return;
    }
    render();
  }
  catch (error) { files.ui.error(error); }
}
viewport.addEventListener("scroll", refreshSelectionViewport, { passive: true });
new ResizeObserver(refreshSelectionViewport).observe(viewport);
// The existing zoom controller changes the page container, not the viewport's
// content box. Flush before newly exposed pages can retain hidden/stale ink.
let pageDisplayStyle = pages.getAttribute("style");
new MutationObserver(() => {
  const current = pages.getAttribute("style");
  // Fit mode may write its unchanged zoom during a state refresh.
  if (current === pageDisplayStyle) return;
  pageDisplayStyle = current;
  refreshSelectionViewport();
}).observe(pages, { attributes: true, attributeFilter: ["style"] });
// A matching commit already has exact current-page ink. Finish hidden pages
// one at a time after yielding a frame; never defer a model edit or validation.
// A render cancels this generation. Document identity is checked as well because
// transient IME restore/insert reuses revision numbers.
function finishCompositionPages() {
  stopDeferredPages();
  if (!deferredCompositionPages) return;
  if(activeWorkset(document)&&pages.querySelector('[data-render-pending="workset"]')&&
    !pages.querySelector('[data-render-pending]:not([data-render-pending="workset"])'))return;
  // A committed BODY screen policy leaves hidden pages pending until needed.
  if(bodyPresentation&&pages.querySelector('[data-render-pending="body-edit"]')&&!pages.querySelector('[data-render-pending]:not([data-render-pending="body-edit"])'))return;
  const generation = renderGeneration, doc = adapter.doc, documentId = adapter.documentId;
  const run = () => {
    deferredTask = undefined;
    if (generation !== renderGeneration || adapter.doc !== doc || adapter.documentId !== documentId || composing) return;
    try {
      const div = pages.querySelector<HTMLElement>('[data-render-pending]:not([data-render-pending="font"])');
      if (!div) { deferredCompositionPages = !!pages.querySelector('[data-render-pending]'); return; }
      const page = Number(div.dataset.page);
      // Page metadata, marker settings and label geometry share only this
      // synchronous page application. Next hidden page starts a fresh scope.
      adapter.withUpdateReads(() => {
        renderPage(page, adapter.readLayout("getPageInfo", page), div, fontSupplyRevision(), true);
      });
      deferredCompositionPages = !!pages.querySelector("[data-render-pending]");
      if (pages.querySelector('[data-render-pending]:not([data-render-pending="font"])')) schedule();
      else requestPageFonts(adapter, pages);
    } catch (error) { files.ui.error(error); }
  };
  const schedule = () => {
    deferredFrame = requestAnimationFrame(() => {
      deferredFrame = undefined;
      deferredTask = window.setTimeout(run, 0);
    });
  };
  // The first frame presents the already updated caret/input page. Even if the
  // browser delays actual paint, each offscreen task remains independently bounded.
  deferredFrame = requestAnimationFrame(schedule);
}
let formatViewKey = "";
function syncFormatView(owners?: OwnerProjection) {
  const key = JSON.stringify([
    adapter.documentId,
    adapter.revision,
    editor.selection,
    editor.typing,
    editor.currentSelectionGeneration,
    fontSupplyRevision(), devicePixelRatio,
  ]);
  if (formatViewKey === key) return;
  formatViewKey = key;
  try {
    const state = readEditorDisplay(editor,"selection",
      (_owners,retry)=>retry?editor.freshDisplayFormat("char"):readFormatPresentation(editor,"char"),
      ()=>withCellDisplayOwner(owners,()=>readFormatPresentation(editor,"char")));
    if (document.getElementById("selection-font")) {
      projectText("selection-font", state.fontFamily === undefined ? "혼합 / 조회 불가" : String(state.fontFamily));
      projectText("selection-font-size", state.fontSize === undefined ? "혼합 / 조회 불가" : `${state.fontSize} pt`);
    }
    for (const name of ["bold", "italic", "underline"])
      markFormatToggle($(name) as HTMLButtonElement,formatToggleState(state,name));
  } catch (error) {
    if (document.getElementById("selection-font")) {
      projectText("selection-font", "조회 불가");
      projectText("selection-font-size", "조회 불가");
    }
    for (const name of ["bold", "italic", "underline"])
      markFormatToggle($(name) as HTMLButtonElement,formatToggleState({},name),String(error));
  }
}
/** A Core text edit with identical pagination keeps existing page surfaces. */
function publishCellInsert(): boolean {
  const selection = editor.selection;
  if (!activeWorkset(document) || renderedDocument !== adapter.documentId ||
      selection.kind !== "caret" || selection.focus.kind !== "cell" || composing ||
      adapter.transientEdit || files.busy || clipboardBusy || document.fonts.status !== "loaded" ||
      pages.querySelector("[data-ime-canvas],[data-resize-canvas]")) return false;
  const update = adapter.consumeCellPageUpdate(selection.focus);
  if (!update || update.pageCount !== pages.children.length) return false;
  const caretPage = pages.children[update.cursor.pageIndex] as HTMLElement | undefined;
  if (!caretPage || caretPage.hasAttribute("data-render-pending") || !caretPage.querySelector(":scope > svg"))
    return false;
  const changed: HTMLElement[] = [];
  stopDeferredPages();
  bodyPresentation = undefined;
  renderGeneration++;
  try {
    adapter.withUpdateReads(() => {
      for (const page of update.pages) {
        const node = pages.children[page] as HTMLElement | undefined;
        if (!node || node.hasAttribute("data-render-pending")) continue;
        renderPage(page, adapter.readLayout("getPageInfo", page), node, fontSupplyRevision(), true);
        changed.push(pages.children[page] as HTMLElement);
      }
    });
  } catch {
    return false; // Retry presentation with the committed document.
  }
  requestPageFonts(adapter, pages, true, changed);
  syncFontNotice();
  scheduleFontRefresh("render-tail");
  qaInputBoundary?.("screen-published");
  paint();
  return true;
}

function paint(changedCellClose?: () => void, rangeRendered = false) {
  // The shared frame cannot select or edit its startup placeholder.
  if(hostRoom && adapter.documentId===inertPlaceholderId)return;
  adapter.completeLocalBodyFlow();
  return adapter.withUpdateReads(() => {
  // The zoom-aware pointer capture path can bypass the legacy handler. Restore
  // SVG before any non-caret selection asks for exact glyph/object boundaries.
  if (!composing && editor.selection.kind !== "caret" && pages.querySelector("[data-ime-canvas]")) {
    render();
    return;
  }
  const cellSelection = editor.selection.kind === "cells" || editor.selection.kind === "table";
  if (pages.querySelector("[data-resize-canvas]") && !cellSelection) { render(); return; }
  // Selection geometry must never measure stale hidden SVG. Normal caret moves
  // into an unprepared page and any range selection synchronously finish it.
  // A restored IME range already has current SVG for the viewport and caret
  // when paint is called directly by its render pass.
  if (deferredCompositionPages && (!cellSelection && editor.selection.kind !== "caret" && !rangeRendered ||
      cellSelection && editor.rectangles().some(r => pages.querySelector(`[data-page="${r.pageIndex}"]`)?.hasAttribute("data-render-pending")) ||
      pages.querySelector(`[data-page="${editor.cursorRect().pageIndex}"]`)?.hasAttribute("data-render-pending"))) {
    const range = editor.selection;
    const workset = range.kind === "text" && sameContainer(range.anchor, range.focus) &&
      activeWorkset(document) && !composing && !adapter.transientEdit && !files.busy &&
      !pages.querySelector('[data-render-pending]:not([data-render-pending="workset"])')
      ? activePageRange(pages, viewport, editor.cursorRect().pageIndex, undefined, 0) : undefined;
    if (!(workset && [...workset].every(i => {
      const node = pages.children[i] as HTMLElement | undefined;
      return node && activePageReady(node);
    })) && !prepareBodySelectionSurfaces()) { render(); return; }
  }
  const synchronousClose = pages.children.length>1&&editor.selection.kind==="caret"&&
    editor.selection.focus.kind==="cell"&&!nested(editor.selection.focus)&&!composing&&
    !adapter.transientEdit&&document.fonts.status==="loaded" ? changedCellClose : undefined;
  editor.withCellBlockPresentation(owners=>paintSelection(owners,synchronousClose));
  });
}
// A selection moves over the same rendered document. Reuse its Core run
// geometry while that exact SVG/document/revision remains on screen. A render
// replaces the SVG; edits, undo/redo and document replacement also invalidate
// the identity checks. Scroll/zoom never change these document coordinates.
const selectionLayouts = new WeakMap<SVGSVGElement, {
  doc: RhwpAdapter["doc"]; documentId: string; revision: number; native?: number; runs: Run[];
}>();
const pagePresenter = createPagePresenter({
  adapter, document, pages,
  invalidateSelectionSvg: svg => { selectionLayouts.delete(svg); invalidatePaintedGlyphs(svg); },
});
function selectionRuns(viewEditor: Interaction, page: number): readonly Run[] {
  const a = viewEditor.adapter;
  const svg = pages.querySelector<SVGSVGElement>(`[data-page="${page}"] > svg`);
  const cached = svg && selectionLayouts.get(svg);
  if (cached && cached.doc === a.doc && cached.documentId === a.documentId && cached.revision === a.revision && cached.native === a.nativeMutationGeneration())
    return cached.runs;
  const runs = a.runs(page);
  if (svg) selectionLayouts.set(svg, { doc: a.doc, documentId: a.documentId, revision: a.revision, native: a.nativeMutationGeneration(), runs });
  return runs;
}
// Paint projection only: never truncate the logical selection or owner checks.
// Read all runs of each visible page; a paragraph/inline table can span pages.
let selectionPaintPageKey: string | undefined;
let selectionPaintNative: number | undefined;
function visibleSelectionPages(): Set<number> | undefined { return readVisibleSelectionPages(pages,viewport); }
function selectionPageKey(visible: Set<number> | undefined): string {
  return visible ? [...visible].join(",") : "all";
}
let selectionPaintDeferred = false;
function refreshSelectionViewport() {
  if (selectionPaintDeferred && viewport.clientWidth && viewport.clientHeight) {
    editor.withViewQueries(paintSelectionGeometry);
  }
  flushCompositionPages();
  if (editor.selection.kind !== "text") return;
  // Reproject newly exposed pages from current state, synchronously. No stale
  // callback, new document cache or Selection/History mutation is introduced.
  if (selectionPageKey(visibleSelectionPages()) === selectionPaintPageKey &&
      selectionPaintNative===adapter.nativeMutationGeneration()) return;
  editor.withViewQueries(paintSelectionGeometry);
}
// No retained geometry or command authority: this stamp describes the
// overlay already on screen. A missing/different stamp takes the old paint.
const selectionPaintStamp = () => {
  const environment = adapter.localBodyEnvironmentToken(true);
  if (!environment) return;
  return JSON.stringify([adapter.documentId, adapter.revision, editor.currentSelectionGeneration,
    editor.selection, editor.typing, adapter.scope, adapter.documentLocked, adapter.viewerOnlyReason,
    environment, renderGeneration, fontSupplyRevision(), document.fonts.status, pages.style.zoom, adapter.nativeMutationGeneration()]);
};
let paintedCellSelection: {
  native: typeof adapter.doc; stamp: string; formats?: Readonly<Partial<Record<FormatKind, FormatState>>>;
} | undefined;
function withCellDisplayOwner<T>(owners: OwnerProjection | undefined, read: () => T): T {
  const s = editor.selection;
  return (s.kind === "cells" || s.kind === "table") && owners?.isCurrent(adapter)
    ? adapter.withOwnerReads(read, owners) : read();
}
let f5Visual:{id:number;cells:number[]} | undefined;
// Test-only readonly port: does not requery Core, flush work or expose DOM references.
if(f5SliceEnabled)Object.defineProperty(window,"__oneditQaF5Slice", {value:()=>f5Render.snapshot(qaReadPhaseSnapshot ? currentF5Epoch(adapter.doc,true) : undefined)});
function currentF5Epoch(native:typeof adapter.doc, observeOnly=false): F5Epoch | undefined {
  if(native!==adapter.doc||renderedDocument!==adapter.documentId||editor.selection.kind!=="cells"||
     files.busy||clipboardBusy||composing||adapter.transientEdit||adapter.hasPendingLocalBodyFlow()||adapter.scope!=="edit"||adapter.documentLocked||
     adapter.viewerOnlyReason||document.fonts.status!=="loaded"||pages.children.length!==5||
     pages.querySelector("[data-ime-canvas],[data-resize-canvas]")||hasOpenDialog(document, "format"))return;
  const pending=[...pages.querySelectorAll<HTMLElement>("[data-render-pending]")];
  if(deferredCompositionPages&&!pending.length)return;
  if(pending.length){
    const visible=visibleSelectionPages();
    if(!visible||pending.some(p=>p.parentNode!==pages||!Number.isSafeInteger(Number(p.dataset.page))||
      p.dataset.renderPending!=="font"||visible.has(Number(p.dataset.page))||
      p.style.visibility!=="hidden"||p.style.contentVisibility!=="hidden"))return;
  }
  const environment=observeOnly?adapter.observedLocalBodyEnvironment():adapter.localBodyEnvironmentToken();
  if(environment===undefined)return;
  return {docId:adapter.documentId,revision:adapter.revision,selectionGen:editor.currentSelectionGeneration,
    layoutGen:renderGeneration,fontEpoch:fontSupplyRevision(),native:adapter.nativeMutationGeneration(),
    state:JSON.stringify([environment,pages.style.zoom,editor.selection,editor.typing,
      adapter.savedRevision,files.dirty,editor.history.undoDepth,editor.history.redoDepth])};
}
function f5SelectionCells(owners?:OwnerProjection){
  if(!owners?.isCurrent(adapter))return;
  const s=editor.capture().selection;
  if(s.kind!=="cells")return;
  const grid=adapter.withOwnerReads(()=>adapter.cells(s.focus),owners);
  if(!ordinaryF5Grid(s,grid))return;
  const a=grid.find(b=>b.cellIdx===s.anchor.cell)!,b=grid.find(b=>b.cellIdx===s.focus.cell)!;
  return (s.phase===3?grid:grid.filter(x=>x.row>=Math.min(a.row,b.row)&&x.row<=Math.max(a.row,b.row)&&
     x.col>=Math.min(a.col,b.col)&&x.col<=Math.max(a.col,b.col))).map(x=>x.cellIdx);
}
// QA read-only witness is deliberately independent of f5Render. It records
// the actual mounted geometry and native target reference captured by
// Interaction's selection setter, with no getter or fallback execution here.
let qaSelectionMount: (()=>unknown)|undefined;
if(qaReadPhaseSnapshot){
  Object.defineProperty(window,"__oneditQaReadLifetimes",{value:qaReadPhaseSnapshot});
  Object.defineProperty(window,"__oneditQaSelectionMount",{value:()=>qaSelectionMount?.()??null});
}
function noteQaSelectionMount(viewEditor:Interaction,page:HTMLElement,r:{pageIndex:number;x:number;y:number;height:number}) {
  const owner=viewEditor.qaCellTarget();
  const svg=page.querySelector(":scope > svg"),overlay=page.querySelector(".highlight-cells path[d]");
  if(!owner||!svg||!overlay)return;
  const native=adapter.nativeMutationGeneration(),rev=adapter.revision,layout=renderGeneration,
    font=fontSupplyRevision(),dpr=devicePixelRatio,zoom=pages.style.zoom,left=input.style.left,top=input.style.top;
  qaSelectionMount=()=>({
    current:owner.current()&&native===adapter.nativeMutationGeneration()&&adapter.revision===rev&&layout===renderGeneration&&
      font===fontSupplyRevision()&&document.fonts.status==="loaded"&&dpr===devicePixelRatio&&zoom===pages.style.zoom&&
      !adapter.hasPendingLocalBodyFlow()&&!adapter.transientEdit&&!composing&&!files.busy&&
      page.isConnected&&page.parentNode===pages&&!page.hasAttribute("data-render-pending")&&page.querySelector(":scope > svg")===svg&&
      overlay.isConnected&&page.contains(overlay)&&left===input.style.left&&top===input.style.top,
    docId:owner.docId,revision:rev,selectionGen:owner.generation,native,layout,font,dpr,zoom,target:owner.target,
    owner:owner.position,phase:owner.phase,caret:{...r},input:{left,top,focused:document.activeElement===input},
  });
}
function paintSelectionGeometry(owners?:OwnerProjection) {
  paintedCellSelection = undefined;
  qaSelectionMount=undefined;
  const viewEditor = editor;
  // Read authoritative SVG/caret coordinates before mutating absolute overlays.
  // Only text highlighting is viewport-scoped; full owner/graph checks remain
  // in Interaction.rectangles, and all other selection kinds use the same path.
  const {visible,rectangles}=withCellDisplayOwner(owners,
    () => screenSelection(viewEditor,pages,viewport,owners,page=>selectionRuns(viewEditor,page)));
  const rects = selectionPaintBoxes(pages, visible ? rectangles.filter(r => visible.has(r.pageIndex)) : rectangles);
  selectionPaintNative = viewEditor.adapter.nativeMutationGeneration();
  selectionPaintPageKey = viewEditor.selection.kind === "text" ? selectionPageKey(visible) : undefined;
  const r = withCellDisplayOwner(owners, () => viewEditor.presentationCursorRect() ?? viewEditor.cursorRect());
  const compositionBoxes = composing ? compositionCursorBoxes(viewEditor, composition) : [];
  const page = pages.querySelector<HTMLElement>(`[data-page="${r.pageIndex}"]`);
  // A hidden host iframe has no displayed page scale. The viewport
  // observer projects the current selection again as soon as it is visible.
  selectionPaintDeferred = !!page && !page.getBoundingClientRect().width;
  const point = page && !selectionPaintDeferred ? viewportPoint(page, viewport, r.x, r.y) : undefined;
  clearSelectionMarks(pages);
  paintTableGuides(viewEditor,pages);
  let f5Overlay:SVGSVGElement|undefined;
  for (const pageIndex of new Set(rects.map(r => r.pageIndex))) {
    const bands = rects.filter(r => r.pageIndex === pageIndex && r.width > 0 && r.height > 0);
    if (!bands.length) continue;
    const x = Math.min(...bands.map(r => r.x)), y = Math.min(...bands.map(r => r.y));
    const width = Math.max(...bands.map(r => r.x + r.width)) - x;
    const height = Math.max(...bands.map(r => r.y + r.height)) - y;
    // Paint the existing exact union once per page. Independently composited
    // fractional div edges create bright seams and doubled inversion lines.
    // A single nonzero path shares internal edges without rounding selection
    // endpoints or tinting the bounding rectangle's unselected gaps.
    const el = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const path = document.createElementNS(el.namespaceURI, "path");
    const cells = viewEditor.selection.kind === "cells";
    el.setAttribute("class", cells ? "highlight highlight-cells" : "highlight");
    el.setAttribute("aria-hidden", "true");
    el.setAttribute("viewBox", `0 0 ${width} ${height}`);
    Object.assign(el.style, { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px`, background: "none" });
    path.setAttribute("fill", cells ? "#d2daf2" : "#b8d8ff");
    path.setAttribute("fill-rule", "nonzero");
    path.setAttribute("d", bands.map(r => `M${r.x-x} ${r.y-y}h${r.width}v${r.height}h${-r.width}Z`).join(""));
    el.append(path);
    appendSelectionMark(pages, pages.querySelector(`[data-page="${pageIndex}"] .overlay`), el);
    if(f5Visual&&cells&&pageIndex===r.pageIndex)f5Overlay=el;
  }
  if (page && point) {
    const shaded = paintCompositionCursor(document, pages, compositionBoxes);
    const selection = viewEditor.selection;
    // A Shift reversal can retain its text anchor at the focus. It paints
    // the same caret as a click, while the selection model keeps that anchor.
    const collapsed = selection.kind === "text" && samePosition(selection.anchor, selection.focus);
    if (!shaded && (selection.kind === "caret" || collapsed)) {
      const cursor = document.createElement("div");
      cursor.className = "caret";
      Object.assign(cursor.style, {
        left: `${r.x}px`,
        top: `${r.y}px`,
        height: `${r.height}px`,
      });
      appendSelectionMark(pages, page.querySelector(".overlay"), cursor);
    }
    input.style.left = `${point.x}px`;
    input.style.top = `${point.y}px`;
    if(qaReadPhaseSnapshot)noteQaSelectionMount(viewEditor,page,r);
    if(f5Visual&&f5Overlay){
      const node=f5Overlay, svg=page.querySelector(":scope > svg"), path=node.firstElementChild;
      const d=path?.getAttribute("d"), left=input.style.left, top=input.style.top;
      const viewBox=node.getAttribute("viewBox"), style=node.getAttribute("style"), fill=path?.getAttribute("fill");
      f5Render.visual(f5Visual.id,viewEditor.selection,r,rects,f5Visual.cells,()=>
        !!svg&&!!path&&!!d&&page.parentNode===pages&&page.isConnected&&node.isConnected&&
        !page.hasAttribute("data-render-pending")&&page.style.visibility!=="hidden"&&
        page.style.contentVisibility!=="hidden"&&page.querySelector(":scope > svg")===svg&&
        node.parentNode===page.querySelector(".overlay")&&node.firstElementChild===path&&path.getAttribute("d")===d&&
        node.classList.contains("highlight-cells")&&!node.hasAttribute("hidden")&&
        node.getAttribute("viewBox")===viewBox&&node.getAttribute("style")===style&&path.getAttribute("fill")===fill&&
        input.isConnected&&input.style.left===left&&input.style.top===top);
    }
    if (viewEditor.selection.focus.kind === "cell" && !composing && !adapter.transientEdit) {
      const stamp = selectionPaintStamp();
      if (stamp) paintedCellSelection = {native: adapter.doc, stamp};
    }
  }
}
function projectText(id: string, text: string) {
  const node = $(id); if (node.textContent !== text) node.textContent = text;
}

let publishHostState:(()=>void)|undefined;
const coordinatorTrace=configureEditorDisplay(editor,()=>{
  if(renderedDocument!==adapter.documentId||files.busy||clipboardBusy||composing||
      adapter.transientEdit||document.fonts.status!=="loaded"||pages.children.length<2)return;
  // Geometry stays on the authoritative renderer. Unrelated pending
  // offscreen pages do not supply or invalidate structural membership.
  return `${renderGeneration}:${fontSupplyRevision()}:${devicePixelRatio}:${pages.style.zoom}:${pages.children.length}`;
},location.href,window.parent===window);
if(coordinatorTrace)Object.defineProperty(window,"__oneditQaEditorCoordinator",{value:coordinatorTrace});
function paintSelection(owners?:OwnerProjection, changedCellClose?:()=>void, projectGeometry = true) {
  return publishEditorDisplay(editor,()=>withFormatPresentationRead(editor, () => {
  menuSettings?.sync();
  headerFooter?.sync();
  pageNumber?.sync();
  columns?.sync();
  // Resize only changes geometry. UI2 already projects passive format state
  // after the frame and flushes it before toolbar/menu actions. Avoid reading
  // all selected text formats again on every size key; blocking admission still
  // updates immediately, and every real command revalidates its live owner.
  const reason = formatUIBlockReason({fileBusy:files.busy,composing:false,clipboardBusy,modal:hasOpenDialog(document)});
  const resizeFormatsUnchanged = !reason && adapter.scope === "edit" && !adapter.documentLocked && renderedDocument === adapter.documentId &&
    !!document.getElementById("integration-menus") && !!pages.querySelector("[data-resize-canvas]");
  const keepFormat = !reason && keepTypingFormatPresentation(editor);
  if (!changedCellClose && !resizeFormatsUnchanged && !keepFormat) syncFormatView(owners);
  if (projectGeometry) paintSelectionGeometry(owners);
  projectText("status",specialEditingStatus(document,editor));
  const statusTitle = adapter.viewerOnlyReason ?? "";
  if ($("status").title !== statusTitle) $("status").title = statusTitle;
  const statistics=characterStatistics(editor);statistics.sync();
  try { projectText("selection", readEditorDisplay(editor,"selection-status",()=>statistics.selection(),
    ()=>withCellDisplayOwner(owners,()=>statistics.selection()))); }
  catch (error) { $("selection").textContent="선택정보 확인 불가";console.warn('선택 글자수 조회 실패',error); }
  projectSaveNotice();
  pasteResult.sync();
  $("download-confirm").toggleAttribute("hidden",!files.pending);
  const saveBlocked = files.saveBlockReason !== null;
  $("save").toggleAttribute("disabled", saveBlocked);
  $("save-as").toggleAttribute("disabled", saveBlocked || !files.ui.standalone);
  $("download-confirm").toggleAttribute("disabled", files.busy || !files.ui.standalone);
  if(!activeWorkset(document))for (const id of ["new", "open", "close-document"])
    $(id).toggleAttribute("disabled", files.busy || !files.ui.standalone);
  // Cell guides and the authoritative overlay can invalidate earlier native
  // reads. Start the shared display reads only after that work has settled.
  if (changedCellClose && !resizeFormatsUnchanged && !keepFormat) syncFormatView(owners);
  if (activeWorkset(document)) {
    changedCellClose?.();
  } else if (!resizeFormatsUnchanged) {
    if (keepFormat) syncCommandToolbar(document, editor, !!reason, null, editMenuState(editor, !!reason, true));
    else {
      const painted = paintedCellSelection, values: Partial<Record<FormatKind, FormatState>> = {};
      withQaReadPhase(adapter.doc,"toolbar",()=>projectToolbarAdmission(document, editor, !!reason, reason, kind => {
        const value = readFormatPresentation(editor,kind);
        if (painted) values[kind] = value;
        return value;
      }, owners));
      if (changedCellClose && painted && !reason) changedCellClose();
      if (painted && paintedCellSelection === painted && painted.stamp === selectionPaintStamp()) {
        painted.formats = Object.freeze(values);
        if (!reason && owners?.isCurrent(adapter) &&
            (editor.selection.kind === "cells" || editor.selection.kind === "table"))
          rememberCellToolbar(document, painted.formats, cellToolbarContext(editor, !!reason, reason));
      }
    }
  }
  // Standalone menu publication owns its deferred quick-format checkpoint.
  if (!keepFormat && !activeWorkset(document)) {
    syncFormatAdditions();
    checkpointFormatPresentation(editor);
  }
  // Embedded Hosts already listen for the synchronous editor-state event.
  // A native-only change may not invalidate a UI domain, so keep the fallback.
  if(files.ui.standalone||!publishEditorChanges(files,document,()=>{}))publishHostState?.();
  if(f5Visual)f5Render.commitVisual();
  }),!!changedCellClose);
}
function revealCursor() {
  const r = editor.presentationCursorRect() ?? editor.cursorRect();
  const page = pages.querySelector<HTMLElement>(`[data-page="${r.pageIndex}"]`);
  if (!page || !page.getBoundingClientRect().width) return;
  const projected=viewportPoint(page,viewport,r.x,r.y);
  const top = projected.y;
  const left = projected.x;
  if (top < viewport.scrollTop + 16) viewport.scrollTop = Math.max(0, top - 16);
  else if (top + r.height*projected.scale > viewport.scrollTop + viewport.clientHeight - 16)
    viewport.scrollTop = top + r.height*projected.scale - viewport.clientHeight + 16;
  if (left < viewport.scrollLeft) viewport.scrollLeft = left;
  else if (left > viewport.scrollLeft + viewport.clientWidth - 16)
    viewport.scrollLeft = left - viewport.clientWidth + 16;
}
function updateView(action: () => void, afterF5?: () => void, trustedF5=false) {
  let revealed = false;
  try {
    $("error").hidden = true;
    action();
    if(f5SliceEnabled&&trustedF5&&afterF5&&!dialog.open){
      const native=adapter.doc, live=()=>currentF5Epoch(native);
      // Admission is optional. A read failure uses the untouched renderer;
      // never retry the selection mutation itself.
      let handled=false;
      editor.withCellBlockPresentation(owners=>{
        let id:number|undefined, cells:number[]|undefined;
        try{
          const epoch=live();
          if(epoch&&(cells=f5SelectionCells(owners)))id=f5Render.begin(epoch,live);
        }catch{/* legacy presentation below */}
        if(id===undefined||!cells)return;
        const selected=cells;
        handled=f5Render.write(id,()=>{
          f5Visual={id,cells:selected};
          try{files.ui.change(false);revealed=true;afterF5();}
          finally{f5Visual=undefined;}
        });
      });
      if(handled)return;
    }
    // Selection changes publish through the same explicit state boundary as
    // pointer/menu commands; overlay DOM is only a visual projection.
    if (afterF5 && !composing && !adapter.transientEdit && !deferredCompositionPages &&
        !pages.querySelector("[data-ime-canvas],[data-resize-canvas]")) {
      editor.withCellBlockPresentation(() => {
        files.ui.change(false);
        revealed = true;
        afterF5();
      });
      return;
    }
    files.ui.change(false);
  } catch (e) {
    knownDiagnosticError(e);
    $("error").textContent = editorFeedbackText(e);
    $("error").hidden = false;
  }
  if (!revealed) afterF5?.();
}
let embeddedFormatGuard: ReturnType<typeof formatInputGuard> | undefined;
function format(kind: FormatKind) {
  try {
    const captured = editor.capture();
    adapter.assertEditable(captured.selection.focus);
    for (const target of editor.targets(captured.selection)) adapter.assertEditable(target.p);
    if (kind === "cell" && nested(captured.selection.focus))
      throw Error("Core API 미지원: 중첩 셀 속성 변경");
    const state = editor.formatState(kind, captured.selection);
    if(kind==='char')state.__documentFonts=documentFontNames(editor.adapter);
    $("format-title").textContent = {
      char: "글자 모양",
      paragraph: "문단 모양",
      cell: "셀 속성",
    }[kind];
    $("format-note").textContent =
      kind === "cell"
        ? "선택한 셀에 적용합니다. 공유선은 선택된 이웃 셀도 함께 변경하며, 비선택 셀에 영향이 생기면 거절합니다. 그림·그라데이션 채우기는 조회·편집을 지원하지 않습니다."
        : "변경한 속성만 적용합니다. 혼합 값과 빈 항목은 유지하며, 음영 없음과 흰색은 구분됩니다.";
    if (kind === "paragraph" && nested(captured.selection.focus))
      $("format-note").textContent =
        "선택한 자식 셀 문단에 변경한 속성만 적용합니다. 혼합 값과 빈 항목은 유지합니다.";
    const changes = mountFields($("fields"), kind, state);
    const form = $<HTMLFormElement>("format-form");
    const guard = embeddedFormatGuard ??= formatInputGuard(form, {deferPointerSubmit: true});
    guard.open();
    showDocumentEditingDialog(dialog);
    if(f5SliceEnabled)f5Render.open(dialog);
    ($("fields").querySelector("input,select") as HTMLElement)?.focus();
    form.onsubmit = (e) => {
      e.preventDefault();
      if (!dialog.open || files.busy || clipboardBusy || composing || adapter.transientEdit) return;
      const before = presentationTarget();
      try {
        if (!submitFormatDraft(editor, kind, captured, guard, changes)) return;
      } catch (error) {
        knownDiagnosticError(error);
        $("format-note").textContent = editorFeedbackText(error);
        return;
      }
      closeEditorDialog(dialog);
      if (adapter.revision === before.revision) return;
      $("error").hidden = true;
      presentSafeCommand(before);
    };
  } catch (e) {
    knownDiagnosticError(e);
    $("error").textContent = editorFeedbackText(e);
    $("error").hidden = false;
    focus();
  }
}
$("cancel").onclick = () => {
  if(f5SliceEnabled&&dialog.open)f5Render.armClose(dialog);
  closeEditorDialog(dialog);
};
dialog.addEventListener("close", () => {
  if (dialog.open) {if(f5SliceEnabled)f5Render.closed(dialog,true);return;} // Never touch a reopened form.
  embeddedFormatGuard?.close();
  // Closing transfers focus synchronously. The queued close notification
  // owns presentation only; it cannot take focus from a later user action.
  // Only a proven unchanged close of this exact modal lifetime can use the
  // coordinator receipt. Unknown/implicit closes retain the original path.
  if(f5SliceEnabled&&f5Render.closed(dialog,false)&&cellDialogFor(document)?.ownsClosingDialog()){
    adapter.completeLocalBodyFlow();
    if(paintedCellSelection?.native===adapter.doc&&f5Render.isCurrent()){
      f5Render.reusedClose();return;
    }
  }
  // The integrated cell modal owns its admission publication, not the page
  // overlay. Reuse that already-painted overlay only after the same layout
  // barrier and only if all current cell view inputs still match.
  if (cellDialogFor(document)?.ownsClosingDialog() && paintedCellSelection &&
      !files.busy && !clipboardBusy && !composing && !adapter.transientEdit &&
      !deferredCompositionPages && !pages.querySelector("[data-resize-canvas],[data-ime-canvas]")) {
    adapter.completeLocalBodyFlow();
    if (paintedCellSelection.native === adapter.doc &&
        paintedCellSelection.stamp === selectionPaintStamp()) return;
  }
  paint();
});
syncFormatAdditions = mountFormatAdditions($("toolbar"), editor, {
  busy: () => composing || dialog.open || clipboardBusy || files.busy,
  command: (command, captured) => { safe(() => editor.execute(command, captured)); focus(); },
  dialog: () => document.dispatchEvent(new CustomEvent("rhwp:paragraph-lists")),
  feedback: message => { $("error").textContent = editorFeedbackText(message); $("error").hidden = false; },
});
$("table-object").onclick = () => {
  updateView(() => editor.selectTable());
  focus();
};
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-resize]"))
  b.onclick = () => {
    const [width, height] = b.dataset.resize!.split(",").map(Number);
    safe(() => editor.execute({ type: "resize", width, height }), false, true);
    focus();
  };
$("character").onclick = () => format("char");
$("paragraph").onclick = () => format("paragraph");
$("cell-format").onclick = event => {
  const command = cellDialogFor(document);
  if (command) { if (event.detail < 2) command.open("properties"); }
  else format("cell");
};
$("bold").onclick = () => {
  safe(() => editor.execute(characterStyleCommand("bold")));
  focus();
};
for (const name of ["italic", "underline"])
  $(name).onclick = () => {
    safe(() =>
      editor.execute({
        type: "char",
        props: { [name]: editor.formatState("char")[name] !== true },
      }),
    );
    focus();
  };
$("undo").onclick = () => {
  safe(() => runHistory(editor, false, clipboardBusy || files.busy), true);
  focus();
};
$("redo").onclick = () => {
  safe(() => runHistory(editor, true, clipboardBusy || files.busy), true);
  focus();
};
const tableToolBusy = () => files.busy || clipboardBusy || composing || adapter.transientEdit || hasOpenDialog(document);
for (const [id, mode] of Object.entries(quickTableEntries)) {
  $(id).onclick = () => {
    safe(() => {
      const target = assertTableEntry(editor, editor.capture(), mode, tableToolBusy());
      editor.execute(quickTableCommand(mode), target);
    });
    focus();
  };
}
for (const button of document.querySelectorAll<HTMLButtonElement>("[data-table]")) {
  button.onclick = () => {
    safe(() => {
      const command = directTableEdit(button.dataset.table);
      const reason = directTableReason(editor, command, tableToolBusy());
      if (reason) throw Error(reason);
      editor.execute(command, editor.capture());
    });
    focus();
  };
}
async function save(as = false) {
  $("error").hidden = true;
  await files.save(as);
  focus();
}
$("save").onclick = (e) => {
  if (e.detail < 2) void save();
};
$("save-as").onclick = (e) => {
  if (e.detail < 2) void save(true);
};
$("download-confirm").onclick = () => {
  const pending = files.pending;
  if (files.busy || !pending) return;
  // A fresh element owns this chooser's callbacks, even if an old chooser event
  // arrives after a later activation. Never attach "latest" to a shared input.
  const control = document.createElement("input");
  control.type = "file";
  control.accept = ".hwpx";
  $("error").hidden = true;
  control.onchange = async () => {
    const file = control.files?.[0];
    control.value = "";
    $("error").hidden = true;
    if (file) await files.confirmDownloaded(pending.requestId, file);
    focus();
  };
  control.oncancel = () => {
    files.cancelDownload(pending.requestId);
    focus();
  };
  control.click();
};
$("new").onclick = async (e) => {
  if (e.detail > 1) return;
  $("error").hidden = true;
  await files.newDocument();
  focus();
};
$("close-document").onclick = async (e) => {
  if (e.detail > 1) return;
  $("error").hidden = true;
  await files.closeDocument();
  focus();
};
const openControl = $<HTMLInputElement>("open");
const restoreOpenFocus = () => {
  // A chooser cancel has no change event. Restore only its abandoned focus;
  // an opening document/dialog or a newer control must keep its own focus.
  if (!files.busy && !hasOpenDialog(document) &&
      (document.activeElement === openControl || document.activeElement === document.body)) focus();
};
openControl.oncancel = restoreOpenFocus;
openControl.onchange = async (e) => {
  const control = e.target as HTMLInputElement,
    file = control.files?.[0];
  // Clear before every return/await, including dirty-warning cancellation. This
  // makes selecting the same file again a fresh browser change event.
  control.value = "";
  if (!file) { restoreOpenFocus(); return; }
  $("error").hidden = true;
  await files.open(file);
  focus();
};
if(new URL(location.href).searchParams.get('perf40ActiveWorksetTrace')==='1'&&window.parent===window&&location.hostname==='127.0.0.1')
  Object.defineProperty(window,'__oneditQaActiveWorkset',{value:()=>({
    enabled:activeWorkset(document),docId:adapter.documentId,revision:adapter.revision,
    selectionGeneration:editor.currentSelectionGeneration,selection:structuredClone(editor.selection),
    renderGeneration,fontRevision:fontSupplyRevision(),nativeDispatch:screenInputDispatchEpoch(adapter.doc),
    environment:adapter.observedLocalBodyEnvironment(),pendingLocalFlow:adapter.hasPendingLocalBodyFlow(),
    deferredCompositionPages,composing,zoom:pages.style.zoom,
    pages:Array.from(pages.children).map(p=>({page:(p as HTMLElement).dataset.page,
      pending:(p as HTMLElement).dataset.renderPending??null,svg:!!p.querySelector(':scope > svg'),
      canvas:!!p.querySelector(':scope > canvas'),gutter:p.querySelectorAll('.line-selection-gutter').length,
      currentNativeProof:activePageReady(p as HTMLElement)})),
    openMenus:Array.from(document.querySelectorAll('#main-menu details[open]')).map(e=>e.id)
  })});
const studioClickCounts:Record<string,number>=Object.create(null);
const studioClickTrace=new URL(window.location.href).searchParams.get("studioTableClickTrace")==="1";
if(studioClickTrace&&studioS6ClickRoute())Object.defineProperty(window,"__oneditQaTableClickScope",{
  value:()=>({...studioClickCounts}),
});
function studioS6ClickRoute(){
  const u=new URL(window.location.href);
  return window.parent===window&&u.protocol==="http:"&&u.hostname==="127.0.0.1"&&
    u.searchParams.get("studioS6DormantTableTools")==="1";
}
function withStudioTableClick(page:HTMLElement,_at:Pick<PointerEvent,"clientX"|"clientY">,run:()=>void) {
  if(!activeWorkset(document)&&!studioTableClickScopedEnabled(window,coreRuntimeIdentity(adapter.doc)?.sha256))return run();
  const note=(reason:string)=>{if(studioClickTrace)studioClickCounts[reason]=(studioClickCounts[reason]??0)+1;};
  // With deferred pages, native hit testing can retire the visible page's
  // dispatch proof during this same click. Use the ordinary validated path.
  if(deferredCompositionPages)return run();
  const a=adapter,native=a.doc,docId=a.documentId,revision=a.revision,svg=page.querySelector(":scope > svg"),
    view=renderGeneration,fonts=fontSupplyRevision(),environment=a.observedLocalBodyEnvironment(),zoom=pages.style.zoom,
    index=Number(page.dataset.page);
  const current=()=>adapter===a&&a.doc===native&&a.documentId===docId&&a.revision===revision&&
    renderedDocument===docId&&renderGeneration===view&&fontSupplyRevision()===fonts&&
    environment!==undefined&&a.observedLocalBodyEnvironment()===environment&&pages.style.zoom===zoom&&
    document.fonts.status==="loaded"&&!composing&&!files.busy&&!clipboardBusy&&!a.transientEdit&&
    !a.hasPendingLocalBodyFlow()&&!hasOpenDialog(document)&&
    !deferredCompositionPages&&!page.matches("[data-render-pending],[data-ime-canvas],[data-resize-canvas]")&&
    !!svg&&svg===page.querySelector(":scope > svg")&&page.isConnected&&page.parentElement===pages&&
    Number.isSafeInteger(index)&&index>=0&&page.dataset.page===String(index);
  if(!current()||pages.querySelector('[data-render-pending],[data-ime-canvas],[data-resize-canvas]')){
    note("view-pending-or-stale");return run();
  }
  note("pointer-scope");
  return editor.withClickedTablePointer(index,current,note,run);
}
pages.onpointerdown = (e) => {
  if (e.pointerType === 'touch') return; // Touch intent belongs to the scaled view controller.
  let target = (e.target as Element).closest<HTMLElement>(".page");
  if (target && pages.querySelector("[data-ime-canvas]")) {
    const page = Number(target.dataset.page);
    render();
    // render replaces the page element; never measure the detached event target.
    target = pages.querySelector<HTMLElement>(`[data-page="${page}"]`);
  }
  if (!target) return;
  e.preventDefault();
  const page=target;
  const select=()=>updateView(() => {
    editor.pointer(
      Number(page.dataset.page),
      e.clientX - page.getBoundingClientRect().left,
      e.clientY - page.getBoundingClientRect().top,
      e.shiftKey,
      true,
    );
    dragging = true;
  });
  if(e.isTrusted&&e.button===0&&e.isPrimary&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&!e.altKey)withStudioTableClick(page,e,select);
  else select();
  focus();
};
window.addEventListener("pointermove", (e) => {
  // CSS owns the whole page's text cursor, including empty margins. Hover no
  // longer needs Core hit queries; actual selection/drag admission stays here.
  if (!dragging) return;
  const target = document
    .elementFromPoint(e.clientX, e.clientY)
    ?.closest<HTMLElement>(".page");
  if (target)
    updateView(() =>
      editor.pointer(
        Number(target.dataset.page),
        e.clientX - target.getBoundingClientRect().left,
        e.clientY - target.getBoundingClientRect().top,
        true,
      ),
    );
});
window.addEventListener("pointerup", () => (dragging = false));
function selectPointerText(e: MouseEvent, unit: 'word' | 'sentence') {
  if(e.defaultPrevented||e.button!==0||e.shiftKey||e.ctrlKey||e.altKey||e.metaKey||composing||adapter.transientEdit||files.busy||clipboardBusy||hasOpenDialog(document))return;
  const page=(e.target as Element).closest<HTMLElement>('.page');if(!page||!pages.contains(page))return;
  try{
    const captured=editor.capture(),point=pagePoint(page,e.clientX,e.clientY),range=pointerTextRange(adapter,Number(page.dataset.page),point.x,point.y,unit);
    if(!range||!page.isConnected||captured.documentId!==adapter.documentId||captured.revision!==adapter.revision||!sameSelection(captured.selection, editor.selection))return;
    e.preventDefault();updateView(()=>editor.selectPointerRange(...range));focus();
  }catch(error){files.ui.error(error);}
}
pages.addEventListener('dblclick', e => selectPointerText(e, 'word'));
pages.addEventListener('click', e => { if (e.detail === 3) selectPointerText(e, 'sentence'); });
qaInputBoundary = mountQaInputBoundary(window, input, () => ({
  revision: adapter.revision, selectionGeneration: editor.currentSelectionGeneration, renderGeneration,
  composing, fileBusy: files.busy, clipboardBusy, transientEdit: adapter.transientEdit, selectionKind: editor.selection.kind,
}));
const {adjacentObject: confirmAdjacentObjectDelete, lineEnd: confirmLineEndDelete} = mountObjectDeleteConfirmation(document, editor, {
  busy: () => files.busy || composing || clipboardBusy || !!adapter.transientEdit,
  safe,
  error: error => files.ui.error(error),
});
mountCompositionInput({
  confirmAdjacentObjectDelete,
  noteCommit: qaInputBoundary && (() => qaInputBoundary?.("native-composition-committed")),
  input, document, editor, files, compositionKeys, $, cancelComposition, paint, render, finishCompositionPages, safe,
  get composing() { return composing; }, set composing(value) { composing = value; },
  get composition() { return composition; }, set composition(value) { composition = value; },
  get clipboardBusy() { return clipboardBusy; },
});
async function clipboardAction(
  kind: "copy" | "cut" | "paste" | "paste-text", native?: NativePastePayload, nativeCopy?: DataTransfer,
) {
  const selection = editor.selection;
  if (kind === "copy" && (selection.kind === "caret" ||
      selection.kind === "text" && samePosition(selection.anchor, selection.focus) &&
        !editor.hasSelectedBodyObjects(selection))) return;
  if (composing || files.busy || hasOpenDialog(document)) {
    $("clipboard-status").textContent = "한글 조합·대화상자·문서 작업을 마친 뒤 사용하세요.";
    return;
  }
  if (clipboardBusy) {
    $("error").textContent = "클립보드 작업이 진행 중입니다.";
    $("error").hidden = false;
    return;
  }
  const initiator = document.activeElement;
  let fallbackDialog = false;
  let osWriteCompleted = false;
  let pasteApplied = false;
  let restoreTarget: ReturnType<Interaction["capture"]> | undefined;
  // A read-only copy transitions the command controls to busy and back.
  // Its source text and overlay are already displayed. Edits, scrolls and
  // font changes publish through their own normal render paths while waiting.
  const copyDoc = adapter.doc, copyRevision = adapter.revision, copySelection = editor.currentSelectionGeneration;
  const showClipboardState = () => {
    if (kind === "copy" && activeWorkset(document) && adapter.doc === copyDoc &&
        adapter.revision === copyRevision && editor.currentSelectionGeneration === copySelection &&
        !files.busy && !composing && !adapter.transientEdit) {
      adapter.withUpdateReads(() => editor.withCellBlockPresentation(owners =>
        paintSelection(owners, undefined, false)));
    } else {
      paint();
    }
  };
  clipboardBusy = true;
  try {
    showClipboardState();
    if (kind === "paste" || kind === "paste-text") pasteResult.start(kind === "paste-text");
    const captured = editor.capture();
    restoreTarget = captured;
    if (kind !== "copy") editor.assertVisibleTextEdit(captured.selection);
    const support = clipboardSupport(editor, kind === "paste-text" ? "paste" : kind);
    if (!support.supported) {
      // Known selection limits are admission decisions, not failed OS work.
      // Keep them explicit and do not enter a clipboard transport or Command.
      if(support.expectedUnsupported){recordTableRefusal(document,new UnsupportedTableOperation("clipboard-scope",support.reason!),editor.selection);$("error").hidden=true;}else{$("error").textContent=support.reason!;$("error").hidden=false;}
      $("clipboard-status").textContent = "현재 선택에서는 클립보드 명령을 사용할 수 없습니다.";
      if (kind === "paste" || kind === "paste-text") pasteResult.failed(support.reason!, false);
      return;
    }
    const isPaste = kind === "paste" || kind === "paste-text";
    $("error").hidden = true;
    $("clipboard-status").textContent = "클립보드 처리 중";
    if (isPaste) {
      const target = clipboardPasteTarget(editor, captured, {
        focused: () => document.hasFocus(),
        available: () => !composing && !files.busy && !hasOpenDialog(document),
      });
      let plain = kind === "paste-text";
      const dest = captured.selection;
      const source = await prepareClipboardPaste(editor, captured, plain, native, target.assertCurrent);
      target.assertCurrent();
      if (clipboardWriteFailed) {
        fallbackDialog = true;
        if (!await confirmPreviousClipboard(document)) {
          $("clipboard-status").textContent = "붙여넣기 취소";
          return;
        }
        target.assertCurrent();
        clipboardWriteFailed = false;
      }
      let { data, refused } = source;
      let markdown: ReturnType<typeof clipboardMarkdownPlan>;
      let nativeTableApplied = false;
      let distributed = "";
      if (data?.image) {
        target.insertPicture(data.image);
      } else if (!plain && data && !data.structured && !data.html && !data.markdown &&
          dest.focus.kind === "cell" && !dest.focus.textbox && data.text.includes("\t")) {
        try {
          const text = latexSymbols(data.text);
          const plan = tabularPaste(editor, dest, text);
          if (!plan.changed) {
            $("clipboard-status").textContent = "붙여넣기 · 같은 값이므로 문서 변경 없음";
            pasteResult.applied({detail:"같은 값이므로 문서 변경 없음", changed:false, formatted:false, extensionMetadata:false});
            return;
          }
          if (plan.overwrites) {
            fallbackDialog = true;
            if (!await confirmTabularPaste(document, plan)) {
              $("clipboard-status").textContent = "붙여넣기 취소";
              return;
            }
          }
          target.assertCurrent();
          target.insertText(text, undefined, "content");
          distributed = `${plan.height}행 ${plan.width}열에 나누어 붙이기 완료`;
        } catch (error) {
          if (!(error instanceof PasteFormatUnavailable) || dest.kind !== "caret" && dest.kind !== "text") throw error;
          refused = error;
        }
      } else if (data) {
        try {
          markdown = clipboardMarkdownPlan(data, plain);
          const plan = await source.plan(markdown);
          let cellPasteMode: CellPasteMode | undefined;
          if (plan.sourceGrid) {
            target.assertCurrent();
            fallbackDialog = true;
            cellPasteMode = await chooseCellPaste(document, !!nestedTablePastePosition(dest));
            if (!cellPasteMode) {
              $("clipboard-status").textContent = "붙여넣기 취소";
              return;
            }
          }
          target.insert(plan, cellPasteMode, next => files.ui.prepareDisplay?.(next, true));
          nativeTableApplied = cellPasteMode === "nested";
        } catch (e) {
          const refusedRichScope = e instanceof UnsupportedTableOperation &&
            ["clipboard-target-scope", "clipboard-owner-width", "clipboard-body-oversized-table"].includes(e.code);
          if (plain || !(data.html || data.structured || markdown || e instanceof PasteFormatUnavailable && e.alternativeText) ||
              !(e instanceof PasteFormatUnavailable || refusedRichScope)) throw e;
          refused = e instanceof PasteFormatUnavailable ? e : new PasteFormatUnavailable(e.message);
          const fallback = !markdown && e instanceof PasteFormatUnavailable
            ? clipboardMarkdownFallback(data) : undefined;
          if (fallback) {
            try {
              target.insertText(data.text, fallback);
              markdown = fallback;
              refused = undefined;
            } catch (retryError) {
              if (!(retryError instanceof PasteFormatUnavailable)) throw retryError;
              refused = retryError;
            }
          }
        }
      }
      if (refused) {
        const text = refused.alternativeText ?? data?.plainAlternative ?? data?.text;
        const hancomFile = !plain && files.ui.standalone && hasHancomClipboardMetadata(native?.html ?? data?.html ?? "");
        if (plain || (!text && !hancomFile)) {
          const message = "이 형식은 붙일 수 없고, 클립보드에 대신 붙일 텍스트도 없습니다.";
          pasteResult.failed(message, false);
          $("clipboard-status").textContent = "붙여넣지 않음";
          return;
        }
        if (!hancomFile) target.validateAlternative();
        $("clipboard-status").textContent = "";
        fallbackDialog = true;
        restoreTarget = captured;
        const fileOption = hancomFile ? { canPasteText: !!text, open: () => {
          // The browser requires the original click for the standard chooser.
          // Selection and unsaved work are handled by the existing file open.
          openControl.click();
        } } : undefined;
        if (!await offerPlainPaste(document, markdown || data?.mixedPicture || refused.alternativeText && !data?.html ? editorFeedbackText(refused) : undefined, fileOption)) {
          $("clipboard-status").textContent = "붙여넣기 취소";
          return;
        }
        if (!text) return;
        target.validateAlternative();
        plain = true;
        data = {text, html: ""};
        pasteResult.start(true);
        target.insertText(text);
      }
      if (!data) return;
      pasteApplied = adapter.revision !== captured.revision;
      if (adapter.doc !== target.nativeDoc) files.ui.change(true);
      else publishBodyPaste(captured, !data.image);
      // Render preserves the previous scroll position. Follow the committed
      // caret after a multi-page paste, just as keyboard input does.
      if (pasteApplied && editor.selection.kind === "caret")
        document.dispatchEvent(new CustomEvent("rhwp:reveal-selection"));
      const markdownApplied = !!markdown && !plain;
      const detail = distributed || (nativeTableApplied ? "셀 안에 표 넣기 완료" : markdownApplied ? "마크다운 붙여넣기 완료" : data.image ? "클립보드 그림 삽입 완료"
        : data.mixedPicture ? "한/글 본문과 그림 붙여넣기 완료" : pasteCompletion(data));
      $("clipboard-status").textContent = pasteApplied ? distributed || `${plain ? "텍스트만" : "서식 포함"} 붙이기 · ${detail}` : "붙여넣기 · 문서 변경 없음";
      pasteResult.applied({ detail, changed: pasteApplied, formatted: !!(markdownApplied || data.image || data.structured || data.html),
        extensionMetadata: !nativeTableApplied && !markdownApplied && !data.structured && !hasClipboardMarker(data.html) && /hwpEditorBoardContent|data-hjsonver|hwpjson/i.test(data.html) });
    } else {
      const source = prepareClipboardWrite(editor, captured, kind, () => document.hasFocus());
      if (nativeCopy) source.assertCurrent();
      const path = await writeClipboard(source.data, kind, nativeCopy);
      osWriteCompleted = true;
      clipboardWriteFailed = false;
      source.afterWrite();
      if (kind === "cut") files.ui.change(true);
      $("clipboard-status").textContent =
        `${path} ${kind === "cut" ? "잘라내기" : "복사"} 완료`;
    }
    restoreTarget = editor.capture();
  } catch (e) {
    if(e instanceof UnsupportedTableOperation&&!pasteApplied&&!osWriteCompleted){recordTableRefusal(document,e,editor.selection);$("error").hidden=true;$("clipboard-status").textContent=editorFeedbackText(e);return;}
    if (kind === "paste" || kind === "paste-text") {
      pasteResult.failed(e, pasteApplied);
      $("error").hidden = !(e instanceof ClippedTextEdit);
      if (e instanceof ClippedTextEdit) $("error").textContent = e.message;
    } else {
      if (!osWriteCompleted) clipboardWriteFailed = true;
      $("error").textContent = `클립보드 작업 실패: ${editorFeedbackText(e)}`;
      $("error").hidden = false;
    }
    $("clipboard-status").textContent = kind === 'cut' && osWriteCompleted
      ? '클립보드 기록 완료 · 잘라내기 취소 (클립보드 내용은 유지됩니다.)'
      : pasteApplied ? "붙여넣기 명령 이후 오류 · 결과 확인 필요" : "클립보드 작업 취소";
  } finally {
    clipboardBusy = false;
    showClipboardState();
    if (
      mayRestoreClipboardFocus(document, fallbackDialog && document.activeElement === viewport ? viewport : initiator, restoreTarget, () =>
        editor.capture(),
      )
    )
      focus();
  }
}
mountNativeClipboardInput(input, clipboardAction);
mountKeyboardInput({
  confirmAdjacentObjectDelete,
  confirmLineEndDelete,
  f5ReadEpoch: f5SliceEnabled ? () => currentF5Epoch(adapter.doc) : undefined,
  input, pages, viewport, dialog, document, window, editor, adapter, files, $, render, focus, revealCursor, safe, updateView, format, save, clipboardAction,
  get composing() { return composing; }, get clipboardBusy() { return clipboardBusy; },
  get menuSettings() { return menuSettings; }, get headerFooter() { return headerFooter; },
});
window.addEventListener("beforeunload", (e) => {
  if (files.dirty) {
    e.preventDefault();
    e.returnValue = "";
  }
});
if (!files.ui.standalone) {
  $("new").setAttribute("disabled", "");
  $("open").setAttribute("disabled", "");
}
const externalHost = new NextHostAdapter(adapter, editor, localWorkspace);
connectConfiguredAIHost(externalHost, (bytes,binding,_generated,source,prepared,fileName) => {
  if (source && prepared) files.adoptHostOpen(prepared,source.format,source.scope,source.fileName);
  else {
    if (source || prepared) throw Error("연결 문서 검사 결과를 확인할 수 없습니다.");
    files.adoptPreparedAI(bytes,fileName);
  }
  externalHost.binding={documentId:binding.documentId,workingCopyId:binding.workingCopyId,baseVersion:binding.hostVersion};
},()=>files.busy||clipboardBusy||composing||hasOpenDialog(document),render,
 publish=>{publishHostState=publish;}, update=>{
   if(update.fileName)files.filename=update.fileName;
   if(update.matchesSaved!==undefined)files.setHostMatch(update.matchesSaved);
   // Publish the same storage stamp as ordinary edits. Otherwise Redo can
   // leave the match label stale when the underlying dirty bit stays true.
   if(!files.ui.standalone)publishEditorChanges(files,document,()=>{});
 });
installMarkdownImport(externalHost, files);
queueMicrotask(()=>mountReviewMemos(editor,()=>files.busy||clipboardBusy||composing||hasOpenDialog(document),()=>files.ui.change(true)));
// A room can open directly from a link and later become a private document.
if (recoveryUI) {
  let sharedRecovery = !!workspaceSession();
  document.addEventListener('onedit:session-change', () => { sharedRecovery = !!editor.liveText; });
  recoveryUI.mountWorkingCopyRecovery(document, files, () => composing || clipboardBusy, () => sharedRecovery || !!editor.liveText);
}
// D mounts workspace menus in its existing FileLifecycle adapter microtask.
// Connect only after those exact U24 launchers and toolbar mirrors exist.
queueMicrotask(() => {
  mountLocalFontSettings(document,editor,{busy:()=>composing||clipboardBusy||files.busy});
  menuSettings = mountMenuSettings(document, {
    busy: () => composing || clipboardBusy || files.busy || hasOpenDialog(document, "menu-settings"),
    reason: id => {
      if (composing || clipboardBusy || files.busy || hasOpenDialog(document))
        return '입력·저장·열린 대화상자를 먼저 마치세요.';
      const state = settingsCommandState(editor).get(id);
      if (state) return state.reason;
      // D's existing list menu owns its admission; execution still revalidates Command/History.
      const source = document.querySelector<HTMLButtonElement>(`[data-format-addition="${id}"]`);
      return !source ? '지원하지 않는 명령입니다.' : source.disabled ? source.title : '';
    },
    capture: () => editor.capture(),
  });
  mountTextboxEditor(document,editor,{busy:()=>composing||clipboardBusy||files.busy,changed:()=>{files.enteredTextbox();render();},focus,error:e=>{$("error").textContent=editorFeedbackText(e);$("error").hidden=false;}});
  mountShortcutResults(document,{blocked:()=>composing||clipboardBusy||files.busy||hasOpenDialog(document),preferences:()=>menuSettings?.read()??[]});
  // Embedded Host has no standalone page-menu launchers. Do not partially
  // mount their dialogs or abort the remaining UI bootstrap on a null button.
  if (document.getElementById("header-footer-open")) headerFooter = mountHeaderFooter(document, editor, {
    busy: () => composing || clipboardBusy || files.busy,
    page: () => Math.max(0, Number($("view-status").dataset.viewPage ?? 1) - 1),
    changed: render, focus,
    error: error => { $("error").textContent = editorFeedbackText(error); $("error").hidden = false; },
  });
  if (document.getElementById("page-number-open")) pageNumber = mountPageNumber(document, editor, {
    busy: () => composing || clipboardBusy || files.busy,
    page: () => Math.max(0, Number($("view-status").dataset.viewPage ?? 1) - 1),
    changed: render, focus,
    error: error => { $("error").textContent = editorFeedbackText(error); $("error").hidden = false; },
  });
  if (document.getElementById("columns-open")) columns = mountColumns(document, editor, {
    busy: () => composing || clipboardBusy || files.busy,
    changed: render, focus,
    error: error => { $("error").textContent = editorFeedbackText(error); $("error").hidden = false; },
  });
  // Presentation only, after shared sources, settings and late textbox entries
  // are connected. Other entrances and the closed command catalog stay intact.
  applyUserMenuDecisions(document);
  mountMenuLabels(document);
});
render();
focus();
// Read-only inspection for assertions. Tests may observe, never drive edits through this surface.
Object.defineProperty(window, "studioNext", {
  value: Object.freeze({
    files: () => files.state(),
    inspect: () => ({
      documentId: adapter.documentId,
      revision: adapter.revision,
      selection: copy(editor.selection),
      semantic: adapter.semantic(),
      undo: editor.history.undoDepth,
      redo: editor.history.redoDepth,
    }),
  }),
});

import {installWorkspace} from "./live-workspace.js";
import {workspaceSession} from "./live-connection.js";
installWorkspace(editor, files, input, () => composing || clipboardBusy || files.busy || files.saving || hasOpenDialog(document,'co-versions'));
