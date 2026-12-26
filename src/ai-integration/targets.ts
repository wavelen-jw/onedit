import type {RhwpAdapter} from '../adapter.js';
import {AiNativeError,forbiddenRangeText,type AiNativeRange} from '../ai-native-range.js';
import type {CellLocation,TargetEntry,TargetWindow} from '../ai-host-v1/wire.js';
import type {Position,Selection} from '../model.js';
import {AIError,exact,isObject,limits,need,sameBinding,type Binding} from './contract.js';
import {characterSummary} from './selection.js';

type Handle={selection:Selection;text:string;binding:Binding;expiresAt:number};

// Let the authority distinguish a phrase lookup, without forwarding document text.
export function targetAuthorization(input:unknown){
 if(!isObject(input)||!Object.hasOwn(input,'exactText'))return input;
 const {exactText:_,...window}=input;
 return {...window,exactTextOnly:true};
}

const manualSelection=()=>new AIError('UNSUPPORTED_SELECTION','수정할 구절을 직접 선택하세요.','recapture');

// Never concatenate owners or build a list of all hits. Count even inaccessible
// matches (including nested cells) and overlapping literals such as "aa" in "aaa".
// Only run this check once a candidate is in the authorized window.
function requireUnique(a:RhwpAdapter,needle:string){
 let matches=0;
 function visit(p:Position){
  const text=a.text(p), first=text.indexOf(needle);
  if(first<0)return;
  if(++matches>1||text.indexOf(needle,first+1)>=0)throw manualSelection();
 }
 try{
  for(const {anchor} of positions(a,'body'))visit(anchor);
  const lists=a.readCursorModelForLookup().lists;
  for(const owner of lists){
   const p=a.listPosition(owner,lists);
   if(p.kind!=='cell')throw manualSelection();
   for(let cellPara=0;cellPara<owner.paraCount;cellPara++)visit({...p,cellPara});
  }
 }catch{
  // An unreadable owner cannot establish uniqueness. Do not guess.
  throw manualSelection();
 }
 if(matches!==1)throw manualSelection();
}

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
  need(exact(input,['kind','start','count'],['includeCellInfo','exactText']),'INVALID_REQUEST','조회 조건을 확인하세요.');
  const {kind,start,count,includeCellInfo,exactText}=input as TargetWindow;
  let phraseLength=0;
  if(exactText!==undefined){
   need(typeof exactText==='string'&&/[^\s\p{Cf}]/u.test(exactText)&&!forbiddenRangeText.test(exactText),
    'INVALID_REQUEST','한 문단 안의 구절을 입력하세요.');
   phraseLength=[...exactText].length;
   need(phraseLength<=limits.selection,'CONTENT_LIMIT_EXCEEDED','구절이 선택 범위를 넘었습니다.');
   this.clear();
  }
  need(includeCellInfo===undefined||typeof includeCellInfo==='boolean','INVALID_REQUEST','셀 조회 조건을 확인하세요.');
  need((kind==='body'||kind==='cell')&&Number.isSafeInteger(start)&&start>=1&&start<=100000&&
   Number.isSafeInteger(count)&&count>=1&&count<=8,'INVALID_REQUEST','조회 범위를 확인하세요.');
  const entries:TargetEntry[]=[], handles=new Map<string,Handle>();
  const expiresAt=now+limits.snapshotMs;
  let ordinal=0, more=false;
  for(const {anchor,cell,location} of positions(a,kind)){
   ordinal++;
   if(ordinal<start)continue;
   if(ordinal>=start+count){more=true;break}
   const cellLocation=includeCellInfo?location:undefined;
   const unsupported={ordinal,cell,page:null,supported:false,...(cellLocation?{cellLocation,readState:'unavailable' as const}:{})} as const;
   let selection:Selection;
   if(exactText!==undefined){
    const paragraph=a.text(anchor), index=paragraph.indexOf(exactText);
    if(index<0)continue;
    requireUnique(a,exactText);
    // JS string indexes are UTF-16. Native selections count Unicode scalars.
    // describeTarget below also verifies graphemes, object slots and styles.
    let offset=0;
    for(const _ of paragraph.slice(0,index))offset++;
    selection={kind:'text',anchor:{...anchor,offset},focus:{...anchor,offset:offset+phraseLength}};
   }else{
    const length=a.length(anchor);
    if(!length && cellLocation && anchor.kind==='cell' && plainEmptyCell(a,anchor)){
     entries.push({...unsupported,cellLocation,readState:'empty',text:''});continue
    }
    if(!length||length>limits.selection){entries.push(unsupported);continue}
    selection={kind:'text',anchor,focus:{...anchor,offset:length}};
   }
   try{
    const {text,format}=native.describeTarget(selection);
    if(exactText!==undefined&&text!==exactText)throw manualSelection();
    let page:number|null=null;
    try{const n=a.rect(selection.anchor).pageIndex;if(Number.isSafeInteger(n)&&n>=0&&n<a.pageCount)page=n+1}catch{/* Page is advisory only. */}
    const id=crypto.randomUUID();
    handles.set(id,{selection,text,binding,expiresAt});
    entries.push({ordinal,cell,page,id,supported:true,...(cellLocation?{cellLocation,readState:text.trim()?'value' as const:'whitespace' as const}:{}),text,format:characterSummary(format)});
   }catch(e){
    if(!(e instanceof AiNativeError))throw e;
    if(exactText!==undefined)throw manualSelection();
    entries.push(unsupported);
   }
  }
  this.handles=handles;
  return {binding,entries,expiresAt,more};
 }
}
// Empty text is a read result only. Never mint an edit handle for it or
// turn a structural slot, inaccessible field or nested table into a blank.
function plainEmptyCell(a:RhwpAdapter,p:Extract<Position,{kind:'cell'}>){
 const owner=a.list(p), props=a.cellProps(p);
 if(props.cellProtect!==false||props.fieldName!==''||props.editableInForm)return false;
 if(a.readModel('getControls').some(c=>c.props?.Lock||c.list===owner.listId))return false;
 if(a.readModel('getCursorModel').lists.some(l=>l.hostListId===owner.listId))return false;
 const info=a.readModel('getCellInfo',p.sec,p.para,p.control,p.cell);
 return info.row===owner.row&&info.col===owner.col&&info.rowSpan===owner.rowSpan&&
   info.colSpan===owner.colSpan&&a.text(p)==='';
}

