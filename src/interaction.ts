import {checkPasteWork} from "./paste-work.js";
import {assertSharedCommand,bodyRangeInput,plainPaste,usesAtomStream} from "./command-transaction.js";
import {applyMergedAlignmentCommand} from "./merged-valign-command.js";
import {applyPageFitCommand} from "./page-fit.js";
import {applyReportBlock} from "./report-block-command.js";
import {applySearchReplacement} from "./search-edit.js";
import {applyTextEdit} from "./text-edit-command.js";
import {applyTableInsertion} from "./table-insert-command.js";
import {applyTableStructure,trackDefaults} from "./table-structure-command.js";
import {applyCellResize, redistribution, resizeCells, tryNativeTrackResize} from "./table-resize-command.js";
import {routeCommand, type RoutedCommand} from "./command-route.js";
import {executePreparedPasteCommand} from "./paste-command.js";
import { HU_PER_CSS_PX } from "./layout-units.js";
import { sameSelection } from "./selection-identity.js";
import { missingBodyGeometry, nativeStop } from "./core-command-errors.js";
import { prepareClickedTable, type ClickedTableTarget } from "./clicked-table-target.js";
import { cursorModelMemoEnabled, withFreshCursorModel } from "./cursor-model-memo.js";
import {PassiveOwnerBatchRetired} from "./passive-owner-batch.js";
import {ordinaryPreviewGrid} from "./selection-context-lite.js";
import type { WidthEvent, WidthLookup, WidthMethod, WidthArgs, WidthSite } from "./width-preview-reads.js";
import { ordinaryF5Grid, type F5Epoch } from "./f5-render-transaction.js";
import type { EditingState } from "./selection-rollback.js";
import { cellPresentationScope } from "./cell-presentation-scope.js";
import {releaseScreenSelection} from './screen-selection-projection.js';
import {OwnerProjection,ownerLists} from './owner-projection.js';
import {planBodySelectionToTable, planTableInsertionBeforeObject} from './table-insert-target.js';
import {freezeDiagnosticFor,recordDiagnosticCommand} from './diagnostics/runtime.js';
import type {Command as DiagnosticCommand} from './diagnostics/recorder.js';
import {prepareMergedGridResize,type MergedGridResizePlan} from './merged-grid-resize.js';
import { coreRuntimeHasCapability } from './core-runtime.js';
import {prepareResizeVerification} from "./resize-verification.js";
import {prepareInsertedTrackBorders} from "./inserted-track-borders.js";
import {UnsupportedTableOperation,isResizeStop,requireSelectableTable} from './table-capability.js';
import {assertLocalResizeProof,localBoundaryCommand} from './cell-local-resize.js';
import {crossSectionTextSegments,prepareBodyTableDelete,prepareBodyObjectLineEnd,prepareCrossSectionDelete,prepareWholeBodyDelete,wholeBodySection} from './body-selection.js';
import {assertCellTableRemovable,cellParagraphTableBoxes,prepareCellParagraphTableEdit,prepareInlineCellTableRemoval,selectsCellParagraphTable} from './cell-paragraph-table.js';
import {inlineCellTableAt,inlineCellTableByControl} from './search-object-safety.js';
import {columnPosition, firstBodyPosition} from './shortcut-supported2.js';
import {objectFrame} from './object-group-selection.js';
import { cellBorderPlan, type CellBorderDraft } from "./cell-border-plan.js";
import { cellBlock, cellPhysicalBorderKey, selectedBlockCells, uniqueCells } from "./cell-block-scope.js";
import {commitDirectFormat, type DirectFormat} from "./direct-format-commit.js";
import { paragraphPosition } from './paragraph-navigation.js';
import { f3WordRange } from './f3-word-range.js';
import { cellRowBlock } from './cell-row-block.js';
import { exactParagraphPosition, prepareCurrentPosition } from './paragraph-current-position.js';
import type { SelectionBox } from "./selection-display.js";
import { bodyPageBounds } from "./body-corner-guides.js";
import { stylesUnavailable } from "./style-availability.js";
import { cellLayoutHold, hasCellLayout } from "./cell-layout.js";
import {pictureSelectionRect} from "./pictures.js";
import {bodyClipboardObjects} from './object-clipboard.js';
import { assertMixedCellPictureRange, mixedCellPictureBoxes, ownsMixedCellPictureHit } from './mixed-cell-picture.js';
import { inlineCellPicture, inlineCellPictureBoxes, cellPictureSelectionBoxes, crossesPicture } from './inline-cell-picture.js';
import { prepareParagraphAdjustment, paragraphAdjustmentRaw, type ParagraphAdjustment } from "./paragraph-adjustments.js";
import { numberRestartReason, validateNumberRestart } from "./numbering-restart.js";
import { prepareStyleMutation } from "./style-definitions.js";
import { normalizeUnderlineChange, mergeUnderlineTyping } from "./line-position.js";
import { resolveCharacterAlias } from "./character-style-commands.js";
import {prepareControlKey} from "./control-shortcuts.js";
import { adjacentBodyControl } from "./control-order.js";
import { wordAcrossPosition, paragraphStepPlan, textSelection, outlineStyle } from "./shortcut-batch.js";
import { cellColumnBlock } from "./cell-row-block.js";
import { defaultBulletCharacter, listPlan } from "./paragraph-lists.js";
import { outlineSection } from "./section-outline.js";
import { relativeCharacterPatch, relativeTyping } from "./character-increments.js";
import {assertNestedRowDeletion} from "./nested-table-structure.js";
import {type FormatKind, type FormatState, displayed, mixed, matches, keepWithNextHold, bodyBorderHold, lineProtectionBodyUnsupported, validateParagraphDelta} from "./formatting.js";
import { StructuredClipboard } from "./clipboard.js";
import { RhwpAdapter, type BodyLine, type NavigationRect } from "./adapter.js";
import { History, HistoryRestoreError, type EditOutcome } from "./history.js";
import {formatHistorySelection, historySelection} from "./history-selection.js";
import { prepareCharacterDelta } from "./character-count-delta.js";
import { applyStyleAt, observeStyle, styleAt } from "./style-observation.js";
import {type Selection, type Position, type Command, type Props, type Run, type SelectionReference, type ParagraphTarget, copy, start, ordered, crossSectionBounds, isTextRangeFormatCommand, sameContainer, samePosition, paraIndex, withPara, sameTable, cellPath, nested} from "./model.js";
import type {ExecutionCapture, PreparedEdit} from "./prepared-edit.js";
import {preparePageObjectEdit} from "./page-object-edit.js";
import {prepareTargetEdit} from "./target-edit.js";
export type WidthPreviewAdmission = (position: Position, resolved: ParagraphTarget|undefined, grid:readonly import("./model.js").CellBox[])=>WidthLookup|undefined;
// Exact Core reviewed for survivor identity in flat floating 2×1 row delete.

export class ClippedTextEdit extends Error {
  constructor() {
    super("쪽 밖으로 잘린 표 내용은 이 위치에서 편집할 수 없습니다. 쪽 안의 글자 위치를 선택하세요.");
  }
}

export class StalePointerTarget extends Error {}

export class Interaction {
  private viewFormats?: Map<string, FormatState>;
  // Producer-owned navigation projection, synchronous only. Consumers receive
  // copies; no result survives the current native-owner/layout/font fence.
  private viewLines?: Map<string, {page:number;y:number;runs:Run[]}[]>;
  private viewLineCurrent?: () => boolean;
  private viewOwners?: OwnerProjection;
  // Toolbar/menu projections ask for the same mixed state many times. Resolve
  // it once per synchronous paint, without caching across a command or input.
  withViewQueries<T>(read: (owners?:OwnerProjection) => T): T {
    if (this.viewFormats) return read(this.viewOwners);
    this.viewFormats = new Map();
    const project=()=>this.adapter.withBodyLineReadFence(current => {
      this.viewLineCurrent=current;
      this.viewOwners=new OwnerProjection(this.adapter,current);
      if(current?.())this.viewLines=new Map();
      return this.adapter.withUpdateReads(() => this.adapter.withViewQueries(()=>read(this.viewOwners)));
    });
    try { return this.adapter.nativeMutationGeneration()===undefined ? project() : this.adapter.withViewQueries(project); }
    finally { releaseScreenSelection(this.viewOwners);this.viewOwners?.close();this.viewOwners=undefined;this.viewFormats = undefined;this.viewLines=undefined;this.viewLineCurrent=undefined; }
  }
  private blockPresentation?: {
    block: () => ReturnType<Interaction["readBlockPresentation"]> | undefined;
    targets: () => ReturnType<Interaction["targets"]> | undefined;
    rect: () => ReturnType<Interaction["cursorRect"]> | undefined;
  };
  private readBlockPresentation(s: Selection) {
    // Keep the authoritative validation, using the exact same raw fragments
    // for validation, the sorted logical owners and the selection overlay.
    let boxes!: ReturnType<Interaction["cellBoxes"]>;
    this.validateSelection(s, () => { boxes = this.cellBoxes(s); });
    return {boxes, cells: uniqueCells(boxes)};
  }
  /** Display-only. Command capture, targets(), cells() and rectangles() keep
   * their original authority. No prepared result survives this callback. */
  withCellBlockPresentation<T>(read: (owners?: OwnerProjection) => T): T {
    return this.withViewQueries(owners => {
      if (this.blockPresentation) return read(owners);
      const s = this.selection, a = this.adapter;
      if ((s.kind !== "cells" && s.kind !== "table") || !owners?.isCurrent(a)) return read(owners);
      const generation = this.selectionGeneration;
      const stamp = JSON.stringify(s);
      const current = () => owners.isCurrent(a) && this.selectionGeneration === generation &&
        this.selection === s && JSON.stringify(s) === stamp;
      const scope = cellPresentationScope(current);
      const blockSlot = scope.slot<ReturnType<Interaction["readBlockPresentation"]> | undefined>();
      const targetSlot = scope.slot<ReturnType<Interaction["targets"]> | undefined>();
      const rectSlot = scope.slot<ReturnType<Interaction["cursorRect"]> | undefined>();
      const block = () => blockSlot(() => this.readBlockPresentation(s), () => undefined);
      this.blockPresentation = {
        block,
        targets: () => {
          const rows = block();
          return rows && targetSlot(() => this.blockTargets(s, rows.cells), () => undefined);
        },
        rect: () => block() && rectSlot(() => this.cursorRect(), () => undefined),
      };
      try { return read(owners); }
      finally { scope.close(); this.blockPresentation = undefined; }
    });
  }
  presentationTargets(s: Selection = this.selection): ReturnType<Interaction["targets"]> {
    const prepared = s === this.selection ? this.blockPresentation?.targets() : undefined;
    return prepared ? copy(prepared) : this.targets(s);
  }
  presentationCellCount(s: Selection) {
    const prepared = s === this.selection ? this.blockPresentation?.block() : undefined;
    return prepared ? prepared.cells.length : this.cells(s).length;
  }
  presentationRectangles(runs: (page: number) => readonly Run[], owners?: OwnerProjection): SelectionBox[] {
    const prepared = this.blockPresentation?.block();
    return prepared ? this.blockRectangles(prepared.boxes) : this.rectangles(runs, owners);
  }
  presentationCursorRect() {
    const rect = this.blockPresentation?.rect();
    return rect && copy(rect);
  }
  private assertStylePolicy(command: Command) {
    if(command.type === "style" || command.type === "style-manage") throw Error(stylesUnavailable);
  }
  private current: Selection = { kind: "caret", focus: start() };
  private reference?: SelectionReference;
  private selectionError?: unknown;
  // A repeated header has one logical address but two physical hits. Limit
  // the page witness to this selection and document revision.
  private trackHit?: {doc:RhwpAdapter["doc"];revision:number;page:number;focus:Position};
  get selection(): Selection {
    return this.current;
  }
  private selectionGeneration = 0;
  get currentSelectionGeneration() { return this.selectionGeneration; }
  /** The native write boundary is owned by Adapter. Match this existing
   * selection reference and its resolved focus too, even if a publisher
   * re-enters without advancing the selection generation. */
  cellApplySelectionWitness(committed?:SelectionReference["focus"]):()=>boolean {
    const s=this.selection,ref=this.reference,generation=this.selectionGeneration;
    if(s.kind!=="caret"||s.focus.kind!=="cell"||!ref?.focus||ref.documentId!==this.adapter.documentId)return ()=>false;
    const focus=structuredClone(s.focus), endpoint=ref.focus;
    const matchesCommitted=()=>{
      if(!committed)return true;
      const a=endpoint.target,b=committed.target,h=a.path[0],expected=b.path[0];
      return !nested(focus)&&a.path.length===1&&b.path.length===1&&!!a.targetId&&a.targetId===b.targetId&&
        a.sectionIndex===b.sectionIndex&&a.sectionIndex===focus.sec&&
        a.parentParaIndex===b.parentParaIndex&&a.parentParaIndex===focus.para&&
        endpoint.offset===committed.offset&&endpoint.offset===focus.offset&&
        h.controlIndex===expected.controlIndex&&h.controlIndex===focus.control&&
        h.cellIndex===expected.cellIndex&&h.cellIndex===focus.cell&&
        h.cellParaIndex===expected.cellParaIndex&&h.cellParaIndex===focus.cellPara;
    };
    return ()=>this.selection===s&&this.reference===ref&&this.selectionGeneration===generation&&samePosition(s.focus,focus)&&
      (!committed||(ref.focus===endpoint&&!this.selectionError&&matchesCommitted()));
  }
  /** QA only: use the native target already captured by the selection setter.
   * This is evidence of a mounted selection, not command authorization. */
  qaCellTarget() {
    const s=this.selection,ref=this.reference,focus=ref?.focus,target=focus?.target,a=this.adapter,
      doc=a.doc,generation=this.selectionGeneration,docId=a.documentId;
    if(s.kind!=="cells"||!target||ref?.documentId!==docId||focus.offset!==s.focus.offset||
       !samePosition(s.focus,a.fromPath(target.sectionIndex,target.parentParaIndex,target.path,focus.offset)))return;
    const position=structuredClone(s.focus);
    return {target:structuredClone(target),position,phase:s.phase,generation,docId,
      current:()=>a.doc===doc&&a.documentId===docId&&this.reference===ref&&
        this.selectionGeneration===generation&&this.selection===s&&samePosition(s.focus,position)};
  }
  private set selection(value: Selection) { this.setSelection(value); }
  private setSelection(value: Selection, clickReference?:SelectionReference) {
    this.selectionGeneration++;
    this.trackHit=undefined;
    this.resetBlockSequence();
    this.current = value;
    this.selectionCaretOrigin = undefined;
    this.reference = undefined;
    this.selectionError = undefined;
    try {
      this.reference = clickReference ?? this.adapter.captureSelection(value);
    } catch (error) {
      this.selectionError = error;
    }
  }
  /** @internal Read-only fastpath gate, never repairs or captures a reference. */
  menuCaretReferenceMatches(s:Selection):boolean {
    const ref=this.reference;
    if(s!==this.current || this.selectionError || !ref?.focus || s.kind!=="caret") return false;
    try {
      const resolved=this.adapter.resolveSelection(ref);
      return s===this.current && ref===this.reference && resolved.kind==="caret" && samePosition(s.focus,resolved.focus);
    } catch { return false; }
  }
  /** @internal Bind a grid before its read to one stable native paragraph owner.
   * The existing reference resolver supplies the actual token and path; no new
   * native lookup is added to the toolbar. This is never a permission receipt. */
  tableDisplayGridOwner(kind:"caret"|"table") {
    const a=this.adapter,s=this.selection,ref=this.reference,h=this.history,endpoint=ref?.focus;
    if(s.kind!==kind||s.focus.kind!=="cell"||nested(s.focus)||s.focus.sec!==0||
       !ref||!endpoint?.target?.targetId||ref.documentId!==a.documentId||endpoint.offset!==s.focus.offset||
       this.selectionError||a.scope!=="edit"||a.documentLocked||a.viewerOnlyReason)return;
    const target=endpoint.target,ownerId=target.targetId,focus={...s.focus},gen=this.selectionGeneration;
    const stamp=JSON.stringify(target),read=a.tablePreviewFence(),native=a.cursorOwnerReadWitness();
    const doc=a.doc,id=a.documentId,rev=a.revision;
    const currentHistory=h.checkpoint();
    let open=true;
    const sameOwner=()=>this.adapter===a&&a.doc===doc&&a.documentId===id&&a.revision===rev&&
      native?.()!==false&&
      this.selection===s&&s.kind===kind&&samePosition(s.focus,focus)&&this.reference===ref&&ref.documentId===id&&
      ref.focus===endpoint&&endpoint.target===target&&endpoint.offset===focus.offset&&JSON.stringify(target)===stamp&&
      this.selectionGeneration===gen&&!this.selectionError&&a.scope==="edit"&&!a.documentLocked&&!a.viewerOnlyReason&&
      !a.transientEdit&&!a.hasPendingLocalBodyFlow()&&this.history===h&&currentHistory();
    const current=()=>open=open&&read()&&sameOwner();
    const matches=(p:Position,resolved:ParagraphTarget|undefined)=>{
      const hop=resolved?.path?.[0];
      open=current()&&samePosition(p,focus)&&resolved?.targetId===ownerId&&resolved.sectionIndex===focus.sec&&
        resolved.parentParaIndex===focus.para&&resolved.path.length===1&&hop?.controlIndex===focus.control&&
        hop.cellIndex===focus.cell&&hop.cellParaIndex===focus.cellPara;
      return open;
    };
    if(current())return {current,sameOwner,matches,retire:()=>{open=false;},focusIs:(p:Position)=>current()&&samePosition(p,focus),ref};
  }
  /** @internal The passive batch grid already belongs to this pre-read owner. */
  passiveTableObjectBatchFence(view:()=>string|undefined,owner:NonNullable<ReturnType<Interaction["tableDisplayGridOwner"]>>):(()=>boolean)|undefined {
    const a=this.adapter;
    if(!owner.current()||!a.passiveOwnerBatchAvailable()||a.hasCurrentCursorModelRead())return;
    const v=view();if(v===undefined||!owner.current())return;
    let target:ParagraphTarget|undefined;
    let resolved:Selection;
    try {resolved=a.resolveSelection(owner.ref,t=>{target=t;});}
    catch{throw new PassiveOwnerBatchRetired();}
    if(resolved.kind!=="table"||!owner.matches(resolved.focus,target))throw new PassiveOwnerBatchRetired();
    let open=true;
    return ()=>open=open&&view()===v&&owner.current();
  }
  private resolveCurrent(s: Selection, observeFocus?: (target:ParagraphTarget)=>void) {
    if (s !== this.current) return;
    if (this.selectionError) throw this.selectionError;
    if (this.reference)
      Object.assign(s, this.adapter.resolveSelection(this.reference,observeFocus));
  }
  readonly clipboard = new StructuredClipboard();
  private extending = false;
  private columnGoal: number | undefined;
  get block() { return this.extending; }
  private set block(value: boolean) { this.extending = value; }
  get preferredX() { return this.columnGoal; }
  private set preferredX(value: number | undefined) { this.columnGoal = value; }
  private tabRow?: { selection: Selection; row: number };
  private visualCaret?: { documentId: string; revision: number; generation: number;
    focus: Position; rect: NavigationRect; line?: BodyLine };
  private selectionCaretOrigin?: { documentId: string; revision: number; selection: string;
    anchor: Position; rect: NavigationRect; line: BodyLine };
  private allSelectionOrigin?: { documentId: string; revision: number; selection: string; focus: Position };
  private allSelectionFocus() {
    const origin = this.allSelectionOrigin;
    if (origin && origin.documentId === this.adapter.documentId && origin.revision === this.adapter.revision &&
        origin.selection === JSON.stringify(this.selection)) return origin.focus;
    this.allSelectionOrigin = undefined;
    return undefined;
  }
  private currentVisualCaret() {
    const v = this.visualCaret;
    if (v && v.documentId === this.adapter.documentId && v.revision === this.adapter.revision &&
        v.generation === this.selectionGeneration && samePosition(v.focus, this.selection.focus)) return v;
    this.visualCaret = undefined;
    return undefined;
  }
  private rememberVisualCaret(rect: NavigationRect, line?: BodyLine) {
    // Resolving a selection can rebuild the same logical cell path with a
    // different field order. Keep its painted line until the target changes.
    this.visualCaret = { documentId: this.adapter.documentId, revision: this.adapter.revision,
      generation: this.selectionGeneration, focus: copy(this.selection.focus), rect, line };
  }
  cursorRect() {
    const all = this.allSelectionFocus();
    if (all) return this.currentVisualCaret()?.rect ?? this.adapter.rect(all);
    const s0=this.selection;
    if(s0.kind==='objects'){
      const frame=objectFrame(this.adapter,s0.members.at(-1)!);
      if(frame)return {pageIndex:frame.page,x:frame.x,y:frame.y,width:frame.w,height:frame.h};
    }
    const object = pictureSelectionRect(this.adapter, this.selection);
    if (object) return object;
    const s=this.selection, a=this.adapter;
    if(s.kind==='object'&&s.focus.kind==='body'&&!s.textbox){
      const {sec,para}=s.focus;
      try{
        const query=a.call('getShapeBBox',sec,para,s.control);
        const frame=objectFrame(a,{sec,para,control:s.control,page:query.pageIndex});
        if(frame)return {pageIndex:frame.page,x:frame.x,y:frame.y,height:frame.h};
      }catch{/* Regular body caret lookup remains available for other controls. */}
    }
    const current=this.currentVisualCaret()?.rect ?? this.trailingCellCaretRect(s) ?? a.rect(s.focus);
    if(s.kind!=='caret'||s.tableContinuation===undefined||s.focus.kind!=='body')return current;
    const slot=a.inline(s.focus).find(t=>t.controlIndex===s.tableContinuation);
    const onPage=slot?.boxes.filter(box=>box.pageIndex===current.pageIndex);
    if(!onPage?.length)return current;
    const first=a.rect({...s.focus,offset:0});
    const end=Math.max(...onPage.map(box=>box.y+box.h));
    const page=a.readLayout('getPageInfo',current.pageIndex);
    if(first.pageIndex!==current.pageIndex||end+first.height>page.height)return current;
    return {...current,x:first.x,y:end,height:first.height};
  }
  private wrappedSpaceBoundary(p: Position, offset: number, line: BodyLine) {
    if (p.kind !== "body" || offset !== line.charEnd || line.charStart >= offset ||
        line.lineIndex + 1 >= line.lineCount || Array.from(this.adapter.text(p))[offset - 1] !== " ") return;
    const a = this.adapter;
    const downstream = a.bodyLine({...p, offset: a.logical(p, offset)});
    if (downstream.lineIndex !== line.lineIndex + 1 || downstream.charStart !== offset) return;
    return downstream;
  }
  private moveBodyLine(key: string, selecting: boolean): boolean {
    const a = this.adapter, p = this.selection.focus;
    if (p.kind !== "body" || !["Home", "End", "ArrowUp", "ArrowDown"].includes(key) || a.hasBodyLayoutObject(p))
      return false;
    const context = { documentId: a.documentId, revision: a.revision, selection: JSON.stringify(this.selection) };
    const v = this.currentVisualCaret();
    const current = a.bodyLine(p);
    // An explicit End can share an offset with the next line. Do not invent
    // offset-only affinity or moveVertical's source-line policy at that boundary.
    if (v && (!v.line || ((key === "ArrowUp" || key === "ArrowDown") &&
        v.line.lineIndex !== current.lineIndex))) return false;
    let position: Position, rect: NavigationRect, line: BodyLine | undefined, preferred: number | undefined;
    if (key === "Home" || key === "End") {
      line = v?.line ?? current;
      ({ position, rect } = a.bodyLineEdge(p, line, key === "End"));
      if (key === "End" && this.wrappedSpaceBoundary(p, line.charEnd, line)) {
        position = {...p, offset: a.logical(p, line.charEnd - 1)};
        rect = a.navigationRect(a.rect(position));
      }
    } else {
      const result = a.bodyVertical(p, key === "ArrowUp" ? -1 : 1, this.preferredX ?? v?.rect.x ?? -1);
      if (!result) return false;
      // Core body-only navigation cannot resolve a caret inside an inline table.
      // Use the existing cell boxes/layout path when the destination hosts one.
      if (a.hasBodyLayoutObject(result.position)) return false;
      ({ position, rect } = result); preferred = result.preferredX;
      const candidate = a.bodyLine(position);
      const offset = a.textOffset(position);
      const sharesStart = candidate.lineIndex > 0 && offset === candidate.charStart;
      const sharesEnd = candidate.lineIndex + 1 < candidate.lineCount && offset === candidate.charEnd;
      // A logical offset inside just one line identifies it even when Core's
      // line-edge and insertion rectangles use different vertical metrics.
      if (!sharesStart && !sharesEnd) line = candidate;
      else {
        // At a shared wrap offset, keep the returned rectangle and only
        // record affinity when it agrees with the explicit line edge.
        const edge = a.bodyLineEdge(position, candidate, false).rect;
        if (edge.pageIndex === rect.pageIndex && edge.y === rect.y) line = candidate;
      }
    }
    if (context.documentId !== a.documentId || context.revision !== a.revision ||
        context.selection !== JSON.stringify(this.selection)) throw Error("줄 탐색 대상이 변경되었습니다.");
    this.point(position, selecting);
    this.preferredX = preferred;
    this.rememberVisualCaret(rect, line);
    return true;
  }
  // Existing Core visual edges retain the affinity of a wrapped screen line.
  // This is selection only: no transaction, document property or History entry.
  selectVisualLine(p: Position, lineIndex: number, origin?: {position:Position;lineIndex:number}) {
    const a=this.adapter;
    a.validate(p);
    if(p.kind!=="body"||a.hasBodyLayoutObject(p))throw Error("지원되는 본문 글줄을 선택하세요.");
    const line=a.bodyLine(p);
    if(line.lineIndex!==lineIndex)throw Error("화면 줄이 변경되었습니다. 다시 선택하세요.");
    let start=a.bodyLineEdge(p,line,false),end=a.bodyLineEdge(p,line,true);
    if(origin){
      a.validate(origin.position);
      if(origin.position.kind!=='body'||a.hasBodyLayoutObject(origin.position))throw Error('시작 글줄이 변경되었습니다.');
      const from=a.bodyLine(origin.position);
      if(from.lineIndex!==origin.lineIndex)throw Error('시작 글줄이 변경되었습니다.');
      const reverse = origin.position.sec === p.sec
        ? ordered(origin.position,p)[0]===p&&!samePosition(origin.position,p)
        : p.sec < origin.position.sec;
      start=a.bodyLineEdge(origin.position,from,reverse);end=a.bodyLineEdge(p,line,!reverse);
    }
    this.point(start.position);this.point(end.position,true);this.block=false;
    const identity={documentId:a.documentId,revision:a.revision,selection:JSON.stringify(this.selection)};
    this.selectionCaretOrigin={...identity,anchor:copy(start.position),rect:start.rect,line:origin?a.bodyLine(origin.position):line};
    this.rememberVisualCaret(end.rect, line);
  }
  private typingProps: Props = {};
  get typing() { return this.typingProps; }
  private set typing(value: Props) { this.typingProps = value; }
  readonly history: History;
  constructor(readonly adapter: RhwpAdapter, mode: "normal" | "composition" = "normal") {
    this.history = new History(adapter, mode === "composition");
  }
  // A command can temporarily address several owners. Only its final edit or
  // a user focus change ends extension and clears the horizontal caret goal.
  // All paths still publish through the live reference/generation boundary.
  retarget(value: Selection) {
    this.setSelection(value);
  }
  finishSelection(value: Selection, typing: Props = {}) {
    this.pointSelection(value, undefined, typing);
    this.block = false;
  }
  continueTyping(typing: Props) {
    this.block = false;
    this.preferredX = undefined;
    this.typing = typing;
  }
  setTypingFormat(typing: Props) { this.typing = typing; }
  endExtension() {
    this.resetBlockSequence();
    this.block = false;
  }
  captureEditingState(): EditingState {
    return {selection: copy(this.selection), typing: copy(this.typing),
      block: this.block, preferredX: this.preferredX};
  }
  restoreEditingState(state: EditingState) {
    this.setSelection(state.selection);
    this.typing = state.typing;
    this.block = state.block;
    this.preferredX = state.preferredX;
  }
  /** @internal An isolated Markdown draft gets its own selection and History. */
  createDraftEditor(adapter: RhwpAdapter) {
    return new Interaction(adapter);
  }
  refreshFontGeometry() {
    // Font supply changes derived geometry, never selection offsets or History.
    this.visualCaret = undefined;
    this.selectionCaretOrigin = undefined;
    this.preferredX = undefined;
  }
  reset() {
    this.finishSelection({ kind: "caret", focus: start() });
  }
  /** @internal Replacement rollback preserves the original references. The
   * selection setter must run before block/typing/preferredX are restored. */
  captureDocumentReplacementRollback() {
    const state = {
      selection: this.selection,
      block: this.block,
      typing: this.typing,
      preferredX: this.preferredX,
    };
    return () => { this.restoreEditingState(state); };
  }
  private pointerOrigin?: {documentId:string;revision:number;page:number;x:number;y:number;focus:Position;selection:string;nativeCellCaret?:NavigationRect};
  private clickScope?:{page:number;view:()=>boolean;entry:number;attempted:boolean;
    target?:ClickedTableTarget;selection?:Selection;published?:number; gripZero?:boolean;retired:boolean; note:(reason:string)=>void};
  /** Same pointer stack only: never carries a snapshot into the next input,
   * menu action, pointerup, MutationObserver or deferred page callback. */
  withClickedTablePointer(page:number,view:()=>boolean,note:(reason:string)=>void,run:()=>void) {
    if(this.clickScope){this.clickScope.retired=true;note("reentrant");return run();}
    const scope={page,view,note,entry:this.selectionGeneration,attempted:false,retired:false};
    this.clickScope=scope;
    try {run();}
    finally {this.clickScope=undefined;}
  }
  clickedTableDisplay() {
    const scope=this.clickScope,t=scope?.target;
    if(!scope||!t||scope.retired)return;
    if(scope.selection!==this.selection||this.selection.kind!=="caret"||scope.published!==this.selectionGeneration||
      this.reference!==t.reference||!t.matches(this.selection.focus)||!t.current()){
      scope.retired=true;scope.note("retired-before-display");return;
    }
    return t;
  }
  clickedTableDisplayGrid(p:Position,consumer:"guides"|"grip"|"properties") {
    const t=this.clickedTableDisplay();
    if(t?.ownsTable(p)){
      const scope=this.clickScope!;
      if(consumer==="grip"&&p.kind==="cell"&&p.cell===0&&t.position.cell!==0){
        scope.gripZero??=this.adapter.doc.getCellParagraphCount(p.sec,p.para,p.control,0)>0;
        if(!scope.gripZero||this.clickedTableDisplay()!==t)return;
      }
      const grid=t.grid();
      if(grid&&this.clickedTableDisplay()===t){this.clickScope?.note("grid-"+consumer);return grid;}
    }
  }
  /** Read-only presentation only. Command assertEditable() is untouched. */
  clickedTableDisplayChecks() {
    const t=this.clickedTableDisplay();
    if(!t)return;
    const a=this.adapter;
    const matches=(p:Position)=>this.clickedTableDisplay()===t&&t.matches(p);
    this.clickScope?.note("admission-reader");
    return {
      validate:(p:Position)=>{if(!matches(p))a.validate(p);},
      check:(p:Position)=>{
        if(!matches(p))return a.assertEditable(p);
        if(t.cellProtected)throw Error("보호된 셀은 편집할 수 없습니다.");
      },
    };
  }
  pointer(page: number, x: number, y: number, extend = false, start = false) {
    const a = this.adapter, drag = start ? undefined : this.pointerOrigin;
    // Only a continuous pointer gesture may restore its original scalar caret.
    // F5/Shift-click or any unrelated selection change keeps its own anchor.
    const cellDrag = extend && drag && drag.focus.kind === 'cell' &&
      drag.documentId === a.documentId && drag.revision === a.revision &&
      drag.selection === JSON.stringify(this.selection) ? drag : undefined;
    const origin = cellDrag && this.selection.kind === 'cells' ? cellDrag.focus :
      "anchor" in this.selection ? this.selection.anchor : this.selection.focus;
    const context = { documentId: a.documentId, revision: a.revision,
      selection: JSON.stringify(this.selection) };
    const cellClick = start && !extend;
    const hit = a.hitWithRect(page,x,y,!!this.clickScope&&cellClick);
    let p = hit.position;
    if (extend && origin.kind === "body" && p.kind === "cell") {
      const rootControl = cellPath(p)[0].controlIndex;
      const table = a.inline(p).find(t => t.controlIndex === rootControl);
      if (table) {
        // Extending a body block into an inline table includes its one logical
        // slot, irrespective of which nested cell or horizontal half was hit.
        // A selection originating inside a cell keeps the existing cell policy.
        const before = origin.sec < p.sec || (origin.sec === p.sec &&
          (origin.para < p.para || (origin.para === p.para && origin.offset <= table.offset)));
        p = {
          kind: "body",
          sec: p.sec,
          para: p.para,
          offset: table.offset + (before ? 1 : 0),
        };
      }
    }
    if (context.documentId !== a.documentId || context.revision !== a.revision ||
        context.selection !== JSON.stringify(this.selection)) throw new StalePointerTarget("클릭 대상이 변경되었습니다.");
    if (hit.repeatedHeader) {
      if (cellClick) this.pointerOrigin = undefined;
      const dragStart = cellDrag?.focus;
      // Only a live drag starting in this table may extend through its display
      // copy. The actual destination is the owned bottom-right grid cell.
      if (dragStart?.kind !== "cell" || p.kind !== "cell" ||
          !sameTable(dragStart, p) || nested(dragStart)) return;
      const {rowCount, colCount} = a.readLayout("getTableDimensions",
        dragStart.sec, dragStart.para, dragStart.control);
      const last = new Set(a.cells(dragStart).filter(cell =>
        cell.row + cell.rowSpan === rowCount && cell.col + cell.colSpan === colCount)
        .map(cell => cell.cellIdx));
      if (last.size !== 1) return;
      p = {...dragStart, cell: last.values().next().value!, cellPara: 0, offset: 0};
    }
    if (extend && !drag && this.selection.kind === "caret" && samePosition(this.selection.focus, p)) return;
    if(extend&&origin.kind==='cell'&&origin.textbox&&!sameContainer(origin,p))return;
    if(extend&&origin.kind==='cell'&&!origin.textbox){
      let cell=p.kind==='cell'?p:undefined;
      if(cell&&!sameTable(origin,cell)){
        const source=cellPath(origin),target=cellPath(cell),depth=source.length;
        if(cell.sec===origin.sec&&cell.para===origin.para&&target.length>=depth&&JSON.stringify(target.slice(0,depth-1))===JSON.stringify(source.slice(0,-1))&&target[depth-1].controlIndex===source[depth-1].controlIndex)
          cell=a.fromPath(origin.sec,origin.para,target.slice(0,depth).map((e,i)=>i===depth-1?{...e,cellParaIndex:0}:e),0) as Extract<Position,{kind:'cell'}>;
      }
      if(!cell||!sameTable(origin,cell)){
        const boxes=a.cells(origin);const nearest=boxes.filter(b=>b.pageIndex===page).sort((u,v)=>{
          const dist=(b:typeof u)=>Math.max(b.x-x,0,x-b.x-b.w)**2+Math.max(b.y-y,0,y-b.y-b.h)**2;
          return dist(u)-dist(v);
        })[0];
        if(nearest)cell={...origin,cell:nearest.cellIdx,cellPara:0,offset:0};
      }
      if(cell&&sameTable(origin,cell)&&(cell.cell!==origin.cell||hit.repeatedHeader)){
        const candidate=cellBlock(origin,cell,2);
        this.validateSelection(candidate);this.finishSelection(candidate);
        this.pointerOrigin=cellDrag?{...cellDrag,selection:JSON.stringify(candidate)}:undefined;return;
      }
      if(this.selection.kind==='cells'&&cell&&sameTable(origin,cell)){
        // Re-entering the source cell resumes the actual text hit, not a sticky
        // single-cell block or its normalized offset0. No fabricated endpoint.
        const candidate:Selection=cellDrag&&sameContainer(origin,p)
          ? samePosition(origin,p)?{kind:'caret',focus:copy(origin)}
            :{kind:'text',anchor:copy(origin),focus:copy(p)}
          :cellBlock(origin,cell,2);
        this.validateSelection(candidate);this.selection=candidate;this.visualCaret=undefined;
        this.pointerOrigin=cellDrag?{...cellDrag,selection:JSON.stringify(candidate)}:undefined;return;
      }
      // Crossing a child control or leaving the table must not reset a parent
      // drag into that other owner. Resume text hits only in the origin cell;
      // another real cell above already becomes an exact cell block.
      if(!sameContainer(origin,p))return;
    }
    if (extend && origin.kind === 'cell' && !sameContainer(origin,p) &&
        ownsMixedCellPictureHit(a,origin,page,x,y)) {
      // Retain the real cell anchor while crossing its inline image. Resume
      // from Core's next valid cell text hit; image endpoints/affinity are not
      // represented by fabricated offsets or an enclosing-body selection.
      return;
    }
    if (extend && drag && drag.documentId === a.documentId && drag.revision === a.revision &&
        drag.page === page && samePosition(drag.focus, p) && samePosition(origin, p)) {
      const row = inlineCellPicture(a, p);
      if (row) {
        const selection: Selection = {kind:'object',focus:copy(row.focus),control:row.control};
        if (inlineCellPictureBoxes(a, selection).some(b => crossesPicture(b,page,drag.x,drag.y,x,y))) {
          this.selection = selection; this.visualCaret = undefined; this.typing = {}; this.preferredX = undefined;
          return;
        }
      }
    }
    const trailing = !extend && p.kind === "cell" && samePosition(p, hit.position)
      ? this.clickedAfterCellTable(p, hit.cellCaret, hit.nativeCellCaret) : undefined;
    const scope=this.clickScope;
    let scoped=false;
    if(scope&&!scope.retired&&!scope.attempted&&start&&!extend&&!trailing&&scope.page===page&&scope.entry===this.selectionGeneration){
      scope.attempted=true;
      const read=prepareClickedTable(a,p,page,x,y,hit.tableWitness,scope.view,scope.note);
      if(scope.retired||scope.entry!==this.selectionGeneration||!scope.view()){
        scope.note("stale-before-install");
        throw new StalePointerTarget("클릭 대상이 변경되었습니다.");
      }
      if("target" in read&&read.target.current()){
        const target=read.target;
        const selected:Selection={kind:"caret",focus:p};
        this.pointSelection(selected,target.reference);
        scope.target=target;scope.selection=selected;scope.published=this.selectionGeneration;
        scope.note("selected-local");scoped=true;
      }else scope.note("reason" in read?read.reason:"selection-changed");
    }
    if(!scoped) {
      if (trailing) this.pointSelection({kind:"caret",focus:p,afterCellTable:trailing.table});
      else this.point(p, extend && !(cellDrag && samePosition(cellDrag.focus,p)));
    }
    if(start&&!extend&&hit.rootTableHitPage!==undefined&&samePosition(p,this.selection.focus))
      this.trackHit={doc:a.doc,revision:a.revision,page:hit.rootTableHitPage,focus:copy(p)};
    this.pointerOrigin = extend ? drag && {...drag,selection:JSON.stringify(this.selection)}
      : {documentId:a.documentId,revision:a.revision,page,x,y,focus:copy(p),selection:JSON.stringify(this.selection),
        nativeCellCaret:samePosition(p,hit.position) ? hit.nativeCellCaret : undefined};
    if (!extend) this.block = false;
    const visual = trailing?.rect ?? hit.rect;
    if (visual && samePosition(p, hit.position)) this.rememberVisualCaret(visual, hit.line);
  }
  point(p: Position, extend = false) {
    this.pointerOrigin = undefined;
    this.adapter.validate(p);
    const old = this.selection;
    const anchor = "anchor" in old ? old.anchor : old.focus;
    const bodyAcross = p.kind === "body" && anchor.kind === "body" &&
      typeof this.adapter.doc.deleteBodySectionRange === "function";
    this.pointSelection(extend && (sameContainer(anchor, p) || bodyAcross)
      ? {kind:"text",anchor:copy(anchor),focus:p}
      : {kind:"caret",focus:p});
  }
  selectPointerRange(anchor: Position, focus: Position, cellParagraphTable?: number) {
    if (cellParagraphTable === undefined) {
      this.point(anchor);
      this.point(focus, true);
    } else {
      this.pointSelection({kind:"text", anchor, focus, cellParagraphTable});
    }
    this.block = false;
  }
  private pointSelection(selection:Selection,reference?:SelectionReference,typing: Props = {}) {
    this.pointerOrigin=undefined;
    this.allSelectionOrigin=undefined;
    this.visualCaret=undefined;
    this.setSelection(selection,reference);
    this.preferredX=undefined;
    this.typing=typing;
  }
  cells(s: Selection = this.selection) {
    this.resolveCurrent(s);
    // A paginated cell has several paint boxes but is one mutation target.
    return uniqueCells(this.cellBoxes(s));
  }
  hasMultipleSelectedCells(s: Selection = this.selection) {
    return s.kind === "cells" && this.cells(s).length > 1;
  }
  private cellBoxes(s: Selection = this.selection,
    observeFullGrid?: (grid: ReturnType<RhwpAdapter["cells"]>) => void) {
    if (s.kind !== "cells" && s.kind !== "table") return [];
    const all = this.adapter.selectionCells(s);
    observeFullGrid?.(all);
    return selectedBlockCells(all, s);
  }
  targets(s: Selection = this.selection): {
    p: Position;
    end: number;
  }[] {
    const a = this.adapter;
    if (s.kind === "object" || s.kind === "objects") throw Error("개체 서식은 아직 지원하지 않습니다.");
    if (s.kind === "cells" || s.kind === "table")
      return this.blockTargets(s, this.cells(s));
    if (s.kind === "caret") return [{ p: s.focus, end: s.focus.offset }];
    const [from, to] = ordered(s.anchor, s.focus);
    const bodyTargets = Array.from(
      { length: paraIndex(to) - paraIndex(from) + 1 },
      (_, i) => {
        const p = {
          ...withPara(from, paraIndex(from) + i),
          offset: i === 0 ? from.offset : 0,
        };
        return {
          p,
          end: paraIndex(p) === paraIndex(to) ? to.offset : a.length(p),
        };
      },
    );
    return bodyTargets.flatMap((t) => {
      if (t.p.kind !== "body") return [t];
      const cells = a
        .inline(t.p)
        .filter((table) => table.offset >= t.p.offset && table.offset < t.end)
        .flatMap((table) =>
          this.targets({
            kind: "table",
            focus: {
              kind: "cell",
              sec: t.p.sec,
              para: t.p.para,
              control: table.controlIndex,
              cell: 0,
              cellPara: 0,
              offset: 0,
            },
          }),
        );
      return [t, ...cells];
    });
  }
  private blockTargets(s: Extract<Selection, {kind:"cells" | "table"}>,
    cells: ReturnType<Interaction["cells"]>): ReturnType<Interaction["targets"]> {
    const a = this.adapter;
    return cells.flatMap((c) =>
        Array.from(
          {
            length: a.count({
              ...s.focus,
              cell: c.cellIdx,
              cellPara: 0,
              offset: 0,
            }),
          },
          (_, cellPara) => {
            const p: Position = {
              ...s.focus,
              cell: c.cellIdx,
              cellPara,
              offset: 0,
            };
            return { p, end: a.length(p) };
          },
        ),
      );
  }
  private inlineTableParagraph(s: Selection): Position | undefined {
    const p = s.focus;
    if (s.kind === "text" && p.kind === "body" && s.anchor.kind === "body" &&
        p.sec === s.anchor.sec && p.para === s.anchor.para) {
      const [from, to] = ordered(s.anchor, p);
      if (this.adapter.inline(p).some(table => from.offset <= table.offset && table.offset < to.offset))
        return {...p, offset:0};
    }
    if (s.kind !== "table" || p.kind !== "cell" || nested(p)) return;
    const {treatAsChar} = this.adapter.readModel("getTableProperties", p.sec, p.para, p.control);
    if (treatAsChar) return {kind:"body", sec:p.sec, para:p.para, offset:0};
  }
  formatSelectionTargets(s: Selection = this.selection): ReturnType<Interaction["targets"]> {
    const sections = crossSectionTextSegments(this.adapter, s);
    if (!sections) return this.targets(s);
    return sections.flatMap(([anchor, focus]) => {
      const segment = {kind: "text", anchor, focus} as const;
      this.assertSupportedSelection(segment);
      return this.targets(segment);
    });
  }
  private formatTargets(kind: FormatKind, s: Selection, prepared?:ReturnType<Interaction["targets"]>) {
    if (kind === "cell") {
      if (s.focus.kind !== "cell" || s.focus.textbox || nested(s.focus))
        throw Error("일반 표 셀을 선택하세요.");
      const p = s.focus;
      const cells =
        s.kind === "cells" || s.kind === "table"
          ? this.cells(s)
          : [{ cellIdx: p.cell }];
      return cells.map((c) => ({
        p: { ...p, cell: c.cellIdx, cellPara: 0, offset: 0 } as Position,
        end: 0,
      }));
    }
    const end = s.kind === "text" ? (crossSectionBounds(s) ?? ordered(s.anchor, s.focus))[1] : undefined;
    return (prepared ?? this.formatSelectionTargets(s)).filter(t => {
      const stopsAtStart = end?.offset === 0 && sameContainer(t.p, end) &&
        paraIndex(t.p) === paraIndex(end) && s.kind === "text" && !samePosition(s.anchor, s.focus);
      if (kind === "paragraph") {
        // A body text range owns the host paragraphs, not paragraphs inside their tables.
        const bodyRange = s.kind === "text" && s.anchor.kind === "body" && s.focus.kind === "body";
        return !stopsAtStart && (!bodyRange || t.p.kind === "body");
      }
      if (s.kind === "caret") return true;
      if (s.kind !== "text" && t.p.kind === "cell") return true;
      if (stopsAtStart) return false;
      // A selected empty paragraph carries the format for its next input,
      // even though it has no character range to pass to Core.
      return this.adapter.textOffset(t.p, t.end) > this.adapter.textOffset(t.p) ||
        (s.kind === "text" && t.end === 0 &&
          (t.p.kind === "cell" ? this.adapter.length(t.p) === 0 : this.adapter.isEmptyBodyParagraph(t.p)));
    });
  }

