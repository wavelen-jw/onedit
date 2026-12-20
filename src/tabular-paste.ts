import type {Interaction} from "./interaction.js";
import {cellPath, sameContainer, type Selection} from "./model.js";
import {restoreShapeRuns, shapeRuns} from "./char-shape-runs.js";
import {PasteFormatUnavailable} from "./paste-format-fallback.js";

// Only a rectangular plain-text clipboard can infer a grid. Do not trim fields,
// parse numbers/formulas, or treat the final record separator as another row.
export function tabularRows(input: string): string[][] {
  const bad = () => { throw new PasteFormatUnavailable("탭으로 나눈 열 수나 따옴표를 확인하세요.", input); };
  if (!input.includes("\t") || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u2028\u2029\ud800-\udfff]/u.test(input)) bad();
  const text = input.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false, closed = false;
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === undefined || c === "\n") bad();
      if (c !== '"') field += c;
      else if (text[i+1] === '"') { field += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (c === "\t" || c === "\n" || c === undefined) {
      row.push(field);
      field = ""; closed = false;
      if (c !== "\t") {
        if (row.length < 2 || (rows.length && rows[0].length !== row.length)) bad();
        rows.push(row);
        row = [];
      }
    } else if (closed) bad();
    else if (!field && c === '"') quoted = true;
    else field += c;
  }
  return rows;
}

export function tabularPaste(editor: Interaction, s: Selection, text: string) {
  const a = editor.adapter, p = s.focus;
  if (p.kind !== "cell" || p.textbox || !["cells", "caret", "text", "table"].includes(s.kind)
    || (s.kind === "text" && !sameContainer(s.anchor,p))) throw Error("표에서 시작 셀을 선택하세요.");
  const rows = tabularRows(text), height = rows.length, width = rows[0].length;
  const boxes = new Map(a.cells(p).map(c => [c.cellIdx, c]));
  const selected = s.kind === "cells" || s.kind === "table" ? editor.cells(s) : [];
  const indices = new Set(selected.map(c => c.cellIdx));
  const bounded = indices.size > 1 || s.kind === "table" || (s.kind === "cells" && s.phase === 3);
  const start = boxes.get(p.cell);
  if (!start || bounded && indices.size !== height * width)
    throw Error("선택한 셀과 붙일 표의 크기가 다릅니다. 시작 셀 하나 또는 같은 크기의 영역을 선택하세요.");
  let top = start.row, left = start.col;
  for (const c of selected) { top = Math.min(top,c.row); left = Math.min(left,c.col); }
  const bySlot = new Map<number, number>();
  for (const c of boxes.values()) {
    const r = c.row - top, col = c.col - left;
    if (r >= height || col >= width || r+c.rowSpan <= 0 || col+c.colSpan <= 0) continue;
    const slot = r*width + col;
    if (c.rowSpan !== 1 || c.colSpan !== 1 || bySlot.has(slot) || bounded && !indices.has(c.cellIdx))
      throw Error("병합 셀을 가로지르지 않는 사각형 영역을 선택하세요.");
    bySlot.set(slot,c.cellIdx);
  }
  if (bySlot.size !== height * width)
    throw new PasteFormatUnavailable("표의 줄이나 칸이 부족합니다. 한 셀에만 붙일 수 있습니다.",text);
  const controls = new Set(a.readModel("getControls").map(c => c.list));
  const changes = rows.flatMap((row, r) => row.map((value, col) => {
    const q = {...p, cell: bySlot.get(r*width+col)!, cellPara:0, offset:0};
    a.assertEditable(q);
    const path = cellPath(q);
    for (const [depth, hop] of path.entries()) {
      const props = a.readModel("getCellPropertiesByPath", q.sec, q.para,
        JSON.stringify(path.slice(0,depth+1)), hop.cellIndex);
      if (props.cellProtect || props.fieldName || props.editableInForm)
        throw Error("보호 셀이나 양식 셀을 포함해 붙일 수 없습니다.");
    }
    if (controls.has(a.list(q).listId))
      throw Error("개체가 있는 셀은 덮어쓸 수 없습니다.");
    const lines = Array.from({length:a.count(q)}, (_,cellPara) => ({...q,cellPara}));
    const read = () => lines.map(line => a.text(line)).join("\n");
    const before = read();
    if (before === value) return;
    const para = JSON.stringify(a.paraProps(q)), shape = a.charProps(q).charShapeId;
    if (typeof shape !== "number" || !Number.isSafeInteger(shape)) throw Error("셀의 글자 서식을 확인할 수 없습니다.");
    for (const line of lines) {
      const size = a.length(line);
      const runs = size ? shapeRuns(a,line,0,size) : [];
      if (JSON.stringify(a.paraProps(line)) !== para ||
          (size ? runs.length !== 1 || runs[0].charShapeId !== shape ||
            runs[0].startOffset !== 0 || runs[0].endOffset !== size : a.charProps(line).charShapeId !== shape))
        throw Error("한 셀에 서로 다른 서식이 있어 붙여넣기를 중단했습니다.");
    }
    const last = lines.at(-1)!;
    return {q, value, before, read, end:{...last,offset:a.length(last)}, shape, para};
  })).filter(c => c !== undefined);
  return {height, width, changed:changes.length > 0, overwrites: changes.filter(c => c.before !== "").length,
    apply(): Selection {
      for (const {q, value, before, read, end, shape, para} of changes) {
        if (read() !== before) throw Error("붙일 셀의 내용이 바뀌었습니다.");
        if (before) a.remove(q,end);
        if (value) {
          const end = a.insert(q,value);
          restoreShapeRuns(a,q,[{startOffset:0,endOffset:end.offset,charShapeId:shape}]);
        }
        if (a.count(q) !== 1 || a.text(q) !== value || JSON.stringify(a.paraProps(q)) !== para) throw Error("셀 내용이 원문과 달라 붙여넣기를 취소했습니다.");
      }
      return {kind:"caret",focus:{...p,cell:bySlot.get(0)!,cellPara:0,offset:0}};
    }};
}
