import { huToPixels } from "./layout-units.js";
import type {RhwpAdapter} from './adapter.js';
import {coreRuntimeSupportsTrackResize,tableTrackResizeOptIn} from './core-runtime.js';
import {cellPath, sameCellPath, sameTable,type CellBox,type Position,type Selection} from './model.js';
import {cellBlockRectangle} from './cell-block-scope.js';
import {selectedEdgeScope} from './table-edge-scope.js';
import {UnsupportedTableOperation} from './table-capability.js';
import {prepareNestedTrackResize,splitChildPair} from './fragmented-child-track-resize.js';
import {bodyPageBounds} from './body-corner-guides.js';
import {prepareInlineTableRecovery} from './inline-table-recovery.js';

import {hancomTrackStepHU,trackGesture,trackMeasurement,trackTotalHU,splitRowStep,type ResizeOptions} from './table-track-intent.js';
import {isSharedBoundary,readTrackOutcome,sameTrackPlan,trackRefusal as refusal,type Axis,type BoundaryIntent,
  type TrackRequest as Request,type TrackIntent,type TrackVisibility} from './table-track-receipt.js';
export {hancomTrackStepHU};

type Cell=Extract<Position,{kind:'cell'}>;
export type NativeResizeEdge=Readonly<{owner:Cell;page:number;axis:Axis;boundary:number;
  intent:BoundaryIntent;rangeEnd?:Cell;sharedTrackPreview?:true}>;
type CorePort={oneditResizeTableTracksV1:(request:string)=>string};
// Admit only documents constructed by the matched, verified Core runtime.
const cellAxis=(c:CellBox,axis:Axis)=>axis==='column'?[c.col,c.colSpan]:[c.row,c.rowSpan];
function port(a:RhwpAdapter):CorePort|undefined {
  if(!coreRuntimeSupportsTrackResize(a.doc))return;
  const d=a.doc as unknown as Partial<CorePort>;
  if(typeof d.oneditResizeTableTracksV1==='function')return d as CorePort;
}
export const hasNativeTrackResize=(a:RhwpAdapter)=>!!port(a);

// The pinned Core reads the same noAdjust bit as its HWPX serializer.
// An unproven subtree still needs the full source check.
export function readBoundaryPolicy(a:RhwpAdapter,owner:Cell) {
  const d=port(a);
  if(!d||owner.ancestors?.length)return;
  const {sec:section,para:root,control}=owner;
  const v:unknown=JSON.parse(d.oneditResizeTableTracksV1(JSON.stringify({
    mode:"boundaryPolicy",section,root,control
  })));
  if(!v||typeof v!=="object"||!("status" in v)||v.status!=="boundaryPolicy"||
    !("section" in v)||v.section!==section||!("root" in v)||v.root!==root||
    !("control" in v)||v.control!==control||!("single" in v)||typeof v.single!=="boolean"||
    !("noAdjust" in v)||typeof v.noAdjust!=="boolean")throw refusal("invalidReceipt");
  return {single:v.single,noAdjust:v.noAdjust};
}

const rowEdgeRoles = ['sharedRow','pageBoundary','pageCut','continuedCell','objectOutline','repeatedHeader'] as const;
export type SplitTableRowEdge={role:typeof rowEdgeRoles[number];firstObjectOutline:boolean};
export function readSplitTableRowEdge(a:RhwpAdapter,owner:Cell,page:number,cell:number):SplitTableRowEdge|undefined {
  const d=port(a);
  if(!d||owner.ancestors?.length)return;
  const reply:unknown=JSON.parse(d.oneditResizeTableTracksV1(JSON.stringify({
    mode:'rowEdge',section:owner.sec,root:owner.para,control:owner.control,page,cell,
  })));
  if(!reply||typeof reply!=='object'||!('status' in reply)||reply.status!=='rowEdge'||!('edge' in reply))return;
  const edge=reply.edge;
  if(!edge||typeof edge!=='object'||!('role' in edge)||!('firstObjectOutline' in edge)
      ||typeof edge.firstObjectOutline!=='boolean')return;
  const role=rowEdgeRoles.find(role=>role===edge.role);
  if(role)return {role,firstObjectOutline:edge.firstObjectOutline};
}

function rootTableIsSplit(d:CorePort,owner:Cell):boolean {
  const reply:unknown=JSON.parse(d.oneditResizeTableTracksV1(JSON.stringify({
    mode:'placement',section:owner.sec,root:owner.para,control:owner.control
  })));
  if(!reply||typeof reply!=='object'||!('status' in reply)||reply.status!=='placement'||!('kind' in reply))
    throw refusal('unsettledLayout');
  if(reply.kind==='splitAtRows'||reply.kind==='splitInsideRow')return true;
  if(reply.kind==='complete')return false;
  throw refusal('invalidReceipt');
}

