import {withoutInvalidThumbnail, normalizeLocalWmf, partialLocalView} from "./clipboard-section-zip.js";
import {openLimits} from "./hwpx-open-boundary.js";
import {OpenWork} from "./open-work.js";
import { documentFilename, hwpxName } from "./document-filename.js";
export { hwpxName } from "./document-filename.js";
import type { FormatKind, FormatState } from "./formatting.js";
import {freezeDiagnosticFor,recordDiagnosticCommand} from './diagnostics/runtime.js';
import { composeDocumentPlan, applyDocumentPlan } from "./markdown-compose.js";
import type { MarkdownPlan } from "./markdown-import.js";
import { initializeBlankDocument } from './blank-document-defaults.js';
import { assertSafeHwpxEntryNames } from "./hwpx-open-boundary.js";
import { inspect } from "./inspection.js";
import { checkedExternalSibling, inspectionModule, isCheckedExternalSibling, siblingDocument, localHwp, largeDesktopHwpx } from "./core-runtime.js";
import { DownloadReceipt, type Download } from "./download-receipt.js";
import { RhwpAdapter, UnsupportedTableOwner } from "./adapter.js";
import { controlRequiresReadOnly } from "./core-model-reads.js";
import { finishResponsiveWork } from "./responsive-work.js";
import { exportDocumentHwpx, verifyReopenedDocument } from "./adapter-save.js";
import { captureDocumentVersion } from "./document-version.js";
import { projectSemanticParts } from "./adapter-semantic.js";
import { Interaction } from "./interaction.js";
import { readTextboxCaret } from "./textbox-caret.js";
import { start } from "./model.js";
import { replaceEditorDocument } from "./editor-document-replacement.js";
import { connectFileMenu } from "./file-menu-adapter.js";

type SavedFile = Pick<File, "name" | "size" | "arrayBuffer">;

// The personal Host transfers an independently authorized handle through
// adoptHostOpen. A host room can never request desktop owner privileges.
type OpenSource =
  | {kind: "collection"; inputs: File[]}
  | {kind: "local"}
  | {kind: "recovery"; adopted: () => void}
  | {kind: "link-room"; owner: boolean}
  | {kind: "host-room"; signal?: AbortSignal};

type TransitionOptions = {
  beforeDecision?: () => Promise<void>;
  beforeDeferredSave?: () => void;
  onError?: (error: unknown) => void;
  source?: OpenSource;
};

// Local files are validated asynchronously before adoption. Only a detached
// Host handle carries an admission callback; a blank may run Markdown commands.
type Replacement =
  | {kind: "blank"; prepareCommands?: () => void}
  | {kind: "generated"; bytes: Uint8Array}
  | {kind: "host"; prepared: RhwpAdapter["doc"]; admit: (next: RhwpAdapter) => void};

type Adoption = {
  name: string;
  unsaved: boolean;
  prepareCommands?: () => void;
  originalBytes?: Uint8Array;
};

function checkOpenSize(file: SavedFile, source: OpenSource, standalone: boolean, size: number) {
  if (!Number.isSafeInteger(size) || size <= 0) throw Error("파일 크기를 확인할 수 없습니다.");
  if (size <= openLimits.standardBytes) return;
  if (source.kind === 'recovery' || !standalone || typeof window === "undefined" || window.parent !== window || !/\.hwpx$/i.test(file.name))
    throw Error("30 MB를 넘는 파일입니다. 현재 문서는 그대로 유지했습니다.");
  if (size > openLimits.desktopBytes)
    throw Error("64 MiB를 넘는 HWPX입니다. 현재 문서는 그대로 유지했습니다.");
}