  private formatSamples(
    kind: FormatKind,
    t: { p: Position; end: number },
  ): any[] {
    const a = this.adapter;
    if (kind === "cell") return [a.cellProps(t.p)];
    if (kind === "paragraph") return [a.paraProps(t.p)];
    const from = a.textOffset(t.p),
      end = a.textOffset(t.p, t.end);
    if (this.viewFormats && end > from) {
      // The existing range getter covers every character, including mixed
      // formatting. UI projections need one sample per shape run, not one
      // WASM/JSON crossing per selected character. Commands keep their path.
      const runs: { startOffset: number; endOffset: number; charShapeId: number }[] =
        t.p.kind === "body"
          ? a.readModel("getCharShapeRuns", t.p.sec, t.p.para, from, end)
          : a.readModel("getCharShapeRunsInCellByPath", t.p.sec, t.p.para, a.path(t.p), from, end);
      let next = from;
      const samples = runs.map(run => {
        if (run.startOffset !== next || !Number.isSafeInteger(run.endOffset) ||
            run.endOffset <= next || run.endOffset > end)
          throw Error("선택한 글자 모양 구간을 확인할 수 없습니다.");
        next = run.endOffset;
        const props = a.charProps({ ...t.p, offset: a.logical(t.p, run.startOffset) });
        if (props.charShapeId !== run.charShapeId)
          throw Error("선택한 글자 모양 참조가 일치하지 않습니다.");
        return props;
      });
      if (next !== end) throw Error("선택한 글자 모양 범위가 일치하지 않습니다.");
      return samples;
    }
    return Array.from({ length: Math.max(1, end - from) }, (_, n) =>
      a.charProps({ ...t.p, offset: a.logical(t.p, from + n) }),
    );
  }
  formatState(kind: FormatKind, s: Selection = this.selection): FormatState {
    if (!this.viewFormats || (this.adapter.nativeMutationGeneration()!==undefined && !this.viewOwners?.isCurrent(this.adapter)))
      return this.readFormatState(kind, s);
    const key = JSON.stringify([this.adapter.documentId, this.adapter.revision, this.adapter.nativeMutationGeneration(), kind, s, this.typing]);
    let state = this.viewFormats.get(key);
    if (!state) {
      state = this.readFormatState(kind, s);
      this.viewFormats.set(key, state);
    }
    return copy(state);
  }
  /** @internal Retired display reads may not replay an already prepared value. */
  freshDisplayFormat(kind:FormatKind):FormatState {return this.readFormatState(kind,this.selection);}
  /** Read-only visible values at a current canonical caret. No admission is cached.
   * Global canonical resolution remains on every real command. Local ID is only
   * compared with an already captured canonical endpoint, never stored as one. */
  currentCaretDisplayFormat(kind:FormatKind):FormatState|undefined {
    const a=this.adapter,s=this.selection,ref=this.reference;
    if(kind==="cell"||s.kind!=="caret"||s.focus.kind!=="cell"||nested(s.focus)||
       this.selectionError||!ref?.focus||ref.documentId!==a.documentId||a.transientEdit||
       a.hasPendingLocalBodyFlow()||a.nativeMutationGeneration()===undefined)return;
    const p=copy(s.focus),t=ref.focus.target,hop=t.path[0],generation=this.selectionGeneration;
    if(t.sectionIndex!==p.sec||t.parentParaIndex!==p.para||t.path.length!==1||
       hop.controlIndex!==p.control||hop.cellIndex!==p.cell||hop.cellParaIndex!==p.cellPara||
       ref.focus.offset!==p.offset)return;
    const fence=a.tablePreviewFence();
    const current=()=>fence()&&this.selection===s&&this.reference===ref&&
      this.selectionGeneration===generation&&!this.selectionError&&samePosition(s.focus,p);
    if(!current())return;
    try {
      const native=a.displayPathIdentity(p);
      if(!native.ok||native.kind!=="cell"||native.expectedTargetId!==t.targetId||!current())return;
      // Native identity can survive earlier text deletion. Use current scalar
      // length, never the captured target's old length or a clamped offset.
      const length=a.doc.getCellParagraphLength(p.sec,p.para,p.control,p.cell,p.cellPara);
      if(!Number.isSafeInteger(length)||length<0||!Number.isSafeInteger(p.offset)||
        p.offset<0||p.offset>length||!current())return;
      const value=this.readFormatState(kind,s,[{p,end:p.offset}]);
      if(current())return value;
    }catch{/* Unsupported/retired display falls back, never grants permission. */}
  }
  presentationFormatState(kind: FormatKind): FormatState {
    // Keep exact existing aggregation. The block producer shares only input
    // geometry and target paragraphs, not a protection/command decision.
    const click=kind!=="cell"&&this.clickedTableDisplay();
    if(click){
      const s=this.selection;
      const value=this.readFormatState(kind,s,[{p:s.focus,end:s.focus.offset}]);
      if(this.clickedTableDisplay()===click){this.clickScope?.note("format-consumed");return value;}
    }
    if (kind === "cell" || !this.blockPresentation) return this.formatState(kind);
    const s = this.selection, targets = this.blockPresentation.targets();
    return targets ? this.readFormatState(kind, s, targets) : this.formatState(kind);
  }
  private readFormatState(kind: FormatKind, s: Selection, displayTargets?: ReturnType<Interaction["targets"]>): FormatState {
    return this.adapter.withUpdateReads(() => {
    if (kind === "cell" && crossSectionBounds(s)) return {};
    if (!displayTargets) this.validateSelection(s);
    // A collapsed range still has a real caret owner. Do not turn a tiny
    // pointer move / Shift reversal into an empty sample set or a stale font.
    if (s.kind === "text" && samePosition(s.anchor, s.focus))
      s = { kind: "caret", focus: s.focus };
    const targets = this.formatTargets(kind, s, displayTargets);
    const rows = targets.flatMap((t) =>
      this.formatSamples(kind, t),
    );
    if (kind === "char" && s.kind === "caret" && rows.length) {
      rows[0] = { ...rows[0], ...this.typing };
      if (typeof this.typing.fontFamily === "string")
        rows[0].fontFamilies = Array(7).fill(this.typing.fontFamily);
    }
    const displayedRows = rows.map((p) => displayed(kind, p));
    const state = mixed(displayedRows);
    if (kind === "char") state.__fontChoices = [...new Set(displayedRows.flatMap(p =>
      Array.from({length: 7}, (_, i) => p[`fontLanguage${i}`])
        .filter((name): name is string => typeof name === "string" && !!name.trim())
    ))];
    if (kind === "char" && s.kind === "caret" && typeof rows[0]?.fontFamily === "string")
      state.__caretFontFamily = rows[0].fontFamily;
    // UI-only scope metadata; imported properties remain available to Core.
    if (kind === "char")
      state.__bodyCharacterOffsetsHold = targets.some(
        (t) => t.p.kind === "body",
      );
    if (kind === "paragraph") {
      state.__bodyLineProtectionHold = targets.some(t => t.p.kind === "body");
      const host = this.inlineTableParagraph(s);
      if (host) state.alignment = this.adapter.paraProps(host).alignment;
    }
    if (kind === "cell" && s.focus.kind === "cell") {
      const selected = new Set(targets.map(t => t.p.kind === "cell" ? t.p.cell : -1));
      state.__cellLayoutHold = this.adapter.cells(s.focus).some(c => selected.has(c.cellIdx) && (c.rowSpan !== 1 || c.colSpan !== 1));
    }
    return state;
    });
  }
  paragraphAdjustmentPlan(change: ParagraphAdjustment, s: Selection = this.selection, owners?:OwnerProjection, prepared?:ReturnType<Interaction["targets"]>, checkEditable?:(p:Position)=>void) {
    this.validateSelection(s);
    if (!crossSectionBounds(s)) this.assertSupportedSelection(s,owners);
    return prepareParagraphAdjustment(this.adapter, this.formatTargets("paragraph", s, owners?.isCurrent(this.adapter)?prepared:undefined), change, checkEditable);
  }
  styleTargets(s: Selection = this.selection, queryOnly = false) {
    this.validateSelection(s);
    this.assertSupportedSelection(s);
    const targets = this.formatTargets("paragraph", s);
    for (const { p } of targets) {
      this.adapter.assertEditable(p);
      if (nested(p)) throw Error("중첩 셀 스타일 적용은 미지원입니다");
      if (!queryOnly && p.kind === "cell")
        throw Error(
          "NOT_SUPPORTED: Core22 셀 스타일 API가 스타일 ID만 바꾸고 실제 서식을 적용하지 않습니다.",
        );
    }
    return targets;
  }
  private formatPlan(kind: FormatKind, props: Props, s: Selection, borders?: CellBorderDraft) {
    const byCell = borders && kind === "cell" && s.focus.kind === "cell"
      ? cellBorderPlan(this.adapter.cells(s.focus), this.formatTargets(kind,s).map(t => (t.p as Extract<Position,{kind:"cell"}>).cell), borders)
      : undefined;
    // An inline table moves with the paragraph that contains its object slot.
    // Keep other formatting on its existing targets, including cell selections.
    const host = kind === "paragraph" && "alignment" in props ? this.inlineTableParagraph(s) : undefined;
    const {alignment, ...remaining} = props;
    const targets = host
      ? [...(Object.keys(remaining).length ? this.formatTargets(kind, s) : []), {p:host, end:0}]
      : this.formatTargets(kind, s);
    return targets
      .map((t) => {
        const requested = host ? (t.p === host ? {alignment} : remaining)
          : byCell && t.p.kind === "cell" ? {...props,...byCell.get(t.p.cell)} : props;
        const samples = this.formatSamples(kind, t);
        const delta = Object.fromEntries(
          Object.entries(requested).filter(
            ([k, v]) =>
              !samples.every((raw) => matches(kind, raw, k, v, requested)),
          ),
        );
        if (
          kind === "paragraph" &&
          ("spacingBefore" in delta || "spacingAfter" in delta) &&
          "spacingUnitScale" in props
        )
          delta.spacingUnitScale = props.spacingUnitScale;
        return {
          ...t,
          props: delta,
          paragraphTarget:
            kind === "paragraph" && nested(t.p)
              ? this.adapter.captureParagraph(t.p)
              : undefined,
        };
      })
      .filter((t) => Object.keys(t.props).length);
  }
  f5(readEpoch?: () => F5Epoch | undefined) {
    const s = this.selection, trackHit=this.trackHit;
    if (s.focus.kind !== "cell" || s.focus.textbox) return;
    let fullGridLast: number | undefined;
    if (readEpoch && s.kind === "cells" && s.phase === 2 && !nested(s.anchor) && !nested(s.focus)) {
      const a = this.adapter, native = a.doc, generation = this.selectionGeneration;
      this.validateSelection(s, () => {
        let started = false, validated = false;
        const stamp = () => {
          try {
            const value = readEpoch();
            return value && JSON.stringify(value);
          } catch { return undefined; } // optional screen witness, never validation
        };
        try {
          // Nested inside the original validation read scope, never widen it.
          a.withBodyLineReadFence(current => {
            if (!current?.()) return;
            const before = stamp();
            if (before === undefined) return;
            started = true;
            this.resolveCurrent(s);
            const owner = JSON.stringify(s);
            let last: number | undefined;
            const selected = this.cellBoxes(s, grid => {
              try {
                if (ordinaryF5Grid(s, grid)) last = uniqueCells(grid).at(-1)?.cellIdx;
              } catch { /* An unknown grid still runs the original validation and read. */ }
            });
            uniqueCells(selected);
            validated = true;
            // Only a scalar survives the original validation's return. Never
            // let geometry or permissions follow the new selection generation.
            if (last !== undefined && this.selection === s && this.selectionGeneration === generation &&
                a.doc === native && owner === JSON.stringify(s) && before === stamp() && current())
              fullGridLast = last;
          });
        } catch (error) {
          if (started && !validated) throw error; // authoritative failure
          fullGridLast = undefined;
        }
        if (!validated) this.cells(s);
      });
    } else this.validateSelection(s);
    if (s.kind !== "cells" || s.phase === 3) {
      this.finishSelection(cellBlock(s.focus,s.focus,1));
    } else if (s.phase === 1)
      this.selection = {
        ...s,
        phase: 2,
      };
    else {
      // Whole-table F5 activates the last owned logical cell. Keep the block
      // anchor and scope; Esc/re-entry then use this focus without moving text.
      const last = fullGridLast === undefined
        ? this.cells({ ...s, phase: 3 }).at(-1)
        : {cellIdx: fullGridLast};
      if (!last) throw Error("전체 선택할 표의 셀이 없습니다.");
      this.selection = {
        ...s,
        phase: 3,
        focus: { ...s.focus, cell: last.cellIdx, cellPara: 0, offset: 0 },
      };
    }
    if(trackHit && this.selection.kind==="cells" && this.selection.phase!==3 &&
        samePosition(trackHit.focus,s.focus) && sameTable(s.focus,this.selection.focus) &&
        s.focus.cell===this.selection.focus.cell)
      this.trackHit={...trackHit,focus:copy(this.selection.focus)};
    this.block = false;
  }
  extendCells() {
    const s = this.selection;
    if (s.kind !== 'cells') throw Error('셀 블록을 먼저 선택하세요.');
    this.validateSelection(s);
    if (s.phase === 1) this.selection = { ...s, phase: 2 };
    this.block = false;
  }
  startCellExtension() {
    const s=this.selection;
    if(s.focus.kind!=='cell'||!['caret','text','cells'].includes(s.kind))throw Error('표 안의 현재 셀을 먼저 선택하세요.');
    this.validateSelection(s);
    const candidate=cellBlock(s.focus,s.focus,2);
    this.validateSelection(candidate);this.finishSelection(candidate);
  }
  selectedDeleteTracks(): {row?:number;col?:number} {
    const s=this.selection;
    if(s.kind!=='cells'||nested(s.focus))return {};
    const chosen=this.cells(s), all=uniqueCells(this.adapter.cells(s.focus));
    const dim=this.adapter.readLayout('getTableDimensions',s.focus.sec,s.focus.para,s.focus.control);
    const rows=dim.rowCount,cols=dim.colCount;
    if(!Number.isSafeInteger(rows)||!Number.isSafeInteger(cols)||rows<1||cols<1||!chosen.length||
        new Set(all.map(c=>c.row+':'+c.col)).size!==all.length||
        all.some(c=>![c.row,c.col,c.rowSpan,c.colSpan].every(Number.isInteger)||
          c.row<0||c.col<0||c.rowSpan<1||c.colSpan<1||c.row+c.rowSpan>rows||c.col+c.colSpan>cols))return {};
    const area=(cells:typeof all)=>cells.reduce((sum,c)=>sum+c.rowSpan*c.colSpan,0);
    if(area(all)!==rows*cols||chosen.length===all.length) return {};
    if(all.some(c=>c.rowSpan!==1||c.colSpan!==1) &&
       !coreRuntimeHasCapability(this.adapter.doc,'structural-table-frame')) return {};
    const selected=new Set(chosen.map(c=>c.cellIdx));
    const stripe=(axis:'row'|'col',count:number,across:number)=>{
      const span=axis==='row'?'rowSpan':'colSpan';
      const first=Math.min(...chosen.map(cell=>cell[axis]));
      const end=Math.max(...chosen.map(cell=>cell[axis]+cell[span]));
      const length=end-first;
      if(length>=count||length>16||area(chosen)!==length*across||
         all.some(c=>c[axis]<end&&c[axis]+c[span]>first&&!selected.has(c.cellIdx))) return undefined;
      return length;
    };
    return {
      row:stripe('row',rows,cols),col:stripe('col',cols,rows),
    };
  }
  selectCellRows(columns=false) {
    const s = this.selection;
    if (s.kind !== 'cells') throw Error('F5로 셀 블록을 먼저 선택하세요.');
    this.validateSelection(s);
    const plan = (columns?cellColumnBlock:cellRowBlock)(this.adapter.cells(s.focus), this.cells(s).map(c => c.cellIdx));
    const candidate: Selection = { kind: 'cells', phase: 2,
      anchor: { ...s.focus, cell: plan.anchor, cellPara: 0, offset: 0 },
      focus: { ...s.focus, cell: plan.focus, cellPara: 0, offset: 0 } };
    this.validateSelection(candidate);
    if (JSON.stringify(this.cells(candidate).map(c => c.cellIdx)) !== JSON.stringify(plan.ids))
      throw Error('현재 선택 모델로 줄 전체 범위를 표현할 수 없습니다. 기존 선택을 유지합니다.');
    this.selection = candidate;
    this.block = false;
  }
  nextBodyObject(backward=false) {
    this.validateSelection(this.selection);const s=this.selection;
    if(s.kind!=='table'&&(s.kind!=='object'||s.focus.kind!=='body')||nested(s.focus))throw Error('본문 개체를 선택한 상태에서 사용하세요.');
    const a=this.adapter,control=s.kind==='table'?s.focus.control:s.control;
    const {row,owner}=adjacentBodyControl(a,s.focus,control,backward);
    const source=a.readModel('getObjects')
      .find(r=>r.para===row.para&&r.controlIndex===row.controlIndex);
    let next:Selection;
    if(source?.kind==='table')next={kind:'table',focus:{kind:'cell',...owner,control:row.controlIndex,cell:0,cellPara:0,offset:0}};
    else {const object=bodyClipboardObjects(a).find(r=>r.sec===owner.sec&&r.para===owner.para&&r.control===row.controlIndex);if(!object)throw Error('다음 개체의 기존 선택 계약을 확인할 수 없습니다.');next={kind:'object',control:row.controlIndex,focus:{kind:'body',...owner,offset:object.anchor}};}
    this.validateSelection(next);this.finishSelection(next);
  }
  moveCellNeighbour(key:string) {
    this.validateSelection(this.selection);
    const s=textSelection(this.selection),p=s.focus;
    if(p.kind!=='cell')throw Error('셀 안의 글자 커서에서 사용하세요.');
    const all=[...new Map(this.adapter.cells(p).map(c=>[c.cellIdx,c])).values()];
    const c=all.find(c=>c.cellIdx===p.cell);if(!c)throw Error('현재 셀의 소유 배치를 확인할 수 없습니다.');
    const row=c.row+(key==='ArrowDown'?c.rowSpan:key==='ArrowUp'?-1:0),col=c.col+(key==='ArrowRight'?c.colSpan:key==='ArrowLeft'?-1:0);
    const targets=all.filter(c=>row>=c.row&&row<c.row+c.rowSpan&&col>=c.col&&col<c.col+c.colSpan);
    if(!targets.length)return;
    if(targets.length!==1)throw Error('인접 셀 경계가 모호합니다. 기존 선택을 유지합니다.');
    const target={...p,cell:targets[0].cellIdx,cellPara:0,offset:0};
    if(key==='ArrowLeft'||key==='ArrowUp'){
      target.cellPara=this.adapter.count(target)-1;
      target.offset=this.adapter.length(target);
    }
    this.adapter.validate(target);
    this.point(target);
  }
  leaveTable() {
    this.validateSelection(this.selection);
    const p=this.selection.focus;
    if(p.kind!=='cell'||nested(p))throw Error('일반 본문 표에서만 정확한 바깥 커서로 이동합니다.');
    const host:Position={kind:'body',sec:p.sec,para:p.para,offset:0};
    const slot=this.adapter.inline(host).find(c=>c.controlIndex===p.control);
    if(!slot)throw Error('글자처럼 취급 표의 본문 경계를 확인할 수 없습니다. 기존 선택을 유지합니다.');
    // Same-input native B02 exits before the root control. Use the queried
    // logical slot, not a native raw address or the position after the table.
    const target={...host,offset:slot.offset};this.adapter.validate(target);this.point(target);
  }
  selectTable() {
    const p = this.selection.focus;
    if (p.kind === "cell" && !p.textbox) {
      requireSelectableTable(this.adapter,p);
      this.selection = { kind: "table", focus: copy(p) };
    }
  }
  private nearestBodyCaret(p:Extract<Position,{kind:'body'}>):NavigationRect{
    const a=this.adapter,count=a.count(p);
    for(let distance=1;distance<count;distance++)for(const para of [p.para-distance,p.para+distance]){
      if(para<0||para>=count)continue;
      const position={...p,para,offset:0};
      try{return a.navigationRect(a.rect(position));}
      catch(error){if(!missingBodyGeometry(error,position))throw error;}
    }
    const page=a.readLayout('getPageInfo',0);
    return {pageIndex:0,x:page.marginLeft,y:page.marginTop,height:0};
  }
  selectAll() {
    this.validateSelection(this.selection);
    const focus = copy(this.allSelectionFocus() ?? this.selection.focus);
    let rect:NavigationRect;
    try{rect=this.cursorRect();}
    catch(error){
      if(focus.kind!=='body'||!missingBodyGeometry(error,focus))throw error;
      rect=this.nearestBodyCaret(focus);
    }
    const p = this.selection.focus;
    const first = { ...withPara(p, 0), offset: 0 };
    const last = withPara(p, this.adapter.count(p) - 1);
    this.selection = {
      kind: "text",
      anchor: first,
      focus: { ...last, offset: this.adapter.length(last) },
    };
    // Full logical endpoints still own copy/edit. Only the caret presentation
    // stays at the position from which Select All was requested.
    const context = { documentId: this.adapter.documentId, revision: this.adapter.revision,
      selection: JSON.stringify(this.selection) };
    this.rememberVisualCaret(rect);
    this.allSelectionOrigin = { ...context, focus };
  }
  private blockSequence?: { stage: number; origin: Position; documentId: string; revision: number; selection: string };
  resetBlockSequence() { this.blockSequence = undefined; }
  advanceBlock() {
    this.validateSelection(this.selection);
    const a = this.adapter, s = this.selection;
    // Preserve the pre-existing cell-text toggle; F5 cell blocks are routed to
    // extendCells instead. Never turn a cell's contents into "whole document".
    if (s.focus.kind === 'cell' && (s.kind === 'caret' || s.kind === 'text')) {
      this.resetBlockSequence();
      this.block = !this.block;
      if (!this.block) this.cancelBlock();
      return;
    }
    if (s.focus.kind !== 'body' || (s.kind !== 'caret' && s.kind !== 'text'))
      throw Error('본문 텍스트에서 블록을 설정하세요. 셀·개체 선택은 유지됩니다.');
    const previous = this.blockSequence;
    const continuous = previous && previous.documentId === a.documentId && previous.revision === a.revision &&
      previous.selection === JSON.stringify(s);
    const stage = continuous ? Math.min(previous.stage + 1, 4) : 1;
    const origin = copy(continuous ? previous.origin : s.focus);
    if (stage === 2) {
      const [anchor, focus] = f3WordRange(a, origin);
      const candidate: Selection = { kind: 'text', anchor, focus };
      this.validateSelection(candidate);
      this.selection = candidate;
    } else if (stage === 3) {
      const nextPara = origin.para + 1;
      const focus = nextPara < a.count(origin)
        ? { ...withPara(origin, nextPara), offset: 0 }
        : { ...origin, offset: a.length(origin) };
      const candidate: Selection = { kind: 'text', anchor: { ...origin, offset: 0 }, focus };
      this.validateSelection(candidate);
      this.selection = candidate;
    } else if (stage === 4 && (!continuous || previous.stage !== 4)) {
      if (a.doc.getSectionCount() !== 1)
        throw Error('다른 구역까지의 전체 블록은 기존 선택 모델에서 지원하지 않습니다. 현재 선택을 유지합니다.');
      this.selectAll();
    }
    this.block = true;
    this.blockSequence = { stage, origin, documentId:a.documentId, revision:a.revision, selection:JSON.stringify(this.selection) };
  }
  cancelBlock(enterCellAtStart = false) {
    this.resetBlockSequence();
    this.block = false;
    const focus = copy(this.selection.focus);
    if (!enterCellAtStart && focus.kind==="cell" && focus.textbox && this.selection.kind==="caret") {
      this.pointSelection({kind:"object",focus:{kind:"body",sec:focus.sec,para:focus.para,offset:0},control:focus.control});
      return;
    }
    if (enterCellAtStart && this.selection.kind === "cells" && focus.kind === "cell") {
      focus.cellPara = 0;
      focus.offset = 0;
    }
    this.point(focus);
  }
  get liveText() { return this.history.session; }
  undo(redo = false) {
    const command = redo ? "redo" : "undo", revision = this.adapter.revision;
    try {
      this.undoObserved(redo);
      recordDiagnosticCommand(command, this.adapter.revision === revision ? "noop" : "ok");
    } catch(error) {
      freezeDiagnosticFor(error, "COMMAND_FAILED", "interaction", command);
      throw error;
    }
  }
  private undoObserved(redo: boolean) {
    this.visualCaret = undefined;
    const s = this.history.travel(redo);
    if (s) this.finishSelection(s);
  }
  documentBoundary(end: boolean, extend = false) {
    this.validateSelection(this.selection);
    const a = this.adapter;
    const sec = end ? a.doc.getSectionCount() - 1 : 0;
    const target = { kind: "body" as const, sec, para: 0, offset: 0 };
    if (end) {
      target.para = a.count(target) - 1;
      target.offset = a.length(target);
    }
    // Native logical offsets include inline controls. Never infer an endpoint
    // from rendered glyphs or preserve a cell/path handle across containers.
    if (extend) {
      const s = this.selection, anchor = "anchor" in s ? s.anchor : s.focus;
      if ((s.kind !== "caret" && s.kind !== "text") || s.focus.kind !== "body" || anchor.kind !== "body")
        throw Error("문서 처음·끝까지 선택 확장은 본문 텍스트에서만 지원합니다. 셀·개체 선택은 유지됩니다.");
      if (!sameContainer(anchor, target) && typeof a.doc.deleteBodySectionRange !== "function")
        throw Error("다른 구역까지의 본문 선택은 지원하지 않습니다. 기존 선택을 유지합니다.");
    }
    if (end && !extend) this.pointAtParagraphEnd(target);
    else this.point(target, extend);
    this.block = false;
  }
  // A floating table takes no text offset. Keep its trailing side when
  // navigation lands on the paragraph end, including an empty host line.
  private pointAtParagraphEnd(target: Extract<Position, {kind:"body"}>, rect?: NavigationRect) {
    const table = this.adapter.terminalFloatingTable(target);
    if (table === undefined) return this.pointWithVisualCaret(target, rect);
    this.adapter.validate(target);
    this.pointSelection({kind:"caret",focus:target,afterBodyTable:table});
    if (rect) this.rememberVisualCaret(rect);
  }
  screenBoundary(end: boolean, bounds: {page:number; top:number; bottom:number}[]) {
    const s = this.selection;
    if (s.kind !== "caret" && s.kind !== "text") return;
    this.validateSelection(s);
    const cell = s.focus.kind === "cell" ? s.focus : undefined;
    if (cell && s.kind === "text") {
      const [first, last] = ordered(s.anchor, s.focus);
      if (end) {
        const start = this.adapter.rect(first), finish = this.adapter.rect(last);
        // The Windows cell-text block keeps its highlight at the bottom
        // edge when it occupies only one visual line.
        if (start.pageIndex === finish.pageIndex && Math.abs(start.y - finish.y) < 1) return;
      }
      this.point(end ? last : first);
      this.preferredX = undefined;
      this.block = false;
      return;
    }
    const x = this.preferredX ?? this.cursorRect().x;
    const visible = bounds.flatMap(({page, top, bottom}) => this.lines(cell, page).map(line =>
      ({page, runs: line.runs.filter(run => run.y >= top && run.y + run.h <= bottom)})
    ));
    for (const {page, runs} of end ? visible.reverse() : visible) {
      const eligible = runs.filter(run => this.adapter.visualRunCaret(run, page, 0));
      if (eligible.length && this.pointAtScreenLine(eligible, x, page, "boundary")) return;
    }
  }
  screenPage(targetY: number, screenX: number,
      bounds: {page:number; top:number; height:number; left:number; right:number; scale:number}[]) {
    const s = this.selection, a = this.adapter;
    if (s.kind !== "caret" || s.focus.kind !== "body" || this.block || a.hasBodyLayoutObject(s.focus))
      return false;
    this.validateSelection(s);
    // A screen can cover just the empty part of a page. Keep the last text
    // line above the projected Y even when it is outside the visible region.
    let at = Math.max(0, bounds.findLastIndex(sheet => sheet.top <= targetY));
    const rowTop = bounds[at]?.top;
    if (rowTop === undefined) return false;
    // In a wrapping view several papers share this row. Use the paper under
    // the current caret column, where available, rather than the last paper.
    const inColumn = bounds.findIndex(sheet => sheet.top === rowTop && screenX >= sheet.left && screenX < sheet.right);
    if (inColumn >= 0) at = inColumn;
    const sheet = bounds[at];
    const x = this.preferredX ?? this.cursorRect().x;
    const y = Math.max(0, Math.min(sheet.height, targetY - sheet.top)) / sheet.scale;
    const bodyLines = ({page}: typeof bounds[number]) => this.lines(undefined,page)
      .map(line => ({...line, runs:line.runs.filter(run => run.cellIdx === undefined)}))
      .filter(line => line.runs.length > 0);
    const nearby = bodyLines(sheet);
    const hit = a.hitWithRect(sheet.page,x,y);
    if (hit.position.kind === "body" && !a.hasBodyLayoutObject(hit.position)) {
      const rect = hit.rect ?? a.rect(hit.position);
      if (rect.pageIndex === sheet.page) {
        // Use the click result for the physical text line only. The normal
        // screen-movement resolver retains the original preferred X.
        const {sec,para} = hit.position;
        const nearest = nearby.map(line => ({...line,
          runs:line.runs.filter(run => run.secIdx === sec && run.paraIdx === para)}))
          .filter(line => line.runs.length > 0)
          .reduce<typeof nearby[number] | undefined>((best,line) =>
            !best || Math.abs(line.y-rect.y) < Math.abs(best.y-rect.y) ? line : best,undefined);
        if (nearest && this.pointAtScreenLine(nearest.runs,x,sheet.page)) return true;
      }
    }
    // Empty or non-body paper hits can resolve to another owner. Retain the
    // verified body-only fallback in that case.
    let target: ReturnType<typeof bodyLines>[number] | undefined;
    // Above the first line of a sheet, its first paragraph owns the caret.
    target = nearby.findLast(line => sheet.top + line.y * sheet.scale <= targetY) ?? nearby[0];
    for (let index = at - 1; !target && index >= 0; index--) {
      target = bodyLines(bounds[index]).at(-1);
    }
    for (let index = at + 1; !target && index < bounds.length; index++) {
      target = bodyLines(bounds[index])[0];
    }
    if (!target || target.runs.some(r => a.hasBodyLayoutObject(a.position(r, r.charStart)))) return false;
    return this.pointAtScreenLine(target.runs,x,target.page);
  }
  screenCellPage(down: boolean, targetY: number, height: number,
      bounds: {page:number; top:number; scale:number}[], atTop: boolean) {
    const s = this.selection, a = this.adapter;
    if (s.kind !== 'caret' || s.focus.kind !== 'cell') return;
    this.validateSelection(s);
    const focus = s.focus, cursor = this.cursorRect();
    const head = {...focus,cellPara:0,offset:0};
    const tail = {...focus,cellPara:a.count(focus)-1,offset:0};
    tail.offset = a.length(tail);
    const headRect = a.rect(head);
    if (!down && atTop) {
      const sheet = bounds.find(b => b.page === headRect.pageIndex);
      if (sheet && sheet.top + headRect.y * sheet.scale >= 0 &&
          sheet.top + (headRect.y + headRect.height) * sheet.scale <= height) {
        if (!samePosition(focus, head)) this.point(head);
        return;
      }
    }
    const limit = down ? Math.max(cursor.pageIndex,a.rect(tail).pageIndex)
      : Math.min(cursor.pageIndex,headRect.pageIndex);
    const direction = down ? 1 : -1;
    let best: {page:number; runs:Run[]; distance:number} | undefined;
    for (const sheet of down ? bounds : [...bounds].reverse()) {
      const {page,top,scale} = sheet;
      if ((page-cursor.pageIndex)*direction < 0 || (limit-page)*direction < 0) continue;
      const lines = this.lines(focus,page);
      for (const line of down ? lines : lines.reverse()) {
        if (page === cursor.pageIndex && (line.y-cursor.y)*direction <= 2) continue;
        const distance = Math.abs(top + line.y*scale - targetY);
        if (best && distance >= best.distance) continue;
        const physical = line.runs.filter(run => a.visualRunCaret(run, page, 0));
        if (physical.length) best = {page,runs:physical,distance};
      }
      if (best && (top + (lines.at(-1)?.y ?? 0)*scale - targetY)*direction >= 0) break;
    }
    if (best) this.pointAtScreenLine(best.runs,this.preferredX ?? cursor.x,best.page);
  }
  private pointAtScreenLine(line: readonly Run[], x: number, page?: number, mode: "boundary" | "nearest" = "nearest") {
    let closest: {run: Run; index: number} | undefined;
    let distance = Infinity;
    for (const run of line) {
      for (const [index, advance] of run.charX.entries()) {
        const delta = Math.abs(run.x + advance - x);
        if (delta < distance) {
          closest = {run, index};
          distance = delta;
        }
      }
    }
    if (!closest) return false;
    const {run, index} = closest;
    const target = page === undefined
      ? {position: this.adapter.position(run, run.charStart + index)}
      : this.adapter.visualRunCaret(run, page, index);
    if (!target) return false;
    const p = target.position;
    if (mode === "boundary" && p.kind === "body" && p.offset === 0 && !run.text && this.adapter.length(p) === 0)
      this.pointAtParagraphEnd(p, target.rect);
    else this.pointWithVisualCaret(p, target.rect);
    this.preferredX = x;
    this.block = false;
    return true;
  }
  // Original navigation keys reuse the normal owner/offset checks and point().
  // Page navigation is a caret move, not the status bar's scroll-only command.
  navigateBoundary(kind: 'paragraph-start' | 'paragraph-end' | 'page-start', nextPage = false,
      windowsPaperStep = false) {
    this.validateSelection(this.selection);
    const s = this.selection, a = this.adapter, p = s.focus;
    if (s.kind !== 'caret' && s.kind !== 'text')
      throw Error('문단·쪽 이동은 본문/셀 텍스트 커서에서 사용하세요. 셀 블록·개체 선택은 유지됩니다.');
    let target: Position;
    let visual: NavigationRect | undefined;
    if (kind === 'paragraph-start') {
      target = paragraphPosition(a,p,0);
    } else if (kind === 'paragraph-end') {
      target = { ...copy(p), offset: a.length(p) };
    } else {
      const currentPage = this.cursorRect().pageIndex;
      const adjacent = currentPage + (nextPage ? 1 : -1);
      const within = adjacent >= 0 && adjacent < a.pageCount;
      const currentStart = windowsPaperStep && (!nextPage || !within)
        ? this.pageStartCaret(currentPage) : undefined;
      const destination = currentStart && (s.kind === 'text' || !samePosition(p, currentStart.position))
        ? currentStart : within ? this.pageStartCaret(adjacent) : undefined;
      if (!destination) return;
      target = destination.position;
      visual = destination.rect;
    }
    a.validate(target);
    // F3 is the existing extension mode for cursor navigation. Never turn a
    // cross-container page move into an implicit collapse or mixed-owner block.
    if (this.block && !sameContainer('anchor' in s ? s.anchor : p, target))
      throw Error('다른 본문·셀로 블록을 확장할 수 없습니다. 기존 선택을 유지합니다.');
    this.pointWithVisualCaret(target, visual, this.block);
  }
  moveParagraph(direction: -1 | 1) {
    this.validateSelection(this.selection);
    const s = this.selection;
    if (s.kind !== 'caret' && s.kind !== 'text')
      throw Error('문단 이동은 본문·셀 텍스트 커서에서 사용하세요. 셀·개체 블록은 유지됩니다.');
    const collapse = !this.block && s.kind === 'text' && !samePosition(s.anchor,s.focus);
    const origin = collapse ? ordered(s.anchor,s.focus)[direction > 0 ? 1 : 0] : s.focus;
    // Resolve/validate before changing a block, including stale owner refusal.
    const step = direction < 0 && origin.offset > 0 ? 0 : direction;
    const a = this.adapter;
    const atBodyEnd = direction > 0 && origin.kind === 'body' &&
      origin.para + 1 === a.count(origin) && origin.sec + 1 === a.doc.getSectionCount();
    const target = atBodyEnd
      ? { ...origin, offset: a.length(origin) }
      : paragraphPosition(a,origin,step);
    this.point(copy(target),this.block);
  }
  moveWord(direction: -1 | 1, across=false, extend=false) {
    this.validateSelection(this.selection);
    const s = this.selection;
    if (s.kind !== 'caret' && s.kind !== 'text')
      throw Error('본문·셀 텍스트 커서에서 단어를 이동하세요. 셀·개체 블록은 유지됩니다.');
    // A plain selection moves one word from the edge in the requested direction.
    // Resolve the Core path FIRST: a rejected word query must not lose a block.
    const collapse = !extend && !this.block && s.kind === 'text' && !samePosition(s.anchor,s.focus);
    const origin = collapse ? ordered(s.anchor,s.focus)[direction > 0 ? 1 : 0] : s.focus;
    // Both shortcuts stay in the current body or cell list. Ctrl includes its
    // paragraph end as a stop, while Alt+Shift moves straight to the next word.
    const target = wordAcrossPosition(this.adapter, origin, direction,
      across ? 'skip-breaks' : 'stop-at-breaks');
    this.point(copy(target), extend || this.block);
  }
  move(key: string, extend = false, viewport = 600, windowsBodyStep = false) {
    this.validateSelection(this.selection);
    const a = this.adapter, s = this.selection;
    const useDirectionalEdge = windowsBodyStep && !extend && !this.block &&
      (key === "ArrowLeft" || key === "ArrowRight") && s.kind === "text" &&
      s.anchor.kind === "body" && s.focus.kind === "body" &&
      sameContainer(s.anchor, s.focus) && !this.allSelectionFocus();
    // In Windows body ranges, start at the requested edge and use the same
    // logical movement as a caret, even when the range spans tables or pages.
    const p = useDirectionalEdge ? ordered(s.anchor, s.focus)[key === "ArrowRight" ? 1 : 0] : s.focus;
    if (s.kind === "cells") {
      if (s.phase === 3) return;
      const all = a.cells(s.focus),
        c = all.find((c) => c.cellIdx === s.focus.cell)!;
      const lastRow = Math.max(...all.map((c) => c.row + c.rowSpan - 1));
      let row = c.row,
        col = c.col;
      if (key === "ArrowRight") col += c.colSpan;
      if (key === "ArrowLeft") col--;
      if (key === "ArrowDown") row += c.rowSpan;
      if (key === "ArrowUp") row--;
      if (key === "PageDown") row = lastRow;
      if (key === "PageUp") row = 0;
      if (key === "Home") col = 0;
      if (key === "End")
        col = Math.max(...all.map((c) => c.col + c.colSpan - 1));
      const next = all.find(
        (c) =>
          row >= c.row &&
          row < c.row + c.rowSpan &&
          col >= c.col &&
          col < c.col + c.colSpan,
      );
      if (next) {
        const focus = { ...s.focus, cell: next.cellIdx, cellPara: 0, offset: 0 };
        // First F5 selects ONE cell. Plain navigation keeps that mode; a
        // second F5 (or explicit Shift extension) owns range expansion.
        this.selection = s.phase === 1 && !extend
          ? { ...s, anchor: copy(focus), focus }
          : { ...s, phase: 2, focus };
      }
      return;
    }
    const selecting = extend || this.block;
    this.pointerOrigin = undefined;
    if (p.kind === 'cell' && (key === 'ArrowLeft' || key === 'ArrowRight')) {
      const row = inlineCellPicture(a, p);
      if (row && selecting && (s.kind === 'caret' || s.kind === 'text' && samePosition(s.anchor,s.focus))) {
        this.selection = {kind:'object',focus:copy(row.focus),control:row.control};
        this.visualCaret = undefined; this.typing = {}; this.preferredX = undefined; return;
      }
      if (row && s.kind === 'object' && s.control === row.control) {
        this.point(copy(p)); return;
      }
    }
    if (this.moveBodyLine(key, selecting)) return;
    let next = copy(p);
    let lineEdgeRect: NavigationRect | undefined;
    let selectionOrigin: typeof this.selectionCaretOrigin;
    if (key === "ArrowLeft" || key === "ArrowRight") {
      if (selecting && p.kind === "body" && !a.hasBodyLayoutObject(p)) {
        const carried = this.selectionCaretOrigin, visual = this.currentVisualCaret();
        const anchor = "anchor" in s ? s.anchor : p;
        if (carried && carried.documentId === a.documentId && carried.revision === a.revision &&
            carried.selection === JSON.stringify(s)) selectionOrigin = carried;
        else if (visual?.line && samePosition(anchor, p))
          selectionOrigin = { documentId: a.documentId, revision: a.revision,
            selection: JSON.stringify(s), anchor: copy(anchor), rect: visual.rect, line: visual.line };
      }
      const delta = key === "ArrowRight" ? 1 : -1;
      if (!selecting && s.kind === "text" && !useDirectionalEdge) {
        const pair = crossSectionBounds(s) ?? ordered(s.anchor, s.focus);
        this.point(copy(pair[delta > 0 ? 1 : 0]));
        return;
      }
      // Traverse root inline controls using Core's logical body offsets and
      // cell order. Extended/nested selections retain their existing contract.
      if (!selecting && p.kind === "body") {
        const table = a.inline(p).find((t) => p.offset === t.offset + (delta < 0 ? 1 : 0));
        const cell = delta > 0 ? table?.boxes[0] : table?.boxes.at(-1);
        if (table && cell) {
          const target: Position = { kind: "cell", sec: p.sec, para: p.para,
            control: table.controlIndex, cell: cell.cellIdx, cellPara: 0, offset: 0 };
          if (delta < 0) { target.cellPara = a.count(target) - 1; target.offset = a.length(target); }
          this.preferredX = undefined;
          this.point(target);
          return;
        }
      }
      if (!selecting && s.kind === "caret" && p.kind === "cell" && !p.textbox) {
        const target = this.cellHorizontalMove(p, delta < 0, s.afterCellTable);
        if (target) {
          a.validate(target.focus);
          this.pointSelection(target);
          return;
        }
      }
      // Core offsets are Unicode scalar indices; avoid splitting non-BMP text.
      next.offset += delta;
      if (next.offset < 0 && paraIndex(p) > 0) {
        next = withPara(p, paraIndex(p) - 1);
        next.offset = a.length(next);
      } else if (next.offset > a.length(p) && paraIndex(p) + 1 < a.count(p)) {
        next = { ...withPara(p, paraIndex(p) + 1), offset: 0 };
      } else if (selecting && p.kind === "body" && typeof a.doc.deleteBodySectionRange === "function" &&
          ((next.offset < 0 && p.sec > 0) || (next.offset > a.length(p) && p.sec + 1 < a.doc.getSectionCount()))) {
        next = { kind: "body", sec: p.sec + delta, para: 0, offset: 0 };
        if (delta < 0) {
          next.para = a.count(next) - 1;
          next.offset = a.length(next);
        }
      } else next.offset = Math.max(0, Math.min(a.length(p), next.offset));
      this.preferredX = undefined;
      if (delta < 0 && !selecting && p.kind === "cell" && next.kind === "cell" &&
          p.cellPara === next.cellPara && p.offset === next.offset + 1) {
        const table = inlineCellTableAt(a, next);
        if (table) {
          const side: Selection = {kind:"caret", focus:next, afterCellTable:table.controlIndex};
          const rect = this.trailingCellCaretRect(side);
          if (rect && !this.sameCaretSpot(a.rect(next), rect)) {
            this.pointSelection(side);
            return;
          }
        }
      }
      if (delta > 0 && p.kind === "body" && next.kind === "body" &&
          sameContainer(p, next) && p.para === next.para && next.offset > p.offset &&
          Array.from(a.text(p))[a.textOffset(p)] === " " && !a.hasBodyLayoutObject(p)) {
        const line = a.bodyLine(p);
        const downstream = this.wrappedSpaceBoundary(p, a.textOffset(next), line);
        if (downstream) {
          const {rect} = a.bodyLineEdge(next, downstream, false);
          this.point(next, selecting);
          if (selectionOrigin) this.selectionCaretOrigin = {...selectionOrigin, selection: JSON.stringify(this.selection)};
          this.rememberVisualCaret(rect, downstream);
          return;
        }
      }
    } else {
      const rect = this.cursorRect();
      const horizontalEdge = key === "Home" || key === "End";
      const x = horizontalEdge ? rect.x : this.preferredX ?? rect.x;
      // Home and End establish a new column for the next vertical move.
      this.preferredX = horizontalEdge ? undefined : x;
      let boxes: ReturnType<RhwpAdapter["cells"]> | undefined;
      const ownerBoxes = () => p.kind === "cell" && !p.textbox
        ? boxes ??= a.cells(p, "owner-page") : [];
      // Text motion exhausts the current cell's own lines before considering
      // another cell. A vertically centered neighbour can lie between these
      // lines but is not an intermediate caret stop inside this cell.
      const cellArrow = p.kind === 'cell' && (key === 'ArrowUp' || key === 'ArrowDown');
      const step = key === 'ArrowDown' ? 1 : -1;
      const base = rect.pageIndex * 100000 + rect.y;
      const inDirection = (line: {page: number; y: number}) =>
        step * (line.page * 100000 + line.y - base) > 2;
      const textbox = p.kind === "cell" && p.textbox;
      const hostPages = textbox ? [rect.pageIndex] : cellArrow && !nested(p) && typeof a.doc.tableNavigationPages === 'function'
        ? a.doc.tableNavigationPages(p.sec, p.para, p.control) : undefined;
      const bounded = hostPages?.includes(rect.pageIndex);
      let ownLines = cellArrow && (!selecting || bounded) ? this.lines(p, bounded ? rect.pageIndex : undefined) : [];
      if (bounded && !ownLines.some(inDirection)) {
        for (const page of (step > 0 ? hostPages! : hostPages!.slice().reverse())) {
          if ((page - rect.pageIndex) * step <= 0) continue;
          const candidates = this.lines(p, page);
          if (candidates.length) { ownLines = ownLines.concat(candidates); break; }
        }
        ownLines.sort((left,right)=>left.page-right.page || left.y-right.y);
      }
      const canReturnToHostTable = !selecting && p.kind === "body" &&
        key === "ArrowUp" && a.text(p) === "";
      const hostTablesAbove = new Map<string, boolean>();
      const filterLines = (input: typeof ownLines) => input.map((line) => ({
        ...line,
        // An inline table's body text shares its enclosing line box, not a
        // preceding/following cell line. Leaving the table vertically must
        // not land on that same line's ABC/DEF text because of its top y.
        runs: !selecting && p.kind === "cell" && !nested(p) &&
          (key === "ArrowUp" || key === "ArrowDown")
          ? line.runs.filter((r) => !(r.cellIdx === undefined &&
              r.secIdx === p.sec && r.paraIdx === p.para && ownerBoxes().some((b) =>
                b.pageIndex === line.page && r.y < b.y + b.h && r.y + r.h > b.y)))
          : !selecting && p.kind === "body" &&
            (key === "ArrowUp" || key === "ArrowDown")
            ? line.runs.filter((r) => {
                if (r.cellIdx === undefined || r.secIdx !== p.sec || r.parentParaIdx !== p.para)
                  return true;
                if (!canReturnToHostTable || line.page > rect.pageIndex || r.controlIdx === undefined)
                  return false;
                const tableFrame = `${line.page}:${r.controlIdx}`;
                if (!hostTablesAbove.has(tableFrame)) {
                  // Enter a table from its separate trailing host line, not from a
                  // provisional marker sharing the table's leading edge.
                  const boxes = a.readModel(
                    "getTableCellBboxes", p.sec, p.para, r.controlIdx, line.page,
                  ).filter((box) => box.pageIndex === line.page);
                  hostTablesAbove.set(tableFrame, boxes.length > 0 &&
                    (line.page < rect.pageIndex || boxes.every((box) => box.y + box.h <= rect.y)));
                }
                return hostTablesAbove.get(tableFrame);
              })
            : line.runs,
      })).filter((line) => line.runs.length > 0);
      let lines: typeof ownLines;
      // Selection extension stays in the same cell even at its last line.
      // If the root table range is verified, there is no body fallback.
      if (horizontalEdge) {
        lines = this.lines(p, rect.pageIndex);
      } else if (textbox && cellArrow || ownLines.some(inDirection) || selecting && bounded) {
        lines = filterLines(ownLines);
      } else if (p.kind === "cell" && p.ancestors?.length && cellArrow && !selecting) {
        // After the current cell's last visual line, try siblings in the same
        // child table. Its numeric control index is local to its host path.
        const siblings = this.lines(undefined).map(line => ({ ...line,
          runs: line.runs.filter(r => r.cellIdx !== undefined && sameTable(p, a.position(r, 0))),
        })).filter(line => line.runs.length > 0);
        if (siblings.some(inDirection)) {
          lines = siblings;
        } else {
          const parent = a.fromPath(p.sec, p.para, p.ancestors, 0);
          // Exit to adjacent text in the immediate parent, not to the marker
          // of the child table just left or an unrelated overlapping cell.
          lines = this.lines(parent).map(line => ({ ...line,
            runs: line.runs.filter(r => paraIndex(a.position(r, 0)) !== paraIndex(parent)),
          })).filter(line => line.runs.length > 0);
        }
      } else if (bounded) {
        // Only the nearest eligible line can win. Do not read layout in later sections
        // once it is known. Keep the host-line exclusion used by the full traversal.
        lines = filterLines(this.lines(undefined, rect.pageIndex));
        for (let page = rect.pageIndex + step; page >= 0 && page < a.pageCount; page += step) {
          if (lines.some(l => inDirection(l) && (l.page !== rect.pageIndex ||
              !(l.y <= rect.y + 2 && l.runs.some(r => r.y + r.h >= rect.y))))) break;
          lines.push(...filterLines(this.lines(undefined, page)));
        }
        lines.sort((left,right)=>left.page-right.page || left.y-right.y);
      } else {
        lines = filterLines(this.lines(selecting || nested(p) ? p : undefined));
      }
      const current = this.linesAtCaret(lines, p, rect);
      const targetRun = (run: Run, page: number, index: number) => {
        const target = a.visualRunCaret(run, page, index);
        if (target) { next = target.position; lineEdgeRect = target.rect; }
      };
      if (key === "Home" || key === "End") {
        const ownLine = textbox && !current.length ? lines.filter(line =>
          line.page === rect.pageIndex &&
          line.runs.some(run => this.runInParagraph(run, p) &&
            run.charStart <= p.offset && p.offset <= run.charStart + Array.from(run.text).length))
          .sort((a, b) => Math.abs(a.y - rect.y) - Math.abs(b.y - rect.y)).slice(0, 1) : current;
        const atEnd = key === "End";
        const edgeRun = this.visualTextLineEdgeRun(ownLine, p, atEnd);
        if (edgeRun) targetRun(edgeRun.run, rect.pageIndex, atEnd ? edgeRun.length : 0);
        if (p.kind === "body") {
          const inline = a.inline(p);
          // The host's text runs omit the table's real logical control slot.
          // Include that slot only for the sole inline table on this visual
          // line; cell End stays inside its exact cell owner above.
          const table = inline.length === 1 ? inline[0] : undefined;
          if (table?.boxes.some(b => b.pageIndex === rect.pageIndex &&
              rect.y + rect.height > b.y && rect.y < b.y + b.h)) {
            const offset = atEnd ? Math.max(next.offset, table.offset + 1) : Math.min(next.offset, table.offset);
            if (next.offset !== offset) lineEdgeRect = undefined;
            next = { ...p, offset };
          }
        }
      } else {
        const down = key === "ArrowDown" || key === "PageDown";
        const base = rect.pageIndex * 100000 + rect.y;
        const verticalArrow = key === "ArrowUp" || key === "ArrowDown";
        let eligible = lines.filter((l) => !current.includes(l) &&
          // Empty object-host runs can have different text and caret metrics.
          // Their one logical stop cannot be the next stop on the current page.
          !(verticalArrow && l.page === rect.pageIndex && l.runs.every(r =>
            r.text === "" && samePosition(a.position(r, r.charStart), p))) && (
          down
            ? l.page * 100000 + l.y > base + 2
            : l.page * 100000 + l.y < base - 2
        ));
        if (cellArrow && !textbox && !selecting && !ownLines.some(inDirection)) {
          // A tall or merged neighbour can have a closer baseline in another
          // column. Stay in the column under the preserved x when it has a row.
          const column = eligible.map(line => ({ ...line, runs: line.runs.filter(run => {
            if (run.cellIdx === undefined) return false;
            const owner = a.position(run, 0);
            return owner.kind === "cell" && sameTable(p, owner) && ownerBoxes().some(box =>
              box.cellIdx === owner.cell && box.pageIndex === line.page &&
              x >= box.x && x < box.x + box.w);
          }) })).filter(line => line.runs.length > 0);
          if (column.length) eligible = column;
        }
        if (eligible.length) {
          let targetY: number;
          let page: number;
          if (key.startsWith("Page")) {
            const offsets: number[] = [];
            let height = 0;
            for (let n = 0; n < a.pageCount; n++) {
              offsets.push(height);
              height += a.readLayout("getPageInfo", n).height;
            }
            const global = (l: { page: number; y: number }) =>
              offsets[l.page] + l.y;
            const target =
              offsets[rect.pageIndex] + rect.y + (down ? viewport : -viewport);
            const chosen = eligible.reduce((best, l) =>
              Math.abs(global(l) - target) < Math.abs(global(best) - target)
                ? l
                : best,
            );
            targetY = chosen.y;
            page = chosen.page;
          } else {
            const chosen = down ? eligible[0] : eligible.at(-1)!;
            targetY = chosen.y;
            page = chosen.page;
          }
          let candidates = eligible
            .filter((l) => l.page === page && Math.abs(l.y - targetY) < 2)
            .flatMap((l) => l.runs);
          // Enter the inline cell occupying the preferred x rather than its
          // enclosing ABC/DEF line. Boxes and run ownership come from Core;
          // no fabricated offsets or nested-cell traversal policy.
          if (!selecting && p.kind === "body" && (key === "ArrowUp" || key === "ArrowDown")) {
            for (const host of candidates.filter((r) => r.cellIdx === undefined)) {
              const hostPosition = a.position(host, host.charStart);
              const tables = a.inline(hostPosition);
              const available = tables.flatMap((t) => t.boxes.filter((b) =>
                b.pageIndex === page && host.y < b.y + b.h && host.y + host.h > b.y)
                .map((b) => ({ table: t.controlIndex, cell: b.cellIdx, box: b })));
              const inside = available.filter(({ box: b }) => x >= b.x && x < b.x + b.w);
              const distance = ({ box: b }: typeof available[number]) => Math.max(b.x - x, x - b.x - b.w, 0);
              const nearest = Math.min(...available.map(distance));
              const entries = inside.length ? inside : available.filter((e) => distance(e) === nearest);
              const cellLines = eligible.map((l) => ({ ...l, runs: l.runs.filter((r) =>
                l.page === page && r.secIdx === host.secIdx && r.parentParaIdx === host.paraIdx &&
                (r.cellPath?.length ?? 0) <= 1 && entries.some((e) => r.controlIdx === e.table && r.cellIdx === e.cell))
              })).filter((l) => l.runs.length);
              const edge = down ? cellLines[0] : cellLines.at(-1);
              if (edge) { candidates = edge.runs; break; }
            }
          }
          const nearestStop = (r: typeof candidates[number]) => {
            let index = 0, distance = Math.abs(r.x + (r.charX[0] ?? 0) - x);
            for (let i = 1; i < r.charX.length; i++) {
              const delta = Math.abs(r.x + r.charX[i] - x);
              if (delta < distance) { index = i; distance = delta; }
            }
            return {r, index, distance};
          };
          if (key === "ArrowUp" || key === "ArrowDown") {
            // Compare actual caret stops on the chosen line. An edge of a
            // neighbouring run can be nearer than either edge of a wide run
            // even when a caret inside that wide run is at the requested X.
            const stop = candidates.map(nearestStop).reduce((best, current) =>
              current.distance < best.distance ? current : best);
            targetRun(stop.r, page, stop.index);
          } else {
            const r = candidates.reduce((b, r) =>
              Math.min(Math.abs(x - r.x), Math.abs(x - r.x - r.w)) <
              Math.min(Math.abs(x - b.x), Math.abs(x - b.x - b.w)) ? r : b);
            targetRun(r, page, nearestStop(r).index);
          }
        }
      }
    }
    // Horizontal scalar movement can land on a shared soft-wrap offset. The
    // generic rect getter chooses the preceding line there; keep the existing
    // explicit line-start query instead. End, extended selections and layout
    // objects retain their separate visual/offset contracts.
    let startEdge: { rect: NavigationRect; line: BodyLine } | undefined;
    if (!selecting && (key === "ArrowLeft" || key === "ArrowRight") &&
        p.kind === "body" && next.kind === "body" && sameContainer(p, next) &&
        p.para === next.para && !a.hasBodyLayoutObject(next)) {
      const line = a.bodyLine(next);
      if (line.lineIndex > 0 && line.charStart === a.textOffset(next)) {
        const edge = a.bodyLineEdge(next, line, false);
        if (samePosition(edge.position, next)) startEdge = { rect: edge.rect, line };
      }
    }
    const preferred = this.preferredX;
    this.pointWithVisualCaret(next, lineEdgeRect, selecting);
    this.preferredX = preferred;
    if (startEdge) this.rememberVisualCaret(startEdge.rect, startEdge.line);
    // Keep the actual anchor's visual side through horizontal Shift expansion.
    // A collapsed text selection retains its kind/positions; only its caret
    // display returns to the captured Home/End/hit line, not an offset guess.
    if (selectionOrigin && this.selection.kind === "text" &&
        samePosition(this.selection.anchor, selectionOrigin.anchor)) {
      this.selectionCaretOrigin = { ...selectionOrigin, selection: JSON.stringify(this.selection) };
      if (samePosition(next, selectionOrigin.anchor))
        this.rememberVisualCaret(selectionOrigin.rect, selectionOrigin.line);
    }
  }
  private cellHorizontalMove(p: Extract<Position,{kind:"cell"}>, backward: boolean,
    afterTable?: number): Selection | undefined {
    const a = this.adapter, length = a.length(p);
    const table = backward === (afterTable !== undefined) || length === 0
      ? inlineCellTableAt(a, p) : undefined;
    if (backward === (afterTable !== undefined)) {
      if (table && (!backward || table.controlIndex === afterTable)) {
        const child = a.child(p, backward, table.controlIndex);
        if (child) return {kind:"caret", focus:child};
      }
    }
    if (length === 0 && afterTable === undefined && !table) {
      const child = a.child(p, backward);
      if (child) return {kind:"caret", focus:child};
    }
    const atCellEdge = backward ? p.cellPara === 0 && p.offset === 0
      : p.cellPara === a.count(p) - 1 && p.offset === length;
    if (!atCellEdge) return;
    const neighbour = a.cellHorizontalNeighbour(p, backward);
    if (neighbour === undefined) return;
    if (neighbour) return {kind:"caret", focus:neighbour};
    if (p.ancestors?.length) {
      const host = a.fromPath(p.sec, p.para, p.ancestors, 0);
      if (host.kind === "cell") {
        const table = inlineCellTableByControl(a, host, p.control);
        if (table) {
          const focus = {...host, offset:table.anchor};
          return backward ? {kind:"caret", focus} : {kind:"caret", focus, afterCellTable:p.control};
        }
      }
      return {kind:"caret", focus:a.parent(p, backward)};
    }
    const bodyTable = a.inline(p).find(item => item.controlIndex === p.control);
    if (bodyTable) return {kind:"caret", focus:{kind:"body", sec:p.sec, para:p.para,
      offset:bodyTable.offset + (backward ? 0 : 1)}};
  }