// Layout evidence from the selected root table, never a global page count.
export function hasSplitTableFrames(owner:Cell,grid:readonly CellBox[]){
  if(owner.ancestors?.length||!grid.some(c=>c.cellIdx===owner.cell))return false;
  const pages=new Set<number>(), seen=new Set<string>();
  for(const c of grid){
    if(!Number.isSafeInteger(c.pageIndex)||c.pageIndex<0||!Number.isSafeInteger(c.cellIdx)||c.cellIdx<0||
      ![c.x,c.y,c.w,c.h].every(Number.isFinite)||c.w<=0||c.h<=0)return false;
    const key=`${c.pageIndex}:${c.cellIdx}`;
    if(seen.has(key))return false;
    seen.add(key);pages.add(c.pageIndex);
  }
  return pages.size>1;
}
function logicalColumnBlock(grid:readonly CellBox[],painted:readonly CellBox[],
    anchor:number,focus:number) {
  const key=(box:CellBox)=>`${box.pageIndex}:${box.cellIdx}`;
  const same=(a:CellBox,b:CellBox)=>a.row===b.row&&a.col===b.col&&
    a.rowSpan===b.rowSpan&&a.colSpan===b.colSpan;
  const frames=new Map(grid.map(box=>[key(box),box]));
  const byCell=new Map<number,CellBox>();
  if(frames.size!==grid.length)throw refusal('unownedRangeFrame');
  for(const box of painted){
    const frame=frames.get(key(box)), previous=byCell.get(box.cellIdx);
    if(!frame||!same(frame,box)||previous&&!same(previous,box))throw refusal('unownedRangeFrame');
    byCell.set(box.cellIdx,box);
  }
  const first=byCell.get(anchor),last=byCell.get(focus),members=[...byCell.values()];
  if(!first||!last||members.length<2)throw refusal('unownedRangeFrame');
  let range:ReturnType<typeof cellBlockRectangle>;
  try {range=cellBlockRectangle(members,[...byCell.keys()]);}
  catch{throw refusal('unownedRangeFrame');}
  const endpoints=[Math.min(first.row,last.row),Math.min(first.col,last.col),
    Math.max(first.row+first.rowSpan,last.row+last.rowSpan)-1,
    Math.max(first.col+first.colSpan,last.col+last.colSpan)-1];
  if(range.some((value,index)=>value!==endpoints[index]))throw refusal('unownedRangeFrame');
  return {members,columnCount:range[3]-range[1]+1};
}
export function splitTableResizeRefusal(){
  return new UnsupportedTableOperation('resize-track-split-table','여러 쪽에 걸친 표는 현재 크기를 조절할 수 없습니다.');
}
// A coarse key step is only for the complete row directly before a cut.
// Bboxes pick the candidate; Core proves fragment ownership and line reflow.
function precedesCutRow(grid:readonly CellBox[],frame:CellBox,rows:number,cols:number){
  if(!Number.isSafeInteger(rows)||!Number.isSafeInteger(cols)||cols<1||
    !Number.isSafeInteger(frame.row)||frame.row<1||frame.row+1>=rows)return false;
  const row=grid.filter(x=>x.row===frame.row);
  if(row.length!==cols||new Set(row.map(x=>x.cellIdx)).size!==cols||
    new Set(row.map(x=>x.col)).size!==cols||
    row.some(x=>x.pageIndex!==frame.pageIndex||!Number.isSafeInteger(x.col)||x.col<0||x.col>=cols)||
    grid.filter(x=>row.some(c=>c.cellIdx===x.cellIdx)).length!==cols)return false;
  const next=grid.filter(x=>x.row===frame.row+1);
  const ids=new Map<number,number>();
  for(const x of next){
    if(!Number.isSafeInteger(x.col)||x.col<0||x.col>=cols||
       (ids.has(x.col)&&ids.get(x.col)!==x.cellIdx))return false;
    ids.set(x.col,x.cellIdx);
  }
  if(ids.size!==cols||new Set(ids.values()).size!==cols)return false;
  const pages=[...new Set(next.map(x=>x.pageIndex))].sort((a,b)=>a-b);
  return pages.length>1&&(pages[0]===frame.pageIndex||pages[0]===frame.pageIndex+1)&&
    pages.every((p,i)=>p===pages[0]+i&&next.filter(x=>x.pageIndex===p).length===cols);
}
function isClosingCutRow(grid:readonly CellBox[],frame:CellBox,cols:number){
  if(!Number.isSafeInteger(cols)||cols<1||frame.row<1||grid.some(x=>x.cellIdx===frame.cellIdx&&x.row!==frame.row))return false;
  const row=grid.filter(x=>x.row===frame.row);
  const closing=row.filter(x=>x.pageIndex===frame.pageIndex);
  if(closing.length!==cols||row.some(x=>x.pageIndex>frame.pageIndex)||
    new Set(closing.map(x=>x.col)).size!==cols||new Set(closing.map(x=>x.cellIdx)).size!==cols)return false;
  // Every column belongs to the same logical cell across its fragments.
  return closing.every(c=>Number.isSafeInteger(c.col)&&c.col>=0&&c.col<cols&&
    row.some(x=>x.cellIdx===c.cellIdx&&x.col===c.col&&x.pageIndex<frame.pageIndex)&&
    row.every(x=>(x.col===c.col)===(x.cellIdx===c.cellIdx)));
}
// Keep protection and owner errors distinct even on a split table.
export function assertSplitTrackEditable(a:RhwpAdapter,owner:Cell,grid:readonly CellBox[],cell:CellBox,axis:Axis){
  a.assertEditable(owner);
  const [start,count]=cellAxis(cell,axis), checked=new Set<number>([owner.cell]);
  for(const peer of grid){
    const [i,n]=cellAxis(peer,axis);
    if(i>=start+count||i+n<=start||checked.has(peer.cellIdx))continue;
    a.assertEditable({...owner,cell:peer.cellIdx,cellPara:0,offset:0});
    checked.add(peer.cellIdx);
  }
}

function singleChildBlock(s:Selection, owner:Cell) {
  return s.kind==='cells' && s.phase===1 && !!owner.ancestors?.length &&
    sameTable(s.anchor,owner) && sameTable(s.focus,owner) &&
    s.anchor.cell===owner.cell && s.focus.cell===owner.cell;
}