export type UnsavedChoice = "save" | "keep" | "continue" | "cancel";
const trackedChangesRestriction = "변경 추적 이력이 있는 문서입니다. HWPX 사본 다운로드로 원본을 받을 수 있습니다";
const trackedSaveRestriction = "변경 추적 이력이 있는 문서는 편집·저장할 수 없습니다. HWPX 사본 다운로드로 원본을 받아 주세요.";
type UI = {
  standalone: boolean;
  localWorkspace?: boolean;
  confirm: (message: string) => boolean;
  chooseUnsaved?: (message: string) => Promise<UnsavedChoice>;
  keepWorkingCopy?: () => Promise<boolean>;
  deferAutomaticCheckpoint?: () => (() => void) | undefined;
  prepareDiscard?: () => () => void;
  prompt: (message: string, name: string) => string | null;
  copyDownloaded?: () => void;
  download: (bytes: Uint8Array, name: string, requestId: string) => void;
  prepareDisplay?: (candidate: RhwpAdapter, localOpen: boolean) => void;
  loadOpenFonts?: (candidate: RhwpAdapter, work:OpenWork, hostJoin?:boolean) => Promise<void>;
  tableDragLayout: (page:HTMLElement) => string | undefined;
  clickTableScope?: (page:HTMLElement,at:Pick<PointerEvent,"clientX"|"clientY">,run:()=>void)=>void;
  paintedCellFormats?: () => Readonly<Partial<Record<FormatKind, FormatState>>> | undefined;
  change: (replaced: boolean, changedCellClose?: () => void, committedCellApply?:boolean, dormantTableTools?:()=>boolean) => void;
  error: (error: unknown) => void;
};
/** Standalone file metadata only. Core and the existing History own all content. */
export class FileLifecycle {
  onRoomOpen?: (id:string,bytes?:Uint8Array) => void;
  private displayName = "새 문서.hwpx";
  get filename(){return this.displayName}
  set filename(name:string){this.displayName=documentFilename(name)||"새 문서.hwpx"}
  busy = false;
  saving = false;
  private sequence = 0;
  private receipt?: DownloadReceipt;
  private verifiedFile?: { documentId: string; revision: number; contentRevision: number };
  private restrictedOriginal: { documentId: string; bytes: Uint8Array } | null = null;
  private continuation: {
    requestId: string;
    documentId: string;
    revision: number;
    action: () => boolean | Promise<boolean>;
  } | null = null;
  private localOpenPaint = false;
  get publishingLocalOpen() { return this.localOpenPaint; }
  notice = "";
  constructor(
    readonly adapter: RhwpAdapter,
    readonly editor: Interaction,
    readonly ui: UI,
  ) {
    connectFileMenu(this);
  }
  // Opening a textbox changes the saved editing location, not document content.
  // Keep it out of the content undo stack and guard late download confirmations.
  private locationChange?: object;
  private downloadLocation?: object;
  enteredTextbox() {
    if (this.ui.standalone && this.adapter.scope === "edit") this.locationChange = {};
  }
  get locationChangedAfterDownload() {
    return !!this.locationChange && this.locationChange !== this.downloadLocation;
  }
  private comparedSave?:{documentId:string;revision:number};
  setHostMatch(matched:boolean){
    const {documentId,revision}=this.adapter;
    this.comparedSave=matched?{documentId,revision}:undefined;
  }
  get matchesSaved(){
    const {documentId,revision,transientEdit}=this.adapter;
    return !this.ui.standalone && !transientEdit && this.comparedSave?.documentId===documentId && this.comparedSave.revision===revision;
  }
  get dirty() {
    if (this.locationChange) return true;
    const { documentId, savedRevision, revision } = this.adapter;
    if (!this.ui.standalone) return revision !== savedRevision;
    const verified = this.verifiedFile;
    const savedContent = verified?.documentId === documentId && verified.revision === savedRevision
      ? verified.contentRevision : savedRevision;
    return this.editor.history.contentRevision !== savedContent;
  }
  get pending(): Download | null {
    return this.receipt?.pending ?? null;
  }
  /** The pending file may represent the content just restored with Undo. */
  get pendingMatchesContent() {
    return !this.locationChangedAfterDownload &&
      !!this.receipt?.matchesContent(this.adapter.documentId, this.editor.history.contentRevision);
  }
  state() {
    return {
      filename: this.filename,
      busy: this.busy,
      saving: this.saving,
      dirty: this.dirty,
      ...(this.matchesSaved?{matchesSaved:true}:{}),
      pending: this.pending,
      request: this.receipt?.snapshot() ?? null,
      notice: this.notice,
      transition: this.continuation
        ? {
            requestId: this.continuation.requestId,
            documentId: this.continuation.documentId,
            revision: this.continuation.revision,
          }
        : null,
    };
  }
  private reportError(error: unknown) {
    try {
      this.ui.error(error);
    } catch (reportError) {
      // A broken error display must not interrupt rollback or busy cleanup.
      console.error(error, reportError);
    }
  }
  private async run(action: () => boolean | Promise<boolean>, onError?: (error: unknown) => void) {
    if (this.adapter.transientEdit) {
      this.reportError(Error("한글 조합을 확정하거나 취소한 뒤 파일 작업을 진행하세요."));
      return false;
    }
    if (this.busy) return false;
    this.busy = true;
    try {
      this.ui.change(false);
      return await action();
    } catch (error) {
      if (onError) onError(error);
      else this.reportError(error);
      return false;
    } finally {
      this.busy = false;
      try {
        this.ui.change(false);
      } catch (error) {
        // This notification is after the action's commit/rollback boundary.
        this.reportError(error);
      }
    }
  }
  private transition(
    message: string,
    action: () => boolean | Promise<boolean>,
    options: TransitionOptions = {},
  ) {
    const {beforeDecision, beforeDeferredSave, onError, source} = options;
    return this.run(async () => {
      if (this.editor.liveText) throw Error("공동편집은 한 문서에 고정됩니다.");
      if ((!this.ui.standalone && source?.kind !== "host-room") || this.continuation) return false;
      await beforeDecision?.();
      if (this.dirty) {
        const { documentId, revision, current } = captureDocumentVersion(this.adapter);
        const choice = this.ui.chooseUnsaved
          ? await this.ui.chooseUnsaved(message)
          : this.ui.confirm(message)
            ? "continue"
            : "cancel";
        if (!current())
          throw Error(
            "경고를 여는 동안 문서가 변경되었습니다. 다시 선택하세요.",
          );
        if (choice === "cancel") return false;
        if (choice === "save") {
          if (!await this.prepareSave(false) || !this.pending) return false;
          beforeDeferredSave?.();
          this.continuation = {
            requestId: this.pending.requestId,
            documentId,
            revision,
            action,
          };
          this.notice +=
            " · 저장 파일 확인이 완료되면 요청한 문서 전환/닫기를 계속합니다. 취소하면 현재 문서를 유지합니다.";
          this.ui.change(false);
          return false; // A download request is not a committed replacement.
        }
        if (choice === "keep") {
          if (!await this.ui.keepWorkingCopy?.()) return false;
          return current() ? action() : false;
        }
        if (choice !== "continue") return false;
        const discard = this.ui.prepareDiscard?.();
        const replaced = await action();
        if (replaced) discard?.();
        return replaced;
      }
      return action();
    }, onError);
  }
  private classifyReplacement(next: RhwpAdapter, work?:OpenWork) {
    const info = next.call("getDocumentInfo");
    if (info.hwpxUnreadableSection) {
      next.viewerOnlyReason = `${info.hwpxUnreadableSection}번 구역을 읽지 못했습니다. 읽을 수 있는 내용만 표시합니다`;
      next.scope = "readonly";
      return;
    }
    if (info.hwpxHasTrackedChanges === true) {
      next.viewerOnlyReason = trackedChangesRestriction;
      next.scope = "readonly";
      return;
    }
    const controls = next.readModel("getControls");
    work?.charge(controls.length * 1024);
    next.documentLocked = controlRequiresReadOnly(controls);
    next.scope = next.documentLocked ? "readonly" : "edit";
  }
  private enterViewerOnly(next: RhwpAdapter, error: unknown) {
    if (!(error instanceof UnsupportedTableOwner)) throw error;
    next.viewerOnlyReason = error.message;
    next.scope = "readonly";
  }
  private validateReplacement(next: RhwpAdapter, admit?: (next: RhwpAdapter)=>void) {
    this.classifyReplacement(next);
    try {
      next.semantic();
    } catch (error) {
      this.enterViewerOnly(next, error);
      next.semantic();
    }
    admit?.(next);
    if (!next.viewerOnlyReason) next.rect(start());
  }
  private async validateLocalReplacement(next: RhwpAdapter, work:OpenWork) {
    this.classifyReplacement(next, work);
    try {
      await finishResponsiveWork(projectSemanticParts.call(next, "validate-open", work));
    } catch (error) {
      this.enterViewerOnly(next, error);
      await finishResponsiveWork(projectSemanticParts.call(next, "validate-open", work));
    }
    if (!next.viewerOnlyReason) next.rect(start());
  }
  private replace(name: string, source: Replacement) {
    const doc = source.kind === "host"
      ? source.prepared
      : siblingDocument(this.adapter.doc, source.kind === "generated" ? source.bytes : undefined);
    const prepareCommands = source.kind === "blank" ? source.prepareCommands : undefined;
    const next = RhwpAdapter.takeDetachedDocument(doc);
    try {
      if (source.kind === "blank")
        initializeBlankDocument(next, prepareCommands ? "markdown" : "document");
      this.ui.prepareDisplay?.(next, false);
      this.validateReplacement(next, source.kind === "host" ? source.admit : undefined);
      for (let page = 0; page < next.pageCount; page++) {
        next.readLayout("getPageInfo", page);
        doc.renderPageSvg(page);
      }
    } catch (error) {
      doc.free();
      throw error;
    }
    // The replacement transaction owns the handle from this point on, even
    // when installing the new editor or publishing its first frame fails.
    this.adoptCandidate(next, {name, unsaved: source.kind === "generated" || !!prepareCommands, prepareCommands});
  }
  private adoptCandidate(next: RhwpAdapter, {name, unsaved, prepareCommands, originalBytes}: Adoption) {
    const localOpen = originalBytes !== undefined;
    const files = {
      locationChange: this.locationChange,
      filename: this.filename,
      receipt: this.receipt,
      restrictedOriginal: this.restrictedOriginal,
      notice: this.notice,
      continuation: this.continuation,
    };
    this.localOpenPaint = localOpen;
    try {
      replaceEditorDocument(this.editor, next, {
        unsaved,
        initialize: () => {
          this.locationChange = undefined;
          this.filename = name;
          this.receipt = undefined;
          this.restrictedOriginal = originalBytes?.[0] === 0x50 && originalBytes[1] === 0x4b &&
            this.ui.standalone && next.viewerOnlyReason
            ? { documentId: next.documentId, bytes: originalBytes }
            : null;
          this.continuation = null;
          this.notice = next.viewerOnlyReason
            ? `읽기 전용 표시 · ${next.viewerOnlyReason} · 편집/저장 미지원, 원본 파일 보존`
            : next.doc.macroPreservationProof?.().startsWith("opaque:")
              ? "매크로 실행 차단 · 저장할 때 원본 매크로를 유지합니다."
              : "";
          prepareCommands?.();
          this.ui.change(true);
        },
        restore: () => {
          this.localOpenPaint = false;
          Object.assign(this, files);
          try { this.ui.change(true); }
          catch (error) { this.reportError(error); }
        },
        committed: () => files.receipt?.supersede(),
        cleanupError: error => this.reportError(error),
      });
      this.onRoomOpen?.(this.adapter.documentId,originalBytes);
    } finally {
      this.localOpenPaint = false;
    }
  }
  /** Internal AI integration: request policy/digest/current state were checked
   * by the opt-in bridge. Existing replacement owns the old document rollback. */
  adoptPreparedAI(bytes: Uint8Array, fileName = "새 문서.hwpx") {
    if ((this.ui.standalone && !this.ui.localWorkspace) || this.busy || this.continuation || this.adapter.transientEdit ||
        this.adapter.scope !== "edit" || this.adapter.documentLocked)
      throw Error("연결된 편집기에서 준비된 문서를 적용할 수 없습니다.");
    this.replace(fileName, {kind: "generated", bytes});
  }
  /** Checked host open transfers only the detached, admitted model. */
  adoptHostOpen(prepared: RhwpAdapter["doc"], format: 'hwp'|'hwpx', scope: 'edit'|'readonly', fileName?: string) {
    if (!isCheckedExternalSibling(this.adapter.doc, prepared)) {
      // This call consumes a transferred detached handle even on admission failure.
      if (prepared !== this.adapter.doc) prepared.free();
      throw Error("문서 검사 경로를 확인할 수 없습니다.");
    }
    if ((this.ui.standalone && !this.ui.localWorkspace) || this.busy || this.continuation || this.adapter.transientEdit || this.dirty) {
      prepared.free();
      throw Error("현재 작업본은 교체할 수 없습니다.");
    }
    this.replace(fileName ?? "연결 문서." + format, {kind: "host", prepared, admit: next => {
      // A checked 1,091-block report can reopen at 170 pages. Bound root
      // rendering independently of the native HWPX archive and XML budgets.
      const maxPages = format === "hwpx" ? 192 : 100;
      if (next.pageCount > maxPages) throw Error("연결 문서의 페이지 한도를 넘었습니다.");
      if (scope === "readonly") {
        next.scope = "readonly";
        next.viewerOnlyReason ??= "연결된 서비스에서 읽기 전용으로 열었습니다";
      } else {
        if (next.scope !== "edit" || next.documentLocked)
          throw Error("이 문서는 읽기 전용으로만 열 수 있습니다.");
        next.exportChecked();
      }
    }});
  }