  private textRunOwnerReader(owners?:OwnerProjection) {
    const a = this.adapter;
    const native=a.cursorOwnerReadWitness(), doc=a.doc, id=a.documentId, revision=a.revision;
    const ref=this.reference, generation=this.selectionGeneration, scope=a.scope, locked=a.documentLocked,
      viewer=a.viewerOnlyReason, transient=a.transientEdit;
    // Old rendered runs carry numeric addresses. If the native owner fence
    // retires, remapping an old run through fresh rows would select its successor.
    const current=native && (()=>native() && a.doc===doc && a.documentId===id && a.revision===revision &&
      this.reference===ref && this.selectionGeneration===generation && a.scope===scope &&
      a.documentLocked===locked && a.viewerOnlyReason===viewer && a.transientEdit===transient);
    // Display runs also include non-body lists (headers/footers, shape text).
    // Resolve navigation ownership before converting a text offset. Keep the
    // complete display layout and the normal position/error checks unchanged.
    const sections = a.readStructural('getSectionCount');
    const paragraphs = new Map<number, number>();
    let lists: any[] | undefined;
    return (r: Run): Position | undefined => {
      if(current?.()===false)return;
      const index = (n: number | undefined): n is number =>
        Number.isSafeInteger(n) && n! >= 0;
      if (!index(r.secIdx) || r.secIdx >= sections) return;
      if (!paragraphs.has(r.secIdx))
        paragraphs.set(r.secIdx, a.readStructural('getParagraphCount',r.secIdx));
      if(current?.()===false)return;
      const host = r.cellIdx === undefined ? r.paraIdx : r.parentParaIdx;
      if (!index(host) || host >= paragraphs.get(r.secIdx)!) return;
      if (r.cellIdx === undefined)
        return { kind: "body", sec: r.secIdx, para: host, offset: 0 };
      const p = (r.cellPath?.length ?? 0) > 1
        ? a.fromPath(r.secIdx, host, r.cellPath!, 0)
        : { kind: "cell" as const, sec: r.secIdx, para: host,
            control: r.controlIdx!, cell: r.cellIdx, cellPara: r.cellParaIdx!, offset: 0,
            ...(r.isTextBox?{textbox:true as const}:{}) };
      if (p.kind !== "cell") throw Error("셀 탐색 소유 경로가 유효하지 않습니다.");
      lists ??= ownerLists(a,owners) as any[];
      if(current?.()===false)return;
      let hostList = 0, hostPara = host;
      for (const step of cellPath(p)) {
        if (![step.controlIndex, step.cellIndex, step.cellParaIndex].every(index)) return;
        const owner = lists!.find((l) => (p.textbox ? !l.isCell : l.isCell && l.row !== undefined) &&
          l.sectionIndex === p.sec && l.hostListId === hostList && l.hostPara === hostPara &&
          l.controlIndex === step.controlIndex && l.cellIndex === step.cellIndex);
        if (!owner || step.cellParaIndex >= owner.paraCount) return;
        hostList = owner.listId;
        hostPara = step.cellParaIndex;
      }
      return p;
    };
  }
  moveColumn(direction:-1|1){
    this.validateSelection(this.selection);if(!['caret','text'].includes(this.selection.kind))throw Error('본문 커서를 먼저 선택하세요.');
    const p=this.selection.focus,next=columnPosition(this.adapter,p,this.lines(undefined,this.adapter.rect(p).pageIndex),direction);
    if(samePosition(p,next))return;this.resetBlockSequence();this.point(next,this.block);this.preferredX=undefined;
  }
  gotoBodyPage(page: number) {
    if (!Number.isInteger(page) || page < 0 || page >= this.adapter.pageCount)
      throw Error("이동할 쪽 번호를 확인하세요.");
    const target = this.pageStartCaret(page);
    if (!target) return false; // Preserve scroll-only navigation when no editable run owns this page.
    this.resetBlockSequence();
    this.block = false;
    this.pointWithVisualCaret(target.position, target.rect);
    return true;
  }
  private pageStartCaret(page: number): {position: Position; rect?: NavigationRect} | undefined {
    const runs = this.lines(undefined,page).flatMap(line => line.runs);
    const body = firstBodyPosition(this.adapter,runs,point => point.pageIndex === page);
    if (body) return {position: body};
    for (const run of runs) {
      if (run.cellIdx === undefined) continue;
      const target = this.adapter.visualRunCaret(run, page, 0);
      if (target) return target;
    }
  }
  pointWithVisualCaret(position: Position, rect?: NavigationRect, extend = false) {
    this.point(position, extend);
    if (rect) this.rememberVisualCaret(rect);
  }
  private runInParagraph(run: Run, p: Position) {
    const owner = this.adapter.position(run, 0);
    return sameContainer(owner, p) && paraIndex(owner) === paraIndex(p);
  }
  private linesAtCaret(
    lines: ReturnType<Interaction["lines"]>, p: Position, rect: NavigationRect,
  ) {
    const a = this.adapter;
    const offset = a.textOffset(p);
    return lines.filter(line => line.page === rect.pageIndex && line.y <= rect.y + 2 &&
      line.runs.some(run => this.runInParagraph(run, p) && run.y + run.h >= rect.y &&
        (run.text === ""
          ? samePosition(a.position(run, run.charStart), p)
          : offset >= run.charStart && offset <= run.charStart + Array.from(run.text).length)));
  }
  private visualTextLineEdgeRun(
    lines: ReturnType<Interaction["lines"]>, p: Position, atEnd: boolean,
  ) {
    const runs = lines.flatMap(line => line.runs).filter(run => this.runInParagraph(run, p));
    const run = atEnd ? runs.at(-1) : runs[0];
    if (run) return { run, length: Array.from(run.text).length };
  }
  private visualTextLineEdge(
    lines: ReturnType<Interaction["lines"]>, p: Position, atEnd: boolean,
  ) {
    const edge = this.visualTextLineEdgeRun(lines, p, atEnd);
    if (edge) return this.adapter.position(edge.run, edge.run.charStart + (atEnd ? edge.length : 0));
  }
  private bodyObjectLineEnd(s: Selection) {
    const a = this.adapter, p = s.focus;
    if (s.kind !== 'caret' || p.kind !== 'body' || !a.hasBodyLayoutObject(p)) return;
    if (s.tableContinuation !== undefined) return {plan: undefined};
    const rect = this.cursorRect();
    const columns: {x:number;width:number}[] = a.readLayout('getPageInfo', rect.pageIndex).columns ?? [];
    const column = columns.find(c => rect.x >= c.x && rect.x <= c.x + c.width);
    const candidates = this.lines(p, rect.pageIndex).map(line => ({
      ...line,
      runs: line.runs.filter(run => this.runInParagraph(run, p) &&
        (column ? run.x >= column.x && run.x < column.x + column.width : columns.length < 2)),
    }));
    const lines = this.linesAtCaret(candidates, p, rect);
    const edge = lines.length === 1 ? this.visualTextLineEdge(lines, p, true) : undefined;
    if (!edge || edge.kind !== 'body' || edge.offset < p.offset)
      throw Error('개체가 붙은 본문의 줄 끝을 확인할 수 없습니다.');
    return {plan: prepareBodyObjectLineEnd(a, p, edge, rect)};
  }
  lineEndObjectTargets() {
    const plan = this.bodyObjectLineEnd(this.selection)?.plan;
    if (plan?.indices.length) return {indices: plan.indices, labels: plan.labels};
  }

