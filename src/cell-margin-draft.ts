import type { RhwpAdapter } from "./adapter.js";
import { copy, nested, type Position, type Props } from "./model.js";
import { cellPaddingKeys } from "./cell-layout.js";

type Cell = Extract<Position, {kind:"cell"}>;
export type MarginUndo = ReadonlyArray<{p: Cell; values: Props}>;

// The per-cell delta contains the enable flag only on an off -> on transition.
// Hancom undoes the flag and alignment, but retains the edited numeric fields
// in that cell even across Save As. Do not carry defaults between cells.
export function cellFormatHistory(plan: readonly {p: Position; props: Props}[]) {
  const dormantMargins: MarginUndo[number][] = [];
  for (const {p, props} of plan) {
    if (p.kind !== "cell" || nested(p) || props.applyInnerMargin !== true) continue;
    const values: Props = {};
    for (const key of cellPaddingKeys) if (key in props) values[key] = props[key];
    if (Object.keys(values).length) dormantMargins.push({p:copy(p), values});
  }
  return dormantMargins.length ? {label:"cell" as const, dormantMargins} : "cell" as const;
}

// Called inside travel's rollback boundary after restoring this exact document
// snapshot. Never run on a failed command, Redo, or composition cancellation.
export function restoreDormantMargins(adapter: RhwpAdapter, changes: MarginUndo) {
  for (const {p, values} of changes) {
    const before = adapter.cellProps(p);
    if (before.applyInnerMargin !== false) continue;
    adapter.assertEditable(p);
    adapter.cellFormat(p, values, true);
    const after = adapter.cellProps(p);
    if (after.applyInnerMargin !== false || after.verticalAlign !== before.verticalAlign ||
        cellPaddingKeys.some(key => after[key] !== (values[key] ?? before[key])))
      throw Error("실행 취소 후 셀 안 여백이 일치하지 않습니다.");
  }
}
