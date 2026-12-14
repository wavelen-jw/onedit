import type { TablePropertyMember } from "./table-property-projection.js";
import type { RhwpAdapter } from './adapter.js';
import type { Interaction } from './interaction.js';
import type { CellBox, Position, Props, Selection } from './model.js';
import { copy, nested } from './model.js';
import { displayed, mixed, sides, type FormatState } from './formatting.js';

// A split or repeated cell can have several display boxes but one logical id.
export function uniqueCells(boxes: readonly CellBox[]) {
  return [...new Map(boxes.map(c => [c.cellIdx, c])).values()].sort((a,b) => a.row-b.row || a.col-b.col);
}

// A block owns logical cells. The text hit (including the paragraph number)
// only belongs to the gesture that started the block, not its exit caret.
export function cellBlock(anchor: CellBlockPosition, focus: CellBlockPosition, phase: 1 | 2) {
  const start = (p: CellBlockPosition) => ({...copy(p), cellPara: 0, offset: 0});
  return {kind: "cells" as const, phase, anchor: start(anchor), focus: start(focus)};
}

// Painting, formatting and dragging use the same closure over merged owners.
// Keep every page fragment of an included logical cell.
export function selectedBlockCells(all: CellBox[], s: Extract<Selection, {kind:'cells'|'table'}>) {
  if (s.kind === "table" || s.phase === 3) return all;
  const a = all.find((c) => c.cellIdx === s.anchor.cell)!;
  const b = all.find((c) => c.cellIdx === s.focus.cell)!;
  if (!a || !b) throw Error("셀 선택이 만료되었습니다.");
  let r0 = Math.min(a.row, b.row),
    r1 = Math.max(a.row + a.rowSpan - 1, b.row + b.rowSpan - 1),
    c0 = Math.min(a.col, b.col),
    c1 = Math.max(a.col + a.colSpan - 1, b.col + b.colSpan - 1);
  // Close the rectangle over real merged spans; never invent cells or split
  // a merged owner just because its anchor was not an original endpoint.
  for(let changed=true;changed;){changed=false;for(const c of all)if(c.row<=r1&&c.row+c.rowSpan>r0&&c.col<=c1&&c.col+c.colSpan>c0){
    const next=[Math.min(r0,c.row),Math.max(r1,c.row+c.rowSpan-1),Math.min(c0,c.col),Math.max(c1,c.col+c.colSpan-1)];
    if(next.some((n,i)=>n!==[r0,r1,c0,c1][i])){[r0,r1,c0,c1]=next;changed=true;}
  }}
  return all.filter(
    (c) =>
      c.row <= r1 &&
      c.row + c.rowSpan > r0 &&
      c.col <= c1 &&
      c.col + c.colSpan > c0,
  );
}

export const cellPhysicalBorderKey = /^border(Left|Right|Top|Bottom|InsideH|InsideV)\.(type|width|color)$/;
export type CellBlockPosition = Extract<Position, {kind: 'cell'}>;
type ZoneLine = {type: number; width: number; color: string};
export type ZoneFormat = Record<`border${typeof sides[number]}`, ZoneLine> & {
  borderFillId: number; fillType: string; fillColor: string; patternType: number; patternColor: string;
};

function cellBlockGeometry(all: CellBox[], ids: number[]) {
  const byId = new Map(all.map(c => [c.cellIdx, c]));
  const chosen = new Set(ids);
  const cells = [...byId.values()].filter(c => chosen.has(c.cellIdx));
  if (!cells.length || chosen.size !== ids.length || cells.length !== chosen.size ||
      cells.some(c => c.rowSpan < 1 || c.colSpan < 1))
    throw Error("테두리·배경을 적용할 셀을 다시 선택하세요.");
  const startRow = Math.min(...cells.map(c => c.row));
  const startCol = Math.min(...cells.map(c => c.col));
  const endRow = Math.max(...cells.map(c => c.row + c.rowSpan - 1));
  const endCol = Math.max(...cells.map(c => c.col + c.colSpan - 1));
  const area = cells.reduce((sum, c) => sum + c.rowSpan * c.colSpan, 0);
  if (area !== (endRow - startRow + 1) * (endCol - startCol + 1))
    throw Error("하나의 셀처럼 적용하려면 병합 셀을 포함해 빈틈 없는 사각형을 선택하세요.");
  return {cells, range: [startRow, startCol, endRow, endCol] as const};
}

