import type { Interaction } from "./interaction.js";
import { nested, type Command, type Props, type Selection } from "./model.js";
import { cellLayoutHold, hasCellLayout } from "./cell-layout.js";
import { assertNestedRowDeletion } from "./nested-table-structure.js";

type Cells = Pick<Interaction, "adapter" | "cells">;
type Table = Cells & Pick<Interaction, "selectedDeleteTracks" | "tableTrackDraftProfile" | "tableTrackDeleteCounts">;
type TableEdit = Extract<Command, {type: "table-edit"}>;

export function assertCellFormat(editor: Cells, s: Selection, props: Props) {
  if (!hasCellLayout(props)) return;
  const p = s.focus;
  if (p.kind !== "cell" || nested(p)) throw Error("일반 셀의 안 여백·세로 정렬만 지원합니다.");
  const selected = s.kind === "cells" || s.kind === "table"
    ? editor.cells(s)
    : editor.adapter.cells(p).filter(c => c.cellIdx === p.cell);
  if (selected.some(c => c.rowSpan !== 1 || c.colSpan !== 1)) throw Error(cellLayoutHold);
  for (const c of selected) editor.adapter.validateCellBox({ ...p, cell: c.cellIdx }, props);
}

function assertMergeRectangle(editor: Cells, s: Selection) {
  if (s.kind !== "cells") throw Error("병합할 셀 블록을 먼저 선택하세요.");
  const cells = editor.cells(s);
  if (cells.length < 2) throw Error("병합하려면 두 개 이상의 셀을 선택하세요.");
  const r0 = Math.min(...cells.map(c => c.row));
  const c0 = Math.min(...cells.map(c => c.col));
  const r1 = Math.max(...cells.map(c => c.row + c.rowSpan));
  const c1 = Math.max(...cells.map(c => c.col + c.colSpan));
  const area = cells.reduce((sum, c) => sum + c.rowSpan * c.colSpan, 0);
  if (area !== (r1 - r0) * (c1 - c0)) throw Error("병합할 셀을 빈틈 없는 사각형으로 선택하세요.");
}

function assertTrackChange(editor: Table, s: Selection, command: TableEdit) {
  const p = s.focus;
  const { operation, after, fromCellBlock } = command;
  const count = command.count ?? 1;
  if (p.kind !== "cell" || !Number.isSafeInteger(count) || count < 1 || count > 16 ||
      (after !== undefined && typeof after !== "boolean") || operation === "merge" || operation === "split")
    throw Error("표의 줄/칸 수·위치를 확인하세요.");
  const all = editor.adapter.cells(p);
  const selected = s.kind === "cells" ? editor.cells(s) : all.filter(c => c.cellIdx === p.cell);
  const first = selected[0];
  if (!first) throw Error("줄이나 칸의 기준 셀을 선택하세요.");
  const axis = operation.startsWith("row") ? "row" : "col";
  const span = axis === "row" ? "rowSpan" : "colSpan";
  const deleting = operation.endsWith("-delete");
  if (nested(p)) {
    if (fromCellBlock || !(s.kind === "caret" || s.kind === "cells") || selected.length !== 1)
      throw Error("중첩 표에서 편집 기준 셀 하나를 선택하세요.");
    if (deleting && count !== (operation === "row-delete" ? first.rowSpan : first.colSpan)) throw Error("기준 셀이 차지하는 줄이나 칸을 확인하세요.");
  } else if (fromCellBlock) {
    if ((operation !== "row-delete" && operation !== "col-delete") || s.kind !== "cells" ||
        command.count === undefined || after !== undefined || editor.selectedDeleteTracks()[axis] !== count)
      throw Error("선택한 줄/칸을 확인할 수 없습니다. 취소 후 다시 선택하세요.");
  } else {
    const adding = operation.endsWith("-add");
    const merged = editor.tableTrackDraftProfile(adding, s, all) === "merged";
    if (merged && !adding && count !== editor.tableTrackDeleteCounts(s, all)[axis])
      throw Error("기준 셀이 차지하는 줄이나 칸을 확인하세요.");
  }
  const size = Math.max(...all.map(c => c[axis] + c[span]));
  if (operation.endsWith("delete") && first[axis] + count > size) throw Error("지울 줄/칸 수가 현재 표 경계를 넘습니다.");
}

// Preview and execution check the same logical block. Fragments that paint
// multiple times on a page are resolved by Interaction.cells before use.
export function assertTableEdit(editor: Table, s: Selection, command: TableEdit) {
  if (command.operation === "row-delete" && nested(s.focus))
    assertNestedRowDeletion(editor.adapter, s,
      s.kind === "cells" ? editor.cells(s).map(c => c.cellIdx) : [s.focus.kind === "cell" ? s.focus.cell : -1],
      command.count);
  if (command.count !== undefined || command.after !== undefined || command.fromCellBlock)
    assertTrackChange(editor, s, command);
  if (command.operation === "merge") assertMergeRectangle(editor, s);
}
