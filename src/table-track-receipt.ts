import type {CellPathEntry} from "./model.js";
import {UnsupportedTableOperation} from "./table-capability.js";

export type Axis = "row" | "column";
export type BoundaryIntent = "internalBoundary" | "cellRowBoundary" | "localRowBoundary" |
  "outerBoundary" | "firstObjectOutline";
type RangeEnd = {path:CellPathEntry[]; targetId:string};
export type TrackIntent =
  | {intent:"selectedTracks"; tracks:{track:number; delta:number}[]}
  | {intent:Exclude<BoundaryIntent,"cellRowBoundary"|"localRowBoundary">; boundary:number; delta:number}
  | {intent:"cellRowBoundary"|"localRowBoundary"; boundary:number; delta:number; rangeEnd?:RangeEnd}
  | {intent:"selectionRange"; rangeEnd:RangeEnd; delta:number}
  | {intent:"stepSelectionRows" | "resizeSelectionRows"; rangeEnd?:RangeEnd; delta:number};
export type TrackRequest = Readonly<{
  section:number; root:number; path:CellPathEntry[]; targetId:string; page:number; axis:Axis;
  dragStep?:number; keyStep?:number; selectionStep?:number;
} & TrackIntent>;
type Fields = Record<string,unknown>;
export type TrackVisibility = { narrowCells: number; belowPage: boolean };
type Outcome = {status:"unchanged"} | {status:"refused"; reason:string} |
  {status:"planned"|"applied"; plan:Fields; visibility?: TrackVisibility};

export const trackRefusal=(reason:string)=>new UnsupportedTableOperation("resize-track-"+reason,
  "선택한 표의 크기를 변경하지 않았습니다. ("+reason+")");

const record=(v:unknown):v is Fields=>v!==null && typeof v==="object" && !Array.isArray(v) &&
  (Object.getPrototypeOf(v)===Object.prototype || Object.getPrototypeOf(v)===null);
const uint=(v:unknown):v is number=>typeof v==="number" && Number.isSafeInteger(v) && v>=0;
const decimal=(v:unknown)=>typeof v==="string" && /^[0-9]+$/.test(v);