  private sameCaretSpot(left: NavigationRect, right: NavigationRect) {
    return left.pageIndex === right.pageIndex && left.x === right.x &&
      left.y < right.y + right.height && right.y < left.y + left.height;
  }
  private clickedAfterCellTable(p: Extract<Position, {kind:"cell"}>, before?: NavigationRect, hit?: NavigationRect) {
    const a = this.adapter;
    if (!before || !hit || this.sameCaretSpot(hit, before)) return;
    const table = inlineCellTableAt(a, p);
    if (table && a.cellRunStartRect(p, hit.pageIndex, hit)) return {table:table.controlIndex, rect:hit};
  }
  private trailingCellCaretRect(s: Selection) {
    if (s.kind !== "caret" || s.afterCellTable === undefined || s.focus.kind !== "cell") return;
    const a = this.adapter, p = s.focus;
    const left = a.rect(p);
    if (p.offset === a.length(p)) {
      // An object-only or terminal table has no following glyph to own a
      // right-side caret. Use the actual final fragment of that child's grid.
      const child = a.child(p, false, s.afterCellTable);
      if (!child || child.kind !== "cell") return;
      const boxes = a.cells(child), page = Math.max(...boxes.map(box => box.pageIndex));
      const last = boxes.filter(box => box.pageIndex === page);
      if (!last.length) return;
      const right = Math.max(...last.map(box => box.x + box.w));
      const bottom = Math.max(...last.map(box => box.y + box.h));
      return a.navigationRect({pageIndex:page, x:right, y:bottom-left.height, height:left.height});
    }
    const before = left.pageIndex, after = a.rect({...p, offset:p.offset + 1}).pageIndex;
    return a.cellRunStartRect(p, after) ?? (before !== after ? a.cellRunStartRect(p, before) : undefined);
  }
  inlineCellTableDeleteTarget(backward: boolean, s = this.selection) {
    if (s.kind !== "caret" || s.focus.kind !== "cell" || s.focus.textbox) return;
    if (backward !== (s.afterCellTable !== undefined)) return;
    const a = this.adapter, from = s.focus, table = inlineCellTableAt(a, from);
    if (!table) return;
    if (backward) {
      if (s.afterCellTable !== table.controlIndex) return;
    } else {
      const before = a.rect(from);
      const origin = this.pointerOrigin;
      const currentPointer = origin && origin.documentId === a.documentId && origin.revision === a.revision &&
        origin.selection === JSON.stringify(s) && samePosition(origin.focus, from);
      // A click on following text can share the scalar offset of the table.
      // Require the native hit or explicit visual caret to match the leading edge.
      const actual = currentPointer ? origin.nativeCellCaret : this.currentVisualCaret()?.rect ?? before;
      if (!actual || !this.sameCaretSpot(actual, before)) return;
    }
    this.assertVisibleTextEdit(s);
    assertCellTableRemovable(a, from, table);
    return {from, table};
  }
  lines(container?: Position, onlyPage?: number) {
    const a = this.adapter;
    // Share immutable metadata only for this synchronous page traversal.
    // Every existing owner/affinity check and required layout read still runs.
    return a.withUpdateReads(() => {
    const cacheKey=JSON.stringify([container??null,onlyPage??null]);
    const current=this.viewLineCurrent?.()===true;
    if(!current)this.viewLines?.clear();
    const previous=current?this.viewLines?.get(cacheKey):undefined;
    if(previous)return copy(previous);
    const navigationOwner = this.textRunOwnerReader(this.viewOwners);
    const all: {
      page: number;
      y: number;
      runs: Run[];
    }[] = [];
    for (let page = onlyPage ?? 0, end = onlyPage === undefined ? a.pageCount : onlyPage + 1; page < end; page++) {
      const runs = a.runs(page);
      for (const r of runs) {
        const owner = navigationOwner(r);
        if (!owner || (container && !sameContainer(container, owner))) continue;
        a.position(r, 0);
        if (
          r.cellIdx === undefined &&
          r.text === "" &&
          runs.some(
            // Suppress a leading placeholder. A separately laid-out host end
            // belongs to the next visual line after its table cells.
            (c) => c.parentParaIdx === r.paraIdx && c.secIdx === r.secIdx &&
              c.y + c.h > r.y,
          )
        )
          continue;
        let line = all.find((l) => l.page === page && Math.abs(l.y - r.y) < 1);
        if (!line) {
          line = { page, y: r.y, runs: [] };
          all.push(line);
        }
        line.runs.push(r);
      }
    }
    all.sort((a,b)=>a.page-b.page||a.y-b.y);
    if(this.viewLineCurrent?.()&&this.viewLines&&this.viewLines.size<8)
      this.viewLines.set(cacheKey,copy(all));
    return all;
    });
  }
  tabAddsRow(backward = false) {
    const s = this.selection, p = s.focus;
    if (backward || p.kind !== "cell" || p.textbox || nested(p)) return false;
    if (s.kind !== "caret" && (s.kind !== "cells" || s.phase !== 1)) return false;
    const cells = this.adapter.cells(p);
    return cells.at(-1)?.cellIdx === p.cell &&
      (s.kind === "caret" || cells.every(cell => cell.rowSpan === 1 && cell.colSpan === 1));
  }
  tab(backward = false) {
    this.validateSelection(this.selection);
    const s = this.selection, p = s.focus;
    const cellBlock = s.kind === "cells" && s.phase !== 3;
    if (p.kind !== "cell" || p.textbox) return;
    if (this.tabAddsRow(backward)) {
      this.execute({ type: "table-edit", operation: "row-add", fromTableTab: true });
      return;
    }
    const cells = this.adapter.cells(p);
    const index = cells.findIndex(c => c.cellIdx === p.cell);
    if (index < 0) return;
    const current = cells[index];
    let row = current.row;
    let next: (typeof cells)[number] | undefined = cells[index + (backward ? -1 : 1)];
    if (cellBlock) {
      // A vertically merged cell can be reached on more than one logical row.
      // Carry that row only across consecutive moves of this selection.
      if (this.tabRow?.selection === s) row = this.tabRow.row;
      const columns = cells.reduce((n, c) => Math.max(n, c.col + c.colSpan), 0);
      let col = backward ? current.col - 1 : current.col + current.colSpan;
      if (col < 0) { row--; col = columns - 1; }
      else if (col >= columns) { row++; col = 0; }
      next = cells.find(c => row >= c.row && row < c.row + c.rowSpan &&
        col >= c.col && col < c.col + c.colSpan);
    }
    if (next) {
      const target = { ...p, cell: next.cellIdx, cellPara: 0, offset: 0 };
      if (backward && !cellBlock && !nested(p)) {
        target.cellPara = this.adapter.count(target) - 1;
        target.offset = this.adapter.length(target);
      }
      if (cellBlock) {
        const block: Selection = { ...s, anchor: s.phase === 2 ? s.anchor : copy(target), focus: target };
        this.validateSelection(block);
        this.selection = block;
        this.tabRow = { selection: block, row };
        this.block = false;
      } else this.point(target);
    } else if (nested(p) && !(cellBlock && (backward || s.phase === 2))) this.point(this.adapter.parent(p, backward));
    // Shift+Tab in the first root cell retains the original caret/paragraph.
  }
  private hasFloatingBodyTable(s: Selection, owners?:OwnerProjection) {
    if (
      s.kind !== "text" ||
      s.anchor.kind !== "body" ||
      s.focus.kind !== "body"
    )
      return false;
    const [from, to] = ordered(s.anchor, s.focus);
    return ownerLists(this.adapter,owners).some(
      (l: any) =>
        l.isCell &&
        l.hostListId === 0 &&
        l.sectionIndex === from.sec &&
        l.hostPara >= from.para &&
        l.hostPara <= to.para &&
        !this.adapter
          .inline({
            kind: "body",
            sec: from.sec,
            para: l.hostPara,
            offset: 0,
          })
          .some((t) => t.controlIndex === l.controlIndex),
    );
  }
  assertSupportedSelection(s: Selection, owners?:OwnerProjection) {
    if (crossSectionBounds(s)) throw Error("구역 간 선택에는 편집 메뉴의 지우기를 사용할 수 있습니다.");
    if (this.hasFloatingBodyTable(s, owners))
      throw Error(
        "표를 포함한 본문 블록 편집은 아직 지원하지 않습니다. F5 셀 블록을 사용하세요.",
      );
  }
  private validateSelection(s: Selection, validateCells = () => { this.cells(s); }, validateFocus?: (p: Position) => void,
      observeFocus?: (target:ParagraphTarget)=>void) {
    return this.adapter.withUpdateReads(() => {
    this.resolveCurrent(s,observeFocus);
    const a = this.adapter;
    if (validateFocus) validateFocus(s.focus);
    else a.validate(s.focus);
    if (s.kind === "text") {
      a.validate(s.anchor);
      if (!crossSectionBounds(s)) ordered(s.anchor, s.focus);
    } else if (s.kind === "cells") {
      a.validate(s.anchor);
      if (![1, 2, 3].includes(s.phase))
        throw Error("잘못된 셀 선택 단계입니다.");
      validateCells();
    } else if (s.kind === "table") {
      requireSelectableTable(a,s.focus);
      validateCells();
    }
    else if(s.kind==="objects"){
      if(s.members.length<2||s.members.some(t=>!objectFrame(a,t)))throw Error("여러 개체의 선택 위치가 변경되었습니다.");
    } else if (s.kind !== "caret" && s.kind !== "object")
      throw Error("잘못된 선택 종류입니다.");
    });
  }

