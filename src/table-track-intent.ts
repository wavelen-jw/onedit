import type {Command,Selection} from "./model.js";
import {trackRefusal,type Axis} from "./table-track-receipt.js";

export type ResizeOptions=Omit<Extract<Command,{type:"resize"}>,"type">;
export const hancomTrackStepHU = 283;
const legacyStepHU = 300;

// Mouse hit zones extend to either side of the painted edge. Count only
// complete physical steps past the actual line. A press or a move back
// towards the line must never change the track in the opposite direction.
export function trackDragDelta(start:number, end:number, line:number, huPerUnit:number) {
  if (![start,end,line,huPerUnit].every(Number.isFinite) || huPerUnit<=0)
    throw trackRefusal("invalidDelta");
  const offset=end-line;
  if ((end-start)*offset<=0) return 0;
  const steps=Math.trunc(offset*huPerUnit/hancomTrackStepHU);
  return steps ? checkedDelta(steps*hancomTrackStepHU) : 0;
}

// Route first. Whole-table steps need their own frame proof: the block's
// anchor can be any cell, even the last one. Local-cell gestures stay separate.
export function trackGesture(s:Selection,c:ResizeOptions,trial:boolean) {
  const cells=!c.cellOnly && s.kind==="cells";
  const block=cells && s.phase!==3;
  const rows=!!c.nativeTrackKeys && cells && c.width===0 && c.height!==0 && !c.redistribute;
  const selectedRows=rows && block;
  const wholeRowStep=rows && s.phase===3 && !s.focus.ancestors?.length &&
    !!c.splitRangeKey && !c.nativeTrackMenu && !c.nativeEdge;
  const stepKey=!!c.nativeTrackStepKey && block && s.anchor.kind==="cell" && s.focus.kind==="cell";
  const selectedColumnKey=stepKey && c.width!==0 && !c.redistribute;
  const boundaryKey=stepKey && !!c.redistribute;
  const explicitTrack=!!c.nativeTrackMenu || stepKey;
  const plannerAvailable=trial || explicitTrack || selectedRows || wholeRowStep || !!c.nativeEdge;
  return {selectedRows,wholeRowStep,stepKey,selectedColumnKey,boundaryKey,explicitTrack,plannerAvailable};
}

function checkedDelta(hu:number) {
  if(!Number.isSafeInteger(hu)||Math.abs(hu)>2147483647)throw trackRefusal("invalidDelta");
  return hu;
}

// The native contract accepts exactly one axis. A drag supplies an edge
// displacement, a menu the selection total, and a key one step per track.
export function trackMeasurement(c:ResizeOptions,stepKey:boolean) {
  if(c.width===0 && c.height===0)return;
  checkedDelta(c.width);
  checkedDelta(c.height);
  if(c.width!==0 && c.height!==0)throw trackRefusal("invalidDelta");
  const axis:Axis=c.width!==0?"column":"row";
  const unit=c.nativeEdge?"edge":c.nativeTrackMenu?"total":stepKey?"step":"legacy";
  const raw=c.width||c.height;
  const delta=unit==="step"?Math.sign(raw)*hancomTrackStepHU:raw;
  const coarseCut=unit==="legacy" && c.nativeTrackRequired && c.splitRowKey && c.splitRangeKey &&
    axis==="row" && (Math.abs(delta)===1200||Math.abs(delta)===1500);
  return {axis,delta,coarseCut};
}

export function trackTotalHU(step:number,count:number) {
  if(!Number.isSafeInteger(count)||count<1)throw trackRefusal("invalidDelta");
  return checkedDelta(step*count);
}

// Legacy vertical keys become a 283 HU step only on the rendered-row route.
// A cut fragment or an explicitly sized menu operation stays in its own units.
export function splitRowStep(c:ResizeOptions,axis:Axis,value:number) {
  return axis==="row" && c.splitRangeKey && !c.nativeEdge && !c.nativeTrackMenu && Math.abs(value)===legacyStepHU
    ? Math.sign(value)*hancomTrackStepHU : value;
}
