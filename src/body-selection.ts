import { bodyTableSlots } from "./table-capability.js";
import { sectionParagraphStart } from "./body-paragraph-owners.js";
import type {NavigationRect, RhwpAdapter} from './adapter.js';
import {crossSectionBounds,ordered,type Position,type Selection} from './model.js';
import type {CursorListRow} from './cursor-model-memo.js';
export function wholeBodySection(a:RhwpAdapter,s:Selection){
 if(s.kind!=='text'||s.anchor.kind!=='body'||s.focus.kind!=='body'||s.anchor.sec!==s.focus.sec)return;
 const [from,to]=ordered(s.anchor,s.focus);
 if(from.sec===to.sec&&from.para===0&&from.offset===0&&to.para===a.doc.getParagraphCount(from.sec)-1&&to.offset===a.length(to))return{from,to};
}
// One caller-owned History transaction. Keep section/column/page definitions,
// remove the selected body and any floating endpoint anchors left by block cut.
// Postconditions fail closed, so no partial deletion survives any failure.
export function prepareWholeBodyDelete(a:RhwpAdapter,s:Selection){
 const range=wholeBodySection(a,s);if(!range)throw Error('전체 본문 범위가 아닙니다.');
 const {from,to}=range;
 for(let para=0;para<=to.para;para++)a.assertEditable({...from,para});
 const controls=a.readModel('getControls');
 const base=sectionParagraphStart(a, from.sec);
 if(to.para===0&&to.offset===0&&!controls.some(c=>c.list===0&&c.para===base&&['gso','tbl','eqed','fn','en'].includes(c.ctrlId)))return;
 const bodyControls=controls.filter(c=>c.list===0&&c.para>=base&&c.para<=base+to.para);
 // Full-section deletion also removes floating controls left at the
 // endpoint. Check the table and every descendant before the transaction.
 assertBodyObjectRemoval(a,from.sec,base,bodyControls);
 return()=>{
  a.call('deleteBodyBlock',from.sec,0,0,to.para,to.offset);
  if(a.doc.getParagraphCount(from.sec)!==1||a.length(from)!==0)throw Error('전체 본문 삭제 후 빈 문단을 확인할 수 없습니다.');
  const remaining=a.readModel('getControls').filter(c=>c.list===0&&c.para===base&&['gso','tbl','eqed'].includes(c.ctrlId)).sort((a,b)=>b.controlIndex-a.controlIndex);
  for(const c of remaining)a.call('deleteControlAt',0,base,c.controlIndex);
  const after=a.readModel('getControls');
  if(after.some(c=>c.list===0&&c.para===base&&['gso','tbl','eqed','fn','en'].includes(c.ctrlId)))throw Error('전체 삭제 후 본문 개체가 남아 작업을 취소했습니다.');
  a.validate(from);return{kind:'caret' as const,focus:{...from,offset:0}};
 };
}

type BodyPosition = Extract<Position, {kind: 'body'}>;

export function crossSectionTextSegments(a: RhwpAdapter, s: Selection): [BodyPosition, BodyPosition][] | undefined {
  const range = crossSectionBounds(s);
  if (!range) return;
  const [from, to] = range;
  return Array.from({ length: to.sec - from.sec + 1 }, (_, i) => {
    const sec = from.sec + i;
    const first = sec === from.sec ? from : { ...from, sec, para: 0, offset: 0 };
    const last = sec === to.sec ? to : { ...first, para: a.count(first) - 1, offset: 0 };
    if (sec !== to.sec) last.offset = a.length(last);
    return [first, last];
  });
}