export function cellBlockRectangle(all: CellBox[], ids: number[]) {
  return cellBlockGeometry(all, ids).range;
}

export function cellBlockZone(a: RhwpAdapter, focus: CellBlockPosition, range: ReturnType<typeof cellBlockRectangle>) {
  if (nested(focus))
    return a.call('getCellZonePropertiesByPath', focus.sec, focus.para, a.path(focus), ...range);
  return a.call('getCellZoneProperties', focus.sec, focus.para, focus.control, ...range);
}

export function cellBlockMasks(all: CellBox[], ids: number[]) {
  const {cells, range: [r0,c0,r1,c1]} = cellBlockGeometry(all, ids);
  const masks = new Map<number, Props>();
  for (const c of cells) {
    const edge: Props = {};
    if (c.row === r0) edge["borderTop.type"] = 0;
    if (c.col === c0) edge["borderLeft.type"] = 0;
    if (c.row + c.rowSpan === r1 + 1) edge["borderBottom.type"] = 0;
    if (c.col + c.colSpan === c1 + 1) edge["borderRight.type"] = 0;
    masks.set(c.cellIdx, edge);
  }
  return masks;
}
export function cellBlockPlan(all: CellBox[], ids: number[], props: Props) {
  const masks = cellBlockMasks(all, ids);
  if (Object.keys(props).some(key => key !== "background" && !cellPhysicalBorderKey.test(key)))
    throw Error("선택 범위의 테두리와 단색 배경만 변경할 수 있습니다.");
  return new Map(ids.map(id => {
    const delta: Props = {};
    if (props.background !== undefined) delta.background = props.background;
    for (const side of sides) {
      const perimeter = Object.hasOwn(masks.get(id)!, `border${side}.type`);
      const input = perimeter ? side : side === "Top" || side === "Bottom" ? "InsideH" : "InsideV";
      for (const field of ["type", "width", "color"] as const) {
        const value = props[`border${input}.${field}`];
        if (value === undefined) continue;
        if (field === "color" ? typeof value !== "string" || !/^#[\da-f]{6}$/i.test(value)
          : typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > (field === "type" ? 3 : 15))
          throw Error("선 모양·굵기·색을 확인하세요.");
        delta[`border${side}.${field}`] = value;
      }
    }
    return [id, delta];
  }));
}
type PreparedBlockValues = {cells: CellBox[]; all: CellBox[]; read: (id: number) => TablePropertyMember["values"]};
export function cellBlockState(editor: Interaction, s: Selection, prepared?: PreparedBlockValues): FormatState {
  if(s.kind!=='cells'||s.focus.kind!=='cell'||nested(s.focus)&&!editor.adapter.cellZonePathAvailable)
    throw Error('하나의 셀 범위는 셀 블록에서 사용하세요. 기존 소유권·원본은 유지합니다.');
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
    const raw=prepared ? prepared.read(c.cellIdx) : editor.adapter.cellAppearanceProps(p);
    const state:FormatState=displayed('cell',raw);
    if(raw.fillType!=='solid'&&raw.fillType!=='none')state.background=undefined;
    return {id:c.cellIdx,state};
  });
  const result:FormatState={},mixedFields:string[]=[],unavailableFields:string[]=[];
  for(const key of ['background',...['Left','Right','Top','Bottom'].flatMap(side=>['type','width','color'].map(k=>`border${side}.${k}`))]) {
    const relevant=samples.filter(v=>key==='background'||Object.hasOwn(masks.get(v.id)??{},key.replace(/\.(type|width|color)$/,'.type')));
    // Cell borders are underneath a new range. They do not give that range a line style.
    if (key.endsWith('.type')) {
      result[key] = 0;
      continue;
    }
    const summary=mixed(relevant.map(v=>({[key]:v.state[key]})) as Props[]);
    result[key]=summary[key];
    mixedFields.push(...(summary.__mixedFields as string[]??[]));
    unavailableFields.push(...(summary.__unavailableFields as string[]??[]));
  }
  result.__mixedFields=mixedFields;result.__unavailableFields=unavailableFields;
  return result;
}
