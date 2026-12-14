import type {RhwpAdapter} from "./adapter.js";
import {prepareCellBlockEdit, prepareCellZoneEdit} from "./cell-block-edit.js";
import {cellPhysicalBorderKey} from "./cell-block-scope.js";
import type {CellBorderDraft} from "./cell-border-plan.js";
import {cellLayoutKeys} from "./cell-layout.js";
import {cellFormatHistory} from "./cell-margin-draft.js";
import type {RoutedCommand} from "./command-route.js";
import type {History} from "./history.js";
import type {Position, Props, ParagraphTarget, Selection} from "./model.js";
import {formatHistorySelection} from "./history-selection.js";

export type DirectFormat = Exclude<RoutedCommand<"direct">, {type:"bold"}>;
interface Delta {p: Position; end: number; props: Props; paragraphTarget?: ParagraphTarget}
interface FormatContext {
  adapter: RhwpAdapter;
  history: History;
  selection: Selection;
  plan: (props: Props, borders?: CellBorderDraft) => Delta[];
  // Resolve the full scope separately from deltas; already matching cells
  // remain selected and must not be mistaken for unselected neighbours.
  selectedCells: () => number[];
}

function applyCell(a: RhwpAdapter, {p, props}: Delta) {
  a.cellFormat(p, props);
  const observed = a.cellProps(p);
  if (cellLayoutKeys.some(key => key in props && observed[key] !== props[key]))
    throw Error("셀 안 여백·세로 정렬 재조회가 요청과 일치하지 않습니다.");
}

function commitCellScope(ctx: FormatContext, command: Extract<DirectFormat, {type:"cell"}>) {
  const {adapter:a, history, selection:s} = ctx, p = s.focus;
  const isBorder = (key: string) => key === "background" || cellPhysicalBorderKey.test(key);
  if (p.kind !== "cell" || command.borders || command.cellScope === "block" && s.kind !== "cells")
    throw Error("셀 테두리·배경의 적용 범위를 확인하세요.");
  const selected = ctx.selectedCells();
  const block = command.cellScope === "block";
  if (block && Object.keys(command.props).some(key => !isBorder(key) || key.startsWith("borderInside")))
    throw Error("하나의 셀처럼 적용에서는 바깥쪽 테두리와 단색 배경을 변경할 수 있습니다.");
  const borderProps = Object.fromEntries(Object.entries(command.props).filter(([key]) => isBorder(key)));
  const layoutProps = Object.entries(command.props).filter(([key]) => !isBorder(key));
  const layout = command.cellScope === "physical" && layoutProps.length
    ? ctx.plan(Object.fromEntries(layoutProps)) : [];
  const grid = a.cells(p);
  const apply = block ? prepareCellZoneEdit(a, p, grid, selected, command.props)
    : prepareCellBlockEdit(a, p, grid, selected, borderProps);
  if (!apply && !layout.length) return;
  const reference = a.captureSelection(s);
  return history.transact(cellFormatHistory(layout), s, () => {
    apply?.();
    for (const target of layout) applyCell(a, target);
    return a.resolveSelection(reference);
  });
}

function outsideCells(ctx: FormatContext) {
  const {selection:s, adapter:a} = ctx, focus = s.focus;
  if (focus.kind !== "cell") return [];
  const selected = new Set(ctx.selectedCells());
  return a.cells(focus).filter(c => !selected.has(c.cellIdx)).map(c => {
    const p = {...focus, cell: c.cellIdx};
    return {p, props: a.cellProps(p)};
  });
}

export function commitDirectFormat(ctx: FormatContext, command: DirectFormat): Selection | undefined {
  const {adapter:a, history, selection:s} = ctx;
  if (command.type === "cell" && command.cellScope) return commitCellScope(ctx, command);
  const plan = ctx.plan(command.props, command.type === "cell" ? command.borders : undefined);
  if (!plan.length) return;
  const kind = command.type;
  if (kind === "paragraph" && s.kind === "table") {
    for (const target of plan) if (target.p.kind === "body") a.assertEditable(target.p);
  }
  const reference = a.captureSelection(s);
  const outside = kind === "cell" ? outsideCells(ctx) : [];
  return history.transact(kind === "cell" ? cellFormatHistory(plan) : kind, s, () => {
    for (const t of plan) {
      if (kind === "char") a.format(t.p, t.end, t.props);
      else if (kind === "paragraph") {
        const props = plan.length === 1 && t.p.kind === "body" && t.props.spacingBefore === 0
          ? {...t.props, _oneditSingleParagraphBeforeSpace: true} : t.props;
        a.paragraph(t.p, props, t.paragraphTarget);
      } else applyCell(a, t);
    }
    for (const t of outside)
      if (JSON.stringify(a.cellProps(t.p)) !== JSON.stringify(t.props))
        throw Error("셀별 테두리 변경이 선택 밖의 공유선을 바꾸므로 적용을 취소했습니다. 범위의 바깥선을 바꾸려면 ‘하나의 셀처럼’을 사용하세요.");
    return a.resolveSelection(reference);
  }, kind === "cell" ? {} : formatHistorySelection(kind, s, ctx.selectedCells));
}
