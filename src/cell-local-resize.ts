import type {Interaction} from './interaction.js';
import type {Command,Selection} from './model.js';
import {selectedEdgeScope} from './table-edge-scope.js';
import {assertBoundaryTable} from './table-boundary.js';
import {hancomTrackStepHU, hasNativeTrackResize} from './table-track-resize.js';
import {sameFormatTarget} from './integration/a-format-input-guard.js';
type Resize=Extract<Command,{type:'resize'}>;
// One-use admission proof for the existing noAdjust/source check. Not a document
// cache: revision, exact selection and delta must still agree before History.
const proofs=new WeakMap<Interaction,{capture:ReturnType<Interaction['capture']>;command:string}>();
// Shift+arrow and the cell menu move the trailing edge of the selected
// rectangle. Capture the same perpendicular extent as a pointer on that edge.
export function localBoundaryCommand(editor:Interaction,command:Resize,s:Selection):Resize|undefined {
 if(!command.cellOnly||!command.redistribute||s.kind!=='cells'||s.phase===3||
    s.focus.ancestors?.length||!hasNativeTrackResize(editor.adapter))return;
 const boxes=editor.adapter.cells(s.focus);
 const axis=command.redistribute==='x'?'column':'row';
 const scope=selectedEdgeScope(boxes,s,axis);
 if(!scope)return;
 const {owner,boundary,intent,rangeEnd,members}=scope;
 const page=members[0].pageIndex;
 if(members.some(c=>c.pageIndex!==page)||boxes.some(c=>c.pageIndex!==page&&
   (axis==='column'||members.some(m=>m.cellIdx===c.cellIdx)))) return;
 if(!boxes.some(c=>c.pageIndex===page&&(axis==='column'?c.col:c.row)===boundary))return;
 return {type:'resize',width:command.width,height:command.height,nativeTrackStepKey:command.nativeTrackStepKey,nativeEdge:{
   owner,page,axis,intent,boundary,...(rangeEnd?{rangeEnd}:{})}};
}
export async function authorizeLocalResize(editor:Interaction,command:Resize){
 const captured=editor.capture();
 if(captured.selection.kind!=='cells'||captured.selection.focus.kind!=='cell')throw Error('F5로 조절할 셀을 선택하세요.');
 // An independent cell step needs a single movable shared edge. Without
 // one, never fall back to moving a whole row or a parent table.
 const p=captured.selection.focus;
 editor.adapter.assertEditable(p);
 const native=localBoundaryCommand(editor,command,captured.selection);
 if(!native && !editor.hasLocalResizeEdge(command))return;
 await assertBoundaryTable(editor,p,native?.nativeEdge);
 if(!sameFormatTarget(captured,editor.capture()))throw Error('표 제한 조회 중 문서·선택이 변경되어 현재 셀 조절을 취소했습니다.');
 if(!native)proofs.set(editor,{capture:captured,command:JSON.stringify(command)});
 return {captured,command:native ?? command};
}
export function assertLocalResizeProof(editor:Interaction,command:Resize,consume=false){
 const proof=proofs.get(editor);
 if(!proof||proof.command!==JSON.stringify(command)||!sameFormatTarget(proof.capture,editor.capture()))throw Error('현재 셀의 정확한 표 제한을 먼저 확인하세요.');
 if(consume)proofs.delete(editor);
}
export const localResizeCommand=(id:string):Resize|undefined=>{
 const step=hancomTrackStepHU;
 const delta=({left:[-step,0],right:[step,0],up:[0,-step],down:[0,step]}as Record<string,number[]>)[id];
 if(delta)return{type:'resize',cellOnly:true,nativeTrackStepKey:true,redistribute:delta[0]?'x':'y',width:delta[0],height:delta[1]};
};
