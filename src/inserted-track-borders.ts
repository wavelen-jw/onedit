import type { RhwpAdapter } from "./adapter.js";
import type { Position } from "./model.js";
import { uniqueCells } from "./cell-block-scope.js";

// Capture the pivot before insertion and repair only its affected edges
// inside the same History transaction, after the new indices exist.
export function prepareInsertedTrackBorders(
  a: RhwpAdapter,
  p: Extract<Position, { kind: "cell" }>,
  pivot: number | undefined,
  operation: "row-add" | "col-add",
  count: number,
  after: boolean,
) {
  const cells = uniqueCells(a.cells(p));
  const active = cells.find((cell) => cell.cellIdx === pivot);
  const rows = operation === "row-add";
  const axis = rows ? "row" : "col";
  const cross = rows ? "col" : "row";
  if (!active || cells.some((cell) => cell.rowSpan !== 1 || cell.colSpan !== 1)) return;

  const start = active[axis];
  const perimeter = !cells.some((cell) => (after ? cell[axis] > start : cell[axis] < start));
  const leading = rows ? "borderTop" : "borderLeft";
  const trailing = rows ? "borderBottom" : "borderRight";
  const near = after ? leading : trailing;
  const far = after ? trailing : leading;
  // At the perimeter the outermost copy keeps the outside line. In the middle,
  // new cells repeat the pivot's shared edge and its two transverse edges.
  const insertionIndex = after ? start + 1 : start;
  const first = perimeter ? (after ? start : start + 1) : insertionIndex;
  const source = new Map(
    cells
      .filter((cell) => cell[axis] === start)
      .map((cell) => [cell[cross], a.cellProps({ ...p, cell: cell.cellIdx })] as const),
  );
  return () => {
    const updated = uniqueCells(a.cells(p));
    if (!updated.some((cell) => cell[axis] === start + count))
      throw Error("추가된 마지막 줄/칸의 위치를 확인할 수 없습니다.");
    let changed = 0;
    for (const cell of updated) {
      if (cell[axis] < first || cell[axis] >= first + count) continue;
      const props = source.get(cell[cross]);
      if (!props) continue;
      const target = { ...p, cell: cell.cellIdx, cellPara: 0, offset: 0 };
      let current = a.cellProps(target);
      // Interior tracks contain new cells. Inherit the pivot's own border/fill
      // definition before adjusting the shared edge; adjacent fills may differ.
      if (!perimeter && current.borderFillId !== props.borderFillId) {
        a.assertEditable(target);
        a.call(
          "setCellProperties",
          target.sec,
          target.para,
          target.control,
          target.cell,
          JSON.stringify({ borderFillId: props.borderFillId, preserveNeighborBorders: true }),
        );
        current = a.cellProps(target);
        if (current.borderFillId !== props.borderFillId)
          throw Error("Could not inherit the source cell appearance.");
      }
      const patch: Record<string, string | number> = {};
      for (const side of perimeter ? [far] as const : ["borderLeft", "borderRight", "borderTop", "borderBottom"] as const) {
        const wanted = props[perimeter ? near : side === near ? far : side];
        for (const field of ["type", "width", "color"] as const) {
          if (current[side][field] !== wanted[field]) patch[side + "." + field] = wanted[field];
        }
      }
      if (Object.keys(patch).length) {
        a.assertEditable(target);
        a.cellFormat(target, patch, true);
      }
      changed++;
    }
    if (changed !== count * source.size) throw Error("줄/칸 추가 후 셀 경계를 확인할 수 없습니다.");
  };
}
