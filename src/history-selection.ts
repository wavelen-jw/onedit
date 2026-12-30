import type { RhwpAdapter } from "./adapter.js";
import { nested, ordered, samePosition, type Command, type Position, type Selection } from "./model.js";

type SelectionReader = Pick<RhwpAdapter, "cells" | "inline" | "length" | "count" | "validate" | "textOffset">;
type RestoreSelection = {
  undoSelection: Selection;
  redoSelection?: Selection | ((applied: Selection) => Selection);
};

// Only resolve an inline boundary AFTER the structural edit. The table may have
// moved, or its host paragraph may have split at the original insertion point.
function tableRedoCaret(reader: SelectionReader, applied: Selection, edge: "before" | "after"): Selection {
  const p = applied.focus;
  if (p.kind !== "cell" || p.textbox) return applied;
  const inCell: Selection = {kind: "caret", focus: p};
  if (nested(p)) return inCell;
  const host = {kind: "body" as const, sec: p.sec, para: p.para, offset: 0};
  const slot = reader.inline(host).find(item => item.controlIndex === p.control);
  if (!slot) return inCell;
  const created = edge === "after";
  const target = created && slot.offset === 0 && reader.length(host) === 1 && host.para + 1 < reader.count(host)
    ? {...host, para: host.para + 1}
    : {...host, offset: slot.offset + (created ? 1 : 0)};
  reader.validate(target);
  return {kind: "caret", focus: target};
}

const caret = (focus: Position): Selection => ({kind:"caret", focus});

/** Formatting has no text delta. Restore the directional range and caret
 * affinity on both traversals. A cell block has its own navigation semantics. */
export function formatHistorySelection(
  operation: "char" | "paragraph" | "char-relative" | "paragraph-relative",
  s: Selection,
  blockInReadingOrder: () => readonly number[],
): RestoreSelection {
  if (s.kind === "text" || s.kind === "caret") return {undoSelection:s, redoSelection:s};
  if (s.kind !== "cells") return {undoSelection:s};
  if (operation === "char-relative") {
    const active = caret({...s.focus, cellPara:0, offset:0});
    return {undoSelection:active, redoSelection:active};
  }
  const cells = blockInReadingOrder();
  if (!cells.length) throw Error("서식을 적용할 셀 범위를 확인할 수 없습니다.");
  const at = (cell: number) => caret({...s.focus, cell, cellPara:0, offset:0});
  const first = at(cells[0]), last = at(cells[cells.length - 1]);
  return {
    undoSelection: operation === "paragraph-relative" ? first : s,
    redoSelection: last,
  };
}

export function resizeHistorySelection(initial: Selection, before?: Selection): RestoreSelection {
  // Hancom keeps the block for consecutive resize steps, but both history
  // directions resume typing at the start of the active cell. For drags,
  // take the user's pre-gesture block, never the synthetic boundary target.
  const live = before ?? initial;
  if (live.kind === "cells") {
    const caret: Selection = {kind: "caret", focus: {...live.focus, cellPara: 0, offset: 0}};
    return {undoSelection: caret, redoSelection: caret};
  }
  return {undoSelection: live, redoSelection: before?.kind === "caret" ? before : undefined};
}

/** Keep the committed UI selection separate from both positions kept by History.
 * A missing redo policy means that the immediate selection is also safe on redo. */
export function historySelection(
  reader: SelectionReader,
  command: Command,
  target: Selection,
  initial: Selection,
  resizeBefore?: Selection,
): RestoreSelection {
  const {focus} = target;
  switch (command.type) {
    case "delete":
      // Restoring a character places the caret AFTER it, for both directions.
      // Structural slots and paragraph joins have their own restoration rules.
      if (!command.backward && target.kind === "caret" && initial.kind === "caret" &&
          samePosition(focus, initial.focus) && target.afterCellTable === undefined &&
          target.afterBodyTable === undefined && target.tableContinuation === undefined &&
          focus.offset < reader.length(focus) &&
          reader.textOffset(focus, focus.offset + 1) === reader.textOffset(focus) + 1) {
        return {undoSelection:caret({...focus, offset:focus.offset + 1})};
      }
      break;
    case "insert-table":
      if (command.inline && !command.useEmptyBodyHost && target.kind === "caret" && focus.kind === "body") {
        return {undoSelection: initial, redoSelection: next => tableRedoCaret(reader, next, "after")};
      }
      break;
    case "clear-cells":
      if (target.kind === "cells") {
        // Undo restores the block. Redo resumes typing inside the cleared cell.
        return {undoSelection: initial, redoSelection: {kind: "caret", focus: {...target.focus, cellPara: 0, offset: 0}}};
      }
      break;
    case "insert":
      if (command.typedReplacement && target.kind === "text" && target.anchor.kind === "body" &&
          focus.kind === "body" && !samePosition(target.anchor, focus)) {
        return {undoSelection: {kind: "caret", focus: ordered(target.anchor, focus)[1]}};
      }
      break;
    case "table-edit": {
      if (focus.kind !== "cell" || !(target.kind === "caret" || target.kind === "cells" && target.phase === 1)) break;
      const adding = command.operation.endsWith("-add");
      const child = nested(focus);
      const counted = !child && command.count !== undefined;
      const eligible = child ? adding : counted || command.fromTableTab || command.fromTableKey;
      if (!eligible) break;
      // Only implicit table commands and nested additions need the unmerged-grid check.
      if (!counted && !reader.cells(focus).every(cell => cell.rowSpan === 1 && cell.colSpan === 1)) break;
      return {
        undoSelection: {kind: "caret", focus: {...focus, cellPara: 0, offset: 0}},
        redoSelection: adding ? next => tableRedoCaret(reader, next, "before") : undefined,
      };
    }
    case "resize":
      return resizeHistorySelection(initial, resizeBefore);
  }
  return {undoSelection: initial};
}
