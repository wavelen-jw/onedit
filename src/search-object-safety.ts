import type { RhwpAdapter } from "./adapter.js";
import type { Position } from "./model.js";

type BodyPosition = Extract<Position, {kind: "body"}>;
type SearchControl = {
  list: number; para: number; controlIndex: number; ctrlId: string; userDesc?: string;
  props?: {TreatAsChar?: number; Lock?: number};
};
type AnchoredControl = SearchControl & {anchor: number};

function paragraphControls(a: RhwpAdapter, p: Position) {
  a.validate(p);
  const positions = a.call<number[]>("getControlTextPositions", p.sec, p.para,
    p.kind === "cell" ? a.path(p) : undefined);
  if (!positions.length) return [];
  // getControls uses one flat body paragraph index across sections (list 0).
  let list = 0, para = p.para;
  if (p.kind === "cell") {
    list = a.list(p).listId;
    para = p.cellPara;
  } else {
    for (let sec = 0; sec < p.sec; sec++) para += a.doc.getParagraphCount(sec);
  }
  const controls = a.call<SearchControl[]>("getControls")
    .filter(c => c.list === list && c.para === para)
    .sort((x, y) => x.controlIndex - y.controlIndex);
  if (controls.length !== positions.length || controls.some((row, i) =>
    row.controlIndex !== i || !Number.isSafeInteger(positions[i]) || positions[i] < 0))
    return undefined;
  return controls.map((row, i) => ({...row, anchor: positions[i]}));
}

const structuralControl = (id: string) => id === "secd" || id === "cold";
const isPicture = (control: SearchControl) => control.ctrlId === "gso" && control.userDesc === "그림";
const isTable = (control: SearchControl) => control.ctrlId === "tbl";
const unsupported = () =>
  Error("그림 또는 종류가 확인되지 않은 개체가 붙은 본문 문단의 텍스트 치환은 개체 보존이 확인되지 않아 지원하지 않습니다. 다른 문단을 선택하세요.");

function requireBodyControls(a: RhwpAdapter, p: BodyPosition) {
  const controls = paragraphControls(a, p);
  if (!controls) throw Error("문단 개체의 종류·위치를 확인할 수 없어 치환을 보류합니다.");
  return controls;
}

export function assertPictureFreeTextEdit(a: RhwpAdapter, p: Position) {
  if (p.kind === "body" && requireBodyControls(a, p).some(c => !structuralControl(c.ctrlId) && !isTable(c)))
    throw unsupported();
}

export function floatingBodyObjectAnchors(a: RhwpAdapter, p: BodyPosition) {
  return (paragraphControls(a, p) ?? [])
    .filter(control => (isPicture(control) || isTable(control)) && control.props?.TreatAsChar === 0)
    .map(control => control.anchor);
}

export function cellTableAnchors(a: RhwpAdapter, p: Extract<Position, {kind: "cell"}>) {
  if (p.textbox) return undefined;
  const controls = paragraphControls(a, p);
  // Cell edits use text offsets and cannot represent either side of a slot.
  // Admit plain text alongside tables once Core proves every actual anchor.
  if (!controls?.length || !controls.every(isTable)) return undefined;
  const text = a.text(p);
  const length = Array.from(text).length;
  if (text.includes("\uFFFC") || controls.some(control => control.anchor > length)) return undefined;
  return controls.map(control => control.anchor);
}

export function inlineCellTableAt(a: RhwpAdapter, p: Extract<Position, {kind: "cell"}>) {
  const controls = !p.textbox ? paragraphControls(a, p) : undefined;
  return uniqueInlineCellTable(controls, controls?.find(control => control.anchor === p.offset));
}

export function inlineCellTableByControl(a: RhwpAdapter, p: Extract<Position, {kind: "cell"}>, index: number) {
  const controls = !p.textbox ? paragraphControls(a, p) : undefined;
  return uniqueInlineCellTable(controls, controls?.find(control => control.controlIndex === index));
}

function uniqueInlineCellTable(controls?: readonly AnchoredControl[], table?: AnchoredControl) {
  if (table && isTable(table) && table.props?.TreatAsChar === 1 &&
      controls?.every(other => other === table || other.anchor !== table.anchor)) return table;
}

export function searchBodyRange(a: RhwpAdapter, p: BodyPosition, from: number, to: number) {
  // The scalar at either end may share its position with an inline object.
  // Start just before the first text character, end before any following object.
  const start = a.logical(p, from + 1) - 1;
  const end = a.logical(p, to);
  if (start < 0 || a.textOffset(p, start) !== from || a.textOffset(p, end) !== to)
    throw Error("본문 검색 범위의 문자 위치를 확인할 수 없습니다.");
  if (end - start !== to - from) return undefined;
  return {start: {...p, offset: start}, end: {...p, offset: end}};
}

/** Use the logical range path when Core's scalar replacement cannot represent an anchor. */
export function assertBodySearchEdit(a: RhwpAdapter, start: BodyPosition, end: Position) {
  if (end.kind !== "body" || start.sec !== end.sec || start.para !== end.para)
    throw Error("본문의 한 문단 안에서만 바꿀 수 있습니다.");
  const from = a.textOffset(start), to = a.textOffset(end);
  if (end.offset - start.offset !== to - from)
    throw Error("개체를 가로지르는 바꾸기는 미지원입니다.");
  let requiresLogicalRange = false;
  let insertFirst = false;
  for (const control of requireBodyControls(a, start)) {
    if (structuralControl(control.ctrlId)) continue;
    if (!isPicture(control) && !isTable(control)) throw unsupported();
    const method = isTable(control) ? "getTableProperties" : "getPictureProperties";
    const {treatAsChar} = a.call<{treatAsChar: boolean}>(method, start.sec, start.para, control.controlIndex);
    if (typeof treatAsChar !== "boolean") throw unsupported();
    if (!treatAsChar) {
      if (from < control.anchor && control.anchor < to)
        throw Error("떠 있는 개체의 기준 위치를 가로지르는 글자는 바꿀 수 없습니다.");
      if (control.anchor === from) insertFirst = true;
    }
    requiresLogicalRange = true;
  }
  return {requiresLogicalRange, insertFirst};
}
