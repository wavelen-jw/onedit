import type {RhwpAdapter} from '../adapter.js';
import {AiNativeError,type AiNativeRange} from '../ai-native-range.js';
import type {TargetEntry,TargetWindow} from '../ai-host-v1/wire.js';
import type {Position,Selection} from '../model.js';
import {AIError,exact,limits,need,sameBinding,type Binding} from './contract.js';
import {characterSummary} from './selection.js';

type Handle={selection:Selection;text:string;binding:Binding;expiresAt:number};

// Never expose native paragraph addresses. One bounded window lives in one session.
export class TargetIndex {
 private handles=new Map<string,Handle>();
 clear(){this.handles.clear()}
 resolve(id:string,binding:Binding,now:number){
  const t=this.handles.get(id);
  if(!t||!sameBinding(t.binding,binding)||now>=t.expiresAt)
   throw new AIError('STALE_DOCUMENT','문단을 다시 조회하세요.','recapture');
  return t;
 }
 list(a:RhwpAdapter,native:AiNativeRange,binding:Binding,now:number,input:unknown){
  need(exact(input,['kind','start','count']),'INVALID_REQUEST','조회 조건을 확인하세요.');
  const {kind,start,count}=input as TargetWindow;
  need((kind==='body'||kind==='cell')&&Number.isSafeInteger(start)&&start>=1&&start<=100000&&
   Number.isSafeInteger(count)&&count>=1&&count<=8,'INVALID_REQUEST','조회 범위를 확인하세요.');
  const entries:TargetEntry[]=[], handles=new Map<string,Handle>();
  const expiresAt=now+limits.snapshotMs;
  let ordinal=0, more=false;
  for(const {anchor,cell} of positions(a,kind)){
   ordinal++;
   if(ordinal<start)continue;
   if(entries.length===count){more=true;break}
   const length=a.length(anchor);
   const unsupported={ordinal,cell,page:null,supported:false} as const;
   if(!length||length>limits.selection){entries.push(unsupported);continue}
   const selection:Selection={kind:'text',anchor,focus:{...anchor,offset:length}};
   try{
    const {text,format}=native.describeTarget(selection);
    let page:number|null=null;
    try{const n=a.rect(anchor).pageIndex;if(Number.isSafeInteger(n)&&n>=0&&n<a.pageCount)page=n+1}catch{/* Page is advisory only. */}
    const id=crypto.randomUUID();
    handles.set(id,{selection,text,binding,expiresAt});
    entries.push({ordinal,cell,page,id,supported:true,text,format:characterSummary(format)});
   }catch(e){
    if(!(e instanceof AiNativeError))throw e;
    entries.push(unsupported);
   }
  }
  this.handles=handles;
  return {binding,entries,expiresAt,more};
 }
}
function* positions(a:RhwpAdapter,kind:TargetWindow['kind']):Generator<{anchor:Position;cell:TargetEntry['cell']}>{
 if(kind==='body'){
  const sections=a.doc.getSectionCount();
  for(let sec=0;sec<sections;sec++){
   const count=a.doc.getParagraphCount(sec);
   for(let para=0;para<count;para++)yield {anchor:{kind:'body',sec,para,offset:0},cell:null};
  }
 }else{
  const lists=a.readModel('getCursorModel').lists;
  for(const l of lists){
   if(!l.isCell||l.hostListId!==0)continue;
   const first=a.listPosition(l,lists);
   if(first.kind!=='cell'||l.row===undefined||l.col===undefined||l.rowSpan===undefined||l.colSpan===undefined)
    throw new AIError('UNSUPPORTED_SELECTION','셀 구조를 확인할 수 없습니다.');
   const cell={row:l.row+1,column:l.col+1,rowSpan:l.rowSpan,columnSpan:l.colSpan};
   for(let cellPara=0;cellPara<l.paraCount;cellPara++)yield {anchor:{...first,cellPara},cell};
  }
 }
}
