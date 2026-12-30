import { bodyParagraphIndex,bodyParagraphOwners} from './body-paragraph-owners.js';
import type {RhwpAdapter} from './adapter.js';
import {cellPath,copy,samePosition,type CellPathEntry,type Position,type Selection} from './model.js';
export type NoteKind='footnote'|'endnote';
export type NoteTarget={sec:number;para:number;control:number;kind:NoteKind;path?:CellPathEntry[]};
export type NoteChange = {kind:'note-delete';target:NoteTarget;expected:unknown} | {kind:'note-create';note:NoteKind;text:string} | {
 kind:'note-edit';target:NoteTarget;paragraph:number;expected:unknown;text:string;
 alignment?:string;fontSize?:number;bold?:boolean;
};
const id=(k:NoteKind)=>k==='footnote'?'fn':'en';
function cellNoteCore(a:RhwpAdapter){
 return typeof (a.doc as unknown as Record<string,unknown>).getEditorCellNoteTargets==='function';
}
function ownerPosition(a:RhwpAdapter,t:NoteTarget):Position{
 return t.path?.length?a.fromPath(t.sec,t.para,t.path,0):{kind:'body',sec:t.sec,para:t.para,offset:0};
}
export function noteInsertion(a:RhwpAdapter,s:Selection){
 if(s.kind!=='caret')throw Error('각주·미주를 넣을 문자 커서를 선택하세요.');
 const p=s.focus;
 a.validate(p);a.assertEditable(p);a.assertTextOnly(p);
 if(p.kind==='cell'){
  if(!cellNoteCore(a))throw Error('설치된 Core에서 셀의 각주·미주를 지원하지 않습니다.');
  const path=cellPath(p);
  for(let i=1;i<path.length;i++){
   if(a.readModel('getCellPropertiesByPath',p.sec,p.para,JSON.stringify(path.slice(0,i+1)),path[i].cellIndex).cellProtect)
    throw Error('보호된 셀은 편집할 수 없습니다.');
  }
 }
 return p;
}
export function noteView(a:RhwpAdapter,t:NoteTarget){
 if(!t||!['footnote','endnote'].includes(t.kind)||![t.sec,t.para,t.control].every(n=>Number.isSafeInteger(n)&&n>=0))throw Error('주석 소유 위치가 올바르지 않습니다.');
 a.validate(ownerPosition(a,t));
 let raw:any, properties:any[]|undefined;
 if(t.path?.length){
  raw=a.call('getEditorCellNoteInfo',t.sec,t.para,JSON.stringify(t.path),t.control);
  if(raw.kind!==t.kind||!Array.isArray(raw.properties)||raw.properties.length!==raw.paraCount)
   throw Error('선택한 셀의 각주·미주 위치가 변경되었습니다.');
  properties=raw.properties;
 }else{
  const global = bodyParagraphIndex(a, t);
  const owner=a.readModel('getControls').find(c=>c.list===0&&c.para===global&&c.controlIndex===t.control);
  if(!owner||owner.ctrlId!==id(t.kind)||owner.props?.Lock)throw Error('선택한 각주·미주의 소유 위치가 변경되었습니다.');
  raw=a.call('getFootnoteInfo',t.sec,t.para,t.control);
 }
 if(!Number.isSafeInteger(raw.paraCount)||raw.paraCount<1||raw.paraCount>256||!Array.isArray(raw.texts)||raw.texts.length!==raw.paraCount||raw.texts.some((s:any)=>typeof s!=='string')||raw.totalTextLen!==raw.texts.reduce((n:number,s:string)=>n+[...s].length,0))throw Error('주석의 정확한 문단 내용을 조회할 수 없습니다.');
 const texts = raw.texts as string[];
 const editableFrom = texts.map((text, i) => {
  const start = raw.editableFrom?.[i];
  return Number.isSafeInteger(start) && start >= 0 && start <= [...text].length ? start as number : null;
 });
 return {target:copy(t),number:raw.number,texts,editableFrom,
  properties:properties??texts.map((_,i)=>a.call('getParaPropertiesInFootnote',t.sec,t.para,t.control,i))};
}
export function noteCatalog(a:RhwpAdapter){
 const body=bodyParagraphOwners(a);
 const targets=a.readModel('getControls').filter(c=>c.list===0&&['fn','en'].includes(c.ctrlId)).map((c):NoteTarget=>{
  const p=body[c.para];if(!p)throw Error('주석의 실제 본문 소유자가 없습니다.');return {...p,control:c.controlIndex,kind:c.ctrlId==='fn'?'footnote':'endnote'};
 });
 const cells:NoteTarget[]=cellNoteCore(a)?a.call('getEditorCellNoteTargets'):[];
 if(!Array.isArray(cells))throw Error('표 안의 각주·미주 목록을 확인할 수 없습니다.');
 const bodyNotes=targets.map(t=>noteView(a,t));
 if(!cells.length)return bodyNotes;
 // A synchronous catalog walk can share the verified owner index. Check each
 // path, control type, text and properties as before. Never retain the index
 // for the next edit, a save comparison or the next dialog action.
 const readCells=()=>cells.map(t=>noteView(a,t));
 return bodyNotes.concat(cells.length>1?a.withOwnerReads(readCells):readCells());
}
export function sameNote(a:NoteTarget,b:NoteTarget){
 return a.sec===b.sec&&a.para===b.para&&a.control===b.control&&a.kind===b.kind
  &&JSON.stringify(a.path??[])===JSON.stringify(b.path??[]);
}
export function noteAtCaret(a: RhwpAdapter, s: Selection, rows: readonly {target: NoteTarget}[]) {
 if (s.kind !== 'caret') return;
 const p = s.focus;
 const candidates = rows.map(row => row.target)
  .filter(target => samePosition({...p, offset: 0}, ownerPosition(a, target)));
 if (!candidates.length) return;
 const controls = a.readModel('getControls');
 if (p.kind === 'cell') {
  const list = a.list(p);
  const matches = candidates.filter(note => {
   const marker = controls.find(c => c.list === list.listId && c.para === p.cellPara &&
    c.controlIndex === note.control && c.ctrlId === id(note.kind));
   return marker && a.call('getCharIndexAtStreamPos',marker.list,marker.para,marker.pos)
    .charIndex === p.offset;
  });
  if (matches.length === 1) return matches[0];
  return;
 }
 // A text offset alone cannot distinguish consecutive note controls.
 // Keep the logical slot and validate the entire group at that boundary.
 const length = a.length(p), text = a.textOffset(p);
 if (p.offset >= length || a.textOffset(p,p.offset+1) !== text) return;
 const first = a.logical(p,text);
 const last = text === a.textOffset(p,length) ? length : a.logical(p,text+1)-1;
 const global = bodyParagraphIndex(a, p);
 const positions = a.readModel('getControlTextPositions',p.sec,p.para);
 const siblings = controls.filter(c => c.list===0 && c.para===global && positions[c.controlIndex]===text &&
  (c.ctrlId==='fn' || c.ctrlId==='en' || c.props?.TreatAsChar===1)).sort((x,y)=>x.controlIndex-y.controlIndex);
 if (siblings.length !== last-first) return;
 const current = siblings[p.offset-first];
 return candidates.find(note => current?.controlIndex === note.control && current.ctrlId === id(note.kind));
}
export function noteAtPoint(a: RhwpAdapter, page: number, x: number, y: number) {
 if (!a.doc.pageHasFootnoteFootholds(page) || !a.call('hitTestFootnote',page,x,y).hit) return;
 const hit = a.call('hitTestInFootnote',page,x,y);
 if (!hit.hit) return;
 const owner = a.call('getPageFootnoteInfo',page,hit.footnoteIndex);
 const target: NoteTarget = {sec:owner.sectionIdx,para:owner.paraIdx,control:owner.controlIdx,kind:'footnote'};
 if(owner.sourceType==='table' && cellNoteCore(a) && Array.isArray(owner.cellPath)){
  target.path=owner.cellPath;
  target.control=owner.innerControlIdx;
 }else if(owner.sourceType!=='body')throw Error('이 각주의 편집 위치를 찾을 수 없습니다.');
 return {target,index:hit.fnParaIndex};
}
function input(text:string){if(typeof text!=='string'||[...text].length>16000||/[\u0000-\u0009\u000b-\u001f\u007f]/.test(text))throw Error('주석 내용은 16000자 이내의 평문·줄바꿈만 입력하세요.');}
export function prepareNote(a:RhwpAdapter,s:Selection,c:NoteChange):(()=>Selection)|undefined{
 if(c.kind==='note-delete'){
  const t=c.target, view=noteView(a,t);
  if(JSON.stringify(view)!==JSON.stringify(c.expected))throw Error("주석 내용이나 위치가 변경되었습니다. 다시 여세요.");
  const p=ownerPosition(a,t);
  a.assertEditable(s.focus);a.assertEditable(p);
  if(t.path?.length) noteInsertion(a,{kind:'caret',focus:p});
  const rows=noteCatalog(a);
  const index=rows.findIndex(row=>sameNote(row.target,t));
  if(index<0)throw Error('지우려는 주석의 위치를 확인하세요.');
  const keep=rows.filter((_,i)=>i!==index).map(r=>[r.target.kind,r.texts]);
  const body=a.text(p);
  return ()=>{
   if(t.path?.length)a.call('deleteEditorCellNote',t.sec,t.para,JSON.stringify(t.path),t.control);
   else a.call('deleteFootnote',t.sec,t.para,t.control);
   if(a.text(p)!==body||JSON.stringify(noteCatalog(a).map(r=>[r.target.kind,r.texts]))!==JSON.stringify(keep))
    throw Error('주석 삭제 후 본문과 나머지 주석을 확인할 수 없습니다.');
   return {kind:'caret',focus:p};
  };
 }
 input(c.text);
 if(c.kind==='note-create'){
  if(!['footnote','endnote'].includes(c.note))throw Error('주석 종류를 확인하세요.');
  const p=noteInsertion(a,s);
  if(p.kind==='cell')return()=>{
   const path=cellPath(p);
   const r=a.call('insertEditorCellNote',p.sec,p.para,JSON.stringify(path),p.offset,c.note,c.text);
   const target:NoteTarget={sec:p.sec,para:p.para,path,control:r.controlIdx,kind:c.note};
   const display=a.call('getEditorCellNoteInfo',p.sec,p.para,JSON.stringify(path),r.controlIdx);
   const expected=c.text.split('\n');expected[0]='  '+expected[0];
   if(!display.placed||JSON.stringify(noteView(a,target).texts)!==JSON.stringify(expected))
    throw Error('만든 셀 주석의 내용과 쪽 배치를 확인할 수 없습니다.');
   return copy(s);
  };
  return()=>{const r=a.call(c.note==='footnote'?'insertFootnote':'insertEndnote',p.sec,p.para,a.textOffset(p)),t={sec:p.sec,para:p.para,control:r.controlIdx,kind:c.note},initial=noteView(a,t);
   if(r.paraIdx!==p.para||initial.texts.length!==1||initial.texts[0]!=='  ')throw Error('새 주석의 기본 번호·문자 경계를 확인할 수 없습니다.');
   append(a,t,0,initial,c.text,true);const display=a.call('getNoteEditInfo',t.sec,t.para,t.control);if(display.kind!==c.note||!Number.isSafeInteger(display.pageNum)||display.pageNum<0||display.pageNum>=a.pageCount)throw Error('만든 주석의 실제 표시 위치를 확인할 수 없습니다.');
   // Enter belongs after the new inline note, not between the last letter
   // and its marker. Cell positions are plain text offsets (handled above).
   const next=p.offset+1;
   if(next<=a.length(p)&&a.textOffset(p,next)===a.textOffset(p))
    return {kind:'caret',focus:{...p,offset:next}};
   return copy(s);
  };
 }
 a.assertEditable(s.focus);a.assertEditable(ownerPosition(a,c.target));
 const before=noteView(a,c.target);
 if(JSON.stringify(before)!==JSON.stringify(c.expected)||!Number.isSafeInteger(c.paragraph)||c.paragraph<0||c.paragraph>=before.texts.length)throw Error('주석 대상·내용이 변경되었습니다. 다시 여세요.');
 const start = before.editableFrom[c.paragraph];
 if (start === null) throw Error('필드나 개체가 있는 주석 문단은 편집할 수 없습니다.');
 if (c.text.includes('\n')) throw Error('한 번에 한 주석 문단을 편집하세요.');
 if (c.alignment && !['left','center','right','justify'].includes(c.alignment))
  throw Error('주석 정렬을 확인하세요.');
 if (c.fontSize !== undefined && (!Number.isSafeInteger(c.fontSize) || c.fontSize < 100 || c.fontSize > 20000))
  throw Error('글자 크기는 1~200pt로 입력하세요.');
 const oldText = [...before.texts[c.paragraph]], nextText = [...oldText.slice(0,start), ...c.text];
 const textChanged = oldText.join('') !== nextText.join('');
 const alignment = c.alignment !== before.properties[c.paragraph].alignment ? c.alignment : undefined;
 const charFormat = c.fontSize !== undefined || c.bold !== undefined;
 if (!textChanged && !alignment && (!charFormat || nextText.length === start)) return;
 return () => {
  if (JSON.stringify(noteView(a,c.target)) !== JSON.stringify(before)) throw Error('주석이 변경되었습니다.');
  const args = [c.target.sec,c.target.para,c.target.control,c.paragraph] as const;
  // Retain the number and formatting on unchanged characters.
  let left=start, oldEnd=oldText.length, newEnd=nextText.length;
  while(left<oldEnd&&left<newEnd&&oldText[left]===nextText[left])left++;
  while(oldEnd>left&&newEnd>left&&oldText[oldEnd-1]===nextText[newEnd-1]){oldEnd--;newEnd--;}
  const replacement=nextText.slice(left,newEnd).join('');
  if(c.target.path?.length){
   a.call('editEditorCellNote',c.target.sec,c.target.para,JSON.stringify(c.target.path),c.target.control,c.paragraph,
    JSON.stringify({from:left,end:oldEnd,replacement,alignment,fontSize:c.fontSize,bold:c.bold}));
  }else{
   if(replacement)a.call('insertTextInFootnote',...args,oldEnd,replacement);
   if(oldEnd>left)a.call('deleteTextInFootnote',...args,left,oldEnd-left);
   if(alignment)a.call('applyParaFormatInFootnote',...args,JSON.stringify({alignment}));
   if(charFormat)a.call('applyEditorNoteTextFormat',...args,c.fontSize,c.bold);
  }
  const after = noteView(a,c.target);
  const texts = before.texts.map((text,i) => i === c.paragraph ? nextText.join('') : text);
  if (after.number !== before.number || JSON.stringify(after.texts) !== JSON.stringify(texts) ||
      alignment && after.properties[c.paragraph].alignment !== alignment ||
      before.properties.some((props,i) => i !== c.paragraph &&
        JSON.stringify(props) !== JSON.stringify(after.properties[i])))
   throw Error('주석 내용이나 서식이 요청과 일치하지 않습니다.');
  return copy(s);
 };
}
function append(a:RhwpAdapter,t:NoteTarget,index:number,before:ReturnType<typeof noteView>,text:string,newNativeNote=false){
 // splitParagraphInFootnote calls Paragraph::split_at with logical offsets;
 // a newly generated first note paragraph has the native one AutoNumber slot.
 // This exact template is source-pinned and checked before creation. Existing
 // imported notes have no public logical conversion, so never split them here.
 // Insert at the existing scalar end. The first two native placeholder spaces
 // and AutoNumber remain untouched, as do every preexisting explicit style/object.
 const parts=text.split('\n'),expected=[...before.texts];let at=index,offset=[...expected[at]].length;
 for(let i=0;i<parts.length;i++){
  const part=parts[i];if(part)a.call('insertTextInFootnote',t.sec,t.para,t.control,at,offset,part);expected[at]+=part;offset=[...expected[at]].length;
  if(i<parts.length-1){a.call('splitParagraphInFootnote',t.sec,t.para,t.control,at,offset+(newNativeNote&&at===0?1:0));at++;offset=0;expected.splice(at,0,'');}
 }
 const after=noteView(a,t);if(JSON.stringify(after.texts)!==JSON.stringify(expected)||after.number!==before.number)throw Error('주석 입력 결과·문단 순서가 요청과 다릅니다.');
 for(let i=0;i<before.texts.length;i++){const next=i>index?i+parts.length-1:i;if(JSON.stringify(before.properties[i])!==JSON.stringify(after.properties[next]))throw Error('기존 주석 문단 서식이 변경되었습니다.');}
}