// Geometry is used for picking only; the exact native layout verifies the
// complete boundary, its current owner, span constraints and all writes.
export function pickNativeTrackEdge(a:RhwpAdapter,p:Cell,selection:Selection,page:number,x:number,y:number,tolerance:number){
  const trial=tableTrackResizeOptIn(),caret=selection.kind==='caret';
  if(!hasNativeTrackResize(a)||!Number.isSafeInteger(page)||page<0)return;
  const all=a.cells(p);
  const fragment=all.filter(c=>c.pageIndex===page);
  if(!fragment.length||new Set(fragment.map(c=>c.cellIdx)).size!==fragment.length)return;
  const split=fragment.length!==all.length;
  // The visible child grid alone cannot authorize a drag when its containing
  // table is split. Walk the same owner chain the Core plan will validate.
  const wholeOwnerChain=!split&&(p.ancestors?.every((host,depth)=>{
    const parent:Cell={...p,control:host.controlIndex,cell:host.cellIndex,
      cellPara:host.cellParaIndex,offset:0,ancestors:depth?p.ancestors!.slice(0,depth):undefined};
    const boxes=a.cells(parent);
    return boxes.every(box=>box.pageIndex===page)&&boxes.some(box=>box.cellIdx===parent.cell)
      &&new Set(boxes.map(box=>box.cellIdx)).size===boxes.length;
  })??true);
  const selected=selection.kind==='cells'&&selection.phase===1&&
    selection.anchor.cell===p.cell&&!p.ancestors?.length
    ?fragment.find(c=>c.cellIdx===p.cell)
    :undefined;
  if(split&&selected&&hasSplitTableFrames(p,all)){
    const line=selected.y+selected.h;
    if(Math.abs(y-line)<=tolerance&&x>selected.x+tolerance&&x<selected.x+selected.w-tolerance){
      const proof=readSplitTableRowEdge(a,p,page,selected.cellIdx);
      if(proof?.role==='pageCut'&&proof.firstObjectOutline){
        const peers=fragment.filter(c=>c.row===selected.row&&c.rowSpan===1&&Math.abs(c.y+c.h-line)<=tolerance);
        const start=Math.min(...peers.map(c=>c.x)),end=Math.max(...peers.map(c=>c.x+c.w));
        const owner={...p,cellPara:0,offset:0};
        const edge:NativeResizeEdge={owner,page,axis:'row',boundary:selected.row+1,
          intent:'firstObjectOutline',sharedTrackPreview:true};
        return {edge,line,start,end,cell:selected};
      }
    }
  }
  const pair=split&&singleChildBlock(selection,p) ? splitChildPair(all,p,page) : undefined;
  const hits=[];
  for(const axis of ['column','row'] as const){
    // X is drawn on this page, but the index belongs to the logical table.
    // Native plan/apply still proves every affected fragment and cell.
    const splitRow=split&&axis==='row';
    const localRow=axis==='row'&&!!selected&&split;
    const localColumn=axis==='column'&&pair;
    const completeTrack=wholeOwnerChain;
    if(!completeTrack&&!localRow&&!localColumn&&((!trial&&!splitRow)||(splitRow&&!caret)))continue;
    if(split&&!localRow&&!localColumn&&(!hasSplitTableFrames(p,all)||all.some(c=>c.rowSpan!==1)))continue;
    const horizontal=axis==='column',point=horizontal?x:y,cross=horizontal?y:x;
    const max=Math.max(...all.map(c=>{const [i,n]=cellAxis(c,axis);return i+n;}));
    for(const c of fragment){
      if(localColumn && c!==localColumn.cell)continue;
      const [i,n]=cellAxis(c,axis),line=horizontal?c.x+c.w:c.y+c.h;
      const start=horizontal?c.y:c.x,end=start+(horizontal?c.h:c.w),boundary=i+n;
      if(Math.abs(point-line)>tolerance||cross<=start+tolerance||cross>=end-tolerance||boundary<=0)continue;
      let edgeStart=start,edgeEnd=end;
      const sharedTrackPreview=completeTrack&&boundary!==max;
      const scope=boundary!==max&&selection.kind==='cells'&&selection.phase!==3&&
        (sharedTrackPreview||horizontal) ? selectedEdgeScope(all,selection,axis,c) : undefined;
      if(localColumn && (scope?.intent!=='cellRowBoundary'||scope.rangeEnd))continue;
      if(completeTrack&&!sharedTrackPreview&&!trial)continue;
      if(sharedTrackPreview){
        const along=(o:CellBox)=>horizontal?o.x:o.y;
        const extent=(o:CellBox)=>horizontal?o.w:o.h;
        const across=(o:CellBox)=>horizontal?o.y:o.x;
        const length=(o:CellBox)=>horizontal?o.h:o.w;
        const adjacent=fragment.filter(o=>cellAxis(o,axis)[0]===boundary&&Math.abs(along(o)-line)<=tolerance);
        if(!adjacent.some(o=>cross>across(o)+tolerance&&cross<across(o)+length(o)-tolerance))continue;
        const ending=scope?.members ?? fragment.filter(o=>{const [s,n]=cellAxis(o,axis);
          return s+n===boundary&&Math.abs(along(o)+extent(o)-line)<=tolerance;});
        edgeStart=Math.min(...ending.map(across));
        edgeEnd=Math.max(...ending.map(o=>across(o)+length(o)));
      }else if(localRow){
        if(selected!==c||boundary===max||all.filter(o=>o.cellIdx===c.cellIdx).length!==1)continue;
        const adjacent=fragment.filter(o=>o.row===boundary&&o.col<c.col+c.colSpan&&o.col+o.colSpan>c.col);
        if(adjacent.length===0||adjacent.some(o=>o.col<c.col||o.col+o.colSpan>c.col+c.colSpan||
            Math.abs(o.y-line)>tolerance||all.filter(f=>f.cellIdx===o.cellIdx).length!==1))continue;
      }else if(splitRow){
        // A physical page cut is not a shared boundary between logical rows.
        const upper=fragment.filter(o=>o.row===c.row);
        const lower=fragment.filter(o=>o.row===boundary);
        if(boundary===max||upper.length!==lower.length||
          upper.some(o=>Math.abs(o.y+o.h-line)>tolerance)||
          upper.some(o=>!lower.some(n=>n.col===o.col&&n.colSpan===o.colSpan&&Math.abs(n.y-line)<=tolerance)))continue;
        const rowIds=new Set([...upper,...lower].map(o=>o.cellIdx));
        if(all.some(o=>o.pageIndex!==page&&rowIds.has(o.cellIdx)))continue;
        edgeStart=Math.min(...upper.map(o=>o.x));
        edgeEnd=Math.max(...upper.map(o=>o.x+o.w));
      }
      if(fragment.some(o=>{
        const along=horizontal?o.x:o.y, across=horizontal?o.y:o.x;
        return point>=along-tolerance&&point<=along+(horizontal?o.w:o.h)+tolerance&&
          (Math.abs(cross-across)<=tolerance||Math.abs(cross-across-(horizontal?o.h:o.w))<=tolerance);
      }))continue;
      if(splitRow&&!p.ancestors?.length){
        const coreEdge=readSplitTableRowEdge(a,p,page,c.cellIdx);
        if(coreEdge&&coreEdge.role!=='sharedRow')continue;
      }
      const owner=scope?.owner??{...p,cell:c.cellIdx,cellPara:0,offset:0};
      const intent=scope?.intent??(localRow?'localRowBoundary':boundary===max?'outerBoundary':'internalBoundary');
      const edge:NativeResizeEdge={owner,page,axis,boundary,intent,...(scope?.rangeEnd?{rangeEnd:scope.rangeEnd}:{}),
        ...(sharedTrackPreview?{sharedTrackPreview:true as const}:{})};
      hits.push({edge,line,start:edgeStart,end:edgeEnd,cell:c});
    }
  }
  return hits.length===1?hits[0]:undefined;
}

