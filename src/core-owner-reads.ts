import type { CellBox, CellPathEntry, ParagraphTarget } from "./model.js";
import type { ShapeRun } from "./char-shape-runs.js";
import { cellAddress, cellPathEntries, frame, row, u32, type Row } from "./core-wire.js";

type Span = Pick<CellBox, "row" | "col" | "rowSpan" | "colSpan">;
type StoredCell = Span & {cellId:string; cellIndex:number; width:number; height:number};
export type OwnerGrid = {revision:string; rowCount:number; colCount:number; cells:StoredCell[]};
type CellOwner = Pick<ParagraphTarget, "sectionIndex" | "parentParaIndex" | "path">;
type Captured = {valid:true; target:ParagraphTarget};
type InlineOffset = {controlIndex:number; offset:number; locked?:boolean};
export type CoreCursor = {
  pageIndex:number; x:number; y:number; height:number;
  cellBounds?:{x:number;y:number;w:number;h:number}; cellOverflowed?:boolean;
};
export type CoreHit = {
  sectionIndex:number; paragraphIndex:number; charOffset:number; cursorRect?:CoreCursor;
  parentParaIndex?:number; controlIndex?:number; cellIndex?:number; cellParaIndex?:number;
  isTextBox?:boolean; innerControlIdx?:number; nestedRepeatedHeader?:boolean;
  cellPath?:CellPathEntry[] | [number, number, number][];
};
export type CoreOwnerReads = {
  captureCellParagraphPath:Captured;
  resolveCellParagraphPath:Captured;
  validateCellParagraphPath:{valid:boolean; reason?:string};
  getCellParagraphPaths:{targets:ParagraphTarget[]};
  getClipboardTarget:{ok:true;expectedTargetId:string; kind:"cell"|"body"};
  resolveTableCell:{valid:true;target:CellOwner & Span & {cellId:string}};
  getTableStructureByPath:{table:OwnerGrid};
  getCellInfo:Span;
  getCellInfoByPath:Span;
  getTableCellBboxes:CellBox[];
  getTableCellBboxesByPath:CellBox[];
  getBodyInlineTableOffsets:InlineOffset[];
  getBodyInlineTables:(InlineOffset & {boxes:CellBox[]})[];
  getControlTextPositions:number[];
  getObjects:{para:number;controlIndex:number;kind:string;listId:number|null;anchored:boolean}[];
  getCursorRect:CoreCursor;
  getCursorRectByPath:CoreCursor;
  getCursorRectInCell:CoreCursor;
  getCursorRectOnLine:CoreCursor;
  getCharShapeRuns:ShapeRun[];
  getCharShapeRunsInCellByPath:ShapeRun[];
  hitTest:CoreHit;
};

const identifier = (v:unknown) => typeof v==="string" && !!v.length;
const positive = (v:unknown) => u32(v) && v>0;
const span = (v:unknown):v is Row & Span => row(v) && u32(v.row) && u32(v.col) && positive(v.rowSpan) && positive(v.colSpan);
// A table can paint more than one box per cell across pages. Stored cells,
// unlike painted fragments, must have an address within their owner grid.
function boxes(v:unknown) {
  return Array.isArray(v) && v.every(b=>span(b) && u32(b.cellIdx) && u32(b.pageIndex) && frame(b));
}
function grid(v:unknown) {
  if (!row(v) || !row(v.table)) return false;
  const {revision,rowCount,colCount,cells} = v.table;
  return identifier(revision) && u32(rowCount) && u32(colCount) && Array.isArray(cells) &&
    cells.every(c=>span(c) && u32(c.cellIndex) && identifier(c.cellId) && u32(c.width) && u32(c.height) &&
      c.row+c.rowSpan<=rowCount && c.col+c.colSpan<=colCount);
}
function cellOwner(v:Row) {
  return u32(v.sectionIndex) && u32(v.parentParaIndex) && cellPathEntries(v.path) && v.path.length>0;
}
function paragraph(v:unknown) {
  return row(v) && cellOwner(v) && identifier(v.targetId) && u32(v.charLength);
}
const captured = (v:unknown) => row(v) && v.valid===true && paragraph(v.target);
const inline = (v:Row) => u32(v.controlIndex) && u32(v.offset)
  && (v.locked === undefined || typeof v.locked === "boolean");
const cursor = (v:unknown) => row(v) && u32(v.pageIndex) && Number.isFinite(v.x) &&
  Number.isFinite(v.y) && Number.isFinite(v.height) &&
  (v.cellBounds===undefined || (row(v.cellBounds) && frame(v.cellBounds))) &&
  (v.cellOverflowed===undefined || typeof v.cellOverflowed==="boolean");

