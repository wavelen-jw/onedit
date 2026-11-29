import type { TablePropertyMember } from "./table-property-projection.js";
import type { RhwpAdapter } from './adapter.js';
import type { Interaction } from './interaction.js';
import type { CellBox, Position, Props, Selection } from './model.js';
import { nested } from './model.js';
import { cellBorderPlan } from './cell-border-plan.js';
import { displayed, mixed, sides, type FormatState } from './formatting.js';

export const cellPhysicalBorderKey = /^border(Left|Right|Top|Bottom|InsideH|InsideV)\.(type|width|color)$/;
export type CellBlockPosition = Extract<Position, {kind: 'cell'}>;
type ZoneLine = {type: number; width: number; color: string};
type ZoneFormat = Record<`border${typeof sides[number]}`, ZoneLine> & {
  borderFillId: number; fillType: string; fillColor: string; patternType: number; patternColor: string;
};

export function cellBlockRectangle(all: CellBox[], ids: number[]) {
  cellBorderPlan(all, ids, {edges:[], style:{}}); // Existing ordinary-cell guard.
  const selected = new Set(ids);
  const cells = [...new Map(all.map(c => [c.cellIdx,c])).values()].filter(c => selected.has(c.cellIdx));
  const startRow = Math.min(...cells.map(c => c.row)), endRow = Math.max(...cells.map(c => c.row));
  const startCol = Math.min(...cells.map(c => c.col)), endCol = Math.max(...cells.map(c => c.col));
  if ((endRow - startRow + 1) * (endCol - startCol + 1) !== cells.length ||
      new Set(cells.map(c => `${c.row}:${c.col}`)).size !== cells.length)
    throw Error('하나의 셀 범위는 빈틈 없는 일반 셀 사각 블록만 지원합니다. 기존 선택·원본을 유지합니다.');
  return [startRow, startCol, endRow, endCol] as const;
}

export function cellBlockZone(a: RhwpAdapter, focus: CellBlockPosition, range: ReturnType<typeof cellBlockRectangle>) {
  return a.call<ZoneFormat | null>('getCellZoneProperties', focus.sec, focus.para, focus.control, ...range);
}

export function cellBlockMasks(all: CellBox[], ids: number[]) {
  cellBlockRectangle(all, ids);
  // These type0 keys are boundary masks only, never default line values.
  return cellBorderPlan(all, ids, {edges:['top','bottom','left','right'],style:{type:0}});
}
export function cellBlockPlan(all: CellBox[], ids: number[], props: Props) {
  const masks=cellBlockMasks(all,ids);
  if (Object.keys(props).some(key => key !== "background" && !cellPhysicalBorderKey.test(key)))
    throw Error("선택 범위의 테두리와 단색 배경만 변경할 수 있습니다.");
  const inner = (side: "InsideH" | "InsideV") => {
    const style = Object.fromEntries(Object.entries(props)
      .filter(([key]) => key.startsWith(`border${side}.`))
      .map(([key, value]) => [key.split(".")[1], value]));
    if (!Object.keys(style).length) return new Map<number, Props>();
    return cellBorderPlan(all, ids, {edges: [side === "InsideH" ? "insideH" : "insideV"], style});
  };
  const innerH = inner("InsideH"), innerV = inner("InsideV");
  return new Map(ids.map(id => {
    const boundary = Object.fromEntries(Object.entries(props).filter(([key]) => key === "background" ||
      Object.hasOwn(masks.get(id) ?? {}, key.replace(/\.(type|width|color)$/, ".type"))));
    return [id, {...boundary, ...innerH.get(id), ...innerV.get(id)}];
  }));
}
type PreparedBlockValues = {cells: CellBox[]; all: CellBox[]; read: (id: number) => TablePropertyMember["values"]};
export function cellBlockState(editor: Interaction, s: Selection, prepared?: PreparedBlockValues): FormatState {
  if(s.kind!=='cells'||s.focus.kind!=='cell'||nested(s.focus))
    throw Error('하나의 셀 범위는 일반 셀 블록에서 사용하세요. 기존 소유권·원본은 유지합니다.');
  const a = editor.adapter;
  const cells = prepared?.cells ?? editor.cells(s), ids = cells.map(c => c.cellIdx);
  const all = prepared?.all ?? a.cells(s.focus);
  const zone = cellBlockZone(a, s.focus, cellBlockRectangle(all, ids));
  if (zone) {
    const values: FormatState = {};
    if (zone.fillType === 'solid' || zone.fillType === 'none')
      values.background = zone.fillType === 'solid' ? zone.fillColor : 'none';
    else values.__unavailableFields = ['background'];
    for (const side of sides)
      for (const field of ['type', 'width', 'color'] as const)
        values[`border${side}.${field}`] = zone[`border${side}`][field];
    return values;
  }
  const masks = cellBlockMasks(all, ids);
  const samples=cells.map(c=>{
    const p={...s.focus,cell:c.cellIdx,cellPara:0,offset:0};editor.adapter.validate(p);
    const raw=prepared ? prepared.read(c.cellIdx) : editor.adapter.cellProps(p);
    const state:FormatState=displayed('cell',raw);
    if(raw.fillType!=='solid'&&raw.fillType!=='none')state.background=undefined;
    return {id:c.cellIdx,state};
  });
  const result:FormatState={},mixedFields:string[]=[],unavailableFields:string[]=[];
  for(const key of ['background',...['Left','Right','Top','Bottom'].flatMap(side=>['type','width','color'].map(k=>`border${side}.${k}`))]) {
    const relevant=samples.filter(v=>key==='background'||Object.hasOwn(masks.get(v.id)??{},key.replace(/\.(type|width|color)$/,'.type')));
    const summary=mixed(relevant.map(v=>({[key]:v.state[key]})) as Props[]);
    result[key]=summary[key];
    mixedFields.push(...(summary.__mixedFields as string[]??[]));
    unavailableFields.push(...(summary.__unavailableFields as string[]??[]));
  }
  result.__mixedFields=mixedFields;result.__unavailableFields=unavailableFields;
  return result;
}