  private get originalSaveRestriction() {
    return this.adapter.viewerOnlyReason === trackedChangesRestriction
      ? trackedSaveRestriction
      : "원본을 보존하기 위해 읽기 전용 문서는 저장할 수 없습니다. HWPX 사본을 내려받으세요.";
  }

  private emptyDocument(message: string) {
    return this.transition(message, () => {
      this.replace("새 문서.hwpx", {kind: "blank"});
      return true;
    });
  }
  newDocument() {
    return this.emptyDocument(
      "저장하지 않은 변경을 닫고 새 문서를 여시겠습니까?",
    );
  }
  closeDocument() {
    return this.emptyDocument(
      "저장하지 않은 변경을 버리고 현재 문서를 닫으시겠습니까?",
    );
  }
  open(file: SavedFile) {
    return this.openLocal(file, {kind: "local"});
  }
  openCollection(inputs: File[]) {
    if (!this.ui.standalone || window !== window.parent || this.editor.liveText)
      return Promise.resolve(false);
    return this.openLocal({name:"취합본.hwpx"}, {kind:"collection", inputs:inputs.slice()});
  }
  openRecovery(name: string, bytes: Uint8Array, adopted: () => void) {
    let filename = "복구한 문서.hwpx";
    try {
      const base = hwpxName(name).slice(0, -5);
      filename = hwpxName(base.endsWith(" (복구)") ? base : base + " (복구)");
    } catch { /* The recovery file can still be opened under the default name. */ }
    return this.openLocal(new File([new Uint8Array(bytes)], filename), {kind: "recovery", adopted});
  }
  openAdmittedRoom(file: SavedFile, signal?: AbortSignal) {
    if (window === window.parent || location.pathname !== '/ai/live/' || this.dirty || this.editor.liveText)
      throw Error('공동 문서 입장 거절');
    return this.openLocal(file, {kind: "host-room", signal});
  }
  openShared(file: SavedFile, owner=false) {
    if (!this.ui.standalone || window !== window.parent || this.dirty || this.editor.liveText)
      throw Error("현재 문서는 유지했습니다. 새 창에서 공동편집 링크를 여세요.");
    return this.openLocal(file, {kind: "link-room", owner});
  }
  private openLocal(file: SavedFile | {name:string}, source: OpenSource) {
    const hostJoin = source.kind === "host-room";
    const collection = source.kind === "collection";
    let reflowPage: number | undefined;
    const local = (collection || source.kind === "local") && typeof document !== "undefined"
      ? new AbortController() : undefined;
    const signal = hostJoin ? source.signal : local?.signal;
    const recovered = source.kind === "recovery" ? source.adopted : undefined;
    const shared = hostJoin || source.kind === "link-room";
    const desktopOwner = !shared || (source.kind === "link-room" && source.owner);
    let bytes: Uint8Array;
    let candidate: RhwpAdapter | undefined;
    let caret: Awaited<ReturnType<typeof readTextboxCaret>>;
    // A detached handle can be consumed once, either by cancellation or by
    // replaceEditorDocument, which owns it even if initialization rolls back.
    const take = () => {
      const next = candidate;
      candidate = undefined;
      return next;
    };
    const release = () => { take()?.doc.free(); };
    const inspectCandidate = async () => {
      const version = captureDocumentVersion(this.adapter);
      const current = () => !signal?.aborted && version.current();
      const work = new OpenWork(current, signal);
      const module = typeof document === "undefined" ? undefined : inspectionModule(this.adapter.doc);
      if (typeof document !== "undefined" && !module)
        throw Error("검증된 문서 검사 모듈이 없습니다.");
      if (!bytes) {
        if (source.kind === "collection") {
          const {appendCheckedHwpx} = await import("./append-checked-hwpx.js");
          const merged = await appendCheckedHwpx({
            openExternalDocument: (data, format) => {
              work.charge(0);
              return checkedExternalSibling(this.adapter.doc, data, format);
            },
          }, source.inputs);
          bytes = merged.bytes;
          reflowPage = merged.warnings[0]?.firstPage;
        } else {
          if (!("size" in file)) throw Error("파일을 확인할 수 없습니다.");
          checkOpenSize(file, source, this.ui.standalone, file.size);
          bytes = new Uint8Array(await work.read(file));
          checkOpenSize(file, source, this.ui.standalone, bytes.length);
        }
        if (!current())
          throw Error("파일을 읽는 동안 현재 문서가 변경되었습니다. 다시 열기를 선택하세요.");
        work.charge(0);
        assertSafeHwpxEntryNames(bytes);
      }
      // A repair is confined to a detached local display copy. All attempts
      // pass the same native gate. Keep the original for read-only downloads.
      const localCopy = this.ui.standalone && source.kind === "local";
      let partial: number | undefined;
      let doc;
      if (shared || bytes.length > openLimits.standardBytes || (bytes[0]===0x50&&bytes[1]===0x4b)) {
        let copy = bytes;
        let masks = false, thumbnail = false;
        for (;;) {
          work.charge(0);
          try {
            // The worker has no authority to create a live handle. Only the
            // original binding can adopt bytes after the bounded preflight.
            if (module) await inspect({kind:"hwpx",module,bytes:copy,owner:desktopOwner},work);
            doc = largeDesktopHwpx(this.adapter.doc, copy, desktopOwner);
            break;
          } catch (error) {
            if (!localCopy || !(error instanceof Error)) throw error;
            work.charge(0);
            if (!masks && (error.cause==="OPEN_INVALID_IMAGE" || error.cause==="OPEN_UNSUPPORTED_CONTENT")) {
              masks = true;
              const normalized = await work.wait(normalizeLocalWmf(copy,work).catch(() => copy));
              if (!current()) throw error;
              if (normalized !== copy) { copy=normalized; continue; }
            }
            if (!thumbnail && error.cause==="OPEN_INVALID_IMAGE") {
              thumbnail = true;
              copy = await work.wait(withoutInvalidThumbnail(copy,work).catch(() => { throw error; }));
            } else if (!partial && error.cause==="OPEN_INVALID_XML") {
              const view = await work.wait(partialLocalView(copy,work).catch(() => { throw error; }));
              copy = view.display;
              partial = view.section;
            } else throw error;
            if (!current()) throw error;
          }
        }
      } else {
        if (module) await inspect({kind:"hwp",module,bytes,owner:desktopOwner},work);
        doc = localHwp(this.adapter.doc, bytes);
      }
      candidate = RhwpAdapter.takeDetachedDocument(doc);
      // Page metadata and DOM surfaces, independent of visible SVG caching.
      work.charge(candidate.pageCount * 8192);
      await this.ui.loadOpenFonts?.(candidate,work,hostJoin);
      if (!current())
        throw Error("글꼴을 준비하는 동안 현재 문서가 변경되었습니다. 다시 열기를 선택하세요.");
      work.charge(0);
      this.ui.prepareDisplay?.(candidate, true);
      // Reject malformed structure before asking about the old document.
      await this.validateLocalReplacement(candidate,work);
      if (partial) {
        candidate.scope = "readonly";
        candidate.viewerOnlyReason = `${partial}번 구역을 읽지 못했습니다. 읽을 수 있는 내용만 표시합니다`;
      } else if (this.ui.standalone) caret = await readTextboxCaret(candidate, bytes, work);
      work.charge(0);
      if (recovered && candidate.scope !== "edit")
        throw Error("이 복구본을 편집 가능한 문서로 열 수 없습니다.");
      if (!current())
        throw Error("문서를 검사하는 동안 현재 문서가 변경되었습니다. 다시 열기를 선택하세요.");
    };
    // Escape belongs to the open only during inspection. Save prompts and
    // deferred continuations keep their own keyboard and cancellation policy.
    const prepare = async () => {
      if (!local) return inspectCandidate();
      const cancel = (e:KeyboardEvent) => {
        if (e.key !== "Escape" || e.isComposing || document.querySelector("dialog[open]")) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        local.abort();
      };
      document.addEventListener("keydown",cancel,true);
      try { await inspectCandidate(); }
      finally { document.removeEventListener("keydown",cancel,true); }
    };
    return this.transition(
      collection ? "현재 변경을 닫고 합친 문서를 여시겠습니까?" : "현재 변경을 닫고 선택한 문서를 여시겠습니까?",
      async () => {
        try {
          if (!candidate) await prepare();
          if (signal?.aborted) return false;
          const next = take()!;
          const initial = caret;
          this.adoptCandidate(next, {
            name: file.name, unsaved: !!recovered || collection, originalBytes: bytes,
            prepareCommands: initial ? () => this.editor.point(initial) : undefined,
          });
          if (reflowPage) this.notice += " " + reflowPage + "쪽부터 배치가 달라졌습니다. 저장 전에 확인해 주세요.";
          recordDiagnosticCommand("open", "ok");
          recovered?.();
          return true;
        } finally {
          release();
        }
      },
      {
        source, beforeDecision: prepare,
        // A deferred download confirmation may stay pending indefinitely.
        // Keep only the imported bytes after handing off to that continuation.
        beforeDeferredSave: release,
        onError: error => {
          if (local?.signal.aborted) return;
          freezeDiagnosticFor(error, "LOAD_FAILED", "file-open", "open");
          this.reportError(error);
        },
      },
    ).finally(release);
  }
  /** Local generated-file adoption. Reuses the atomic open/History rollback path;
   * never changes the old file's target; dirty replacement uses the same explicit
   * save/continue/cancel transition as ordinary Open. */
  openGenerated(bytes: Uint8Array, expected: {documentId:string;expectedRevision:number}) {
    const validate=()=>{
      if (!this.ui.standalone || this.adapter.scope !== "edit") throw Error("새 문서는 편집 가능한 독립 창에서 여세요.");
      if (this.adapter.documentId !== expected.documentId || this.adapter.revision !== expected.expectedRevision) throw Error("생성 중 문서가 변경되었습니다. 다시 가져오세요.");
      if (!(bytes instanceof Uint8Array) || bytes.length > openLimits.standardBytes) throw Error("유효한 HWPX 크기가 아닙니다.");
      assertSafeHwpxEntryNames(bytes);
    };
    return this.transition("현재 문서의 변경을 저장하고 Markdown 문서를 여시겠습니까?", () => {
      validate();
      this.replace("새 문서.hwpx", {kind: "generated", bytes});
      return true;
    }, {beforeDecision: async () => validate()});
  }
  /** @internal Markdown command import retains one real Undo entry on the
   * newly opened blank. Existing unsaved-file choice/replacement rollback owns
   * original files, History, selection and pending Save tokens throughout. */
  openMarkdownCommands(
    plan: MarkdownPlan,
    expected: {documentId: string; expectedRevision: number},
    adopted: () => void,
    onError: (error: unknown) => void,
  ) {
    const draft = structuredClone(plan);
    const identity = {...expected};
    const validate = () => {
      if (!this.ui.standalone || this.adapter.scope !== "edit") throw Error("편집 가능한 독립 창에서 가져오세요.");
      if (this.adapter.documentId !== identity.documentId || this.adapter.revision !== identity.expectedRevision)
        throw Error("마크다운을 준비하는 동안 문서가 변경되었습니다. 다시 가져오세요.");
    };
    return this.transition("현재 문서의 변경을 저장하고 Markdown 문서를 여시겠습니까?", () => {
      validate();
      this.replace("새 문서.hwpx", {
        kind: "blank", prepareCommands: () => applyDocumentPlan(this.editor, draft),
      });
      adopted();
      return true;
    }, {
      onError,
      beforeDecision: async () => {
        validate();
        // Both preflight and the live Undo entry use the same approved plan.
        const checked = composeDocumentPlan(this.editor, draft);
        assertSafeHwpxEntryNames(checked.bytes);
        validate();
      },
    });
  }
  get transitionBlockReason() {
    if (this.busy) return "BUSY";
    return this.continuation ? "AWAITING_TRANSITION_SAVE" : null;
  }