// Core compares serde_json::Value for expectedPlan. Preserve every member
// (including future extensions), ordered array position, and numeric type.
// Inputs are JSON from the checked Core reader, or a copy of that preview.
export function sameTrackPlan(a:unknown,b:unknown):boolean {
  if(a===null || typeof a==="string" || typeof a==="boolean") return a===b;
  if(typeof a==="number") return Number.isFinite(a) && a===b;
  if(Array.isArray(a)){
    if(!Array.isArray(b) || a.length!==b.length) return false;
    for(let i=0;i<a.length;i++)
      if(!Object.hasOwn(a,i)||!Object.hasOwn(b,i)||!sameTrackPlan(a[i],b[i]))return false;
    return true;
  }
  if(!record(a)||!record(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length && keys.every(k=>Object.hasOwn(b,k)&&sameTrackPlan(a[k],b[k]));
}

// Request paths use named fields, while native receipts use (control, cell,
// paragraph) tuples. A neighbouring member may have the same root and page.
function ownerPath(raw:unknown,expected:CellPathEntry[]) {
  return Array.isArray(raw) && raw.length===expected.length && expected.length>0 &&
    expected.every((e,i)=>Array.isArray(raw[i]) && raw[i].length===3 &&
      raw[i][0]===e.controlIndex && raw[i][1]===e.cellIndex && raw[i][2]===e.cellParaIndex);
}
function stamped(v:unknown) {
  return record(v) && decimal(v.instance) && decimal(v.document) && decimal(v.section) &&
    decimal(v.dpi) && Array.isArray(v.fonts) && v.fonts.every(uint);
}
function ordinaryEdit(v:unknown) {
  return record(v) && uint(v.cell) && uint(v.before) && uint(v.after) && uint(v.from) && uint(v.span) && v.span!==0;
}
function projectedEdit(v:unknown) {
  return record(v) && uint(v.oldIndex) && uint(v.newIndex) && uint(v.row) &&
    uint(v.rowSpan) && v.rowSpan!==0 && uint(v.height) && Array.isArray(v.edgeMoves) &&
    v.edgeMoves.length===2 && v.edgeMoves.every(Number.isSafeInteger);
}

export function isSharedBoundary(intent:TrackIntent["intent"]) {
  return intent==="internalBoundary"||intent==="cellRowBoundary"||intent==="localRowBoundary";
}

// Ctrl+arrow acts on every selected column. Shrinkage may stop at
// different floors. The signed total and ownership must still be exact.
function matchesSelectionStep(plan:Fields,r:TrackRequest) {
  const step=r.selectionStep, proof=plan.selectionStep, changes=plan.trackDelta;
  if(!uint(step)||!step||r.axis!=="column"||!record(proof)||!Array.isArray(changes)||
     r.keyStep!==undefined||r.dragStep!==undefined||plan.keyStep!==undefined||plan.drag!==undefined||
     !uint(plan.outerBefore)||!uint(plan.outerAfter))return false;
  const {start,count,delta}=proof;
  if(!uint(start)||!uint(count)||!count||start+count>changes.length||
     typeof delta!=="number"||Math.abs(delta)!==step)return false;
  if(r.intent==="selectionRange"){
    const range=plan.selectionRange;
    if(!record(range)||range.columnStart!==start||range.columnEnd!==start+count||r.delta!==delta*count)return false;
  }else if(r.intent!=="selectedTracks"||count!==1||r.tracks.length!==1||
           r.tracks[0].track!==start||r.tracks[0].delta!==delta)return false;
  const limit=plan.growthLimitHU;
  if(limit!==undefined && (!uint(limit)||!limit||delta<=0||r.path.length<2||
     limit>=delta*count||plan.outerAfter-plan.outerBefore!==limit))return false;
  let sum=0;
  for(const [i,change] of changes.entries()){
    if(!Number.isSafeInteger(change))return false;
    if(i<start||i>=start+count){if(change!==0)return false;continue;}
    // A nested selection can exhaust its parent's inner width mid-step.
    // Recompute each share, including the last HU, from the signed receipt.
    const growth=limit===undefined?delta:
      Math.floor(limit*(i-start+1)/count)-Math.floor(limit*(i-start)/count);
    if(delta>0 ? change!==growth : change<delta||change>0)return false;
    sum+=change;
  }
  return sum!==0 && plan.outerAfter-plan.outerBefore===sum;
}

// The limit applies to both sides of a shared boundary. A drag stops on
// an increment, a single step can use the final fraction. Never let a
// receipt for one action authorize a different action or an absolute edit.
function matchesMotion(plan:Fields,r:TrackRequest) {
  if(r.selectionStep!==undefined)return matchesSelectionStep(plan,r);
  if(plan.selectionStep!==undefined||plan.growthLimitHU!==undefined)return false;
  const single=r.keyStep!==undefined;
  if(!single && r.dragStep===undefined)return plan.drag===undefined && plan.keyStep===undefined;
  if(!isSharedBoundary(r.intent)||!("delta" in r))return false;
  if(single ? r.dragStep!==undefined||plan.drag!==undefined : plan.keyStep!==undefined)return false;
  const motion=single?plan.keyStep:plan.drag, step=single?r.keyStep:r.dragStep;
  if (!record(motion)||!uint(step)||!step||motion.step!==step||motion.requested!==r.delta||
      !Number.isSafeInteger(r.delta)||(single?Math.abs(r.delta)!==step:r.delta%step!==0)||
      !uint(motion.limit)||motion.limit>Math.abs(r.delta))return false;
  const distance=Math.sign(r.delta)*(single?motion.limit:Math.trunc(motion.limit/step)*step);
  return distance!==0 && plan.boundaryDeltaHU===distance;
}

function visibilityOf(value:unknown,plan:Fields):value is TrackVisibility {
  return record(value) && uint(value.narrowCells) && typeof value.belowPage==="boolean" &&
    Array.isArray(plan.cellFrames) && value.narrowCells<=plan.cellFrames.length;
}

function matchesRequest(plan:Fields,r:TrackRequest) {
  if(plan.page!==r.page)return false;
  if(!matchesMotion(plan,r))return false;
  if(plan.columnFlow!==undefined && (r.axis!=="column" || r.path.length!==1 ||
      (r.keyStep===undefined && r.dragStep===undefined && r.selectionStep===undefined) ||
      !record(plan.columnFlow) || !uint(plan.columnFlow.growthHU) ||
      !visibilityOf(plan.columnFlow.before,plan)))return false;
  // The opening outline of a split object has its own native receipt, with
  // an owner id and line starts instead of a normal grid projection.
  if(r.intent==="firstObjectOutline")
    return plan.firstObjectOutline===true && plan.owner===r.targetId && uint(plan.row) &&
      Number.isSafeInteger(plan.boundaryDeltaHU) && uint(plan.heightBeforeHU) &&
      uint(plan.heightHU) && Number.isSafeInteger(plan.positionHU) && Array.isArray(plan.lineStarts);
  if(!stamped(plan.stamp) || plan.section!==r.section || plan.root!==r.root ||
      plan.targetId!==r.targetId || plan.axis!==r.axis || !ownerPath(plan.path,r.path) ||
      !uint(plan.outerBefore) || !uint(plan.outerAfter) || !Array.isArray(plan.cells) || !plan.cells.length)
    return false;
  const end="rangeEnd" in r && r.rangeEnd;
  if(end && (!record(plan.selectionRange) || plan.selectionRange.endTargetId!==end.targetId ||
      !ownerPath(plan.selectionRange.endPath,end.path)))return false;
  if(!end && plan.selectionRange!==undefined)return false;
  if(r.intent==="cellRowBoundary"||r.intent==="localRowBoundary"){
    if((r.dragStep===undefined&&r.keyStep===undefined&&plan.boundaryDeltaHU!==r.delta) || plan.outerBefore!==plan.outerAfter)return false;
    if(r.intent==="cellRowBoundary" && (!uint(plan.columnRow)||!uint(plan.columnRowEnd)||
      plan.columnRowEnd<=plan.columnRow||end && record(plan.selectionRange) &&
      (plan.columnRow!==plan.selectionRange.rowStart||plan.columnRowEnd!==plan.selectionRange.rowEnd)))return false;
  }
  if(r.intent==="localRowBoundary")
    return Array.isArray(plan.rowEdgesBefore) && Array.isArray(plan.rowEdgesAfter) &&
      plan.cells.every(projectedEdit);
  return Array.isArray(plan.trackDelta) && plan.trackDelta.every(Number.isSafeInteger) &&
    plan.cells.every(ordinaryEdit);
}

export function readTrackOutcome(v:unknown,r:TrackRequest):Outcome {
  if(record(v)){
    if(v.status==="unchanged")return {status:"unchanged"};
    if(v.status==="refused" && typeof v.reason==="string" && /^[a-zA-Z0-9]{1,64}$/.test(v.reason))
      return {status:"refused",reason:v.reason};
    if((v.status==="planned"||v.status==="applied") && record(v.plan) && matchesRequest(v.plan,r)) {
      if(v.visibility===undefined)return {status:v.status,plan:v.plan};
      const view=v.visibility;
      if(v.status==="applied" && v.plan.columnFlow!==undefined && visibilityOf(view,v.plan) &&
          (view.narrowCells>0 || view.belowPage))
        return {status:v.status,plan:v.plan,visibility:{narrowCells:view.narrowCells,belowPage:view.belowPage}};
    }
  }
  throw trackRefusal("invalidReceipt");
}