function hit(v:unknown) {
  if (!row(v) || !u32(v.sectionIndex) || !u32(v.paragraphIndex) || !u32(v.charOffset) ||
      (v.cursorRect!==undefined && !cursor(v.cursorRect))) return false;
  for (const key of ["parentParaIndex","controlIndex","cellIndex","cellParaIndex","innerControlIdx"])
    if (v[key]!==undefined && !u32(v[key])) return false;
  for (const key of ["isTextBox","nestedRepeatedHeader"])
    if (v[key]!==undefined && typeof v[key]!=="boolean") return false;
  if (v.cellPath===undefined && v.cellIndex===undefined)
    return v.controlIndex===undefined && v.parentParaIndex===undefined && v.cellParaIndex===undefined &&
      v.innerControlIdx===undefined;
  if (v.cellPath===undefined)
    return u32(v.parentParaIndex) && u32(v.controlIndex) && u32(v.cellParaIndex) && v.innerControlIdx===undefined;
  if (cellPathEntries(v.cellPath)) {
    const first = v.cellPath[0];
    return !!first && u32(v.parentParaIndex) && first.controlIndex===v.controlIndex &&
      first.cellIndex===v.cellIndex && first.cellParaIndex===v.cellParaIndex;
  }
  // Legacy object hits use tuple addresses instead of structured path entries.
  return v.innerControlIdx!==undefined && v.parentParaIndex===undefined &&
    Array.isArray(v.cellPath) && v.cellPath.every(t=>Array.isArray(t) && t.length===3 && t.every(u32));
}

function shapeRuns(v:unknown) {
  return Array.isArray(v) && v.every(r=>row(r) && u32(r.charShapeId) &&
    u32(r.startOffset) && u32(r.endOffset) && r.startOffset<=r.endOffset);
}
export const ownerReaders: Record<keyof CoreOwnerReads,(v:unknown)=>boolean> = {
  captureCellParagraphPath:captured,
  resolveCellParagraphPath:captured,
  validateCellParagraphPath:v=>row(v) && typeof v.valid==="boolean",
  getCellParagraphPaths:v=>row(v) && Array.isArray(v.targets) && v.targets.every(paragraph),
  getClipboardTarget:v=>row(v) && v.ok===true && identifier(v.expectedTargetId) && (v.kind==="body" || v.kind==="cell"),
  resolveTableCell:v=>row(v) && v.valid===true && span(v.target) && cellOwner(v.target) && identifier(v.target.cellId),
  getTableStructureByPath:grid,
  getCellInfo:span,
  getCellInfoByPath:span,
  getTableCellBboxes:boxes,
  getTableCellBboxesByPath:boxes,
  getBodyInlineTableOffsets:v=>Array.isArray(v) && v.every(e=>row(e) && inline(e)),
  getBodyInlineTables:v=>Array.isArray(v) && v.every(e=>row(e) && inline(e) && boxes(e.boxes)),
  getControlTextPositions:v=>Array.isArray(v) && v.every(u32),
  getObjects:v=>Array.isArray(v) && v.every(e=>row(e) && u32(e.para) && u32(e.controlIndex) &&
    typeof e.kind==="string" && typeof e.anchored==="boolean" && (e.listId===null || u32(e.listId))),
  getCursorRect:cursor,
  getCursorRectInCell:cursor,
  getCursorRectByPath:cursor,
  getCursorRectOnLine:cursor,
  getCharShapeRuns:shapeRuns,
  getCharShapeRunsInCellByPath:shapeRuns,
  hitTest:hit,
};

// Validate before wasm-bindgen can coerce a missing index to zero. Page hints
// intentionally accept null or undefined, paths to the body are empty only
// in clipboard requests. Native ownership checks still run after validation.
export function validOwnerAddress(method:keyof CoreOwnerReads, args:readonly unknown[]) {
  const [sec,para,path,fourth,fifth] = args;
  const indices = (size:number) => args.length===size && args.every(u32);
  const addressed = (size:number) => args.length===size && u32(sec) && u32(para) && cellAddress(path);
  switch (method) {
    case "getObjects": case "getCellParagraphPaths": return !args.length;
    case "resolveCellParagraphPath": case "resolveTableCell": return args.length===1 && identifier(sec);
    case "getClipboardTarget": return args.length===3 && u32(sec) && u32(para) && cellAddress(path,true);
    case "getTableStructureByPath": case "validateCellParagraphPath": return addressed(4) && identifier(fourth);
    case "getCellInfoByPath": case "getTableCellBboxesByPath": case "captureCellParagraphPath": return addressed(3);
    case "getCursorRectByPath": return addressed(4) && u32(fourth);
    case "getTableCellBboxes":
      return u32(sec) && u32(para) && u32(path) && (args.length===3 || args.length===4 && (fourth==null || u32(fourth)));
    case "getCursorRect": return indices(3);
    case "getCursorRectInCell": return indices(6);
    case "getCursorRectOnLine":
      return args.length===8 && typeof fourth==="boolean" && args.every((n,i)=>i===3 || u32(n));
    case "getCellInfo": return indices(4);
    case "getControlTextPositions":
      return indices(2) || args.length===3 && u32(sec) && u32(para) && (path==null || cellAddress(path));
    case "getBodyInlineTables": case "getBodyInlineTableOffsets": return indices(2);
    case "getCharShapeRuns": return indices(4) && u32(path) && u32(fourth) && path<=fourth;
    case "getCharShapeRunsInCellByPath": return addressed(5) && u32(fourth) && u32(fifth) && fourth<=fifth;
    case "hitTest": return args.length===3 && u32(sec) && Number.isFinite(para) && Number.isFinite(path);
  }
}
