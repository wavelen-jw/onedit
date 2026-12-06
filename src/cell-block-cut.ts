import type {RhwpAdapter} from './adapter.js';
import {cellPath,copy,nested,type Position,type Selection} from './model.js';
import {fragmentClipboardObjects,selectedCutObject,prepareObjectCut,type ClipboardObjectSource} from './object-clipboard.js';
import {assertCellTableRemovable} from './cell-paragraph-table.js';
import {UnsupportedTableOperation} from './table-capability.js';
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
type Cell = Extract<Position,{kind:'cell'}>;
const key=(p:Cell)=>JSON.stringify([p.sec,p.para,p.control,p.cell]);
type OwnedControl = {list:number;para:number;controlIndex:number;ctrlId:string;props?:{Lock?:number}};
type CellBlockObject =
 | {kind:'table';position:Cell;controlIndex:number}
 | {kind:'drawing';position:Cell;controlIndex:number;source:Extract<ClipboardObjectSource,{target:unknown}>};

// This capture is local to one cut request, not an OS transfer/cache or a new
// document model. Persist paragraph identities, never transient numeric list IDs.
export function captureCellBlockObjectCut(a:RhwpAdapter,s:Selection,indices:readonly number[]){
 if(s.kind!=='cells'||nested(s.focus)||!indices.length)return;
 const positions=indices.map(cell=>({...s.focus,cell,cellPara:0,offset:0}));
 const controls=a.call<OwnedControl[]>('getControls');
 const controlsByList=new Map<number,OwnedControl[]>();
 for(const control of controls){
  const list=controlsByList.get(control.list);
  if(list)list.push(control);
  else controlsByList.set(control.list,[control]);
 }
 const ownerControls=positions.map(p=>controlsByList.get(a.list(p).listId)??[]);
 // Text-only blocks continue through the regular cell clearing command.
 if(!ownerControls.some(list=>list.length))return;
 a.validate(s.anchor);a.validate(s.focus);
 if(!a.heightCandidateIdentified)throw new UnsupportedTableOperation('clipboard-cell-block-object-cut','셀 개체의 복사 형식을 확인할 수 없어 원문을 보존합니다.');
 const all=a.cells(s.focus);
 if(new Set(indices).size!==indices.length||indices.some(i=>!all.some(c=>c.cellIdx===i)))throw Error('잘라낼 셀 블록이 현재 표에 없습니다.');
 const cells=positions.map(p=>{
  return{p,props:a.cellProps(p),paragraphs:Array.from({length:a.count(p)},(_,cellPara)=>{
   const q={...p,cellPara};a.assertEditable(q);
   const text=a.text(q);return{target:a.captureParagraph(q),text,props:a.paraProps(q),chars:Array.from({length:Math.max(1,[...text].length)},(_,offset)=>a.charProps({...q,offset}))};
  })};
 });
 const catalog=fragmentClipboardObjects(a),objects:CellBlockObject[]=[];
 for(const [index,cell] of cells.entries()){
  for(const control of ownerControls[index]){
   if(control.ctrlId==='tbl'){
    const position={...cell.p,cellPara:control.para};
    if(typeof a.doc.deleteCellTableControlByPath!=='function')
     throw new UnsupportedTableOperation('clipboard-cell-block-delete-api','셀에 들어 있는 표의 삭제 기능을 확인할 수 없습니다.');
    try{assertCellTableRemovable(a,position,control);}
    catch(error){throw new UnsupportedTableOperation('clipboard-cell-block-table-cut',error instanceof Error?error.message:String(error));}
    objects.push({kind:'table',position,controlIndex:control.controlIndex});
    continue;
   }
   if(control.ctrlId!=='gso')throw new UnsupportedTableOperation('clipboard-cell-block-control-cut','선택 셀의 이 개체·필드 삭제는 아직 지원하지 않습니다. 원문을 보존합니다.');
   const row=catalog.find(r=>r.focus.kind==='cell'&&key(r.focus)===key(cell.p)&&r.focus.cellPara===control.para&&r.control===control.controlIndex);
   if(!row||row.focus.kind!=='cell')throw Error('선택 셀 개체의 정확한 소유 문단을 확인할 수 없습니다.');
   if(row.locked||row.kind==='차트')throw new UnsupportedTableOperation('clipboard-cell-block-protected','선택 셀에 보호되었거나 제외된 개체가 있어 원문을 보존합니다.');
   const selection:Selection={kind:'object',focus:row.focus,control:row.control};
   const source=selectedCutObject(a,selection);if(!('target'in source))throw Error('셀 개체 삭제 대상이 본문으로 바뀌었습니다.');
   const method=source.cellPicture?'deleteCellPictureControlByPath':'deleteControlAt';
   if(typeof a.doc[method]!=='function')throw new UnsupportedTableOperation('clipboard-cell-block-delete-api','선택 셀 개체의 기존 삭제 API를 확인할 수 없습니다.');
   objects.push({kind:'drawing',position:row.focus,controlIndex:control.controlIndex,source});
  }
 }
 // Delete later slots first so the remaining captured slots are still valid.
 objects.sort((a,b)=>key(a.position).localeCompare(key(b.position))||
  b.position.cellPara-a.position.cellPara||b.controlIndex-a.controlIndex);
 return{selection:copy(s),indices:[...indices],cells,objects,catalog};
}
export type CellBlockObjectCut=NonNullable<ReturnType<typeof captureCellBlockObjectCut>>;