  get saveBlockReason() {
    return this.canDownloadOriginal ? "READONLY" : this.transitionBlockReason;
  }

  save(as = false) {
    const reason = this.saveBlockReason;
    if (reason) {
      if (reason === "READONLY" && !this.busy) this.reportError(Error(this.originalSaveRestriction));
      return Promise.resolve(false);
    }
    if (!as && !this.ui.standalone && typeof document !== "undefined" && document.querySelector('meta[name="onedit-host-save"][content="request-v1"]')) {
      // A request is not a save receipt. Never fall back to a local download.
      document.dispatchEvent(new Event('onedit:host-save'));
      return Promise.resolve(false);
    }
    // Embedded rooms export through the host's authenticated server path.
    // A missing save listener must never fall back to a direct shared/save.
    if (!this.ui.standalone && this.editor.liveText) return Promise.resolve(false);
    return this.run(() => this.prepareSave(as));
  }
  get canDownloadOriginal() {
    return this.ui.standalone && this.restrictedOriginal?.documentId === this.adapter.documentId;
  }
  get canDownloadCopy() {
    if (this.canDownloadOriginal) return true;
    return this.ui.standalone && !!this.receipt?.canRetryDownload(this.adapter.documentId);
  }
  private suggestedHwpxName() {
    try { return hwpxName(this.filename); }
    catch { return "새 문서.hwpx"; }
  }
  exportCopy() {
    if (!this.ui.standalone || this.continuation) return Promise.resolve(false);
    return this.run(async () => {
      const {documentId, current} = captureDocumentVersion(this.adapter);
      const name = this.suggestedHwpxName();
      const original = this.restrictedOriginal;
      const bytes = original?.documentId === documentId
        ? original.bytes : (await exportDocumentHwpx(this.adapter, current, this.ui.standalone ? this.editor.selection?.focus : undefined)).bytes;
      if (!current()) throw Error("문서가 바뀌었습니다. 사본을 다시 내려받으세요.");
      this.ui.download(bytes, name, `${documentId}:copy:${++this.sequence}`);
      this.ui.copyDownloaded?.();
      return true;
    });
  }
  downloadCopy() {
    if (!this.ui.standalone || this.continuation) return Promise.resolve(false);
    return this.run(() => {
      if (this.restrictedOriginal?.documentId === this.adapter.documentId) {
        const name = hwpxName(this.filename);
        this.ui.download(this.restrictedOriginal.bytes, name, `${this.adapter.documentId}:original:${++this.sequence}`);
        this.notice = "원본과 같은 파일을 사본으로 내려받았습니다.";
        return true;
      }
      return this.prepareSave(false);
    });
  }
  private async prepareSave(as: boolean) {
    const live=this.editor.liveText;
    const at=live?.allowExport();
    if (this.canDownloadOriginal)
      throw Error(this.originalSaveRestriction);
    if (as && !this.ui.standalone) return false;
    // Host downloads are transient. Only a standalone chooser can provide
    // a receipt, and a new attempt invalidates the previous chooser.
    this.receipt?.supersede();
    const receipt = new DownloadReceipt(this.adapter, ++this.sequence, this.filename, as);
    this.receipt = this.ui.standalone ? receipt : undefined;
    this.saving = true;
    // Don't merge subsequent typing into the snapshot being exported. A
    // delayed confirmation must still identify this exact Undo destination.
    this.editor.history.endTypingRun();
    const contentRevision = this.editor.history.contentRevision;
    const version = captureDocumentVersion(this.adapter);
    let phase: "export" | "download" = "export";
    try {
      const name = this.suggestedHwpxName();
      const current = () => this.receipt === (this.ui.standalone ? receipt : undefined) &&
        receipt.preparing && version.current() && !this.adapter.transientEdit;
      if (!current())
        throw Error("문서 또는 저장 요청이 변경되었습니다. 다시 저장하세요.");
      this.downloadLocation = this.locationChange;
      const [prepared,shared] = await Promise.all([
        exportDocumentHwpx(this.adapter, current, this.ui.standalone ? this.editor.selection?.focus : undefined),
        live && at!==undefined ? live.committedCopy(at) : undefined,
      ]);
      const {documentId,revision}=prepared;
      const bytes=shared??prepared.bytes;
      if(shared){
        if(!current()||this.editor.liveText!==live)throw Error("공동 문서가 변경되었습니다.");
        const doc=largeDesktopHwpx(this.adapter.doc,shared,!!this.adapter.doc.workspaceAttachmentProof());
        const detached = RhwpAdapter.takeDetachedDocument(doc);
        const check=verifyReopenedDocument(this.adapter,detached);
        try{while(!check.next().done){ /* same synchronous check as exportChecked */ }}
        finally{check.return(undefined)}
      }
      if (!current() || !receipt.matchesVersion(documentId, revision))
        throw Error("문서 또는 저장 요청이 변경되었습니다. 다시 저장하세요.");
      receipt.dispatched(name, this.ui.standalone ? {bytes, version, contentRevision} : undefined);
      phase = "download";
      this.ui.download(bytes, name, receipt.requestId);
      if (receipt.awaitingFile)
        this.notice = this.ui.standalone
          ? "다운로드를 요청했습니다. 내려받은 파일을 확인하면 저장으로 표시됩니다."
          : `${name} 다운로드 요청됨 · 호스트 저장 상태는 호스트에서 확인하세요.`;
      this.ui.change(false);
      return true;
    } catch (error) {
      if ((this.ui.standalone && this.receipt !== receipt) || !receipt.fail(phase)) return false;
      freezeDiagnosticFor(error, "SAVE_FAILED", "file-lifecycle", "save");
      this.notice = phase === "export"
        ? "문서를 HWPX로 안전하게 만들지 못했습니다. 현재 문서는 유지됩니다."
        : "다운로드를 시작하지 못했습니다. 다시 저장하세요.";
      if (!this.ui.standalone) throw error;
      return false;
    } finally {
      this.saving = false;
    }
  }
  cancelDownload(requestId: string) {
    if (!this.ui.standalone || !this.receipt?.cancel(requestId)) return false;
    if (this.continuation?.requestId === requestId) this.continuation = null;
    this.notice = "다운로드 확인 취소됨 · 다시 저장하세요.";
    try {
      this.ui.change(false);
    } catch (error) {
      this.reportError(error);
    }
    return true;
  }
  async confirmDownloaded(requestId?: string, file?: SavedFile) {
    const receipt = this.receipt;
    if (!file || !receipt) return false;
    const proof = receipt.confirmation(requestId, this.adapter,
      () => this.ui.standalone && !this.busy && this.receipt === receipt);
    if (!proof) return false;
    const selectedName = file.name;
    let verified;
    try {
      const verify = proof.prepare(selectedName, file.size);
      verified = verify(new Uint8Array(await file.arrayBuffer()));
      if (!verified) return false;
    } catch (error) {
      if (proof.current()) this.reportError(error);
      return false;
    }
    const continuation = this.commitFileConfirmation(verified, selectedName);
    if (continuation && continuation.requestId === requestId) {
      if (
        continuation.documentId === this.adapter.documentId &&
        continuation.revision === this.adapter.revision &&
        !this.dirty
      ) {
        await this.run(continuation.action);
      } else {
        this.notice +=
          " · 추가 변경이 있어 문서 전환/닫기는 취소했습니다. 현재 문서를 유지합니다.";
        try {
          this.ui.change(false);
        } catch (error) {
          this.reportError(error);
        }
      }
    }
    return true;
  }
  private commitFileConfirmation(verified: {documentId: string; revision: number; contentRevision: number}, selectedName: string) {
    // An edit after the export remains dirty; acknowledgment covers that export only.
    this.adapter.savedRevision = verified.revision;
    this.verifiedFile = verified;
    if (this.locationChange === this.downloadLocation) this.locationChange = undefined;
    this.filename = selectedName;
    this.notice = `${selectedName} 다운로드 파일 저장 확인됨`;
    const continuation = this.continuation;
    this.continuation = null;
    try {
      this.ui.change(false);
    } catch (error) {
      this.reportError(error);
    }
    return continuation;
  }

}

export function downloadHwpx(bytes: Uint8Array, filename: string) {
  const url = URL.createObjectURL(
    new Blob([new Uint8Array(bytes)], { type: "application/hwp+zip" }),
  );
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = hwpxName(filename);
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
