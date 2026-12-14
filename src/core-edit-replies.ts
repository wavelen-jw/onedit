import type { CellPathEntry, ParagraphTarget } from "./model.js";
import type { CoreCursor } from "./core-owner-reads.js";
import type { OrderPlan } from "./control-order.js";
import { row, u32 } from "./core-wire.js";

type Acknowledged = {ok:boolean};
type Change = Acknowledged & {changed:boolean};
type Inserted = Acknowledged & {paraIdx:number; controlIdx:number};
type Split = Acknowledged & {paraIdx:number; charOffset:number};
type SplitCell = Acknowledged & {cellParaIndex:number; charOffset:number};
type Insertion = Acknowledged & {
  charOffset?:number; logicalOffset?:number;
  cellPageUpdate?:{pages:number[];pageCount:number};cellCursor?:CoreCursor;
};
type GridSize = Acknowledged & {rowCount:number;columnCount:number};
type Converted = Inserted & GridSize & {sectionIdx:number;bodyLogicalOffset:number};
type BodyPaste = Split & {bodyLogicalOffset:number};
type CellPaste = Acknowledged & {cellParaIdx:number;charOffset:number};
type ApplyReply = {status:string;reason?:string};
type CellAppearance = Acknowledged & {preservedNeighborBorders?:boolean;changes?:unknown[];zones?:unknown[]};
type ZoneReply = Acknowledged & {borderFillId:number;zoneBeforeId:number|null};

// Reply fields are bound to the operation, never to the type requested at a
// call site. Commands with no projected result stay unknown. Commands with
// specialised receipt decoders (e.g. table tracks) also stay unknown.
export type CoreEditReplies = {
  restoreSnapshot:Acknowledged;
  amendCellComposition:Acknowledged & {amended?:boolean;charOffset?:number};
  insertTextLogical:Insertion;
  insertTextInCell:Insertion;
  insertTextInCellByPath:Insertion;
  insertSoftHyphenControl:Insertion;
  insertTextAfterBodyTable:Acknowledged & {logicalOffset:number};
  replaceBodyTextLocal:{bodyBlockRequired:true}|{bodyBlockRequired?:false;charOffset:number;
    flowChanged:boolean;documentPaginationPending:boolean};
  insertParagraph:{paraIdx:number};
  splitParagraph:Split;
  splitParagraphInCell:SplitCell;
  splitParagraphInCellByPath:SplitCell;
  splitParaAtCursor:SplitCell;
  insertPageBreak:Split;
  insertColumnBreak:Split;
  removeExplicitPageBreak:Change;
  removeExplicitColumnBreak:Change;
  markExplicitPageBreak:Change;
  breakAtCursor:Acknowledged & {para:number;pos:number;sectionStart:number;reason?:string};
  deleteBodySectionRange:{bodyLogicalOffset:number;paraIdx:number;sectionIdx:number};
  replaceAll:{count:number};
  applyCharFormat:Acknowledged;
  applyCharFormatInCell:Acknowledged;
  applyCharFormatInCellByPath:Acknowledged;
  applyParaFormat:Acknowledged;
  applyParaFormatInCell:Acknowledged;
  applyParaFormatToCellTargets:Acknowledged;
  setNumberingRestart:Change;
  setSectionOutline:{numberingId:number};
  oneditPrivateApplyFormatSnapshotV1:ApplyReply;
  oneditPrivateApplyTextFormatTransferV1:ApplyReply;

  copyBodyBlock:{html:string;text:string};
  pasteCapturedBody:BodyPaste;
  pasteCapturedBodyRetainingOwner:BodyPaste;
  replaceCapturedBodyRetainingOwners:BodyPaste;
  pasteCapturedCellRange:CellPaste;
  pasteCapturedCellGrid:Acknowledged & {cells:number[];focusCell:number};
  pasteCapturedNested:Change & {inserted:ParagraphTarget[];reason?:string;error?:string};
  pasteHtml:Split;
  pasteHtmlInCellByPath:CellPaste;
  pasteHwpJson:Split;

  createShapeControl:Inserted;
  groupShapes:Inserted;
  ungroupShape:Acknowledged & {restored?:{paraIdx:number;controlIdx:number}[]};
  insertPicture:Inserted;
  insertFootnote:Inserted;
  insertEndnote:Inserted;
  insertEditorCellNote:{controlIdx:number};
  placeFloatingBodyObject:{controlIndex:number};
  setControlZOrderAt:OrderPlan;
  createTable:Inserted;
  createTableEx:Inserted & {logicalOffset:number};
  previewBodySelectionToTable:GridSize;
  previewBodySelectionToTableWithOptions:GridSize;
  convertBodySelectionToTable:Converted;
  convertBodySelectionToTableWithOptions:Converted;
  deleteTableRow:{preservedSurvivorIdentity?:boolean};
  deleteCellTableControlByPath:Acknowledged;
  evaluateTableFormula:Acknowledged & {result:number};
  resizeTableCells:Change & {sizes:number[];indices:number[]};
  moveNestedTable:{moved:false}|{moved:true;controlIndex:number;path:CellPathEntry[]};
  splitTable:{backParaIdx:number};
  splitTableCellsInRangeEx:{checkedMergedCell?:boolean};
  transposeTableCellsInPlace:{preservedCellBorderIds:number[]};
  setCellProperties:CellAppearance;
  setCellAppearanceByPath:CellAppearance;
  setCellZoneProperties:ZoneReply;
  setCellZonePropertiesByPath:ZoneReply;
};

/** A missing index must never be replaced by arithmetic on the old owner.
 * Throw inside the caller's transaction so its original snapshot is restored. */
export function checkInsertedOwner(method:PropertyKey, value:unknown) {
  switch (method) {
    case "createTable":
    case "createTableEx":
      if (row(value) && value.ok===true && u32(value.paraIdx) && u32(value.controlIdx)) return;
      break;
    case "splitParagraph":
    case "splitParagraphInCell":
    case "splitParagraphInCellByPath":
      if (row(value) && value.ok===true && u32(value.charOffset) &&
          u32(method==="splitParagraph" ? value.paraIdx : value.cellParaIndex)) return;
      break;
    default: return;
  }
  throw Error(`Core에서 새로 만든 편집 위치를 확인할 수 없습니다. (${String(method)})`);
}