// A valid incremental gesture can reach an immovable edge. Keep the reason
// in the trace, but do not conflate a bounded step with an invalid owner,
// stale receipt, protection or a failed integrity check.
const planStops = new Set(['contentWidthFloor','contentHeightFloor','exceedsFrame','invalidDimension']);
const placementStops = new Set(['postLayoutChildAnchorMoved','postLayoutContentClip','postLayoutClipOrFragment',
  'postLayoutWidthAnchorMoved','splitPostLayoutFlowChanged']);
type ResizeNotice = { id: string; revision: number; visibility: TrackVisibility };
function report(status:string,request:Request,detail?:unknown,notice?:ResizeNotice){
  if(typeof document==='undefined')return;
  const eventDetail={status,request:structuredClone(request),detail:structuredClone(detail),notice};
  // Observers cannot run inside the plan/apply transaction or influence its target.
  queueMicrotask(()=>document.dispatchEvent(new CustomEvent('rhwp:table-track-resize',{detail:eventDetail})));
}
function edgeFrame(edge:NativeResizeEdge,delta:number):TrackSelection {
  const {owner,page,axis,rangeEnd,intent,boundary}=edge;
  return {owner,page,axis,rangeEnd,delta,selectedOwners:[],useRenderedRows:false,
    pointer:edge.sharedTrackPreview,intent:{intent,boundary,delta}};
}
export function previewSharedTrackBoundary(a:RhwpAdapter,edge:NativeResizeEdge,delta:number) {
  const d=port(a);
  if(!d||!edge.sharedTrackPreview)throw refusal('unboundCore');
  const {request}=bindTrackRequest(a,undefined,edgeFrame(edge,delta));
  const raw=d.oneditResizeTableTracksV1(JSON.stringify({mode:'plan',...request}));
  const reply=readTrackOutcome(JSON.parse(raw),request);
  if(reply.status==='unchanged'||reply.status==='refused'&&planStops.has(reply.reason))return {delta:0};
  if(reply.status==='refused')return {delta:0,refused:true as const};
  if(reply.status!=='planned'||typeof reply.plan.boundaryDeltaHU!=='number'||
      !Number.isSafeInteger(reply.plan.boundaryDeltaHU))throw refusal('invalidReceipt');
  return {delta:reply.plan.boundaryDeltaHU,plan:reply.plan};
}

export function prepareNativeTrackResize(a:RhwpAdapter,s:Selection,c:ResizeOptions,
  readSelectedBoxes?:()=>readonly CellBox[],hitPage?:number){
  const trial=tableTrackResizeOptIn();
  const gesture=trackGesture(s,c,trial);
  const {stepKey,selectedColumnKey,plannerAvailable}=gesture;
  const d=plannerAvailable?port(a):undefined;
  if(!d){
    if(c.nativeEdge)throw refusal('unboundCore');
    if((c.splitRowKey&&c.height<0||c.splitRangeKey&&s.kind==='cells'&&s.anchor.cell!==s.focus.cell)&&
      s.kind==='cells'&&s.focus.kind==='cell'&&
      !s.focus.ancestors?.length&&new Set(a.cells(s.focus).map(x=>x.pageIndex)).size>1)
      throw refusal('unboundCore');
    return;
  }
  if(s.focus.kind!=='cell'||c.cellOnly)return;
  if(!c.nativeEdge&&(!c.nativeTrackKeys||s.kind!=='cells'))return;
  const measurement=trackMeasurement(c,stepKey);
  if(!measurement)return;
  const {axis,coarseCut}=measurement;
  const selection=resolveTrackFrame(a,d,s,c,gesture,s.focus,measurement,trial,readSelectedBoxes,hitPage);
  if(!selection || 'unchanged' in selection)return selection;
  const {owner,page,directCut}=selection;
  if(a.transientEdit||a.hasPendingLocalBodyFlow())throw refusal('unsettledLayout');
  if(coarseCut&&!directCut){a.assertEditable(owner);return {unchanged:true} as const;}
  const {request,revalidate}=bindTrackRequest(a,c,selection);
  const reply=executeTrack(a,{mode:'plan',...request});
  if(reply.status==='refused'){
    if(owner.ancestors?.length&&['unavailableFrame','splitOrMovedFrame','incompleteFrame','unprovenFragmentAncestor'].includes(reply.reason)){
      const rowStep=(value:number)=>splitRowStep(c,axis,value);
      if(request.intent==='cellRowBoundary'&&axis==='column'&&c.nativeEdge&&!c.nativeEdge.sharedTrackPreview&&
          !request.rangeEnd&&singleChildBlock(s,owner)&&request.delta%hancomTrackStepHU===0){
        const child=prepareNestedTrackResize(a,owner,page,{axis,index:request.boundary-1,delta:request.delta,local:true});
        if(child)return child;
      }else if(request.intent==='selectedTracks'&&request.tracks.length===1){
        const [{track,delta}]=request.tracks;
        const child=prepareNestedTrackResize(a,owner,page,{axis,index:track,delta:rowStep(delta)});
        if(child)return child;
      }else if((request.intent==='stepSelectionRows'||request.intent==='resizeSelectionRows')&&
          !request.rangeEnd&&s.kind==='cells'&&s.anchor.cell===owner.cell){
        const box=a.cells(owner).find(cell=>cell.pageIndex===page&&cell.cellIdx===owner.cell);
        if(box?.rowSpan===1){
          const child=prepareNestedTrackResize(a,owner,page,{axis:'row',index:box.row,delta:rowStep(request.delta)});
          if(child)return child;
        }
      }else if(request.intent==='selectionRange'&&axis==='column'&&selectedColumnKey&&
          s.kind==='cells'&&s.anchor.kind==='cell'&&s.anchor.cell===owner.cell){
        const box=a.cells(owner).find(cell=>cell.pageIndex===page&&cell.cellIdx===owner.cell);
        if(box&&box.colSpan>1&&request.delta%box.colSpan===0){
          const child=prepareNestedTrackResize(a,owner,page,{axis,index:box.col,count:box.colSpan,delta:request.delta/box.colSpan});
          if(child)return child;
        }
      }
    }
    if(planStops.has(reply.reason)){
      report('unchanged',request,reply.reason);
      return {unchanged:true} as const;
    }
    report(reply.status,request,reply.reason);throw refusal(reply.reason);
  }
  if(reply.status==='unchanged'){
    report(reply.status,request);return {unchanged:true} as const;
  }
  if(reply.status!=='planned')throw refusal('invalidReceipt');
  const plan=reply.plan;
  if(c.nativeEdge?.sharedTrackPreview&&!sameTrackPlan(plan,c.nativeEdgePlan))throw refusal('stalePlan');
  if(directCut&&plan.directCutHeight!==true)throw splitTableResizeRefusal();
  return plannedTrack(a,request,plan,revalidate);
}