  tableTrackDraftProfile(adding: boolean, s = this.selection, grid?: ReturnType<RhwpAdapter["cells"]>): "ordinary" | "merged" {
    const p = s.focus;
    if (p.kind !== "cell" || nested(p)) throw Error("본문 표의 셀을 선택하세요.");
    const cells = grid ?? this.adapter.cells(p);
    if (cells.every(c => c.rowSpan === 1 && c.colSpan === 1)) return "ordinary";
    const cell = cells.find(c => c.cellIdx === p.cell);
    if (!coreRuntimeHasCapability(this.adapter.doc, "structural-table-frame") ||
        !(s.kind === "caret" || s.kind === "cells" && s.phase === 1 && s.anchor.cell === p.cell) || !cell)
      throw Error(adding ? "줄이나 칸을 추가할 기준 셀 하나를 선택하세요."
        : "줄이나 칸을 지울 기준 셀 하나를 선택하세요.");
    return "merged";
  }

  tableTrackDeleteCounts(s = this.selection, grid?: ReturnType<RhwpAdapter["cells"]>) {
    const p = s.focus;
    const cell = p.kind === "cell" && (grid ?? this.adapter.cells(p)).find(c => c.cellIdx === p.cell);
    if (!cell) throw Error("줄이나 칸을 지울 기준 셀을 확인할 수 없습니다.");
    return { row: cell.rowSpan, col: cell.colSpan };
  }

  nestedTrackDraftOptions(mode: "add" | "delete") {
    const s = this.selection;
    if (!nested(s.focus) || !(s.kind === "caret" || s.kind === "cells" && this.cells(s).length === 1)) return [];
    const deleteCounts = mode === "delete" ? this.tableTrackDeleteCounts(s) : undefined;
    return (["row", "col"] as const).flatMap(axis => {
      const command = { type: "table-edit", operation: `${axis}-${mode}`, ...(deleteCounts && {count: deleteCounts[axis]}) } as const;
      const probe = mode === "add" ? { ...command, after: true } : command;
      return this.tableCommandReason(probe) ? [] : [{ axis, command }];
    });
  }

  tableSplitDraftTarget(s = this.selection, grid?: ReturnType<RhwpAdapter["cells"]>) {
    const p = s.focus;
    if (p.kind !== "cell" || (s.kind !== "caret" && s.kind !== "cells"))
      throw Error("나눌 셀에 커서를 두거나 셀 블록을 선택하세요.");
    this.validateSelection(s);
    const a = this.adapter, cells = grid ?? a.cells(p);
    const selected = s.kind === "cells" ? this.cells(s) : uniqueCells(cells.filter(c => c.cellIdx === p.cell));
    if (!selected.length) throw Error("나눌 셀의 정확한 위치를 확인할 수 없습니다.");
    for (const cell of selected) a.assertEditable({ ...p, cell: cell.cellIdx, cellPara: 0, offset: 0 });
    if (cells.every(c => c.rowSpan === 1 && c.colSpan === 1)) return { focus: p, selected, merged: undefined };
    const cell = selected[0];
    const merged = selected.length > 1 || cell.rowSpan === 1 && cell.colSpan === 1
      ? { rows: 1, cols: 2 }
      : { rows: cell.rowSpan, cols: cell.colSpan };
    return { focus: p, selected, merged };
  }

  private validateCommand(command: Command, s: Selection, observeResizeGrid?: (p:Position, grid:ReturnType<RhwpAdapter["cells"]>)=>void, displayCells?:RhwpAdapter["cells"],
      widthInputs?:WidthPreviewAdmission, resolved?:ParagraphTarget) {
    if (command.type === "table-edit" && command.operation === "row-delete" && nested(s.focus))
      assertNestedRowDeletion(this.adapter, s,
        s.kind === "cells" ? this.cells(s).map(c => c.cellIdx) : [s.focus.kind === "cell" ? s.focus.cell : -1],
        command.count);
    if (command.type === "cell" && hasCellLayout(command.props)) {
      const p = s.focus;
      if (p.kind !== "cell" || nested(p)) throw Error("일반 셀의 안 여백·세로 정렬만 지원합니다.");
      const selected = s.kind === "cells" || s.kind === "table" ? this.cells(s) : this.adapter.cells(p).filter(c => c.cellIdx === p.cell);
      if (selected.some(c => c.rowSpan !== 1 || c.colSpan !== 1)) throw Error(cellLayoutHold);
      for (const c of selected) this.adapter.validateCellBox({ ...p, cell: c.cellIdx }, command.props);
    }
    if (command.type === "char") normalizeUnderlineChange(command.props);
    if (
      command.type === "paragraph" &&
      ["fontLineHeight", "autoSpaceKrEn", "autoSpaceKrNum"].some(
        (key) =>
          command.props[key] === true &&
          this.formatTargets("paragraph", s).some(
            (t) =>
              t.p.kind === "body" && this.adapter.paraProps(t.p)[key] !== true,
          ),
      )
    )
      throw Error(
        "NOT_SUPPORTED: 본문 자동 간격은 저장만 지원하고 화면에는 반영되지 않습니다. 기존 값 유지·명시적 해제는 가능합니다.",
      );
    if (
      command.type === "char" &&
      "outlineType" in command.props &&
      this.formatTargets("char", s).some(
        (t) =>
          t.p.kind === "body" &&
          this.formatSamples("char", t).some(
            (current) => current.outlineType !== command.props.outlineType,
          ),
      )
    )
      throw Error(
        "NOT_SUPPORTED: 본문 외곽선은 저장만 지원하고 설치 Core SVG 화면에는 반영되지 않습니다. 기존 값은 보존됩니다.",
      );
    if (
      command.type === "char" &&
      (Array.isArray(command.props.charOffsets) ||
        [2, 3, 5, 6].some((n) => `charOffsetsLanguage${n}` in command.props)) &&
      this.formatTargets("char", s).some(
        (t) =>
          t.p.kind === "body" &&
          this.formatSamples("char", t).some((current) =>
            [2, 3, 5, 6].some(
              (n) =>
                (`charOffsetsLanguage${n}` in command.props &&
                  command.props[`charOffsetsLanguage${n}`] !==
                    current.charOffsets?.[n]) ||
                (Array.isArray(command.props.charOffsets) &&
                  command.props.charOffsets[n] !== current.charOffsets?.[n]),
            ),
          ),
      )
    )
      throw Error(
        "NOT_SUPPORTED: 본문 한자·일어·기호·사용자 글자 위치는 저장만 지원하고 화면에는 반영되지 않습니다. 기존 값은 보존됩니다.",
      );
    if (
      command.type === "paragraph" &&
      this.formatTargets("paragraph", s).some((t) => {
        if (t.p.kind !== "body") return false;
        const current = this.adapter.paraProps(t.p),
          props = command.props,
          spacing = Array.isArray(current.borderSpacing)
            ? current.borderSpacing
            : [];
        // Commands are already in Core units (borderGap UI pt → HWPUNIT).
        return [0, 1].some(
            (n) =>
              (`borderGap${n}` in props &&
                props[`borderGap${n}`] !== spacing[n]) ||
              (Array.isArray(props.borderSpacing) &&
                props.borderSpacing[n] !== spacing[n]),
        );
      })
    )
      throw Error(bodyBorderHold);
    if (command.type === "paragraph")
      for (const name of ["keepLines", "widowOrphan"] as const)
        if (
          command.props[name] === true &&
          this.formatTargets("paragraph", s).some(
            (t) =>
              t.p.kind === "body" && this.adapter.paraProps(t.p)[name] !== true,
          )
        )
          throw Error(lineProtectionBodyUnsupported(name));
    if (
      command.type === "paragraph" &&
      command.props.keepWithNext === true &&
      this.formatTargets("paragraph", s).some(
        (t) => this.adapter.paraProps(t.p).keepWithNext !== true,
      )
    )
      throw Error(keepWithNextHold);
    if (command.type === "resize" && command.cellOnly) assertLocalResizeProof(this,command);
    if (command.type === "resize" && command.cellOnly && !command.redistribute)
      throw Error("현재 셀 조절 축이 없습니다.");
    if (command.type === "resize" && command.redistribute) {
      redistribution(this, command, s);
      return;
    }
    if (command.type === "resize") {
      const p = s.focus;
      if (p.kind !== "cell" || nested(p))
        throw new UnsupportedTableOperation("resize-scope", "중첩 또는 본문 크기 변경 미지원");
      if (![command.width, command.height].every(Number.isFinite))
        throw Error("유효한 크기 변경량이 필요합니다.");
      const all = displayCells?displayCells(p):this.adapter.cells(p);
      observeResizeGrid?.(p,all);
      const merged=all.some(c=>c.rowSpan>1||c.colSpan>1)?prepareMergedGridResize(this.adapter,s,command,this.cells(s)):undefined;
      if(merged)return merged;
      const selected = resizeCells(this, command,s,displayCells);
      if (command.width !== 0 && selected.some((c) => c.colSpan > 1) &&
          !(command.trackBoundary && this.adapter.widthContentFrameIdentified))
        throw new UnsupportedTableOperation("resize-scope",
          "열 병합 셀 너비 변경 보류: 설치 Core 표 폭 정합성 검토 중",
        );
      if (
        command.height !== 0 &&
        selected.some((c) => c.rowSpan > 1)
      )
        throw new UnsupportedTableOperation("resize-height-scope",
          this.adapter.heightCandidateIdentified
            ? "고정 후보도 세로 복수·행 병합 셀 높이 범위는 미입증: 변경 보류 · 검토 중"
            : "세로 복수·행 병합 셀 높이 변경 보류: 설치 Core 크기 정확성 검토 중",
        );
      // Fixed shrink never raises an undersized stored height to the content floor.
      // Admit only this pure negative-height path; other mismatched-frame edits
      // retain their guard and the existing exact size/no-op History check.
      if(command.height!==0&&!(command.width===0&&command.height<0&&this.adapter.heightCandidateIdentified)&&selected.some(c=>c.colSpan>1&&Math.abs(c.h*HU_PER_CSS_PX-this.adapter.cellProps({...p,cell:c.cellIdx}).height)>=4))
        throw new UnsupportedTableOperation('resize-merged-height-frame','선언 높이와 표시 높이가 다른 병합 셀의 높이 조절은 보류합니다.');
      if (command.width > 0) {
        // Only the documented single-column, horizontal inline body frame is
        // provable here. Unknown layouts remain blocked; never clamp geometry.
        const a = this.adapter, readWidth:WidthLookup=widthInputs?.(p,resolved,all)??((method,...args)=>a.call(method,...args)),
          page = readWidth("getPageDef", p.sec),
          cols = a.call("getColumnDef", p.sec);
        const table = readWidth("getTableProperties", p.sec, p.para, p.control);
        const para = a.call("getParaPropertiesAt", p.sec, p.para);
        const rawPara = paragraphAdjustmentRaw(a,{kind:'body',sec:p.sec,para:p.para,offset:0});
        // ParaShape IR margins are exact 2x HU (the same contract used by
        // paragraph adjustments). The display query is rounded CSS px, not HU.
        // Account for existing nonzero margins instead of refusing them all.
        const margins=[rawPara.LeftMargin,rawPara.RightMargin].map(v=>typeof v==='number'?v:NaN);
        if (
          cols.columnCount !== 1 ||
          page.landscape ||
          page.marginGutter !== 0 ||
          !table.treatAsChar ||
          table.cellSpacing !== 0 ||
          table.hasCaption ||
          table.horzOffset !== 0 ||
          table.textWrap !== "TopAndBottom" ||
          margins.some(v=>!Number.isSafeInteger(v)||v<0) ||
          !Number.isFinite(para.indent) || para.indent > 0
        )
          throw new UnsupportedTableOperation("resize-scope", "현재 배치의 표 폭 상한 확인 불가: 크기 증가 보류");
        const bound = page.width - page.marginLeft - page.marginRight -
          margins.reduce((sum,v)=>sum+Math.trunc(v/2),0);
        // A negative first-line indent does not shrink the single-column page
        // frame. Do not grant its extra overhang as resize space: the same full
        // projected grid + outer-margin bound below remains mandatory.
        const chosen = new Set(selected.map((c) => c.cellIdx));
        const cells = all.map((c) => ({
          ...c,
          width: readWidth(
            "getCellProperties",
            p.sec,
            p.para,
            p.control,
            c.cellIdx,
          ).width,
        }));
        if (
          ![
            page.width,
            page.marginLeft,
            page.marginRight,
            table.outerLeft,
            table.outerRight,
          ].every((v) => Number.isFinite(v) && v >= 0) ||
          !Number.isFinite(bound) ||
          bound <= 0 ||
          cells.some((c) => !Number.isFinite(c.width) || c.width <= 0)
        )
          throw Error("표 폭 상한 확인 불가");
        const rows = new Set(cells.map((c) => c.row));
        const projected = Math.max(
          ...[...rows].map((row) =>
            cells
              .filter((c) => c.row <= row && row < c.row + c.rowSpan)
              .reduce(
                (sum, c) =>
                  sum + c.width + (chosen.has(c.cellIdx) ? command.width : 0),
                0,
              ),
          ),
        );
        if (projected + table.outerLeft + table.outerRight > bound)
          throw new UnsupportedTableOperation('resize-parent-bound',"표 너비가 본문 여백을 제외한 부모 폭을 초과합니다.");
      }
    }
    if (
      command.type === "clear-cells" &&
      s.kind !== "cells" &&
      s.kind !== "table"
    )
      throw Error("셀 블록을 먼저 선택하세요.");
    if(command.type==='table-edit'&&(command.count!==undefined||command.after!==undefined||command.fromCellBlock)) {
      const p=s.focus,count=command.count??1;
      if(p.kind!=='cell'||!Number.isSafeInteger(count)||count<1||count>16||command.after!==undefined&&typeof command.after!=='boolean'||['merge','split'].includes(command.operation))throw Error('표의 줄/칸 수·위치를 확인하세요.');
      const all=this.adapter.cells(p),selected=s.kind==='cells'?this.cells(s):all.filter(c=>c.cellIdx===p.cell),first=selected[0];
      if(!first)throw Error('줄이나 칸의 기준 셀을 선택하세요.');
      if (nested(p)) {
        if (command.fromCellBlock ||
            !(s.kind === 'caret' || s.kind === 'cells') || selected.length !== 1)
          throw Error('중첩 표에서 편집 기준 셀 하나를 선택하세요.');
        if (command.operation.endsWith('-delete') &&
            count !== (command.operation === 'row-delete' ? first.rowSpan : first.colSpan))
          throw Error('기준 셀이 차지하는 줄이나 칸을 확인하세요.');
      } else if(command.fromCellBlock) {
        const axis=command.operation==='row-delete'?'row':command.operation==='col-delete'?'col':undefined;
        if(!axis||s.kind!=='cells'||command.count===undefined||command.after!==undefined||this.selectedDeleteTracks()[axis]!==count)
          throw Error('선택한 줄/칸을 확인할 수 없습니다. 취소 후 다시 선택하세요.');
      } else {
        const adding = command.operation.endsWith("-add");
        const merged = this.tableTrackDraftProfile(adding, s, all) === "merged";
        if (merged && !adding) {
          const axis = command.operation.startsWith("row") ? "row" : "col";
          const expected = this.tableTrackDeleteCounts(s,all)[axis];
          if (count !== expected) throw Error("기준 셀이 차지하는 줄이나 칸을 확인하세요.");
        }
      }
      const size=Math.max(...all.map(c=>command.operation.startsWith('row')?c.row+c.rowSpan:c.col+c.colSpan)),at=command.operation.startsWith('row')?first.row:first.col;
      if(command.operation.endsWith('delete')&&at+count>size)throw Error('지울 줄/칸 수가 현재 표 경계를 넘습니다.');
    }
    if (command.type === "table-edit" && command.operation === "merge") {
      if (s.kind !== "cells") throw Error("병합할 셀 블록을 먼저 선택하세요.");
      const cells = this.cells(s);
      if (cells.length < 2)
        throw Error("병합하려면 두 개 이상의 셀을 선택하세요.");
      const r0 = Math.min(...cells.map((c) => c.row)),
        c0 = Math.min(...cells.map((c) => c.col)),
        r1 = Math.max(...cells.map((c) => c.row + c.rowSpan)),
        c1 = Math.max(...cells.map((c) => c.col + c.colSpan));
      if (
        cells.reduce((area, c) => area + c.rowSpan * c.colSpan, 0) !==
        (r1 - r0) * (c1 - c0)
      )
        throw Error("병합할 셀을 빈틈 없는 사각형으로 선택하세요.");
    }
  }
  needsLevelRaiseConfirmation(direction: -1 | 1) {
    if (direction > 0 || this.selection.kind === "caret") return false;
    const targets = this.formatTargets("paragraph", this.selection);
    if (targets.length < 2 || !this.paragraphStepPlan("list-level", direction).length) return false;
    return targets.some(({p}) => {
      const props = this.adapter.paraProps(p);
      return (props.headType === "Number" || props.headType === "Outline") && props.paraLevel === 0;
    });
  }
  // Read-only UI preflight reuses the same selection/merge contracts as execute.
  // Core remains authoritative for geometry/path-specific atomic rejection.
  paragraphStepPlan(type:'list-level'|'line-spacing-step',direction:-1|1,s=this.selection,owners?:OwnerProjection,prepared?:ReturnType<Interaction["targets"]>, checkEditable?:(p:Position)=>void) {
    this.validateSelection(s);return paragraphStepPlan(this.adapter,this.formatTargets('paragraph',s,owners?.isCurrent(this.adapter)?prepared:undefined),type,direction,checkEditable);
  }
  hasLocalResizeEdge(command: Extract<Command,{type:'resize'}>):boolean {
    const s=this.selection;
    if(!command.cellOnly||s.kind!=='cells'||s.focus.kind!=='cell'||nested(s.focus))return false;
    if(localBoundaryCommand(this,command,s))return true;
    // Legacy compensation cannot cross a sheet or a merged track. Do not
    // request an asynchronous source proof if no local mutation is possible.
    const boxes=this.adapter.cells(s.focus);
    if(boxes.some(box=>box.pageIndex!==boxes[0].pageIndex))return false;
    try{return redistribution(this, command,s).updates.length>0;}
    catch(error){if(isResizeStop(error))return false;throw error;}
  }
  localResizeReason(command: Extract<Command,{type:'resize'}>): string {
    try { this.validateSelection(this.selection);this.hasLocalResizeEdge(command);return ''; }
    catch(error){return isResizeStop(error)?'':String(error);}
  }
  private widthPreviewSequence=0;
  /** Wrap only the existing synchronous passive writer. The same exact
   * resolved owner is checked for each preview; command execution has no port. */
  withWidthPreviewInputs<T>(view:()=>string|undefined, active:()=>boolean,
      run:(reader?:(site:WidthSite)=>WidthPreviewAdmission)=>T,
      observe?:(scope:number,event:WidthEvent)=>void):T {
    const v=view(),a=this.adapter,owner=this.tableDisplayGridOwner("caret");
    if(v===undefined||!owner||!active())return run();
    const current=()=>active()&&this.adapter===a&&view()===v&&owner.current();
    const id=++this.widthPreviewSequence;
    const scope=a.openWidthPreviewInputs(current,observe?(row)=>observe(id,row):undefined);
    if(!scope)return run();
    try{return run(site=>(p,resolved,grid)=>{
      if(p.kind!=="cell"||!scope.valid()||!owner.matches(p,resolved)||!ordinaryPreviewGrid(grid,p.cell))return;
      const read=scope.by(site);
      return <K extends WidthMethod>(method:K,...args:WidthArgs<K>)=>{
        const same=method==="getPageDef" ? args.length===1&&args[0]===p.sec :
          args.length===(method==="getCellProperties"?4:3)&&args[0]===p.sec&&args[1]===p.para&&args[2]===p.control&&
          (method!=="getCellProperties"||grid.some(c=>c.cellIdx===args[3]));
        return same?read(method,...args):a.call(method,...args);
      };
    });}
    finally{scope.close();owner.retire();}
  }
  /** @internal Same synchronous table-menu display. The owner read starts only
   * from a validateSelection callback, after the existing live ref resolution. */
  withTableMenuPreview<T>(grid:readonly import("./model.js").CellBox[]|undefined,
      currentView:()=>string|undefined, read:(reason:(c:Parameters<Interaction["tableCommandReason"]>[0])=>string)=>T,
      reuseRawHit=false,gridOwner?:NonNullable<ReturnType<Interaction["tableDisplayGridOwner"]>>, widthInputs?:WidthPreviewAdmission):T {
    const s=this.selection, a=this.adapter, h=this.history;
    const legacy=(c:Parameters<Interaction["tableCommandReason"]>[0])=>this.tableCommandReason(c,undefined,undefined,undefined,widthInputs);
    if(!grid || s.kind!=="caret" || s.focus.kind!=="cell" || nested(s.focus) || !this.reference?.focus ||
        this.selectionError || !ordinaryPreviewGrid(grid,s.focus.cell)) return read(legacy);
    const view=currentView();
    if(view===undefined) return read(legacy);
    const ref=this.reference, generation=this.selectionGeneration, stamp=JSON.stringify(s);
    const currentHistory=h.checkpoint();
    const fence=a.tablePreviewFence();
    const live=()=>fence() && (!gridOwner||gridOwner.current()) && this.selection===s && this.reference===ref && this.selectionGeneration===generation &&
      JSON.stringify(s)===stamp && this.history===h && currentHistory() && currentView()===view;
    let receipt:ReturnType<RhwpAdapter["tablePreviewOwner"]>;
    let attempted=false,open=true;
    const provider=(p:Position,target?:ParagraphTarget)=>{
      if(!open || !live() || (gridOwner&&!gridOwner.matches(p,target)))return;
      if(!attempted){
        attempted=true;
        receipt=a.tablePreviewOwner(p,live,!reuseRawHit || !a.hasCurrentCursorModelRead(),
          gridOwner&&target?{target,reference:ref,generation,view,grid,history:h}:undefined);
      }
      return receipt;
    };
    const observe=gridOwner ? (target?:ParagraphTarget)=>{if(!target)gridOwner.retire();} : undefined;
    try {return read(c=>open ? this.tableCommandReason(c,provider,undefined,observe,widthInputs) : this.tableCommandReason(c));}
    finally {open=false;receipt?.close();}
  }
  /** @internal Passive toolbar only. First verdict pays its existing grid read;
   * subsequent checks can share only a current structural owner, never geometry. */
  toolbarTableReasons(commands:readonly Parameters<Interaction["tableCommandReason"]>[0][],
      busy:()=>boolean,currentView:()=>string|undefined, phase3:boolean,widthInputs?:WidthPreviewAdmission):string[] {
    const legacy=(c:Parameters<Interaction["tableCommandReason"]>[0])=>busy()?"입력 처리 중":this.tableCommandReason(c,undefined,undefined,undefined,widthInputs);
    const a=this.adapter;
    if(!phase3||commands.length<2||busy()||a.hasCurrentCursorModelRead())return commands.map(legacy);
    const view=currentView();
    const owner=view===undefined?undefined:this.tableDisplayGridOwner("caret");
    if(!owner)return commands.map(legacy);
    let proof:readonly import("./model.js").CellBox[]|undefined;
    let resolved:ParagraphTarget|undefined;
    const first=this.tableCommandReason(commands[0],undefined,(p,grid)=>{
      if(owner.matches(p,resolved)&&ordinaryPreviewGrid(grid,p.kind==="cell"?p.cell:-1))
        proof=grid.map(c=>({...c}));
    },target=>{resolved=target;},widthInputs);
    const ready=proof;
    if(currentView()!==view||!owner.sameOwner()||(ready&&!owner.current()))return commands.map(legacy);
    if(first||!ready||a.hasCurrentCursorModelRead())return [first,...commands.slice(1).map(legacy)];
    const rest=this.withTableMenuPreview(ready,()=>currentView()===view&&owner.current()?view:undefined,
      reason=>commands.slice(1).map(c=>busy()?"입력 처리 중":reason(c)),true,owner,widthInputs);
    return currentView()===view&&owner.sameOwner() ? [first,...rest] : commands.map(legacy);
  }

