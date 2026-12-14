import type { CursorModelView } from "./cursor-model-memo.js";
import type { CellPathEntry } from "./model.js";
import { cellAddress, cellPathEntries, frame, index, row, u32, type Row } from "./core-wire.js";
import { ownerReaders, validOwnerAddress, type CoreOwnerReads } from "./core-owner-reads.js";

// Different address spaces: controls use global root/list offsets; painted
// objects may lack an owner (header/footer, notes) and use page coordinates.
export type ControlRecord = {
  ctrlId:string; ctrlCh:number; userDesc:string; list:number; para:number;
  pos:number; controlIndex:number;
  props:{Lock?:number; TreatAsChar?:number; AllowOverlap?:number; TextWrap?:number;
    Width?:number; Height?:number; HorzOffset?:number; VertOffset?:number; SizeProtect?:number};
};
// A body table's object lock belongs to that object. The cell editor
// checks cell protection, the track planner checks size protection, and
// object commands still require the original owner to be unlocked. Other
// controls retain the conservative document gate until their owners can
// enforce their own policy. All document adoption paths use this decision.
export function controlRequiresReadOnly(controls: readonly ControlRecord[]) {
  return controls.some(c => !!c.props.Lock && !(c.ctrlId === "tbl" && c.list === 0));
}
type Frame = {x:number; y:number; w:number; h:number};
export type PaintedControl = Frame & {
  type:string; secIdx?:number; paraIdx?:number; controlIdx?:number;
  rowCount?:number; colCount?:number; plane?:number; zOrder?:number; stableIndex?:number[];
  cellIdx?:number; cellParaIdx?:number; outerTableControlIdx?:number; cellPath?:CellPathEntry[];
  path?:CellPathEntry[]; parentParaIdx?:number; missing?:boolean;
  headerFooter?:unknown; noteRef?:unknown; wrap?:string;
  cells?:(Frame & {row:number; col:number; rowSpan:number; colSpan:number; cellIdx:number})[];
};
type Border = {type:number; width:number; color:string};
export type TableProperties = {
  cellSpacing:number; paddingLeft:number; paddingRight:number; paddingTop:number; paddingBottom:number;
  pageBreak:number; repeatHeader:boolean; borderFillId:number;
  borderLeft:Border; borderRight:Border; borderTop:Border; borderBottom:Border;
  tableWidth:number; tableHeight:number; outerLeft:number; outerRight:number; outerTop:number; outerBottom:number;
  hasCaption:boolean; treatAsChar:boolean; textWrap:string; vertRelTo:string; vertAlign:string;
  horzRelTo:string; horzAlign:string; vertOffset:number; horzOffset:number;
  restrictInPage:boolean; allowOverlap:boolean; keepWithAnchor:boolean; sizeProtect?:boolean;
  [other:string]:unknown;
};
export type CellBorders = Record<"borderLeft" | "borderRight" | "borderTop" | "borderBottom", Border>;
export type CellProperties = CellBorders & {
  width:number; height:number; paddingLeft:number; paddingTop:number; paddingRight:number; paddingBottom:number;
  verticalAlign:0|1|2; textDirection:number; applyInnerMargin:boolean; isHeader:boolean;
  cellProtect:boolean; fieldName:string; editableInForm:boolean; borderFillId:number;
  fillType:string; fillColor:string; patternType:number; patternColor:string;
  diagonalLine:number; diagonalSlash:number; diagonalBackSlash:number; diagonalWidth:number;
  diagonalColor:string; centerLine:string;
  [extension:string]: unknown;
};
export type PageDefinition = {
  width:number; height:number; marginLeft:number; marginRight:number; marginTop:number; marginBottom:number;
  marginHeader:number; marginFooter:number; marginGutter:number; landscape:boolean; binding:number;
};
export type DrawingAttributes = {
  scInstId:number; borderColor:number; borderWidth:number; borderAttr:number; lineType:number;
  rotationAngle:number; horzFlip:boolean; vertFlip:boolean; fillType:string; fillBgColor?:number;
};
export type TextBoxAttributes = {
  tbMarginLeft:number; tbMarginRight:number; tbMarginTop:number; tbMarginBottom:number;
  tbVerticalAlign:"Top"|"Center"|"Bottom";
};
// Core does not emit drawing fields on group objects. Rectangle and textbox
// attributes are extensions, never synthesized for the other shape types.
export type ShapeProperties = {
  width:number; height:number; treatAsChar:boolean; instanceId:number; sizeProtect:boolean;
  allowOverlap:boolean; restrictInPage:boolean; textWrap:string; vertRelTo:string; vertAlign:string;
  horzRelTo:string; horzAlign:string; horzOffset:number; vertOffset:number; zOrder:number;
  outerMarginTop:number; outerMarginRight:number; outerMarginBottom:number; outerMarginLeft:number;
  roundRate?:number; hasCaption:boolean; captionDirection:string; captionVertAlign:string;
  captionIncludeMargin:boolean; captionWidth:number; captionSpacing:number; captionMaxWidth:number;
  [extension:string]: unknown;
} & Partial<DrawingAttributes> & Partial<TextBoxAttributes>;