type TrackSelection = {
  owner:Cell; rangeEnd?:Cell; selectedOwners:Cell[]; page:number; axis:Axis; delta:number;
  useRenderedRows:boolean; intent?:TrackIntent; directCut?:boolean; pointer?:true;
  selectedColumnKey?:boolean;
};
type TrackGesture=ReturnType<typeof trackGesture>;
type Measurement=NonNullable<ReturnType<typeof trackMeasurement>>;
type Block=Extract<Selection,{kind:'cells'}>;
type SelectedBoxes=()=>readonly CellBox[];
type FrameChoice=TrackSelection | {readonly unchanged:true} | ReturnType<typeof prepareInlineTableRecovery> | undefined;

// Frame choice has no authority to mutate. Split selections, a whole table,
// a split row and an ordinary block each own a different coordinate space.
function resolveTrackFrame(a:RhwpAdapter,d:CorePort,s:Selection,c:ResizeOptions,gesture:TrackGesture,
  owner:Cell,measurement:Measurement,trial:boolean,readSelectedBoxes?:SelectedBoxes,hitPage?:number):FrameChoice {
  const {axis,delta,coarseCut}=measurement;
  const {selectedRows,boundaryKey,explicitTrack}=gesture;
  if(c.nativeEdge){
    const edge=c.nativeEdge;
    if(edge.axis!==axis||!sameTable(owner,edge.owner))throw refusal('invalidTarget');
    return edgeFrame(edge,delta);
  }
  if(s.kind!=='cells'||s.anchor.kind!=='cell'||!sameTable(owner,s.anchor))return;
  const grid=a.cells(owner);
  const root=!owner.ancestors?.length;
  const splitRoot=root&&rootTableIsSplit(d,owner);
  const oneSplitRow=splitRoot&&selectedRows&&c.splitRowKey&&s.anchor.cell===owner.cell;
  if(root&&!splitRoot){
    const focusFrame=grid.find(box=>box.cellIdx===owner.cell);
    const paper=focusFrame&&bodyPageBounds(a.readLayout('getPageInfo',focusFrame.pageIndex));
    if(focusFrame&&paper&&grid.some(box=>box.pageIndex===focusFrame.pageIndex&&box.y+box.h>paper.bottom+.2)){
      // A clipped inline object cannot fit on any page of this body.
      const table=a.readModel('getTableProperties',owner.sec,owner.para,owner.control);
      if(table.treatAsChar&&huToPixels(table.tableHeight, a.doc.getDpi())>paper.bottom-paper.top+.2){
        if(c.splitRowKey&&axis==='row'&&delta<0&&!coarseCut&&!c.redistribute&&s.anchor.cell===owner.cell){
          // The native planner checks object and ancestor protection before
          // reporting the clipped frame. Never repair a protected target.
          const target=a.captureParagraph(owner);
          const proof=executeTrack(a,{
            mode:'plan',section:target.sectionIndex,root:target.parentParaIndex,
            path:target.path,targetId:target.targetId,page:focusFrame.pageIndex,
            axis:'row',intent:'resizeSelectionRows',delta,
          });
          if(proof.status==='refused'){
            if(proof.reason!=='clippedBefore')throw refusal(proof.reason);
            const repair=prepareInlineTableRecovery(a,owner);
            if(repair)return repair;
          }
        }
        throw refusal('clippedBefore');
      }
    }
  }
  // The physical split-row planner, not the older single-frame command,
  // owns a Ctrl step on one row of a continuing table.
  if(!trial&&!explicitTrack&&splitRoot&&!oneSplitRow){
    if(c.splitRowKey&&c.height<0||c.splitRangeKey&&s.anchor.cell!==owner.cell)
      throw refusal('unboundCore');
    return;
  }
  const splitRange=splitRoot&&axis==='row'&&s.anchor.cell!==owner.cell&&!boundaryKey;
  if(splitRange)return splitRangeFrame(a,s,c,grid,delta,readSelectedBoxes,hitPage);
  if(c.splitRowKey&&axis==='row'&&delta<0&&splitRoot&&
      (!hasSplitTableFrames(owner,grid)||s.phase===3||s.anchor.cell!==owner.cell||c.redistribute))
    throw splitTableResizeRefusal();
  if(s.phase===3&&grid.length!==1)
    return wholeTableFrame(owner,grid,c,measurement,gesture.wholeRowStep&&!splitRoot,readSelectedBoxes);
  const current=grid.filter(x=>x.cellIdx===owner.cell);
  if(axis==='row'&&s.phase!==3&&s.anchor.cell===owner.cell&&!c.redistribute&&hasSplitTableFrames(owner,grid))
    return splitRowFrame(a,s,c,grid,current,measurement,hitPage);
  return focusedFrame(a,s,c,gesture,grid,current,splitRoot,measurement,readSelectedBoxes,hitPage);
}

