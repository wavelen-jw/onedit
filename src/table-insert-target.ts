import type { RhwpAdapter } from "./adapter.js";
import type { Command, Position, Selection } from "./model.js";
import { crossSectionBounds, ordered, samePosition } from "./model.js";

type Body = Extract<Position, {kind: "body"}>;
/** A block inserts at the start of its active cell, in either selection direction. */
export function cellBlockTableInsertion(selection: Selection) {
  if (selection.kind === "cells") return {...selection.focus, cellPara: 0, offset: 0};
}

export function bodyTableSelection(selection: Selection) {
  if (selection.kind !== "text" || selection.anchor.kind !== "body" ||
      selection.focus.kind !== "body" || samePosition(selection.anchor, selection.focus)) return;
  return (crossSectionBounds(selection) ?? ordered(selection.anchor, selection.focus)) as readonly [Body, Body];
}

export function supportsTableConversionOptions(a: RhwpAdapter) {
  return typeof a.doc.previewBodySelectionToTableWithOptions === "function" &&
    typeof a.doc.convertBodySelectionToTableWithOptions === "function";
}

export function planBodySelectionToTable(a: RhwpAdapter, selection: Selection,
  options?: Extract<Command, {type: "convert-body-selection-to-table"}>["options"]) {
  const range = bodyTableSelection(selection);
  if (!range || typeof a.doc.previewBodySelectionToTable !== "function" ||
      typeof a.doc.convertBodySelectionToTable !== "function")
    throw Error("선택한 본문을 표로 옮길 수 없습니다.");
  const [from, to] = range;
  a.assertEditable(from);
  a.assertEditable(to);
  const args = [from.sec, from.para, from.offset, to.sec, to.para, to.offset] as const;
  if (options && !supportsTableConversionOptions(a))
    throw Error("이 실행 버전은 구분자 지정 변환을 지원하지 않습니다.");
  const encoded = options && JSON.stringify(options);
  const preview = encoded
    ? a.call("previewBodySelectionToTableWithOptions", ...args, encoded)
    : a.call("previewBodySelectionToTable", ...args);
  if (!preview.ok || !Number.isSafeInteger(preview.rowCount) || preview.rowCount < 1 ||
      (encoded && (!Number.isSafeInteger(preview.columnCount) || preview.columnCount < 1)))
    throw Error("선택한 본문의 표 구성을 확인하지 못했습니다.");
  return () => {
    const result = encoded
      ? a.call("convertBodySelectionToTableWithOptions", ...args, encoded)
      : a.call("convertBodySelectionToTable", ...args);
    if (!result.ok || result.sectionIdx !== from.sec || result.paraIdx !== from.para ||
        result.bodyLogicalOffset !== from.offset ||
        result.rowCount !== preview.rowCount || result.columnCount !== preview.columnCount ||
        !Number.isSafeInteger(result.controlIdx))
      throw Error("선택한 본문을 표로 옮긴 위치를 확인하지 못했습니다.");
    a.validate(from);
    a.validate({kind: "cell", sec: from.sec, para: from.para,
      control: result.controlIdx, cell: 0, cellPara: 0, offset: 0});
    a.exportChecked();
    return {kind: "caret", focus: from, afterBodyTable: result.controlIdx} as const;
  };
}
type RootControl = {
  list: number;
  para: number;
  controlIndex: number;
  ctrlId: string;
  props?: { Lock?: number; TreatAsChar?: number };
};

function rootControls(a: RhwpAdapter, globalPara: number) {
  return a.call<RootControl[]>("getControls")
    .filter(control => control.list === 0 && control.para === globalPara)
    .sort((left, right) => left.controlIndex - right.controlIndex);
}

export function planTableInsertionBeforeObject(a: RhwpAdapter, selection: Selection) {
  if (selection.kind !== "table" || selection.focus.ancestors?.length)
    throw Error("본문에서 새 표를 넣을 기준 표를 선택하세요.");
  const {sec, para, control} = selection.focus;
  const body: Body = {kind: "body", sec, para, offset: 0};
  a.validate(selection.focus);
  a.assertEditable(body);
  let global = para;
  for (let section = 0; section < sec; section++) global += a.count({...body, sec: section});
  const controls = rootControls(a, global);
  const tables = controls.filter(row => row.ctrlId === "tbl");
  const tableIndex = tables.findIndex(row => row.controlIndex === control);
  if (tableIndex < 0 || tables[tableIndex].props?.Lock)
    throw Error("선택한 표의 소유 위치나 보호 상태를 확인하세요.");
  if (controls.some(row => !["tbl", "secd", "cold"].includes(row.ctrlId)))
    throw Error("같은 문단의 다른 개체와 표의 경계를 확인할 수 없습니다.");
  const positions = a.call<number[]>("getControlTextPositions", sec, para);
  const offset = positions[control];
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > Array.from(a.text(body)).length)
    throw Error("선택한 표의 본문 위치를 확인할 수 없습니다.");
  // The Core split axis counts previous movable controls even if they float.
  // Every other control admitted above is a stationary section/column record.
  const splitOffset = offset + tableIndex;
  const insertAtStart = splitOffset === 0 && controls.length === tables.length;
  const table = a.call("getTableProperties", sec, para, control);
  if (!insertAtStart && splitOffset === 0 && !table.treatAsChar && !a.text(body))
    throw Error("구역 시작에 있는 부동 표의 앞 경계를 안전하게 나눌 수 없습니다.");
  const expectExisting = (pi: number, globalPi: number, index: number) => {
    const row = rootControls(a, globalPi).filter(item => item.ctrlId === "tbl")[index];
    if (!row || JSON.stringify(a.call("getTableProperties", sec, pi, row.controlIndex)) !== JSON.stringify(table))
      throw Error("기존 표 위치 또는 속성이 달라져 새 표 삽입을 취소했습니다.");
  };
  return {
    body,
    makeHost(): Body {
      const original = insertAtStart ? para : para + 1;
      const originalGlobal = insertAtStart ? global : global + 1;
      const originalIndex = insertAtStart ? tableIndex : 0;
      if (!insertAtStart) {
        const split = a.call("splitParagraph", sec, para, splitOffset, undefined);
        if (split.paraIdx !== original) throw Error("기존 표의 앞 문단을 분리하지 못했습니다.");
        expectExisting(original, originalGlobal, originalIndex);
      }
      const inserted = a.call("insertParagraph", sec, original);
      if (inserted.paraIdx !== original) throw Error("새 표 문단을 준비하지 못했습니다.");
      expectExisting(original + 1, originalGlobal + 1, originalIndex);
      return {...body, para: original};
    },
  };
}