// The reader validates these sets as a unit. Commands which actually need
// drawing / text fields must also require that variant before doing math.
export function hasDrawing(p:ShapeProperties):p is ShapeProperties & DrawingAttributes {
  return p.scInstId !== undefined;
}
export function hasTextBox(p:ShapeProperties):p is ShapeProperties & TextBoxAttributes {
  return p.tbVerticalAlign !== undefined;
}

export type CoreModelReads = CoreOwnerReads & {
  getCellPropertiesByPath:CellProperties;
  getCellOwnPropertiesByPath:CellProperties;
  getCellProperties:CellProperties;
  getCellOwnProperties:CellProperties;
  getPageDef:PageDefinition;
  getShapeProperties:ShapeProperties;
  getCellShapePropertiesByPath:ShapeProperties;
  getControls:ControlRecord[];
  getCursorModel:CursorModelView;
  getPageControlLayout:{controls:PaintedControl[]};
  getTableProperties:TableProperties;
};

const optionalIndex = (v:unknown) => v === undefined || index(v);
const bit = (v:unknown) => v === 0 || v === 1;
const optionalPath = (v:unknown) => v === undefined || cellPathEntries(v);
function control(r:unknown) {
  if (!row(r) || typeof r.ctrlId !== "string" || !index(r.ctrlCh) || typeof r.userDesc !== "string" ||
      !index(r.list) || !index(r.para) || !index(r.controlIndex) || !index(r.pos) || !row(r.props)) return false;
  const p = r.props;
  if (r.ctrlId !== "tbl" && Object.keys(p).length === 0) return true;
  // getControls exposes the common object's raw unsigned offsets. The table
  // property getter below exposes the same offsets as signed values.
  return bit(p.Lock) && bit(p.TreatAsChar) && bit(p.AllowOverlap) && index(p.TextWrap) &&
    index(p.Width) && index(p.Height) && index(p.HorzOffset) && index(p.VertOffset);
}
function painted(r:unknown) {
  return row(r) && typeof r.type === "string" && frame(r) && optionalIndex(r.secIdx) &&
    optionalIndex(r.paraIdx) && optionalIndex(r.controlIdx) &&
    optionalIndex(r.parentParaIdx) && optionalIndex(r.outerTableControlIdx) && optionalIndex(r.cellIdx) &&
    optionalIndex(r.cellParaIdx) && optionalPath(r.cellPath) && optionalPath(r.path) &&
    (r.stableIndex === undefined || (Array.isArray(r.stableIndex) && r.stableIndex.every(index))) &&
    (r.plane === undefined || Number.isSafeInteger(r.plane)) &&
    (r.zOrder === undefined || Number.isSafeInteger(r.zOrder)) &&
    (r.cells === undefined || (Array.isArray(r.cells) && r.cells.every(cell => row(cell) && frame(cell) &&
      index(cell.cellIdx) && index(cell.row) && index(cell.col) && index(cell.colSpan) && index(cell.rowSpan))));
}
function cursor(r:unknown) {
  return row(r) && index(r.listCount) && row(r.root) && index(r.root.paraCount) && index(r.root.topPos) &&
    index(r.root.endPara) && index(r.root.endPos) && Array.isArray(r.lists) &&
    r.lists.every(x => row(x) && index(x.listId) && typeof x.isCell === "boolean" &&
      index(x.hostListId) && index(x.sectionIndex) && index(x.hostPara) && index(x.controlIndex) &&
      index(x.cellIndex) && index(x.paraCount) && optionalIndex(x.row) && optionalIndex(x.col) &&
      optionalIndex(x.rowSpan) && optionalIndex(x.colSpan) && optionalIndex(x.cellCount));
}
const distances = ["tableWidth","tableHeight","cellSpacing","paddingLeft","paddingRight","paddingTop",
  "paddingBottom","outerLeft","outerRight","outerTop","outerBottom","vertOffset","horzOffset"];