function splitRangeFrame(a:RhwpAdapter,s:Block,c:ResizeOptions,grid:readonly CellBox[],delta:number,
  readSelectedBoxes?:SelectedBoxes,hitPage?:number):TrackSelection {
  const owner=s.focus;
  if(s.phase!==2 || c.redistribute || !hasSplitTableFrames(owner,grid))throw splitTableResizeRefusal();
  if(c.nativeTrackMenu){
    const boxes=readSelectedBoxes?.()??[];
    const ids=new Set(boxes.map(x=>x.cellIdx));
    const pages=new Set(boxes.filter(x=>x.cellIdx===owner.cell).map(x=>x.pageIndex));
    const frames=[...pages].filter(p=>(hitPage===undefined||p===hitPage)&&
      new Set(boxes.filter(x=>x.pageIndex===p).map(x=>x.cellIdx)).size===ids.size);
    if(ids.size<2||!ids.has(owner.cell)||!ids.has(s.anchor.cell)||frames.length!==1)
      throw refusal('unownedRangeFrame');
    const selectedOwners=[...ids].filter(cell=>cell!==owner.cell&&cell!==s.anchor.cell)
      .map(cell=>({...owner,cell,cellPara:0,offset:0}));
    return {owner,rangeEnd:s.anchor,axis:'row',delta,page:frames[0],selectedOwners,useRenderedRows:true};
  }
  if(!c.splitRangeKey)throw splitTableResizeRefusal();
  if(a.transientEdit||a.hasPendingLocalBodyFlow())throw refusal('unsettledLayout');
  const {rowCount,colCount}=a.readLayout('getTableDimensions',owner.sec,owner.para,owner.control);
  const ends=grid.filter(x=>x.cellIdx===owner.cell||x.cellIdx===s.anchor.cell);
  const f=ends.find(x=>x.cellIdx===owner.cell),t=ends.find(x=>x.cellIdx===s.anchor.cell);
  if(ends.length!==2||!f||!t||f.pageIndex!==t.pageIndex||
    (hitPage!==undefined&&hitPage!==f.pageIndex))throw refusal('unownedRangeFrame');
  const first=Math.min(f.row,t.row),last=Math.max(f.row,t.row),count=last-first+1;
  const frame=grid.filter(x=>x.row>=first&&x.row<=last);
  if(!Number.isSafeInteger(rowCount)||!Number.isSafeInteger(colCount)||colCount<1||
    !Number.isSafeInteger(first)||first<1||last!==rowCount-1||count<2||count>3||
    Math.min(f.col,t.col)!==0||Math.max(f.col,t.col)!==colCount-1||
    grid.some(x=>x.rowSpan!==1||x.colSpan!==1)||
    frame.length!==count*colCount||new Set(frame.map(x=>x.cellIdx)).size!==frame.length||
    new Set(frame.map(x=>`${x.row}:${x.col}`)).size!==frame.length||
    frame.some(x=>x.pageIndex!==f.pageIndex||!Number.isSafeInteger(x.row)||
      !Number.isSafeInteger(x.col)||x.col<0||x.col>=colCount))
    throw splitTableResizeRefusal();
  const selectedOwners=frame.filter(x=>x!==f&&x!==t)
    .map(x=>({...owner,cell:x.cellIdx,cellPara:0,offset:0}));
  return {owner,rangeEnd:s.anchor,axis:'row',delta,page:f.pageIndex,selectedOwners,useRenderedRows:false};
}

function wholeTableFrame(owner:Cell,grid:readonly CellBox[],c:ResizeOptions,{axis,delta}:Measurement,
  useRenderedRows:boolean,readSelectedBoxes?:SelectedBoxes):TrackSelection|undefined {
  // F5 phase 3 is the entire table, not the caret's (often identical)
  // anchor/focus pair. Bind a complete, ordinary, single-page root grid.
  // All other scopes retain their existing admission and refusal.
  if(axis!=='row'||(!useRenderedRows&&delta<=0)||c.redistribute||cellPath(owner).length!==1)return;
  const members=readSelectedBoxes?.();
  const framePage=grid[0]?.pageIndex;
  if(framePage===undefined||!members||members.length!==grid.length||
      new Set(grid.map(x=>x.cellIdx)).size!==grid.length||
      new Set(members.map(x=>x.cellIdx)).size!==grid.length||
      members.some(x=>!grid.some(g=>g.cellIdx===x.cellIdx&&g.pageIndex===x.pageIndex))||
      grid.some(x=>x.pageIndex!==framePage||x.rowSpan!==1||x.colSpan!==1||
        !Number.isSafeInteger(x.row)||!Number.isSafeInteger(x.col)||x.row<0||x.col<0))return;
  const rows=Math.max(...grid.map(x=>x.row))+1,cols=Math.max(...grid.map(x=>x.col))+1;
  if(rows*cols!==grid.length||new Set(grid.map(x=>`${x.row}:${x.col}`)).size!==grid.length||
     !grid.some(x=>x.cellIdx===owner.cell))return;
  const first=grid.find(x=>x.row===0&&x.col===0)!;
  const last=grid.find(x=>x.row===rows-1&&x.col===cols-1)!;
  const asCell=(x:CellBox):Cell=>({...owner,cell:x.cellIdx,cellPara:0,offset:0});
  // A rendered step is already per row. Only the legacy range consumes a total.
  return {owner:asCell(first),rangeEnd:asCell(last),page:framePage,axis,
    delta:useRenderedRows?delta:trackTotalHU(delta,rows),
    selectedOwners:grid.filter(x=>x!==first&&x!==last).map(asCell),useRenderedRows};
}