export function prepareCrossSectionDelete(a: RhwpAdapter, s: Selection): () => Selection {
  const range = crossSectionBounds(s);
  if (!range || typeof a.doc.deleteBodySectionRange !== "function")
    throw Error("이 문서에서 구역 간 지우기를 지원하지 않습니다.");
  const [from, to] = range;
  a.assertEditable(from);
  a.assertEditable(to);
  const sectionCount = a.doc.getSectionCount();
  const mergedText = Array.from(a.text(from)).slice(0, a.textOffset(from)).join("") +
    Array.from(a.text(to)).slice(a.textOffset(to)).join("");
  return () => {
    const result = a.call("deleteBodySectionRange", from.sec, from.para, from.offset, to.sec, to.para, to.offset);
    if (result.sectionIdx !== from.sec || result.paraIdx !== from.para || result.bodyLogicalOffset !== from.offset ||
        a.doc.getSectionCount() !== sectionCount - (to.sec - from.sec) || a.text(from) !== mergedText)
      throw Error("구역 간 지우기 결과를 확인할 수 없습니다.");
    a.validate(from);
    return { kind: "caret", focus: from };
  };
}
type RootControl = {
  list: number;
  para: number;
  controlIndex: number;
  ctrlId: string;
  userDesc: string;
  props?: {Lock?: number; TreatAsChar?: number};
};

const deletableBodyControls = new Set(['tbl', 'gso', 'eqed', 'fn', 'en', 'atno']);

// Resolve the same zero-text-width logical slot for the confirmation
// dialog, local commit and replay. A text offset alone cannot identify it.
export function adjacentBodyObject(a:RhwpAdapter,focus:BodyPosition,backward:boolean){
  const offset=focus.offset-Number(backward);
  const start={...focus,offset};
  if(offset<0||offset>=a.length(start)||a.textOffset(start)!==a.textOffset(start,offset+1))return;
  const table=bodyTableSlots(a,start).find(t=>t.offset===offset);
  const owner=table??a.inlinePictures(start).find(t=>t.offset===offset);
  if(owner)return {start,table,control:owner.controlIndex};
}

export function assertInlineTableRemoval(a:RhwpAdapter, p:BodyPosition, controlIndex:number) {
  const base=sectionParagraphStart(a,p.sec);
  const owner=a.readModel('getControls').find(c=>c.list===0 && c.para===base+p.para && c.controlIndex===controlIndex);
  if (owner?.ctrlId!=='tbl' || owner.props.TreatAsChar!==1)
    throw Error('본문에 놓인 표의 위치를 확인할 수 없습니다.');
  assertBodyObjectRemoval(a,p.sec,base,[owner]);
}

function partitionBoundary(a: RhwpAdapter, p: BodyPosition, controls: RootControl[]) {
  const positions = a.readModel('getControlTextPositions', p.sec, p.para);
  let inlineSlots = 0;
  const before: RootControl[] = [], after: RootControl[] = [];
  for (const control of controls) {
    if (!deletableBodyControls.has(control.ctrlId)) continue;
    const textOffset = positions[control.controlIndex];
    if (!Number.isSafeInteger(textOffset) || textOffset < 0 || control.ctrlId === 'eqed')
      throw Error('블록 경계에 있는 개체의 정확한 위치를 확인할 수 없습니다.');
    // The native block API counts inline slots and locates floating anchors at
    // the corresponding body text boundary. A control at the end is excluded.
    const offset = textOffset + inlineSlots;
    (offset < p.offset ? before : after).push(control);
    if (control.props?.TreatAsChar || control.ctrlId === 'fn' || control.ctrlId === 'en') inlineSlots++;
  }
  return {before, after};
}

// Only the selected body stream owns an inline table slot. A drawing lock
// disables direct object selection, while cell protection is checked on
// every descendant. Floating objects do not acquire this slot permission.
function assertBodyObjectRemoval(a: RhwpAdapter, section: number, base: number, controls: RootControl[]) {
  if (controls.some(c=>c.props?.Lock && !(c.list===0 && c.ctrlId==='tbl' && c.props.TreatAsChar===1)))
    throw Error('보호된 개체가 포함된 본문은 삭제할 수 없습니다.');
  const tables=controls.filter(c=>c.ctrlId==='tbl');
  if (!tables.length) return;
  const {lists} = a.readModel('getCursorModel');
  const children = new Map<number, CursorListRow[]>();
  for (const row of lists) {
    if (!row.isCell || row.row === undefined || row.sectionIndex !== section) continue;
    const group = children.get(row.hostListId);
    if (group) group.push(row);
    else children.set(row.hostListId, [row]);
  }
  const roots = children.get(0) ?? [];
  for (const table of tables) {
    const host = table.para - base;
    const cells = roots.filter(row => row.hostPara === host && row.controlIndex === table.controlIndex);
    if (!cells.length || cells.length !== cells[0].cellCount)
      throw Error('블록에 포함된 표의 셀 범위를 확인할 수 없습니다.');
    // The list model visits parent cells before their children. Check the
    // selected table's descendants without consulting unrelated cells.
    for (let i = 0; i < cells.length; i++) {
      const row = cells[i], position = a.listPosition(row, lists);
      if (position.kind !== 'cell') throw Error('블록의 표 셀 소유 위치를 확인할 수 없습니다.');
      a.assertEditable(position);
      if (position.ancestors?.length &&
          a.readModel('getCellPropertiesByPath', section, host, a.path(position), row.cellIndex).cellProtect)
        throw Error('보호된 셀이 포함된 표는 삭제할 수 없습니다.');
      const nested = children.get(row.listId);
      if (nested) cells.push(...nested);
    }
  }
}

