import {withoutInvalidThumbnail, normalizeLocalWmf, partialLocalView} from "./clipboard-section-zip.js";
import {openLimits} from "./hwpx-open-boundary.js";
import {OpenWork} from "./open-work.js";
import {documentFilename} from "./document-filename.js";
import type { FormatKind, FormatState } from "./formatting.js";
import {freezeDiagnosticFor,recordDiagnosticCommand} from './diagnostics/runtime.js';
import { composeDocumentPlan, applyDocumentPlan } from "./markdown-compose.js";
import type { MarkdownPlan } from "./markdown-import.js";
import { initializeBlankDocument } from './blank-document-defaults.js';
import { assertSafeHwpxEntryNames } from "./hwpx-open-boundary.js";
import { isCheckedExternalSibling, siblingDocument, localHwp, largeDesktopHwpx } from "./core-runtime.js";
import { verifySavedHwpxMetadata, verifySavedHwpxBytes } from "./saved-hwpx-verification.js";
import { RhwpAdapter, UnsupportedTableOwner } from "./adapter.js";
import { controlRequiresReadOnly } from "./core-model-reads.js";
import { finishResponsiveWork } from "./responsive-work.js";
import { exportDocumentHwpx, verifyReopenedDocument } from "./adapter-save.js";
import { captureDocumentVersion, type DocumentVersion } from "./document-version.js";
import { projectSemanticParts } from "./adapter-semantic.js";
import { Interaction } from "./interaction.js";
import { readTextboxCaret } from "./textbox-caret.js";
import { start } from "./model.js";
import { replaceEditorDocument } from "./editor-document-replacement.js";
import { connectFileMenu } from "./file-menu-adapter.js";