// Called after OS write and shared doc/revision/selection validation, then run
// inside the caller's ONE existing History transaction. Any partial exception
// restores the whole source and old Redo through History, not inverse edits.
export function prepareCellBlockObjectCut(a:RhwpAdapter,s:Selection,capture:CellBlockObjectCut,indices:readonly number[]){
 for(const cell of capture.cells)for(const paragraph of cell.paragraphs)a.resolveParagraph(paragraph.target);
 const current=captureCellBlockObjectCut(a,s,indices);
 if(!current||!equal(current,capture))throw Error('클립보드 대기 중 잘라낼 셀·문단·개체가 변경되었습니다.');
 const expected=capture.catalog.filter(row=>{
  if(row.focus.kind!=='cell'||row.sec!==s.focus.sec||row.para!==s.focus.para)return true;
  const root=cellPath(row.focus)[0];
  return root.controlIndex!==current.cells[0].p.control||!indices.includes(root.cellIndex);
 });
 return(clear:()=>void)=>{
  for(const object of capture.objects){
   const {position,controlIndex}=object;
   if(object.kind==='drawing')prepareObjectCut(a,{kind:'object',focus:position,control:controlIndex},object.source)();
   else {
    const removed=a.call<{ok:boolean}>('deleteCellTableControlByPath',position.sec,position.para,a.path(position),controlIndex);
    if(!removed.ok)throw Error('잘라낼 셀에 있던 표를 지우지 못했습니다.');
   }
  }
  // Resolve each surviving cell paragraph before clearing its complete content.
  // All selected controls are already gone; text-only clear cannot leave a
  // copied floating object behind or cut it twice through a scalar range.
  for(const cell of capture.cells){a.resolveParagraph(cell.paragraphs[0].target);if(a.call<any[]>('getControls').some(c=>c.list===a.list(cell.p).listId))throw Error('선택 셀에 삭제하지 못한 개체가 있어 잘라내기를 취소합니다.');}
  clear();
  if(!equal(fragmentClipboardObjects(a),expected))throw Error('셀 블록 삭제 후 비선택 개체가 달라져 원문을 복원합니다.');
  for(const cell of capture.cells){if(a.count(cell.p)!==1||a.text(cell.p)!=='')throw Error('선택 셀 내용이 완전히 삭제되지 않았습니다.');if(!equal(a.cellProps(cell.p),cell.props))throw Error('셀 블록 삭제 중 셀 서식이 변경되었습니다.');}
  a.exportChecked();
  const focus={...capture.cells[0].p,cellPara:0,offset:0};a.validate(focus);return{kind:'caret' as const,focus};
 };
}
