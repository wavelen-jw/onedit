import { selectedBlockCells, uniqueCells } from "./cell-block-scope.js";
import { sameTable, type CellBox, type Position, type Selection } from "./model.js";
import { trackRefusal, type Axis } from "./table-track-receipt.js";

type Cell = Extract<Position, {kind:"cell"}>;
type Block = Extract<Selection, {kind:"cells"}>;

const far = (c:CellBox, axis:Axis) => axis === "column" ? c.col + c.colSpan : c.row + c.rowSpan;
const across = (c:CellBox, axis:Axis) => axis === "column" ? c.row : c.col;
const extent = (c:CellBox, axis:Axis) => axis === "column" ? c.rowSpan : c.colSpan;

export type EdgeScope = Readonly<{
  owner: Cell;
  rangeEnd?: Cell;
  axis: Axis;
  boundary: number;
  intent: "cellRowBoundary" | "localRowBoundary" | "internalBoundary";
  members: CellBox[];
}>;

// The owner is the cell to the left of a vertical seam, or above a horizontal
// seam. Pointer picks within the block and Shift+arrows use the same scope.
// A pointer outside that block is a separate, whole-track gesture.
export function selectedEdgeScope(grid:CellBox[], s:Block, axis:Axis, hit?:CellBox):EdgeScope|undefined {
  if (!sameTable(s.anchor,s.focus)) throw trackRefusal("differentSelectionTable");
  const block = selectedBlockCells(grid,s);
  if (!block.length || hit && !block.some(c=>c.cellIdx===hit.cellIdx)) return;
  const boundary = hit ? far(hit,axis) : Math.max(...block.map(c=>far(c,axis)));
  if (boundary >= Math.max(...grid.map(c=>far(c,axis)))) return;
  const candidates = uniqueCells(block.filter(c=>far(c,axis)===boundary))
    .sort((a,b)=>across(a,axis)-across(b,axis));
  const first = candidates[0], last = candidates.at(-1);
  if (!first || !last) throw trackRefusal("unownedBoundary");
  const start = across(first,axis);
  const end = across(last,axis) + extent(last,axis);
  const whole = start===0 && end===Math.max(...grid.map(c=>across(c,axis)+extent(c,axis)));
  const point = (c:CellBox):Cell=>({...s.focus,cell:c.cellIdx,cellPara:0,offset:0});
  return {
    axis,boundary,members:candidates,owner:point(first),
    intent:whole?"internalBoundary":axis==="column"?"cellRowBoundary":"localRowBoundary",
    ...(!whole && last!==first ? {rangeEnd:point(last)} : {}),
  };
}