const flags = ["repeatHeader","hasCaption","treatAsChar","restrictInPage","allowOverlap","keepWithAnchor"];
const placement = ["textWrap","vertRelTo","vertAlign","horzRelTo","horzAlign"];
const borders = ["borderLeft","borderRight","borderTop","borderBottom"];
const allIntegers = (v:Row, fields:readonly string[]) => fields.every(key=>Number.isSafeInteger(v[key]));
const allFlags = (v:Row, fields:readonly string[]) => fields.every(key=>typeof v[key] === "boolean");
const allStrings = (v:Row, fields:readonly string[]) => fields.every(key=>typeof v[key] === "string");
function borderSet(r:Row) {
  return index(r.borderFillId) && borders.every(k=>{
    const b = r[k];
    return row(b) && index(b.type) && index(b.width) && typeof b.color==="string";
  });
}
function table(r:unknown) {
  return row(r) && index(r.pageBreak) && distances.every(k=>Number.isFinite(r[k])) &&
    allFlags(r,flags) && allStrings(r,placement) && borderSet(r);
}
const cellUnits = ["paddingLeft","paddingRight","paddingTop","paddingBottom","patternType",
  "diagonalLine","diagonalSlash","diagonalBackSlash","diagonalWidth"];
const cellFlags = ["applyInnerMargin","cellProtect","editableInForm","isHeader"];
const cellStrings = ["fieldName","fillType","fillColor","patternColor","diagonalColor","centerLine"];
function cell(r:unknown) {
  // Stored auto row heights can be zero and padding is a signed HWPUNIT.
  // Legal editing ranges are checked by the corresponding writer.
  return row(r) && index(r.width) && index(r.height) && index(r.textDirection) &&
    (r.verticalAlign===0 || r.verticalAlign===1 || r.verticalAlign===2) && allFlags(r,cellFlags) &&
    allIntegers(r,cellUnits) && allStrings(r,cellStrings) && borderSet(r);
}
const pageUnits = ["marginLeft","marginRight","marginTop","marginBottom","marginGutter","marginHeader","marginFooter"];
function pageDefinition(r:unknown) {
  return row(r) && index(r.width) && index(r.height) && index(r.binding) &&
    typeof r.landscape==="boolean" && allIntegers(r,pageUnits);
}
const shapeUnits = ["horzOffset","vertOffset","zOrder","outerMarginTop","outerMarginRight","outerMarginBottom",
  "outerMarginLeft","captionWidth","captionMaxWidth","captionSpacing"];