  /** @internal Only the closed table-menu writer opts into this read pair. */
  perf4PassiveTableReason(command: Parameters<Interaction["tableCommandReason"]>[0], view:()=>string|undefined) {
    const a=this.adapter, owner=this.tableDisplayGridOwner("caret"), start=view();
    if(!owner || start===undefined)return this.tableCommandReason(command);
    let receipt:ReturnType<RhwpAdapter["openPerf4TableReasonOwner"]>;
    try {
      return this.tableCommandReason(command,(p,resolved)=>{
        // validateSelection has just resolved the original ref; same numeric
        // address alone cannot admit the second topology read.
        if(p.kind!=="cell" || !owner.matches(p,resolved) || view()!==start)return;
        receipt=a.openPerf4TableReasonOwner(p,()=>owner.current()&&view()===start);
        return receipt;
      });
    } finally {receipt?.close();owner.retire();}
  }

  tableCommandReason(
    command: Extract<Command, { type: "table-edit" | "resize" | "cell" | "control-key" }>,
    owner?: (p:Position,target?:ParagraphTarget)=>ReturnType<RhwpAdapter["tablePreviewOwner"]>,
    observeResizeGrid?: (p:Position,grid:ReturnType<RhwpAdapter["cells"]>)=>void,
    observeFocus?: (target?:ParagraphTarget)=>void,
    widthInputs?:WidthPreviewAdmission,
  ): string {
    let resolved:ParagraphTarget|undefined;
    try {
      const s = this.selection,
        p = s.focus;
      let display:ReturnType<RhwpAdapter["tablePreviewOwner"]>;
      this.validateSelection(s,undefined,owner ? focus=>{
        display=owner(focus,resolved);
        if(display) display.validate(focus);
        else this.adapter.validate(focus);
      } : undefined,owner||observeFocus||widthInputs&&command.type==="resize"&&command.width>0 ? target=>{resolved=target;observeFocus?.(target);} : undefined);
      if (p.kind !== "cell" || p.textbox) throw Error("표의 셀을 먼저 선택하세요.");
      for (const t of this.targets(s)) {
        if(display) display.check(t.p);
        else this.adapter.assertEditable(t.p);
      }
      this.validateCommand(command, s,observeResizeGrid,command.type==="resize"&&s.kind==="caret"?display?.cells:undefined,widthInputs,resolved);
      if(command.type==='control-key')prepareControlKey(this.adapter,s,command.action);
      if (nested(p) && command.type !== "table-edit")
        throw Error("중첩 셀 속성·크기 변경 미지원");
      if (command.type === "table-edit" && nested(p)) {
        if (typeof this.adapter.doc.editTableStructureByPath !== "function")
          throw Error("중첩 표 구조 API 미지원");
        const cells = this.adapter.cells(p);
        if (command.operation === "split") {
          const selected =
            s.kind === "cells"
              ? this.cells(s)
              : cells.filter((c) => c.cellIdx === p.cell);
          if (selected[0]?.rowSpan === 1 && selected[0]?.colSpan === 1)
            throw Error("해제할 병합 셀이 없습니다.");
        }
      }
      return "";
    } catch (e) {
      if(!resolved)observeFocus?.();
      return command.type==='resize'&&isResizeStop(e)?'':String(e);
    }
  }
  assertVisibleTextEdit(selection = this.selection) {
    // The native pointer fence is authoritative for a clipped atomic inline
    // table. A logical caret can reach its stored text via keyboard movement.
    // Compare in paper units, independent of zoom, scroll and page mounting.
    if (selection.kind !== "caret" && selection.kind !== "text") return;
    const a = this.adapter;
    const points = selection.kind === "text" && !samePosition(selection.anchor, selection.focus)
      ? [selection.anchor, selection.focus] : [selection.focus];
    for (const p of points) {
      if (p.kind !== "cell") continue;
      const {pageIndex, x, y} = this.trailingCellCaretRect(selection) ?? a.rect(p);
      if (y < a.readLayout("getPageInfo", pageIndex).height) continue;
      try {
        a.readModel("hitTest", pageIndex, x, y);
      } catch (error) {
        // wasm-bindgen may throw a string for a native render error.
        if (nativeStop("hitTest", error) === "outside-physical-page")
          throw new ClippedTextEdit();
        throw error;
      }
    }
  }
  private completedCommand?: EditOutcome;
  /** Observation only. No document, user text, or exception is retained here. */
  get lastCommandOutcome() { return this.completedCommand; }
  execute(
    command: Command,
    captured?: ExecutionCapture,
  ) {
    const revision = this.adapter.revision;
    const prior = this.history.lastTransaction;
    const trace = this.commandTrace(command);
    try {
      const doc=this.adapter.doc;
      const result = cursorModelMemoEnabled(doc) ? withFreshCursorModel(doc,()=>this.executeObserved(command,captured))
        : this.executeObserved(command,captured);
      const current = this.history.lastTransaction;
      this.completedCommand = current && current !== prior ? current : {
        status:this.adapter.revision === revision ? "unchanged" : "applied",
        rollback:"none", nested:false,
      };
      if (trace) recordDiagnosticCommand(trace, this.completedCommand.status === "unchanged" ? "noop" : "ok");
      return result;
    } catch (error) {
      const current = this.history.lastTransaction;
      const receipt = current !== prior ? current : undefined;
      const rollback = error instanceof HistoryRestoreError ? "failed" : receipt?.rollback ?? "none";
      const stopped = command.type === "resize" && this.adapter.revision === revision &&
        (!receipt || rollback === "restored" || receipt.status === "refused") && isResizeStop(error);
      this.completedCommand = {
        status:stopped ? "unchanged" : rollback !== "none" || this.adapter.revision !== revision ||
          receipt?.status === "failed" ? "failed" : "refused",
        rollback, nested:receipt?.nested ?? false,
        ...(error instanceof UnsupportedTableOperation ? {code:error.code} : {}),
      };
      if(stopped){
        if(trace)recordDiagnosticCommand(trace,'noop');
        return;
      }
      if (!(error instanceof ClippedTextEdit)) {
        if (error instanceof UnsupportedTableOperation && command.type === "resize") {
          recordDiagnosticCommand(this.resizeRefusalTrace(error.code), "fail");
        }
        freezeDiagnosticFor(error, "COMMAND_FAILED", "interaction", trace ?? command.type);
      }
      throw error;
    }
  }
  private commandTrace(command: Command): DiagnosticCommand | undefined {
    if (command.type === "insert" || command.type === "delete") return;
    if (command.type === "table-edit") return `table.${command.operation}`;
    if (command.type !== "resize") return command.type;
    const {width, height} = command;
    const axis = width && height ? "both" : height ? "height" : "width";
    const direction = width * height < 0 ? "mixed" : width < 0 || height < 0 ? "decrease" : "increase";
    const range = this.selection.kind === "cells" && !samePosition(this.selection.anchor, this.selection.focus)
      ? ".range" : "";
    return `resize.${axis}.${direction}${range}`;
  }
  private resizeRefusalTrace(code: string): DiagnosticCommand {
    if (code === "resize-track-contentWidthFloor" || code === "resize-track-contentHeightFloor")
      return "resize.reason.content-floor";
    if (code === "resize-parent-bound" || code === "resize-track-exceedsFrame" || code === "resize-track-clippedBefore")
      return "resize.reason.frame";
    if (["resize-track-staleTarget", "resize-track-stalePlan", "resize-track-unsettledLayout"].includes(code))
      return "resize.reason.stale";
    if (["resize-track-protectedDocument", "resize-track-protectedTarget", "resize-track-protectedAffectedCell"].includes(code))
      return "resize.reason.protected";
    return "resize.reason.unsupported";
  }
  private tryNativeTrackResize(command: RoutedCommand<"resize">, s: Selection, a: RhwpAdapter): boolean {
    const hit = this.trackHit;
    const hitPage = hit?.doc === a.doc && hit.revision === a.revision && samePosition(hit.focus,s.focus)
      ? hit.page : undefined;
    return tryNativeTrackResize(
      this, command, s, hitPage, () => this.cellBoxes(s), () => this.validateSelection(s),
      next => { this.selection = next; this.preferredX = undefined; },
    );
  }
  private executeObserved(
    command: Command,
    captured?: ExecutionCapture,
  ) {
    if(command.type==="paste")checkPasteWork(command);
    const { a, s: initialSelection } = this.prepareCommandExecution(command, captured);
    let route = routeCommand(command);
    // A spacing control is inserted at the active end of a text block in Hancom.
    // Keep the original selection for Undo and run ordinary insertion at that caret.
    // A collapsed text range has no block to replace. Keep an explicit
    // document-wide selection of a paragraph containing only objects intact.
    const s: Selection = initialSelection.kind === "text" && (
      (command.type === "insert" && command.insertAtFocus) ||
      ((command.type === "insert" || command.type === "break") &&
        samePosition(initialSelection.anchor, initialSelection.focus) && !wholeBodySection(a, initialSelection)))
      ? { kind: "caret", focus: initialSelection.focus } : initialSelection;
    // Check the captured visual side before delegating. The replaying
    // editor checks the actual child index and its protection again.
    const confirmed = !this.liveText || !!this.liveText.executeEdit;
    const removal = confirmed && command.type === "delete" && command.confirmedCellTable !== undefined
      ? this.inlineCellTableDeleteTarget(command.backward, s) : undefined;
    if (confirmed && command.type === "delete" && command.confirmedCellTable !== undefined &&
        (!captured || !removal || removal.table.controlIndex !== command.confirmedCellTable))
      throw Error('지울 셀 안의 표가 변경되었습니다. 다시 확인하세요.');
    if (this.liveText) {
      if(this.liveText.executeEdit && !usesAtomStream(command,initialSelection,this.liveText)){
        if(command.type==="resize"&&captured?.resizeSelectionBefore){
          this.assertLiveTarget(captured.resizeSelectionBefore,{...captured,selection:captured.resizeSelectionBefore});
          this.validateSelection(initialSelection);
        }else this.assertLiveTarget(initialSelection, captured);
        return this.liveText.executeEdit(command,initialSelection,
          captured?.parentTableCut?'parent':captured?.cellBlockCut?'block':undefined);
      }
      assertSharedCommand(command, initialSelection);
      if (captured?.cellBlockCut || captured?.parentTableCut || crossSectionBounds(s))
        throw Error("공동편집 중에는 같은 본문 영역 또는 같은 셀 안에서 입력하세요.");
      this.assertLiveTarget(initialSelection, captured);
    }
    if(command.type==='table-edit'){
      command=trackDefaults(a,command,s);
      route=routeCommand(command);
    }
    if (command.type === "cell" && command.placement) {
      this.assertLiveTarget(initialSelection, captured);
      const {placement, ...cell} = command;
      const restore = this.captureDocumentReplacementRollback();
      try {
        this.retarget(this.history.atomic("표/셀 속성", initialSelection, () => {
          this.execute(cell, captured);
          this.execute({type:"table-object", action:"pagination", props:placement}, this.capture());
          return this.selection;
        }));
      } catch (error) {
        restore();
        throw error;
      }
      return;
    }
    if (command.type === "cell" && command.mergedVertical) {
      this.assertLiveTarget(initialSelection, captured);
      if (command.borders || command.cellScope) throw Error("병합 셀 한 개를 선택하세요.");
      return applyMergedAlignmentCommand(this, command.props);
    }
    if (route.kind === "compound") {
      this.assertLiveTarget(initialSelection, captured);
      const edit = route.command;
      if (edit.type === "fit-one-page") return applyPageFitCommand(this, edit);
      if (edit.type === "report-block") return applyReportBlock(this, edit.role);
      return applySearchReplacement(this, edit);
    }
    if (command.type === "delete-line-end" && s.kind === "text") {
      this.validateSelection(s);
      return;
    }
    const crossSection = crossSectionBounds(s);
    const plainTextPaste = plainPaste(command);
    if (route.kind === "convert") {
      const {command} = route;
      this.validateSelection(s);
      if (captured && !sameSelection(captured.selection, this.selection))
        throw Error("표로 옮길 선택이 변경되었습니다.");
      const apply = planBodySelectionToTable(a, s, command.options);
      this.selection = this.history.transact(command.type, s, apply);
      this.block = false;
      this.typing = {};
      this.preferredX = undefined;
      return;
    }
    if (crossSection && (command.type === "delete" || plainTextPaste)) {
      this.validateSelection(s);
      const apply = prepareCrossSectionDelete(a, s);
      this.selection = this.history.transact(plainTextPaste ? "paste" : "delete-body-sections", s, () => {
        const insertion = apply();
        return plainTextPaste ? this.apply(plainTextPaste, insertion) : insertion;
      });
      this.block = false;
      this.typing = {};
      this.preferredX = undefined;
      return;
    }
    if (plainTextPaste && s.kind === "table" && !nested(s.focus)) {
      this.validateSelection(s);
      const slot = a.inline(s.focus).find(item => item.controlIndex === s.focus.control);
      if (slot) {
        // A selected inline table anchors text paste. Only a deliberate
        // delete/cut or a supported structured replacement may remove it.
        const focus: Position = {kind:"body", sec:s.focus.sec, para:s.focus.para, offset:slot.offset};
        a.validate(focus);
        a.assertEditable(focus);
        this.selection = this.history.transact("paste", s, () =>
          this.apply(plainTextPaste, {kind:"caret", focus}));
        this.block = false;
        this.typing = {};
        this.preferredX = undefined;
        return;
      }
    }
    if (crossSection) {
      if (!isTextRangeFormatCommand(command.type)) this.assertSupportedSelection(s);
      if (!sameSelection(s, this.selection))
        throw Error("서식을 적용할 구역 간 선택이 변경되었습니다.");
    }
    // An empty insertion at an exact caret has no edit or History effect.
    // A nonempty selection still means deletion; identical visible text is
    // not a no-op because explicit replacement formatting may differ.
    if (command.type === "insert" && command.text === "" &&
        (s.kind === "caret" || (s.kind === "text" && !selectsCellParagraphTable(s) && samePosition(s.anchor, s.focus)))) {
      this.validateSelection(s);
      return;
    }
    // A direct track shortcut preserves a text range or a multi-cell block.
    if (command.type === "table-edit" && command.fromTableKey &&
        (s.kind === "text" || this.hasMultipleSelectedCells(s))) return;
    if (route.kind === "target") {
      this.executePreparedTargetCommand(route.command, s, a, captured);
      return;
    }
    if (route.kind === "alias") {
      command = this.lowerExecutionAlias(route.command, s, a);
      route = {kind:"direct", command};
    }
    if(s.kind==='caret'&&s.tableContinuation!==undefined&&(command.type==='delete'||command.type==='delete-word')){
      this.validateSelection(s);
      return;
    }
    if (["insert", "delete", "break", "paste", "delete-word", "delete-current-line", "delete-line-end"].includes(command.type))
      this.assertVisibleTextEdit(s);
    // A captured Cut is a proof for one specific deletion. Even an
    // incorrectly paired command must pass the original refusal checks.
    if (route.kind === "page-object" || (route.kind === "delete" && (captured?.parentTableCut ||
        captured?.cellBlockCut || s.kind === "object" && s.focus.kind === "cell"))) {
      this.assertLiveTarget(s, captured);
      this.commitPreparedEdit(s, preparePageObjectEdit(this, route.command, s, captured));
      return;
    }
    this.validateSelection(s);
    if (selectsCellParagraphTable(s)) {
      if (command.type === 'insert' || command.type === 'delete' || command.type === 'delete-word') {
        const text = command.type === 'insert' ? command.text : '';
        if (/[\u0000-\u001F\u007F\u2028\u2029]/u.test(text))
          throw Error('표가 포함된 셀 문단은 줄바꿈 없는 문자로 바꾸세요.');
        const apply = prepareCellParagraphTableEdit(a, s, start => {
          if (!text) return {kind:'caret', focus:start};
          const focus = a.insert(start, text);
          if (Object.keys(this.typing).length) a.format(start, focus.offset, this.typing);
          return {kind:'caret', focus};
        });
        this.selection = this.history.transact(command.type, s, apply);
        this.preferredX = undefined;
        this.block = false;
        return;
      }
      if (['paste', 'break', 'delete-current-line', 'delete-line-end'].includes(command.type))
        throw Error('표가 포함된 셀 문단은 현재 명령으로 바꿀 수 없습니다.');
    }
    if (command.type === 'delete') {
      if (removal) {
        this.selection = this.history.transact('delete', s,
          prepareInlineCellTableRemoval(a, removal.from, removal.table));
        this.typing = {}; this.preferredX = undefined; this.block = false;
        return;
      }
      if (this.executeBodyBlockEdit(s, a)) return;
    } else if ((command.type === 'break' || command.type === 'insert') && bodyRangeInput(command) && this.hasFloatingBodyTable(s)) {
      if (this.executeBodyBlockEdit(s, a, command)) return;
    } else if (!crossSection) this.assertSupportedSelection(s);
    if (route.kind === "position") {
      this.executeCurrentPositionCommand(s, a, captured);
      return;
    }
    if (route.kind === "outline") {
      const {command} = route;
      if (captured && !sameSelection(captured.selection, this.selection))
        throw Error('개요 번호 모양의 선택이 바뀌었습니다. 다시 여세요.');
      const section = outlineSection(s);
      const { style, start, all } = command;
      a.assertEditable(s.focus);
      if (typeof a.doc.setSectionOutline !== 'function') throw Error('이 Core는 구역 개요 번호 변경을 지원하지 않습니다.');
      if (typeof style !== 'string' || !/^(roman|[1-9]\d{0,4})$/.test(style) ||
          !Number.isSafeInteger(start) || start < 0 || start > 65535 || typeof all !== 'boolean')
        throw Error('개요 번호 모양, 시작 번호 또는 적용 범위를 확인하세요.');
      // A local restart at a plain body caret also starts the outline on that paragraph.
      // Other lists, ranges and document-wide definition changes keep their owners.
      const begin = start > 0 && !all && s.kind === 'caret' && s.focus.kind === 'body'
        && a.paraProps(s.focus).headType === 'None';
      const original = begin ? observeStyle(a, s.focus) : undefined;
      const first = original?.paragraphMatchesDefault && !original.differingCharacterRuns
        ? outlineStyle(a.call('getStyleList'), 0) : undefined;
      const shape = first && a.call('getStyleDetail', first.id).paraProps;
      const useStyle = first && shape && shape.headType === 'Outline' && shape.paraLevel === 0 &&
        shape.numberingId === 0 && shape.paraShapeId === first.paraShapeId;
      const reference = a.captureSelection(s);
      this.selection = this.history.transact('section-outline', s, () => {
        const result = a.call('setSectionOutline', section, style, start, all);
        if (!Number.isSafeInteger(result.numberingId) || result.numberingId <= 0 ||
            a.call('getSectionDef', section).outlineNumberingId !== result.numberingId)
          throw Error('Core가 요청한 구역 개요 번호를 반영하지 않았습니다.');
        if (begin) {
          if (useStyle && first) applyStyleAt(a, s.focus, first.id);
          else {
            // Keep authored character runs and paragraph overrides when no default style fits.
            const plan = listPlan(a.paraProps(s.focus), {mode:'Outline', definition:'default', level:0,
              explicit:true}, a.paragraphListCatalog());
            a.paragraph(s.focus, plan.props);
          }
          const actual = a.paraProps(s.focus);
          if (actual.headType !== 'Outline' || actual.paraLevel !== 0 || actual.numberingId !== 0)
            throw Error('현재 문단에 구역 개요 번호가 적용되지 않았습니다.');
        }
        return a.resolveSelection(reference);
      });
      if (useStyle) this.typing = {};
      this.preferredX = undefined;
      return;
    }
    if ((["char-relative", "paragraph-list", "numbering-restart", "paragraph-relative"].includes(command.type) || (command.type === "char" && "underlineType" in command.props) || (command.type === "cell" && (hasCellLayout(command.props)||command.cellScope))) && captured && !sameSelection(captured.selection, this.selection))
      throw Error("문서·선택이 변경되었습니다. 다시 여세요.");
    if (route.kind === "style") {
      this.executeCopiedStyleCommand(route.command, s, a, captured);
      return;
    }
    if (route.kind === "resize" && this.tryNativeTrackResize(route.command, s, a)) return;
    if (command.type === "paragraph" && nested(s.focus))
      validateParagraphDelta(command.props);
    if (nested(s.focus)) {
      if (command.type === "resize")
        throw new UnsupportedTableOperation("resize-nested-scope", "중첩 표의 크기 조절은 아직 지원하지 않습니다.");
      if (command.type === "cell" && (
          !(command.cellScope === "physical" && a.nestedCellAppearanceAvailable ||
            command.cellScope === "block" && a.cellZonePathAvailable) ||
          command.borders || Object.keys(command.props).some(key => key !== "background" && !cellPhysicalBorderKey.test(key))))
        throw Error("중첩 셀의 테두리·배경 적용 범위를 확인하세요.");
    }
    if (
      s.kind === "table" &&
      nested(s.focus) &&
      ["delete", "insert", "paste", "break"].includes(command.type)
    )
      throw Error("Core API 미지원: 자식 표 전체 삭제·대체");
    if (route.kind === "paste" && executePreparedPasteCommand(this, route.command, s)) return;
    let emptyResize = false;
    const preflight = () => {
      const plan = this.validateCommand(command, s);
      if (command.type === "insert-table" && s.kind === "table") {
        if (!command.inline) throw Error("표 만들기에서 선택한 표의 앞에 삽입하세요.");
        if (captured && !sameSelection(captured.selection, this.selection))
          throw Error("새 표를 넣을 기준 표의 선택이 변경되었습니다.");
        planTableInsertionBeforeObject(a, s);
        return plan;
      }
      if(command.type==='resize'&&command.redistribute&&!redistribution(this, command,s).updates.length){
        if(command.cellOnly)assertLocalResizeProof(this,command,true);
        emptyResize=true;return plan;
      }
      for (const t of crossSection ? this.formatSelectionTargets(s) : this.targets(s)) a.assertEditable(t.p);
      return plan;
    };
    // Synchronous reads only, ending BEFORE History/snapshot/Core mutation.
    // Existing Adapter invalidation and raw-value isolation remain unchanged.
    const mergedResize = command.type==='resize' ? a.withViewQueries(preflight) : preflight();
    if(emptyResize)return;
    if (route.kind === "relative") {
      this.executeRelativeFormattingCommand(route.command, s, a, captured);
      return;
    }
    if (
      command.type === "delete" &&
      s.kind === "caret" &&
      (command.backward
        ? s.focus.offset === 0 && paraIndex(s.focus) === 0
        : s.focus.offset === a.length(s.focus) &&
          paraIndex(s.focus) === a.count(s.focus) - 1)
    ) {
      const focus = s.focus;
      if (focus.kind === "body") {
        const sec = focus.sec + (command.backward ? -1 : 1);
        if (sec >= 0 && sec < a.doc.getSectionCount()) {
          const adjacent: Position = { kind: "body", sec, para: 0, offset: 0 };
          if (command.backward) {
            adjacent.para = a.count(adjacent) - 1;
            adjacent.offset = a.length(adjacent);
          }
          const apply = prepareCrossSectionDelete(a, {kind: "text", anchor: focus, focus: adjacent});
          this.selection = this.history.transact("delete-body-sections", s, apply);
          this.block = false;
          this.typing = {};
          this.preferredX = undefined;
        }
      }
      return;
    }
    if (route.kind === "direct") {
      const direct = this.prepareTypingCommand(route.command, s, a);
      if (direct) this.executeDirectFormatCommand(direct, s, a, captured);
      return;
    }
    if (route.kind === "delete" && this.executeParagraphBreakDelete(route.command, s, a)) return;
    this.transactDefaultCommand(route.command, s, a, captured, mergedResize, initialSelection);
  }
  private executeParagraphBreakDelete(command: RoutedCommand<"delete">, s: Selection, a: RhwpAdapter): boolean {
    if (s.kind !== "caret" || s.focus.kind !== "body") return false;
    const p = s.focus;
    const atBoundary = command.backward
      ? p.offset === 0 && p.para > 0
      : p.offset === a.length(p) && p.para + 1 < a.count(p);
    if (!atBoundary) return false;
    const target = { ...p, para: p.para + (command.backward ? 0 : 1), offset: 0 };
    let remove: "removeExplicitPageBreak" | "removeExplicitColumnBreak";
    if (a.doc.hasExplicitPageBreak?.(target.sec, target.para)) remove = "removeExplicitPageBreak";
    else if (a.doc.hasExplicitColumnBreak?.(target.sec, target.para)) remove = "removeExplicitColumnBreak";
    else return false;
    a.assertEditable(target);
    // Forward Delete keeps the live caret at the end of the preceding paragraph.
    // Undo and Redo both restore the start of the paragraph that owns the break.
    const historyCaret: Selection = { kind: "caret", focus: target };
    this.selection = this.history.transact("delete", historyCaret, () => {
      if (!a.call(remove, target.sec, target.para).changed)
        throw Error("나눔을 지우지 못했습니다.");
      return copy(s);
    }, { redoSelection: historyCaret });
    this.block = false;
    this.preferredX = undefined;
    return true;
  }
  private prepareCommandExecution(command: Command, captured?: ExecutionCapture): { a: RhwpAdapter; s: Selection } {
    if ((captured?.cellBlockCut || captured?.parentTableCut) &&
        (command.type !== "delete" || command.backward || (captured.cellBlockCut && captured.parentTableCut)))
      throw Error("잘라낼 대상을 다른 명령에 사용할 수 없습니다.");
    const emptyInsert = command.type === "insert" && command.text === "";
    if (!emptyInsert) this.resetBlockSequence();
    this.assertStylePolicy(command);
    if (captured?.resizeSelectionBefore &&
        (command.type !== "resize" || !sameSelection(captured.resizeSelectionBefore, this.selection)))
      throw Error("크기 조절 시작 선택이 변경되었습니다.");
    const a = this.adapter;
    if (
      captured &&
      (captured.documentId !== a.documentId || captured.revision !== a.revision)
    )
      throw Error("대화상자 대상 문서가 변경되었습니다.");
    if (
      command.type === "style" &&
      captured &&
      !sameSelection(captured.selection, this.selection)
    )
      throw Error("스타일 선택 대상이 변경되었습니다. 다시 여세요.");
    const s = captured?.paths
      ? a.resolveSelection(captured.paths)
      : (captured?.selection ?? this.selection);
    if (s.kind==='objects' && command.type!=='object-group') throw Error('여러 개체를 선택했습니다. 개체 묶기 또는 Esc를 사용하세요.');
    if (emptyInsert && !(s.kind === "caret" || (s.kind === "text" && samePosition(s.anchor, s.focus))))
      this.resetBlockSequence();
    return { a, s };
  }
  private commitPreparedEdit(s: Selection, edit?: PreparedEdit) {
    if (!edit) return;
    const next = this.history.transact(edit.label, s, edit.apply, edit.restore);
    if (this.history.lastTransaction?.status === "unchanged") return;
    this.selection = next;
    // Anchored page attributes leave the horizontal goal intact. Structural
    // changes end block extension. Replacements reset typing as well.
    if (edit.completion !== "anchor") this.preferredX = undefined;
    if (edit.completion === "structure" || edit.completion === "replace") this.block = false;
    if (edit.completion === "anchor" || edit.completion === "break" || edit.completion === "replace")
      this.typing = {};
  }
  private assertLiveTarget(s: Selection, captured?: ExecutionCapture) {
    this.validateSelection(s);
    if (captured && (!sameSelection(captured.selection, this.selection) || !sameSelection(s, this.selection)))
      throw Error("편집 대상 선택이 변경되었습니다. 다시 선택하세요.");
  }
  private executePreparedTargetCommand(command: RoutedCommand<"target">, s: Selection, a: RhwpAdapter, captured?: ExecutionCapture): void {
    this.assertLiveTarget(s, captured);
    if(command.type==='delete-line-end'||command.type==='delete-current-line'||command.type==='delete-word') {
      const text=textSelection(s),p=text.focus;
      if (command.type === 'delete-line-end') {
        const body = this.bodyObjectLineEnd(s);
        if (body) {
          const plan = body.plan;
          if (!plan) return;
          if (plan.indices.length &&
              JSON.stringify(plan.indices) !== JSON.stringify(command.confirmedObjectIndices))
            throw Error('줄에 포함된 개체를 지우려면 확인이 필요합니다.');
          return this.commitPreparedEdit(s, {label:command.type, apply:plan.apply, completion:"replace"});
        }
      }
      let range:Selection=text;
      if(text.kind==='caret') {
        let end:Position;
        let start=copy(p);
        if(command.type==='delete-word')end=wordAcrossPosition(a,p,command.backward?-1:1);
        else if (command.type === 'delete-line-end' && p.kind === 'cell') {
          const rect = this.cursorRect();
          const lines = this.linesAtCaret(this.lines(p, rect.pageIndex), p, rect);
          const edge = lines.length === 1 ? this.visualTextLineEdge(lines, p, true) : undefined;
          if (!edge || edge.offset < p.offset)
            throw Error('현재 셀의 줄 끝을 확인할 수 없습니다. 기존 선택을 유지합니다.');
          end = edge;
        } else {
          if(p.kind!=='body'||command.type==='delete-current-line'&&a.hasBodyLayoutObject(p))throw Error('줄 끝 지우기는 개체 없는 본문 줄에서 지원합니다. 기존 선택을 유지합니다.');
          const v=this.currentVisualCaret(),line=v?.line??a.bodyLine(p);end=a.bodyLineEdge(p,line,true).position;
          if(command.type==='delete-current-line')start=a.bodyLineEdge(p,line,false).position;
        }a.validate(end);
        if(samePosition(start,end))return;
        range={kind:'text',anchor:start,focus:end};
      }
      for(const t of this.targets(range))a.assertEditable(t.p);
      this.validateCommand({type:'delete',backward:false},range);
      return this.commitPreparedEdit(s, {
        label:command.type, apply:() => this.apply({type:"delete",backward:false},range), completion:"replace",
      });
    }
    this.commitPreparedEdit(s, prepareTargetEdit(this, command, s));
  }
  private lowerExecutionAlias(command: RoutedCommand<"alias">, s: Selection, a: RhwpAdapter): Extract<Command, {type:"char"}> {
    if (command.type === "toggle-char") a.assertEditable(s.focus);
    return resolveCharacterAlias(command, () => this.formatState("char", s));
  }

