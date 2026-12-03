import type { RhwpAdapter } from './adapter.js';
import { bodyPageBounds, type BodyPageInfo } from './body-corner-guides.js';
import type { Position } from './model.js';
import { UnsupportedTableOperation } from './table-capability.js';

type Cell = Extract<Position, {kind:'cell'}>;
type Fragment = {type:string;secIdx:number;paraIdx:number;controlIdx:number;x:number;y:number;w:number;h:number;cells?:{row:number;col:number}[]};

export class InlineTableRecoveryRequired extends Error {
  constructor(readonly apply: () => void) {
    super('표를 여러 쪽에 나누려면 글자처럼 취급을 해제해야 합니다.');
  }
}

type SurroundingText = {para:number; text:string; beforeTable:boolean};
function verifyFragments(a: RhwpAdapter, owner: Cell, expected: ReadonlySet<string>, surrounding: readonly SurroundingText[]) {
  const pages = new Set<number>();
  const rendered = new Set<string>();
  const text = surrounding.map(() => new Map<number,string>());
  let first: {page:number;y:number} | undefined;
  let last: {page:number;y:number} | undefined;
  const bands: {part:number;page:number;top:number;bottom:number}[] = [];
  for (let page = 0; page < a.pageCount; page++) {
    const {controls} = a.call<{controls:Fragment[]}>('getPageControlLayout', page);
    const fragments = controls.filter(c => c.type === 'table' && c.secIdx === owner.sec &&
      c.paraIdx === owner.para && c.controlIdx === owner.control);
    if (!fragments.length && !surrounding.length) continue;
    const paper = bodyPageBounds(a.call<BodyPageInfo>('getPageInfo', page));
    if (!paper || fragments.some(c => ![c.x,c.y,c.w,c.h].every(Number.isFinite) || c.w <= 0 || c.h <= 0 ||
        c.x < paper.left - .2 || c.y < paper.top - .2 ||
        c.x + c.w > paper.right + .2 || c.y + c.h > paper.bottom + .2))
      throw new UnsupportedTableOperation('resize-track-exceedsFrame','표 조각을 본문 영역 안에 배치할 수 없습니다.');
    if (fragments.length) {
      first ??= {page,y:Math.min(...fragments.map(c=>c.y))};
      last = {page,y:Math.max(...fragments.map(c=>c.y+c.h))};
      pages.add(page);
      for (const fragment of fragments) for (const cell of fragment.cells ?? []) rendered.add(`${cell.row}:${cell.col}`);
    }
    if (surrounding.length) for (const run of a.runs(page)) {
      if (!run.text || run.secIdx !== owner.sec || run.parentParaIdx !== undefined) continue;
      const part = surrounding.findIndex(p=>p.para===run.paraIdx);
      if (part<0) continue;
      const inkWidth = run.charX[Array.from(run.text.trimEnd()).length] ?? run.w;
      if (run.text.trim() && (run.x < paper.left-.2 || run.y < paper.top-.2 ||
          run.x+inkWidth > paper.right+.2 || run.y+run.h > paper.bottom+.2))
        throw new UnsupportedTableOperation('resize-track-exceedsFrame','표 앞뒤 본문이 본문 영역을 벗어납니다.');
      if (run.text.trim()) bands.push({part,page,top:run.y,bottom:run.y+run.h});
      for (const [i,char] of Array.from(run.text).entries()) text[part].set(run.charStart+i,char);
    }
  }
  if (!first || !last || pages.size < 2 || rendered.size !== expected.size ||
      [...expected].some(cell=>!rendered.has(cell)))
    throw new UnsupportedTableOperation('resize-track-clippedBefore','표의 쪽 나누기를 확인할 수 없습니다.');
  if (surrounding.some((p,index)=>Array.from(p.text).some((char,i)=>char.trim() && text[index].get(i)!==char)) ||
      bands.some(b=>surrounding[b.part].beforeTable
        ? b.page>first!.page || b.page===first!.page && b.bottom>first!.y+.2
        : b.page<last!.page || b.page===last!.page && b.top<last!.y-.2))
    throw new UnsupportedTableOperation('resize-track-splitPostLayoutFlowChanged','표와 앞뒤 본문을 겹치지 않게 배치할 수 없습니다.');
}