function splitRowFrame(a:RhwpAdapter,s:Block,c:ResizeOptions,grid:readonly CellBox[],current:CellBox[],
  {axis,coarseCut,delta}:Measurement,hitPage?:number):FrameChoice {
  const owner=s.focus;
  if(a.transientEdit||a.hasPendingLocalBodyFlow())throw refusal('unsettledLayout');
  const frame=hitPage===undefined?(current.length===1?current[0]:undefined):
    current.find(x=>x.pageIndex===hitPage);
  if(!frame)throw refusal('splitPageUnconfirmed');
  assertSplitTrackEditable(a,owner,grid,frame,axis);
  const base={owner,axis,page:frame.pageIndex,selectedOwners:[],useRenderedRows:false};
  if(s.phase===1&&(c.nativeTrackMenu||(c.splitRowKey&&current.length===1)))
    return {...base,delta,intent:{intent:'resizeSelectionRows',delta}};
  let directCut=false;
  if(!c.splitRowKey||s.phase!==2)
    throw splitTableResizeRefusal();
  if(grid.some(x=>x.rowSpan!==1||x.colSpan!==1))throw refusal('unsupportedAffectedContent');
  const {rowCount,colCount}=a.readLayout('getTableDimensions',owner.sec,owner.para,owner.control);
  // Coarse steps target a closing fragment. A full row has no such
  // boundary. Do not redirect the gesture to a neighbouring split.
  if(coarseCut&&current.length===1)return {unchanged:true} as const;
  if(current.length!==1){
    if(!c.splitRangeKey||(!coarseCut&&Math.abs(delta)!==300)||hitPage!==frame.pageIndex||
      !isClosingCutRow(grid,frame,colCount)||a.rect(owner)?.pageIndex!==hitPage)
      throw splitTableResizeRefusal();
    directCut=true;
  }
  const cutPredecessor=!directCut&&c.splitRangeKey&&Math.abs(delta)===300&&
    precedesCutRow(grid,frame,rowCount,colCount);
  if(cutPredecessor)delta*=8;
  else if(delta<0&&!directCut){
    const row=grid.filter(x=>x.row===frame.row);
    const ids=new Set(row.map(x=>x.cellIdx));
    const preceding=grid.filter(x=>x.row===frame.row-1);
    // For a backward move, verify this is the first complete body row of
    // the continuation and that it won't empty that fragment. Core still
    // proves the actual partition change and checks clip/ink/fresh layout.
    const canReturn=frame.row>0&&frame.row<rowCount-1&&frame.pageIndex>0&&
      preceding.length===colCount&&new Set(preceding.map(x=>x.col)).size===colCount&&
      preceding.every(x=>x.pageIndex===frame.pageIndex-1&&Number.isSafeInteger(x.col)&&x.col>=0&&x.col<colCount)&&
      grid.some(x=>x.row===frame.row+1&&x.pageIndex===frame.pageIndex);
    if(!Number.isSafeInteger(rowCount)||rowCount<1||!Number.isSafeInteger(colCount)||colCount<1||
      !Number.isSafeInteger(frame.row)||(frame.row!==rowCount-1&&!canReturn)||
      row.length!==colCount||ids.size!==colCount||
      new Set(row.map(x=>x.col)).size!==colCount||
      row.some(x=>x.pageIndex!==frame.pageIndex||!Number.isSafeInteger(x.col)||x.col<0||x.col>=colCount)||
      grid.filter(x=>ids.has(x.cellIdx)).length!==colCount)
      throw splitTableResizeRefusal();
  }
  const intent:TrackIntent=directCut||cutPredecessor
    ? {intent:'selectedTracks',tracks:[{track:frame.row,delta}]}
    : {intent:'resizeSelectionRows',delta};
  return {...base,intent,directCut,delta};
}

function focusedFrame(a:RhwpAdapter,s:Block,c:ResizeOptions,{explicitTrack,selectedColumnKey,boundaryKey}:TrackGesture,
  grid:readonly CellBox[],current:CellBox[],splitRoot:boolean,{axis,delta}:Measurement,
  readSelectedBoxes?:SelectedBoxes,hitPage?:number):FrameChoice {
  const owner=s.focus;
  let selectedOwners:Cell[]=[], rangeEnd:Cell|undefined, intent:TrackIntent|undefined;
  // A step uses the current rendered caret frame after a layout revision.
  const focusPage=axis==='column'||boundaryKey||owner.ancestors?.length ? hitPage ?? (
    (explicitTrack&&splitRoot||owner.ancestors?.length)&&current.length>1
      ? a.rect(owner)?.pageIndex : undefined) : undefined;
  const occurrences=focusPage===undefined?current:
    current.filter(box=>box.pageIndex===focusPage);
  if(occurrences.length!==1)throw refusal('unownedFrame');
  const [start,count]=cellAxis(occurrences[0],axis);
  const page=occurrences[0].pageIndex;
  const useRenderedRows=axis==='row'&&!splitRoot&&!c.redistribute&&grid.every(box=>box.pageIndex===page);
  const explicitColumns=axis==='column'&&explicitTrack&&!c.redistribute;
  let selectedColumnCount=count;
  // Alt+arrow moves the focused cell's trailing shared edge in either
  // block direction. A track resize without redistribution uses the block.
  if(s.anchor.cell!==owner.cell&&!boundaryKey){
    const boxes=readSelectedBoxes?.()??[];
    const logical=explicitColumns&&(!owner.ancestors?.length||grid.every(box=>box.pageIndex===page))
      ? logicalColumnBlock(grid,boxes,s.anchor.cell,owner.cell) : undefined;
    const members=logical?.members??boxes;
    if(!logical){
      const byCell=new Map<number,CellBox|null>();
      for(const cell of grid)byCell.set(cell.cellIdx,byCell.has(cell.cellIdx)?null:cell);
      if(members.length<2||
          !members.some(x=>x.cellIdx===owner.cell)||!members.some(x=>x.cellIdx===s.anchor.cell)||
          new Set(members.map(x=>x.cellIdx)).size!==members.length||
          members.some(x=>byCell.get(x.cellIdx)?.pageIndex!==page||x.pageIndex!==page))
        throw refusal('unownedRangeFrame');
    }
    const oneTrack=count===1&&members.every(x=>{const [i,n]=cellAxis(x,axis);return i===start&&n===1;});
    if(c.redistribute&&!oneTrack)return;
    if(selectedColumnKey&&!logical&&!oneTrack)throw refusal('unownedRangeFrame');
    if(logical)selectedColumnCount=logical.columnCount;
    selectedOwners=members.filter(x=>x.cellIdx!==owner.cell)
      .map(x=>({...owner,cell:x.cellIdx,cellPara:0,offset:0}));
    if(!c.redistribute&&!oneTrack)rangeEnd=s.anchor;
  }else if(explicitColumns&&count>1){
    rangeEnd=s.anchor;
  }
  // A merged cell and a block of distinct cells both select logical columns.
  // The menu supplies a total; the shortcut applies the same step to each column.
  if(selectedColumnKey)delta=trackTotalHU(delta,selectedColumnCount);
  if(c.redistribute){
    if(c.redistribute!==(axis==='column'?'x':'y'))throw refusal('invalidDelta');
    const boundary=start+count;
    const max=Math.max(...grid.map(x=>{const [i,n]=cellAxis(x,axis);return i+n;}));
    if(boundary===max)return {unchanged:true} as const;
    intent={intent:'internalBoundary',boundary,delta};
  }else if(!rangeEnd){
    const host=owner.ancestors?.length===1&&owner.ancestors[0];
    // The last row of a whole two-row child shares the child's outer edge.
    // Type this key as an outer boundary only in its witnessed split parent;
    // Core still proves the exact owner, unchanged fragment and fresh output.
    const childOuter=axis==='row'&&c.splitRangeKey&&s.phase===2&&s.anchor.cell===owner.cell&&
      Math.abs(delta)===300&&host&&start===1&&count===1&&
      (hitPage===undefined||hitPage===page)&&a.rect(owner)?.pageIndex===page&&
      grid.length===4&&new Set(grid.map(x=>`${x.row}:${x.col}`)).size===4&&
      grid.every(x=>x.pageIndex===page&&x.rowSpan===1&&x.colSpan===1&&
        (x.row===0||x.row===1)&&(x.col===0||x.col===1))&&
      (()=>{const root:Cell={...owner,ancestors:undefined,control:host.controlIndex,
        cell:host.cellIndex,cellPara:host.cellParaIndex,offset:0};
        const frames=a.cells(root);
        return hasSplitTableFrames(root,frames)&&frames.some(x=>x.pageIndex===page&&x.cellIdx===root.cell);})();
    intent=childOuter?{intent:'outerBoundary',boundary:2,delta}:
      useRenderedRows?{intent:c.nativeTrackMenu?'resizeSelectionRows':'stepSelectionRows',delta}:
        {intent:'selectedTracks',tracks:[{track:start+count-1,delta}]};
  }
  return {owner,selectedOwners,rangeEnd,intent,page,axis,delta,useRenderedRows,selectedColumnKey};
}

