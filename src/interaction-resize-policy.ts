import type { RhwpAdapter } from "./adapter.js";
import type { Interaction } from "./interaction.js";
import { nested, type CellBox, type Command, type ParagraphTarget, type Position, type Selection } from "./model.js";
import { HU_PER_CSS_PX } from "./layout-units.js";
import { prepareMergedGridResize } from "./merged-grid-resize.js";
import { paragraphAdjustmentRaw } from "./paragraph-adjustments.js";
import { UnsupportedTableOperation } from "./table-capability.js";
import { redistribution, resizeCells } from "./table-resize-command.js";
import type { WidthLookup } from "./width-preview-reads.js";

type Resize = Extract<Command, {type: "resize"}>;
type Cell = Extract<Position, {kind: "cell"}>;
export type WidthPreviewAdmission =
  (position: Position, resolved: ParagraphTarget | undefined, grid: readonly CellBox[]) => WidthLookup | undefined;
export type ResizePreview = {
  observeResizeGrid?: (p: Position, grid: CellBox[]) => void;
  displayCells?: RhwpAdapter["cells"];
  widthInputs?: WidthPreviewAdmission;
  resolved?: ParagraphTarget;
};

// The menu may provide short-lived read projections. Execution never receives
// a preview and therefore repeats the full check against canonical cell data.
export function validateResize(
  editor: Pick<Interaction, "adapter" | "cells">,
  s: Selection,
  command: Resize,
  preview?: ResizePreview,
) {
  if (command.cellOnly && !command.redistribute) throw Error("현재 셀 조절 축이 없습니다.");
  if (command.redistribute) {
    redistribution(editor, command, s);
    return;
  }
  const a = editor.adapter;
  const p = s.focus;
  if (p.kind !== "cell" || nested(p))
    throw new UnsupportedTableOperation("resize-scope", "중첩 또는 본문 크기 변경 미지원");
  if (![command.width, command.height].every(Number.isFinite)) throw Error("유효한 크기 변경량이 필요합니다.");
  const {displayCells, observeResizeGrid, widthInputs, resolved} = preview ?? {};
  const all = displayCells ? displayCells(p) : a.cells(p);
  observeResizeGrid?.(p, all);
  if (all.some(c => c.rowSpan > 1 || c.colSpan > 1)) {
    const merged = prepareMergedGridResize(a, s, command, editor.cells(s));
    if (merged) return merged;
  }
  const selected = resizeCells(editor, command, s, displayCells);
  const { width, height } = command;
  if (width !== 0 && selected.some(c => c.colSpan > 1) && !(command.trackBoundary && a.widthContentFrameIdentified))
    throw new UnsupportedTableOperation("resize-scope", "열 병합 셀 너비 변경 보류: 설치 Core 표 폭 정합성 검토 중");
  if (height !== 0 && selected.some(c => c.rowSpan > 1))
    throw new UnsupportedTableOperation("resize-height-scope", a.heightCandidateIdentified
      ? "고정 후보도 세로 복수·행 병합 셀 높이 범위는 미입증: 변경 보류 · 검토 중"
      : "세로 복수·행 병합 셀 높이 변경 보류: 설치 Core 크기 정확성 검토 중");

  // Fixed shrink never raises an undersized stored height to the content floor.
  // Other mismatched frames retain their guard and History's exact no-op check.
  const fixedShrink = width === 0 && height < 0 && a.heightCandidateIdentified;
  if (height !== 0 && !fixedShrink && selected.some(c =>
    c.colSpan > 1 && Math.abs(c.h * HU_PER_CSS_PX - a.cellProps({...p, cell: c.cellIdx}).height) >= 4))
    throw new UnsupportedTableOperation("resize-merged-height-frame", "선언 높이와 표시 높이가 다른 병합 셀의 높이 조절은 보류합니다.");
  if (width > 0) {
    const readWidth: WidthLookup = widthInputs?.(p, resolved, all) ??
      ((method, ...args) => a.call(method, ...args));
    assertWidthFits(a, p, all, selected, width, readWidth);
  }
}

function assertWidthFits(
  a: RhwpAdapter,
  p: Cell,
  all: readonly CellBox[],
  selected: readonly CellBox[],
  delta: number,
  readWidth: WidthLookup,
) {
  // Only the single-column, horizontal inline body frame is provable here.
  const page = readWidth("getPageDef", p.sec);
  const cols = a.call("getColumnDef", p.sec);
  const table = readWidth("getTableProperties", p.sec, p.para, p.control);
  const para = a.call("getParaPropertiesAt", p.sec, p.para);
  const raw = paragraphAdjustmentRaw(a, {kind: "body", sec: p.sec, para: p.para, offset: 0});
  // ParaShape IR margins are exact 2x HU. The display query rounds to CSS px.
  const margins = [raw.LeftMargin, raw.RightMargin].map(v => typeof v === "number" ? v : NaN);
  if (cols.columnCount !== 1 || page.landscape || page.marginGutter !== 0 ||
      !table.treatAsChar || table.cellSpacing !== 0 || table.hasCaption || table.horzOffset !== 0 ||
      table.textWrap !== "TopAndBottom" || margins.some(v => !Number.isSafeInteger(v) || v < 0) ||
      !Number.isFinite(para.indent) || para.indent > 0)
    throw new UnsupportedTableOperation("resize-scope", "현재 배치의 표 폭 상한 확인 불가: 크기 증가 보류");
  // Do not grant negative first-line overhang as resize space.
  const bound = page.width - page.marginLeft - page.marginRight - margins.reduce((sum, v) => sum + Math.trunc(v / 2), 0);
  const chosen = new Set(selected.map(c => c.cellIdx));
  const cells = all.map(c => ({
    ...c, width: readWidth("getCellProperties", p.sec, p.para, p.control, c.cellIdx).width,
  }));
  if (![page.width, page.marginLeft, page.marginRight, table.outerLeft, table.outerRight].every(v => Number.isFinite(v) && v >= 0) ||
      !Number.isFinite(bound) || bound <= 0 || cells.some(c => !Number.isFinite(c.width) || c.width <= 0))
    throw Error("표 폭 상한 확인 불가");
  const rows = new Set(cells.map(c => c.row));
  const projected = Math.max(...[...rows].map(row => cells
    .filter(c => c.row <= row && row < c.row + c.rowSpan)
    .reduce((sum, c) => sum + c.width + (chosen.has(c.cellIdx) ? delta : 0), 0)));
  if (projected + table.outerLeft + table.outerRight > bound)
    throw new UnsupportedTableOperation("resize-parent-bound", "표 너비가 본문 여백을 제외한 부모 폭을 초과합니다.");
}