export function prepareInlineTableRecovery(a: RhwpAdapter, owner: Cell) {
  const host = {kind:'body',sec:owner.sec,para:owner.para,offset:0} as const;
  const inline = a.inline(host);
  if (inline.length !== 1 || inline[0].controlIndex !== owner.control) return;
  const offset = inline[0].offset;
  const text = Array.from(a.text(host));
  const prefix = offset > 0;
  const suffix = offset < text.length;
  if (offset > text.length || a.length(host) !== text.length + 1) return;
  const global = owner.para + Array.from({length:owner.sec}, (_,sec) => a.doc.getParagraphCount(sec)).reduce((x,y) => x+y,0);
  const controls = a.call<{list:number;para:number;controlIndex:number;ctrlId:string;props?:{Lock?:number;SizeProtect?:number}}[]>('getControls')
    .filter(c => c.list === 0 && c.para === global);
  const table = controls.find(c => c.controlIndex === owner.control);
  if (!table || table.props?.Lock || table.props?.SizeProtect ||
      controls.some(c => c !== table && !['secd','cold'].includes(c.ctrlId))) return;
  const properties = a.call('getTableProperties', owner.sec, owner.para, owner.control);
  if (properties.hasCaption || properties.allowOverlap || properties.sizeProtect) return;
  a.assertEditable(host);
  const cells = a.cells(owner);
  const expected = new Set(cells.map(cell=>`${cell.row}:${cell.col}`));
  for (const cell of new Set(cells.map(c=>c.cellIdx))) a.assertEditable({...owner,cell,cellPara:0,offset:0});
  const before = a.semantic();
  if (!('body' in before)) return;
  const doc = a.doc, revision = a.revision;
  const shift = Number(prefix) + Number(suffix);
  const bodyOffset = Number(prefix);
  const targetPara = host.para + bodyOffset;
  // Match table and cell owners after the native paragraph splits. Section
  // and column controls stay with the prefix and don't consume a caret slot.
  const remap = <T extends {sec:number;para:number}>(p:T):T => p.sec !== host.sec || p.para < host.para ? p :
    {...p,para:p.para + (p.para === host.para ? bodyOffset : shift)};
  const change = {
    treatAsChar:false, pageBreak:2, textWrap:'TopAndBottom',
    vertRelTo:'Para', horzRelTo:'Para', restrictInPage:true,
  } as const;
  const changedLayout = () => new UnsupportedTableOperation('resize-track-splitPostLayoutFlowChanged',
    '표를 나누는 동안 본문이나 셀 내용이 달라졌습니다.');

  return {unchanged:false, recover() {
    if (a.doc !== doc || a.revision !== revision ||
        JSON.stringify(a.call('getTableProperties', owner.sec, owner.para, owner.control)) !== JSON.stringify(properties))
      throw new UnsupportedTableOperation('resize-track-stalePlan','표 배치가 바뀌었습니다.');
    if (suffix && a.call('splitParagraph', host.sec, host.para, offset + 1, undefined).paraIdx !== host.para + 1)
      throw changedLayout();
    if (prefix && a.call('splitParagraph', host.sec, host.para, offset, undefined).paraIdx !== targetPara)
      throw changedLayout();
    const anchor = {...host,para:targetPara};
    const moved = a.inline(anchor);
    if (a.text(anchor) !== '' || moved.length !== 1 || moved[0].offset !== 0)
      throw changedLayout();
    const target = {...owner,para:targetPara,control:moved[0].controlIndex};
    if (JSON.stringify(a.call('getTableProperties', target.sec, target.para, target.control)) !== JSON.stringify(properties))
      throw changedLayout();
    a.call('setTableProperties', target.sec, target.para, target.control, JSON.stringify(change));
    const savedProperties = a.call('getTableProperties', target.sec, target.para, target.control);
    if (JSON.stringify(savedProperties) !== JSON.stringify({...properties,...change})) throw changedLayout();

    const after = a.semantic();
    if (!('body' in after)) throw changedLayout();
    const anchorShape = after.body.find(p=>p.sec===host.sec && p.para===targetPara)?.chars;
    const body = before.body.flatMap(p => {
      if (p.sec !== host.sec || p.para !== host.para) return [remap(p)];
      const parts = [{...p, para:targetPara, text:'', chars:shift?anchorShape:p.chars, inlineTables:[]}];
      if (prefix) parts.unshift({...p,text:text.slice(0,offset).join(''),chars:p.chars.slice(0,offset),inlineTables:[]});
      if (suffix) parts.push({...p,para:targetPara+1,text:text.slice(offset).join(''),chars:p.chars.slice(offset),inlineTables:[]});
      return parts;
    });
    if (JSON.stringify(after.body) !== JSON.stringify(body) ||
        JSON.stringify(after.cells) !== JSON.stringify(before.cells.map(remap)) ||
        JSON.stringify(after.nestedCells) !== JSON.stringify(before.nestedCells?.map(c=>({...c,position:remap(c.position)}))))
      throw changedLayout();
    const surrounding: SurroundingText[] = [];
    if (prefix) surrounding.push({para:host.para,text:text.slice(0,offset).join(''),beforeTable:true});
    if (suffix) surrounding.push({para:targetPara+1,text:text.slice(offset).join(''),beforeTable:false});
    verifyFragments(a, target, expected, surrounding);
    a.withCheckedReopen(reopened => {
      const reopenedInline = reopened.call<{list:number;para:number;ctrlId:string;controlIndex:number}[]>('getControls')
        .filter(c => c.list === 0 && c.para === global + bodyOffset && c.ctrlId === 'tbl');
      if (reopenedInline.length !== 1) throw changedLayout();
      verifyFragments(reopened, {...target,control:reopenedInline[0].controlIndex}, expected, surrounding);
    });
    return target;
  }} as const;
}