export function prepareBodyObjectLineEnd(
  a: RhwpAdapter, from: BodyPosition, to: BodyPosition, line: NavigationRect,
) {
  const base = Array.from({length: from.sec}, (_, n) => a.count({...from, sec: n}))
    .reduce((sum, count) => sum + count, 0);
  const readHost = () => a.readModel('getControls')
    .filter(c => c.list === 0 && c.para === base + from.para);
  const controls = readHost();
  const objects = controls.filter(c => c.ctrlId !== 'secd' && c.ctrlId !== 'cold').map(control => {
    if (control.ctrlId === 'tbl')
      return {control, label: '표', remove: 'deleteTableControl', type: 'table'} as const;
    if (control.ctrlId === 'gso' && control.userDesc === '그림')
      return {control, label: '그림', remove: 'deletePictureControl', type: 'image'} as const;
    if (control.ctrlId === 'gso' && control.userDesc === '사각형')
      return {control, label: '사각형', remove: 'deleteShapeControl', type: 'shape'} as const;
    throw Error('이 줄에 포함된 개체의 삭제 범위를 확인할 수 없습니다.');
  });
  const anchors = a.readModel('getControlTextPositions', from.sec, from.para);
  const inlineTables = objects.some(o => o.type === 'table' && o.control.props?.TreatAsChar === 1)
    ? a.inline(from) : [];
  const text = Array.from(a.text(from));
  const begin = a.textOffset(from), end = a.textOffset(to);
  if (begin > end || end > text.length)
    throw Error('본문 줄 끝의 삭제 범위를 확인할 수 없습니다.');
  let drawingBoxes: {type:string;stableIndex?:number[];y:number;h:number}[] | undefined;
  const removed = objects.filter(({control, type}) => {
    const index = control.controlIndex;
    const anchor = anchors[index];
    if (!Number.isSafeInteger(anchor) || anchor < 0 || anchor > text.length)
      throw Error('개체가 연결된 본문의 위치를 확인할 수 없습니다.');
    if (control.props?.TreatAsChar === 0)
      return anchor >= begin && (anchor < end || anchor === end && end === text.length);
    const table = inlineTables.find(item => item.controlIndex === index);
    const slot = table?.offset ??
      a.inlineControlOffset(from, index, controls, anchors, a.length(from), text.length);
    if (a.textOffset(from, slot) !== anchor)
      throw Error('글자처럼 취급하는 개체의 삭제 범위를 확인할 수 없습니다.');
    if (slot < from.offset || slot > to.offset) return false;
    if (slot < to.offset) return true;
    const intersectsLine = (box: {y:number;h:number}) =>
      line.y + line.height > box.y && line.y < box.y + box.h;
    if (table) return table.boxes.some(box => box.pageIndex === line.pageIndex && intersectsLine(box));
    drawingBoxes ??= a.readModel('getPageControlLayout', line.pageIndex).controls;
    return drawingBoxes?.some(box => box.type === type &&
      box.stableIndex?.length === 3 && box.stableIndex[0] === from.sec &&
      box.stableIndex[1] === from.para && box.stableIndex[2] === index && intersectsLine(box)) === true;
  });
  if (begin === end && !removed.length) return;
  a.assertEditable(from);
  assertBodyObjectRemoval(a, from.sec, base, removed.map(o=>o.control));
  removed.sort((left, right) => right.control.controlIndex - left.control.controlIndex);
  const indices = removed.map(o => o.control.controlIndex);
  const labels = [...new Set(removed.map(o => o.label))];
  const identity = (rows: RootControl[]) =>
    JSON.stringify(rows.map(c => [c.ctrlId, c.userDesc, c.props]));
  const expectedControls = identity(controls.filter(c => !indices.includes(c.controlIndex)));
  const expectedText = [...text.slice(0, begin), ...text.slice(end)].join('');
  const paragraphCount = a.count(from);
  return {
    indices,
    labels,
    apply(): Selection {
      for (const {control, remove} of removed)
        a.call(remove, from.sec, from.para, control.controlIndex);
      if (begin < end) a.call('deleteText', from.sec, from.para, begin, end - begin);
      if (a.count(from) !== paragraphCount || a.text(from) !== expectedText ||
          identity(readHost()) !== expectedControls)
        throw Error('줄 끝을 지운 뒤 본문과 개체를 확인할 수 없어 작업을 취소했습니다.');
      const focus = {...from, offset: a.logical(from, begin)};
      if (focus.offset !== from.offset && from.offset <= a.length(focus) &&
          a.textOffset(focus, from.offset) === begin)
        focus.offset = from.offset;
      a.validate(focus);
      return {kind: 'caret', focus};
    },
  };
}