  private executeBodyBlockEdit(s: Selection, a: RhwpAdapter, input?: Extract<Command, {type: 'insert' | 'break'}>): boolean {
    const whole = wholeBodySection(a, s);
    if (!whole && !this.hasFloatingBodyTable(s)) return false;
    const apply = whole ? prepareWholeBodyDelete(a, s) : prepareBodyTableDelete(a, s);
    if (!apply && input) throw Error('바꿀 본문 범위를 확인할 수 없습니다.');
    if (apply) {
      const label = input?.type ?? (whole ? 'delete-whole-body' : 'delete-body-table-block');
      this.selection = this.history.transact(label, s, () => {
        const caret = apply();
        return input ? this.apply(input, caret) : caret;
      });
    }
    this.block = false;
    this.typing = {};
    this.preferredX = undefined;
    return true;
  }
  private executeCurrentPositionCommand(s: Selection, a: RhwpAdapter, captured?: ExecutionCapture) {
    if (captured && !sameSelection(captured.selection, this.selection))
      throw Error('현재 위치 맞추기의 선택이 변경되었습니다.');
    const plan = prepareCurrentPosition(a, s, this.cursorRect());
    if (plan.unchanged) return;
    const start = { ...plan.p, offset: 0 };
    const keepFirstLineOrigin = plan.p.kind === 'cell' || plan.caret.y === plan.first.y;
    const reference = a.captureSelection(s);
    // Hancom keeps the Apply caret, but Undo/Redo return to this owner's
    // text start. Keep body/cell/ancestor identity; native raw control-slot
    // positions must not be used as Core logical offsets.
    const historySelection: Selection = { kind: 'caret', focus: { ...plan.p, offset: 0 } };
    this.selection = this.history.transact('paragraph-current-position', historySelection, () => {
      a.paragraph(plan.p, plan.props, plan.p.kind === 'cell' ? a.captureParagraph(plan.p) : undefined);
      const observed = exactParagraphPosition(a, plan.p);
      if (observed.left !== plan.expected.left || observed.indent !== plan.expected.indent)
        throw Error('Core가 현재 위치에 맞춘 문단 여백을 반영하지 않아 취소했습니다.');
      if (keepFirstLineOrigin) {
        // Wrapping may move words between lines. The paragraph's first
        // line must keep its horizontal anchor, and the caret its text offset.
        const after = a.navigationRect(a.rect(start));
        if (after.pageIndex !== plan.first.pageIndex || after.x !== plan.first.x)
          throw Error('Core 재조판에서 첫 줄의 기준 위치가 바뀌어 적용을 취소했습니다. 기존 문단·선택을 유지합니다.');
      }
      return a.resolveSelection(reference);
    }, { redoSelection: historySelection });
    this.preferredX = undefined;
  }
  private executeCopiedStyleCommand(command: RoutedCommand<"style">, s: Selection, a: RhwpAdapter, captured?: ExecutionCapture): void {
    if (command.type === "format-copy") {
      const sample = command.sample;
      if (sample.documentId !== a.documentId || (sample.snapshot
        ? sample.snapshot.native !== a.doc : sample.revision !== a.revision))
        throw Error("모양을 가져온 문서 또는 지원되는 상태가 변경되었습니다. 다시 가져오세요.");
      if (!["char", "paragraph", "both", "cell"].includes(sample.mode) ||
          !["text", "cells"].includes(s.kind) || (nested(s.focus) && !sample.snapshot))
        throw Error("선택한 블록에 복사한 글자·문단 모양을 적용할 수 없습니다.");
      if (s.kind === "text" && samePosition(s.anchor, s.focus)) throw Error("모양을 적용할 대상 블록을 선택하세요.");
      if (captured && !sameSelection(s, this.selection)) throw Error("모양 적용 대상 선택이 변경되었습니다.");
      const needsCharacter = sample.mode === "char" || sample.mode === "both";
      const needsParagraph = sample.mode === "paragraph" || sample.mode === "both";
      const character = needsCharacter ? sample.character : undefined;
      const paragraph = needsParagraph ? sample.paragraph : undefined;
      if ((needsCharacter && (!character || !Number.isSafeInteger(character.charShapeId))) ||
          (needsParagraph && (!paragraph || !Number.isSafeInteger(paragraph.paraShapeId))) ||
          (sample.mode === "cell" && !sample.snapshot?.cell))
        throw Error("가져온 모양 참조를 확인할 수 없습니다.");
      const paraTargets = paragraph ? this.formatTargets("paragraph", s) : [];
      const charTargets = character ? this.formatTargets("char", s)
        .map(t => ({...t, selectedEmptyParagraph: s.kind === "text" && t.end === 0}))
        .filter(t => t.end > t.p.offset || t.selectedEmptyParagraph) : [];
      for (const t of [...charTargets, ...paraTargets]) { a.assertEditable(t.p); a.assertTextOnly(t.p); }
      if (character) {
        this.validateCommand({ type: "char", props: { outlineType: character.outlineType, charOffsets: character.charOffsets } }, s);
        if (charTargets.some(t => t.p.kind === "body" && this.formatSamples("char", t).some(v => JSON.stringify(v.charOffsets) !== JSON.stringify(character.charOffsets))))
          throw Error("NOT_SUPPORTED: 기존 본문 글자 위치 제한을 모양 복사로 변경할 수 없습니다.");
      }
      if (paragraph) this.validateCommand({ type: "paragraph", props: paragraph }, s);
      // Undo restores the format target selection. Redo returns to the start
      // of a text range, so the next input does not overwrite that selection.
      const redoSelection: Selection | undefined = s.kind === "text" &&
        sameContainer(s.anchor, s.focus) && (s.focus.kind === "body" || !s.focus.textbox)
        ? { kind: "caret", focus: copy(ordered(s.anchor, s.focus)[0]) }
        : s.kind === "cells" && s.phase === 1 && samePosition(s.anchor, s.focus) &&
          s.focus.cellPara === 0 && s.focus.offset === 0
          ? { kind: "caret", focus: copy(s.focus) } : undefined;
      if (sample.snapshot) {
        const requests = new Map<string, {p: Position; text?: {start:number;end:number;selectedEmptyParagraph:boolean}; paragraph?:boolean}>();
        const item = (p: Position) => {
          const key = JSON.stringify({...p,offset:0});
          let entry = requests.get(key);
          if (!entry) { entry = {p}; requests.set(key,entry); }
          return entry;
        };
        for (const t of charTargets) {
          const start = a.textOffset(t.p), end = a.textOffset(t.p,t.end);
          if (start < end || t.selectedEmptyParagraph)
            item(t.p).text = {start,end,selectedEmptyParagraph:t.selectedEmptyParagraph};
        }
        for (const t of paraTargets) item(t.p).paragraph = true;
        const native = sample.snapshot;
        const address = (p: Position) => {
          const owner = a.clipboardTarget(p);
          return {
            section: owner.sectionIndex, paragraph: owner.parentParaIndex,
            path: owner.path, expectedTargetId: owner.expectedTargetId,
          };
        };
        const plans = [...requests.values()].map(t => {
          const snapshot = t.paragraph && !t.text && sample.mode === "both" ? native.paragraphOnly : native.value;
          if ((!native.transfer && !snapshot) || t.text && !t.paragraph && sample.mode === "both")
            throw Error("선택 범위의 글자·문단 모양 적용 대상을 확인할 수 없습니다.");
          const mode = t.paragraph && !t.text ? "paragraph" : sample.mode;
          return { snapshot, mode, request: JSON.stringify({
            target: address(t.p), ...(t.text ?? {start:0,end:0}),
          }) };
        });
        if (native.cell) {
          const focus = s.focus;
          if (focus.kind !== "cell") throw Error("셀 모양을 적용할 표 셀의 블록을 선택하세요.");
          let first = {...(s.kind === "cells" ? s.anchor : focus), cellPara:0, offset:0};
          let last = {...focus, cellPara:0, offset:0};
          const cells = s.kind === "cells" ? this.cells(s) : undefined;
          if (cells) {
            for (const {cellIdx} of cells) a.assertEditable({...first, cell:cellIdx});
            if (s.kind === "cells" && s.phase === 3) {
              const top = Math.min(...cells.map(cell => cell.row));
              const left = Math.min(...cells.map(cell => cell.col));
              const bottom = Math.max(...cells.map(cell => cell.row + cell.rowSpan));
              const right = Math.max(...cells.map(cell => cell.col + cell.colSpan));
              const start = cells.find(cell => cell.row === top && cell.col === left);
              const end = cells.find(cell => cell.row + cell.rowSpan === bottom && cell.col + cell.colSpan === right);
              if (!start || !end) throw Error("표 전체의 셀 범위를 확인할 수 없습니다.");
              first = {...first, cell:start.cellIdx};
              last = {...last, cell:end.cellIdx};
            }
          } else a.assertEditable(first);
          const target = address(first);
          const cellBlockEnd = first.cell === last.cell ? undefined
            : {cellIndex:last.cell, expectedTargetId:address(last).expectedTargetId};
          plans.push({ snapshot:native.cell, mode:"cell", request:JSON.stringify({target,start:0,end:0,cellBlockEnd}) });
        }
        if (!plans.length) return;
        const live = this.selection, generation = this.currentSelectionGeneration;
        const id = a.documentId, revision = a.revision, reference = a.captureSelection(s);
        let unchanged = true;
        const next = this.history.transact("format-copy", s, () => {
          if (this.adapter !== a || a.doc !== native.native || a.documentId !== id ||
              a.revision !== revision || this.selection !== live ||
              this.currentSelectionGeneration !== generation || a.transientEdit)
            throw Error("모양 적용 문서 또는 선택이 변경되었습니다.");
          for (const plan of plans) {
            if (!native.transfer && !plan.snapshot) throw Error("복사한 원본 모양을 확인할 수 없습니다.");
            const reply = native.transfer
              ? a.call("oneditPrivateApplyTextFormatTransferV1", native.transfer, JSON.stringify(plan.mode), plan.request)
              : a.call("oneditPrivateApplyFormatSnapshotV1", plan.snapshot!, plan.request);
            if (reply.status !== "applied" && reply.status !== "unchanged")
              throw Error(`복사한 모양을 적용할 수 없습니다 (${reply.reason ?? "unknown"}).`);
            unchanged &&= reply.status === "unchanged";
          }
          return unchanged ? s : a.resolveSelection(reference);
        }, { unchanged: () => unchanged, redoSelection, nativeVerifiedNoop: true });
        if (!unchanged) {
          this.selection = next;
          this.typing = {}; this.preferredX = undefined;
        }
        return;
      }
      const chars = charTargets.filter(t => this.formatSamples("char", t).some(v => v.charShapeId !== character!.charShapeId));
      const paras = paraTargets.filter(t => a.paraProps(t.p).paraShapeId !== paragraph!.paraShapeId);
      for (const t of chars) if (typeof a.doc[t.p.kind === "body" ? "setCharShapeId" : "setCharShapeIdInCell"] !== "function") throw Error("기존 글자 모양 참조 적용 API 미지원");
      for (const t of paras) if (typeof a.doc[t.p.kind === "body" ? "setParaShapeId" : "setCellParaShapeId"] !== "function") throw Error("기존 문단 모양 참조 적용 API 미지원");
      if (!chars.length && !paras.length) return;
      const reference = a.captureSelection(s);
      this.selection = this.history.transact("format-copy", s, () => {
        for (const t of chars) {
          if (t.p.kind === "body") a.call("setCharShapeId", t.p.sec, t.p.para, a.textOffset(t.p), a.textOffset(t.p, t.end), Number(character!.charShapeId));
          else a.call("setCharShapeIdInCell", t.p.sec, t.p.para, t.p.control, t.p.cell, t.p.cellPara, t.p.offset, t.end, Number(character!.charShapeId));
        }
        for (const t of paras) {
          if (t.p.kind === "body") a.call("setParaShapeId", t.p.sec, t.p.para, Number(paragraph!.paraShapeId));
          else a.call("setCellParaShapeId", t.p.sec, t.p.para, t.p.control, t.p.cell, t.p.cellPara, Number(paragraph!.paraShapeId));
        }
        return a.resolveSelection(reference);
      }, { redoSelection });
      this.typing = {}; this.preferredX = undefined; return;
    }
    if (command.type === "style-manage") {
      if (captured && !sameSelection(captured.selection, this.selection))
        throw Error("스타일 관리 대상 선택이 변경되었습니다.");
      a.assertEditable(s.focus);
      const mutate = prepareStyleMutation(a, command.request);
      if (!mutate) return;
      const reference = a.captureSelection(s);
      this.selection = this.history.transact("style-manage", s, () => {
        mutate();
        return a.resolveSelection(reference);
      });
      this.typing = {};
      return;
    }
    if (command.type === "style") {
      if (command.resetDirect !== undefined && typeof command.resetDirect !== "boolean")
        throw Error("잘못된 스타일 초기화 요청입니다.");
      const resetDirect = command.resetDirect ?? false;
      const targets = this.styleTargets(s),
        styles = a.call("getStyleList"),
        id = command.id;
      if (
        !Number.isInteger(id) ||
        !styles.some((v: any) => v.id === id && v.type === 0)
      )
        throw Error("지원하지 않는 문단 스타일입니다");
      const needed = targets.filter(({ p }) => {
        if (styleAt(a, p).id !== id) return true;
        if (!resetDirect) return false;
        const actual = observeStyle(a, p);
        return !actual.paragraphMatchesDefault || actual.differingCharacterRuns > 0;
      });
      if (!needed.length) {
        if (resetDirect) this.typing = {};
        return;
      }
      const reference = a.captureSelection(s);
      this.selection = this.history.transact("style", s, () => {
        for (const { p } of needed) {
          applyStyleAt(a, p, id, resetDirect);
        }
        return a.resolveSelection(reference);
      });
      this.typing = {};
      this.preferredX = undefined;
      return;
    }
    command satisfies never;
  }
  private executeRelativeFormattingCommand(command: RoutedCommand<"relative">, s: Selection, a: RhwpAdapter, captured?: ExecutionCapture): void {
    const cells = () => this.cells(s).map(c => c.cellIdx);
    if(command.type==='list-level'||command.type==='line-spacing-step') {
      if(captured&&!sameSelection(captured.selection, this.selection))throw Error('서식 증감 선택이 변경되었습니다.');
      const plan=this.paragraphStepPlan(command.type,command.direction,s);
      if(!plan.length)return;
      const reference=a.captureSelection(s);
      this.selection=this.history.transact(command.type,s,()=>{
        for (const t of plan) {
          if ('styleId' in t) {
            const actual = applyStyleAt(a, t.p, t.styleId, true);
            if (actual.paragraph.paraShapeId !== t.paragraphShapeId)
              throw Error('개요 스타일의 문단 모양이 적용되지 않았습니다.');
            continue;
          }
          a.paragraph(t.p, t.props);
          const actual = a.paraProps(t.p);
          for (const [key, value] of Object.entries(t.props))
            if (!matches('paragraph', actual, key, value, t.props)) throw Error('Core 문단 증감 결과가 요청과 일치하지 않습니다.');
        }
        return a.resolveSelection(reference);
      }, command.type === "line-spacing-step" ? formatHistorySelection("paragraph-relative", s, cells) : {});
      if (plan.some(t => 'styleId' in t)) this.typing = {};
      this.preferredX = undefined;
      return;
    }
    if (command.type === "paragraph-relative") {
      const plan = this.paragraphAdjustmentPlan(command.change, s);
      if (!plan.length) return;
      const reference = a.captureSelection(s);
      this.selection = this.history.transact("paragraph-relative", s, () => {
        for (const t of plan) {
          a.paragraph(t.p, t.props);
          if (paragraphAdjustmentRaw(a, t.p)[t.key] !== t.expected)
            throw Error("Core 문단 여백 재조회가 요청과 일치하지 않습니다.");
        }
        return a.resolveSelection(reference);
      }, formatHistorySelection("paragraph-relative", s, cells));
      this.preferredX = undefined;
      return;
    }
    if (command.type === "char-relative") {
      const change = command.change;
      if (s.kind === "caret") {
        const typing = relativeTyping(a.charProps(s.focus), this.typing, change);
        if (a.hasEmptyParagraphMark(s.focus))
          this.executeDirectFormatCommand({type:"char", props:{[change.metric]:typing[change.metric]}}, s, a);
        this.typing = typing;
        return;
      }
      // Plan the entire selection before any setter: one out-of-range character
      // refuses the whole action, including earlier paragraphs and selected cells.
      const plan: { p: Position; end: number; props: Props }[] = [];
      for (const t of this.formatTargets("char", s)) {
        a.assertEditable(t.p);
        for (const { p, end } of a.characterFormatSpans(t.p, t.end)) {
          const props = relativeCharacterPatch(a.charProps(p), change);
          const previous = plan.at(-1);
          if (previous && samePosition({ ...previous.p, offset: previous.end }, p) &&
              JSON.stringify(previous.props) === JSON.stringify(props)) previous.end = end;
          else plan.push({ p, end, props });
        }
      }
      if (!plan.length) return;
      const reference = a.captureSelection(s);
      this.selection = this.history.transact("char-relative", s, () => {
        for (const t of plan) a.format(t.p, t.end, t.props);
        return a.resolveSelection(reference);
      }, formatHistorySelection("char-relative", s, cells));
      this.preferredX = undefined;
      return;
    }
    if (command.type === "numbering-restart") {
      validateNumberRestart(command.change);
      const reason = numberRestartReason(this);
      if (reason) throw Error(reason);
      const { mode, start = 1 } = command.change, before = a.paraProps(s.focus);
      if (mode === 2 && before.numberingRestartMode === 2 && before.numberingStartNum === start) return;
      let unchanged = false;
      const reference = a.captureSelection(s);
      this.selection = this.history.transact("numbering-restart", s, () => {
        const result = a.call("setNumberingRestart", s.focus.sec, s.focus.para, mode, start);
        const observed = a.paraProps(s.focus);
        unchanged = result.changed === false;
        if (unchanged && observed.numberingId === before.numberingId &&
            observed.numberingRestartMode === before.numberingRestartMode &&
            observed.numberingStartNum === before.numberingStartNum) return s;
        if (unchanged || observed.headType !== "Number" || (mode === 2
          ? observed.numberingRestartMode !== 2 || observed.numberingStartNum !== start
          : ![0, 1].includes(Number(observed.numberingRestartMode))))
          throw Error("Core 번호 재조회가 요청과 일치하지 않습니다.");
        return a.resolveSelection(reference);
      }, { unchanged: () => unchanged });
      this.preferredX = undefined;
      return;
    }
    if (command.type === "paragraph-list") {
      const request = command.list;
      const paragraphProps = command.props ?? {};
      if (["headType", "numberingId", "paraLevel"].some(k => k in paragraphProps))
        throw Error("번호 속성은 문단 번호 명령으로 함께 변경하세요.");
      this.validateCommand({ type: "paragraph", props: paragraphProps }, s);
      const catalog = a.paragraphListCatalog();
      if (request.custom && (typeof a.doc.createNumbering !== "function" || catalog.numbers.length >= 65535))
        throw Error("사용자 번호 정의 생성 API 또는 정의 용량 제한");
      const deltas = this.formatPlan("paragraph", paragraphProps, s);
      const plans = this.formatTargets("paragraph", s).map(t => {
        a.assertEditable(t.p);
        if (nested(t.p)) throw Error("NOT_SUPPORTED: 중첩 셀 문단 번호 변경은 지원하지 않습니다.");
        const list = listPlan(a.paraProps(t.p), request, catalog);
        const delta = deltas.find(d => samePosition(d.p, t.p));
        return { ...t, props: { ...delta?.props, ...list.props }, create: list.create };
      }).filter(t => t.create || Object.keys(t.props).length);
      if (!plans.length) return;
      const reference = a.captureSelection(s);
      this.selection = this.history.transact("paragraph-list", s, () => {
        const ids = new Map<"Number" | "Bullet" | "custom", number>();
        for (const t of plans) {
          if (t.create) {
            if (!ids.has(t.create)) ids.set(t.create, t.create === "custom"
              ? a.doc.createNumbering(JSON.stringify(request.custom)) : t.create === "Number"
              ? (a.doc.ensureDefaultParagraphNumbering?.() ?? a.doc.ensureDefaultNumbering())
              : a.doc.ensureDefaultBullet(defaultBulletCharacter));
            const id = ids.get(t.create)!;
            if (!Number.isSafeInteger(id) || id < 1 || id > 65535) throw Error("기본 번호 정의 생성 실패");
            if (t.create === "custom") {
              const after = a.paragraphListCatalog().numbers, observed = after.find(d => d.id === id);
              if (after.length !== catalog.numbers.length + 1 ||
                  JSON.stringify(after.slice(0, -1)) !== JSON.stringify(catalog.numbers) ||
                  id !== catalog.numbers.length + 1 || !observed ||
                  observed.startNumber !== request.custom!.startNumber ||
                  JSON.stringify(observed.levelFormats) !== JSON.stringify(request.custom!.levelFormats))
                throw Error("Core 번호 정의 재조회 실패");
            }
            t.props.numberingId = id;
          }
          a.paragraph(t.p, t.props);
          const observed = a.paraProps(t.p);
          for (const key of ["headType", "numberingId", "paraLevel"])
            if (key in t.props && observed[key] !== t.props[key])
              throw Error("Core가 요청한 문단 번호 속성을 반영하지 않았습니다.");
        }
        return a.resolveSelection(reference);
      });
      this.preferredX = undefined;
      return;
    }
    command satisfies never;
  }
  private prepareTypingCommand(command: RoutedCommand<"direct">, s: Selection, a: RhwpAdapter) {
    if (command.type === "bold")
      command = {
        type: "char",
        props: { bold: this.formatState("char", s).bold !== true },
      };
    if (command.type === "char") {
      command = { ...command, props: normalizeUnderlineChange(command.props) };
      if (s.kind === "caret") {
        if (a.hasEmptyParagraphMark(s.focus)) this.executeDirectFormatCommand(command, s, a);
        this.typing = mergeUnderlineTyping(this.typing, command.props);
        return;
      }
    }
    return command;
  }
  private executeDirectFormatCommand(command: DirectFormat, s: Selection, a: RhwpAdapter, captured?: ExecutionCapture) {
    if (command.type === "paragraph" && captured?.paragraphTargets) {
      const expected = captured.paragraphTargets.map(t => a.resolveParagraph(t).targetId);
      const current = this.formatTargets("paragraph", s).filter(t => nested(t.p))
        .map(t => a.captureParagraph(t.p).targetId);
      if (JSON.stringify(expected) !== JSON.stringify(current))
        throw Error("대화상자 대상 문단 범위가 변경되었습니다.");
    }
    const next = commitDirectFormat({
      adapter: a, history: this.history, selection: s,
      plan: (props, borders) => this.formatPlan(command.type, props, s, borders),
      selectedCells: () => {
        if (s.kind === "cells" || s.kind === "table") return this.cells(s).map(c => c.cellIdx);
        if (s.focus.kind !== "cell") throw Error("일반 표 셀을 선택하세요.");
        return [s.focus.cell];
      },
    }, command);
    if (next) {
      this.selection = next;
      this.preferredX = undefined;
    }
  }
  private transactDefaultCommand(command: RoutedCommand<"input" | "delete" | "table" | "resize" | "paste">, s: Selection, a: RhwpAdapter, captured?: ExecutionCapture, mergedResize?:MergedGridResizePlan, initialSelection: Selection = s): void {
    const before = captured?.resizeSelectionBefore ?? initialSelection;
    const restore = historySelection(a, command, s, initialSelection, captured?.resizeSelectionBefore);
    if(mergedResize){
      this.selection = this.history.transact("resize", before,
        () => { mergedResize.apply(); return copy(s); },
        { ...restore, unchanged: () => a.withViewQueries(() => mergedResize.unchanged()) });
      this.preferredX=undefined;return;
    }
    const checkResize = command.type === "resize"
      ? prepareResizeVerification(a, s, command, () => resizeCells(this, command, s), !!captured?.resizeSelectionBefore)
      : undefined;
    // Statistics are advisory; a failed observation must never stop a valid edit.
    let countDelta: ReturnType<typeof prepareCharacterDelta>;
    try { if (!a.transientEdit) countDelta = prepareCharacterDelta(a, command, s); } catch { /* Recount on the idle path. */ }
    const committed = this.history.commitCommand(command, s, before, () => {
      const finishBorders = command.type === "table-edit" && (command.operation === "row-add" || command.operation === "col-add") &&
        s.focus.kind === "cell" && !nested(s.focus)
        ? prepareInsertedTrackBorders(a, s.focus, s.kind === "cells" ? this.cells(s)[0]?.cellIdx : s.focus.cell, command.operation, command.count ?? 1, command.after ?? true) : undefined;
      const result = this.apply(command, s);
      finishBorders?.();
      return result;
    },
      {
        ...restore,
        unchanged: checkResize,
        plainCellAppend: command.type === 'insert' && command.nativeTypingAppend === true &&
        !/[\x00-\x1f]/u.test(command.text) && !Object.keys(this.typing).length,
      },
    );
    this.selection = committed.selection;
    try { countDelta?.(this.selection); } catch { /* Recount on the idle path. */ }
    this.preferredX = undefined;
    if (this.selection.kind === "caret") this.block = false;
    // The native change is committed. An outbox error must leave the caret
    // on that same revision, not pointing at the old, possibly deleted range.
    committed.change?.publish();
  }