type Download = {
  requestId: string;
  sequence: number;
  filename: string;
  confirmedFilename?: string;
  failure?: "export" | "download";
  allowRename: boolean;
  documentId: string;
  revision: number;
  status:
    | "preparing"
    | "awaiting-file"
    | "canceled"
    | "failed"
    | "completed"
    | "superseded";
};
type SavedFile = Pick<File, "name" | "size" | "arrayBuffer">;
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
export function hwpxName(name: string) {
  const value = documentFilename(name).trim();
  if (!value || /^\.(hwpx|hwp)$/i.test(value))
    throw Error("파일 이름을 입력하세요.");
  if (/[<>:"\\/|?*\x00-\x1f\x7f]/.test(value))
    throw Error('파일 이름에는 < > : " / \\ | ? * 및 제어 문자를 사용할 수 없습니다.');
  if (/^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(value) || value.endsWith('.'))
    throw Error("예약된 이름이나 마침표로 끝나는 이름은 사용할 수 없습니다.");
  const result = /\.hwpx$/i.test(value)
    ? value
    : value.replace(/\.hwp$/i, "") + ".hwpx";
  if (new TextEncoder().encode(result).length > 255)
    throw Error("파일 이름이 너무 깁니다. 이름을 줄여 주세요.");
  return result;
}

/** Standalone file metadata only. Core and the existing History own all content. */
export class FileLifecycle {
  onRoomOpen?: (id:string,bytes?:Uint8Array) => void;
  private displayName = "새 문서.hwpx";
  get filename(){return this.displayName}
  set filename(name:string){this.displayName=documentFilename(name)||"새 문서.hwpx"}
  busy = false;
  saving = false;
  private sequence = 0;
  private request: Download | null = null;
  private exported: { bytes: Uint8Array; version: DocumentVersion; contentRevision: number } | null = null;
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
    return this.request?.status === "awaiting-file"
      ? { ...this.request }
      : null;
  }
  /** The pending file may represent the content just restored with Undo. */
  get pendingMatchesContent() {
    const pending = this.pending;
    return !!pending && pending.documentId === this.adapter.documentId &&
      !this.locationChangedAfterDownload && this.exported?.contentRevision === this.editor.history.contentRevision;
  }
  state() {
    return {
      filename: this.filename,
      busy: this.busy,
      saving: this.saving,
      dirty: this.dirty,
      ...(this.matchesSaved?{matchesSaved:true}:{}),
      pending: this.pending ? { ...this.pending } : null,
      request: this.request ? { ...this.request } : null,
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
    beforeDecision?: () => Promise<void>,
    beforeDeferredSave?: () => void,
    onError?: (error: unknown) => void,
    hostJoin=false,
  ) {
    return this.run(async () => {
      if (this.editor.liveText) throw Error("공동편집은 한 문서에 고정됩니다.");
      if ((!this.ui.standalone && !hostJoin) || this.continuation) return false;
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
  private replacementCandidate(bytes: Uint8Array | undefined, admit?: (next: RhwpAdapter)=>void, prepared?: RhwpAdapter["doc"], localOpen = false, blankKind: "document" | "markdown" = "document") {
    const doc = prepared ?? siblingDocument(this.adapter.doc, bytes);
    try {
      const next = new RhwpAdapter(doc);
      if (bytes === undefined && !prepared) initializeBlankDocument(next, blankKind);
      this.ui.prepareDisplay?.(next, localOpen);
      this.validateReplacement(next, admit);
      // Ordinary local opens check page dimensions and render the visible pages
      // at adoption, while the original document can still be restored.
      if (!localOpen) for (let page = 0; page < next.pageCount; page++) {
        next.readLayout("getPageInfo", page);
        doc.renderPageSvg(page);
      }
      return next;
    } catch (error) {
      doc.free();
      throw error;
    }
  }
  private replace(bytes: Uint8Array | undefined, name: string, unsaved = false, prepareCommands?:()=>void, admit?: (next: RhwpAdapter)=>void, prepared?: RhwpAdapter["doc"]) {
    this.adoptCandidate(this.replacementCandidate(bytes, admit, prepared, false, prepareCommands ? "markdown" : "document"), name, unsaved, prepareCommands);
  }
  private adoptCandidate(next: RhwpAdapter, name: string, unsaved = false, prepareCommands?:()=>void, localOpen = false, originalBytes?: Uint8Array) {
    const files = {
      locationChange: this.locationChange,
      filename: this.filename,
      request: this.request,
      exported: this.exported,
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
          this.request = null;
          this.exported = null;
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
        committed: () => {
          if (files.request?.status === "awaiting-file")
            files.request.status = "superseded";
        },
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
    this.replace(bytes, fileName, true);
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
    this.replace(undefined, fileName ?? "연결 문서." + format, false, undefined, next => {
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
    }, prepared);
  }

  private get originalSaveRestriction() {
    return this.adapter.viewerOnlyReason === trackedChangesRestriction
      ? trackedSaveRestriction
      : "원본을 보존하기 위해 읽기 전용 문서는 저장할 수 없습니다. HWPX 사본을 내려받으세요.";
  }

  private emptyDocument(message: string) {
    return this.transition(message, () => {
      this.replace(undefined, "새 문서.hwpx");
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
    return this.openLocal(file);
  }
  openRecovery(name: string, bytes: Uint8Array, adopted: () => void) {
    let filename = "복구한 문서.hwpx";
    try {
      const base = hwpxName(name).slice(0, -5);
      filename = hwpxName(base.endsWith(" (복구)") ? base : base + " (복구)");
    } catch { /* The recovery file can still be opened under the default name. */ }
    return this.openLocal(new File([new Uint8Array(bytes)], filename), adopted);
  }
  openAdmittedRoom(file: SavedFile, signal?: AbortSignal) {
    if (window === window.parent || location.pathname !== '/ai/live/' || this.dirty || this.editor.liveText)
      throw Error('공동 문서 입장 거절');
    return this.openLocal(file,undefined,true,false,true,signal);
  }
  openShared(file: SavedFile, owner=false) {
    if (!this.ui.standalone || window !== window.parent || this.dirty || this.editor.liveText)
      throw Error("현재 문서는 유지했습니다. 새 창에서 공동편집 링크를 여세요.");
    return this.openLocal(file,undefined,true,owner);
  }
  private openLocal(file: SavedFile, recovered?: () => void, shared=false, owner=false, hostJoin=false, signal?: AbortSignal) {
    let bytes: Uint8Array;
    let candidate: RhwpAdapter | undefined;
    let caret: Awaited<ReturnType<typeof readTextboxCaret>>;
    const release = () => {
      const next = candidate;
      candidate = undefined;
      next?.doc.free();
    };
    const prepare = async () => {
      const version = captureDocumentVersion(this.adapter);
      const current = () => !signal?.aborted && version.current();
      if (!bytes) {
        const checkSize = (size: number) => {
          if (!Number.isSafeInteger(size) || size <= 0) throw Error("파일 크기를 확인할 수 없습니다.");
          if (size <= openLimits.standardBytes) return;
          if (recovered || !this.ui.standalone || typeof window === "undefined" || window.parent !== window || !/\.hwpx$/i.test(file.name))
            throw Error("30 MB를 넘는 파일입니다. 현재 문서는 그대로 유지했습니다.");
          if (size > openLimits.desktopBytes)
            throw Error("64 MiB를 넘는 HWPX입니다. 현재 문서는 그대로 유지했습니다.");
        };
        checkSize(file.size);
        bytes = new Uint8Array(await file.arrayBuffer());
        checkSize(bytes.length);
        if (!current())
          throw Error("파일을 읽는 동안 현재 문서가 변경되었습니다. 다시 열기를 선택하세요.");
        assertSafeHwpxEntryNames(bytes);
      }
      // A repair is confined to a detached local display copy. All attempts
      // pass the same native gate. Keep the original for read-only downloads.
      const localCopy = this.ui.standalone && !shared && !recovered;
      let partial: number | undefined;
      let doc;
      if (shared || bytes.length > openLimits.standardBytes || (bytes[0]===0x50&&bytes[1]===0x4b)) {
        let copy = bytes;
        let masks = false, thumbnail = false;
        for (;;) {
          try {
            doc = largeDesktopHwpx(this.adapter.doc, copy, !shared || owner);
            break;
          } catch (error) {
            if (!localCopy || !(error instanceof Error)) throw error;
            if (!masks && (error.cause==="OPEN_INVALID_IMAGE" || error.cause==="OPEN_UNSUPPORTED_CONTENT")) {
              masks = true;
              const normalized = await normalizeLocalWmf(copy).catch(() => copy);
              if (!current()) throw error;
              if (normalized !== copy) { copy=normalized; continue; }
            }
            if (!thumbnail && error.cause==="OPEN_INVALID_IMAGE") {
              thumbnail = true;
              copy = await withoutInvalidThumbnail(copy).catch(() => { throw error; });
            } else if (!partial && error.cause==="OPEN_INVALID_XML") {
              const view = await partialLocalView(copy).catch(() => { throw error; });
              copy = view.display;
              partial = view.section;
            } else throw error;
            if (!current()) throw error;
          }
        }
      } else doc = localHwp(this.adapter.doc, bytes);
      try { candidate = new RhwpAdapter(doc); }
      catch (error) { doc.free(); throw error; }
      const work = new OpenWork(current);
      // Page metadata and DOM surfaces, independent of visible SVG caching.
      work.charge(candidate.pageCount * 8192);
      await this.ui.loadOpenFonts?.(candidate,work,hostJoin);
      if (!current())
        throw Error("글꼴을 준비하는 동안 현재 문서가 변경되었습니다. 다시 열기를 선택하세요.");
      this.ui.prepareDisplay?.(candidate, true);
      // Reject malformed structure before asking about the old document.
      await this.validateLocalReplacement(candidate,work);
      if (partial) {
        candidate.scope = "readonly";
        candidate.viewerOnlyReason = `${partial}번 구역을 읽지 못했습니다. 읽을 수 있는 내용만 표시합니다`;
      } else if (this.ui.standalone) caret = await readTextboxCaret(candidate, bytes);
      if (recovered && candidate.scope !== "edit")
        throw Error("이 복구본을 편집 가능한 문서로 열 수 없습니다.");
      if (!current())
        throw Error("문서를 검사하는 동안 현재 문서가 변경되었습니다. 다시 열기를 선택하세요.");
    };
    return this.transition(
      "현재 변경을 닫고 선택한 문서를 여시겠습니까?",
      async () => {
        try {
          if (!candidate) await prepare();
          if (signal?.aborted) return false;
          const next = candidate!;
          candidate = undefined; // adoptCandidate now owns the handle, including rollback.
          const initial = caret;
          this.adoptCandidate(next, file.name, !!recovered, initial ? () => this.editor.point(initial) : undefined, true, bytes);
          recordDiagnosticCommand("open", "ok");
          recovered?.();
          return true;
        } finally {
          release();
        }
      },
      prepare,
      // A deferred download confirmation may stay pending indefinitely.
      // Keep only the imported bytes after handing off to that continuation.
      release,
      error => {
        freezeDiagnosticFor(error, "LOAD_FAILED", "file-open", "open");
        this.reportError(error);
      },
      hostJoin,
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
      this.replace(bytes, "새 문서.hwpx", true);
      return true;
    },async()=>validate());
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
      this.replace(undefined, "새 문서.hwpx", true, () => {
        applyDocumentPlan(this.editor, draft);
      });
      adopted();
      return true;
    }, async () => {
      validate();
      // Both preflight and the live Undo entry use the same approved plan.
      const checked = composeDocumentPlan(this.editor, draft);
      assertSafeHwpxEntryNames(checked.bytes);
      validate();
    }, undefined, onError);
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
    return this.run(() => this.prepareSave(as));
  }
  get canDownloadOriginal() {
    return this.ui.standalone && this.restrictedOriginal?.documentId === this.adapter.documentId;
  }
  get canDownloadCopy() {
    if (this.canDownloadOriginal) return true;
    const r = this.request;
    return this.ui.standalone && r?.documentId === this.adapter.documentId && r.status === "failed" &&
      r.failure !== undefined && r.failure !== "export";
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
  private beginDownload(allowRename: boolean) {
    // Every accepted attempt supersedes the old token, including prompt cancel
    // and export/dispatch failure. Never fall back to a previous download.
    const sequence = ++this.sequence;
    if (this.request?.status === "awaiting-file")
      this.request.status = "superseded";
    const request: Download = {
      requestId: `${this.adapter.documentId}:${sequence}`,
      sequence,
      filename: this.filename,
      documentId: this.adapter.documentId,
      revision: this.adapter.revision,
      status: "preparing",
      allowRename,
    };
    this.request = this.ui.standalone ? request : null;
    this.exported = null;
    this.saving = true;
    return request;
  }
  private async prepareSave(as: boolean) {
    const live=this.editor.liveText;
    const at=live?.allowExport();
    if (this.canDownloadOriginal)
      throw Error(this.originalSaveRestriction);
    if (as && !this.ui.standalone) return false;
    const request = this.beginDownload(as);
    // Don't merge subsequent typing into the snapshot being exported. A
    // delayed confirmation must still identify this exact Undo destination.
    this.editor.history.endTypingRun();
    const contentRevision = this.editor.history.contentRevision;
    const version = captureDocumentVersion(this.adapter);
    let phase: "export" | "download" = "export";
    try {
      const name = this.suggestedHwpxName();
      const current = () => this.request === (this.ui.standalone ? request : null) &&
        request.status === "preparing" && version.current() && !this.adapter.transientEdit;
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
        let detached:RhwpAdapter;
        try{detached=new RhwpAdapter(doc)}catch(e){doc.free();throw e}
        const check=verifyReopenedDocument(this.adapter,detached);
        try{while(!check.next().done){ /* same synchronous check as exportChecked */ }}
        finally{check.return(undefined)}
      }
      if (!current() || request.documentId !== documentId || request.revision !== revision)
        throw Error("문서 또는 저장 요청이 변경되었습니다. 다시 저장하세요.");
      request.filename = name;
      // Keep a private copy of the checked export, independent of the transport.
      this.exported = this.ui.standalone ? {bytes: new Uint8Array(bytes), version, contentRevision} : null;
      request.status = "awaiting-file";
      phase = "download";
      this.ui.download(bytes, name, request.requestId);
      if (request.status === "awaiting-file")
        this.notice = this.ui.standalone
          ? "다운로드를 요청했습니다. 내려받은 파일을 확인하면 저장으로 표시됩니다."
          : `${name} 다운로드 요청됨 · 호스트 저장 상태는 호스트에서 확인하세요.`;
      this.ui.change(false);
      return true;
    } catch (error) {
      if (request.status === "canceled" || (this.ui.standalone && this.request !== request)) return false;
      request.status = "failed";
      freezeDiagnosticFor(error, "SAVE_FAILED", "file-lifecycle", "save");
      this.exported = null;
      request.failure = phase;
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
    const request = this.request;
    if (
      !this.ui.standalone ||
      !request ||
      request.requestId !== requestId ||
      !["preparing", "awaiting-file"].includes(request.status)
    )
      return false;
    request.status = "canceled";
    this.exported = null;
    if (this.continuation?.requestId === requestId) this.continuation = null;
    this.notice = "다운로드 확인 취소됨 · 다시 저장하세요.";
    try {
      this.ui.change(false);
    } catch (error) {
      this.reportError(error);
    }
    return true;
  }
  /** Keep the original request and its checked bytes together across file I/O.
   * A later edit is valid here, but can never be acknowledged by this token. */
  private pendingConfirmation(requestId?: string) {
    const pending = this.request, exported = this.exported;
    if (!pending || !exported || pending.requestId !== requestId) return;
    const current = () =>
      this.ui.standalone &&
      !this.busy &&
      this.request === pending && this.exported === exported &&
      pending.requestId === requestId && pending.status === "awaiting-file" &&
      pending.documentId === exported.version.documentId && pending.revision === exported.version.revision &&
      exported.version.coversExport(this.adapter) &&
      pending.revision >= this.adapter.savedRevision;
    return current() ? { pending, exported: exported.bytes, contentRevision: exported.contentRevision, current } : undefined;
  }
  async confirmDownloaded(requestId?: string, file?: SavedFile) {
    const confirmation = this.pendingConfirmation(requestId);
    if (!confirmation || !file) return false;
    const {pending, exported, current} = confirmation;
    const selectedName = file.name;
    try {
      // Chrome's Save As can change the filename. The request and exact export
      // bytes still have to match, and only a valid .hwpx name can be confirmed.
      const expectedName = pending.allowRename ? hwpxName(selectedName) : pending.filename;
      verifySavedHwpxMetadata(expectedName, selectedName, exported.length, file.size);
      const bytes = new Uint8Array(await file.arrayBuffer());
      // Save/cancel/replace or another completion may have invalidated the token
      // while this file was being read. No old callback may promote a new request.
      if (!current()) return false;
      verifySavedHwpxBytes(exported, bytes);
    } catch (error) {
      if (current()) this.reportError(error);
      return false;
    }
    // An edit after the export remains dirty; acknowledgment covers that export only.
    const continuation = this.commitFileConfirmation(pending, selectedName, confirmation.contentRevision);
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
  private commitFileConfirmation(pending: Download, selectedName: string, contentRevision: number) {
    // An edit after the export remains dirty; acknowledgment covers that export only.
    this.adapter.savedRevision = pending.revision;
    this.verifiedFile = { documentId: pending.documentId, revision: pending.revision, contentRevision };
    if (this.locationChange === this.downloadLocation) this.locationChange = undefined;
    this.filename = selectedName;
    pending.confirmedFilename = selectedName;
    pending.status = "completed";
    this.exported = null;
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
