import { bodyParagraphIndex } from "./body-paragraph-owners.js";
import {prepareCaption} from './captions.js';
import {prepareNote} from './notes.js';
import {prepareGroup,preparePageHide} from './group-hide.js';
import type {RhwpAdapter} from './adapter.js';
import {nested,type Selection,type Position} from './model.js';
export type RemainingEdit=
 |import('./captions.js').CaptionChange
 |import('./table-calculation.js').TableCalculation
 |import('./notes.js').NoteChange
 |{kind:'object-group';targets:import('./shapes.js').ShapeTarget[]}
 |{kind:'page-hide';flags:boolean[]}
 |{kind:'table-part';operation:'split'|'join'}
 |{kind:'equation';script:string;fontSize:number;color:number};
export function tablePartTarget(a:RhwpAdapter,s:Selection,operation:'split'|'join'){
 const p=s.focus;
 if(p.kind!=='cell'||nested(p)||s.kind!=='caret')throw Error('본문의 일반 표 셀 안에 커서를 놓으세요. 셀 블록·중첩 표는 나누거나 붙이지 않습니다.');
 a.validate(p);a.assertEditable(p);const cells=a.cells(p),cell=cells.find(c=>c.cellIdx===p.cell);
 if(!cell)throw Error('현재 셀의 정확한 행을 조회할 수 없습니다.');
 if(operation==='split'&&(cell.row===0||cells.some(c=>c.row<cell.row&&c.row+c.rowSpan>cell.row)))throw Error('첫 줄이나 세로 병합을 가로지르는 경계에서는 표를 나눌 수 없습니다.');
 const global = bodyParagraphIndex(a, p);
 const control=a.readModel('getControls').find(c=>c.list===0&&c.para===global&&c.controlIndex===p.control);
 if(!control||control.ctrlId!=='tbl'||control.props?.Lock)throw Error('정확한 표 소유권·보호 상태를 확인하세요.');
 const props=a.readModel('getTableProperties',p.sec,p.para,p.control);
 if(props.sizeProtect)throw Error('보호된 표는 나누거나 붙이지 않습니다.');
 for(const c of cells)a.assertEditable({...p,cell:c.cellIdx,cellPara:0,offset:0});
 if(operation==='join'){
  const controls=a.readModel('getControls'),sectionStart=global-p.para;let found=false;
  for(let para=p.para+1;para<a.doc.getParagraphCount(p.sec);para++){
   const text=a.doc.getTextRange(p.sec,para,0,a.doc.getParagraphLength(p.sec,para)),rows=controls.filter(c=>c.list===0&&c.para===sectionStart+para),back=rows.find(c=>c.ctrlId==='tbl');
   if(back){if(!/^ *$/.test(text)||rows.length!==1||back.props?.Lock)throw Error('뒤 표의 소유 문단·보호 상태 또는 사이 내용을 확인하세요.');const q={...p,para,control:back.controlIndex,cell:0,cellPara:0,offset:0},properties=a.readModel('getTableProperties',q.sec,q.para,q.control);if(properties.hasCaption||properties.sizeProtect)throw Error('캡션·보호가 있는 뒤 표는 원본을 유지합니다.');for(const c of a.cells(q))a.assertEditable({...q,cell:c.cellIdx});found=true;break;}
   if(!/^ *$/.test(text)||rows.length)throw Error('두 표 사이에 공백·빈 문단 외의 내용이 있습니다.');
  }
  if(!found)throw Error('붙일 다음 표가 없습니다.');
 }
 return{p,cell,cells};
}
export function prepareTablePartEdit(a:RhwpAdapter,s:Selection,operation:'split'|'join'){
 const {p,cell,cells}=tablePartTarget(a,s,operation);
 const first=cells.find(c=>c.row===(operation==='split'?cell.row:0)&&c.col===0);
 if(!first)throw Error('표 편집 이력의 첫 셀을 찾을 수 없습니다.');
 const focus={...p,cell:first.cellIdx,cellPara:0,offset:0};
 a.validate(focus);
 const undo:Selection={kind:operation==='split'?'caret':'table',focus};
 const apply=(): Selection=>{
   tablePartTarget(a,s,operation);
   if(operation==='join'){
    a.call('mergeTableWithNext',p.sec,p.para,p.control);
    const target={...p,cellPara:0,offset:0};
    a.validate(target);
    return {kind:'caret',focus:target};
   }
   const result=a.call('splitTable',p.sec,p.para,p.control,cell.row);
   if(!Number.isSafeInteger(result.backParaIdx))throw Error('나눈 뒤 표의 정확한 소유 문단을 확인할 수 없습니다.');
   const moved={...p,para:result.backParaIdx,control:0,cell:0,cellPara:0,offset:0};
   const first=a.cells(moved).find(c=>c.row===0&&c.col===0);
   if(!first)throw Error('나뉜 표의 첫 셀을 찾을 수 없습니다.');
   const target={...moved,cell:first.cellIdx};
   a.validate(target);
   return {kind:'caret',focus:target};
 };
 const redo=(next:Selection):Selection=>{
  const cell=next.focus;
  if(cell.kind!=='cell')return next;
  const body:Position={kind:'body',sec:cell.sec,para:cell.para,offset:0};
  const slot=a.inline(body).find(t=>t.controlIndex===cell.control);
  if(!slot)return next;
  body.offset=slot.offset+1;
  a.validate(body);
  return {kind:'caret',focus:body,...(operation==='join'&&body.offset===a.length(body)?{tableContinuation:cell.control}:{})};
 };
 return {undo,apply,redo};
}
export function prepareRemainingEdit(a:RhwpAdapter,s:Selection,change:Exclude<RemainingEdit,{kind:'table-part'}>):(()=>Selection)|undefined{
 if(change.kind==='caption')return prepareCaption(a,s,change);
 if (change.kind === 'table-calculation') throw Error('표 계산식 입력은 현재 지원하지 않습니다.');
 if(change.kind==='note-create'||change.kind==='note-edit'||change.kind==='note-delete')return prepareNote(a,s,change);
 if(change.kind==='object-group')return prepareGroup(a,s,change.targets);
 if(change.kind==='page-hide')return preparePageHide(a,s,change.flags);
 throw Error('수식 편집기는 현재 지원하지 않습니다.');
}