// Cell geometry is resolved above. Bind the selected owners to live Core
// paragraph ids once and re-check them inside History immediately before use.
function bindTrackRequest(a:RhwpAdapter,c:ResizeOptions|undefined,selection:TrackSelection) {
  const {owner,rangeEnd,selectedOwners,page,axis,delta,useRenderedRows}=selection;
  let {intent}=selection;
  const checkTarget = (p: Cell) => {
    if (axis === 'row' && useRenderedRows && !p.ancestors?.length) a.assertTableRowSizeTarget(p);
    else a.assertEditable(p);
  };
  checkTarget(owner);
  const members=selectedOwners.map(p=>{
    checkTarget(p);
    return {p,target:a.captureParagraph(p)};
  });
  const target=a.captureParagraph(owner);
  let endpointTarget:ReturnType<RhwpAdapter['captureParagraph']>|undefined;
  if(rangeEnd){
    checkTarget(rangeEnd);
    const endpoint=a.captureParagraph(rangeEnd);
    if(endpoint.sectionIndex!==target.sectionIndex||endpoint.parentParaIndex!==target.parentParaIndex)
      throw refusal('invalidRangeEnd');
    endpointTarget=endpoint;
    const bound={path:endpoint.path,targetId:endpoint.targetId};
    if(intent?.intent==='cellRowBoundary'||intent?.intent==='localRowBoundary'){
      intent={...intent,rangeEnd:bound};
    }else{
      if(!c||intent)throw refusal('invalidRangeEnd');
      intent=useRenderedRows?{intent:c.nativeTrackMenu?'resizeSelectionRows':'stepSelectionRows',rangeEnd:bound,delta}:
          {intent:'selectionRange',rangeEnd:bound,delta};
    }
  }
  if(!intent)throw refusal('invalidIntent');
  // A Windows Ctrl+arrow steps each selected track by the same physical unit.
  // Menu deltas already express the total over the selection.
  if(c&&intent.intent==='stepSelectionRows')
    intent={...intent,delta:splitRowStep(c,'row',intent.delta)};
  const motion=selection.selectedColumnKey?{selectionStep:hancomTrackStepHU}:
    !isSharedBoundary(intent.intent)?{}:
    selection.pointer?{dragStep:hancomTrackStepHU}:
    c?.nativeTrackStepKey?{keyStep:hancomTrackStepHU}:{};
  const request={section:target.sectionIndex,root:target.parentParaIndex,path:target.path,
    targetId:target.targetId,page,axis,...intent,...motion} satisfies Request;
  const revalidate = () => {
    checkMember(a,owner,target,checkTarget);
    if(rangeEnd && endpointTarget) checkMember(a,rangeEnd,endpointTarget,checkTarget);
    for(const {p,target} of members) checkMember(a,p,target,checkTarget);
  };
  return {request,revalidate};
}

function checkMember(a:RhwpAdapter,p:Cell,target:ReturnType<RhwpAdapter['captureParagraph']>,checkTarget:(p:Cell)=>void){
  const current=a.captureParagraph(p);
  if(current.targetId!==target.targetId || current.sectionIndex!==target.sectionIndex ||
      current.parentParaIndex!==target.parentParaIndex || !sameCellPath(current.path,target.path))
    throw refusal('stalePlan');
  checkTarget(p);
}

// Use the ordinary Adapter dispatch to retire update/view projections.
function executeTrack(a:RhwpAdapter,wire:Request & ({mode:'plan'}|{mode:'apply';expectedPlan:Record<string,unknown>})) {
  return readTrackOutcome(a.call('oneditResizeTableTracksV1',JSON.stringify(wire)),wire);
}

// Only this receipt may be applied, against the same document and owners.
// False is a stop *inside* History. It must roll back the complete snapshot.
function plannedTrack(a:RhwpAdapter,request:Request,plan:Record<string,unknown>,revalidate:()=>void) {
  const doc=a.doc,id=a.documentId,revision=a.revision;
  report('planned',request,plan);
  return {unchanged:false,apply():false|void{
    if(doc!==a.doc||id!==a.documentId||revision!==a.revision||a.transientEdit)throw refusal('stalePlan');
    revalidate();
    const done=executeTrack(a,{mode:'apply',...request,expectedPlan:plan});
    // Core has rejected this geometry. The surrounding History transaction
    // must restore its snapshot before this can be treated as unchanged.
    if(done.status==='refused'&&(placementStops.has(done.reason)||planStops.has(done.reason))){
      report('unchanged',request,done.reason);
      return false;
    }
    if(done.status==='refused'){report(done.status,request,done.reason);throw refusal(done.reason);}
    if(done.status!=='applied'||!sameTrackPlan(done.plan,plan))throw refusal('invalidReceipt');
    // A failed transaction will never reach this revision. Bind the message
    // to the completed edit, not to an earlier drag preview or a different tab.
    report('applied',request,done.plan,done.visibility && {id,revision:revision+1,visibility:done.visibility});
  }} as const;
}