// Admit deletion of a body block containing floating tables through the
// existing native block splice. Other editing commands keep their own guards.
export function prepareBodyTableDelete(a: RhwpAdapter, s: Selection): (() => Selection) | undefined {
  if (s.kind !== 'text' || s.anchor.kind !== 'body' || s.focus.kind !== 'body') return;
  const [from, to] = ordered(s.anchor, s.focus) as [BodyPosition, BodyPosition];
  if (from.para === to.para && from.offset === to.offset) return;
  const base = sectionParagraphStart(a, from.sec);
  const start = base + from.para, end = base + to.para;
  const readControls = () => a.readModel('getControls').filter(c => c.list === 0);
  const controls = readControls().filter(c => c.para >= start && c.para <= end);
  if (!controls.some(c => c.ctrlId === 'tbl' && c.props?.TreatAsChar === 0))
    throw Error('블록에 포함된 부동 표의 소유 위치를 확인할 수 없습니다.');

  a.assertEditable(from);
  // The native splice keeps first-paragraph document definitions. Refuse a
  // range that would silently lose later definitions such as headers/columns.
  if (controls.some(c => c.para > start && !deletableBodyControls.has(c.ctrlId)))
    throw Error('구역·단·머리말 등 문서 설정을 포함한 블록은 삭제할 수 없습니다.');
  const first = controls.filter(c => c.para === start);
  const last = start === end ? first : controls.filter(c => c.para === end);
  const prefix = partitionBoundary(a, from, first);
  const suffix = partitionBoundary(a, to, last);
  const preserved = new Set([...first.filter(c => !deletableBodyControls.has(c.ctrlId)), ...prefix.before, ...suffix.after]);
  const removed = controls.filter(c => !preserved.has(c));
  assertBodyObjectRemoval(a, from.sec, base, removed);

  const startText = a.textOffset(from), endText = a.textOffset(to);
  const mergedText = Array.from(a.text(from)).slice(0, startText).join('') +
    Array.from(a.text(to)).slice(endText).join('');
  const paragraphCount = a.doc.getParagraphCount(from.sec) - (to.para - from.para);
  const identity = (rows: RootControl[]) => JSON.stringify(rows.map(c => [c.ctrlId, c.userDesc, c.props]));
  const expectedControls = identity([...first.filter(c => !deletableBodyControls.has(c.ctrlId) || prefix.before.includes(c)), ...suffix.after]);
  return () => {
    a.call('deleteBodyBlock', from.sec, from.para, from.offset, to.para, to.offset);
    if (a.doc.getParagraphCount(from.sec) !== paragraphCount || a.text(from) !== mergedText ||
        identity(readControls().filter(c => c.para === start)) !== expectedControls)
      throw Error('블록 삭제 뒤 남아야 할 본문이나 개체가 달라 원문을 복원했습니다.');
    a.validate(from);
    return {kind: 'caret', focus: {...from}};
  };
}
