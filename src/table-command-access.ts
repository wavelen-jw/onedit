import type { Interaction } from "./interaction.js";
import { nested, type Command } from "./model.js";
import { sameEditTarget } from "./edit-target.js";
import { sameSelectionReference } from "./selection-identity.js";
import { coreRuntimeSupportsNestedTableCreation } from "./core-runtime.js";
import { bodyTableSelection, cellBlockTableInsertion, planBodySelectionToTable,
  planTableInsertionBeforeObject, supportsTableConversionOptions } from "./table-insert-target.js";

export type TableTarget = ReturnType<Interaction["capture"]>;
export type TableEntry = "create" | "convert" | "quick" | "quick-inline";
export type TableDraft = "table-add" | "table-delete" | "cell-split";
export type SelectedTracks = ReturnType<Interaction["selectedDeleteTracks"]>;
type Grid = ReturnType<Interaction["adapter"]["cells"]>;

export function sameTableTarget(expected: TableTarget, current: TableTarget) {
  return sameEditTarget(expected, current) && sameSelectionReference(expected.paths, current.paths);
}

// A menu projection is not permission to mutate. Check the current selection,
// including both structural paths, again on invocation and on form submission.
export function assertTableEntry(editor: Interaction, target: TableTarget, mode: TableEntry, busy: boolean) {
  const a = editor.adapter;
  if (busy || a.transientEdit) throw Error("입력·저장·다른 대화상자를 마친 후 사용하세요.");
  if (!sameTableTarget(target, editor.capture())) throw Error("삽입 위치가 바뀌었습니다. 닫고 다시 여세요.");
  const s = target.selection;
  const range = bodyTableSelection(s);
  if (mode === "convert") {
    if (!range) throw Error("표로 바꿀 본문 문자열을 선택하세요.");
    if (!supportsTableConversionOptions(a)) throw Error("이 실행 버전은 구분자 지정 변환을 지원하지 않습니다.");
    for (const position of range) a.assertEditable(position);
  } else if (mode === "create" && range) {
    planBodySelectionToTable(a, s);
  } else if (s.kind === "table") {
    if (mode === "quick") throw Error("표 만들기에서 선택한 표의 앞에 삽입하세요.");
    planTableInsertionBeforeObject(a, s);
  } else {
    if (!cellBlockTableInsertion(s) && (!(s.focus.kind === "body" || s.focus.kind === "cell") ||
        !(s.kind === "caret" || s.kind === "text"))) throw Error("본문이나 셀 안의 글자 위치에 커서를 두세요.");
    if (s.focus.kind === "cell" && !coreRuntimeSupportsNestedTableCreation(a.doc))
      throw Error("이 위치에는 표를 넣을 수 없습니다.");
    a.validate(s.focus);
    for (const t of editor.targets(s)) a.assertEditable(t.p);
    a.assertEditable(s.focus);
  }
  return target;
}

export function tableEntryReason(editor: Interaction, mode: TableEntry, busy: boolean) {
  try {
    assertTableEntry(editor, editor.capture(), mode, busy);
    return "";
  } catch (e) {
    return e instanceof Error ? e.message : typeof e === "string" ? e : "이 위치에는 표를 넣을 수 없습니다.";
  }
}

export const quickTableEntries = {table: "quick", "inline-table": "quick-inline"} as const;

export function quickTableCommand(mode: "quick" | "quick-inline"): Extract<Command, {type:"insert-table"}> {
  return {type:"insert-table", rows:2, cols:2, ...(mode === "quick-inline" && {inline:true})};
}

export const singleTrackReason = "줄/칸을 추가하거나 지우려면 셀 하나를 선택하세요.";

export function directTableReason(editor: Interaction, command: Extract<Command, {type:"table-edit"}>,
  busy: boolean, projection?: {multiple: boolean; reason: Interaction["tableCommandReason"]}) {
  if (busy || editor.adapter.transientEdit) return "입력 처리 중";
  if (command.operation !== "merge" && command.operation !== "split" &&
      (projection?.multiple ?? editor.hasMultipleSelectedCells())) return singleTrackReason;
  return projection ? projection.reason(command) : editor.tableCommandReason(command);
}

// Only the block-delete prompt can carry exact tracks. A menu may share
// a read-only grid within one projection. Never pass that grid to execute.
export function planTableDraft(editor: Interaction, mode: TableDraft, projection?: {grid: Grid; multiple: boolean},
  tracks?: SelectedTracks) {
  const s = editor.selection, p = s.focus;
  if (p.kind !== "cell") throw Error("표의 셀을 선택하세요.");
  if (editor.adapter.transientEdit) throw Error("입력 처리 중");
  const child = nested(p);
  const grid = projection?.grid;
  const nestedOptions: ReturnType<Interaction["nestedTrackDraftOptions"]> = [];
  if (tracks) {
    const current = editor.selectedDeleteTracks();
    if (child || mode !== "table-delete" || (!tracks.row && !tracks.col) ||
        tracks.row !== current.row || tracks.col !== current.col)
      throw Error("선택한 줄/칸을 확인할 수 없습니다. 취소 후 다시 선택하세요.");
  } else if (mode === "cell-split") {
    editor.tableSplitDraftTarget(s, grid);
  } else {
    if ((projection?.multiple ?? editor.hasMultipleSelectedCells()) &&
        (child || s.kind !== "cells")) throw Error(singleTrackReason);
    if (child) {
      nestedOptions.push(...editor.nestedTrackDraftOptions(mode === "table-add" ? "add" : "delete"));
      if (!nestedOptions.length) throw Error("중첩 표에서 줄이나 칸을 편집할 기준 셀 하나를 선택하세요.");
    }
  }
  const merged = !child && mode !== "cell-split" && !tracks &&
    editor.tableTrackDraftProfile(mode === "table-add", s, grid) === "merged";
  const deleteCounts = mode === "table-delete" && !tracks ? editor.tableTrackDeleteCounts(s, grid) : undefined;
  return { focus:p, child, merged, nestedOptions, deleteCounts };
}
