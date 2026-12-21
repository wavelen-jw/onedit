import {assertSharedCommand, type PendingChange, type Reconcile, type SharedSession} from "./command-transaction.js";
import type {Command} from "./model.js";
import { sameSelection } from "./selection-identity.js";
import { type Selection, type SelectionReference, copy, samePosition } from "./model.js";
import { RhwpAdapter } from "./adapter.js";
import { wasCreatedBlank } from "./core-runtime.js";
import { restoreDormantMargins, type MarginUndo } from "./cell-margin-draft.js";
type NativeDocument = RhwpAdapter["doc"];
type Transaction = string | {label: "cell"; dormantMargins: MarginUndo};
export type TransactionOptions = {
  unchanged?: () => boolean;
  /** Committed undo target. A verified no-op still returns the live selection. */
  undoSelection?: Selection;
  redoSelection?: Selection | ((next: Selection) => Selection);
  /** Only an atomic native refusal that certifies it did not write. */
  nativeVerifiedNoop?: boolean;
  plainCellAppend?: boolean;
};
export type EditOutcome = Readonly<{
  status: "applied" | "unchanged" | "refused" | "failed";
  rollback: "none" | "restored" | "failed";
  nested: boolean;
  code?: string;
}>;
type Attempt = {status: EditOutcome["status"]; rollback: EditOutcome["rollback"]; nested: boolean};
export class HistoryRestoreError extends AggregateError {
  constructor(cause: unknown, failure: unknown) {
    super([cause, failure], "편집 취소 중 원래 문서를 복원하지 못했습니다.", {cause: failure});
  }
}
type EntryKey = Readonly<{label:string}>;
type Entry = {
  // The content in the destination snapshot may be older than the command
  // that captured it (for example, the first edit after an Undo).
  contentRevision: number;
  dormantMargins?: MarginUndo;
  // The snapshot is the destination state of this stack entry. Successful
  // travel swaps it with the current state for the opposite stack.
  state: { kind: "snapshot"; doc: NativeDocument; id: number } | { kind: "document"; doc: NativeDocument };
  selectionBefore: Selection;
  selectionAfter: Selection;
  referenceBefore: SelectionReference;
  referenceAfter: SelectionReference;
  key: EntryKey;
};
export class History {
  // A command revision is a freshness token. It must advance even when Undo
  // restores precisely the content last written to a file.
  private restored?: { revision: number; content: number };
  private contentAt(revision: number) {
    return this.restored?.revision === revision ? this.restored.content : revision;
  }
  get contentRevision() { return this.contentAt(this.adapter.revision); }
  private lastAttempt?: EditOutcome;
  get lastTransaction() { return this.lastAttempt; }
  private undoStack: Entry[] = [];
  private redoStack: Entry[] = [];
  private live?: SharedSession;
  get session() { return this.live; }
  private applyingShared = false;
  // Keep the capability for remote reconciliation in the attached session.
  // A busy flag must never admit arbitrary editor commands into that scope.
  attachSession(session: SharedSession): Reconcile {
    this.admit();
    if (this.live || this.transient || this.grouped) throw Error("공동편집을 시작할 수 없는 상태입니다.");
    this.endTypingRun();
    this.live = session;
    return (selection, apply, unchanged) => {
      if (this.live !== session) throw Error("공동 문서가 변경되었습니다.");
      this.sharedTransaction("공동 문서 조정", selection, apply, unchanged);
    };
  }
  detachSession(session:SharedSession) {
    this.admit();
    if(this.live!==session||this.applyingShared||this.transient||this.grouped)
      throw Error("공동 문서 전환을 마치지 못했습니다.");
    // A pre-share snapshot must never undo another participant's edits.
    this.clear();
    this.live=undefined;
  }
  get undoDepth() { return this.live?.depth(false) ?? this.undoStack.length; }
  get redoDepth() { return this.live?.depth(true) ?? this.redoStack.length; }
  // A key follows an entry across travel but holds no native resources.
  get undoTop() { return this.undoStack.at(-1)?.key; }
  get redoTop() { return this.redoStack.at(-1)?.key; }
  /** Synchronous/awaited readers must also detect a top replacement at the
   * same depth, a round trip and a whole-document stack swap. */
  checkpoint() {
    const undo = this.undoStack, redo = this.redoStack, travel = this.travelGeneration;
    const u = this.undoTop, r = this.redoTop, ud = this.undoDepth, rd = this.redoDepth;
    return () => undo === this.undoStack && redo === this.redoStack && travel === this.travelGeneration &&
      u === this.undoTop && r === this.redoTop && ud === this.undoDepth && rd === this.redoDepth;
  }
  private grouped = false;
  private completedTravels = 0;
  get travelGeneration() { return this.completedTravels; }
  private typingRun?: {entry: Entry; documentId: string; revision: number};
  endTypingRun() { this.typingRun = undefined; this.live?.endTypingRun?.(); }
  /** UI native input only. Keep each command's validation/rollback, but retain
   * the first snapshot for adjacent typing in one paragraph. No time heuristic. */
  recordTyping(before: {documentId:string;revision:number;selection:Selection}, undoCount:number) {
    if (this.live) return;
    const current = this.undoStack.at(-1), prior = this.typingRun;
    if (prior && prior.entry === current && prior.revision === this.adapter.revision &&
        before.revision + 1 === prior.revision && this.undoStack.length === undoCount) return;
    this.typingRun = undefined;
    if (!current || this.undoStack.length !== undoCount + 1 || before.selection.kind !== 'caret' ||
        current.selectionAfter.kind !== 'caret' || before.documentId !== this.adapter.documentId ||
        !samePosition({...before.selection.focus,offset:0}, {...current.selectionAfter.focus,offset:0})) return;
    if (prior && prior.documentId === before.documentId && prior.revision === before.revision &&
        this.undoStack.at(-2) === prior.entry &&
        sameSelection(prior.entry.selectionAfter, before.selection)) {
      if(current.state.kind!=="snapshot"||current.state.doc!==this.adapter.doc) return;
      current.state.doc.discardSnapshot(current.state.id);
      this.undoStack.pop();
      prior.entry.selectionAfter = current.selectionAfter;
      prior.entry.referenceAfter = current.referenceAfter;
      this.typingRun = {...prior,revision:this.adapter.revision};
    } else this.typingRun = {entry:current,documentId:this.adapter.documentId,revision:this.adapter.revision};
  }
  private readonly maxEntries: number;
  constructor(readonly adapter: RhwpAdapter, private readonly transient = false) {
    const capacity = adapter.doc.snapshotCapacity();
    if (!Number.isSafeInteger(capacity) || capacity < 3)
      throw Error("Core 스냅샷 용량이 유효하지 않습니다.");
    // One pending IME snapshot and one rollback/current snapshot may coexist
    // with committed History. Never let Core silently evict a referenced ID.
    this.maxEntries = capacity - 2;
  }
  private discard(entries: Entry[]) {
    for (const entry of entries) if(entry.state.kind==="snapshot")
      entry.state.doc.discardSnapshot(entry.state.id);
    this.releaseAlternateDocuments(entries);
  }
  private releaseAlternateDocuments(entries: Entry[]) {
    for(const entry of entries) if(entry.state.kind==="document") entry.state.doc.free();
  }
  private trim() {
    while (this.undoStack.length > this.maxEntries)
      this.discard([this.undoStack.shift()!]);
  }
  /** A full-document paste is admitted only for an untouched, new document.
   * History owns the inactive Core handle after the synchronous commit. */
  adoptPreparedPaste(replacement: NativeDocument, before: Selection, after: Selection): Selection {
    this.admit();
    const a=this.adapter, current=a.doc;
    if(this.live||this.transient||this.grouped||a.scope!=="edit"||a.documentLocked||
       a.revision!==0||this.undoStack.length||this.redoStack.length||
       replacement===current||!wasCreatedBlank(current)||!current.isEmptyDocument()||
       replacement.snapshotCapacity()!==current.snapshotCapacity())
      throw Error("새 빈 문서 상태가 바뀌어 전체 붙여넣기를 취소했습니다.");
    a.completeLocalBodyFlow();
    const referenceBefore=a.captureSelection(before);
    try {
      a.doc=replacement;
      a.invalidateUpdateReads();
      const referenceAfter=a.captureSelection(after);
      this.undoStack.push({contentRevision:this.contentRevision,state:{kind:"document",doc:current},selectionBefore:copy(before),
        selectionAfter:copy(after),referenceBefore,referenceAfter,key:Object.freeze({label:"paste"})});
    } catch(error) {
      a.doc=current;
      a.invalidateUpdateReads();
      throw error;
    }
    this.endTypingRun();
    a.revision++;
    return after;
  }
  private compositionBlockReason() {
    return this.adapter.transientEdit && !this.transient
      ? "한글 조합을 확정하거나 취소한 뒤 편집하세요." : "";
  }
  private admit() {
    const reason = this.compositionBlockReason();
    if (reason) throw Error(reason);
  }
  private travelBlockReason() {
    return this.compositionBlockReason() || (this.adapter.scope !== "edit" || this.adapter.documentLocked
      ? "읽기 전용 문서입니다." : "");
  }
  commandReason(redo = false, busy = false) {
    if (busy) return "입력 또는 클립보드 처리 중";
    return this.travelBlockReason() || ((redo ? this.redoDepth : this.undoDepth)
      ? "" : redo ? "다시 실행할 작업 없음" : "되돌릴 작업 없음");
  }
  // Transfer the already-applied single IME transaction; never apply it twice.
  commitComposition(pending: History) {
    if (this.transient || !pending.transient || this.adapter !== pending.adapter ||
        !this.adapter.transientEdit || pending.undoStack.length !== 1 || pending.redoStack.length)
      throw Error("한글 조합 이력 상태가 다릅니다.");
    this.adapter.completeLocalBodyFlow();
    this.discard(this.redoStack);
    this.redoStack = [];
    const entry = pending.undoStack.pop()!;
    // A shared IME transaction already has an actor-specific inverse.
    if (this.live) { this.discard([entry]); return; }
    // The transient History knows the starting revision. Only the parent
    // knows whether it was a restored save point.
    entry.contentRevision = this.contentAt(entry.contentRevision);
    this.undoStack.push(entry);
    this.trim();
  }
  /** Amend only an already-applied transient entry. Its original native snapshot
   * remains the sole cancel/Undo destination; no per-preview snapshot is made.
   * A throw is handled by LiveComposition's existing atomic restore path. */
  amendComposition(run: () => Selection | undefined): Selection | undefined {
    const entry = this.undoStack[0];
    if (!this.transient || !this.adapter.transientEdit || this.undoStack.length !== 1 || this.redoStack.length)
      throw Error("Invalid pending composition transaction");
    const next = run();
    if (!next) return;
    const reference = this.adapter.captureSelection(next);
    entry.selectionAfter = copy(next);
    entry.referenceAfter = reference;
    return next;
  }
  clear() {
    this.endTypingRun();
    this.discard([...this.undoStack, ...this.redoStack]);
    this.undoStack = [];
    this.redoStack = [];
  }
  /** @internal Replacement rollback retains the original arrays and native IDs.
   * It runs only after the original adapter document has been restored. */
  captureDocumentReplacementRollback() {
    const undo = this.undoStack, redo = this.redoStack, restored = this.restored;
    return () => {
      this.undoStack = undo;
      this.redoStack = redo;
      this.restored = restored;
    };
  }
  /** @internal The old Core owns disposal, whether still live until commit or
   * already freed by Host.open. clear() would discard IDs through the new Core. */
  retireDetachedDocuments() {
    const entries=[...this.undoStack,...this.redoStack];
    return ()=>this.releaseAlternateDocuments(entries);
  }
  detachForDocumentReplacement(keepForRollback=false) {
    this.restored = undefined;
    this.endTypingRun();
    if(!keepForRollback) this.releaseAlternateDocuments([...this.undoStack,...this.redoStack]);
    this.undoStack = [];
    this.redoStack = [];
  }
  transact(command: Transaction, selection: Selection, run: () => Selection, options: TransactionOptions = {}): Selection {
    if (this.live) throw Error("공동편집에서 이 변경을 안전하게 반영할 수 없습니다.");
    return this.runTransaction(command, selection, run, options);
  }
  commitCommand(command: Command, target: Selection, before: Selection, apply: () => Selection,
      options: TransactionOptions): {selection: Selection; change?: PendingChange} {
    if (!this.live) return {selection:this.transact(command.type, before, apply, options)};
    assertSharedCommand(command, target);
    const change = this.live.prepare(command, target);
    const next = this.sharedTransaction(command.type, before, () => {
      const result = apply();
      this.adapter.completeLocalBodyFlow();
      change.verify(result);
      return result;
    });
    return {selection:next, change};
  }
  private sharedTransaction(label: string, before: Selection, run: () => Selection, unchanged?: () => boolean) {
    if (this.applyingShared) throw Error("공동 문서 변경을 처리 중입니다.");
    this.applyingShared = true;
    try { return this.runTransaction(label, before, run, {unchanged}); }
    finally { this.applyingShared = false; }
  }
  private runTransaction(command: Transaction, selection: Selection, run: () => Selection, options: TransactionOptions) {
    const attempt: Attempt = {status:"refused", rollback:"none", nested:this.grouped};
    try {
      const next = this.applyTransaction(command, selection, run, options, attempt);
      attempt.status = attempt.status === "unchanged" ? "unchanged" : "applied";
      return next;
    } finally {
      // An outer compound action publishes its own outcome after its children.
      this.lastAttempt = Object.freeze(attempt);
    }
  }
  private restore(attempt: Attempt, restore: () => void, cause?: unknown) {
    try {
      restore();
      attempt.rollback = "restored";
    } catch (failure) {
      attempt.rollback = "failed";
      throw new HistoryRestoreError(cause, failure);
    }
  }
  private applyTransaction(
    command: Transaction,
    selection: Selection,
    run: () => Selection,
    {unchanged, undoSelection = selection, redoSelection, nativeVerifiedNoop, plainCellAppend}: TransactionOptions,
    attempt: Attempt,
  ): Selection {
    const label = typeof command === "string" ? command : command.label;
    this.admit();
    if (this.adapter.scope !== "edit" || this.adapter.documentLocked)
      throw Error("읽기 전용 문서입니다.");
    this.adapter.completeLocalBodyFlow();
    // A synchronous UI compound action reuses the existing Commands. Its outer
    // transaction owns History/revision/Redo; inner commands still get their
    // rollback and verified no-op snapshot, without committing another entry.
    if (this.grouped) {
      if (nativeVerifiedNoop) throw Error("중첩 속성 작업을 묶어서 실행할 수 없습니다.");
      const before = this.adapter.doc.saveSnapshot();
      attempt.status = "failed";
      try {
        const next = run();
        if (unchanged?.()) {
          this.restore(attempt, () => this.adapter.call("restoreSnapshot", before));
          attempt.status = "unchanged";
          return copy(selection);
        }
        return next;
      } catch (error) {
        if (attempt.rollback === "none")
          this.restore(attempt, () => this.adapter.call("restoreSnapshot", before), error);
        throw error;
      } finally { this.adapter.doc.discardSnapshot(before); }
    }
    const previous = this.typingRun;
    const p = selection.focus;
    const doc = this.adapter.doc;
    if (plainCellAppend && !this.transient && previous && selection.kind === 'caret' &&
        p.kind === 'cell' && !p.ancestors?.length && previous.documentId === this.adapter.documentId &&
        previous.revision === this.adapter.revision && previous.entry === this.undoStack.at(-1) &&
        !this.redoStack.length && sameSelection(previous.entry.selectionAfter, selection) &&
        typeof doc.beginCellTypingRollback === 'function' &&
        doc.beginCellTypingRollback(p.sec, p.para, p.control, p.cell)) {
      attempt.status = "failed";
      try {
        const next = run();
        const reference = this.adapter.captureSelection(next);
        const selectionAfter = copy(next);
        doc.finishCellTypingRollback(false);
        previous.entry.selectionAfter = selectionAfter;
        previous.entry.referenceAfter = reference;
        previous.revision = ++this.adapter.revision;
        return next;
      } catch (error) {
        this.adapter.invalidateUpdateReads();
        this.restore(attempt, () => doc.finishCellTypingRollback(true), error);
        throw error;
      }
    }
    const referenceBefore = this.adapter.captureSelection(undoSelection);
    const before = this.adapter.doc.saveSnapshot();
    attempt.status = "failed";
    try {
      const next = run();
      // Optional verified no-op: retain redo, revision and original selection.
      // Restore the snapshot as Core may have refreshed transient layout caches.
      if (unchanged?.()) {
        if (!nativeVerifiedNoop)
          this.restore(attempt, () => this.adapter.call("restoreSnapshot", before));
        this.adapter.doc.discardSnapshot(before);
        attempt.status = "unchanged";
        return copy(selection);
      }
      // The immediate UI selection can differ from the selection restored by Redo.
      const restored = typeof redoSelection === "function" ? redoSelection(next) : redoSelection ?? next;
      const referenceAfter = this.adapter.captureSelection(restored);
      if (this.live) {
        // Snapshot is for failure rollback only. A document-wide undo would
        // also undo other participants, so keep no second stack of snapshots.
        doc.discardSnapshot(before);
        this.adapter.revision++;
        return next;
      }
      this.discard(this.redoStack);
      this.redoStack = [];
      this.undoStack.push({
        contentRevision: this.contentRevision,
        state: {kind:"snapshot",doc:this.adapter.doc,id:before},
        selectionBefore: copy(undoSelection),
        selectionAfter: copy(restored),
        referenceBefore,
        referenceAfter,
        key: Object.freeze({label}),
        dormantMargins: typeof command === "string" ? undefined : command.dormantMargins,
      });
      this.trim();
      this.adapter.revision++;
      return next;
    } catch (e) {
      try {
        if (attempt.rollback === "none")
          this.restore(attempt, () => this.adapter.call("restoreSnapshot", before), e);
      } finally {
        this.adapter.doc.discardSnapshot(before);
      }
      throw e;
    }
  }
  atomic(label: string, selection: Selection, run: () => Selection): Selection {
    if (this.grouped) throw Error("복합 작업을 중복 실행할 수 없습니다.");
    return this.transact(label, selection, () => {
      this.grouped = true;
      try { return run(); } finally { this.grouped = false; }
    });
  }
  private completeTravel(entry: Entry, redo: boolean) {
    const previous = this.contentRevision;
    (redo ? this.redoStack : this.undoStack).pop();
    (redo ? this.undoStack : this.redoStack).push(entry);
    this.restored = { revision: ++this.adapter.revision, content: entry.contentRevision };
    entry.contentRevision = previous;
    this.completedTravels++;
  }
  travel(redo = false): Selection | undefined {
    this.endTypingRun();
    const reason = this.travelBlockReason();
    if (reason) throw Error(reason);
    if (this.live) {
      if (this.live.depth(redo)) {
        this.live.travel(redo);
        this.completedTravels++;
      }
      return;
    }
    const from = redo ? this.redoStack : this.undoStack;
    const e = from.at(-1);
    if (!e) return;
    // A transient rollback snapshot protects canonical IR only. Native restore
    // rebuilds layout; it must still work if preview completion itself failed.
    if (!this.transient) this.adapter.completeLocalBodyFlow();
    const ref=redo ? e.referenceAfter : e.referenceBefore;
    if(e.state.kind==="document"){
      const previous=this.adapter.doc;
      let selection: Selection;
      try {
        this.adapter.doc=e.state.doc;
        this.adapter.invalidateUpdateReads();
        selection=this.adapter.resolveSelection(ref);
      } catch(error) {
        this.adapter.doc=previous;
        this.adapter.invalidateUpdateReads();
        throw error;
      }
      e.state.doc=previous;
      this.completeTravel(e, redo);
      return selection;
    }
    if(e.state.doc!==this.adapter.doc) throw Error("편집 이력의 Core 문서가 바뀌었습니다.");
    const current = this.adapter.doc.saveSnapshot();
    let selection: Selection;
    try {
      this.adapter.call("restoreSnapshot", e.state.id, !this.transient);
      if (!redo && !this.transient && e.dormantMargins)
        restoreDormantMargins(this.adapter, e.dormantMargins);
      selection = this.adapter.resolveSelection(
        redo ? e.referenceAfter : e.referenceBefore,
      );
    } catch (error) {
      try { this.adapter.call("restoreSnapshot", current); }
      finally { this.adapter.doc.discardSnapshot(current); }
      throw error;
    }
    e.state.doc.discardSnapshot(e.state.id);
    e.state.id = current;
    this.completeTravel(e, redo);
    return selection;
  }
}
