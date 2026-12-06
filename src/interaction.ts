import { prepareClickedTable, type ClickedTableTarget } from "./clicked-table-target.js";
import { htmlCellPaddingHu, htmlTableFrame, placeHtmlTable, type HtmlTablePlacement } from "./html-table-width.js";
import { cursorModelMemoEnabled, withFreshCursorModel } from "./cursor-model-memo.js";
import {PassiveOwnerBatchRetired} from "./passive-owner-batch.js";
import {ordinaryPreviewGrid} from "./selection-context-lite.js";
import type { WidthEvent, WidthLookup, WidthMethod, WidthSite } from "./width-preview-reads.js";
import { ordinaryF5Grid, type F5Epoch } from "./f5-render-transaction.js";
import { cellPresentationScope } from "./cell-presentation-scope.js";
import {releaseScreenSelection} from './screen-selection-projection.js';
import {OwnerProjection,ownerLists} from './owner-projection.js';
import {insertCellTable} from './cell-table-insert.js';
import {cellBlockTableInsertion,planBodySelectionToTable,planTableInsertionBeforeObject} from './table-insert-target.js';
import {freezeDiagnosticFor,recordDiagnosticCommand} from './diagnostics/runtime.js';
import type {Command as DiagnosticCommand} from './diagnostics/recorder.js';
import {prepareMergedGridResize,type MergedGridResizePlan} from './merged-grid-resize.js';
import {coreRuntimeHasCapability,coreRuntimeIdentity,siblingDocument,wasCreatedBlank} from './core-runtime.js';
import {resizeHeightBases,resizeTableFrame,validateResizeTableFrame,partialHeightFloor,canonicalPartialHeightFloor,draggedHeightFloor,checkedReopenFrame} from './resize-height-bases.js';
import {prepareNativeTrackResize} from './table-track-resize.js';
import {InlineTableRecoveryRequired} from './inline-table-recovery.js';
import {prepareParentTableCut,type ParentTableCut} from './parent-table-cut.js';
import {prepareCellBlockObjectCut,type CellBlockObjectCut} from './cell-block-cut.js';
import {UnsupportedTableOperation,tableCaptureRefusal} from './table-capability.js';
import {assertLocalResizeProof} from './cell-local-resize.js';
import {crossSectionTextSegments,prepareBodyTableDelete,prepareBodyObjectLineEnd,prepareCrossSectionDelete,prepareWholeBodyDelete,wholeBodySection} from './body-selection.js';
import {assertCellTableRemovable,cellParagraphTableBoxes,prepareCellParagraphTableEdit,prepareInlineCellTableRemoval,selectsCellParagraphTable} from './cell-paragraph-table.js';
import {inlineCellTableAt,inlineCellTableByControl} from './search-object-safety.js';
import { prepareTextboxEdit } from "./textbox-edit.js";
import {prepareTableObject} from './table-object-command.js';
import {prepareRemainingEdit,prepareTablePartEdit} from './remaining-shortcut-commands.js';
import { externalTextFormat, externalCoreHTML, hancomTextDocumentModel, hasHancomClipboardMetadata, normalizeHancomClipboardText } from "./external-text-format.js";
import { PasteFormatUnavailable } from "./paste-format-fallback.js";
import { pasteClipboardMarkdown } from "./clipboard-markdown.js";
import {preparePaper,columnPosition,firstBodyPosition} from './shortcut-supported2.js';
import {objectFrame,prepareCanvasGroup} from './object-group-selection.js';
import {prepareUngroup} from './object-ungroup.js';
import {prepareEqualCells} from './cell-equal.js';
import {prepareParagraphMove} from './paragraph-move.js';
import { cellBorderPlan, type CellBorderDraft } from "./cell-border-plan.js";
import { cellPhysicalBorderKey } from "./cell-block-scope.js";
import { prepareCellBlockEdit, prepareCellZoneEdit } from "./cell-block-edit.js";
import { paragraphPosition } from './paragraph-navigation.js';
import { f3WordRange } from './f3-word-range.js';
import { cellRowBlock } from './cell-row-block.js';
import { exactParagraphPosition, prepareCurrentPosition } from './paragraph-current-position.js';
import { lowerPairGrid } from './table-boundary-grid.js';
import type { SelectionBox } from "./selection-display.js";
import { bodyPageBounds } from "./body-corner-guides.js";
import { stylesUnavailable } from "./style-availability.js";
import { cellLayoutKeys, cellLayoutHold, hasCellLayout, validateCellLayout } from "./cell-layout.js";
import { prepareShapeSize, prepareTextboxInsert } from "./shapes.js";
import { prepareHeaderFooter } from "./header-footer.js";
import { preparePageNumber } from "./page-number.js";
import { preparePageBreak } from "./page-break.js";
import { prepareColumnBreak } from "./column-break.js";
import { prepareColumnDefinitionBreak } from "./column-definition-break.js";
import { prepareColumns } from "./columns.js";
import { preparePicture, pictureCatalog, pictureSelectionRect } from "./pictures.js";
import { bodyClipboardObjects, prepareBodyRectangleRemoval, prepareObjectCut, selectedCellPictureForRemoval } from './object-clipboard.js';
import { assertMixedCellPictureRange, mixedCellPictureBoxes, ownsMixedCellPictureHit } from './mixed-cell-picture.js';
import { inlineCellPicture, inlineCellPictureBoxes, cellPictureSelectionBoxes, crossesPicture } from './inline-cell-picture.js';
import { prepareParagraphAdjustment, paragraphAdjustmentRaw, type ParagraphAdjustment } from "./paragraph-adjustments.js";
import { numberRestartReason, validateNumberRestart } from "./numbering-restart.js";
import { prepareStyleMutation } from "./style-definitions.js";
import { normalizeUnderlineChange, mergeUnderlineTyping, toggleUnderline } from "./line-position.js";
import { prepareControlKey,prepareControlOffset } from "./control-shortcuts.js";
import { wordAcrossPosition, paragraphStepPlan, textSelection } from "./shortcut-batch.js";
import { cellColumnBlock } from "./cell-row-block.js";
import { defaultBulletCharacter, listPlan } from "./paragraph-lists.js";
import { outlineSection } from "./section-outline.js";
import { relativeCharacterPatch, relativeTyping } from "./character-increments.js";
import { clipboardSupport } from "./clipboard-ui-state.js";
import { editNestedTable, assertNestedRowDeletion } from "./nested-table-structure.js";
import {
  type FormatKind,
  type FormatState,
  displayed,
  mixed,
  matches,
  keepWithNextHold,
  bodyBorderHold,
  lineProtectionBodyUnsupported,
  validateParagraphDelta,
  toCoreCharacter,
    toCoreParagraph,
} from "./formatting.js";
import { nestedTablePastePosition, StructuredClipboard } from "./clipboard.js";
import { RhwpAdapter, type BodyLine, type NavigationRect } from "./adapter.js";
import { History } from "./history.js";
import { prepareCharacterDelta } from "./character-count-delta.js";
import { applyStyleAt, observeStyle, styleAt } from "./style-observation.js";
import {
  type Selection,
  type Position,
  type Command,
  type Props,
  type Box,
  type Run,
  type SelectionReference,
  type ParagraphTarget,
  copy,
  start,
  ordered,
  crossSectionBounds,
  isTextRangeFormatCommand,
  sameContainer,
  samePosition,
  paraIndex,
  withPara,
  sameTable,
  cellPath,
  nested,
} from "./model.js";
type ExecutionCapture = {
  documentId: string;
  revision: number;
  selection: Selection;
  paths?: SelectionReference;
  paragraphTargets?: ParagraphTarget[];
  cellBlockCut?: CellBlockObjectCut;
  parentTableCut?: ParentTableCut;
  // Drag operation targets may differ from the actual pointerdown selection.
  resizeSelectionBefore?: Selection;
};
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
    return {boxes, cells: this.uniqueCells(boxes)};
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
  set selection(value: Selection) { this.setSelection(value); }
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
    const u=h.undoStack.at(-1),r=h.redoStack.at(-1),un=h.undoStack.length,rn=h.redoStack.length;
    let open=true;
    const sameOwner=()=>this.adapter===a&&a.doc===doc&&a.documentId===id&&a.revision===rev&&
      native?.()!==false&&
      this.selection===s&&s.kind===kind&&samePosition(s.focus,focus)&&this.reference===ref&&ref.documentId===id&&
      ref.focus===endpoint&&endpoint.target===target&&endpoint.offset===focus.offset&&JSON.stringify(target)===stamp&&
      this.selectionGeneration===gen&&!this.selectionError&&a.scope==="edit"&&!a.documentLocked&&!a.viewerOnlyReason&&
      !a.transientEdit&&!a.hasPendingLocalBodyFlow()&&this.history===h&&h.undoStack.at(-1)===u&&h.redoStack.at(-1)===r&&
      h.undoStack.length===un&&h.redoStack.length===rn;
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
  block = false;
  preferredX: number | undefined;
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
  typing: Props = {};
  history: History;
  constructor(readonly adapter: RhwpAdapter) {
    this.history = new History(adapter);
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
    this.visualCaret = undefined;
    this.selection = { kind: "caret", focus: start() };
    this.block = false;
    this.typing = {};
    this.preferredX = undefined;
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
    return () => { Object.assign(this, state); };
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
        const candidate:Selection={kind:'cells',phase:2,anchor:{...origin,cellPara:0,offset:0},focus:{...cell,cellPara:0,offset:0}};
        this.validateSelection(candidate);this.selection=candidate;this.visualCaret=undefined;this.typing={};this.preferredX=undefined;this.block=false;
        this.pointerOrigin=cellDrag?{...cellDrag,selection:JSON.stringify(candidate)}:undefined;return;
      }
      if(this.selection.kind==='cells'&&cell&&sameTable(origin,cell)){
        // Re-entering the source cell resumes the actual text hit, not a sticky
        // single-cell block or its normalized offset0. No fabricated endpoint.
        const candidate:Selection=cellDrag&&sameContainer(origin,p)
          ? samePosition(origin,p)?{kind:'caret',focus:copy(origin)}
            :{kind:'text',anchor:copy(origin),focus:copy(p)}
          :{kind:'cells',phase:2,anchor:copy(origin),focus:{...cell,cellPara:0,offset:0}};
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
  private pointSelection(selection:Selection,reference?:SelectionReference) {
    this.pointerOrigin=undefined;
    this.allSelectionOrigin=undefined;
    this.visualCaret=undefined;
    this.setSelection(selection,reference);
    this.preferredX=undefined;
    this.typing={};
  }
  cells(s: Selection = this.selection) {
    this.resolveCurrent(s);
    // A paginated cell has several paint boxes but is one mutation target.
    return this.uniqueCells(this.cellBoxes(s));
  }
  hasMultipleSelectedCells(s: Selection = this.selection) {
    return s.kind === "cells" && this.cells(s).length > 1;
  }
  private uniqueCells(boxes: ReturnType<Interaction["cellBoxes"]>) {
    return [...new Map(boxes.map(c => [c.cellIdx, c])).values()].sort((a,b) => a.row-b.row || a.col-b.col);
  }
  private cellBoxes(s: Selection = this.selection,
    observeFullGrid?: (grid: ReturnType<RhwpAdapter["cells"]>) => void) {
    if (s.kind !== "cells" && s.kind !== "table") return [];
    this.adapter.validate({ ...s.focus, cellPara: 0, offset: 0 });
    if (s.kind === "cells") {
      this.adapter.validate({ ...s.anchor, cellPara: 0, offset: 0 });
      if (!sameTable(s.anchor, s.focus))
        throw Error(
          "부모·자식 또는 서로 다른 표의 셀 선택은 지원하지 않습니다.",
        );
    }
    const all = this.adapter.cells(s.focus);
    observeFullGrid?.(all);
    if (s.kind === "table" || s.phase === 3) return all;
    const a = all.find((c) => c.cellIdx === s.anchor.cell)!;
    const b = all.find((c) => c.cellIdx === s.focus.cell)!;
    if (!a || !b) throw Error("셀 선택이 만료되었습니다.");
    let r0 = Math.min(a.row, b.row),
      r1 = Math.max(a.row + a.rowSpan - 1, b.row + b.rowSpan - 1),
      c0 = Math.min(a.col, b.col),
      c1 = Math.max(a.col + a.colSpan - 1, b.col + b.colSpan - 1);
    // Close the rectangle over real merged spans; never invent cells or split
    // a merged owner just because its anchor was not an original endpoint.
    for(let changed=true;changed;){changed=false;for(const c of all)if(c.row<=r1&&c.row+c.rowSpan>r0&&c.col<=c1&&c.col+c.colSpan>c0){
      const next=[Math.min(r0,c.row),Math.max(r1,c.row+c.rowSpan-1),Math.min(c0,c.col),Math.max(c1,c.col+c.colSpan-1)];
      if(next.some((n,i)=>n!==[r0,r1,c0,c1][i])){[r0,r1,c0,c1]=next;changed=true;}
    }}
    return all.filter(
      (c) =>
        c.row <= r1 &&
        c.row + c.rowSpan > r0 &&
        c.col <= c1 &&
        c.col + c.colSpan > c0,
    );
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
    const {treatAsChar} = this.adapter.call("getTableProperties", p.sec, p.para, p.control);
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
          ? a.call("getCharShapeRuns", t.p.sec, t.p.para, from, end)
          : a.call("getCharShapeRunsInCellByPath", t.p.sec, t.p.para, a.path(t.p), from, end);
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
                if (ordinaryF5Grid(s, grid)) last = this.uniqueCells(grid).at(-1)?.cellIdx;
              } catch { /* An unknown grid still runs the original validation and read. */ }
            });
            this.uniqueCells(selected);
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
    if (s.kind !== "cells" || s.phase === 3)
      this.selection = {
        kind: "cells",
        anchor: copy(s.focus),
        focus: copy(s.focus),
        phase: 1,
      };
    else if (s.phase === 1)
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
    if(trackHit&&this.selection.kind==="cells"&&this.selection.phase!==3&&
        samePosition(trackHit.focus,this.selection.focus))this.trackHit=trackHit;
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
    const candidate:Selection={kind:'cells',phase:2,anchor:copy(s.focus),focus:copy(s.focus)};
    this.validateSelection(candidate);this.resetBlockSequence();this.selection=candidate;this.block=false;this.preferredX=undefined;
  }
  selectedDeleteTracks(): {row?:number;col?:number} {
    const s=this.selection;
    if(s.kind!=='cells'||nested(s.focus))return {};
    const chosen=this.cells(s), all=this.uniqueCells(this.adapter.cells(s.focus));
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
    const a=this.adapter,positions:{sec:number;para:number}[]=[];
    for(let sec=0;sec<a.doc.getSectionCount();sec++)for(let para=0;para<a.doc.getParagraphCount(sec);para++)positions.push({sec,para});
    const rows=a.call<any[]>('getObjectCycle').sort((a,b)=>a.page-b.page||a.z-b.z||a.para-b.para||a.controlIndex-b.controlIndex);
    const current=positions.findIndex(p=>p.sec===s.focus.sec&&p.para===s.focus.para),control=s.kind==='table'?s.focus.control:s.control;
    const at=rows.findIndex(r=>r.para===current&&r.controlIndex===control);
    if(at<0)throw Error('현재 본문 개체의 소유 경로를 확인할 수 없습니다.');
    const row=rows[(at+(backward?-1:1)+rows.length)%rows.length],owner=positions[row.para];
    if(!owner)throw Error('다음 개체의 본문 소유자가 없습니다.');
    const source=a.call<any[]>('getObjects').find(r=>r.para===row.para&&r.controlIndex===row.controlIndex);
    let next:Selection;
    if(source?.kind==='table')next={kind:'table',focus:{kind:'cell',...owner,control:row.controlIndex,cell:0,cellPara:0,offset:0}};
    else {const object=bodyClipboardObjects(a).find(r=>r.sec===owner.sec&&r.para===owner.para&&r.control===row.controlIndex);if(!object)throw Error('다음 개체의 기존 선택 계약을 확인할 수 없습니다.');next={kind:'object',control:row.controlIndex,focus:{kind:'body',...owner,offset:object.anchor}};}
    this.validateSelection(next);this.selection=next;this.block=false;this.typing={};this.preferredX=undefined;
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
    if (p.kind === "cell" && !p.textbox) this.selection = { kind: "table", focus: copy(p) };
  }
  private unpaintedBodyCaret(error:unknown,p:Position){
    return p.kind==='body'&&String(error).includes(`커서 위치를 찾을 수 없습니다: sec=${p.sec}, para=${p.para}, offset=${p.offset}`);
  }
  private nearestBodyCaret(p:Extract<Position,{kind:'body'}>):NavigationRect{
    const a=this.adapter,count=a.count(p);
    for(let distance=1;distance<count;distance++)for(const para of [p.para-distance,p.para+distance]){
      if(para<0||para>=count)continue;
      const position={...p,para,offset:0};
      try{return a.navigationRect(a.rect(position));}
      catch(error){if(!this.unpaintedBodyCaret(error,position))throw error;}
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
      if(focus.kind!=='body'||!this.unpaintedBodyCaret(error,focus))throw error;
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
    if (s) {
      this.selection = s;
      this.typing = {};
      this.block = false;
      this.preferredX = undefined;
    }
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
    const table = end && !extend ? a.terminalFloatingTable(target) : undefined;
    if (table === undefined) this.point(target, extend);
    else {
      a.validate(target);
      this.pointSelection({kind: "caret", focus: target, afterBodyTable: table});
    }
    this.block = false;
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
      if (eligible.length && this.pointAtScreenLine(eligible, x, page)) return;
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
  private pointAtScreenLine(line: readonly Run[], x: number, page?: number) {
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
    this.pointWithVisualCaret(target.position, target.rect);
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
                  const boxes = a.call<{pageIndex: number; y: number; h: number}[]>(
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
    } else if (s.kind === "table") validateCells();
    else if(s.kind==="objects"){
      if(s.members.length<2||s.members.some(t=>!objectFrame(a,t)))throw Error("여러 개체의 선택 위치가 변경되었습니다.");
    } else if (s.kind !== "caret" && s.kind !== "object")
      throw Error("잘못된 선택 종류입니다.");
    });
  }
  // Existing resizeTableCells batch contract; no new Core entry point. Only a
  // complete ordinary track and its immediate neighbor may compensate each other.
  private redistribution(command: Extract<Command, {type: "resize"}>, s: Selection) {
    const p = s.focus, axis = command.redistribute;
    if (p.kind !== "cell" || nested(p) || !axis || s.kind !== "cells")
      throw new UnsupportedTableOperation("resize-boundary", "일반 표 내부 경계만 재분배할 수 있습니다.");
    const a = this.adapter, all = a.cells(p);
    let selected = this.cells(s);
    if(command.trackBoundary){
      if(command.cellOnly)throw Error('서로 다른 셀 크기 조절 요청입니다.');
      const focus=all.find(c=>c.cellIdx===p.cell),axisKey=axis==='x'?'col':'row';
      if(!focus||selected.some(c=>c[axisKey]!==focus[axisKey]))throw new UnsupportedTableOperation('resize-boundary', '크기 고정 조절은 하나의 행·열에서 실행하세요.');
      // Native Alt moves the complete shared boundary, even when F5 selected
      // just one cell. Keep the original Selection/History owner unchanged.
      selected=all.filter(c=>c[axisKey]===focus[axisKey]);
    }
    const independentRowWidth=!!command.cellOnly&&axis==='x'&&a.heightCandidateIdentified&&all.length>0&&all.every(c=>c.rowSpan===1&&c.colSpan===1);
    if(command.cellOnly&&!independentRowWidth&&(selected.length!==1||selected[0].cellIdx!==p.cell||all.some(c=>c.rowSpan!==1||c.colSpan!==1)||new Set(all.map(c=>axis==='x'?c.row:c.col)).size!==1))
      throw new UnsupportedTableOperation('local-resize-scope','일반 표의 세로·병합·중첩 부분 경계 조절은 아직 지원하지 않습니다.');
    if(independentRowWidth){
      const grid=a.readLayout('getTableDimensions',p.sec,p.para,p.control),width=a.call('getTableProperties',p.sec,p.para,p.control).tableWidth;
      if(all.length!==grid.rowCount*grid.colCount||!Number.isSafeInteger(width)||width<=0||Array.from({length:grid.rowCount},(_,row)=>all.filter(c=>c.row===row).reduce((sum,c)=>sum+a.cellProps({...p,cell:c.cellIdx}).width,0)).some(sum=>sum!==width))
        throw new UnsupportedTableOperation('local-width-closed-row','각 행의 선언 너비가 정확히 닫힌 일반 표에서만 부분 가로 경계를 조절합니다.');
    }
    const partial = axis === "x" && lowerPairGrid(all);
    const index = axis === "x" ? "col" : "row", cross = axis === "x" ? "row" : "col";
    const delta = axis === "x" ? command.width : command.height;
    if (!Number.isSafeInteger(delta) || (axis === "x" ? command.height : command.width) !== 0 ||
        !all.length || all.some(c => c.rowSpan !== 1 || (!partial && c.colSpan !== 1) || c.pageIndex !== all[0].pageIndex) ||
        new Set(all.map(c => c.cellIdx)).size !== all.length || !selected.length ||
        new Set(selected.map(c => c[index])).size !== 1 ||
        (axis === "y" && !a.heightCandidateIdentified))
      throw new UnsupportedTableOperation("resize-boundary", "병합·분할·미확인 표의 내부 경계 재분배는 보류합니다.");
    const track = selected[0][index], first = independentRowWidth?selected:all.filter(c => c[index] === track && (!partial || c.row === 1)),
      second = all.filter(c => c[index] === track + 1 && (!partial || c.row === 1) && (!independentRowWidth||selected.some(t=>t.row===c.row)));
    if(command.trackBoundary&&!second.length)return{p,axis,updates:[]};
    if ((partial && track !== 0) || first.length !== selected.length || first.some(c => !selected.some(t => t.cellIdx === c.cellIdx)) ||
        !second.length || first.length !== second.length ||
        first.some(c => !second.some(t => t[cross] === c[cross])))
      throw new UnsupportedTableOperation("resize-boundary", "인접한 전체 행·열의 대응을 확인할 수 없습니다.");
    const updates = [...first, ...second].map(c => {
      // This is a whole-cell permission check. The focused character offset
      // belongs to p only; another cell can contain fewer characters/paragraphs.
      const target = {...p, cell:c.cellIdx, cellPara:0, offset:0}; a.assertEditable(target);
      if (a.call("getCellTextDirection",p.sec,p.para,p.control,c.cellIdx) !== 0)
        throw new UnsupportedTableOperation("resize-boundary", "세로쓰기 경계 조절 미지원");
      const props = a.call("getCellProperties",p.sec,p.para,p.control,c.cellIdx);
      const signed = c[index] === track ? delta : -delta;
      // CellBox is rounded to 0.1 CSS px. Only use a declared row height
      // that agrees within that serialization precision; expanded rows need
      // an exact public measurement before compensating an adjacent row.
      if (axis === "y" && Math.abs(c.h * 75 - props.height) >= 4)
        throw new UnsupportedTableOperation("resize-boundary", "표시 높이와 선언 높이가 다른 행의 재분배는 보류합니다.");
      const base = axis === "x" ? props.width : props.height;
      const expected = base + signed;
      if (!Number.isSafeInteger(expected) || expected < 200 || expected > 2147483647)
        throw new UnsupportedTableOperation("resize-boundary", "인접 셀의 기존 최소 크기를 침범하는 재분배입니다.");
      return {cellIdx:c.cellIdx,widthDelta:axis === "x" ? signed : 0,
        heightDelta:axis === "y" ? signed : 0,...(command.cellOnly?{localResize:true}:{}),expected};
    });
    return {p, axis, updates};
  }

  // Whole horizontal table resize follows the existing native track contract:
  // change each selected column in every ordinary row, not only the focused
  // column. The existing key delta is retained; native 283HU is NOT substituted.
  private resizeCells(command:Extract<Command,{type:"resize"}>,s:Selection,displayCells?:RhwpAdapter["cells"]){
    const p=s.focus;if(p.kind!=="cell")throw Error("표의 셀을 먼저 선택하세요.");
    const a=this.adapter,all=displayCells?displayCells(p):a.cells(p);
    // Native Ctrl vertical resize owns the complete selected rows. A cell
    // block must not leave siblings or another selected row behind.
    if(command.height!==0&&!command.redistribute&&(s.kind==='cells'||s.kind==='table')){
      const rows=new Set(this.cells(s).map(c=>c.row));
      if(rows.size)return all.filter(c=>rows.has(c.row));
    }
    if(!command.trackBoundary||command.redistribute)return s.kind==="cells"||s.kind==="table"?this.cells(s):all.filter(c=>c.cellIdx===p.cell);
    const grid=a.readLayout("getTableDimensions",p.sec,p.para,p.control),focus=all.find(c=>c.cellIdx===p.cell);
    if(!focus)throw new UnsupportedTableOperation('resize-whole-width','전체 너비 조절의 현재 셀을 확인할 수 없습니다.');
    const columns=new Set((s.kind==='cells'||s.kind==='table'?this.cells(s):[focus]).map(c=>c.col));
    const ordinary=all.every(c=>c.rowSpan===1&&c.colSpan===1)&&all.length===grid.rowCount*grid.colCount;
    // A focused first-column track can cross a horizontal merge without
    // inventing a partial rectangular cell selection. Prove a complete grid,
    // one changed cell per row and equal exact source row/outer widths first.
    // Other merged tracks, vertical spans, split/duplicate frames stay held.
    const mergedFirstColumn=()=>{
      if(!a.widthContentFrameIdentified||columns.size!==1||!columns.has(0)||all.length!==grid.cellCount||all.some(c=>c.row<0||c.row>=grid.rowCount))return false;
      const t=a.call('getTableProperties',p.sec,p.para,p.control);
      if(!t.treatAsChar||t.hasCaption||t.cellSpacing!==0||t.textWrap!=='TopAndBottom'||!Number.isSafeInteger(t.tableWidth)||t.tableWidth<=0)return false;
      for(let row=0;row<grid.rowCount;row++){
        const cells=all.filter(c=>c.row===row).sort((a,b)=>a.col-b.col);let col=0,width=0;
        if(cells.filter(c=>c.col===0).length!==1)return false;
        for(const c of cells){
          if(c.rowSpan!==1||!Number.isSafeInteger(c.colSpan)||c.colSpan<1||c.col!==col)return false;
          col+=c.colSpan;const w=a.cellProps({...p,cell:c.cellIdx}).width;
          if(!Number.isSafeInteger(w)||w<=0)return false;width+=w;
        }
        if(col!==grid.colCount||width!==t.tableWidth)return false;
      }
      return true;
    };
    if(nested(p)||command.height!==0||!focus||new Set(all.map(c=>c.cellIdx)).size!==all.length||(!ordinary&&!mergedFirstColumn()))
      throw new UnsupportedTableOperation("resize-whole-width","병합·중첩 또는 불완전한 표의 전체 너비 조절은 아직 지원하지 않습니다.");
    return all.filter(c=>columns.has(c.col));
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
    const selected = s.kind === "cells" ? this.cells(s) : this.uniqueCells(cells.filter(c => c.cellIdx === p.cell));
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
      for (const c of selected) validateCellLayout(this.adapter.cellProps({ ...p, cell: c.cellIdx }), command.props);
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
      this.redistribution(command, s);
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
      const selected = this.resizeCells(command,s,displayCells);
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
      if(command.height!==0&&!(command.width===0&&command.height<0&&this.adapter.heightCandidateIdentified)&&selected.some(c=>c.colSpan>1&&Math.abs(c.h*75-this.adapter.cellProps({...p,cell:c.cellIdx}).height)>=4))
        throw new UnsupportedTableOperation('resize-merged-height-frame','선언 높이와 표시 높이가 다른 병합 셀의 높이 조절은 보류합니다.');
      if (command.width > 0) {
        // Only the documented single-column, horizontal inline body frame is
        // provable here. Unknown layouts remain blocked; never clamp geometry.
        const a = this.adapter, readWidth=widthInputs?.(p,resolved,all)??a.call.bind(a),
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
  localResizeReason(command: Extract<Command,{type:'resize'}>): string {
    try { this.validateSelection(this.selection);this.redistribution(command,this.selection);return ''; }
    catch(error){return String(error);}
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
      return <U>(method:WidthMethod,...args:number[]):U=>{
        const same=method==="getPageDef" ? args.length===1&&args[0]===p.sec :
          args.length===(method==="getCellProperties"?4:3)&&args[0]===p.sec&&args[1]===p.para&&args[2]===p.control&&
          (method!=="getCellProperties"||grid.some(c=>c.cellIdx===args[3]));
        return same?read<U>(method,...args):a.call<U>(method,...args);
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
    const undo=h.undoStack.at(-1),redo=h.redoStack.at(-1),ud=h.undoStack.length,rd=h.redoStack.length;
    const fence=a.tablePreviewFence();
    const live=()=>fence() && (!gridOwner||gridOwner.current()) && this.selection===s && this.reference===ref && this.selectionGeneration===generation &&
      JSON.stringify(s)===stamp && this.history===h && h.undoStack.at(-1)===undo && h.redoStack.at(-1)===redo &&
      h.undoStack.length===ud && h.redoStack.length===rd && currentView()===view;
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
      return String(e);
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
        a.call("hitTest", pageIndex, x, y);
      } catch (error) {
        // wasm-bindgen may throw a string for a native render error.
        const message = error instanceof Error ? error.message : error;
        if (typeof message === "string" && message.endsWith("Click is outside the physical page"))
          throw new ClippedTextEdit();
        throw error;
      }
    }
  }
  execute(
    command: Command,
    captured?: ExecutionCapture,
  ) {
    const revision = this.adapter.revision;
    const trace = this.commandTrace(command);
    try {
      const doc=this.adapter.doc;
      const result = cursorModelMemoEnabled(doc) ? withFreshCursorModel(doc,()=>this.executeObserved(command,captured))
        : this.executeObserved(command,captured);
      if (trace) recordDiagnosticCommand(trace, this.adapter.revision === revision ? "noop" : "ok");
      return result;
    } catch (error) {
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
  private executeObserved(
    command: Command,
    captured?: ExecutionCapture,
  ) {
    const { a, s: initialSelection } = this.prepareCommandExecution(command, captured);
    // A spacing control is inserted at the active end of a text block in Hancom.
    // Keep the original selection for Undo and run ordinary insertion at that caret.
    const s: Selection = command.type === "insert" && command.insertAtFocus && initialSelection.kind === "text"
      ? { kind: "caret", focus: initialSelection.focus } : initialSelection;
    if (command.type === "delete-line-end" && s.kind === "text") {
      this.validateSelection(s);
      return;
    }
    const crossSection = crossSectionBounds(s);
    const plainTextPaste = command.type === "paste" && command.text.length > 0 &&
      !command.html && !command.structured && !command.markdown && !command.mixedPicture;
    if (command.type === "convert-body-selection-to-table") {
      this.validateSelection(s);
      if (captured && JSON.stringify(captured.selection) !== JSON.stringify(this.selection))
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
        return plainTextPaste ? this.apply(command, insertion) : insertion;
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
          this.apply(command, {kind:"caret", focus}));
        this.block = false;
        this.typing = {};
        this.preferredX = undefined;
        return;
      }
    }
    if (crossSection) {
      if (!isTextRangeFormatCommand(command.type)) this.assertSupportedSelection(s);
      if (JSON.stringify(s) !== JSON.stringify(this.selection))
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
    if (this.executePreparedTargetCommand(command, s, a, captured)) return;
    command = this.lowerExecutionAlias(command, s, a);
    if(s.kind==='caret'&&s.tableContinuation!==undefined&&(command.type==='delete'||command.type==='delete-word')){
      this.validateSelection(s);
      return;
    }
    if (["insert", "delete", "break", "paste", "delete-word", "delete-current-line", "delete-line-end"].includes(command.type))
      this.assertVisibleTextEdit(s);
    if (this.executePageObjectCommand(command, s, a, captured)) return;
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
      if (command.confirmedCellTable !== undefined) {
        const target = this.inlineCellTableDeleteTarget(command.backward, s);
        if (!captured || !target || target.table.controlIndex !== command.confirmedCellTable)
          throw Error('지울 셀 안의 표가 변경되었습니다. 다시 확인하세요.');
        this.selection = this.history.transact('delete', s,
          prepareInlineCellTableRemoval(a, target.from, target.table));
        this.typing = {}; this.preferredX = undefined; this.block = false;
        return;
      }
      if (this.executeBodyBlockEdit(s, a)) return;
    } else if ((command.type === 'break' || (command.type === 'insert' && command.text)) && this.hasFloatingBodyTable(s)) {
      if (this.executeBodyBlockEdit(s, a, command)) return;
    } else if (!crossSection) this.assertSupportedSelection(s);
    if (this.executeCurrentPositionCommand(command, s, a, captured)) return;
    if (command.type === 'section-outline') {
      if (captured && JSON.stringify(captured.selection) !== JSON.stringify(this.selection))
        throw Error('개요 번호 모양의 선택이 바뀌었습니다. 다시 여세요.');
      const section = outlineSection(s);
      const { style, start, all } = command;
      a.assertEditable(s.focus);
      if (typeof a.doc.setSectionOutline !== 'function') throw Error('이 Core는 구역 개요 번호 변경을 지원하지 않습니다.');
      if (typeof style !== 'string' || !/^(roman|[1-9]\d{0,4})$/.test(style) ||
          !Number.isSafeInteger(start) || start < 0 || start > 65535 || typeof all !== 'boolean')
        throw Error('개요 번호 모양, 시작 번호 또는 적용 범위를 확인하세요.');
      const reference = a.captureSelection(s);
      this.selection = this.history.transact('section-outline', s, () => {
        const result = a.call('setSectionOutline', section, style, start, all);
        if (!Number.isSafeInteger(result.numberingId) || result.numberingId <= 0 ||
            a.call('getSectionDef', section).outlineNumberingId !== result.numberingId)
          throw Error('Core가 요청한 구역 개요 번호를 반영하지 않았습니다.');
        return a.resolveSelection(reference);
      });
      this.preferredX = undefined;
      return;
    }
    if ((["char-relative", "paragraph-list", "numbering-restart", "paragraph-relative"].includes(command.type) || (command.type === "char" && "underlineType" in command.props) || (command.type === "cell" && (hasCellLayout(command.props)||command.cellScope))) && captured && JSON.stringify(captured.selection) !== JSON.stringify(this.selection))
      throw Error("문서·선택이 변경되었습니다. 다시 여세요.");
    if (this.executeCopiedStyleCommand(command, s, a, captured)) return;
    if(command.type==='resize'){
      const generation=this.currentSelectionGeneration,live=copy(this.selection);
      const outline=command.nativeEdge?.intent==='firstObjectOutline'?command.nativeEdge.owner:undefined;
      const hit=this.trackHit;
      const hitPage=hit?.doc===a.doc&&hit.revision===a.revision&&samePosition(hit.focus,s.focus)?hit.page:undefined;
      const plan=prepareNativeTrackResize(a,s,command,()=>this.cellBoxes(s),hitPage);
      if(plan){
        if(plan.unchanged)return;
        if('recover' in plan){
          if(live.kind!=='cells' || live.anchor.kind!=='cell') throw Error('표 복구 대상을 확인하세요.');
          const current = this.capture();
          throw new InlineTableRecoveryRequired(() => {
            if(this.adapter!==a || a.documentId!==current.documentId || a.revision!==current.revision || this.currentSelectionGeneration!==generation)
              throw Error('문서나 표 선택이 바뀌었습니다. 표를 선택해 다시 실행하세요.');
            this.selection=this.history.transact('recover-inline-table',live,()=>{
              const target=plan.recover();
              const focus={...live.focus,para:target.para,control:target.control};
              const anchor={...live.anchor,para:target.para,control:target.control};
              a.validate(focus);
              a.validate(anchor);
              return {...live,anchor,focus};
            });
            this.preferredX=undefined;
          });
        }
        const reference=a.captureSelection(live);
        this.selection=this.history.transact('resize-table-tracks',live,()=>{
          if(this.currentSelectionGeneration!==generation||this.adapter!==a)throw Error('표 크기 조절 선택이 변경되었습니다.');
          plan.apply();
          if(outline){
            const focus={...outline,cell:0,cellPara:0,offset:0};
            a.validate(focus);
            return {kind:'table',focus};
          }
          return a.resolveSelection(reference);
        });
        this.preferredX=undefined;
        return;
      }
      if(command.nativeEdge||command.nativeTrackRequired)
        throw new UnsupportedTableOperation('resize-track-unsupported','현재 표 경계나 선택 범위를 조절할 수 없습니다.');
    }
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
    if (this.executePreparedPasteCommand(command, s, a, captured)) return;
    let emptyResize = false;
    const preflight = () => {
      const plan = this.validateCommand(command, s);
      if (command.type === "insert-table" && s.kind === "table") {
        if (!command.inline) throw Error("표 만들기에서 선택한 표의 앞에 삽입하세요.");
        if (captured && JSON.stringify(captured.selection) !== JSON.stringify(this.selection))
          throw Error("새 표를 넣을 기준 표의 선택이 변경되었습니다.");
        planTableInsertionBeforeObject(a, s);
        return plan;
      }
      if(command.type==='resize'&&command.trackBoundary&&command.redistribute&&!this.redistribution(command,s).updates.length){emptyResize=true;return plan;}
      for (const t of crossSection ? this.formatSelectionTargets(s) : this.targets(s)) a.assertEditable(t.p);
      return plan;
    };
    // Synchronous reads only, ending BEFORE History/snapshot/Core mutation.
    // Existing Adapter invalidation and raw-value isolation remain unchanged.
    const mergedResize = command.type==='resize' ? a.withViewQueries(preflight) : preflight();
    if(emptyResize)return;
    if (this.executeRelativeFormattingCommand(command, s, a, captured)) return;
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
    const typingCommand = this.prepareTypingCommand(command, s, a);
    if (typingCommand === undefined) return;
    command = typingCommand;
    if (this.executeDirectFormatCommand(command, s, a, captured)) return;
    if (this.executeParagraphBreakDelete(command, s, a)) return;
    this.transactDefaultCommand(command, s, a, captured, mergedResize, initialSelection);
  }
  private executeParagraphBreakDelete(command: Command, s: Selection, a: RhwpAdapter): boolean {
    if (command.type !== "delete" || s.kind !== "caret" || s.focus.kind !== "body") return false;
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
      if (!a.call<{ changed: boolean }>(remove, target.sec, target.para).changed)
        throw Error("나눔을 지우지 못했습니다.");
      return copy(s);
    }, undefined, historyCaret);
    this.block = false;
    this.preferredX = undefined;
    return true;
  }
  private prepareCommandExecution(command: Command, captured?: ExecutionCapture): { a: RhwpAdapter; s: Selection } {
    const emptyInsert = command.type === "insert" && command.text === "";
    if (!emptyInsert) this.resetBlockSequence();
    this.assertStylePolicy(command);
    if (captured?.resizeSelectionBefore &&
        (command.type !== "resize" || JSON.stringify(captured.resizeSelectionBefore) !== JSON.stringify(this.selection)))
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
      JSON.stringify(captured.selection) !== JSON.stringify(this.selection)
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
  private executePreparedTargetCommand(command: Command, s: Selection, a: RhwpAdapter, captured?: ExecutionCapture): boolean {
    if(command.type==='textbox-edit'){
      this.validateSelection(s);
      if(captured&&JSON.stringify(captured.selection)!==JSON.stringify(this.selection))throw Error('글상자 선택 대상이 변경되었습니다.');
      const apply=prepareTextboxEdit(a,s,command.change);if(!apply)return true;
      this.selection=this.history.transact('textbox-edit',s,apply);this.typing={};this.block=false;this.preferredX=undefined;return true;
    }
    if(command.type==='remaining-edit'){
      this.validateSelection(s);if(captured&&JSON.stringify(captured.selection)!==JSON.stringify(this.selection))throw Error('명령의 정확한 선택 대상이 변경되었습니다.');
      if(command.change.kind==='table-part'){
        const {undo,apply,redo}=prepareTablePartEdit(a,s,command.change.operation);
        this.selection=this.history.transact('remaining-table-part',undo,apply,undefined,redo);
      }else{
        const apply=prepareRemainingEdit(a,s,command.change);if(!apply)return true;
        this.selection=this.history.transact('remaining-'+command.change.kind,s,apply);
      }
      this.preferredX=undefined;this.block=false;return true;
    }
    if (command.type === 'paragraph-move') {
      this.validateSelection(s);
      if (captured && JSON.stringify(captured.selection) !== JSON.stringify(this.selection))
        throw Error('이동할 문단 선택이 변경되었습니다.');
      const plan = prepareParagraphMove(a, s, command.direction);
      if (plan) {
        this.selection = this.history.transact('paragraph-move', plan.undo, plan.apply, undefined, plan.redo);
        this.preferredX = undefined;
      }
      return true;
    }
    if(command.type==='cell-equal'){
      this.validateSelection(s);if(captured&&JSON.stringify(captured.selection)!==JSON.stringify(this.selection))throw Error('같게 할 셀 선택이 변경되었습니다.');
      const apply=prepareEqualCells(a,s,command.axis);if(!apply)return true;
      this.selection=this.history.transact('cell-equal',s,apply);this.preferredX=undefined;return true;
    }
    if(command.type==='paper'){
      this.validateSelection(s);
      if(captured&&JSON.stringify(captured.selection)!==JSON.stringify(this.selection))throw Error('용지 대상 선택이 변경되었습니다.');
      const apply=preparePaper(a,s,command.change);if(!apply)return true;
      this.selection=this.history.transact('paper',s,apply);this.preferredX=undefined;return true;
    }
    if(command.type==='table-split') {
      const {focus: p, selected, merged: mergedSplit}=this.tableSplitDraftTarget(s);
      const child = nested(p);
      if(captured&&JSON.stringify(captured.selection)!==JSON.stringify(this.selection))throw Error('나눌 셀 선택이 변경되었습니다.');
      if(![command.rows,command.cols].every(n=>Number.isSafeInteger(n)&&n>=1&&n<=16)||typeof command.equalHeight!=='boolean')throw Error('나눌 줄·칸 수는 1~16 정수로 입력하세요.');
      if(command.rows===1&&command.cols===1)return true;
      const request=command;
      const r0=Math.min(...selected.map(c=>c.row)),c0=Math.min(...selected.map(c=>c.col));
      const r1=Math.max(...selected.map(c=>c.row+c.rowSpan))-1,c1=Math.max(...selected.map(c=>c.col+c.colSpan))-1;
      const area=selected.reduce((sum,c)=>sum+c.rowSpan*c.colSpan,0);
      if(area!==(r1-r0+1)*(c1-c0+1)||new Set(selected.map(c=>c.cellIdx)).size!==selected.length)throw Error('나눌 셀을 정확한 사각형으로 선택하세요.');
      const dimensions = () => {
        if (!child) return a.readLayout('getTableDimensions',p.sec,p.para,p.control);
        const cells = a.cells(p);
        return {rowCount: Math.max(...cells.map(c=>c.row+c.rowSpan)),
                colCount: Math.max(...cells.map(c=>c.col+c.colSpan))};
      };
      const structuralSplit = child || (mergedSplit || request.rows > 1)
        && coreRuntimeHasCapability(a.doc, "structural-table-frame");
      const original=structuralSplit||mergedSplit?dimensions():undefined;
      const undoSelection:Selection=s.kind==='cells'&&selected.length===1
        ? {...s,anchor:{...s.anchor,cellPara:0,offset:0},focus:{...s.focus,cellPara:0,offset:0}}
        : s;
      this.selection=this.history.transact('table-split',undoSelection,()=>{
        if (structuralSplit) {
          editNestedTable(a, s, "split", selected.map(c=>c.cellIdx), undefined, request);
        } else if (mergedSplit) {
          const receipt = a.call("splitTableCellsInRangeEx", JSON.stringify({
            sectionIdx: p.sec, parentParaIdx: p.para, controlIdx: p.control,
            startRow: r0, startCol: c0,
            endRow: selected.length === 1 ? r0 : r1, endCol: selected.length === 1 ? c0 : c1,
            nRows: request.rows, mCols: request.cols, equalRowHeight: request.equalHeight,
            checkedMergedCell: true,
          }));
          if (receipt.checkedMergedCell !== true) throw Error("병합 셀 나누기의 Core 검증을 확인할 수 없습니다.");
        } else {
          a.call('splitTableCellsInRange',p.sec,p.para,p.control,r0,c0,r1,c1,request.rows,request.cols,request.equalHeight);
        }
        const result=a.cells(p);
        const resized=original?dimensions():undefined;
        const rows=original&&resized?r1-r0+1+resized.rowCount-original.rowCount:(r1-r0+1)*request.rows;
        const cols=original&&resized?c1-c0+1+resized.colCount-original.colCount:(c1-c0+1)*request.cols;
        const bottom=r0+rows-1,right=c0+cols-1;
        const pieces=result.filter(c=>c.row>=r0&&c.row<=bottom&&c.col>=c0&&c.col<=right);
        const count=selected.length*request.rows*request.cols;
        if(pieces.length!==count ||
            pieces.some(c=>c.rowSpan<1||c.colSpan<1||c.row+c.rowSpan-1>bottom||c.col+c.colSpan-1>right) ||
            pieces.reduce((sum,c)=>sum+c.rowSpan*c.colSpan,0)!==rows*cols)
          throw Error('나뉜 셀의 블록을 확인할 수 없습니다.');
        const previousFocus=selected.find(c=>c.cellIdx===p.cell);
        // Preserve the active edge of a block. Splitting one cell in both axes activates its upper-right piece.
        const useBottom=previousFocus?.row===r1&&r0!==r1;
        const useRight=(previousFocus?.col===c1&&c0!==c1)||(selected.length===1&&request.rows>1&&request.cols>1);
        const at=(row:number,col:number)=>pieces.find(c=>c.row<=row&&row<c.row+c.rowSpan&&c.col<=col&&col<c.col+c.colSpan);
        if(s.kind==='caret'){
          const movesToBlank=child&&request.rows>1;
          const primary=movesToBlank
            ? request.cols===1?at(bottom,c0):at(r0,right)
            : at(r0,c0);
          if(!primary)throw Error('나눈 셀의 정확한 대상 재조회 실패');
          const focus={...p,cell:primary.cellIdx,...(movesToBlank?{cellPara:0,offset:0}:{})};
          a.validate(focus);
          return {kind:'caret',focus};
        }
        const focus=at(useBottom?bottom:r0,useRight?right:c0);
        const anchor=at(useBottom?r0:bottom,useRight?c0:right);
        if(!focus||!anchor)throw Error('나눈 셀의 정확한 대상 재조회 실패');
        const position={...p,cellPara:0,offset:0};
        return {kind:'cells',anchor:{...position,cell:anchor.cellIdx},focus:{...position,cell:focus.cellIdx},phase:2};
      });this.preferredX=undefined;this.block=false;return true;
    }
    if(command.type==='table-object'){
      if(s.kind==='objects')throw Error('표 한 개를 선택하세요.');
      this.validateSelection(s);if(captured&&JSON.stringify(captured.selection)!==JSON.stringify(this.selection))throw Error('표 개체 선택이 변경되었습니다.');
      const apply=prepareTableObject(a,s,command.action,command.props);if(!apply)return true;
      const before=a.doc.exportHwpx();
      this.selection=this.history.transact('table-object',s,apply,()=>{const after=a.doc.exportHwpx();return before.length===after.length&&before.every((v,i)=>v===after[i]);});
      this.preferredX=undefined;this.block=false;return true;
    }
    if(command.type==='object-group'){
      this.validateSelection(s);
      if(captured&&JSON.stringify(captured.selection)!==JSON.stringify(this.selection))throw Error('묶을 개체가 변경되었습니다.');
      const apply=prepareCanvasGroup(a,s);
      this.selection=this.history.transact('object-group',s,apply);this.preferredX=undefined;this.block=false;return true;
    }
    if(command.type==='object-ungroup'){
      this.validateSelection(s);
      if(captured&&JSON.stringify(captured.selection)!==JSON.stringify(this.selection))throw Error('묶음 개체 선택이 변경되었습니다.');
      const apply=prepareUngroup(a,s);
      this.selection=this.history.transact('object-ungroup',s,apply);this.preferredX=undefined;this.block=false;return true;
    }
    if(command.type==='control-offset'){
      this.validateSelection(s);if(captured&&JSON.stringify(captured.selection)!==JSON.stringify(this.selection))throw Error('개체 대상 선택이 변경되었습니다.');
      const apply=prepareControlOffset(a,s,command.dx,command.dy);if(!apply)return true;
      this.selection=this.history.transact('control-offset',s,apply);this.preferredX=undefined;return true;
    }
    if(command.type==='control-key'){
      this.validateSelection(s);if(captured&&JSON.stringify(captured.selection)!==JSON.stringify(this.selection))throw Error('개체 대상 선택이 변경되었습니다.');
      const apply=prepareControlKey(a,s,command.action);if(!apply)return true;
      this.selection=this.history.transact('control-key',s,apply);this.preferredX=undefined;return true;
    }
    if(command.type==='delete-line-end'||command.type==='delete-current-line'||command.type==='delete-word') {
      this.validateSelection(s);const text=textSelection(s),p=text.focus;
      if (command.type === 'delete-line-end') {
        const body = this.bodyObjectLineEnd(s);
        if (body) {
          const plan = body.plan;
          if (!plan) return true;
          if (plan.indices.length &&
              JSON.stringify(plan.indices) !== JSON.stringify(command.confirmedObjectIndices))
            throw Error('줄에 포함된 개체를 지우려면 확인이 필요합니다.');
          this.selection = this.history.transact(command.type, s, plan.apply);
          this.typing = {}; this.preferredX = undefined; this.block = false;
          return true;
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
        if(samePosition(start,end))return true;
        range={kind:'text',anchor:start,focus:end};
      }
      for(const t of this.targets(range))a.assertEditable(t.p);
      this.validateCommand({type:'delete',backward:false},range);
      this.selection=this.history.transact(command.type,s,()=>this.apply({type:'delete',backward:false},range));
      this.typing={};this.preferredX=undefined;this.block=false;return true;
    }
    return false;
  }
  private lowerExecutionAlias(command: Command, s: Selection, a: RhwpAdapter): Command {
    // Preserve A's existing semantic aliases after resolving D's stable target.
    // They still enter the same char plan and single History transaction.
    if(command.type === "script") {
      const mode=command.mode, enabled=mode!=="normal"&&this.formatState("char",s)[mode]!==true;
      command={type:"char",props:{superscript:mode==="superscript"&&enabled,subscript:mode==="subscript"&&enabled}};
    }
    if(command.type === "toggle-char") {
      a.assertEditable(s.focus);
      command={type:"char",props:{[command.property]:this.formatState("char",s)[command.property]!==true}};
    }
    if(command.type === "underline") command={type:"char",props:toggleUnderline(this.formatState("char",s).underline === true)};
    return command;
  }
  private executePageObjectCommand(command: Command, s: Selection, a: RhwpAdapter, captured?: ExecutionCapture): boolean {
    if (command.type === "columns") {
      this.validateSelection(s);
      if (captured && (JSON.stringify(captured.selection) !== JSON.stringify(this.selection) || JSON.stringify(s) !== JSON.stringify(this.selection)))
        throw Error("다단 적용 본문 선택이 변경되었습니다.");
      const apply = prepareColumns(a, s, command.change);
      if (!apply) return true;
      this.selection = this.history.transact("columns", s, apply);
      this.typing = {};
      return true;
    }
    if (command.type === "page-break") {
      this.validateSelection(s);
      if (captured && (JSON.stringify(captured.selection) !== JSON.stringify(this.selection) || JSON.stringify(s) !== JSON.stringify(this.selection)))
        throw Error("쪽 나누기 본문 선택이 변경되었습니다.");
      const apply = preparePageBreak(a, s);
      this.selection = this.history.transact("page-break", s, apply);
      this.typing = {}; this.preferredX = undefined;
      return true;
    }
    if (command.type === "column-definition-break") {
      this.validateSelection(s);
      if (captured && (JSON.stringify(captured.selection) !== JSON.stringify(this.selection) || JSON.stringify(s) !== JSON.stringify(this.selection)))
        throw Error("단 설정을 나눌 본문 선택이 변경되었습니다.");
      const apply = prepareColumnDefinitionBreak(a, s);
      this.selection = this.history.transact("column-definition-break", s, apply);
      this.typing = {}; this.preferredX = undefined;
      return true;
    }
    if (command.type === "column-break") {
      this.validateSelection(s);
      if (captured && (JSON.stringify(captured.selection) !== JSON.stringify(this.selection) || JSON.stringify(s) !== JSON.stringify(this.selection)))
        throw Error("단 나누기 본문 선택이 변경되었습니다.");
      const apply = prepareColumnBreak(a, s);
      this.selection = this.history.transact("column-break", s, apply);
      this.typing = {}; this.preferredX = undefined;
      return true;
    }
    if (command.type === "page-number") {
      this.validateSelection(s);
      if (captured && (JSON.stringify(captured.selection) !== JSON.stringify(this.selection) || JSON.stringify(s) !== JSON.stringify(this.selection)))
        throw Error("쪽 번호를 넣을 본문 선택이 변경되었습니다.");
      const apply = preparePageNumber(a, s, command.change);
      if (!apply) return true;
      this.selection = this.history.transact("page-number", s, apply);
      this.typing = {};
      return true;
    }
    if (command.type === "header-footer") {
      this.validateSelection(s);
      if (captured && (JSON.stringify(captured.selection) !== JSON.stringify(this.selection) || JSON.stringify(s) !== JSON.stringify(this.selection)))
        throw Error("머리말·꼬리말의 본문 선택이 변경되었습니다.");
      const apply = prepareHeaderFooter(a, s, command.change);
      if (!apply) return true;
      this.selection = this.history.transact("header-footer", s, apply);
      this.typing = {};
      return true;
    }
    if (command.type === "textbox-insert") {
      this.validateSelection(s);
      if (captured && (JSON.stringify(captured.selection) !== JSON.stringify(this.selection) || JSON.stringify(s) !== JSON.stringify(this.selection))) throw Error("글상자 입력 위치가 변경되었습니다.");
      const apply = prepareTextboxInsert(a, s, command.change);
      this.selection = this.history.transact("textbox-insert", s, apply);
      this.typing = {};
      return true;
    }
    if (command.type === "shape-size") {
      this.validateSelection(s);
      if (captured && (JSON.stringify(captured.selection) !== JSON.stringify(this.selection) || JSON.stringify(s) !== JSON.stringify(this.selection))) throw Error("개체 대상 선택이 변경되었습니다.");
      const apply = prepareShapeSize(a, s, command.change);
      if (!apply) return true;
      this.selection = this.history.transact("shape-size", s, apply);
      this.typing = {};
      return true;
    }
    if(captured?.parentTableCut){
      this.validateSelection(s);
      if(command.type!=='delete'||command.backward||s.kind!=='table'||JSON.stringify(s)!==JSON.stringify(this.selection)||JSON.stringify(captured.selection)!==JSON.stringify(this.selection))throw Error('잘라낼 부모표 선택이 변경되었습니다.');
      const apply=prepareParentTableCut(a,s,captured.parentTableCut);
      this.selection=this.history.transact('cut-parent-table',s,apply);
      this.typing={};this.preferredX=undefined;this.block=false;return true;
    }
    if(captured?.cellBlockCut){
      this.validateSelection(s);
      if(command.type!=='delete'||command.backward||s.kind!=='cells'||
         JSON.stringify(s)!==JSON.stringify(this.selection)||JSON.stringify(captured.selection)!==JSON.stringify(this.selection))
        throw Error('잘라낼 셀 블록 선택이 변경되었습니다.');
      const apply=prepareCellBlockObjectCut(a,s,captured.cellBlockCut,this.cells(s).map(c=>c.cellIdx));
      this.selection=this.history.transact('delete',s,()=>apply(()=>this.clear(s)));
      this.typing={};this.preferredX=undefined;this.block=false;return true;
    }
    if (command.type === 'cut-object') {
      this.validateSelection(s);
      if (!captured || JSON.stringify(s) !== JSON.stringify(this.selection) ||
          JSON.stringify(captured.selection) !== JSON.stringify(this.selection))
        throw Error('잘라낼 개체 선택이 변경되었습니다.');
      const apply = prepareObjectCut(a, s, command.source);
      this.selection = this.history.transact('cut-object', s, apply);
      this.typing = {}; this.preferredX = undefined; this.block = false;
      return true;
    }
    if (s.kind === 'object' && s.focus.kind === 'cell' &&
        (command.type === 'delete' || command.type === 'picture' && command.change.action === 'delete')) {
      this.validateSelection(s);
      if (captured && JSON.stringify(s) !== JSON.stringify(this.selection)) throw Error('셀 그림 선택이 변경되었습니다.');
      const source = selectedCellPictureForRemoval(a,s);
      const apply = prepareObjectCut(a,s,source);
      this.selection = this.history.transact('picture',s,apply);
      this.typing = {}; this.preferredX = undefined; this.block = false; return true;
    }
    if (command.type === "picture") {
      this.validateSelection(s);
      if(captured && JSON.stringify(s)!==JSON.stringify(this.selection))throw Error("그림 대상 선택이 변경되었습니다.");
      let apply: (() => Selection) | undefined;
      try {
        apply=preparePicture(a,s,command.change);
      } catch (pictureError) {
        if (command.change.action !== 'delete' || s.kind !== 'object' || s.focus.kind !== 'body') throw pictureError;
        try { apply=prepareBodyRectangleRemoval(a,s); } catch { throw pictureError; }
        if (!apply) throw pictureError;
        this.selection = this.history.transact('delete',s,apply);
        this.typing = {}; this.preferredX = undefined; this.block = false;
        return true;
      }
      if(!apply)return true;
      this.selection=this.history.transact("picture",s,apply);this.typing={};return true;
    }
    return false;
  }
  private executeBodyBlockEdit(s: Selection, a: RhwpAdapter, input?: Extract<Command, {type: 'insert' | 'break'}>): boolean {
    const whole = wholeBodySection(a, s);
    if (!whole && !this.hasFloatingBodyTable(s)) return false;
    const apply = whole ? prepareWholeBodyDelete(a, s) : prepareBodyTableDelete(a, s);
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
  private executeCurrentPositionCommand(command: Command, s: Selection, a: RhwpAdapter, captured?: ExecutionCapture): boolean {
    if (command.type === 'paragraph-current-position') {
      if (captured && JSON.stringify(captured.selection) !== JSON.stringify(this.selection))
        throw Error('현재 위치 맞추기의 선택이 변경되었습니다.');
      const plan = prepareCurrentPosition(a, s, this.cursorRect());
      if (plan.unchanged) return true;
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
      }, undefined, historySelection);
      this.preferredX = undefined;
      return true;
    }
    return false;
  }
  private executeCopiedStyleCommand(command: Command, s: Selection, a: RhwpAdapter, captured?: ExecutionCapture): boolean {
    if (command.type === "format-copy") {
      const sample = command.sample;
      if (sample.documentId !== a.documentId || (sample.snapshot
        ? sample.snapshot.native !== a.doc : sample.revision !== a.revision))
        throw Error("모양을 가져온 문서 또는 지원되는 상태가 변경되었습니다. 다시 가져오세요.");
      if (!["char", "paragraph", "both", "cell"].includes(sample.mode) ||
          !["text", "cells"].includes(s.kind) || (nested(s.focus) && !sample.snapshot))
        throw Error("선택한 블록에 복사한 글자·문단 모양을 적용할 수 없습니다.");
      if (s.kind === "text" && samePosition(s.anchor, s.focus)) throw Error("모양을 적용할 대상 블록을 선택하세요.");
      if (captured && JSON.stringify(s) !== JSON.stringify(this.selection)) throw Error("모양 적용 대상 선택이 변경되었습니다.");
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
        if (!plans.length) return true;
        const live = this.selection, generation = this.currentSelectionGeneration;
        const id = a.documentId, revision = a.revision, reference = a.captureSelection(s);
        let unchanged = true;
        const next = this.history.transact("format-copy", s, () => {
          if (this.adapter !== a || a.doc !== native.native || a.documentId !== id ||
              a.revision !== revision || this.selection !== live ||
              this.currentSelectionGeneration !== generation || a.transientEdit)
            throw Error("모양 적용 문서 또는 선택이 변경되었습니다.");
          for (const plan of plans) {
            type ApplyReply = {status:string;reason?:string};
            const reply = native.transfer
              ? a.call<ApplyReply>("oneditPrivateApplyTextFormatTransferV1", native.transfer, JSON.stringify(plan.mode), plan.request)
              : a.call<ApplyReply>("oneditPrivateApplyFormatSnapshotV1", plan.snapshot, plan.request);
            if (reply.status !== "applied" && reply.status !== "unchanged")
              throw Error(`복사한 모양을 적용할 수 없습니다 (${reply.reason ?? "unknown"}).`);
            unchanged &&= reply.status === "unchanged";
          }
          return unchanged ? s : a.resolveSelection(reference);
        }, () => unchanged, redoSelection, true);
        if (!unchanged) {
          this.selection = next;
          this.typing = {}; this.preferredX = undefined;
        }
        return true;
      }
      const chars = charTargets.filter(t => this.formatSamples("char", t).some(v => v.charShapeId !== character!.charShapeId));
      const paras = paraTargets.filter(t => a.paraProps(t.p).paraShapeId !== paragraph!.paraShapeId);
      for (const t of chars) if (typeof a.doc[t.p.kind === "body" ? "setCharShapeId" : "setCharShapeIdInCell"] !== "function") throw Error("기존 글자 모양 참조 적용 API 미지원");
      for (const t of paras) if (typeof a.doc[t.p.kind === "body" ? "setParaShapeId" : "setCellParaShapeId"] !== "function") throw Error("기존 문단 모양 참조 적용 API 미지원");
      if (!chars.length && !paras.length) return true;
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
      }, undefined, redoSelection);
      this.typing = {}; this.preferredX = undefined; return true;
    }
    if (command.type === "style-manage") {
      if (captured && JSON.stringify(captured.selection) !== JSON.stringify(this.selection))
        throw Error("스타일 관리 대상 선택이 변경되었습니다.");
      a.assertEditable(s.focus);
      const mutate = prepareStyleMutation(a, command.request);
      if (!mutate) return true;
      const reference = a.captureSelection(s);
      this.selection = this.history.transact("style-manage", s, () => {
        mutate();
        return a.resolveSelection(reference);
      });
      this.typing = {};
      return true;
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
        return true;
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
      return true;
    }
    return false;
  }
  private executePreparedPasteCommand(command: Command, s: Selection, a: RhwpAdapter, captured?: ExecutionCapture): boolean {
    const focus = s.focus;
    if (command.type === "paste" && !command.cellPasteMode && !command.nativeHancomRange && focus.kind === "cell" &&
        (s.kind === "caret" || s.kind === "cells" && s.phase !== 3 && !nested(s.focus) && this.cells(s).length === 1)) {
      const wire = this.clipboard.singleCellBlockWire(command.html ?? "", command.structured);
      if (wire) {
        a.assertEditable(focus);
        this.selection = this.history.transact("paste", s, () => ({
          kind: "caret", focus: s.kind === "cells"
            ? this.clipboard.overwriteCellContent(a, focus, wire)
            : this.clipboard.pasteCell(a, focus, command.text, "", wire),
        }));
        this.preferredX = undefined;
        this.typing = {};
        return true;
      }
    }
    if (command.type === "paste" && command.hancomMixedBody) {
      if (s.kind !== "caret" && s.kind !== "text")
        throw new PasteFormatUnavailable("한/글 본문 조각을 붙일 커서나 텍스트를 선택하세요.");
      const [from, to] = s.kind === "text" ? ordered(s.anchor, s.focus) : [s.focus, s.focus];
      if (from.kind !== "body" || to.kind !== "body" || !sameContainer(from, to))
        throw new PasteFormatUnavailable("한/글 본문 조각은 같은 구역의 일반 본문에 붙이세요.");
      a.validate(from);
      a.validate(to);
      for (let para = from.para; para <= to.para; para++) {
        const p = para === from.para ? from : { ...from, para, offset: 0 };
        a.assertEditable(p);
        if (a.hasBodyLayoutObject(p))
          throw new PasteFormatUnavailable("개체가 포함된 본문은 한/글 혼합 내용으로 바꿀 수 없습니다.");
      }
      a.assertTextOnly(from, to.para);
    }
    if (command.type === "paste" && command.cellPasteMode === "nested") {
      const target = nestedTablePastePosition(s);
      const wire = command.structured;
      if (!target || !wire) throw Error("표를 넣을 셀 하나를 선택하세요.");
      this.selection = this.history.transact("paste", s, () => ({
        kind: "caret", focus: this.clipboard.pasteHancomRange(a, target, target, wire, true),
      }));
      this.preferredX = undefined;
      this.typing = {};
      return true;
    }
    const grid = command.type === "paste" && s.focus.kind === "cell" &&
      (command.cellPasteMode ? command.structured :
        command.nativeHancomRange && s.kind === "cells" ? command.structured :
        !command.nativeHancomRange && this.clipboard.tableGridWire(command.html ?? "", command.structured));
    if (grid && (s.kind === "caret" || s.kind === "cells" || s.kind === "table")) {
      const selected = this.cells(s);
      const cells = s.kind === "table" || s.kind === "cells" && (s.phase === 3 || selected.length > 1)
        ? selected.map(c => c.cellIdx) : [];
      let boundary: [number,number,number,number] | null = null;
      if (s.kind === "cells" && cells.length && s.phase !== 3) {
        const geometry = a.cells(s.focus);
        const first = geometry.find(c => c.cellIdx === s.anchor.cell);
        const last = geometry.find(c => c.cellIdx === s.focus.cell);
        if (!first || !last) throw Error("붙여넣기 선택 경계를 확인할 수 없습니다.");
        boundary = [Math.min(first.row, last.row), Math.min(first.col, last.col),
          Math.max(first.row + first.rowSpan, last.row + last.rowSpan),
          Math.max(first.col + first.colSpan, last.col + last.colSpan)];
      }
      const target = s.kind === "table" && selected.length ? {...s.focus, cell:selected[0].cellIdx} : s.focus;
      if (target.kind !== "cell") throw Error("표에서 붙여넣을 셀을 선택하세요.");
      this.selection = this.history.transact("paste", s, () => ({
        kind: "caret", focus: this.clipboard.pasteGrid(a, target, cells, boundary, grid,
          command.type === "paste" && command.cellPasteMode !== "nested" ? command.cellPasteMode : undefined),
      }));
      this.preferredX = undefined;
      this.typing = {};
      return true;
    }
    if (command.type === "paste" && command.nativeHancomRange && command.structured &&
        (s.focus.kind === "cell" || s.kind === "text" && s.anchor.para !== s.focus.para)) {
      if (s.kind !== "caret" && s.kind !== "text")
        throw Error("같은 표 셀 또는 같은 본문 구역의 텍스트를 선택하세요.");
      const [from, to] = s.kind === "text" ? ordered(s.anchor, s.focus) : [s.focus, s.focus];
      if (!sameContainer(from, to)) throw Error("서로 다른 편집 영역에 붙여넣을 수 없습니다.");
      a.assertEditable(from);
      a.assertEditable(to);
      a.assertTextOnly(from, paraIndex(to));
      const wire = command.structured;
      this.selection = this.history.transact("paste", s, () => ({
        kind: "caret", focus: this.clipboard.pasteHancomRange(a, from, to, wire),
      }));
      this.preferredX = undefined;
      this.typing = {};
      return true;
    }
    if (command.type === "paste" && command.markdown) {
      this.selection = pasteClipboardMarkdown(this, s, command.markdown);
      this.preferredX = undefined;
      this.typing = {};
      return true;
    }
    if (
      command.type === "paste" &&
      !command.nativeHancomRange && this.clipboard.isNested(command.html ?? "", command.structured)
    ) {
      if (s.kind !== "caret")
        throw new PasteFormatUnavailable(
          "NOT_SUPPORTED: 이 형식은 선택 대체 없이 커서 위치에 붙일 수 있습니다.",
        );
      a.assertEditable(s.focus);
      const { html = "", structured } = command;
      this.selection = this.history.transact("paste", s, () => ({
        kind: "caret",
        focus: this.clipboard.pasteNested(a, s.focus, html, structured),
      }));
      this.preferredX = undefined;
      this.typing = {};
      return true;
    }
    if (command.type === "paste" && s.focus.kind === "cell" &&
        (command.structured || this.clipboard.recognizes(command.html ?? ""))) {
      if (s.kind !== "caret" && s.kind !== "text" && s.kind !== "cells")
        throw new PasteFormatUnavailable("셀 안의 커서 또는 붙여넣을 글자나 셀을 선택하세요.");
      const [from, to] = s.kind === "text" ? ordered(s.anchor, s.focus) : [s.focus, undefined];
      const firstCell = s.kind === "cells" ? this.cells(s)[0] : undefined;
      const destination = firstCell ? { ...s.focus, cell: firstCell.cellIdx, cellPara: 0, offset: 0 } : from;
      a.assertEditable(destination);
      const { text, html = "", structured } = command;
      this.selection = this.history.transact("paste", s, () => {
        if (s.kind === "cells") this.clear(s);
        return {
          kind: "caret",
          focus: this.clipboard.pasteCell(a, destination, text, html, structured, {
            replaceEnd: to, textOnly: s.kind === "cells",
          }),
        };
      });
      this.preferredX = undefined;
      this.typing = {};
      return true;
    }
    if (
      command.type === "paste" &&
      s.focus.kind === "cell" &&
      (command.structured ||
        this.clipboard.recognizes(command.html ?? "") ||
        /<table[\s>]/i.test(command.html ?? ""))
    )
      throw new PasteFormatUnavailable(
        "NOT_SUPPORTED: D Studio의 셀 구조화 붙여넣기 연결은 미지원입니다. 텍스트 붙여넣기는 지원합니다.",
      );
    if (command.type === "paste" && !command.structured) {
      const picture = command.mixedPicture;
      if (picture && s.focus.kind !== "body")
        throw new PasteFormatUnavailable("본문과 그림이 포함된 한/글 내용은 일반 본문에 붙이세요.");
      let frame: number | undefined;
      const placements: (HtmlTablePlacement | undefined)[] = [];
      const html = externalCoreHTML(command.html ?? "", command.text, picture, picture ? a.doc.getDpi() : undefined,
        () => frame ??= htmlTableFrame(a, s.focus), placements);
      if (html) {
        const hancom = hasHancomClipboardMetadata(command.html ?? "");
        const containsTable = /<table[\s>]/i.test(html);
        // A click with sub-character pointer motion can leave a text range
        // whose validated endpoints are identical. It replaces no content and
        // owns the same exact insertion point as a caret. Keep the original
        // selection for History/Undo; nonempty ranges keep their refusal.
        const insertionOnly = s.kind === "caret" ||
          s.kind === "text" && samePosition(s.anchor, s.focus);
        const range = s.kind === "text" && !insertionOnly ? ordered(s.anchor, s.focus) : undefined;
        const cellInline = s.focus.kind === "cell" && !hancom
          ? /^\s*<p\b[^<>]*>([\s\S]*)<\/p>\s*$/i.exec(html)?.[1] : undefined;
        const plainCellOwner = !!cellInline &&
          !/<\/?(?:p|pre|div|ol|ul|li|blockquote|br|h[1-6]|img|table)\b/i.test(cellInline) &&
          (insertionOnly || !!range && sameContainer(range[0], range[1]) && paraIndex(range[0]) === paraIndex(range[1]));
        if (s.focus.kind === "cell" && !containsTable &&
            (insertionOnly && s.focus.offset === a.length(s.focus) ||
              hancom && !nested(s.focus) && (insertionOnly || range) ||
              plainCellOwner)) {
          // The existing path-aware HTML importer owns whitespace and definitions.
          const p = range?.[0] ?? s.focus;
          a.assertEditable(p); a.assertTextOnly(p, range && paraIndex(range[1]));
          this.selection = this.history.transact("paste", s, () => {
            if (range) a.remove(range[0], range[1]);
            // The cell importer joins the first HTML paragraph to the host and
            // retains the host shape. With no surviving prefix, Hancom instead
            // gives ownership to the first source paragraph. Import it as a
            // separate paragraph so its remapped definition is available here.
            const useSourceShape = hancom && p.kind === "cell" && !nested(p) && p.offset === 0;
            const r = a.call("pasteHtmlInCellByPath", p.sec, p.para, a.path(p), a.textOffset(p),
              useSourceShape ? "<p></p>" + html : html);
            if (!Number.isSafeInteger(r.cellParaIdx) || !Number.isSafeInteger(r.charOffset))
              throw Error("외부 HTML 셀 붙여넣기 커서 결과를 확인할 수 없습니다.");
            const next = { ...p, cellPara: r.cellParaIdx, offset: 0 };
            if (useSourceShape) {
              const first = { ...p, cellPara: p.cellPara + 1 };
              if (next.cellPara < first.cellPara || a.length(p) !== 0)
                throw Error("붙여넣은 첫 셀 문단의 시작 위치를 확인할 수 없습니다.");
              const shape = a.paraProps(first).paraShapeId;
              if (!Number.isSafeInteger(shape)) throw Error("붙여넣은 셀 문단 모양을 확인할 수 없습니다.");
              a.remove(p, first);
              a.call("setCellParaShapeId", p.sec, p.para, p.control, p.cell, p.cellPara, shape);
              next.cellPara--;
            }
            next.offset = a.logical(next, r.charOffset);
            a.validate(next); a.exportChecked();
            return { kind: "caret", focus: next };
          });
          this.typing = {}; this.preferredX = undefined;
          return true;
        }
        // Sanitize HTML and validate every ordinary body owner before mutation.
        // Only the outer History transaction may delete and insert this range.
        if (range) {
          // Imported tables may replace a Hancom paste's plain-text range.
          // Selections containing existing objects remain outside this path.
          if (containsTable && !hancom)
            throw new PasteFormatUnavailable("NOT_SUPPORTED: 표가 포함된 외부 HTML의 선택 대체는 별도 지원 범위입니다.");
          const [from,to]=range;
          if(from.kind!=="body"||to.kind!=="body"||from.sec!==to.sec)
            throw new PasteFormatUnavailable("NOT_SUPPORTED: 외부 HTML 선택 대체는 같은 구역의 일반 본문에서 지원합니다.");
          a.validate(from);a.validate(to);a.assertTextOnly(from,to.para);
          for(let para=from.para;para<=to.para;para++){
            const p={...from,para,offset:para===from.para?from.offset:0};a.assertEditable(p);
            if(a.hasBodyLayoutObject(p))throw new PasteFormatUnavailable("NOT_SUPPORTED: 개체가 포함된 본문 선택의 외부 HTML 대체는 지원하지 않습니다.");
          }
        } else {
          if (!insertionOnly || s.focus.kind !== "body" || a.hasBodyLayoutObject(s.focus))
            throw new PasteFormatUnavailable("NOT_SUPPORTED: 외부 HTML 서식은 개체 없는 일반 본문 커서 또는 본문 선택에 붙여넣으세요.");
          a.validate(s.focus);
          if (s.focus.offset !== a.length(s.focus)) {
            // Existing Core pasteHtml splits the text-only host at this exact
            // scalar boundary and merges its preserved suffix into the final
            // imported paragraph. No preliminary deletion or caret relocation.
            // The native table importer keeps both sides of an ordinary text
            // paragraph as separate owners when inserting a Hancom table.
            if (containsTable && !hancom)
              throw new PasteFormatUnavailable("NOT_SUPPORTED: 표가 포함된 외부 HTML은 문단 끝 커서에 붙여넣으세요.");
            a.assertTextOnly(s.focus);
          }
        }
        const target = range?.[0] ?? s.focus;
        const pristine = s.kind === "caret" && target.kind === "body" && target.sec === 0 && target.para === 0 &&
          target.offset === 0 && wasCreatedBlank(a.doc) && a.revision === 0 &&
          !this.history.undoStack.length && !this.history.redoStack.length && a.length(target) === 0 &&
          a.doc.getSectionCount() === 1 && a.doc.getParagraphCount(0) === 1;
        const nativeModel = hancom && !picture && !containsTable && target.kind === "body" &&
          (pristine || /[\r\n]$/.test(command.text)) && typeof a.doc.pasteHwpJson === "function"
          ? hancomTextDocumentModel(command.html ?? "", command.text)
          : undefined;
        const terminalBreak = nativeModel?.bodyOnly && nativeModel.paragraphs.at(-1) === "";
        if (nativeModel && target.kind === "body" && (pristine || terminalBreak)) {
          a.assertEditable(target);
          this.selection = this.history.transact("paste", s, () => {
            if (nativeModel.bodyOnly) {
              const source = siblingDocument(a.doc);
              try {
                const imported = JSON.parse(source.pasteHwpJson(0, 0, 0, nativeModel.wire));
                const paragraphs = nativeModel.paragraphs;
                if (!imported.ok || source.getSectionCount() !== 1 || source.getParagraphCount(0) !== paragraphs.length)
                  throw Error("한/글 문단의 복사 범위를 확인할 수 없습니다.");
                // The empty endpoint after a selected paragraph mark belongs
                // to the receiver, including its paragraph and typing style.
                const last = paragraphs.length - (terminalBreak ? 2 : 1);
                const fragment = source.captureBodyClipboard(0, 0, 0, last, source.getLogicalLength(0, last));
                try {
                  if (range) a.remove(range[0], range[1]);
                  const count = a.doc.getParagraphCount(target.sec);
                  if (terminalBreak) a.split(target);
                  const prefix = a.text(target);
                  const method = prefix ? "pasteCapturedBodyRetainingOwner" : "pasteCapturedBody";
                  const result = a.call(method, fragment, target.sec, target.para, target.offset);
                  const end = { ...target, para: result.paraIdx, offset: result.bodyLogicalOffset };
                  if (end.para !== target.para + last || end.offset !== a.length(end) ||
                      a.doc.getParagraphCount(target.sec) !== count + paragraphs.length - 1 ||
                      paragraphs.slice(0, last + 1).some((text, index) =>
                        normalizeHancomClipboardText(a.text({ ...target, para: target.para + index })) !==
                        normalizeHancomClipboardText((index === 0 ? prefix : "") + text)))
                    throw Error("붙여넣은 문단과 클립보드 내용이 일치하지 않습니다.");
                  const next = terminalBreak ? { ...end, para: end.para + 1, offset: 0 } : end;
                  a.validate(next);
                  a.exportChecked();
                  return { kind: "caret", focus: next };
                } finally { fragment.free(); }
              } finally { source.free(); }
            }
            const r = a.call("pasteHwpJson", 0, 0, 0, nativeModel.wire);
            if (r.ok !== true || r.paraIdx !== nativeModel.paragraphs.length - 1 ||
                !Number.isSafeInteger(r.charOffset) || a.doc.getSectionCount() !== 1 ||
                a.doc.getParagraphCount(0) !== nativeModel.paragraphs.length ||
                nativeModel.paragraphs.some((expected, para) =>
                  normalizeHancomClipboardText(a.text({ ...target, para })) !== normalizeHancomClipboardText(expected)))
              throw Error("붙여넣은 한/글 본문과 클립보드 내용이 일치하지 않습니다.");
            const next = { ...target, para: r.paraIdx };
            next.offset = a.logical(next, r.charOffset);
            if (next.offset !== a.length(next))
              throw Error("붙여넣은 한/글 문서 끝의 커서 위치를 확인할 수 없습니다.");
            a.validate(next);
            a.exportChecked();
            return { kind: "caret", focus: next };
          });
          this.typing = {};
          this.preferredX = undefined;
          return true;
        }
        a.assertEditable(s.focus);
        this.selection = this.history.transact("paste", s, () => {
          const p = range ? copy(range[0]) : s.focus;
          if(range)a.remove(range[0],range[1]);
          // At the start of a Hancom paragraph the incoming first paragraph
          // owns the format. Keep the original text and runs as a suffix
          // while Core imports the source paragraph shapes into the document.
          const separateSuffix = hancom && !containsTable && !picture &&
            p.offset === 0 && a.length(p) > 0;
          if (separateSuffix) a.split(p);
          const r = a.call("pasteHtml", p.sec, p.para, a.textOffset(p), html);
          if (!Number.isSafeInteger(r.paraIdx) || !Number.isSafeInteger(r.charOffset))
            throw Error("외부 HTML 붙여넣기 커서 결과를 확인할 수 없습니다.");
          let trailingTable: number | undefined;
          if (placements.some(Boolean)) {
            let sectionStart = 0;
            for (let sec=0; sec<p.sec; sec++) sectionStart += a.doc.getParagraphCount(sec);
            const tables = a.call<{list:number;para:number;ctrlId:string;controlIndex:number}[]>("getControls")
              .filter(c => c.list===0 && c.ctrlId==="tbl" && c.para>=sectionStart+p.para && c.para<=sectionStart+r.paraIdx)
              .sort((x,y) => x.para-y.para || x.controlIndex-y.controlIndex);
            const spacingByTable = new Map(command.responseSpacing?.map(entry => [entry.tableIndex, entry]));
            if (tables.length===placements.length) tables.forEach((c,i) => {
              const placement=placements[i], host={...p, para:c.para-sectionStart, offset:0};
              if (!placement || a.call("getTableProperties",host.sec,host.para,c.controlIndex).tableWidth!==placement.width) return;
              if (!placeHtmlTable(a,host,c.controlIndex,placement.repeatHeader)) return;
              if (host.para===r.paraIdx) trailingTable=c.controlIndex;
              const spacing = spacingByTable.get(i);
              if (spacing) {
                const props = toCoreParagraph({spacingBefore:spacing.beforePt});
                a.paragraph(host, props);
                for (const [index, text] of spacing.following.entries()) {
                  const next = {...host, para:host.para + index + 1};
                  if (next.para > r.paraIdx || a.text(next) !== text || a.inline(next).length) break;
                  a.paragraph(next, props);
                }
              }
            });
          }
          if (picture) {
            const imported = pictureCatalog(a).filter(entry =>
              entry.sec === p.sec && entry.para >= p.para && entry.para <= r.paraIdx);
            const entry = imported[0];
            if (imported.length !== 1 || !entry.props.treatAsChar ||
                Math.abs(entry.props.width - picture.width) > 1 || Math.abs(entry.props.height - picture.height) > 1)
              throw Error("붙여넣은 한/글 그림의 위치 또는 크기를 확인할 수 없습니다.");
            const bytes = a.doc.getControlImageData(entry.sec, entry.para, "[]", entry.control);
            if (bytes.length !== picture.file.bytes.length || !bytes.every((value, i) => value === picture.file.bytes[i]))
              throw Error("붙여넣은 한/글 그림의 원본이 일치하지 않습니다.");
          }
          const next = { ...p, para: r.paraIdx, offset: 0 };
          next.offset = a.logical(next, r.charOffset);
          if (separateSuffix) {
            if (next.offset !== a.length(next)) throw Error("붙여넣은 문단의 끝을 확인할 수 없습니다.");
            a.remove(next, { ...next, para: next.para + 1, offset: 0 });
          }
          a.validate(next); a.exportChecked();
          return { kind: "caret", focus: next, ...(trailingTable!==undefined ? {afterBodyTable:trailingTable} : {}) };
        });
        this.typing = {}; this.preferredX = undefined;
        return true;
      }
    }
    if (command.type === "paste" && !command.structured && externalTextFormat(command.html ?? "", command.text)) {
      if(s.kind==="text"&&s.anchor.kind==="body"&&s.focus.kind==="body"&&s.anchor.sec===s.focus.sec){
        const [from,to]=ordered(s.anchor,s.focus);a.validate(from);a.validate(to);a.assertTextOnly(from,to.para);
        for(let para=from.para;para<=to.para;para++){const p={...from,para,offset:para===from.para?from.offset:0};a.assertEditable(p);if(a.hasBodyLayoutObject(p))throw new PasteFormatUnavailable("NOT_SUPPORTED: 개체가 포함된 선택의 외부 부분 서식 대체는 지원하지 않습니다.");}
      }else{
        if (s.kind !== "caret" || s.focus.kind !== "body" || s.focus.offset !== a.length(s.focus))
          throw new PasteFormatUnavailable("NOT_SUPPORTED: 외부 부분 텍스트는 일반 본문 선택 또는 문단 끝에서 붙여넣으세요.");
        a.assertTextOnly(s.focus);
      }
    }
    return false;
  }
  private executeRelativeFormattingCommand(command: Command, s: Selection, a: RhwpAdapter, captured?: ExecutionCapture): boolean {
    if(command.type==='list-level'||command.type==='line-spacing-step') {
      if(captured&&JSON.stringify(captured.selection)!==JSON.stringify(this.selection))throw Error('서식 증감 선택이 변경되었습니다.');
      const plan=this.paragraphStepPlan(command.type,command.direction,s);
      if(!plan.length)return true;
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
      });
      if (plan.some(t => 'styleId' in t)) this.typing = {};
      this.preferredX = undefined;
      return true;
    }
    if (command.type === "paragraph-relative") {
      const plan = this.paragraphAdjustmentPlan(command.change, s);
      if (!plan.length) return true;
      const reference = a.captureSelection(s);
      this.selection = this.history.transact("paragraph-relative", s, () => {
        for (const t of plan) {
          a.paragraph(t.p, t.props);
          if (paragraphAdjustmentRaw(a, t.p)[t.key] !== t.expected)
            throw Error("Core 문단 여백 재조회가 요청과 일치하지 않습니다.");
        }
        return a.resolveSelection(reference);
      });
      this.preferredX = undefined;
      return true;
    }
    if (command.type === "char-relative") {
      const change = command.change;
      if (s.kind === "caret") {
        const typing = relativeTyping(a.charProps(s.focus), this.typing, change);
        if (a.hasEmptyParagraphMark(s.focus))
          this.executeDirectFormatCommand({type:"char", props:{[change.metric]:typing[change.metric]}}, s, a);
        this.typing = typing;
        return true;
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
      if (!plan.length) return true;
      const reference = a.captureSelection(s);
      this.selection = this.history.transact("char-relative", s, () => {
        for (const t of plan) a.format(t.p, t.end, t.props);
        return a.resolveSelection(reference);
      });
      this.preferredX = undefined;
      return true;
    }
    if (command.type === "numbering-restart") {
      validateNumberRestart(command.change);
      const reason = numberRestartReason(this);
      if (reason) throw Error(reason);
      const { mode, start = 1 } = command.change, before = a.paraProps(s.focus);
      if (mode === 2 && before.numberingRestartMode === 2 && before.numberingStartNum === start) return true;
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
      }, () => unchanged);
      this.preferredX = undefined;
      return true;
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
      if (!plans.length) return true;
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
      return true;
    }
    return false;
  }
  private prepareTypingCommand(command: Command, s: Selection, a: RhwpAdapter): Command | undefined {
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
  private executeDirectFormatCommand(command: Command, s: Selection, a: RhwpAdapter, captured?: ExecutionCapture): boolean {
    if (
      command.type === "char" ||
      command.type === "paragraph" ||
      command.type === "cell"
    ) {
      const kind = command.type;
      if (kind === "paragraph" && captured?.paragraphTargets) {
        const expected = captured.paragraphTargets.map(
          (t) => a.resolveParagraph(t).targetId,
        );
        const current = this.formatTargets(kind, s)
          .filter((t) => nested(t.p))
          .map((t) => a.captureParagraph(t.p).targetId);
        if (JSON.stringify(expected) !== JSON.stringify(current))
          throw Error("대화상자 대상 문단 범위가 변경되었습니다.");
      }
      if (command.type === "cell" && command.cellScope) {
        const p = s.focus;
        const isBorder = (key: string) => key === "background" || cellPhysicalBorderKey.test(key);
        if (p.kind !== "cell" || command.borders || command.cellScope === "block" && s.kind !== "cells")
          throw Error("셀 테두리·배경의 적용 범위를 확인하세요.");
        const selected = s.kind === "cells" || s.kind === "table" ? this.cells(s).map(cell => cell.cellIdx) : [p.cell];
        const block = command.cellScope === "block";
        if (block && Object.keys(command.props).some(key => !isBorder(key) || key.startsWith("borderInside")))
          throw Error("하나의 셀처럼 적용에서는 바깥쪽 테두리와 단색 배경을 변경할 수 있습니다.");
        const borderProps = Object.fromEntries(Object.entries(command.props).filter(([key]) => isBorder(key)));
        const layoutProps = Object.entries(command.props).filter(([key]) => !isBorder(key));
        const layout = command.cellScope === "physical" && layoutProps.length
          ? this.formatPlan("cell", Object.fromEntries(layoutProps), s) : [];
        const grid = a.cells(p);
        const apply = block ? undefined : prepareCellBlockEdit(a, p, grid, selected, borderProps);
        const applyZone = block ? prepareCellZoneEdit(a, p, grid, selected, command.props) : undefined;
        if (apply || applyZone || layout.length) {
          const reference = a.captureSelection(s);
          this.selection = this.history.transact(kind, s, () => {
            apply?.();
            applyZone?.();
            for (const target of layout) {
              a.cellFormat(target.p, target.props);
              const observed = a.cellProps(target.p);
              if (cellLayoutKeys.some(key => key in target.props && observed[key] !== target.props[key]))
                throw Error("셀 안 여백·세로 정렬 재조회가 요청과 일치하지 않습니다.");
            }
            return a.resolveSelection(reference);
          });
          this.preferredX = undefined;
        }
        return true;
      }
      const plan = this.formatPlan(kind, command.props, s, command.type === "cell" ? command.borders : undefined);
      if (!plan.length) return true;
      if (kind === "paragraph" && s.kind === "table") {
        for (const target of plan)
          if (target.p.kind === "body") a.assertEditable(target.p);
      }
      const selectionReference = a.captureSelection(s);
      // Snapshots cover the entire multi-target command. Shared-edge changes outside
      // the selection are rejected rather than silently widening the user's target.
      const selected = new Set(
        this.formatTargets(kind, s).map((t) =>
          t.p.kind === "cell" ? t.p.cell : -1,
        ),
      );
      const grid = kind === "cell" && s.focus.kind === "cell" ? a.cells(s.focus) : [];
      const outside = grid.filter(c => !selected.has(c.cellIdx)).map(c => {
        const p = { ...s.focus, cell: c.cellIdx } as Position;
        return { p, props: a.cellProps(p) };
      });
      // Hancom's uninterrupted character Border/Fill trace keeps the forward
      // single-body-paragraph block on apply/Undo, then restores its start
      // caret on Redo. Scope this to an actual Border/Fill delta; ordinary
      // character edits, reverse/cell/multi-paragraph selections stay intact.
      const characterBorderRedo: Selection | undefined = kind === "char" &&
        plan.some(t => Object.keys(t.props).some(key => key === "characterBackground" || /^charBorder(Left|Right|Top|Bottom)\./.test(key))) &&
        s.kind === "text" && s.anchor.kind === "body" && s.focus.kind === "body" &&
        s.anchor.sec === s.focus.sec && s.anchor.para === s.focus.para &&
        s.anchor.offset < s.focus.offset
        ? { kind: "caret", focus: copy(s.anchor) } : undefined;
      this.selection = this.history.transact(kind, s, () => {
        for (const t of plan) {
          if (kind === "char") a.format(t.p, t.end, t.props);
          else if (kind === "paragraph") {
            const props = plan.length === 1 && t.p.kind === "body" && t.props.spacingBefore === 0
              ? { ...t.props, _oneditSingleParagraphBeforeSpace: true } : t.props;
            a.paragraph(t.p, props, t.paragraphTarget);
          }
          else a.cellFormat(t.p, t.props);
          if (kind === "cell") {
            const observed = a.cellProps(t.p);
            if (cellLayoutKeys.some(k => k in t.props && observed[k] !== t.props[k])) throw Error("셀 안 여백·세로 정렬 재조회가 요청과 일치하지 않습니다.");
          }
        }
        for (const t of outside)
          if (JSON.stringify(a.cellProps(t.p)) !== JSON.stringify(t.props))
            throw Error(
              "셀별 테두리 변경이 선택 밖의 공유선을 바꾸므로 적용을 취소했습니다. 범위의 바깥선을 바꾸려면 ‘하나의 셀처럼’을 사용하세요.",
            );
        return a.resolveSelection(selectionReference);
      }, undefined, characterBorderRedo);
      this.preferredX = undefined;
      return true;
    }
    return false;
  }
  private transactDefaultCommand(command: Command, s: Selection, a: RhwpAdapter, captured?: ExecutionCapture, mergedResize?:MergedGridResizePlan, initialSelection: Selection = s): void {
    if(mergedResize){
      this.selection=this.history.transact('resize',captured?.resizeSelectionBefore??s,()=>{mergedResize.apply();return copy(s);},()=>a.withViewQueries(()=>mergedResize.unchanged()),
        captured?.resizeSelectionBefore?.kind==='caret'?captured.resizeSelectionBefore:undefined);
      this.preferredX=undefined;return;
    }
    // Core can report success at a content floor without resizing any cell.
    // Inspect exact stored HU dimensions, never rounded layout boxes or the
    // requested delta. If no cell changed size, History restores the WHOLE
    // before snapshot: even incidental Core changes must not survive a no-op.
    // A real resize uses the same atomic snapshot contract as other edits.
    // Full loss/reopen/semantic validation remains in exportChecked at save;
    // serializing/reopening the entire document twice is not a no-op query.
    const resizeDimensions = () => {
      const p = s.focus;
      if (p.kind !== "cell") throw Error("크기 변경 대상 셀이 없습니다.");
      const grid = a.readLayout("getTableDimensions", p.sec, p.para, p.control);
      if (!Number.isSafeInteger(grid.cellCount) || grid.cellCount <= 0)
        throw Error("크기 변경 대상 표 구성을 확인할 수 없습니다.");
      const sizes = Array.from({ length: grid.cellCount }, (_, cell) => {
        const { width, height } = a.call("getCellProperties", p.sec, p.para, p.control, cell);
        if (![width, height].every(v => Number.isSafeInteger(v) && v >= 0))
          throw Error("크기 변경 셀 치수를 확인할 수 없습니다.");
        return [width, height];
      });
      return { rows: grid.rowCount, cols: grid.colCount, sizes };
    };
    const resizeBefore = command.type === "resize" ? resizeDimensions() : undefined;
    const heightFrame=command.type==='resize'&&!command.redistribute&&command.height!==0&&s.focus.kind==='cell'&&resizeBefore
      ? resizeTableFrame(a,s.focus,resizeBefore):undefined;
    const heightBases=heightFrame?new Map([...heightFrame.cells].map(([cell,f])=>[cell,f.hu])):
      command.type==='resize'&&!command.redistribute&&command.height!==0&&s.focus.kind==='cell'
        ? resizeHeightBases(a,s.focus,this.resizeCells(command,s).map(c=>c.cellIdx)):undefined;
    const multipleHeightRows=command.type==='resize'&&!command.redistribute&&command.height!==0&&
      new Set(this.resizeCells(command,s).map(c=>c.row)).size>1;
    const proportionalHeightRow=!!(heightFrame?.surplus&&command.type==='resize'&&command.width===0&&
      !multipleHeightRows&&s.focus.kind==='cell'&&coreRuntimeHasCapability(a.doc,'proportional-float-height')&&
      (()=>{
        const props=a.call('getTableProperties',s.focus.sec,s.focus.para,s.focus.control);
        return props.treatAsChar===false&&props.allowOverlap===false&&props.textWrap==='TopAndBottom'&&
          props.vertRelTo==='Para'&&props.cellSpacing===0&&!props.hasCaption;
      })());
    // The pinned inverse authenticates complete ordinary compressed rows in
    // Core. Its selected cellSz is an inverse, NOT the requested display HU.
    // Keep exact non-target declarations and the existing whole-frame target
    // validator; split/merged/whole-table or unauthenticated frames stay guarded.
    // A native re-save can already close common.height over content minima.
    // Authenticate that exact whole-frame envelope and the selected declarations;
    // surplus alone does not prove compression. The pinned Core still verifies
    // its own source-line/content inverse and every forward target frame.
    const closedHeightRows=!!(heightFrame&&resizeBefore&&command.type==='resize'&&
      heightFrame.surplus&&heightFrame.source===[...heightFrame.rows.values()].reduce((n,r)=>n+r.hu,0)&&
      this.resizeCells(command,s).every(c=>heightFrame.cells.get(c.cellIdx)?.hu===resizeBefore.sizes[c.cellIdx][1]));
    // An approved explicit envelope can contain fractional content-owned rows:
    // sum(round(row HU)) is not its persisted round(sum(raw row HU)). Admit
    // only the authenticated full plain grid, anchored selected declarations
    // and exact integer outer envelope. Core still proves its stored-source
    // policy/full forward vector; a failed proof rolls back this transaction.
    const quantizedHeightRows=!!(heightFrame&&resizeBefore&&command.type==='resize'&&
      a.quantizedHeightCandidateIdentified&&heightFrame.surplus&&
      heightFrame.source===Math.round([...heightFrame.rows.values()].reduce((n,r)=>n+r.height,0)*heightFrame.units)&&
      this.resizeCells(command,s).every(c=>heightFrame.cells.get(c.cellIdx)?.hu===resizeBefore.sizes[c.cellIdx][1])&&
      [...heightFrame.cells].every(([cell,f])=>f.hu>=resizeBefore.sizes[cell][1]));
    // The fixed content-minima runtime authenticates the intact source-line
    // ladder internally even when common predates the actual row floors. Only
    // an exact ordinary grid with anchored selected declarations can use it;
    // the existing post-command full-vector/envelope/rollback proof still runs.
    const naturalHeightRows=!!(heightFrame&&resizeBefore&&command.type==='resize'&&
      a.naturalHeightCandidateIdentified&&
      this.resizeCells(command,s).every(c=>heightFrame.cells.get(c.cellIdx)?.hu===resizeBefore.sizes[c.cellIdx][1])&&
      [...heightFrame.cells].every(([cell,f])=>f.hu>=resizeBefore.sizes[cell][1]));
    // Complete-table admission is separate from partial-row inverse policy.
    // Authenticate this one runtime, every unique ordinary-grid cell, the
    // existing persisted physical envelope and declared minima before calling
    // Core. Its source-line/content/forward guards remain the final proof.
    const wholeHeightRows=!!(multipleHeightRows&&heightFrame&&resizeBefore&&
      command.type==='resize'&&!command.redistribute&&command.width===0&&
      a.wholeHeightCandidateIdentified&&
      new Set(this.resizeCells(command,s).map(c=>c.cellIdx)).size===heightFrame.cells.size&&
      this.resizeCells(command,s).every(c=>heightFrame.cells.has(c.cellIdx))&&
      heightFrame.source===Math.round([...heightFrame.rows.values()].reduce((sum,r)=>sum+r.height,0)*heightFrame.units)&&
      [...heightFrame.cells].every(([cell,f])=>f.hu>=resizeBefore.sizes[cell][1]));
    // Width reflow persists the complete content-owned envelope while keeping
    // authored cell minima. Selected row minima therefore need not equal the
    // visible HU. The fixed Core already certifies this proper-row inverse and
    // all unselected rows; require the same exact full-grid source envelope.
    // Post-command full-frame/request/non-target guards still run unchanged.
    const contentOwnedHeightRows=!!(multipleHeightRows&&heightFrame&&resizeBefore&&
      command.type==='resize'&&!command.redistribute&&command.width===0&&
      a.wholeHeightCandidateIdentified&&
      heightFrame.source===Math.round([...heightFrame.rows.values()].reduce((sum,r)=>sum+r.height,0)*heightFrame.units)&&
      [...heightFrame.cells].every(([cell,f])=>f.hu>=resizeBefore.sizes[cell][1]));
    const inverseHeightRows=!!(multipleHeightRows&&heightFrame&&resizeBefore&&
      a.heightCandidateIdentified&&(!heightFrame.surplus||closedHeightRows||quantizedHeightRows||naturalHeightRows||contentOwnedHeightRows)&&command.type==='resize'&&command.width===0&&
      new Set(this.resizeCells(command,s).map(c=>c.row)).size<heightFrame.rows.size&&
      [...heightFrame.cells].some(([cell,f])=>f.hu!==resizeBefore.sizes[cell][1]));
    const certifiedHeightRows=inverseHeightRows||wholeHeightRows;
    if(multipleHeightRows&&!certifiedHeightRows&&(!heightFrame||!resizeBefore||
      [...heightFrame.cells].some(([cell,f])=>f.hu!==resizeBefore.sizes[cell][1])))
      throw new UnsupportedTableOperation('resize-multirow-frame','여러 행의 표시·저장 높이가 달라 동시 높이 조절을 보류합니다.');
    const wholeWidthBefore=command.type==='resize'&&command.trackBoundary&&!command.redistribute&&s.focus.kind==='cell'
      ? a.call('getTableProperties',s.focus.sec,s.focus.para,s.focus.control).tableWidth as number:undefined;
    // Statistics are advisory; a failed observation must never stop a valid edit.
    let countDelta: ReturnType<typeof prepareCharacterDelta>;
    try { if (!a.transientEdit) countDelta = prepareCharacterDelta(a, command, s); } catch { /* Recount on the idle path. */ }
    let undoSelection = captured?.resizeSelectionBefore ?? initialSelection;
    let redoSelection: Selection | undefined = captured?.resizeSelectionBefore?.kind === "caret"
      ? captured.resizeSelectionBefore : undefined;
    if (command.type === "clear-cells" && s.kind === "cells") {
      // Applying and undoing a clear preserve the block. Redo returns to the
      // focused cell's first paragraph, including after clearing a multi-paragraph cell.
      redoSelection = { kind: "caret", focus: { ...s.focus, cellPara: 0, offset: 0 } };
    }
    if (command.type === "insert" && command.typedReplacement && s.kind === "text" &&
        s.anchor.kind === "body" && s.focus.kind === "body" && !samePosition(s.anchor, s.focus)) {
      // Undo after typing over body text restores a caret at the ordered end.
      undoSelection = { kind: "caret", focus: ordered(s.anchor, s.focus)[1] };
    }
    if (command.type === "table-edit" && s.focus.kind === "cell" &&
        (s.kind === "caret" || s.kind === "cells" && s.phase === 1)) {
      const restoreTableHistory = nested(s.focus)
        ? command.operation.endsWith("-add")
        : command.count !== undefined || command.fromTableTab || command.fromTableKey;
      if (restoreTableHistory && (!nested(s.focus) && command.count !== undefined ||
          a.cells(s.focus).every(cell => cell.rowSpan === 1 && cell.colSpan === 1))) {
        undoSelection = { kind: "caret", focus: { ...s.focus, cellPara: 0, offset: 0 } };
        if (command.operation.endsWith("-add")) {
          redoSelection = { kind: "table", focus: { ...s.focus, cell: 0, cellPara: 0, offset: 0 } };
        }
      }
    }
    this.selection = this.history.transact(command.type, undoSelection, () => {
      const finishBorders = command.type === "table-edit" && (command.operation === "row-add" || command.operation === "col-add") &&
        s.focus.kind === "cell" && !nested(s.focus)
        ? this.prepareInsertedTrackBorders(s.focus, s.kind === "cells" ? this.cells(s)[0]?.cellIdx : s.focus.cell, command.operation, command.count ?? 1, command.after ?? true) : undefined;
      const result = this.apply(command, s);
      finishBorders?.();
      return result;
    },
      resizeBefore ? () => {
        const after = resizeDimensions();
        if (after.rows !== resizeBefore.rows || after.cols !== resizeBefore.cols ||
            after.sizes.length !== resizeBefore.sizes.length)
          throw Error("크기 변경 중 표 구성이 변경되어 취소했습니다.");
        const unchanged=after.sizes.every(([w, h], cell) =>
          w === resizeBefore.sizes[cell][0] && h === resizeBefore.sizes[cell][1]);
        if(!unchanged&&command.type==='resize'&&!command.redistribute&&command.height!==0){
          const focus=s.focus;if(focus.kind!=='cell')throw Error('높이 변경 대상 셀이 없습니다.');
          const selected=new Set(this.resizeCells(command,s).map(c=>c.cellIdx));
          let physical:ReturnType<typeof resizeTableFrame>;
          if(certifiedHeightRows&&command.height<0&&heightFrame&&
            after.sizes.every(([w,h],cell)=>w===resizeBefore.sizes[cell][0]&&
              (selected.has(cell)?Number.isSafeInteger(h)&&h>=200&&h<=2147483647:h===resizeBefore.sizes[cell][1]))){
            physical=resizeTableFrame(a,focus,after);
            if(physical&&(partialHeightFloor(heightFrame,physical,selected,command.height)||
              wholeHeightRows&&canonicalPartialHeightFloor(a,focus,heightFrame,physical,resizeBefore,after,selected,command.height))){
              // Preserve the old atomic floor no-op outside the new certified
              // explicit policy. Its valid partial step is a real single edit
              // only when each selected declaration equals its physical HU.
              const anchoredPartial=(quantizedHeightRows||naturalHeightRows)&&[...selected].every(cell=>
                after.sizes[cell][1]===physical!.cells.get(cell)?.hu);
              // New whole-table content clamps are valid partial edits only
              // when unchanged physical rows keep every authored declaration,
              // and moving rows persist their exact integer physical target.
              // Literal geometry or the explicitly approved same-painter +
              // checked cold-source certificate above remains mandatory.
              const wholePartial=wholeHeightRows&&[...heightFrame.rows].every(([index,row])=>{
                const next=physical!.rows.get(index)!;
                return row.cells.every(cell=>after.sizes[cell][1]===
                  (next.hu===row.hu?resizeBefore.sizes[cell][1]:next.hu));
              });
              if(wholeHeightRows&&!wholePartial)
                throw Error('전체 표 하한 결과의 변경·보존 행 선언이 달라 원문을 복원했습니다.');
              return !(wholePartial||anchoredPartial);
            }
          }
          // Match the native visible-frame HU base. Shrink is additionally
          // capped by cellSz so a stale minimum never grows on a negative key.
          // Unavailable/ambiguous exact frames retain the old strict base.
          const expected=(cell:number)=>{
            const stored=resizeBefore.sizes[cell][1];
            if(!selected.has(cell))return stored;
            const target=(heightBases?.get(cell)??stored)+command.height;
            return command.height<0?Math.min(target,stored):target;
          };
          // A partially floor-clamped negative step is a verified WHOLE no-op,
          // not an exact shrink. Never retain a partial edit or clear old Redo.
          if(!certifiedHeightRows&&command.height<0&&after.sizes.every(([w,h],cell)=>w===resizeBefore.sizes[cell][0]&&
            (selected.has(cell)?h>=expected(cell)&&h<=resizeBefore.sizes[cell][1]:h===resizeBefore.sizes[cell][1]))&&
            after.sizes.some(([,h],cell)=>selected.has(cell)&&h!==expected(cell))){
            if(captured?.resizeSelectionBefore&&heightFrame){
              physical??=resizeTableFrame(a,focus,after);
              if(physical&&draggedHeightFloor(a,focus,heightFrame,physical,resizeBefore,after,selected,command.height))return false;
            }
            return true;
          }
          if(after.sizes.some(([w,h],cell)=>w!==resizeBefore.sizes[cell][0]||
            ((certifiedHeightRows||proportionalHeightRow)&&selected.has(cell)
              ? !Number.isSafeInteger(h)||h<200||h>2147483647||command.height<0&&h>resizeBefore.sizes[cell][1]
              : h!==expected(cell))))
            throw Error('Core 높이 변경 결과가 요청·비대상 치수와 달라 원문을 복원했습니다.');
          if(heightFrame){
            physical??=resizeTableFrame(a,focus,after);
            if(!physical)throw Error('높이 변경 후 정확한 표 프레임을 확인할 수 없어 원문을 복원했습니다.');
            // A matching declared envelope does not prove the layout kept the
            // other rows. Check the physical result even for one ordinary row.
            validateResizeTableFrame(heightFrame,physical,selected,command.height);
            if(proportionalHeightRow&&!checkedReopenFrame(a,focus,physical,after))
              throw new UnsupportedTableOperation('resize-frame-rollback','Floating inverse did not reproduce the exact saved frame');
          }
        }
        if(!unchanged&&command.type==='resize'&&command.trackBoundary&&!command.redistribute){
          const selected=new Set(this.resizeCells(command,s).map(c=>c.cellIdx));
          // Width reflow changes the content frame in either direction, not
          // authored cell-height minima. The fixed Core keeps every cellSz
          // height exact; derived row growth must not become a stored floor.
          // Requested widths/outer width and non-target declarations stay strict.
          if(after.sizes.some(([w,h],cell)=>w!==resizeBefore.sizes[cell][0]+(selected.has(cell)?command.width:0)||
            h!==resizeBefore.sizes[cell][1]))
            throw Error('전체 표 너비 변경의 대상·비대상 치수가 달라 원문을 복원했습니다.');
          const focus=s.focus;if(focus.kind!=='cell')throw Error('전체 표 너비 대상이 없습니다.');
          const columns=new Set(this.resizeCells(command,s).map(c=>c.col)).size;
          if(!Number.isSafeInteger(wholeWidthBefore)||a.call('getTableProperties',focus.sec,focus.para,focus.control).tableWidth!==wholeWidthBefore!+command.width*columns)
            throw Error('전체 표 외곽 너비가 요청과 달라 원문을 복원했습니다.');
        }
        return unchanged;
      } : undefined,
      redoSelection,
      false, command.type === 'insert' && command.nativeTypingAppend === true &&
        !/[\x00-\x1f]/u.test(command.text) && !Object.keys(this.typing).length,
    );
    try { countDelta?.(this.selection); } catch { /* Recount on the idle path. */ }
    this.preferredX = undefined;
    if (this.selection.kind === "caret") this.block = false;
  }
  private prepareInsertedTrackBorders(p: Extract<Position, { kind: "cell" }>, pivot: number | undefined, operation: "row-add" | "col-add", count: number, after: boolean) {
    const a = this.adapter;
    const cells = this.uniqueCells(a.cells(p));
    const active = cells.find(cell => cell.cellIdx === pivot);
    const rows = operation === "row-add";
    const axis = rows ? "row" : "col";
    const cross = rows ? "col" : "row";
    if (!active || cells.some(cell => cell.rowSpan !== 1 || cell.colSpan !== 1)) return;

    const start = active[axis];
    const perimeter = !cells.some(cell => after ? cell[axis] > start : cell[axis] < start);
    const leading = rows ? "borderTop" : "borderLeft";
    const trailing = rows ? "borderBottom" : "borderRight";
    const near = after ? leading : trailing;
    const far = after ? trailing : leading;
    // At the perimeter the outermost copy keeps the outside line. In the middle,
    // new cells repeat the pivot's shared edge and its two transverse edges.
    const insertionIndex = after ? start + 1 : start;
    const first = perimeter ? (after ? start : start + 1) : insertionIndex;
    const source = new Map(cells.filter(cell => cell[axis] === start).map(cell =>
      [cell[cross], a.cellProps({...p, cell: cell.cellIdx})] as const));
    return () => {
      const updated = this.uniqueCells(a.cells(p));
      if (!updated.some(cell => cell[axis] === start + count))
        throw Error("추가된 마지막 줄/칸의 위치를 확인할 수 없습니다.");
      let changed = 0;
      for (const cell of updated) {
        if (cell[axis] < first || cell[axis] >= first + count) continue;
        const props = source.get(cell[cross]);
        if (!props) continue;
        const target = {...p, cell: cell.cellIdx, cellPara: 0, offset: 0};
        let current = a.cellProps(target);
        // Interior tracks contain new cells. Inherit the pivot's own border/fill
        // definition before adjusting the shared edge; adjacent fills may differ.
        if (!perimeter && current.borderFillId !== props.borderFillId) {
          a.assertEditable(target);
          a.call("setCellProperties", target.sec, target.para, target.control, target.cell,
            JSON.stringify({borderFillId: props.borderFillId, preserveNeighborBorders: true}));
          current = a.cellProps(target);
          if (current.borderFillId !== props.borderFillId)
            throw Error("Could not inherit the source cell appearance.");
        }
        const patch: Record<string, string | number> = {};
        for (const side of perimeter ? [far] : ["borderLeft", "borderRight", "borderTop", "borderBottom"]) {
          const wanted = props[perimeter ? near : side === near ? far : side];
          for (const field of ["type", "width", "color"]) {
            if (current[side][field] !== wanted[field]) patch[side + "." + field] = wanted[field];
          }
        }
        if (Object.keys(patch).length) {
          a.assertEditable(target);
          a.cellFormat(target, patch, true);
        }
        changed++;
      }
      if (changed !== count * source.size) throw Error("줄/칸 추가 후 셀 경계를 확인할 수 없습니다.");
    };
  }

  private apply(command: Command, s: Selection): Selection {
    const a = this.adapter;
    let p = copy(s.focus);
    a.validate(p);
    const collapse = (p: Position): Selection => ({ kind: "caret", focus: p });
    if(s.kind==='caret'&&s.tableContinuation!==undefined&&
        (command.type==='insert'||command.type==='paste'||command.type==='break')){
      const slot=p.kind==='body'&&a.inline(p).find(t=>t.controlIndex===s.tableContinuation);
      if(!slot||p.offset!==slot.offset+1||p.offset!==a.length(p))
        throw Error('합쳐진 표 뒤의 문단 위치를 확인할 수 없습니다.');
      p=a.split(p);
      if(command.type==='break'&&!command.soft)return collapse(p);
    }
    const erase = () => {
      if (s.kind === "text") {
        const [from, to] = ordered(s.anchor, s.focus);
        a.remove(from, to);
        p = copy(from);
      } else if (s.kind === "cells") {
        // Resolve the validated destination BEFORE clearing its paragraph. The
        // old block endpoint can no longer resolve once its text is removed.
        const destination = {
          ...s.focus,
          cell: this.cells(s)[0].cellIdx,
          cellPara: 0,
          offset: 0,
        };
        this.clear(s);
        p = destination;
      } else if (s.kind === "table") {
        const t = a
          .inline(s.focus)
          .find((t) => t.controlIndex === s.focus.control);
        if (!t) throw Error("글자취급 표만 잘라낼 수 있습니다.");
        p = {
          kind: "body",
          sec: s.focus.sec,
          para: s.focus.para,
          offset: t.offset,
        };
        a.remove(p, { ...p, offset: p.offset + 1 });
      } else if (s.kind !== "caret")
        throw Error("이 선택에 텍스트 편집을 적용할 수 없습니다.");
    };
    if (command.type === "insert" || command.type === "paste") {
      const external = command.type === "paste" && !command.structured
        ? externalTextFormat(command.html ?? "", command.text) : undefined;
      // Core owns the insertion run. The toolbar's glyph-format query can
      // describe the character to the right instead of this insertion point
      // (also after leading section/column slots). Keep replacement/paste
      // semantics unchanged; explicit typing still overrides Core below.
      // With no surviving character in a paragraph, typed replacement inherits
      // the last selected glyph. Keep Core's normal insertion affinity otherwise.
      let replacementShape: number | undefined;
      if (command.type === "insert" && s.kind === "text" && command.text && !/[\r\n]/.test(command.text)) {
        const [from, to] = ordered(s.anchor, s.focus);
        if (from.offset === 0 && to.offset > 0 && samePosition({...from, offset: to.offset}, to) &&
            to.offset === a.length(to) && a.textOffset(to) === to.offset) {
          const id = a.charProps({...to, offset: to.offset - 1}).charShapeId;
          if (typeof id === "number") replacementShape = id;
        }
      }
      const applyInputStyle = (start: Position, end: number) => {
        if (replacementShape !== undefined) a.inheritCharacterShape(start, end, replacementShape);
        if (Object.keys(this.typing).length) a.format(start, end, this.typing);
      };
      const afterBodyTable = s.kind === "caret" ? s.afterBodyTable : undefined;
      const afterCellTable = s.kind === "caret" ? s.afterCellTable : undefined;
      if (command.type === "insert" && command.insertAtFocus && command.text === "\u00ad") {
        const end = a.insert(p, command.text, false,
          p.kind === "cell" ? afterCellTable : afterBodyTable, "softHyphen");
        applyInputStyle(p, end.offset);
        return collapse(end);
      }
      if (s.kind === "text" && s.focus.kind === "cell" &&
          (command.type === "insert" || !command.structured && !command.html)) {
        const [from, to] = ordered(s.anchor, s.focus);
        const local = a.tryReplaceCellTableText(from, to, command.text);
        if (local) {
          if (command.text) applyInputStyle(from, local.offset);
          return collapse(local);
        }
      }
      if (command.type === "insert" && (s.kind === "caret" || s.kind === "text") && afterBodyTable === undefined) {
        const [from, to] = s.kind === "text" ? ordered(s.anchor, s.focus) : [p, p];
        const local = a.tryReplaceLocalBody(from, to, command.text);
        if (local) {
          if (command.text) applyInputStyle(from, local.offset);
          return collapse(local);
        }
      }
      erase();
      if (command.type === "paste" && (command.html || command.structured)) {
        if (
          command.structured ||
          this.clipboard.recognizes(command.html ?? "") ||
          /<table[\s>]/i.test(command.html ?? "")
        )
          return collapse(this.clipboard.paste(a, p, command.html ?? "", command.structured, s.kind==='caret', command.nativeHancomRange));
        if (!command.text)
          throw Error("외부 HTML은 텍스트 대체 데이터가 필요합니다.");
      }
      for (const [i, line] of command.text
        .replace(/\r\n?/g, "\n")
        .split("\n")
        .entries()) {
        if (i) p = a.split(p);
        const from = copy(p);
        if (i === 0 && line && p.kind === "body" && afterBodyTable !== undefined) {
          const result = a.call("insertTextAfterBodyTable", p.sec, p.para, p.offset, afterBodyTable, line);
          if (!result.ok || result.logicalOffset !== p.offset + Array.from(line).length)
            throw Error("표 뒤에 글자를 넣은 위치를 확인할 수 없습니다.");
          p = {...p, offset: result.logicalOffset};
          a.validate(p);
        } else {
          p = a.insert(p, line, command.type === "insert" && s.kind === "caret" &&
            i === 0 && line === command.text && !Object.keys(this.typing).length,
            i === 0 ? afterCellTable : undefined);
        }
        if (line) applyInputStyle(from, p.offset);
        if (external && line) a.format(from, p.offset, toCoreCharacter(external.props));
      }
      return collapse(p);
    }
    if (command.type === "break") {
      if (command.soft && s.kind !== "caret" && s.kind !== "text")
        throw Error("문단 내 줄바꿈은 글자 커서 또는 텍스트 선택에서 사용하세요.");
      erase();
      if (!command.soft) return collapse(a.split(p));
      const from = copy(p);
      p = a.insert(p, "\n");
      if (Object.keys(this.typing).length) a.format(from, p.offset, this.typing);
      return collapse(p);
    }
    if (command.type === "delete") {
      // Only this ordinary, single BODY range is eligible. Structural/paste/
      // cross-paragraph/cell commands keep the original Adapter operations.
      if (s.kind === "text") {
        const [from, to] = ordered(s.anchor, s.focus);
        const local = a.tryReplaceLocalBody(from, to, "");
        if (local) return collapse(local);
      } else if (s.kind === "caret" && p.kind === "body") {
        const from = command.backward ? { ...p, offset: p.offset - 1 } : p;
        const to = command.backward ? p : { ...p, offset: p.offset + 1 };
        if (from.offset >= 0 && to.offset <= a.length(p)) {
          const local = a.tryReplaceLocalBody(from, to, "");
          if (local) return collapse(local);
        }
      }
      if (s.kind !== "caret") {
        erase();
        return collapse(p);
      }
      const next = copy(p);
      if (command.backward) {
        if (s.afterCellTable !== undefined)
          throw Error("셀 안의 표를 지우려면 삭제를 확인하세요.");
        if (p.offset > 0) {
          p.offset--;
          a.remove(p, next);
        } else if (paraIndex(p) > 0) {
          p = withPara(p, paraIndex(p) - 1);
          p.offset = a.length(p);
          a.remove(p, next);
        }
      } else if (p.offset < a.length(p)) {
        next.offset++;
        const afterTable = p.kind === "cell" && s.afterCellTable !== undefined
          ? inlineCellTableAt(a, p) : undefined;
        if (s.afterCellTable !== undefined && afterTable?.controlIndex !== s.afterCellTable)
          throw Error("글자를 지울 셀 안의 표 뒤 위치가 변경되었습니다.");
        a.remove(p, next, !afterTable);
        if (afterTable) return {kind:"caret", focus:p, afterCellTable:afterTable.controlIndex};
      } else if (paraIndex(p) + 1 < a.count(p)) {
        const end = { ...withPara(p, paraIndex(p) + 1), offset: 0 };
        a.remove(p, end);
      }
      return collapse(p);
    }
    if (command.type === "clear-cells") {
      this.clear(s);
      if (s.kind === "cells")
        return {
          ...copy(s),
          anchor: { ...s.anchor, cellPara: 0, offset: 0 },
          focus: { ...s.focus, cellPara: 0, offset: 0 },
        };
      if (s.kind === "table")
        return { ...copy(s), focus: { ...s.focus, cellPara: 0, offset: 0 } };
      return copy(s);
    }
    if (command.type === "insert-table") {
      p = cellBlockTableInsertion(s) ?? p;
      const useEmptyBodyHost = command.useEmptyBodyHost === true;
      if (useEmptyBodyHost && (!command.inline || s.kind !== "caret" || p.kind !== "body" ||
          p.offset !== 0 || a.text(p) !== "" || p.para !== a.count(p) - 1))
        throw Error("생성할 표의 빈 본문 위치를 확인할 수 없습니다.");
      const object = s.kind === "table" ? planTableInsertionBeforeObject(a, s) : undefined;
      if (object) p = object.body;
      const width = command.widthHu;
      const tracks = command.htmlColumnWidthsHu;
      if (tracks && (!useEmptyBodyHost || tracks.length !== command.cols ||
          tracks.some(w => !Number.isSafeInteger(w) || w <= 2 * htmlCellPaddingHu) || tracks.reduce((sum,w)=>sum+w,0) !== width))
        throw Error("표의 열 너비와 전체 너비가 일치하지 않습니다.");
      if (width !== undefined && (!command.inline || p.kind !== "body" || !Number.isSafeInteger(width) || width <= 0))
        throw Error("본문의 글자처럼 취급하는 표에 유효한 너비를 지정하세요.");
      if(p.kind==='cell')return collapse(insertCellTable(a,p,command.rows,command.cols));
      if (p.kind !== "body") throw Error("새 표는 본문에 삽입하세요.");
      let host: Position = p;
      let colWidths: number[] | undefined;
      let frameWidth = 0;
      if (command.inline) {
        const sectionStart = Array.from({length:p.sec},
          (_,sec) => a.readStructural("getParagraphCount",sec)).reduce((sum,count) => sum+count,0);
        const controls = a.call<{list:number;para:number;ctrlId:string}[]>("getControls");
        const hasObjectOrField = controls.some(c => c.list===0 && c.para===sectionStart+p.para && c.ctrlId!=="secd" && c.ctrlId!=="cold");
        if (useEmptyBodyHost && hasObjectOrField)
          throw Error("개체나 필드가 있는 문단에는 생성할 표를 넣을 수 없습니다.");
        if (width !== undefined) {
          const sectionEnd = sectionStart + a.readStructural("getParagraphCount",p.sec);
          const columnDefinitions = controls.filter(c => c.list===0 && c.para>=sectionStart && c.para<sectionEnd && c.ctrlId==="cold");
          const page = a.call("getPageDef",p.sec), columns = a.call("getColumnDef",p.sec);
          const para = paragraphAdjustmentRaw(a,p);
          const [left,right,indent] = [para.LeftMargin,para.RightMargin,para.Indentation];
          if (columnDefinitions.length>1 || !columns.sameWidth || columns.columnType!==0 ||
              !Number.isSafeInteger(columns.columnCount) || columns.columnCount<1 ||
              ![page.width,page.marginLeft,page.marginRight,page.marginGutter,columns.spacing,left,right]
                .every(value => typeof value==="number" && Number.isSafeInteger(value) && value>=0) ||
              typeof indent!=="number" || !Number.isSafeInteger(indent) || typeof left!=="number" || typeof right!=="number")
            throw Error("현재 단 또는 문단의 가용 너비를 확인할 수 없습니다. 기본 너비를 사용하세요.");
          const textWidth = page.width-page.marginLeft-page.marginRight-page.marginGutter;
          const columnWidth = Math.floor((textWidth-(columns.columnCount-1)*columns.spacing)/columns.columnCount);
          frameWidth = columnWidth-Math.ceil((left+right+Math.max(0,indent))/2);
          if (width>frameWidth || width<command.cols)
            throw Error("지정한 표 너비가 현재 문단에 맞지 않습니다.");
          const each = Math.floor(width/command.cols), remainder = width%command.cols;
          colWidths = tracks ?? Array.from({length:command.cols},(_,i)=>each+(i<remainder?1:0));
        }
        if (object) {
          host = object.makeHost();
        } else if (!hasObjectOrField && !useEmptyBodyHost) {
          // The table owns its own paragraph. Split at the caret to keep the
          // text on each side, including the empty side at a paragraph edge.
          host = a.split(p);
          a.split(host);
        }
      }
      const r = command.inline
        ? a.call(
            "createTableEx",
            JSON.stringify({
              sectionIdx: p.sec,
              paraIdx: host.para,
              charOffset: a.textOffset(host),
              rowCount: command.rows,
              colCount: command.cols,
              treatAsChar: true,
              colWidths,
            }),
          )
        : a.call(
            "createTable",
            p.sec,
            p.para,
            p.offset,
            command.rows,
            command.cols,
          );
      if (colWidths) {
        const table = a.call("getTableProperties",p.sec,r.paraIdx,r.controlIdx);
        if (table.tableWidth!==width ||
            ![table.outerLeft,table.outerRight].every(value=>Number.isSafeInteger(value)&&value>=0) ||
            table.tableWidth+table.outerLeft+table.outerRight>frameWidth)
          throw Error("표의 바깥 여백을 포함한 너비가 현재 문단에 맞지 않습니다.");
        if (tracks) {
          const padding = JSON.stringify({applyInnerMargin:true, paddingLeft:htmlCellPaddingHu,
            paddingRight:htmlCellPaddingHu, paddingTop:htmlCellPaddingHu, paddingBottom:htmlCellPaddingHu});
          for (let cell=0;cell<command.rows*command.cols;cell++)
            a.call("setCellProperties",p.sec,r.paraIdx,r.controlIdx,cell,padding);
        }
        for (let col=0;col<colWidths.length;col++) {
          const cell = a.call("getCellProperties",p.sec,r.paraIdx,r.controlIdx,col);
          if (cell.width!==colWidths[col] ||
              ![cell.paddingLeft,cell.paddingRight].every(value=>Number.isSafeInteger(value)&&value>=0) ||
              cell.width<=cell.paddingLeft+cell.paddingRight)
            throw Error("지정한 너비가 셀의 안쪽 여백보다 작습니다.");
        }
      }
      return collapse({
        kind: "cell",
        sec: p.sec,
        para: r.paraIdx,
        control: r.controlIdx,
        cell: 0,
        cellPara: 0,
        offset: 0,
      });
    }
    if (p.kind !== "cell" || p.textbox) throw Error("표의 셀을 먼저 선택하세요.");
    const cellIndex = p.cell;
    if (command.type === "resize" && command.redistribute) {
      const plan = this.redistribution(command, s);
      if(command.cellOnly)assertLocalResizeProof(this,command,true);
      a.call("resizeTableCells",plan.p.sec,plan.p.para,plan.p.control,
        JSON.stringify(plan.updates.map(({expected,...update}) => update)));
      // Content floors can limit shrink. Never retain an uncompensated partial
      // update: throwing here restores the existing History snapshot atomically.
      for (const u of plan.updates) {
        const props = a.call("getCellProperties",plan.p.sec,plan.p.para,plan.p.control,u.cellIdx);
        if ((plan.axis === "x" ? props.width : props.height) !== u.expected)
          throw Error("내용·여백 하한으로 인접 셀 보상이 불가능하여 변경을 취소했습니다.");
      }
      return copy(s);
    }
    if (command.type === "resize") {
      const cells = this.resizeCells(command,s);
      const focus=p;
      const beforeWidths=command.trackBoundary?new Map(cells.map(c=>[c.cellIdx,a.cellProps({...focus,cell:c.cellIdx}).width])):new Map<number,number>();
      try{a.call(
        "resizeTableCells",
        p.sec,
        p.para,
        p.control,
        JSON.stringify(
          cells.map((c) => ({
            cellIdx: c.cellIdx,
            widthDelta: command.width,
            heightDelta: command.height,
          })),
        ),
      );}catch(error){
        if(coreRuntimeHasCapability(a.doc,'proportional-float-height')&&
          String(error).includes('렌더링 오류: Floating row resize: '))
          throw new UnsupportedTableOperation('resize-float-frame',String(error));
        throw error;
      }
      if(command.trackBoundary){
        for(const c of cells){const actual=a.cellProps({...p,cell:c.cellIdx});
          // Core can clamp a shrink at its content floor. The whole-column
          // request must remain exact; transaction rollback preserves all rows.
          if(actual.width!==beforeWidths.get(c.cellIdx)!+command.width)
            throw new UnsupportedTableOperation("resize-whole-width-min","내용 하한에 도달하여 표 너비 변경을 취소했습니다.");
        }
      }
      return copy(s);
    }
    if (command.type === "table-edit") {
      // Merged track dialogs use the same guarded Core geometry and owner
      // checks as the structural path. Ordinary multi-track dialogs are unchanged.
      const mergedDraft = !command.fromCellBlock && !nested(p) && (command.count !== undefined || command.after !== undefined) &&
        this.tableTrackDraftProfile(command.operation.endsWith("-add"), s) === "merged";
      if (mergedDraft || nested(p) || coreRuntimeHasCapability(a.doc, 'structural-table-frame') &&
          command.operation !== 'split' && command.count === undefined && command.after === undefined) {
        const checkDestination=!nested(p)&&(command.fromTableTab||command.fromTableKey||command.operation==='merge');
        const grid=checkDestination?a.cells(p):undefined;
        const ordinary=grid?.every(cell=>cell.rowSpan===1&&cell.colSpan===1)===true;
        const activeCell=grid?.find(cell=>cell.cellIdx===cellIndex);
        const nestedDraft = nested(p) && (command.count !== undefined || command.after !== undefined);
        const repeatInsert = nestedDraft && command.operation.endsWith("-add");
        const draft = mergedDraft || nestedDraft
          ? { after: command.after ?? true, trackCount: repeatInsert ? undefined : command.count }
          : undefined;
        let applied=editNestedTable(
          a,
          s,
          command.operation,
          s.kind === "cells" ? this.cells(s).map((c) => c.cellIdx) : [p.cell],
          draft,
        );
        // Every insertion resolves the surviving original cell again. Failure
        // at any step rolls back the whole command in the outer History.
        if (repeatInsert) for (let remaining = (command.count ?? 1) - 1; remaining > 0; remaining--) {
          const focus = applied.focus;
          if (focus.kind !== "cell" || !sameTable(p, focus))
            throw Error("연속 추가의 기준 셀을 확인할 수 없습니다.");
          applied = editNestedTable(a, applied, command.operation, [focus.cell], draft);
        }
        if(ordinary&&applied.focus.kind==='cell'){
          if(activeCell&&(command.fromTableTab||command.fromTableKey&&
              (s.kind==='caret'||s.kind==='cells'&&s.phase===1))){
            const cells=a.cells(applied.focus);
            const row=command.operation==='row-add'?activeCell.row+1:
              Math.min(activeCell.row,Math.max(...cells.map(c=>c.row)));
            const col=command.fromTableKey&&command.operation==='row-add'?activeCell.col:0;
            const cell=cells.find(c=>c.row===row&&c.col===col);
            if(!cell)throw Error('줄 변경 뒤 도착 셀을 확인할 수 없습니다.');
            const destination={...applied.focus,cell:cell.cellIdx,cellPara:0,offset:0};
            a.validate(destination);
            return collapse(destination);
          }
          if(command.operation==='merge')return collapse({...applied.focus,cellPara:0,offset:0});
        }
        return applied;
      }
      const cells =
        s.kind === "cells"
          ? this.cells(s)
          : a.cells(p).filter((c) => c.cellIdx === cellIndex);
      const first = cells[0];
      if(command.count!==undefined||command.after!==undefined) {
        const row=command.operation.startsWith('row'),add=command.operation.endsWith('add'),at=row?first.row:first.col;
        const count=command.count??1;
        const rowDelete=command.operation==='row-delete';
        if(command.operation==='col-delete'||rowDelete){
          const before=a.readLayout('getTableDimensions',p.sec,p.para,p.control);
          const axis=(c:{row:number;col:number})=>row?c.row:c.col;
          const grid=a.cells(p);
          const trackCount=row?before.rowCount:before.colCount;
          const adjacent=at+count<trackCount?at+count:at-1;
          const mergedBlock=command.fromCellBlock&&grid.some(c=>c.rowSpan!==1||c.colSpan!==1);
          const ordinaryCaret=(s.kind==='caret'||s.kind==='cells'&&s.phase===1)&&
            grid.every(c=>c.rowSpan===1&&c.colSpan===1);
          const survivor=grid
            .filter(c=>axis(c)<at||axis(c)>=at+count)
            .filter(c=>!ordinaryCaret||axis(c)===adjacent)
            .sort((x,y)=>x.row-y.row||x.col-y.col)[0];
          if(!survivor||count>=trackCount)
            throw Error(row?'표에는 최소 한 줄을 남겨야 합니다.':'표에는 최소 한 칸을 남겨야 합니다.');
          // Capture the live owner before any mutation. A legacy row outside
          // the identity contract may still use its previous selection path.
          const survivorPosition:Position={...p,cell:survivor.cellIdx,cellPara:0,offset:0};
          const capture=()=>a.captureParagraph(survivorPosition);
          let owner:ReturnType<typeof capture>|undefined;
          // A merged block can compact a perpendicular track. Verify the
          // surviving grid before returning its first live cell.
          if(!mergedBlock) {
            if(row) {
              try { owner=capture(); } catch { /* Require the owner only when native confirms its contract. */ }
            } else owner=capture();
          }
          const expectedGrid=command.fromCellBlock?grid.filter(c=>axis(c)<at||axis(c)>=at+count)
            .map(c=>[c.row-(row&&c.row>=at+count?count:0),c.col-(!row&&c.col>=at+count?count:0),c.rowSpan,c.colSpan]):undefined;
          if(mergedBlock && expectedGrid) {
            const across=row?1:0;
            const edges=[...new Set(expectedGrid.flatMap(c=>[c[across],c[across]+c[across+2]]))].sort((a,b)=>a-b);
            for(const cell of expectedGrid) {
              const start=edges.indexOf(cell[across]);
              cell[across+2]=edges.indexOf(cell[across]+cell[across+2])-start;
              cell[across]=start;
            }
          }
          const rowProofs:unknown[]=[];
          for(let i=0;i<count;i++){
            if(row)rowProofs.push(a.call('deleteTableRow',p.sec,p.para,p.control,at).preservedSurvivorIdentity);
            else a.call('deleteTableColumn',p.sec,p.para,p.control,at);
          }
          if(row&&rowProofs.some(v=>v!==true&&v!==false&&v!==undefined))
            throw Error('줄 삭제 후 남은 셀의 소유권을 확인할 수 없습니다.');
          if(expectedGrid) {
            const destination={...p,cell:0,cellPara:0,offset:0};
            const live=this.uniqueCells(a.cells(destination));
            if(JSON.stringify(live.map(c=>[c.row,c.col,c.rowSpan,c.colSpan]))!==JSON.stringify(expectedGrid))
              throw Error('삭제 후 남은 셀의 주소 또는 병합 범위가 일치하지 않습니다.');
            if(mergedBlock) {
              const after=a.readLayout('getTableDimensions',p.sec,p.para,p.control);
              if(after.rowCount!==Math.max(...expectedGrid.map(c=>c[0]+c[2]))||
                 after.colCount!==Math.max(...expectedGrid.map(c=>c[1]+c[3]))||
                 after.cellCount!==expectedGrid.length)
                throw Error('삭제 후 남은 표의 구성을 확인할 수 없습니다.');
              return collapse({...destination,cell:live[0].cellIdx});
            }
          }
          if(row&&rowProofs.some(v=>v===false||v===undefined)){
            const remaining=a.cells(p);
            return remaining.length
              ? collapse({...p,cell:remaining[0].cellIdx,cellPara:0,offset:0})
              : collapse({kind:'body',sec:p.sec,para:p.para,offset:0});
          }
          if(!owner)
            throw Error('줄 삭제 후 남은 셀의 소유권을 확인할 수 없습니다.');
          const live=a.resolveParagraph(owner);
          const destination=a.fromPath(live.sectionIndex,live.parentParaIndex,live.path,0);
          if(destination.kind!=='cell'||!sameTable(p,destination))
            throw Error('삭제 후 남은 셀의 표 소유자가 일치하지 않습니다.');
          a.validate(destination);
          const after=a.readLayout('getTableDimensions',destination.sec,destination.para,destination.control);
          const shift=axis(survivor)>=at+count?count:0;
          const expectedRow=survivor.row-(row?shift:0);
          const expectedCol=survivor.col-(row?0:shift);
          if(after.rowCount!==before.rowCount-(row?count:0)||
             after.colCount!==before.colCount-(row?0:count)||
             !expectedGrid&&after.cellCount!==after.rowCount*after.colCount||
             !a.cells(destination).some(c=>c.cellIdx===destination.cell&&c.row===expectedRow&&
                 c.col===expectedCol&&c.rowSpan===survivor.rowSpan&&c.colSpan===survivor.colSpan))
            throw Error('삭제 후 남은 셀의 위치를 확인할 수 없습니다.');
          return collapse(destination);
        }
        const singleBlock=s.kind==='cells'&&s.phase===1;
        const caret=(s.kind==='caret'||singleBlock)&&add&&a.cells(p).every(c=>c.rowSpan===1&&c.colSpan===1)
          ? a.captureParagraph(p) : undefined;
        for(let i=0;i<(command.count??1);i++)a.call(row?(add?'insertTableRow':'deleteTableRow'):(add?'insertTableColumn':'deleteTableColumn'),p.sec,p.para,p.control,at,...(add?[command.after??true]:[]));
        if(caret){
          const live=a.resolveParagraph(caret);
          const destination=a.fromPath(live.sectionIndex,live.parentParaIndex,live.path,singleBlock?0:p.offset);
          if(destination.kind!=='cell'||!sameTable(p,destination))
            throw Error('추가 후 기존 셀의 소유자가 일치하지 않습니다.');
          a.validate(destination);
          if (singleBlock)
            return {kind: 'cells', phase: 1, anchor: copy(destination), focus: destination};
          return collapse(destination);
        }
      } else switch (command.operation) {
        case "merge":
          a.call(
            "mergeTableCells",
            p.sec,
            p.para,
            p.control,
            Math.min(...cells.map((c) => c.row)),
            Math.min(...cells.map((c) => c.col)),
            Math.max(...cells.map((c) => c.row + c.rowSpan - 1)),
            Math.max(...cells.map((c) => c.col + c.colSpan - 1)),
          );
          break;
        case "split":
          a.call(
            "splitTableCellInto",
            p.sec,
            p.para,
            p.control,
            first.row,
            first.col,
            1,
            2,
            true,
            false,
          );
          break;
        case "row-add":
          a.call("insertTableRow", p.sec, p.para, p.control, first.row, true);
          break;
        case "row-delete":
          a.call("deleteTableRow", p.sec, p.para, p.control, first.row);
          break;
        case "col-add":
          a.call(
            "insertTableColumn",
            p.sec,
            p.para,
            p.control,
            first.col,
            true,
          );
          break;
        case "col-delete":
          a.call("deleteTableColumn", p.sec, p.para, p.control, first.col);
          break;
      }
      const remaining = a.cells(p);
      const destination = command.operation === "row-add"
        ? remaining.find((c) => c.row === first.row + 1) ?? remaining[0]
        : remaining[0];
      return remaining.length
        ? collapse({ ...p, cell: destination.cellIdx, cellPara: 0, offset: 0 })
        : collapse({ kind: "body", sec: p.sec, para: p.para, offset: 0 });
    }
    return copy(s);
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
          if(this.unpaintedBodyCaret(error,pos))continue;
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
          for (const c of a.call("getPageControlLayout", page).controls ?? []) {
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
      if(!noWholeOwner&&p.kind==='body'&&q.kind==='body')for(let page=0;page<a.pageCount;page++)for(const c of a.call('getPageControlLayout',page).controls??[]){
        if(c.secIdx!==p.sec||c.paraIdx<p.para||c.paraIdx>q.para||c.cellPath?.length||c.path?.length||JSON.stringify(c.stableIndex)!==JSON.stringify([c.secIdx,c.paraIdx,c.controlIdx]))continue;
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
  copyClipboard(s:Selection = this.selection) {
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
      // A collapsed text block is not an explicit floating-object selection.
      if (samePosition(from, to)) return { text: "", html: "" };
      return this.clipboard.capture(this.adapter, from, to);
    }
    if (s.kind === "table") {
      const t = this.adapter
        .inline(s.focus)
        .find((t) => t.controlIndex === s.focus.control);
      if (!t) return this.clipboard.captureNested(this.adapter,s);
      // A standalone root table containing child tables already has an exact
      // owner-bound immutable table capture. Do not send that selection through
      // the legacy body-range profile, which deliberately rejects nested tables.
      const lists=new Set(this.adapter.call<any>('getCursorModel').lists.filter((l:any)=>l.isCell&&l.hostListId===0&&l.sectionIndex===s.focus.sec&&l.hostPara===s.focus.para&&l.controlIndex===s.focus.control).map((l:any)=>l.listId));
      if(this.adapter.call<any[]>('getControls').some(c=>c.ctrlId==='tbl'&&lists.has(c.list))&&!tableCaptureRefusal(this.adapter,s.focus))
        return this.clipboard.captureNested(this.adapter,s);
      const from: Position = {
        kind: "body",
        sec: s.focus.sec,
        para: s.focus.para,
        offset: t.offset,
      };
      return this.clipboard.capture(this.adapter, from, {
        ...from,
        offset: t.offset + 1,
      }, "table");
    }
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
