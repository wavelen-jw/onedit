import { bodyParagraphIndex } from "./body-paragraph-owners.js";
import type {RhwpAdapter} from './adapter.js';
import {cellPath,nested,type Position} from './model.js';

// A paragraph owns its inline slots even when the object grip is locked.
// Keep the frequent handle query local to the paragraph. Older readers and
// floating objects still need the section-aware control owner.
export function bodyTableSlots(a:RhwpAdapter,p:Position):readonly {controlIndex:number;offset:number;locked?:boolean}[] {
  return typeof a.doc.getBodyInlineTableOffsets==='function'
    ? a.readModel('getBodyInlineTableOffsets',p.sec,p.para) : a.inline(p);
}
export function tableObjectAccess(a:RhwpAdapter,p:Position){
  if(p.kind!=='cell'||p.textbox)return {inline:false,reason:'표 안에 커서를 놓으세요.'};
  if(nested(p))return {inline:false,reason:''}; // child handles use the existing cell-path policy
  const slot=bodyTableSlots(a,p).find(t=>t.controlIndex===p.control);
  let locked=slot?.locked;
  if(locked===undefined){
    const para=bodyParagraphIndex(a,p);
    const owner=a.readModel('getControls').find(c=>c.list===0 && c.para===para && c.controlIndex===p.control);
    if(owner?.ctrlId!=='tbl')return {inline:!!slot,reason:'표 개체의 소유 문단을 확인할 수 없습니다.'};
    locked=!!owner.props.Lock;
  }
  return {inline:!!slot,reason:locked?'잠긴 표는 개체로 선택할 수 없습니다. 셀 안에서 편집하세요.':''};
}
export function requireSelectableTable(a:RhwpAdapter,p:Position){
  const {reason}=tableObjectAccess(a,p);
  if(reason)throw Error(reason);
}

export class UnsupportedTableOperation extends Error {
 constructor(readonly code:string,message:string){super(message);this.name='UnsupportedTableOperation';}
}
const stepLimits=new Set(['resize-parent-bound','resize-whole-width-min','resize-neighbor-floor',
 'resize-track-exceedsFrame','resize-track-contentHeightFloor','resize-track-contentWidthFloor']);
export function isResizeStop(error:unknown){
 return error instanceof UnsupportedTableOperation && stepLimits.has(error.code);
}
export function tableCaptureRefusal(a:RhwpAdapter,p:Position,kind:'cells'|'table'='table'){
 if(p.kind!=='cell')return;
 const path=cellPath(p),last=path[path.length-1],parent=path.length>1?a.fromPath(p.sec,p.para,path.slice(0,-1),0):{kind:'body' as const,sec:p.sec,para:p.para,offset:0};
 const list=parent.kind==='cell'?a.list(parent).listId:0;
 const para=parent.kind==='cell'?parent.cellPara:bodyParagraphIndex(a, p);
 const controls=a.readModel('getControls').filter(c=>c.list===list&&c.para===para);
 // Only the fixed immutable Cells capture can detach its exact table owner.
 // Whole-table mixed-host capture retains its existing separate policy. Native
 // revision, span and resource checks still decide whether a fragment is safe.
 if(kind==='cells'&&a.heightCandidateIdentified&&controls.some(c=>c.controlIndex===last.controlIndex&&c.ctrlId==='tbl'))return;
 if(a.text(parent)!==''||controls.length!==1||last.controlIndex!==0)
  return new UnsupportedTableOperation('clipboard-cohabiting-table-host','글자·다른 개체와 같은 문단에 있는 표의 부분 셀 복사는 아직 지원하지 않습니다.');
}
export function wholeInlineCellBlock(a:RhwpAdapter,s:import('./model.js').Selection,cells:readonly {cellIdx:number}[]){
 if(s.kind!=='cells'||s.focus.kind!=='cell'||s.focus.ancestors?.length||!cells.length)return;
 const all=new Set(a.cells(s.focus).map(c=>c.cellIdx));
 if(all.size!==cells.length||cells.some(c=>!all.has(c.cellIdx)))return;
 return a.inline(s.focus).find(t=>t.controlIndex===s.focus.control);
}
// Only explicit capability refusals reach this path. RPC/save/validation errors
// keep the ordinary error UI; no string-wide exception filter is used.
export function recordTableRefusal(doc:Document,error:UnsupportedTableOperation,selection:unknown){
 const detail={code:error.code,reason:error.message,selection};
 console.debug('rhwp:table-capability',detail);
 doc.dispatchEvent(new CustomEvent('rhwp:table-capability',{detail}));
}

/** Only explicit table operation refusals use this notice; other errors
 * keep their normal error/report path. No extra reads of the document. */
export function tableOperationNotice(error:unknown) {
 if(!(error instanceof UnsupportedTableOperation))return;
 switch(error.code){
  case 'resize-drag-layout-pending':return '글꼴과 페이지 표시가 끝난 뒤 표 경계를 다시 끌어 주세요.';
  case 'resize-drag-stale':return '표나 화면이 바뀌었습니다. 다시 끌어 주세요.';
  case 'resize-frame-rollback':return '다른 행도 함께 바뀔 수 있어 표의 크기를 그대로 두었습니다.';
  case 'resize-parent-bound':return '표가 문서 여백을 넘도록 늘릴 수 없습니다.';
  case 'resize-track-splitPostLayoutFlowChanged':return '표나 주변 문단의 배치가 달라질 수 있어 크기를 변경하지 않았습니다.';
  case 'resize-track-splitPageUnconfirmed':return '조절할 행을 화면에서 다시 선택해 주세요.';
  case 'resize-track-split-table':return '여러 쪽에 걸친 표는 현재 크기를 조절할 수 없습니다.';
  case 'resize-track-exceedsFrame':return '표가 현재 쪽이나 상위 셀의 가용 공간을 넘어서 크기를 바꾸지 않았습니다.';
  case 'resize-track-clippedBefore':return '표가 이미 쪽이나 상위 셀의 범위를 벗어나 있습니다. 표 배치를 조정한 뒤 크기를 바꿔 주세요.';
  case 'resize-track-contentWidthFloor':
  case 'resize-track-contentHeightFloor':return '셀 내용을 유지하려면 더 줄일 수 없습니다.';
  case 'resize-track-staleTarget':
  case 'resize-track-stalePlan':
  case 'resize-track-unsettledLayout':return '표나 화면이 바뀌었습니다. 다시 조절해 주세요.';
  case 'resize-track-protectedDocument':
  case 'resize-track-protectedTarget':
  case 'resize-track-protectedAffectedCell':return '보호된 문서나 셀에 영향을 주는 크기 변경은 할 수 없습니다.';
  case 'resize-whole-width-min':return '내용이 잘리지 않도록 더 줄일 수 없습니다.';
  case 'table-structure-unsupported':return '선택한 셀은 이 방법으로 변경할 수 없습니다.';
  default:
   if(error.code.startsWith('resize-')||error.code.startsWith('local-'))
    return '선택한 셀의 크기를 이 방법으로 조절할 수 없습니다.';
 }
}