const shapeStrings = [...placement,"captionDirection","captionVertAlign"];
const shapeFlags = ["treatAsChar","restrictInPage","allowOverlap","sizeProtect","hasCaption","captionIncludeMargin"];
const drawingUnits = ["scInstId","borderColor","borderWidth","borderAttr","lineType","rotationAngle"];
const drawingKeys = [...drawingUnits,"roundRate","horzFlip","vertFlip","fillType","fillBgColor"];
const boxUnits = ["tbMarginLeft","tbMarginRight","tbMarginTop","tbMarginBottom"];
function shape(r:unknown) {
  if (!row(r) || !index(r.width) || !index(r.height) || !index(r.instanceId) ||
      !allStrings(r,shapeStrings) || !allFlags(r,shapeFlags) || !allIntegers(r,shapeUnits)) return false;
  if (drawingKeys.some(k => k in r) && (!allIntegers(r,drawingUnits) ||
      typeof r.horzFlip!=="boolean" || typeof r.vertFlip!=="boolean" || typeof r.fillType!=="string" ||
      !optionalIndex(r.fillBgColor) || !optionalIndex(r.roundRate))) return false;
  if ("tbVerticalAlign" in r || boxUnits.some(k => k in r))
    return (r.tbVerticalAlign==="Top" || r.tbVerticalAlign==="Center" || r.tbVerticalAlign==="Bottom") &&
      allIntegers(r,boxUnits);
  return true;
}
const validators: Record<keyof CoreModelReads,(v:unknown)=>boolean> = {
  ...ownerReaders,
  getControls:v=>Array.isArray(v) && v.every(control),
  getCursorModel:cursor,
  getPageControlLayout:v=>row(v) && Array.isArray(v.controls) && v.controls.every(painted),
  getTableProperties:table,
  getCellPropertiesByPath:cell,
  getCellOwnPropertiesByPath:cell,
  getCellProperties:cell,
  getCellOwnProperties:cell,
  getPageDef:pageDefinition,
  getShapeProperties:shape,
  getCellShapePropertiesByPath:shape,
};
export function isModelRead(method:PropertyKey):method is keyof CoreModelReads {
  return Object.hasOwn(validators, method);
}

// WASM lowers numeric indices to unsigned integers. Never let a malformed
// address silently select cell zero (or a different owner) during that step.
function isOwnerRead(method:keyof CoreModelReads): method is keyof CoreOwnerReads {
  return Object.hasOwn(ownerReaders,method);
}
export function checkModelAddress(method:keyof CoreModelReads, args:readonly unknown[]) {
  if (isOwnerRead(method)) {
    if (!validOwnerAddress(method,args)) throw Error(`Core 조회 위치를 확인할 수 없습니다. (${method})`);
    return;
  }
  switch(method) {
    case "getCellOwnPropertiesByPath":
    case "getCellPropertiesByPath":
    case "getCellShapePropertiesByPath":
      // The fourth index can identify a neighbour in the addressed table.
      if (u32(args[0]) && u32(args[1]) && cellAddress(args[2]) &&
          (method==="getCellOwnPropertiesByPath" ? args.length===3 : args.length===4 && u32(args[3]))) return;
      break;
    case "getCellProperties":
    case "getCellOwnProperties":
      if (args.length===4 && args.every(u32)) return;
      break;
    case "getPageDef":
      if (args.length===1 && u32(args[0])) return;
      break;
    case "getShapeProperties":
      if (args.length===3 && args.every(u32)) return;
      break;
    default: return;
  }
  throw Error(`Core 조회 위치를 확인할 수 없습니다. (${method})`);
}

/** Fail closed on missing or malformed required fields. Preserve unknown
 * fields verbatim for preservation checks. This grants no editing permission. */
export function checkModelRead<K extends keyof CoreModelReads>(method:K, value:unknown):CoreModelReads[K] {
  if (!validators[method](value)) throw Error(`Core 응답 형식을 확인할 수 없습니다. (${method})`);
  return value as CoreModelReads[K];
}
