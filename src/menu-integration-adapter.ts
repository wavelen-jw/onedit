import { editorSequenceTakesKey } from "./editor-key-sequence.js";
import { focusObjectPropertySection } from './hancom-object-dialog.js';
import { forwardDeleteCommand } from "./text-edit-commands.js";
import { objectLineCommand } from "./object-context-menu.js";
import { characterStyleCommand } from "./character-style-commands.js";
import { editorFeedbackText } from "./editor-feedback-text.js";
import { recordUsageShortcut } from "./feature-usage.js";
import { closeEditorDialog, focusEditorAfterPopup, keepDialogFieldFocus, showDocumentEditingDialog, wrapDialogTab } from "./editor-popup-focus.js";
import { subscribeWhileOpen } from "./ui-demand-lifetime.js";
import {activeWorkset,withMenuDemand} from "./active-workset.js";
import { withQaReadPhase } from "./cursor-model-memo.js";
import { changedApplyDisplayEnabled, changedApplyDisplayReady, noteWidthRead, observedDisplayView, synchronousDisplayEnabled, publishEditorDisplay, readEditorDisplay } from "./editor-state-coordinator.js";
import {phase3LiteOptIn} from "./selection-context-lite.js";
import {perf4QuickFormatEnabled, perf4TableReasonOwnerEnabled, studioS6DormantToolsEnabled} from "./b338-focused-owner-trial.js";
import {coreRuntimeIdentity} from "./core-runtime.js";
import {applyNestedValign,captureNestedValign,nestedValignSupported} from "./nested-valign-command.js";
import {applyMergedValign,prepareMergedValign} from "./merged-valign-command.js";
import { f5Render, f5SliceEnabled } from "./f5-render-transaction.js";
import { readMenuAdmission } from "./menu-admission-read.js";
import { selectionContextOptIn, selectionTargetNativeOptIn } from "./selection-context-lite.js";
import { committedDormantTableTools, editorChanged, editorHistoryTravelled } from "./editor-state-adapter.js";
import { CellDisplayBatch } from "./cell-display-batch.js";
import type { OwnerProjection } from "./owner-projection.js";
import { readCellBorderPreview } from "./cell-border-preview.js";
import { projectCellDraft } from "./cell-dialog-projection.js";
import { connectCellDialogCommand, type CellDialogMode, type CellDialogTarget } from "./cell-dialog-command.js";
import {keepTypingFormatPresentation,checkpointFormatPresentation,withFormatPresentationRead,readFormatPresentation,readPassiveFormatPresentation} from './typing-format-presentation.js';
import { hancomWebKey } from "./hancom-web-shortcuts.js";
import { lowerMenuCommand } from "./menu-command-lowering.js";
import { submitFormatDraft } from "./format-draft-submit.js";
export { lowerMenuCommand } from "./menu-command-lowering.js";
export { submitFormatDraft } from "./format-draft-submit.js";
import { mountStatusStatistics } from './status-statistics.js';
import { openEditorPageGoto } from './status-navigation.js';
import {mountLineSelectionGutter} from "./line-selection-gutter.js";
import { removeExcludedMenuEntries } from "./menu-exclusions.js";
import {mountTableObjectDraft} from './table-object-draft.js';
import {mountTableRangeSize} from './table-range-size-ui.js';
import { mountDocumentInfo } from "./shortcut-document-info.js";
import {mountPaper} from './shortcut-paper.js';
import {fontCycleCommand} from './shortcut-supported2.js';
import {fontChoiceFamily,fontFamilyChoices,fontSuggestions} from './font-availability.js';
import {prepareInstalledFontCycle} from './font-provider.js';
import { mountTableKeyDraft } from "./shortcut-table-draft.js";
import { mountPasteChooser } from "./shortcut-paste-chooser.js";
import { cellBlockState } from './cell-block-scope.js';
import { mountToolbarOverflow } from "./toolbar-overflow.js";
import { mountWorkspaceToolbarLayout } from "./workspace-toolbar-layout.js";
import { mountHomeToolbar } from "./home-toolbar.js";
import { mountStudioMenus } from "./studio-menu-presentation.js";
import {mountSlashMenu} from "./slash-menu.js";
import {mountCommandSearch} from "./command-search.js";
import {searchCommands,collectSupportedMenuCommands,type SearchCommand} from "./command-search-catalog.js";
import type { KeyRoute } from "./keyboard.js";
import {textboxInsertReason} from "./shapes.js";
import {pageBreakReason} from "./page-break.js";
import {columnBreakReason} from "./column-break.js";
import {mountObjectClipboard} from './object-clipboard-ui.js';
import { mountFormatCopy } from "./format-copy.js";
import { mountToolboxView } from "./toolbox-view.js";
import { authoringShortcut, searchShortcut } from "./keyboard.js";
import { afterShortcutRelease, commandSelection, isProcessKey, shortcutKeyInput, shortcutLetter } from "./shortcut-letter.js";
import { mountShapes } from "./shape-ui.js";
import { formatUIBlockReason } from "./format-ui-state.js";
import { mountStyleManager } from "./style-manager.js";
import { initializeStaticToolbar, cellToolbarAlreadyPainted, cellToolbarContext, projectToolbarAdmission, syncCommandToolbar } from "./command-state-integration.js";
import {printGrant} from './embedded-print.js';
import { mountNativePrint } from "./native-print.js";
import { mountOutlineNavigation } from "./outline-navigation.js";
import { directTableEdit, tableDraftAction } from "./table-menu-items.js";
import { directTableReason, quickTableEntries, tableEntryReason } from "./table-command-access.js";
import { assertTableInsertTarget, mountTableInsert } from "./table-insert.js";
import { mountInsertMenuUI1 } from "./insert-menu-ui1.js";
import { mountPageFit } from "./page-fit-dialog.js";
import { mountPageMenuUI1 } from "./page-menu-ui1.js";
import { mountPropertiesPanel } from "./properties-panel.js";
import { mountMenuLifetime } from "./menu-lifetime.js";
import { mountWorkspaceUI } from "./workspace-ui.js";
import { mountModernWorkspace } from "./workspace-modern.js";
import { mountEmptyParagraphHint } from "./empty-paragraph-hint.js";
import { mountSelectionTools } from "./selection-tools.js";
import { mountMobileEditTools } from "./mobile-edit-tools.js";
import { mountDocumentNavigation } from "./document-navigation.js";
import { mountTableBoundary } from "./table-boundary.js";
import { mountPictureCanvas } from "./picture-canvas.js";
import { mountObjectHandles } from "./object-handles.js";
import { mountPictureContext } from "./picture-context.js";
import {mountObjectGroupSelection} from './object-group-selection.js';
import { mountShapeContext } from "./shape-context.js";
import { mountPictures } from "./picture-ui.js";
import {mountRemainingShortcutUI} from './remaining-shortcut-ui.js';
import { selectedClipboardObject } from './object-clipboard.js';
import { selectedPicture } from "./pictures.js";
import { mountQuickFormat, qaQuickFormatDemandFlag } from "./quick-format.js";
import { mountTableContext } from "./table-context.js";
import { runHistory, revealCommandSelection } from "./command-state-integration.js";
import { clipboardSupport } from "./clipboard-ui-state.js";
import { mountParagraphLists, listGroup, type ParagraphListChange } from "./paragraph-lists.js";
import {
  formatInputGuard,
  sameFormatTarget,
} from "./integration/a-format-input-guard.js";
import {
  renderFontStatus,
  refreshFontFields,
} from "./integration/a-font-availability.js";
import type { FileLifecycle } from "./file-lifecycle.js";
import type { Interaction } from "./interaction.js";
import type { Command } from "./model.js";
import { nested } from "./model.js";
import {
  displayed, mixed, type FormatKind,
} from "./formatting.js";
import type { ParagraphAdjustment } from "./paragraph-adjustments.js";
import { mountFields } from "./integration/a-format-dialog.js";
import { focusParagraphMetricShortcut, mountHancomParagraphDialog, resetHancomParagraphDialog } from "./hancom-paragraph-dialog.js";
import { appendDialogShortcutHelp } from "./dialog-shortcut-help.js";
import { mountHancomCellDialog, resetHancomCellDialog, type TablePaginationDisplay } from "./hancom-cell-dialog.js";
import { mountSearch, openEditorSearch } from "./integration/a-search.js";
import { editMenuState, mountEditMenu, type EditAction } from "./integration/a-edit-menu.js";
import { mountTableMenu } from "./integration/a-table-menu.js";
import { mountNumberManager } from "./numbering-manager.js";
import { mountSectionOutline } from "./section-outline.js";
import {
  mountFormatMenu,
  formatMenuState,
  type CatalogCommand,
} from "./integration/a-format-menu.js";

// Workspace moves quick insert into the Input toolbox. It has its own
// consumers, independent of the hidden resize and structure controls.
const legacyTableControlSelector = '[data-resize],[data-table]';

function updateTableButton(button: HTMLButtonElement, reason: string, label?: string) {
  const disabled = !!reason;
  const title = reason ? editorFeedbackText(reason) : label || button.textContent || "";
  if (button.disabled !== disabled) button.disabled = disabled;
  if (button.getAttribute("aria-disabled") !== String(disabled))
    button.setAttribute("aria-disabled", String(disabled));
  if (button.title !== title) button.title = title;
}

/** One display-only demand boundary. No selection/protection data is read or
 * reused here. Unknown, rehosted, classic or visible toolbars stay eager. */
function legacyTableToolbarDemand(doc:Document,current:()=>boolean, mountedControls?: readonly Element[]) {
  if(!current())return "stale";
  const root=doc.getElementById("table-tools");
  if(!doc.body.classList.contains("workspace-modern")||!(root instanceof HTMLDetailsElement)||
    root.open||root.contains(doc.activeElement))return "active-or-unknown";
  const controls = mountedControls ?? Array.from(doc.querySelectorAll(legacyTableControlSelector));
  if(!controls.length||controls.some(control=>!root.contains(control)))return "rehosted-or-missing";
  // The standalone workspace explicitly hides this toolbar. Only ask
  // computed style when that presentation did not set the hidden attribute.
  if(!(activeWorkset(doc)&&root.hidden===true)&&doc.defaultView?.getComputedStyle(root).display!=="none")
    return "visible-or-unknown";
  return current()?"dormant":"stale";
}

const formatGuards = new WeakMap<
  HTMLFormElement,
  ReturnType<typeof formatInputGuard>
>();
// D's dialog consumer only annotates existing fields. Preserve the selected
// imported true value and every untouched draft; explicit false stays enabled.
export function annotateParagraphFlowSupport(
  container: HTMLElement,
  scope: "body" | "cell" = "body",
) {
  const restriction = "새로 켤 수 없습니다. 기존 설정은 끌 수 있습니다.";
  const keep = container.querySelector<HTMLSelectElement>(
    'select[name="keepWithNext"]',
  );
  if (keep) {
    const activation = [...keep.options].find((o) => o.value === "true");
    if (activation) activation.disabled = true;
    keep.title = restriction;
    const hint = keep.closest("label")?.querySelector("small");
    if (hint)
      hint.textContent += " · " + restriction;
  }
  for (const name of ["keepLines", "widowOrphan"] as const) {
    const control = container.querySelector<HTMLSelectElement>(
      `[name="${name}"]`,
    );
    if (!control) continue;
    const activation = [...control.options].find((o) => o.value === "true");
    if (activation) activation.disabled = scope === "body";
    const reason = scope === "body"
      ? "본문에서는 " + restriction
      : "셀 안의 문단에 적용합니다.";
    control.title = reason;
    const hint = control.closest("label")?.querySelector("small");
    if (hint)
      hint.textContent += " · " + reason;
  }
}
const bindings = new WeakMap<Document, () => void>();

// D's capture may hold session path handles: reject document drift before resolving it.
export function syncWritingFormatDraft(
  editor: Interaction,
  captured: ReturnType<Interaction["capture"]> | undefined,
  guard: ReturnType<typeof formatInputGuard>,
  dialog: HTMLDialogElement,
  doc: Document,
) {
  if (!dialog.open || !captured) return captured;
  let current = false;
  if (
    captured.documentId === editor.adapter.documentId &&
    captured.revision === editor.adapter.revision
  ) {
    try {
      current = sameFormatTarget(captured, editor.capture());
    } catch {
      /* Expired path. */
    }
  }
  if (current) return captured;
  const hadFocus = dialog.contains(doc.activeElement);
  guard.close();
  doc.getElementById("fields")!.replaceChildren();
  doc.getElementById("format-note")!.textContent =
    "문서나 선택이 바뀌었습니다. 닫고 다시 여세요.";
  doc
    .getElementById("format-form")!
    .querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled = true;
  if (hadFocus) doc.getElementById("cancel")!.focus();
  return undefined;
}

/** Explicit private standalone loopback opt-in; no inference about Host/API users. */
export function qaLocalCellSubmit(url: string): boolean {
  try {
    const u = new URL(url), flags = u.searchParams.getAll("oneditQaLocalCellSubmit");
    return u.protocol === "http:" && u.hostname === "127.0.0.1" && flags.length === 1 && flags[0] === "1";
  } catch { return false; }
}

type SharedAction = Extract<KeyRoute,{kind:"existing-ui"}>["action"] | "table-object-pagination";

// Menu IDs and key routes name the same editor intent. Local edge operations
// still belong to the surface handling the live pointer and its preview.
function tableMenuAction(id: string): SharedAction | undefined {
  const draft = tableDraftAction(id);
  if (draft) return draft;
  switch (id) {
    case "table-transpose": case "table-object-line": case "table-object-background":
    case "table-object-pagination": case "equal-width": case "equal-height": return id;
  }
}