  private apply(
    command: RoutedCommand<"input" | "delete" | "paste" | "table" | "resize">, s: Selection,
  ): Selection {
    const p = copy(s.focus);
    this.adapter.validate(p);
    switch (command.type) {
      case "insert": case "break": case "paste": case "delete": case "clear-cells":
        return applyTextEdit(this, command, s, p);
      case "insert-table":
        return applyTableInsertion(this.adapter, command, s, p);
      case "table-edit": case "resize":
        if (p.kind !== "cell" || p.textbox) throw Error("표의 셀을 먼저 선택하세요.");
        return command.type === "table-edit"
          ? applyTableStructure(this, command, s, p)
          : applyCellResize(this, command, s, p, () => assertLocalResizeProof(this,command,true));
      default: command satisfies never; throw Error("편집 명령을 확인할 수 없습니다.");
    }
  }
  clear(s: Selection) {
    if (s.kind !== "cells" && s.kind !== "table")
      throw Error("셀 블록을 먼저 선택하세요.");
    const a = this.adapter;
    for (const cell of this.cells(s)) {
      const p = { ...s.focus, cell: cell.cellIdx, cellPara: 0, offset: 0 };
      const last = { ...p, cellPara: a.count(p) - 1 };
      last.offset = a.length(last);
      a.remove(p, last);
    }
  }
  private blockRectangles(boxes: ReturnType<Interaction["cellBoxes"]>): SelectionBox[] {
    return boxes.map(c => ({pageIndex:c.pageIndex, x:c.x, y:c.y, width:c.w, height:c.h}));
  }
  rectangles(pageRuns: (page: number) => readonly Run[] = (page) => this.adapter.runs(page), owners?:OwnerProjection,
    s: Selection = this.selection): SelectionBox[] {
    const a = this.adapter;
    const sections = crossSectionTextSegments(a, s);
    if (sections) {
      return sections.flatMap(([anchor, focus]) => samePosition(anchor, focus) ? [] :
        this.rectangles(pageRuns, owners, { kind: "text", anchor, focus }));
    }
    if(s.kind==='objects')return s.members.flatMap(target=>{
      const box=objectFrame(a,target);
      return box?[{pageIndex:box.page,x:box.x,y:box.y,width:Math.max(1,box.w),height:Math.max(1,box.h)}]:[];
    });
    if (s.kind === 'object' && s.focus.kind === 'cell') return cellPictureSelectionBoxes(a,s);
    if (s.kind === "cells" || s.kind === "table")
      return this.blockRectangles(this.cellBoxes(s));
    if (s.kind === "text") {
      const [p, q] = ordered(s.anchor, s.focus);
      const textRects: SelectionBox[] = [];
      // Selecting past an empty paragraph includes its paragraph break even
      // though Core has no glyph run to highlight on that line.
      for (let i = paraIndex(p); i < paraIndex(q); i++) {
        if (p.kind !== "body" && p.kind !== "cell") break;
        const pos = p.kind === "body"
          ? { ...p, para: i, offset: 0 }
          : { ...p, cellPara: i, offset: 0 };
        if (a.length(pos) !== 0) continue;
        // Pagination may omit an empty carrier paragraph completely. It still
        // belongs to the logical selection, but it has no mark to paint.
        let rect:NavigationRect;
        try { rect=a.navigationRect(a.rect(pos)); }
        catch(error){
          if(missingBodyGeometry(error,pos))continue;
          throw error;
        }
        const info = pos.kind === "body" ? a.readLayout("getPageInfo", rect.pageIndex) : undefined;
        const body = info && bodyPageBounds(info);
        const column = info?.columns?.find((c: { x: number; width: number }) =>
          c.width > 0 && rect.x >= c.x && rect.x <= c.x + c.width);
        const cell = pos.kind === "cell" && !pos.textbox && a.cells(pos).find(c =>
          c.cellIdx === pos.cell && c.pageIndex === rect.pageIndex &&
          rect.y >= c.y - 1 && rect.y < c.y + c.h);
        const clip = body ? (column ? {
          ...body, left: Math.max(body.left, column.x), right: Math.min(body.right, column.x + column.width),
        } : body) : cell ? { left: cell.x, top: cell.y, right: cell.x + cell.w, bottom: cell.y + cell.h } : undefined;
        if (clip || pos.kind==="cell" && pos.textbox)
          textRects.push({ ...rect, width: Math.min(8, Math.max(3, rect.height * 0.3)), clip });
      }
      // A display-only header/footer/shape run has no selectable body/cell
      // address. Reuse navigation ownership admission before offset conversion;
      // valid selected runs still use the normal checked position conversion.
      const runOwner = this.textRunOwnerReader(owners);
      for (let page = 0; page < a.pageCount; page++) {
        const rows = pageRuns(page).map(r => ({r, candidate:runOwner(r)}))
          .filter((row): row is {r:Run;candidate:Position} => !!row.candidate && sameContainer(p,row.candidate));
        if (!rows.length) continue;
        const pageInfo = p.kind === "body" ? a.readLayout("getPageInfo",page) : undefined;
        const bodyBounds = pageInfo && bodyPageBounds(pageInfo);
        const columns: {x:number;width:number}[] = pageInfo?.columns ?? [];
        const lineStarts = new Map<string,number>(), flowLefts = new Map<string,number>();
        const columnOf = (r:Run) => columns.find(c=>Number.isFinite(c.x)&&Number.isFinite(c.width)&&c.width>0&&r.x>=c.x&&r.x<c.x+c.width);
        const lineYs = new Map<string, number[]>();
        const lineKey = (r:Run,candidate:Position) => {
          const owner = JSON.stringify([page,{...candidate,offset:0},columnOf(r)]);
          const ys = lineYs.get(owner) ?? [];
          // Reuse the navigation layer's <1px same-line tolerance. Raw
          // fractional run y values otherwise split one selected line into
          // independently filled strips (including gaps between style runs).
          let y = ys.find(y => Math.abs(y-r.y) < 1);
          if (y === undefined) { y = r.y; ys.push(y); lineYs.set(owner,ys); }
          return JSON.stringify([owner,y]);
        };
        const flow = (candidate:Position) => candidate.kind === "body"
          ? {kind:"body",sec:candidate.sec} : {...candidate,cellPara:0,offset:0};
        for (const {r,candidate} of rows) {
          const key=lineKey(r,candidate), scope=JSON.stringify(flow(candidate));
          lineStarts.set(key,Math.min(lineStarts.get(key)??Infinity,r.charStart));
          flowLefts.set(scope,Math.min(flowLefts.get(scope)??Infinity,r.x));
        }
        for (const {r,candidate} of rows) {
          if (paraIndex(candidate) < paraIndex(p) || paraIndex(candidate) > paraIndex(q)) continue;
          const owner = a.position(r, r.charStart);
          const from = paraIndex(owner) === paraIndex(p) ? a.textOffset(p) : 0;
          const to = paraIndex(owner) === paraIndex(q) ? a.textOffset(q) : Infinity;
          const begin = Math.max(0, from - r.charStart);
          const end = Math.min(Array.from(r.text).length, to - r.charStart);
          if (begin >= end || r.charX[begin] === undefined || r.charX[end] === undefined) continue;
          const key=lineKey(r,candidate), scope=JSON.stringify(flow(candidate));
          const column=columnOf(r);
          const left=candidate.kind === "body" ? column?.x : flowLefts.get(scope);
          const clip = bodyBounds && (column ? { ...bodyBounds,
            left: Math.max(bodyBounds.left, column.x), right: Math.min(bodyBounds.right, column.x + column.width),
          } : bodyBounds);
          textRects.push({ pageIndex: page, x: r.x + r.charX[begin], y: r.y,
            width: r.charX[end] - r.charX[begin], height: r.h, textOnly: true,
            rangeStart:r.charStart+begin, rangeEnd:r.charStart+end, clip,
            lineKey:key, flowKey:left===undefined?undefined:JSON.stringify([page,scope,column]),flowLeft:left,
            continues:paraIndex(candidate)>paraIndex(p)||lineStarts.get(key)!>a.textOffset(p) });
        }
      }
      const tables = p.kind === "body" ? Array.from({ length: q.para - p.para + 1 }, (_, i) => ({ ...p, para: p.para + i }))
        .flatMap((pos) => a.inline(pos).filter((t) =>
          t.offset >= (pos.para === p.para ? p.offset : 0) &&
          t.offset < (pos.para === q.para ? q.offset : a.length(pos)))
          .flatMap((t) => t.boxes.map((b) => ({ pageIndex: b.pageIndex, x: b.x, y: b.y, width: b.w, height: b.h })))) : [];
      const pictures: SelectionBox[] = [];
      if (p.kind === "body") {
        const selected = Array.from({ length: q.para - p.para + 1 }, (_, i) => ({ ...p, para: p.para + i }))
          .flatMap(pos => a.inlinePictures(pos).filter(t =>
            t.offset >= (pos.para === p.para ? p.offset : 0) &&
            t.offset < (pos.para === q.para ? q.offset : a.length(pos)))
            .map(t => ({ sec: pos.sec, para: pos.para, control: t.controlIndex })));
        if (selected.length) for (let page = 0; page < a.pageCount; page++) {
          for (const c of a.readModel("getPageControlLayout", page).controls ?? []) {
            if (c.type !== "image" || c.cellPath?.length || c.path?.length ||
                !selected.some(t => t.sec === c.secIdx && t.para === c.paraIdx && t.control === c.controlIdx) ||
                JSON.stringify(c.stableIndex) !== JSON.stringify([c.secIdx, c.paraIdx, c.controlIdx])) continue;
            if (![c.x, c.y, c.w, c.h].every(Number.isFinite) || c.w <= 0 || c.h <= 0)
              throw Error("선택 그림의 표시 범위를 확인할 수 없습니다.");
            pictures.push({ pageIndex: page, x: c.x, y: c.y, width: c.w, height: c.h });
          }
        }
      }
      // Whole selected paragraphs own their floating controls too. Use actual
      // page/control owner boxes, never infer a table from its left text strip.
      const owned:SelectionBox[]=[];
      // A partial single paragraph cannot own floating controls under the
      // existing whole-paragraph rule. Keep inline/mixed branches and unknown
      // or unfenced callers on their original path.
      const noWholeOwner=owners?.isCurrent(a)&&p.kind==='body'&&q.kind==='body'&&p.sec===q.sec&&p.para===q.para&&
        (p.offset!==0||q.offset!==a.length(p));
      if(!noWholeOwner&&p.kind==='body'&&q.kind==='body')for(let page=0;page<a.pageCount;page++)for(const c of a.readModel('getPageControlLayout',page).controls??[]){
        if(c.secIdx!==p.sec||c.paraIdx===undefined||c.paraIdx<p.para||c.paraIdx>q.para||c.cellPath?.length||c.path?.length||JSON.stringify(c.stableIndex)!==JSON.stringify([c.secIdx,c.paraIdx,c.controlIdx]))continue;
        const start=c.paraIdx===p.para?p.offset:0,end=c.paraIdx===q.para?q.offset:a.length({...p,para:c.paraIdx});
        if(start!==0||end!==a.length({...p,para:c.paraIdx})||![c.x,c.y,c.w,c.h].every(Number.isFinite)||c.w<=0||c.h<=0)continue;
        owned.push({pageIndex:page,x:c.x,y:c.y,width:c.w,height:c.h});
      }
      return [...tables, ...pictures, ...owned, ...mixedCellPictureBoxes(a,s),
        ...(selectsCellParagraphTable(s) ? cellParagraphTableBoxes(a,s) : []), ...textRects];
    }
    return [];
  }
  capture(coalesceCellCaret = false) {
    // Synchronous callers may coalesce validation of a flat cell caret. Resolve the live
    // reference first, even if the Selection object and its generation match.
    // A flat caret has just one endpoint: captureSelection -> captureParagraph
    // itself validates that exact position before issuing a fresh native path.
    // All other shapes still validate first and then capture as before.
    const read = () => {
    const a = this.adapter, s = this.selection;
    let paths: SelectionReference | undefined;
    this.validateSelection(s, undefined, coalesceCellCaret ? p => {
      if (s === this.selection && s.kind === "caret" && p.kind === "cell" && !nested(p) &&
          !a.transientEdit && !a.hasPendingLocalBodyFlow() && a.scope === "edit" &&
          !a.documentLocked && !a.viewerOnlyReason && a.heightCandidateIdentified) {
        paths = a.captureSelection(s);
      } else a.validate(p);
    } : undefined);
    return {
      documentId: this.adapter.documentId,
      revision: this.adapter.revision,
      selection: copy(this.selection),
      paths: paths ?? this.adapter.captureSelection(this.selection),
      paragraphTargets:
        nested(this.selection.focus) && this.selection.kind !== "object"
          ? this.formatTargets("paragraph", this.selection)
              .filter((t) => nested(t.p))
              .map((t) => this.adapter.captureParagraph(t.p))
          : [],
    };
    };
    // Owned synchronous capture: share repeated owner reads without an eager DPI query.
    return this.adapter.withUpdateReads(read);
  }
  /** Ctrl+A can select a body consisting entirely of zero-width floating
   * objects. A collapsed Shift selection or a click has no such ownership. */
  hasSelectedBodyObjects(s: Selection = this.selection) {
    return s === this.selection && s.kind === "text" && s.focus.kind === "body" &&
      !!this.allSelectionFocus() && !!wholeBodySection(this.adapter, s) &&
      this.adapter.hasBodyLayoutObject(s.focus);
  }
  copyClipboard(s:Selection = this.selection,purpose:'clipboard'|'relocate'='clipboard') {
    this.validateSelection(s);
    if(selectsCellParagraphTable(s))throw Error('부동 중첩 표가 포함된 문단의 복사는 지원하지 않습니다.');
    if(s.kind==='object')return this.clipboard.captureObject(this.adapter,s);
    if(!wholeBodySection(this.adapter,s))this.assertSupportedSelection(s);
    if (s.kind === 'text' && s.anchor.kind === 'cell' && s.focus.kind === 'cell') {
      const [from,to] = ordered(s.anchor,s.focus);
      if (assertMixedCellPictureRange(this.adapter,from,to))
        // This is an object-bearing paragraph fragment, not a text splice.
        // Keep the existing nested scope so a body receiver inserts a paragraph
        // at its supported boundary instead of overwriting its host para style.
        return {...this.clipboard.captureNested(this.adapter,s),text:this.copyText(s)};
      if (samePosition(from, to)) return { text: "", html: "" };
      const child = nested(s.focus);
      if (child || this.clipboard.supportsNested(this.adapter)) {
        try {
          this.adapter.assertTextOnly(from, paraIndex(to));
        } catch {
          if (child) return this.clipboard.captureNested(this.adapter, s);
          return { text: this.copyText(s), html: "" };
        }
        return this.clipboard.captureCellText(this.adapter, s, this.copyText(s));
      }
    }
    if (nested(s.focus) && (s.kind === "cells" || s.kind === "table"))
      return this.clipboard.captureNested(this.adapter, s, this.cells(s));
    // A single F5 block keeps its table geometry for body paste and its
    // separate text fragment for ordinary cell paste.
    if (s.kind === "cells" && s.focus.kind === "cell") {
      const cells = this.cells(s);
      if (cells.length !== 1)return this.clipboard.captureNested(this.adapter,s,cells);
      return this.clipboard.captureSingleCellBlock(this.adapter, s, cells[0], this.copyText(s));
    }
    if (
      s.kind === "text" &&
      s.anchor.kind === "body" &&
      s.focus.kind === "body"
    ) {
      const [from, to] = ordered(s.anchor, s.focus);
      if (this.hasSelectedBodyObjects(s))
        return this.clipboard.captureBodySection(this.adapter, to);
      if (samePosition(from, to)) return { text: "", html: "" };
      return this.clipboard.capture(this.adapter, from, to);
    }
    // A table handle identifies a control, even if the host owns multiple
    // inline/floating tables. Do not derive a second selection from its offset.
    if (s.kind === "table") return this.clipboard.captureNested(this.adapter, s, [], undefined, purpose);
    return { text: this.copyText(s), html: "" };
  }
  copyText(s:Selection = this.selection) {
    if(!wholeBodySection(this.adapter,s))this.assertSupportedSelection(s);
    if (s.kind === "caret") return "";
    return this.targets(s)
      .map((t) =>
        Array.from(this.adapter.text(t.p))
          .slice(
            this.adapter.textOffset(t.p),
            this.adapter.textOffset(t.p, t.end),
          )
          .join(""),
      )
      .join("\n");
  }
}