// Both discovery and an explicitly selected range use the same table order.
// Numbers are display-only, local to the binding, and never accepted as input.
export function selectedCellLocation(a:RhwpAdapter,s:Selection){
 const p=s.focus;
 if(p.kind!=='cell')return;
 for(const {anchor:q,location} of positions(a,'cell')){
  if(q.kind==='cell'&&p.sec===q.sec&&p.para===q.para&&p.control===q.control&&p.cell===q.cell&&
    q.cellPara===Math.min(p.cellPara,s.kind==='text'&&s.anchor.kind==='cell'?s.anchor.cellPara:p.cellPara))return location;
 }
 throw new AIError('UNSUPPORTED_SELECTION','선택한 표 위치를 확인할 수 없습니다.');
}
function* positions(a:RhwpAdapter,kind:TargetWindow['kind']):Generator<{anchor:Position;cell:TargetEntry['cell'];location?:CellLocation}>{
 if(kind==='body'){
  const sections=a.doc.getSectionCount();
  for(let sec=0;sec<sections;sec++){
   const count=a.doc.getParagraphCount(sec);
   for(let para=0;para<count;para++)yield {anchor:{kind:'body',sec,para,offset:0},cell:null};
  }
 }else{
  const lists=a.readModel('getCursorModel').lists;
  const tables=new Map<string,number>();
  for(const l of lists){
   if(!l.isCell||l.hostListId!==0)continue;
   const first=a.listPosition(l,lists);
   if(first.kind!=='cell'||l.row===undefined||l.col===undefined||l.rowSpan===undefined||l.colSpan===undefined)
    throw new AIError('UNSUPPORTED_SELECTION','셀 구조를 확인할 수 없습니다.');
   const cell={row:l.row+1,column:l.col+1,rowSpan:l.rowSpan,columnSpan:l.colSpan};
   const key=[first.sec,first.para,first.control].join('/');
   if(!tables.has(key))tables.set(key,tables.size+1);
   for(let cellPara=0;cellPara<l.paraCount;cellPara++)yield {anchor:{...first,cellPara},cell,
    location:{section:first.sec+1,table:tables.get(key)!,...cell,paragraph:cellPara+1,paragraphs:l.paraCount}};
  }
 }
}