export function connectMenuIntegration(files: FileLifecycle, doc: Document) {
  const documentTools = doc.querySelector("header nav, #workspace-quickbar nav");
  if (
    !doc.getElementById("pages") ||
    !doc.getElementById("input") ||
    !documentTools
  )
    return;
  bindings.get(doc)?.();
  const editor = files.editor,
    input = doc.getElementById("input")!;
  const view = doc.defaultView;
  const menuSelectionContext = selectionContextOptIn(view);
  const nativeSelectionTarget = selectionTargetNativeOptIn(view);
  const localCellSubmit = !!view && view.parent === view && qaLocalCellSubmit(view.location.href);
  const format = doc.getElementById("format") as HTMLDialogElement;
  const form = doc.getElementById("format-form") as HTMLFormElement;
  form.querySelector("menu")!.prepend(doc.getElementById("cancel")!);
  let formatGuard = formatGuards.get(form);
  if (!formatGuard) {
    formatGuard = formatInputGuard(form, {deferPointerSubmit: true});
    formatGuards.set(form, formatGuard);
  }
  const guard = formatGuard;
  let formatTarget: ReturnType<Interaction["capture"]> | undefined;
  const closeFormatGuard = () => {
    if (format.open) return; // A queued old close must not consume a reopened dialog.
    guard.close();
    formatTarget = undefined;
  };
  format.addEventListener("close", closeFormatGuard);
  const formatKeyDown = (event: KeyboardEvent) => {
    wrapDialogTab(event, format);
    if (format.dataset.formatKind !== "paragraph-basic") return;
    focusParagraphMetricShortcut(event, format);
  };
  format.addEventListener("keydown", formatKeyDown);
  let composing = false;
  const focus = () => focusEditorAfterPopup(doc);
  // This is a live tag collection, not a cached modal state. Repeated menu
  // admission reads need only inspect dialogs, without walking every SVG node.
  // Attribute presence matches dialog[open], including dynamically added dialogs.
  const dialogs = doc.getElementsByTagName("dialog");
  const modal = () => {
    for (let i = 0; i < dialogs.length; i++)
      if (dialogs[i].hasAttribute("open")) return true;
    return false;
  };
  const busy = () =>
    files.busy ||
    composing ||
    (doc.getElementById("clipboard-status")?.textContent ?? "").includes(
      "처리 중",
    );
  const formatConfirm = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  // A mouse confirmation keeps the current text field or toggle in charge
  // of the native editing selection until the same form validates and closes.
  const disposeFormatConfirmFocus = keepDialogFieldFocus(format, formatConfirm, () =>
    (format.dataset.formatKind === "char" || format.dataset.formatKind === "paragraph") &&
    formatTarget?.selection.focus.kind === "body" && form.contains(doc.activeElement) &&
    guard.ready() && !busy());
  const formatCancel = doc.getElementById("cancel") as HTMLButtonElement;
  const disposeFormatCancelFocus = keepDialogFieldFocus(format, formatCancel, () =>
    (format.dataset.formatKind === "char" || format.dataset.formatKind === "paragraph") &&
    guard.ready() && !busy());
  const unavailable = () => busy() || modal();
  // Opening/reading UI is independent of the pending IME transaction. Actual
  // Commands, modal drafts, file/clipboard work retain the stricter barrier.
  const readUnavailable = () => files.busy || modal() ||
    (doc.getElementById("clipboard-status")?.textContent ?? "").includes("처리 중");
  const formatBlockedReason = () => formatUIBlockReason({fileBusy:files.busy, composing, modal:modal(),
    clipboardBusy:(doc.getElementById("clipboard-status")?.textContent ?? "").includes("처리 중")});
  const publishChange = (changedCellClose?:()=>void, separateDisplay=false, committedCellApply=false, dormantTableTools?:()=>boolean) => {
    const refresh = () => {
    files.ui.change(true,changedCellClose,committedCellApply,dormantTableTools); // Existing renderer + D state/view adapters.
    // D may recreate page DOM while document/revision/selection are unchanged.
    // Restore object handles after that render even if the menu state key repeats.
    pictureCanvas.sync();
    objectHandles.sync();
    };
    // Keep the default publisher untouched; the changed-cell path owns its
    // only shared publication at the post-geometry display sinks.
    return changedCellClose||separateDisplay ? refresh() : publishEditorDisplay(editor,refresh);
  };
  const changed = () => publishChange();
  const safe = (run: () => void, reveal = true) => {
    if (busy()) return;
    try {
      const error = doc.getElementById("error");
      if (error) error.hidden = true;
      const before = editor.capture();
      run();
      changed();
      if (reveal) revealCommandSelection(doc, before, editor.capture());
    } catch (e) {
      files.ui.error(e);
      files.ui.change(false);
    }
    focus();
  };
  const search = mountSearch(editor, changed, unavailable);
  const documentInfo=mountDocumentInfo(doc,editor,{blocked:unavailable});
  mountStatusStatistics(doc,editor,{blocked:unavailable,show:launcher=>{try{documentInfo.show(launcher);}catch(error){files.ui.error(error);}}});
  const pageFit=mountPageFit(doc,editor,{blocked:unavailable,inFlight:busy,changed,error:files.ui.error});
  const paper=mountPaper(doc,editor,{blocked:unavailable,inFlight:busy,focus,changed,error:files.ui.error});
  const tableObjectDraft=mountTableObjectDraft(doc,editor,{blocked:unavailable,inFlight:busy,changed});
  const tableRangeSize=mountTableRangeSize(doc,editor,{busy,changed,error:e=>files.ui.error(e)});
  const tableKeyDraft=mountTableKeyDraft(doc,editor,{blocked:unavailable,inFlight:busy,changed,error:files.ui.error});
  let remainingShortcuts:ReturnType<typeof mountRemainingShortcutUI>|undefined;
  const pasteChooser=mountPasteChooser(doc,editor,{blocked:unavailable,focus,paste:plain=>{focus();input.dispatchEvent(plain?new Event('rhwp:paste-text'):new ClipboardEvent('paste',{bubbles:true,cancelable:true}));}});
  const queryShortcut=(event:Event)=>{if(unavailable())return;try{const key=(event as CustomEvent<string>).detail;if(key==='i'||key==='d')documentInfo.show();else if(key==='l')search.reverse();else openEditorSearch(editor, key==='a');}catch(error){files.ui.error(error);}};
  const fontCycleScope=()=>doc.querySelector<HTMLSelectElement>('[name=quickLanguage]')?.value??'all';
  const nextFontCommand=(direction:-1|1)=>{
    const state=editor.formatState('char');
    return fontCycleCommand(state,fontFamilyChoices(fontSuggestions(state)),fontCycleScope(),direction,fontChoiceFamily);
  };
  const runAction=async(action:SharedAction)=>{
    if(unavailable())return;
    try {
    if(action==='character-map'){remainingShortcuts?.show('character-map');return;}
    if (action === 'table-object-pagination') { tableObjectDraft.show('pagination'); return; }
    if(action==='table-transpose'||action==='table-object-line'||action==='table-object-background'){tableObjectDraft.show(action==='table-transpose'?'transpose':action==='table-object-line'?'line':'background');return;}
    if(action==='page-goto'){
      const captured=editor.capture();
      if(!openEditorPageGoto(doc,page=>{
        if(unavailable()||!sameFormatTarget(captured,editor.capture()))throw Error('문서·선택이 바뀌었습니다. 찾아가기를 다시 여세요.');
        const moved=editor.gotoBodyPage(page-1);
        const error=doc.getElementById('error');
        if(error)error.hidden=true;
        if(moved)files.ui.change(false);
      }))throw Error('현재 쪽 이동 입력을 사용할 수 없습니다.');
      return;
    }
    if(action==='paper'){paper.show();return;}
    if(action==='equal-width'||action==='equal-height'){
      const target=editor.capture();
      editor.execute({type:'cell-equal',axis:action==='equal-width'?'width':'height'},target);
      changed();focus();return;
    }
    if(action==='font-next'||action==='font-previous'){
      const captured=editor.capture(),scope=fontCycleScope(),state=editor.formatState('char');
      const family=state[scope==='all'?'fontFamily':`fontLanguage${scope}`];
      const checking=typeof family==='string' ? prepareInstalledFontCycle(family) : undefined;
      if(checking){
        await checking;
        if(unavailable()||!sameFormatTarget(captured,editor.capture())||scope!==fontCycleScope())return;
      }
      const command=nextFontCommand(action==='font-next'?1:-1);
      if(command){editor.execute(command,captured);changed();}focus();return;
    }
    if(action==='toolbox'){(doc.getElementById('toolbox-collapse')??doc.querySelector<HTMLButtonElement>('[data-toolbox-view="toolbar"]'))?.click();return;}
    if(action==='paste-choose'){pasteChooser.show();return;}
    if (action === "selected-object-delete" || action === "table-smart-delete") {
      syncEdit.invoke("delete", editor.capture());
      return;
    }
    if (action === 'table-add' || action === 'table-delete' || action === 'cell-split') {
      tableKeyDraft.show(action);
      return;
    }
    if (action === 'object-background') {
      const row = shapes.readSelected();
      if (editor.selection.kind !== 'object' || row?.name !== '글상자') throw Error('글상자를 선택하세요.');
      shapes.showProperties();
      const dialog = doc.querySelector('#shape-dialog[open]');
      if (!dialog || !focusObjectPropertySection(dialog, 'fill')) throw Error('글상자 채우기 속성을 열 수 없습니다.');
      return;
    }
    if (action === 'object-line') lineProperties.run();
    }catch(error){files.ui.error(error);}
  };
  const shortcutUI=(event:Event)=>{void runAction((event as CustomEvent<SharedAction>).detail);};
  doc.addEventListener('rhwp:query-shortcut',queryShortcut);
  doc.addEventListener('rhwp:shortcut-ui',shortcutUI);
  const searchRoot = doc.getElementById("search-dialog")!;
  const guardSearch = (e: Event) => {
    if (busy()) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  };
  searchRoot.addEventListener("click", guardSearch, true);
  searchRoot.addEventListener("keydown", guardSearch, true);
  const roots: HTMLElement[] = [];
  const host = doc.createElement("div");
  host.id = "integration-menus";
  const style = doc.createElement("style");
  style.textContent = `#integration-menus{display:flex;gap:6px}#integration-menus details{position:relative}#integration-menus summary{padding:8px;cursor:pointer}#integration-menus [data-menu-panel]{position:absolute;z-index:30;top:100%;right:0;background:white;color:#102b42;border:1px solid #b5c9da;padding:8px;min-width:240px;max-height:65vh;overflow:auto;display:grid;gap:4px}#format #fields nav,#format #fields fieldset,#format #fields>p{grid-column:1/-1}#format #fields [hidden]{display:none!important}#format #fields nav{display:flex;flex-wrap:wrap;gap:4px}#search-dialog label{display:block;margin:8px}#search-dialog output{display:block;max-width:600px;white-space:pre-wrap}`;
  host.append(style);
  documentTools!.append(host);
  roots.push(host);
  const clipboardInfo = doc.createElement("p");
  clipboardInfo.id = "clipboard-support";
  host.after(clipboardInfo);
  roots.push(clipboardInfo);
  let printDisposed = false;
  const nativePrint = mountNativePrint(doc, editor.adapter, () => { if (!printDisposed) { sync(); focus(); } }, e=>files.ui.error(e), s => {
    if (unavailable()) return;
    try {
      editor.adapter.validate(s.focus);
      editor.finishSelection(s);
      changed();
      focus();
    } catch (e) { files.ui.error(e); }
  });
  const directPrintButton=doc.createElement('button');directPrintButton.type='button';directPrintButton.id='print-button';directPrintButton.textContent='인쇄';
  directPrintButton.setAttribute('aria-keyshortcuts','Control+P Meta+P Alt+P');documentTools!.append(directPrintButton);roots.push(directPrintButton);
  const showPrint = (shortcut?: KeyboardEvent) => {
    const grant=files.ui.standalone?undefined:printGrant(doc);
    if((!files.ui.standalone&&!grant?.ready())||unavailable()||printDisposed||nativePrint.busy)return;
    if(shortcut)recordUsageShortcut(doc,shortcut,'file:print');
    for(const menu of doc.querySelectorAll<HTMLDetailsElement>('#main-menu > details[open]'))menu.open=false;
    void nativePrint.print(grant);sync();
  };
  directPrintButton.onclick=()=>showPrint();
  const syncPrint = () => {
    nativePrint.sync();
    if(files.ui.standalone&&activeWorkset(doc)){directPrintButton.disabled=false;directPrintButton.title="브라우저 인쇄 창 (Ctrl+P) · 프린터·쪽 범위·매수·PDF 저장";return;}
    if(!files.ui.standalone&&!printGrant(doc)?.ready()){directPrintButton.disabled=true;directPrintButton.title="인쇄 권한과 문서 연결·동기화 상태를 확인하세요.";return;}
    directPrintButton.disabled = unavailable() || nativePrint.busy;
    directPrintButton.title = "브라우저 인쇄 창 (Ctrl+P) · 프린터·쪽 범위·매수·PDF 저장";

  };
  doc.addEventListener('onedit:print-state',syncPrint);
  const printObserver = new MutationObserver(syncPrint);
  if(!activeWorkset(doc))printObserver.observe(doc.body, { subtree: true, attributes: true, attributeFilter: ["open"] });else syncPrint();
  const fontPanel = doc.createElement("details"),
    fontSummary = doc.createElement("summary"),
    fontContent = doc.createElement("div");
  fontPanel.id = "font-availability";
  fontSummary.textContent = "글꼴 표시 상태";
  fontContent.id = "font-availability-content";
  fontPanel.append(fontSummary, fontContent);
  (doc.querySelector("aside") ?? host).append(fontPanel);
  roots.push(fontPanel);
  fontPanel.addEventListener("toggle",()=>{if(activeWorkset(doc)&&fontPanel.open)
    withFormatPresentationRead(editor,()=>renderFontStatus(fontContent,readFormatPresentation(editor,"char")));});
  function menu(id: string, label: string, panelName: string) {
    const root = doc.createElement("details"),
      summary = doc.createElement("summary"),
      panel = doc.createElement("div");
    root.id = id;
    summary.textContent = label;
    panel.setAttribute(panelName, "");
    panel.dataset.menuPanel = "";
    root.append(summary, panel);
    host.append(root);
    return root;
  }
  // Display reads use the existing fixed owner fence; an open or apply
  // captures the current target again and never trusts projected DOM state.
  const isBlock = (mode: CellDialogMode) => mode === "block-border" || mode === "block-background";
  const supportsNestedBorder = (mode: CellDialogMode | undefined) =>
    mode === "border-properties" && files.adapter.nestedCellAppearanceAvailable ||
    !!mode && isBlock(mode) && files.adapter.cellZonePathAvailable;
  const prepareCell = (mode: CellDialogMode, expected?: CellDialogTarget, displayOwner?: OwnerProjection, coordinated = false) => {
    const focus = editor.selection.focus;
    if ((mode === "properties" || supportsNestedBorder(mode)) && focus.kind === "cell" && nested(focus)) {
      const capture = editor.capture();
      if (expected && !sameFormatTarget(expected, capture))
        throw Error("문서·리비전·선택이 변경되었습니다. 메뉴를 다시 여세요.");
      const selection = capture.selection;
      const p = selection.focus as typeof focus;
      const a = files.adapter;
      a.validate(p);
      const cells = selection.kind === "table" || selection.kind === "cells"
        ? editor.cells(selection).map(cell => cell.cellIdx) : [p.cell];
      const path = a.path(p);
      const state = isBlock(mode) ? cellBlockState(editor, selection) : mixed(cells.map(cell => {
        if (mode === "properties")
          return displayed("cell", a.readModel("getCellPropertiesByPath", p.sec, p.para, path, cell));
        const position = { ...p, cell, cellPara: 0, offset: 0 };
        a.assertEditableForPresentation(position);
        const props = a.cellAppearanceProps(position);
        if (props.cellProtect || props.editableInForm)
          throw Error("보호된 셀의 테두리·배경은 바꿀 수 없습니다.");
        return displayed("cell", props);
      }));
      let nestedDraft: ReturnType<typeof captureNestedValign> | undefined;
      if (isBlock(mode)) for (const cell of cells) {
        const position = { ...p, cell, cellPara: 0, offset: 0 };
        a.assertEditableForPresentation(position);
        const props = a.cellAppearanceProps(position);
        if (props.cellProtect || props.editableInForm) throw Error("보호된 셀의 영역은 바꿀 수 없습니다.");
      }
      if (mode === "properties" && nestedValignSupported(editor, doc) && (selection.kind === "caret" ||
          selection.kind === "cells" && selection.phase === 1)) {
        try { nestedDraft = captureNestedValign(editor, doc); }
        catch (error) { if (a.viewerOnlyReason) throw error; }
      }
      return {capture, state, nestedDraft};
    }
    const read = () => {
    const capture = editor.capture();
    if (expected && !sameFormatTarget(expected, capture))
      throw Error("문서·리비전·선택이 변경되었습니다. 메뉴를 다시 여세요.");
    if (capture.selection.focus.kind !== "cell" || nested(capture.selection.focus))
      throw Error("일반 셀을 선택하세요.");
    for (const t of editor.targets(capture.selection)) files.adapter.assertEditableForPresentation(t.p);
    const block = isBlock(mode);
    const state = projectCellDraft(editor, capture.selection, block) ??
      (block ? cellBlockState(editor, capture.selection) : editor.formatState("cell", capture.selection));
    return {capture, state, nestedDraft:undefined};
    };
    return coordinated ? read() : files.adapter.withOwnerReads(read, displayOwner);
  };
  function cellReason(mode: CellDialogMode, displayOwner?: OwnerProjection, coordinated = false) {
    if (unavailable()) return "입력·저장 또는 열린 대화상자를 먼저 마치세요.";
    if (editor.selection.focus.kind !== "cell" || nested(editor.selection.focus) &&
      mode !== "properties" && !supportsNestedBorder(mode)) return "일반 셀을 선택하세요.";
    if (isBlock(mode) && editor.selection.kind !== "cells") return "하나의 셀 범위는 일반 셀 블록에서 사용하세요.";
    try { prepareCell(mode, undefined, displayOwner, coordinated); return ""; }
    catch (error) {
      return nested(editor.selection.focus) && error instanceof Error ? error.message : String(error);
    }
  }
  const cellCommand = connectCellDialogCommand(doc, {
    ownsClosingDialog: () => !!cellModal && !format.open &&
      cellModal.document === editor.adapter.doc && cellModal.id === editor.adapter.documentId &&
      cellModal.revision === editor.adapter.revision &&
      cellModal.generation === editor.currentSelectionGeneration,
    reason: cellReason,
    open(mode, expected, beforeShow) {
      if (unavailable()) { files.ui.error("입력·저장 또는 열린 대화상자를 먼저 마치세요."); return false; }
      const opened = showFormat("cell", false, mode === "properties" ? "기본" : "테두리·배경", isBlock(mode), mode, expected, beforeShow);
      if (opened && mode === "block-background") doc.querySelector<HTMLElement>('#format [data-cell-color="background"]')?.focus();
      return opened;
    },
  });
  const publishPassiveCell = () => publishEditorDisplay(editor,()=>cellCommand.publish(undefined, mode => {
    // Only the already visible dialog button's reason. The separate open
    // handler always re-captures and validates the current command target.
    const click=mode==="properties"&&!unavailable()&&editor.clickedTableDisplay();
    const checks=click&&editor.clickedTableDisplayChecks();
    if(checks&&click)try{
      checks.check(click.position);
      const values=projectCellDraft(editor,editor.selection,false,()=>
        editor.clickedTableDisplayGrid(click.position,"properties")?.map(c=>({...c})));
      if(values&&editor.clickedTableDisplay()===click)return "";
    }catch(error){if(editor.clickedTableDisplay()===click)return String(error);}
    return unavailable()||editor.selection.focus.kind!=="cell"||isBlock(mode)&&editor.selection.kind!=="cells"
      ? cellReason(mode)
      : readEditorDisplay(editor,"cell-modal", owners=>cellReason(mode,owners,!!owners));
  }));
  cellCommand.bind(doc.getElementById("cell-format") as HTMLButtonElement, "properties", "표/셀 속성");
  function reportF5DisplayFailure(error: unknown) {
    // A partially written menu cannot authorize a same-signature early return.
    signature = "";
    projectedActionKey = undefined;
    files.ui.error(error);
  }
  function flushF5Display() {
    try { return f5Render.flush(); }
    catch (error) { reportF5DisplayFailure(error); return false; }
  }
  function showFormat(kind: "char" | "paragraph" | "cell", listFocus = false, group = "기본", cellBlock = false, cellMode?: CellDialogMode, expected?: CellDialogTarget, beforeShow?: () => void): boolean {
    if(f5SliceEnabled&&cellMode)flushF5Display();
    if (unavailable()) return false;
    try {
      const prepared = cellMode ? prepareCell(cellMode, expected) : (() => {
        const capture = editor.capture();
        const targets = kind === "cell" ? editor.targets(capture.selection) : editor.formatSelectionTargets(capture.selection);
        for (const t of targets) files.adapter.assertEditable(t.p);
        return {capture, state: editor.formatState(kind, capture.selection),nestedDraft:undefined};
      })();
      const {capture, nestedDraft} = prepared;
      let {state} = prepared;
      const merged = cellMode === "properties" && !nestedDraft &&
        "__cellLayoutHold" in state && state.__cellLayoutHold === true
          ? prepareMergedValign(editor,doc,capture) : undefined;
      if (merged?.draft) {
        // Keep the existing field state; only the Core-certified verticalAlign
        // is authoritative for this exact merged cell. All padding holds stay.
        const next = merged.draft.verticalAlign;
        state = {...state, verticalAlign:next,
          ...("__mixedFields" in state && Array.isArray(state.__mixedFields)
            ? {__mixedFields:state.__mixedFields.filter((key): key is string => typeof key === "string" && key !== "verticalAlign")} : {}),
          ...("__unavailableFields" in state && Array.isArray(state.__unavailableFields)
            ? {__unavailableFields:state.__unavailableFields.filter((key): key is string => typeof key === "string" && key !== "verticalAlign")} : {})};
      }
      // Pending passive menu work describes the pre-modal background.
      // The modal has its own publication; the next ordinary editor action
      // may prepare the now-current background, not replay that task.
      if (cellMode) { cancelDisplay(); if(f5SliceEnabled)f5Render.retire(); projectedActionKey = undefined; }
      beforeShow?.();
      resetHancomParagraphDialog(doc.getElementById("fields")!);
      resetHancomCellDialog(doc.getElementById("fields")!);
      format.querySelector<HTMLButtonElement>('button[type="submit"]')!.textContent = "적용";
      const nestedParagraph = kind === "paragraph" && nested(capture.selection.focus);
      format.dataset.formatKind = kind;
      doc.getElementById("format-title")!.textContent =
        kind === "char" ? "글자 모양" : kind === "cell" ? "표/셀 속성" : "문단 모양";
      doc.getElementById("format-note")!.textContent = "";
      const read = mountFields(doc.getElementById("fields")!, kind, state,
        nestedParagraph ? "기본" : group,
        merged && {ready:!!merged.draft,reason:merged.reason}, nestedParagraph);
      let readList: (() => ParagraphListChange | undefined) | undefined;
      if (kind === "paragraph" && !nested(capture.selection.focus)) {
        let catalog;
        try { catalog = files.adapter.paragraphListCatalog(); } catch { /* Other fields stay available. */ }
        readList = mountParagraphLists(doc.getElementById("fields")!, state, catalog).read;
      }
      if (kind === "paragraph")
        annotateParagraphFlowSupport(
          doc.getElementById("fields")!,
          capture.selection.focus.kind === "body" ? "body" : "cell",
        );
      if (kind === "paragraph")
        mountHancomParagraphDialog(doc.getElementById("fields")!, nestedParagraph);
      let cellDialog: ReturnType<typeof mountHancomCellDialog> | undefined;
      const nestedBorder = kind === "cell" && nested(capture.selection.focus) && supportsNestedBorder(cellMode);
      const inspectNested = kind === "cell" && nested(capture.selection.focus) && !nestedDraft && !nestedBorder;
      if(kind === "cell") {
        const focus = capture.selection.focus;
        let pagination: TablePaginationDisplay | undefined;
        if(group !== "테두리·배경" && !cellBlock && focus.kind === "cell" && !nested(focus)){
          try {
            const properties = files.adapter.readModel("getTableProperties", focus.sec, focus.para, focus.control);
            const {treatAsChar, pageBreak} = properties;
            if(typeof treatAsChar === "boolean" && (pageBreak === 0 || pageBreak === 1 || pageBreak === 2))
              pagination = {...properties, treatAsChar, pageBreak};
          } catch { /* The cell editor still works when table-level values are unavailable. */ }
        }
        let preview: ReturnType<typeof readCellBorderPreview>;
        try { preview = readCellBorderPreview(editor, capture.selection, cellBlock); }
        catch { /* Preserve edit admission if only the diagram is unavailable. */ }
        cellDialog = mountHancomCellDialog(doc.getElementById("fields")!, group === "테두리·배경", nested(focus), cellBlock, !!nestedDraft, pagination, inspectNested, preview);
      }
      form.onsubmit = (e) => {
        e.preventDefault();
        if (busy() || !format.open) return;
        try {
          if (inspectNested) { closeEditorDialog(format); return; }
          const placement = cellDialog?.readPlacement();
          const s6=kind==="cell"&&cellMode==="properties"&&!cellBlock&&!nestedDraft&&!merged?.draft&&!placement&&
            capture.selection.kind==="caret"&&capture.selection.focus.kind==="cell"&&!nested(capture.selection.focus)&&
            studioS6DormantToolsEnabled(doc.defaultView,coreRuntimeIdentity(editor.adapter.doc)?.sha256);
          const previousEntry=s6?editor.history.undoTop:undefined;
          if (nestedDraft) {
            if (!guard.ready()) return;
            applyNestedValign(editor,doc,nestedDraft,read());
          } else if (!submitFormatDraft(editor, kind, capture, guard,
            cellDialog ? () => ({...read(), ...cellDialog.readInsideBorders()}) : read, readList,
            "paragraphAdjustmentChange" in read ? read.paragraphAdjustmentChange as () => ParagraphAdjustment | undefined : undefined,
            cellBlock, (command, target) => {
              if (command.type !== "cell") { executeSearch(command,target); return; }
              if (merged?.draft && "verticalAlign" in command.props) {
                applyMergedValign(editor, doc, merged.draft, command.props, placement);
                return;
              }
              executeSearch({...command,
                ...(nestedBorder && cellMode === "border-properties" ? {cellScope:"physical"} : {}),
                ...(placement ? {placement} : {})},target);
            }, localCellSubmit && cellMode === "properties" && !placement,
              placement && {type: "table-object", action: "pagination", props: placement}, cellDialog?.physicalBorders)) return;
          if(f5SliceEnabled&&cellMode&&files.adapter.revision===capture.revision)f5Render.armClose(format);
          let dormantTableTools:(()=>boolean)|undefined;
          const endpoint=s6?capture.paths.focus:undefined;
          if(endpoint&&files.adapter.revision===capture.revision+1){
            const a=editor.adapter,native=a.doc,id=a.documentId,revision=a.revision,h=editor.history;
            const entry=h.undoTop,currentHistory=h.checkpoint();
            const selectionCurrent=editor.cellApplySelectionWitness(endpoint);
            if(entry&&entry!==previousEntry&&id===capture.documentId)
              dormantTableTools=()=>editor.adapter===a&&a.doc===native&&a.documentId===id&&a.revision===revision&&
                editor.history===h&&currentHistory()&&
                selectionCurrent()&&a.scope==="edit"&&!a.documentLocked&&!a.viewerOnlyReason&&!a.transientEdit&&
                !a.hasPendingLocalBodyFlow()&&!unavailable()&&doc.fonts.status==="loaded";
          }
          closeEditorDialog(format);
          if (files.adapter.revision !== capture.revision) {
            const own = cellModal;
            const quick = quickFormat;
            const ordinary = kind==="cell"&&cellMode==="properties"&&!nestedDraft&&!merged?.draft&&!placement&&own?.open&&quick&&
              own.document===editor.adapter.doc&&own.id===editor.adapter.documentId&&changedApplyDisplayEnabled(editor);
            if (!ordinary) {
              if (synchronousDisplayEnabled(editor)&&kind==="cell"&&cellMode==="properties"&&!nestedDraft&&!merged?.draft&&!placement)
                publishChange(undefined,true,true,dormantTableTools);
              else if(dormantTableTools)publishChange(undefined,false,false,dormantTableTools);
              else changed();
            } else publishChange(()=>{
              if (own!==cellModal||format.open||unavailable()) return;
              if (!quick.projectOwnedClose(format)||
                  !changedApplyDisplayReady(editor)) return;
              // The renderer already published toolbar and quick state for
              // this exact receipt. Perform the close-only cell button work
              // now. Other observed transitions still use the existing observer.
              publishPassiveCell();
              if(own===cellModal&&!format.open&&changedApplyDisplayReady(editor)) {
                own.open=false;
                projectedActionKey=undefined;
              }
            },false,true,dormantTableTools);
          }
        } catch (error) {
          doc.getElementById("format-note")!.textContent =
            editorFeedbackText(error);
        }
      };
      form.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled =
        false;
      formatConfirm.hidden = inspectNested;
      const cancel = format.querySelector<HTMLButtonElement>("#cancel")!;
      cancel.textContent = inspectNested ? "닫기" : "취소";
      formatTarget = capture;
      guard.open();
      cellModal = cellMode ? { open: false, document: editor.adapter.doc, id: capture.documentId,
        revision: capture.revision, generation: editor.currentSelectionGeneration } : undefined;
      showDocumentEditingDialog(format);
      if(f5SliceEnabled)f5Render.open(format);
      if (cellModal) projectCellModal();
      // Direct list commands expose only the list draft before focusing it.
      if (kind === "paragraph" && listFocus && !nested(capture.selection.focus)) {
        doc.getElementById("paragraph-tab-0")?.click();
        const listOptions=doc.querySelector<HTMLDetailsElement>("#fields [data-paragraph-options=list]");
        if (listOptions) {
          listOptions.parentElement!.prepend(listOptions);
          listOptions.open = true;
        }
      }
      if (kind === "paragraph" && group === "기본" && !listFocus &&
          capture.selection.focus.kind === "body") {
        // On ordinary entry, Enter confirms the draft. Alignment buttons
        // still handle Enter/Space natively when the user moves to one.
        const spacing = form.querySelector<HTMLInputElement>('input[name="spacingBefore"]');
        const first = spacing && !spacing.matches(":disabled") && !spacing.readOnly &&
          spacing.getClientRects().length > 0 ? spacing : formatConfirm;
        first.focus({preventScroll: true});
        return true;
      }
      // A direct menu can open a non-default group. Its first DOM input may
      // belong to a hidden tab; focus an actual supported visible field instead.
      [...doc.getElementById("fields")!.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
        kind === "cell" ? '[data-cell-color="background"], [data-cell-align][aria-pressed=true], [data-cell-edge][aria-pressed=true], [data-cell-edge=All]' : kind === "char" && group === "기본" ? "[data-font-input]" : group === "여백·들여쓰기 증감" ? "[name=paragraphAdjustment]" : listFocus ? "input[name=paragraphListMode], [name=listMode]" : kind === "paragraph" && group === "기본" && !nested(capture.selection.focus) ? "[data-paragraph-align][aria-pressed=true], [data-paragraph-align]" : "input,select",
      )].find(control => !control.disabled && control.getClientRects().length > 0)?.focus();
      return true;
    } catch (e) {
      files.ui.error(e);
      return false;
    }
  }
  mountObjectGroupSelection(doc,editor,{busy:unavailable,selectionChanged:()=>files.ui.change(false),focus,
    run:type=>executeSearch({type},editor.capture()),error:e=>files.ui.error(e)});
  mountTableBoundary(doc.getElementById('pages')!,editor,{
    busy:unavailable, layout:files.ui.tableDragLayout, changed, focus, error:e=>files.ui.error(e),
    deferAutomaticCheckpoint:()=>files.ui.deferAutomaticCheckpoint?.(),
  });
  const pictureCanvas = mountPictureCanvas(doc.getElementById('pages')!,editor,{busy:unavailable,changed,selectionChanged:()=>files.ui.change(false),focus,error:e=>files.ui.error(e),selected:selecting=>selectionTools?.pointerSelectionStarted(selecting)});
  const openObjectProperties = () => {
    const entry=objectPropertyEntry();
    if(entry.reason)return entry.reason;
    entry.open?.();
  };
  const objectProperties={
    reason:()=>objectPropertyEntry().reason,
    run:()=>{const reason=openObjectProperties();if(reason)files.ui.error(reason);},
  };
  const objectEdits={
    state:()=>activeWorkset(doc)?syncEdit.liveState():editMenuState(editor,unavailable()),
    invoke:(id:EditAction,target:ReturnType<Interaction["capture"]>)=>
      withMenuDemand(doc.getElementById("edit-menu")!,()=>syncEdit.invoke(id,target)),
  };
  const objectHandles=mountObjectHandles(doc.getElementById('pages')!,editor,{busy:unavailable,changed,selectionChanged:()=>files.ui.change(false),focus,error:e=>files.ui.error(e),
    properties:openObjectProperties,
    context:(kind,x,y)=>{
      if(kind==='글상자')shapeContext.openAt(x,y);
      else if(editor.selection.kind==='table')tableContext?.openAt(x,y);
      else pictureContext.openAt(x,y);
    }});
  const pictures = mountPictures(host,editor,{execute:(command,target)=>executeSearch(command,target),busy:()=>busy()||!!doc.querySelector("dialog[open]:not(#picture-dialog)"),changed,focus,error:e=>files.ui.error(e)});
  const showPictureInsert = () => pictures.showInsert();
  doc.addEventListener("rhwp:picture-insert", showPictureInsert);
  const lineProperties = objectLineCommand(doc, () => {
    if (unavailable()) throw Error("현재 작업을 마친 후 사용하세요.");
    const selection = editor.selection;
    if (selection.kind !== "object") throw Error("개체를 선택하세요.");
    if (selection.focus.kind === "cell" ||
        selectedClipboardObject(editor.adapter, selection).kind === "picture") {
      selectedPicture(editor.adapter, selection);
      return { dialog: "#picture-dialog", open: pictures.showProperties };
    }
    const shape = shapes.readSelected();
    if (!shape || shape.name !== "글상자")
      throw Error("그림 또는 글상자를 선택하세요.");
    if (shape.propertiesReason) throw Error(shape.propertiesReason);
    return { dialog: "#shape-dialog", open: shapes.showProperties };
  });
  const pictureContext = mountPictureContext(doc, editor, {busy:unavailable,changed,selectionChanged:()=>files.ui.change(false),focus,properties:objectProperties,line:lineProperties,edit:objectEdits,error:e=>files.ui.error(e)});
  // Property keys belong to a selected object or cell block.
  doc.addEventListener("keydown", event => {
    const selection = editor.selection;
    if (event.defaultPrevented || event.target !== input || event.repeat || unavailable() || !event.cancelable) return;
    const key = shortcutKeyInput(event, commandSelection(selection.kind));
    if (isProcessKey(key) || key.isComposing || key.altGraph || key.ctrlKey || key.metaKey || key.altKey || key.shiftKey) return;
    const letter = shortcutLetter(key);
    const object = selection.kind === "object" && letter === "p" &&
      (selection.focus.kind === "body" || (selection.focus.kind === "cell" && !objectProperties.reason()));
    const cells = (selection.kind === "cells" || selection.kind === "table") && ["p", "l", "c"].includes(letter);
    if (!object && !cells) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    afterShortcutRelease(input, event, () => {
      if (object) objectProperties.run();
      else if (selection.kind === "table" && letter !== "p") tableObjectDraft.show(letter === "l" ? "line" : "background");
      else if (letter === "p") cellCommand.open("properties");
      else if (cellCommand.open("border-properties") && letter === "c")
        doc.querySelector<HTMLElement>('#format [data-cell-color="background"]')?.focus();
    });
  });
  const blockFormat=(e:Event)=>cellCommand.open((e as CustomEvent<boolean>).detail ? "block-background" : "block-border");
  doc.addEventListener('rhwp:cell-block-format',blockFormat);
  const pictureDialog = doc.getElementById("picture-dialog")!;
  roots.push(pictureDialog);
  const objectClipboard=mountObjectClipboard(host,editor,{busy:unavailable,changed,focus,copy:()=>input.dispatchEvent(new ClipboardEvent('copy',{bubbles:true,cancelable:true})),error:e=>files.ui.error(e)});
  const shapes = mountShapes(host, editor, {
    execute:(command,target)=>executeSearch(command,target),
    busy, changed: () => {
      changed();
      // A list property target is UI state, outside the editor-state projection.
      doc.dispatchEvent(new Event("rhwp:editor-state"));
    }, focus, error: e => files.ui.error(e),
    copy: () => input.dispatchEvent(new ClipboardEvent("copy", { bubbles: true, cancelable: true })),
    cut: () => input.dispatchEvent(new ClipboardEvent("cut", { bubbles: true, cancelable: true })),
  });
  const shapeDialog = doc.getElementById("shape-dialog")!;
  roots.push(shapeDialog);
  const propertyDialogs = [format,pictureDialog,shapeDialog];
  const restoreObjectHandles = (event: Event) => {
    if ((event.currentTarget as HTMLDialogElement).open) return;
    pictureCanvas.sync();
    objectHandles.sync();
  };
  for(const dialog of propertyDialogs)dialog.addEventListener("close",restoreObjectHandles);
  const shapeContext=mountShapeContext(doc,editor,{busy:unavailable,selectionChanged:()=>files.ui.change(false),focus,properties:objectProperties,line:lineProperties,edit:objectEdits,error:e=>files.ui.error(e)});
  const styleManager = mountStyleManager(doc.body, editor, {
    busy: () => busy() || !!doc.querySelector("dialog[open]:not(#style-manager)"),
    execute: (command, captured) => editor.execute(command, captured),
    changed,
  });
  roots.push(styleManager.dialog);
  const showStyleManager = () => {
    if(unavailable())return;
    try { styleManager.show(); } catch(error) { files.ui.error(error); }
  };
  const numberManager = mountNumberManager(doc.body, editor, {
    busy: () => busy() || !!doc.querySelector("dialog[open]:not(#number-manager)"),
    execute: (command, captured) => editor.execute(command, captured),
    changed,
    closed: () => {
      doc.dispatchEvent(new Event("rhwp:editor-state"));
    },
  });
  roots.push(doc.getElementById("number-manager")!);
  const sectionOutline = mountSectionOutline(doc.body, editor, {
    busy: () => busy() || !!doc.querySelector('dialog[open]:not(#section-outline)'),
    execute: (command, captured) => editor.execute(command, captured),
    changed,
  });
  roots.push(doc.getElementById('section-outline')!);
  const showNumberManager = () => {
    if (unavailable()) return;
    try {
      for (const root of doc.querySelectorAll<HTMLDetailsElement>("#main-menu details[open],#integration-menus details[open]")) root.open = false;
      numberManager.show();
      doc.dispatchEvent(new Event("rhwp:editor-state"));
    } catch (error) { files.ui.error(error); }
  };
  // The menu is an entry to the existing exact-owner object dialogs. A caret
  // in an owning paragraph or an unsupported cell/complex owner is not coerced.
  function objectPropertyEntry() {
    if (unavailable()) return { reason: formatBlockedReason() || "입력·대화상자·파일 작업을 마친 후 사용하세요." };
    const s = editor.selection;
    if (s.kind === "table") {
      const reason = cellCommand.reason("properties");
      return { reason, open: reason ? undefined : () => cellCommand.open("properties") };
    }
    if (s.kind !== "object") return { reason: "속성을 지원하는 표, 그림 또는 글상자 한 개를 정확히 선택하세요." };
    try {
      editor.adapter.assertEditable(s.focus);
      try { selectedPicture(editor.adapter, s); return { reason: "", open: pictures.showProperties }; } catch { /* Existing shape route below. */ }
      const row = shapes.readSelected();
      if (row && row.target.sec === s.focus.sec && row.target.para === s.focus.para && row.target.control === s.control)
        return { reason: row.propertiesReason || "", open: row.propertiesReason ? undefined : shapes.showProperties };
      return { reason: "선택 개체의 기존 속성 편집 입구가 지원되지 않습니다. 원본을 유지합니다." };
    } catch (e) { return { reason: String(e) }; }
  }
  const levelDialog = doc.createElement("dialog");
  levelDialog.id = "list-level-raise";
  levelDialog.className = "manager-dialog";
  levelDialog.setAttribute("aria-labelledby", "list-level-raise-title");
  levelDialog.setAttribute("aria-describedby", "list-level-raise-message");
  const levelTitle = doc.createElement("h2");
  levelTitle.id = "list-level-raise-title";
  levelTitle.textContent = "문단 번호/개요 문단";
  const levelMessage = doc.createElement("p");
  levelMessage.id = "list-level-raise-message";
  levelMessage.textContent = "1수준 문단을 유지하고 나머지 문단의 수준을 올릴까요?";
  const levelForm = doc.createElement("form");
  const levelFooter = doc.createElement("footer");
  levelFooter.className = "dialog-actions";
  const levelCancel = doc.createElement("button");
  levelCancel.type = "button";
  levelCancel.dataset.dialogInitial = "";
  levelCancel.textContent = "취소";
  const levelApply = doc.createElement("button");
  levelApply.type = "submit";
  levelApply.className = "primary";
  levelApply.textContent = "올림";
  levelFooter.append(levelCancel, levelApply);
  levelForm.append(levelFooter);
  levelDialog.append(levelTitle, levelMessage, levelForm);
  doc.body.append(levelDialog);
  roots.push(levelDialog);

  type LevelRequest = {command: Extract<Command, {type: "list-level"}>; target: ReturnType<Interaction["capture"]>};
  let pendingLevel: LevelRequest | undefined;
  const abandonLevel = () => {
    pendingLevel = undefined;
    closeEditorDialog(levelDialog);
  };
  levelCancel.onclick = abandonLevel;
  levelDialog.addEventListener("cancel", event => {
    event.preventDefault();
    abandonLevel();
  });
  levelDialog.addEventListener("keydown", event => {
    event.stopPropagation();
    wrapDialogTab(event, levelDialog);
  });
  levelForm.onsubmit = event => {
    event.preventDefault();
    const pending = pendingLevel;
    abandonLevel();
    if (pending && !unavailable())
      safe(() => editor.execute(pending.command, pending.target));
  };
  const requestLevel = (request: LevelRequest) => {
    if (unavailable()) return;
    try {
      if (!sameFormatTarget(request.target, editor.capture()))
        throw Error("문서·리비전·선택이 변경되었습니다. 메뉴를 다시 여세요.");
      if (editor.needsLevelRaiseConfirmation(request.command.direction)) {
        pendingLevel = request;
        showDocumentEditingDialog(levelDialog);
        levelCancel.focus();
      } else safe(() => editor.execute(request.command, request.target));
    } catch (error) {
      pendingLevel = undefined;
      files.ui.error(error);
      focus();
    }
  };
  const levelShortcut = (event: Event) => {
    const command = (event as CustomEvent<LevelRequest["command"]>).detail;
    if (command?.type === "list-level") requestLevel({command, target: editor.capture()});
  };
  input.addEventListener("rhwp:list-level", levelShortcut);
  const syncFormat = mountFormatMenu(
    menu("format-menu", "서식", "data-format-panel"),
    editor,
    {
      command: (c, captured) => {
        if (c.type === "list-level") requestLevel({command: c, target: captured});
        else safe(() => editor.execute(lowerMenuCommand(editor, c, captured?.selection), captured));
      },
      dialog: (kind, group) => kind === "styles" ? showStyleManager() : kind === "numbers" ? showNumberManager() : showFormat(kind, group === listGroup, group === listGroup ? "기본" : group),
      composing: unavailable,
      readingBlocked: readUnavailable,
      blockedReason: formatBlockedReason,
      feedback: (message) => files.ui.error(message),
    fontCycle: direction=>{void runAction(direction>0?'font-next':'font-previous');},
      fontState: direction=>{try{if(unavailable())throw Error(formatBlockedReason());if(editor.selection.kind!=='text')throw Error('글자를 블록으로 선택하세요.');nextFontCommand(direction);return '';}catch(error){return String(error);}},
      objectProperties: {
        state: () => { const target = objectPropertyEntry(); return { disabled: !!target.reason, reason: target.reason }; },
        open: objectProperties.run,
      },
    },
  );
  const formatCopy = mountFormatCopy(doc, editor, { busy, changed, focus, feedback: e => files.ui.error(e) });
  roots.push(doc.getElementById("format-copy-dialog")!, doc.getElementById("format-copy-status")!);
  const formatCopyKey = () => formatCopy.run();
  input.addEventListener("rhwp:format-copy", formatCopyKey);
  const syncEdit = mountEditMenu(
    menu("edit-menu", "편집", "data-edit-panel"),
    editor,
    readUnavailable,
    (id) => {
      if (unavailable()) return;
      if (id === "format-copy") { formatCopy.copy(); return; }
      if (id === "format-paste") { formatCopy.paste(); return; }
      if (id === "find" || id === "replace") {
        openEditorSearch(editor, id === "replace");
        return;
      }
      if (id === "copy" || id === "cut" || id === "paste") {
        focus();
        input.dispatchEvent(
          new ClipboardEvent(id, { bubbles: true, cancelable: true }),
        );
        return;
      }
      if (id === "paste-special") { focus(); input.dispatchEvent(new Event("rhwp:paste-text")); return; }
      if (id === "delete" && editor.selection.kind === "cells") {
        try {
          const tracks = editor.selectedDeleteTracks();
          if (tracks.row || tracks.col) {
            tableKeyDraft.show("table-delete", tracks);
            return;
          }
        } catch (error) {
          files.ui.error(error);
          return;
        }
      }
      safe(() => {
        if (id === "undo" || id === "redo") runHistory(editor, id === "redo", unavailable());
        else if (id === "delete")
          editor.execute(forwardDeleteCommand(editor.selection));
        else if (id === "clear") editor.execute({ type: "clear-cells" });
        else if (id === "all") editor.selectAll();
        else if (id === "block") editor.advanceBlock();
      }, id !== "all" && id !== "block");
    },
    (message) => files.ui.error(message),
    { select: (page, x, y) => { editor.pointer(page, x, y, false); files.ui.change(false); }, focus, formatPasteReason: formatCopy.pasteReason, formatInvoke:syncFormat.invoke },
  );
  const tableMenuRoot = menu("table-menu", "표", "data-table-panel");
  const syncTable = mountTableMenu(
    tableMenuRoot,
    editor,
    readUnavailable,
    (item,target) => {
      if (unavailable()) return;
      if(item.id==='range-size'){tableRangeSize.show(target);return;}
      const action = tableMenuAction(item.id);
      if (action) { void runAction(action); return; }
      if(item.id.startsWith('local-')){doc.dispatchEvent(new CustomEvent('rhwp:shortcut-ui',{detail:item.id}));return;}
      safe(() => {
        if (item.command) editor.execute(item.command,target);
        else if (item.id === "select") editor.f5();
        else if (item.id === 'select-rows') editor.selectCellRows();
        else if(item.id==='select-columns')editor.selectCellRows(true);
        else if(item.id==='leave')editor.leaveTable();
        else if (item.id === "text") editor.selectAll();
        else if (item.id === "object") editor.selectTable();
        else if (item.id === "previous" || item.id === "next")
          editor.tab(item.id === "previous");
      }, item.id !== "text");
    },
    (message) => files.ui.error(message),
  );
  let tableContext: ReturnType<typeof mountTableContext> | undefined;
  let toolboxView: ReturnType<typeof mountToolboxView> | undefined;
  let quickFormat: ReturnType<typeof mountQuickFormat> | undefined;
  let compactToolbar: ReturnType<typeof mountWorkspaceToolbarLayout>;
  let studioMenus: ReturnType<typeof mountStudioMenus> | undefined;
  let homeToolbar: ReturnType<typeof mountHomeToolbar>;
  let toolbarOverflow: ReturnType<typeof mountToolbarOverflow> | undefined;
  let propertiesPanel: ReturnType<typeof mountPropertiesPanel> | undefined;
  let commandSearch: ReturnType<typeof mountCommandSearch> | undefined;
  let slashMenu: ReturnType<typeof mountSlashMenu> | undefined;
  const executeSearch = (command:Command,target:ReturnType<Interaction["capture"]>) => {
    if (!slashMenu?.execute(command,target)) editor.execute(command,target);
  };
  let emptyHint:ReturnType<typeof mountEmptyParagraphHint>|undefined;
  let selectionTools:ReturnType<typeof mountSelectionTools>|undefined;
  let lineGutter:ReturnType<typeof mountLineSelectionGutter>|undefined;
  let documentNavigation:ReturnType<typeof mountDocumentNavigation>|undefined;
  let tableInsert: ReturnType<typeof mountTableInsert> | undefined;
  let insertMenuUI1: ReturnType<typeof mountInsertMenuUI1> | undefined;
  let pageMenuUI1: ReturnType<typeof mountPageMenuUI1> | undefined;
  let outlineNavigation: ReturnType<typeof mountOutlineNavigation> | undefined;
  // Stable state key prevents A menu text refresh → D observer → menu refresh loops.
  let signature = "",
    documentId = files.adapter.documentId;
  const projectionKey = () => JSON.stringify([
    files.adapter.documentId, files.adapter.revision, files.adapter.scope,
    files.adapter.documentLocked, editor.selection, editor.typing,
    shapes.readSelected()?.target, files.busy, composing, modal(), busy(),
  ]);
  // A publication key for *display* only. Never substitute this for a fresh
  // command check or a format draft's captured owner.
  const displayActionKey = (includeFormat = true) => JSON.stringify([
    editor.adapter.documentId, editor.adapter.revision, editor.adapter.scope,
    editor.adapter.documentLocked, editor.selection, editor.typing,
    editor.history.undoDepth, editor.history.redoDepth,
    files.busy, composing, doc.getElementById("clipboard-status")?.textContent,
    Array.from(dialogs).some(d => (includeFormat || d !== format) && d.hasAttribute("open")),
  ]);
  let projectedActionKey: string | undefined;
  let cellModal: { open: boolean; document: Interaction["adapter"]["doc"]; id: string;
    revision: number; generation: number } | undefined;
  const displayBatch = new CellDisplayBatch();
  const demandDisposers:(()=>void)[]=[];
  // The standalone toolbar binds these original buttons once. Workspace layout
  // moves the same nodes. Check their live containment, focus and visibility
  // on publication; a detached or rehosted control takes the eager path.
  const legacyTableControls = activeWorkset(doc)
    ? Array.from(doc.querySelectorAll(legacyTableControlSelector))
    : undefined;
  let legacyTableToolsDirty=false;
  const sync = (event?: Event, backgroundCellSelection = false, settleCellPublication = false) => publishEditorDisplay(editor,()=>{
    displayBatch.widenIfPending();
    projectedActionKey = undefined;
    const projected = displayActionKey();
    let requiredFormatCurrent = !settleCellPublication;
    // A pure cell-selection publication does not demand closed table
    // mutation previews. The actual table menu/toolbar and command paths
    // still refresh from the live owner before use.
    const deferClosedTable = backgroundCellSelection &&
      !(doc.getElementById("table-menu") as HTMLDetailsElement | null)?.open &&
      doc.getElementById("table-tools")?.hidden === true;
    editor.withCellBlockPresentation(owners => withFormatPresentationRead(editor, () => {
    mountMenuLifetime(doc).documentChanged(editor.adapter.documentId);
    if(!activeWorkset(doc))syncPrint();
    if(!activeWorkset(doc)){commandSearch?.sync();slashMenu?.sync();}
    selectionTools?.sync();emptyHint?.sync();documentNavigation?.sync();lineGutter?.sync();
    if(!activeWorkset(doc))shapes.sync();
    if(!activeWorkset(doc))tableInsert?.sync();
    outlineNavigation?.sync();
    if(!activeWorkset(doc))pictures.sync();
    if(!activeWorkset(doc)){pictureContext.sync();shapeContext.sync();}
    if(!activeWorkset(doc))numberManager.sync();
    if(!activeWorkset(doc))search.sync();
    formatTarget = syncWritingFormatDraft(
      editor,
      formatTarget,
      guard,
      format,
      doc,
    );
    const key = projectionKey();
    const reason = formatBlockedReason();
    if(!activeWorkset(doc))formatCopy.sync();
    const readingBlocked = readUnavailable();
    const keepFormat = !readingBlocked && keepTypingFormatPresentation(editor);
    const demandFormat=!activeWorkset(doc)&&!keepFormat&&syncFormat.demanded();
    const {formats, edits} = activeWorkset(doc) ? {formats: demandFormat ? formatMenuState(editor,readingBlocked,reason) : null, edits: undefined} : readEditorDisplay(editor,"edit-format",(display,retry)=>{
      const check=display?editor.adapter.assertEditableForPresentation.bind(editor.adapter):undefined;
      return {formats:demandFormat?formatMenuState(editor,readingBlocked,reason,
        kind=>retry?editor.freshDisplayFormat(kind):readFormatPresentation(editor,kind),display,undefined,check,undefined,!!display):null,
        edits:editMenuState(editor,readingBlocked,false,check,undefined,undefined,
          display&&synchronousDisplayEnabled(editor)?p=>editor.adapter.assertTextOnlyForDisplay(p,display):undefined)};
    },()=>readMenuAdmission(editor, readingBlocked, reason,
      demandFormat, kind => readFormatPresentation(editor,kind), owners, menuSelectionContext,
      () => doc.fonts.status === "loaded" ? doc.getElementById("status-zoom")?.textContent ?? undefined : undefined,nativeSelectionTarget));
    if (!activeWorkset(doc)) {
    if (formats || keepFormat) syncCommandToolbar(doc, editor, readingBlocked, formats, edits);
    else {
      const painted = deferClosedTable && !reason && !readingBlocked
        ? files.ui.paintedCellFormats?.() : undefined;
      if (!painted || !cellToolbarAlreadyPainted(doc, painted, cellToolbarContext(editor, readingBlocked, reason)))
        projectToolbarAdmission(doc, editor, readingBlocked, reason, kind => readFormatPresentation(editor,kind), owners, edits);
    }
    }
    if (key === signature) {
      if (!keepFormat) {
        if (settleCellPublication && quickFormat) {
          quickFormat.sync();
          requiredFormatCurrent = true;
        }
        checkpointFormatPresentation(editor);
      }
      return;
    }
    signature = keepFormat || deferClosedTable ? "" : key;
    pictureCanvas.sync();
    objectHandles.sync();
    if (documentId !== files.adapter.documentId) {
      documentId = files.adapter.documentId;
      if(activeWorkset(doc))formatCopy.sync();
      if (search.open)
        closeEditorDialog((doc.getElementById("search-dialog") as HTMLDialogElement), false);
    }
    // Reuse only inside this synchronous projection with the same owner and
    // admission. Closing a replaced document's search dialog (or reentrancy)
    // can change that state; keep the existing fresh menu path in that case.
    if (key === projectionKey()) {
      if (formats) syncFormat.project(formats);
      if (edits) syncEdit.project(edits);
    } else {
      if (!activeWorkset(doc)&&syncFormat.demanded()) syncFormat();
      if(!activeWorkset(doc))syncEdit();
    }
    if(!activeWorkset(doc))pageMenuUI1?.sync();
    if (!activeWorkset(doc)) {
    const clipboard = clipboardSupport(editor, "copy");
    clipboardInfo.textContent =
      clipboard.reason ??
      `클립보드 지원: ${clipboard.mode}. OS 전송 권한은 별도 확인됩니다.`;
    }
    const widthWriter=(width?: (site:import("./width-preview-reads.js").WidthSite)=>import("./interaction.js").WidthPreviewAdmission)=>{
    if (!deferClosedTable && !activeWorkset(doc)) {
      const perf4=perf4TableReasonOwnerEnabled(doc.defaultView,coreRuntimeIdentity(editor.adapter.doc)?.sha256);
      // Only this passive publication, not toggle/open or command execution.
      const view=perf4 && !tableMenuRoot.open && !unavailable() ? ()=>
        !tableMenuRoot.open && !unavailable() && doc.fonts.status==="loaded"
          ? doc.getElementById("status-zoom")?.textContent ?? undefined : undefined : undefined;
      syncTable(false,width?.("menu"),view);
    }
    toolboxView?.sync();
    if (!keepFormat && quickFormat) {
      if (!tableMenuRoot.open &&
          perf4QuickFormatEnabled(doc.defaultView, coreRuntimeIdentity(editor.adapter.doc)?.sha256)) {
        quickFormat.sync(true);
      } else quickFormat.sync();
      requiredFormatCurrent = true;
    }
    propertiesPanel?.sync();
    if(!activeWorkset(doc))tableContext?.sync();
    for (const [id, mode] of Object.entries(quickTableEntries)) {
      for (const button of doc.querySelectorAll<HTMLButtonElement>("#" + id))
        updateTableButton(button, tableEntryReason(editor, mode, unavailable()));
    }
    // Modern UI's dormant legacy toolbar has no consumer of these reasons.
    // Its actual Table menu/context commands above retain their own live reads.
    const s6=committedDormantTableTools(event);
    const dormant=(s6||activeWorkset(doc))&&legacyTableToolbarDemand(doc,s6||(()=>activeWorkset(doc)),legacyTableControls)==="dormant";
    if(dormant)legacyTableToolsDirty=true;
    if (!deferClosedTable && !dormant) {
    projectLegacyTableTools(width?.("toolbar"));
    }
    };
    if(synchronousDisplayEnabled(editor)&&!deferClosedTable&&!unavailable()){
      const focus=doc.activeElement;
      editor.withWidthPreviewInputs(()=>observedDisplayView(editor),()=>!unavailable()&&doc.activeElement===focus,
        widthWriter,(scope,event)=>noteWidthRead(editor,scope,event));
    }else widthWriter();
    if (!keepFormat && (!activeWorkset(doc)||fontPanel.open)) try {
      renderFontStatus(fontContent, readFormatPresentation(editor,"char"));
    } catch {
      fontContent.replaceChildren();
    }
    if (!keepFormat) checkpointFormatPresentation(editor);

    }));
    if (!deferClosedTable && projected === displayActionKey()) projectedActionKey = projected;
    return requiredFormatCurrent;
  });
  const projectLegacyTableTools = (widthInputs?:import("./interaction.js").WidthPreviewAdmission) => {
    const resize = Array.from(doc.querySelectorAll<HTMLButtonElement>("[data-resize]"));
    const commands = resize.map(button => {
      const [width, height] = (button.dataset.resize ?? "").split(",").map(Number);
      return {type:"resize" as const, width, height};
    });
    const reasons = editor.toolbarTableReasons(commands, unavailable,
      () => doc.fonts.status === "loaded" ? doc.getElementById("status-zoom")?.textContent ?? undefined : undefined,
      phase3LiteOptIn(doc.defaultView), widthInputs);
    resize.forEach((button, i) => updateTableButton(button, reasons[i]));
    for (const button of doc.querySelectorAll<HTMLButtonElement>("[data-table]")) {
      try {
        const command = directTableEdit(button.dataset.table);
        updateTableButton(button, directTableReason(editor, command, unavailable()),
          command.operation === "row-delete" ? "현재 행 삭제 (내용 포함)" : undefined);
      } catch (error) { updateTableButton(button, editorFeedbackText(error)); }
    }
    legacyTableToolsDirty = false;
  };
  // The native modal makes the rest of the editor inert. Reproject command
  // admission and toolbar state, without refreshing unrelated content panels.
  // Full document/selection publications still take the authoritative path.
  const projectCellModal = () => publishEditorDisplay(editor,()=>{
    if (!cellModal) return false;
    if (cellModal.open === format.open) return true;
    const unchangedClose = cellModal.open && cellCommand.ownsClosingDialog();
    cellModal.open = format.open;
    const painted = unchangedClose ? files.ui.paintedCellFormats?.() : undefined;
    let published = false;
    editor.withCellBlockPresentation(owners => withFormatPresentationRead(editor, () => {
      const reading = readUnavailable();
      projectToolbarAdmission(doc, editor, reading, formatBlockedReason(),
        // Only values already on screen are reusable. The toolbar still runs
        // the current structural/protection/History admission in this call.
        kind => painted?.[kind] ?? readFormatPresentation(editor, kind), owners, undefined,
        f5SliceEnabled && (format.open || unchangedClose) && !composing && !editor.adapter.transientEdit);
      // This close already passed the painted-view fence. Share only the live
      // owner rows within this call, never the toolbar's admission decision.
      // Cell capture, protection and draft validation still run for each mode.
      if (painted && owners?.isCurrent(editor.adapter)) {
        cellCommand.publish(undefined, mode => cellReason(mode,
          owners.isCurrent(editor.adapter) ? owners : undefined));
        published = true;
      }
    }));
    if (!published) publishPassiveCell();
    projectedActionKey = undefined; // Unrelated entrances refresh on their own next action.
    return true;
  });
  const projectFormatTransition = () => {
    if (projectCellModal()) return;
    cellModal = undefined;
    flushDisplay();
  };
  // Modal opening must repaint the same admission result, including Alt+T/L.
  const formatModalObserver = new MutationObserver(records => {
    const transitions = records.filter(record => record.target instanceof Element && record.target.tagName === "DIALOG");
    if (!transitions.length) return;
    withQaReadPhase(files.adapter.doc,"format-observer",()=>{
    if (transitions.every(record => record.target === format) ||
        (cellModal && format.open && transitions.every(record => record.target === format ||
          (record.target as HTMLElement).id === "command-search"))) projectFormatTransition();
    else { if (!format.open) cellModal = undefined; cellCommand.publish(); flushDisplay(); }
    });
  });
  if(!activeWorkset(doc))formatModalObserver.observe(doc.body, {subtree: true, attributes: true, attributeFilter: ["open"]});
  const click = (e: MouseEvent) => {
    const button = (e.target as Element)?.closest?.("#character,#paragraph");
    if (!button) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.detail < 2)
      showFormat(button.id === "character" ? "char" : "paragraph");
  };
  const key = (e: KeyboardEvent) => {
    if (e.defaultPrevented || editorSequenceTakesKey(input, e)) return;
    const keys = shortcutKeyInput(e);
    if(!files.ui.standalone && e.target===input && (e.ctrlKey!==e.metaKey) &&
       !e.altKey && !e.shiftKey && shortcutLetter(keys)==="o"){
      const open=doc.getElementById("host-open-button");
      if(open){
        e.preventDefault();e.stopImmediatePropagation();
        if(e.cancelable&&!e.repeat&&!composing&&!e.isComposing&&!isProcessKey(keys)&&!e.getModifierState("AltGraph"))
          open.click();
        return;
      }
    }
    // Own Ctrl+P before admission returns so blocked editor requests never fall
    // through to native browser printing. Local fields do not submit drafts.
    const printKey = (e.ctrlKey || e.metaKey) && !(e.ctrlKey && e.metaKey) && !e.altKey && !e.shiftKey && shortcutLetter(keys) === "p";
    // Only the exact equation script field owns its native Ctrl+P pile template.
    // The modal consumes it even while its local IME guard is settling.
    if(printKey&&e.ctrlKey&&!e.metaKey&&e.target instanceof Element&&e.target.matches('#remaining-equation[open] [data-equation-script]'))return;
    if (printKey) {
      e.preventDefault(); e.stopImmediatePropagation();
      const localField = e.target instanceof Element && e.target !== input && e.target.closest("input,select,textarea,[contenteditable=true]");
      if (e.cancelable && !e.repeat && !composing && !e.isComposing && !isProcessKey(keys) && !e.getModifierState("AltGraph") && !localField) {
        afterShortcutRelease(input, e, () => showPrint(e));
      }
      return;
    }
    if ((e.target as Element)?.closest?.("#table-context-menu")) return;
    if (
      composing ||
      e.isComposing ||
      isProcessKey(keys) ||
      e.getModifierState("AltGraph") ||
      unavailable()
    )
      return;
    if (
      e.target instanceof Element &&
      e.target !== input &&
      e.target.closest("input,select,textarea,[contenteditable=true]")
    )
      return;
    const k = shortcutLetter(keys),
      primary = (e.ctrlKey || e.metaKey) && !(e.ctrlKey && e.metaKey);
    // Web aliases use the shared semantic router below, not the legacy capture aliases.
    if (hancomWebKey(keys, editor.selection)) return;
    let action: (() => void) | undefined;
    const authoring = authoringShortcut(keys, editor.selection, k);
    if (authoring) action = () => safe(() => {
      if (authoring.kind === "unsupported") throw Error(authoring.message);
      editor.execute(lowerMenuCommand(editor, authoring.command));
    });
    const searchAction = searchShortcut(keys);
    if (searchAction)
      action = () => openEditorSearch(editor, searchAction === "replace");
    if (e.altKey && !primary && !e.shiftKey && (k === "l" || k === "t")) {
      action = () => showFormat(k === "l" ? "char" : "paragraph");
    }
    if (!action || isProcessKey(e) && !e.cancelable) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) {
      if (searchAction) recordUsageShortcut(doc,e,'edit:' + searchAction);
      else if (authoring?.kind === "command")
        recordUsageShortcut(doc,e,keys.ctrlKey ? 'format:align-left' : {kind:'command',command:authoring.command});
      else if (!authoring) recordUsageShortcut(doc,e,k === 'l' ? 'format:char-shape' : 'format:para-shape');
      afterShortcutRelease(input, e, action);
    }
  };
  // Dialog-local Enter/Escape handlers run first; legacy window editor shortcuts must not edit behind them.
  const dialogKey = (e: KeyboardEvent) => {
    if (e.target instanceof Element && e.target.closest("dialog[open]"))
      e.stopPropagation();
  };
  const start = (e: Event) => {
      if (e.target instanceof Element && e.target.closest("[data-ui2-search],[data-ui2-draft],#format-copy-form,#columns-form,#page-number-form,#header-footer-form,#menu-settings-form,#shape-form,#format-form,#style-manager-form,#number-manager-form,#quick-format,#quick-paragraph,#status-navigation-form,#picture-form,#properties-paragraph-form,#table-insert-form,#search-dialog,#body-context-menu")) return;
      composing = true;
      cellCommand.publish();
      sync();
    },
    end = (e: Event) => {
      if (e.target instanceof Element && e.target.closest("[data-ui2-search],[data-ui2-draft],#format-copy-form,#columns-form,#page-number-form,#header-footer-form,#menu-settings-form,#shape-form,#format-form,#style-manager-form,#number-manager-form,#quick-format,#quick-paragraph,#status-navigation-form,#picture-form,#properties-paragraph-form,#table-insert-form,#search-dialog,#body-context-menu")) return;
      composing = false;
      cellCommand.publish();
      sync();
    };
  const fontsChanged = () => {
    signature = "";
    sync();
    if (format.open) refreshFontFields(doc.getElementById("fields")!);
  };
  doc.addEventListener("rhwp:fonts-updated", fontsChanged);
  doc.fonts?.addEventListener("loading", fontsChanged);
  doc.fonts?.addEventListener("loadingdone", fontsChanged);
  doc.fonts?.addEventListener("loadingerror", fontsChanged);
  const win = doc.defaultView!;
  // Selection/caret and the public editor state are already current before
  // this event. Do not make their next frame wait for every passive panel.
  // Only this display projection may collapse to the latest state; commands,
  // validation, History, and the input stream remain synchronous and ordered.
  let displayFrame: number | undefined, displayTask: number | undefined;
  const displayPending = () => displayFrame !== undefined || displayTask !== undefined;
  let resizeDisplayPending = false;
  let selectionPointer = false;
  const cancelDisplay = () => {
    if (displayFrame !== undefined) win.cancelAnimationFrame(displayFrame);
    if (displayTask !== undefined) win.clearTimeout(displayTask);
    displayFrame = displayTask = undefined;
    resizeDisplayPending = false;
    displayBatch.reset();
  };
  const flushDisplay = (event?:Event) => { cancelDisplay(); sync(event); };
  const projectDisplay = (event?: Event) => {
    if (f5SliceEnabled && editorChanged(event, "document"))
      f5Render.replaceDocument(editor.adapter.documentId);
    if (!editorChanged(event, "document", "selection", "format", "history", "admission")) return;
    if (cellModal && format.open) {
      if(f5SliceEnabled)f5Render.retire();
      formatTarget = syncWritingFormatDraft(editor, formatTarget, guard, format, doc);
      return;
    }
    // Draft fields, modal/IME and file transitions keep their immediate guards.
    if (unavailable() || (!selectionPointer && doc.activeElement !== input && doc.activeElement !== doc.body)) {
      if(f5SliceEnabled)f5Render.retire();
      flushDisplay(event); return;
    }
    // Drag still paints every actual pointer position. Passive format panels
    // have no editing role during that gesture; read its final state on up.
    if (selectionPointer) { cancelDisplay(); if(f5SliceEnabled)f5Render.retire(); return; }
    // Undo/Redo has already committed. Publish the visible selection value now;
    // the existing frame still owns the broader passive UI refresh.
    if (activeWorkset(doc) && editorHistoryTravelled(event)) quickFormat?.projectCurrentAlignment();
    // Geometry-only key bursts do not change hidden format/menu projections.
    // Keep their existing pending-task/flush-before-action contract, but read
    // them once after the burst. Visible panels and blocking states stay live.
    if (editor.adapter.scope === "edit" && !editor.adapter.documentLocked &&
        doc.querySelector("[data-resize-canvas]") &&
        doc.getElementById("selection-properties")?.hidden &&
        doc.getElementById("document-navigation")?.hidden) {
      cancelDisplay(); if(f5SliceEnabled)f5Render.retire(); resizeDisplayPending = true;
      displayTask = win.setTimeout(() => {
        displayTask = undefined; resizeDisplayPending = false; sync();
      }, 350);
      return;
    }
    if (resizeDisplayPending) cancelDisplay();
    const kind = editor.selection.kind;
    const selectionOnly = (kind === "cells" || kind === "table") && editorChanged(event, "selection") &&
      !editorChanged(event, "document", "history", "admission", "storage");
    if(f5SliceEnabled){
      if(selectionOnly&&f5Render.collecting()){
        cancelDisplay();
        if(f5Render.offer(run=>{
          const frame=win.requestAnimationFrame(()=>{
            try { run(); } catch(error) { reportF5DisplayFailure(error); }
          });
          return()=>win.cancelAnimationFrame(frame);
        },delivery=>{
          if(cellModal&&format.open){formatTarget=syncWritingFormatDraft(editor,formatTarget,guard,format,doc);return false;}
          const blocked=unavailable();
          const settle=delivery!=="fallback"&&!blocked;
          const published=sync(undefined,delivery==="scheduled"&&!blocked,settle);
          return settle&&published&&!unavailable()&&!(cellModal&&format.open);
        }))return;
      }
      f5Render.retire();
    }
    const adapter = editor.adapter, native = adapter.doc;
    const generation = editor.currentSelectionGeneration;
    const key = selectionOnly ? displayActionKey() : undefined;
    displayBatch.note(key === undefined ? null : () =>
      adapter === editor.adapter && adapter.doc === native && !adapter.transientEdit &&
      editor.currentSelectionGeneration === generation && key === displayActionKey());
    if (displayPending()) return;
    displayFrame = win.requestAnimationFrame(() => {
      displayFrame = undefined;
      // A task after the frame gives the changed selection a rendering
      // opportunity; this is not a timer on input or a paint-time guarantee.
      displayTask = win.setTimeout(() => {
        displayTask = undefined;
        sync(undefined, displayBatch.takeSelectionOnly());
      }, 0);
    });
  };
  const beforeDisplayAction = (event: Event) => {
    const target = event.target;
    if (!(target instanceof Element) || target === input || target.closest("#pages,[data-onedit-cell-command]") || cellModal && target.closest("#format")) return;
    // If another workspace presentation makes the original toolbar usable,
    // refresh its exact legacy reasons before focus/keyboard/pointer action.
    if(legacyTableToolsDirty&&target.closest("#table-tools")){flushDisplay();return;}
    if(activeWorkset(doc))return; // Real entrances refresh/validate their current target.
    // Native close may restore the opener's focus before close/observer delivery.
    // That focus is not a request to run every passive menu. The modal's own
    // transition restores admission; the next pointer/key action still flushes.
    if (event.type === "focusin" && cellModal?.open && cellCommand.ownsClosingDialog()) return;
    // Pointerdown and its resulting focusin may see the same publication.
    // Flush a pending or genuinely stale one; do not replay the full pass.
    if(f5SliceEnabled&&flushF5Display())return;
    if (!displayPending() && projectedActionKey === displayActionKey()) return;
    flushDisplay();
  };
  const displayPointer = (event: Event) => {
    if (event.type === "pointerdown") {
      const e = event as PointerEvent;
      if (e.button === 0 && e.target instanceof Element && e.target.closest("#pages")) {
        selectionPointer = true; cancelDisplay();
      }
    } else if (selectionPointer) {
      selectionPointer = false; projectDisplay();
    }
  };
  const beforeContext=()=>{if(f5SliceEnabled)flushF5Display();};
  if(f5SliceEnabled)doc.addEventListener("contextmenu",beforeContext,true);
  const legacyTableToolsOpening=(event:Event)=>{
    const root=event.target;
    if(legacyTableToolsDirty&&root instanceof HTMLDetailsElement&&root.id==="table-tools"&&root.open&&
      doc.defaultView?.getComputedStyle(root).display!=="none")flushDisplay();
  };
  doc.addEventListener("toggle",legacyTableToolsOpening,true);
  doc.addEventListener("pointerdown", displayPointer, true);
  for (const name of ["pointerup", "pointercancel", "blur"]) win.addEventListener(name, displayPointer, true);
  doc.addEventListener("pointerdown", beforeDisplayAction, true);
  doc.addEventListener("keydown", beforeDisplayAction, true);
  doc.addEventListener("focusin", beforeDisplayAction, true);
  win.addEventListener("click", click, true);
  win.addEventListener("keydown", key, true);
  doc.addEventListener("keydown", dialogKey);
  doc.addEventListener("compositionstart", start, true);
  doc.addEventListener("compositionend", end, true);
  const showLists = (event:Event) => {
    if ((event as CustomEvent).detail==='Outline') {
      try { sectionOutline.show(); } catch (error) { files.ui.error(error); }
    } else showFormat('paragraph',true);
  };
  doc.addEventListener("rhwp:paragraph-lists", showLists);
  const publishCellState = (event?: Event) => {
    if (editorChanged(event, "document", "selection", "format", "admission")) publishPassiveCell();
  };
  doc.addEventListener("rhwp:editor-state", publishCellState);
  doc.addEventListener("rhwp:editor-state", projectDisplay);
  // Copy can finish without changing public document/selection metadata. The
  // existing clipboard status is already the admission source; publish its
  // busy/completed transition to the same fresh projection, without polling.
  const clipboardDisplayObserver=new MutationObserver(() => { publishCellState(); projectDisplay(); });
  const clipboardStatus=doc.getElementById("clipboard-status");
  if(clipboardStatus&&!activeWorkset(doc))clipboardDisplayObserver.observe(clipboardStatus,{childList:true,characterData:true,subtree:true});
  const formatClosed = () => { if (!format.open) projectFormatTransition(); };
  const syncClosed = (event: Event) => {
    if (!(event.currentTarget as HTMLDialogElement).open) sync(event);
  };
  format.addEventListener("close", formatClosed);
  format.addEventListener("cancel", projectFormatTransition);
  for (const dialog of [doc.getElementById("search-dialog")!, doc.getElementById("format-copy-dialog")!]) {
    dialog.addEventListener("close", syncClosed);
    dialog.addEventListener("cancel", sync);
  }
  // Initial constructor runs before ui.ts finishes; refresh after bootstrap, not while FileLifecycle is in its TDZ.
  queueMicrotask(() => {
    if (!doc.getElementById("main-menu")) {
      const nav = doc.createElement("nav"); nav.id = "main-menu"; nav.setAttribute("aria-label", "상단 메뉴");
      doc.getElementById("toolbar")!.before(nav);
      for (const id of ["edit-menu", "view-menu", "format-menu", "style-menu", "table-menu"]) {
        const node = doc.getElementById(id); if (node) nav.append(node);
      }
    }
    if (!doc.getElementById("selection-font")) {
      const panel = doc.createElement("section"), title = doc.createElement("h2"), list = doc.createElement("dl");
      title.textContent = "선택 글자 서식";
      for (const [id, label] of [["selection-font", "공통 글꼴"], ["selection-font-size", "크기"]]) {
        const dt = doc.createElement("dt"), dd = doc.createElement("dd"); dt.textContent = label; dd.id = id; list.append(dt, dd);
      }
      panel.append(title, list); doc.querySelector("aside")!.prepend(panel);
    }
    const projectFont = () => {
      if (keepTypingFormatPresentation(editor)) return;
      let family = "조회 불가", size = "조회 불가";
      try { const state = readFormatPresentation(editor,"char"); family = state.fontFamily === undefined ? "혼합 / 조회 불가" : String(state.fontFamily); size = state.fontSize === undefined ? "혼합 / 조회 불가" : `${state.fontSize} pt`; } catch { /* Unsupported selection stays explicit. */ }
      doc.getElementById("selection-font")!.textContent = family;
      doc.getElementById("selection-font-size")!.textContent = size;
    };
    doc.body.classList.add("workspace-modern");
    mountWorkspaceUI(doc, focus, readUnavailable, () => ({name: files.filename, dirty: files.dirty}));
    toolboxView = mountToolboxView(doc, formatBlockedReason, focus);
    projectFont();
    tableInsert=mountTableInsert(doc,editor,{
      busy:()=>busy()||!!doc.querySelector('dialog[open]:not(#table-insert-dialog)'),
      execute:(command,target)=>executeSearch(command,target),
      error:message=>files.ui.error(message),
      changed:()=>{changed();doc.dispatchEvent(new CustomEvent("rhwp:reveal-selection"));},
    });
    insertMenuUI1 = mountInsertMenuUI1(doc,editor,{busy:unavailable,focus,changed,
      feedback:message=>files.ui.error(message),syncTextboxInsertion:shapes.syncInsertion});
    pageMenuUI1 = mountPageMenuUI1(doc,editor,{busy:unavailable,focus,fitPage:()=>void pageFit.show(),paper:()=>paper.show(),feedback:message=>files.ui.error(message),
      breakPage:target=>safe(()=>editor.execute({type:"page-break"},target)),
      breakColumn:target=>safe(()=>editor.execute({type:"column-break"},target)),
      breakColumnDefinition:target=>safe(()=>editor.execute({type:"column-definition-break"},target))});
    remainingShortcuts=mountRemainingShortcutUI(doc,editor,{blocked:unavailable,inFlight:busy,focus,changed,error:files.ui.error});
    const applyFormatCommand = (command: CatalogCommand, target: ReturnType<Interaction["capture"]>) => {
      editor.execute(lowerMenuCommand(editor, command, target.selection), target);
      changed();
    };
    quickFormat = mountQuickFormat(doc, editor, unavailable, applyFormatCommand, focus, formatBlockedReason, readUnavailable,
      f5SliceEnabled && qaQuickFormatDemandFlag(doc.defaultView?.location.href ?? ""));
    propertiesPanel = mountPropertiesPanel(doc, editor, unavailable, (props,target) => applyFormatCommand({type:"paragraph",props},target),focus,formatBlockedReason,()=>showFormat("paragraph",true),shapes.readSelected,(command,target)=>{editor.execute(command,target);changed();},shapes.showProperties);
    tableContext = mountTableContext(doc, editor, unavailable, (p, rect) => { editor.pointWithVisualCaret(p, rect); files.ui.change(false); }, focus, reason => files.ui.error(reason), objectEdits,{invoke:syncTable.invoke,formatInvoke:syncFormat.invoke});
    outlineNavigation = mountOutlineNavigation(doc, editor, {
      busy: unavailable,
      navigate: p => { editor.point(p); files.ui.change(false); doc.dispatchEvent(new CustomEvent("rhwp:reveal-selection")); },
      focus, error: reason => files.ui.error(reason),
    });
    mountModernWorkspace(doc, files, readUnavailable);
    queueMicrotask(()=>{toolbarOverflow=mountToolbarOverflow(doc);});
    documentNavigation=mountDocumentNavigation(doc,editor,{busy:unavailable,focus,changed:()=>files.ui.change(false),find:()=>openEditorSearch(editor)});
    emptyHint=mountEmptyParagraphHint(doc,editor,unavailable);
    if (activeWorkset(doc)) mountMobileEditTools(doc, editor, {
      busy: unavailable,
      fileActionAvailable: action => files.ui.standalone &&
        (action === "confirm-download" ? !files.busy && !!files.pending : !files.transitionBlockReason &&
          (files.canDownloadOriginal || editor.adapter.scope === "edit" && !editor.adapter.documentLocked)),
      error: error => files.ui.error(error),
      run: (action, target) => {
        switch (action) {
          case "undo": case "redo": case "copy": case "cut": case "paste":
            syncEdit.invoke(action, target); return;
          case "previous-cell": case "next-cell":
            syncTable.invoke(action === "previous-cell" ? "previous" : "next", target); return;
          case "cell-properties": cellCommand.open("properties", target); return;
          case "download-copy": void files.exportCopy(); return;
          case "confirm-download": doc.getElementById("download-confirm")?.click(); return;
          case "character": showFormat("char"); return;
          case "paragraph": showFormat("paragraph"); return;
          case "bold": safe(() => editor.execute(characterStyleCommand("bold"), target)); return;
          case "insert-table":
            if (unavailable()) throw Error("입력·저장·다른 대화상자를 마친 후 사용하세요.");
            tableInsert?.show(target); return;
          case "insert-picture": pictures.showInsert(); return;
        }
      },
    });
    selectionTools=mountSelectionTools(doc,editor,{busy:unavailable,focus,shapeTarget:()=>shapes.readSelected()?.target,touchClipboard:{state:syncEdit.liveState,invoke:syncEdit.invoke},execute:applyFormatCommand});
    lineGutter=mountLineSelectionGutter(doc,editor,{busy:unavailable,changed:()=>files.ui.change(false),focus,error:e=>files.ui.error(e)});
    removeExcludedMenuEntries(doc);
    if(!activeWorkset(doc))collectSupportedMenuCommands(doc);
    const searchCellMode = (row: SearchCommand) => row.cellDialog;
    const searchReasons=(rows?:SearchCommand[])=>editor.withViewQueries(owners=>{
        if(!rows){collectSupportedMenuCommands(doc);rows=searchCommands;}
        const formatRows = new Set(rows.filter(row => !row.cellDialog && !row.entrance && !row.insertion &&
          !row.unavailable && row.id !== "page-break" && row.id !== "column-break").map(row => row.id));
        let formats: ReturnType<typeof formatMenuState> | undefined;
        let formatSourceReady = false;
        const preparedRoots=new Set<Element>();
        const result=new Map<string,string>();
        for(const row of rows){let why=row.unavailable||"";
          try{
            if(busy())throw Error("입력·저장·클립보드 작업을 먼저 마치세요.");
            const cellMode = searchCellMode(row);
            if(cellMode)why=cellCommand.reason(cellMode);
            else if(row.entrance){
              const source=doc.querySelector<HTMLButtonElement>(row.entrance);
              if (!formatSourceReady && source?.closest("#format-menu")) {
                syncFormat();
                formatSourceReady = true;
              }
              if(activeWorkset(doc)&&source){const root=source.closest<HTMLDetailsElement>("#main-menu>details");
                if(root&&!preparedRoots.has(root)){preparedRoots.add(root);root.dispatchEvent(new Event("rhwp:menu-opening"));}}
              if(!source||source.disabled)why=source?.title||"현재 실행할 수 없는 명령입니다.";
            }
            else if(row.id==="page-break")why=pageBreakReason(editor.adapter,editor.selection);
            else if(row.id==="column-break")why=columnBreakReason(editor.adapter,editor.selection);
            else if(row.insertion==="textbox")why=textboxInsertReason(editor.adapter,editor.selection);
            else if(row.insertion==="table")assertTableInsertTarget(editor,editor.capture(),busy());
            else if(row.insertion==="picture"){if(editor.selection.kind!=="caret"||editor.selection.focus.kind!=="body")throw Error("그림은 본문 커서에서 넣으세요.");editor.adapter.assertEditable(editor.selection.focus);}
            else if(!why) {
              formats ??= formatMenuState(editor,busy(),undefined,undefined,owners,formatRows);
              why=formats.get(row.id)?.reason??"지원 명령을 조회할 수 없습니다.";
            }
          }catch(error){why=String(error).replace(/^Error: /,"");}result.set(row.id,why);
        }return result;
      });
    const invokeSearch=(row:SearchCommand,target:ReturnType<Interaction["capture"]>)=>{
        if(!sameFormatTarget(target,editor.capture()))throw Error("명령 대상 선택이 바뀌었습니다.");
        const cellMode = searchCellMode(row);
        if(cellMode){if(!cellCommand.open(cellMode,target))throw Error("현재 선택의 표/셀 속성을 열 수 없습니다.");}
        else if(row.entrance){const source=doc.querySelector<HTMLButtonElement>(row.entrance);source?.closest("#main-menu>details")?.dispatchEvent(new Event("rhwp:menu-opening"));if(!source||source.disabled)throw Error("현재 실행할 수 없는 명령입니다.");source.click();}
        else if(row.command){executeSearch(lowerMenuCommand(editor,row.command,target.selection),target);changed();}
        else if(row.dialog && row.dialog !== "cell")showFormat(row.dialog,row.groupTab===listGroup,row.groupTab===listGroup?"기본":row.groupTab??"기본");
        else if(row.insertion==="table")tableInsert!.show(target);
        else if(row.insertion==="picture")pictures.showInsert();
        else if(row.insertion==="textbox")(doc.getElementById("textbox-insert-open") as HTMLButtonElement).click();
      };
    commandSearch=mountCommandSearch(doc,editor,{
      busy,refresh:()=>{signature="";sync();},reasons:searchReasons,invoke:invokeSearch,
      direct(row, target) {
        const mode = searchCellMode(row);
        if (!mode) return false;
        if (!cellCommand.open(mode, target)) throw Error("현재 선택의 표/셀 속성을 열 수 없습니다.");
        return true;
      },
    });
    slashMenu=mountSlashMenu(doc,editor,{busy,focus,changed,refresh:()=>{signature="";sync();},reasons:searchReasons,invoke:invokeSearch});
    // All existing menu surfaces are mounted; remove reviewed exclusions before
    // the queued overflow layout captures their original nodes. No command change.
    removeExcludedMenuEntries(doc);
    homeToolbar=mountHomeToolbar(doc);
    compactToolbar=mountWorkspaceToolbarLayout(doc);
    // Project only after the existing bootstrap microtasks have attached the
    // status-page launcher, local-font/settings and shortcut-result sources,
    // and the toolbar has rehosted its original utility buttons. Early source
    // capture silently omitted late supported entries or exposed duplicates.
    queueMicrotask(()=>{studioMenus=mountStudioMenus(doc, unavailable, focus, syncTable.openCellDialog,{
      edit:syncEdit.liveState, table:syncTable.state, tablePressed:syncTable.pressed,
      paragraphDisplay:()=>readPassiveFormatPresentation(editor,"paragraph"),
      invokeEdit:syncEdit.invokeCurrent, invokeTable:syncTable.invoke,
    });if(activeWorkset(doc))initializeStaticToolbar(doc);});
    cellCommand.publish();
    sync();
  });
  if(activeWorkset(doc))queueMicrotask(()=>{
    const surfaces:[string,()=>void][]=[
      ["table-menu",()=>syncTable()],["format-menu",()=>syncFormat()],["edit-menu",()=>syncEdit()],
      ["picture-menu",()=>pictures.sync()],["picture-dialog",()=>pictures.sync()],
      ["shape-menu",()=>shapes.sync()],["shape-dialog",()=>shapes.sync()],
      ["number-manager",()=>numberManager.sync()],["search-dialog",()=>search.sync()],
      ["command-search",()=>commandSearch?.sync()],
      ["table-context-menu",()=>tableContext?.sync()],
      ["picture-context-menu",()=>pictureContext.sync()],
      ["shape-context-menu",()=>shapeContext.sync()],
      ["format-copy-dialog",()=>formatCopy.sync()],
      ["table-insert-dialog",()=>tableInsert?.sync()],
      ["page-menu",()=>pageMenuUI1?.sync()],
    ];
    for(const [id,update]of surfaces){const root=doc.getElementById(id);if(root)demandDisposers.push(subscribeWhileOpen(doc,root,update,!["table-menu","format-menu","edit-menu","command-search","table-context-menu"].includes(id)));}
  });
  bindings.set(doc, () => {
    demandDisposers.forEach(dispose=>dispose());studioMenus?.dispose();objectClipboard.dispose();
    remainingShortcuts?.dispose();documentInfo.dispose();paper.dispose();tableKeyDraft.dispose();tableObjectDraft.dispose();tableRangeSize.dispose();pasteChooser.dispose();doc.removeEventListener('rhwp:query-shortcut',queryShortcut);doc.removeEventListener('rhwp:shortcut-ui',shortcutUI);
    commandSearch?.dispose();slashMenu?.dispose();
    insertMenuUI1?.dispose();
    pageMenuUI1?.dispose();
    pageFit.dispose();
    input.removeEventListener("rhwp:format-copy", formatCopyKey);
    formatModalObserver.disconnect();
    guard.close();
    format.removeEventListener("close", closeFormatGuard);
    format.removeEventListener("keydown", formatKeyDown);
    disposeFormatConfirmFocus();
    disposeFormatCancelFocus();
    doc.removeEventListener("rhwp:fonts-updated", fontsChanged);
    doc.fonts?.removeEventListener("loading", fontsChanged);
    doc.fonts?.removeEventListener("loadingdone", fontsChanged);
    doc.fonts?.removeEventListener("loadingerror", fontsChanged);
    searchRoot.removeEventListener("click", guardSearch, true);
    searchRoot.removeEventListener("keydown", guardSearch, true);
    search.dispose();
    win.removeEventListener("click", click, true);
    win.removeEventListener("keydown", key, true);
    doc.removeEventListener("keydown", dialogKey);
    doc.removeEventListener("compositionstart", start, true);
    doc.removeEventListener("compositionend", end, true);
    doc.removeEventListener("rhwp:paragraph-lists", showLists);
    numberManager.dispose();
    sectionOutline.dispose();
    doc.removeEventListener("rhwp:picture-insert", showPictureInsert);
    doc.removeEventListener('rhwp:cell-block-format',blockFormat);
    cancelDisplay();
    if(f5SliceEnabled){f5Render.clear();doc.removeEventListener("contextmenu",beforeContext,true);}
    doc.removeEventListener("toggle",legacyTableToolsOpening,true);
    doc.removeEventListener("pointerdown", displayPointer, true);
    for (const name of ["pointerup", "pointercancel", "blur"]) win.removeEventListener(name, displayPointer, true);
    doc.removeEventListener("pointerdown", beforeDisplayAction, true);
    doc.removeEventListener("keydown", beforeDisplayAction, true);
    doc.removeEventListener("focusin", beforeDisplayAction, true);
    clipboardDisplayObserver.disconnect();
    doc.removeEventListener("rhwp:editor-state", publishCellState);
    doc.removeEventListener("rhwp:editor-state", projectDisplay);
    cellCommand.dispose();
    format.removeEventListener("close", formatClosed);
    format.removeEventListener("cancel", projectFormatTransition);
    for (const dialog of [doc.getElementById("search-dialog")!, doc.getElementById("format-copy-dialog")!]) {
      dialog.removeEventListener("close", syncClosed);
      dialog.removeEventListener("cancel", sync);
    }
    doc.removeEventListener('onedit:print-state',syncPrint);
    printDisposed = true; printObserver.disconnect(); nativePrint.dispose();
    for(const dialog of propertyDialogs)dialog.removeEventListener("close",restoreObjectHandles);
    shapes.dispose();
    styleManager.dispose();
    syncFormat.dispose();
    toolbarOverflow?.dispose();compactToolbar?.dispose();homeToolbar?.dispose();
    syncEdit.dispose();
    tableContext?.dispose();
    pictureContext.dispose();
    shapeContext.dispose();
    toolboxView?.dispose();
    quickFormat?.dispose();
    emptyHint?.dispose();selectionTools?.dispose();lineGutter?.dispose();documentNavigation?.dispose();propertiesPanel?.dispose();
    tableInsert?.dispose();
    outlineNavigation?.dispose();
    syncTable.dispose();
    objectHandles.dispose();
    input.removeEventListener("rhwp:list-level", levelShortcut);
    roots.forEach((r) => r.remove());
  });
}
