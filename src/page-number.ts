import { editorFeedbackText } from "./editor-feedback-text.js";
import type { RhwpAdapter } from "./adapter.js";
import { coreRuntimeHasCapability } from "./core-runtime.js";
import { copy, type Selection } from "./model.js";

type NumberPosition = 1 | 2 | 3 | 4 | 5 | 6;
export type PageNumberChange = { position: NumberPosition | 0; start?:number } | { removeBody: number };
export type PageNumberState = { start?:number|null; position: number | null; owners: number[]; bodyOffsets: number[] };

export function readPageNumbers(a: RhwpAdapter, sec: number, para: number) {
  return a.call("getEditorPageNumbers", sec, para);
}

export function pageNumberTarget(a: RhwpAdapter, s: Selection) {
  if (!coreRuntimeHasCapability(a.doc, "page-number") || typeof a.doc.getEditorPageNumbers !== "function")
    throw Error("쪽 번호 편집을 지원하는 온편집 버전에서 사용하세요.");
  if (s.kind !== "caret")
    throw Error("쪽 번호를 설정할 구역에 커서를 놓으세요.");
  const p = s.focus;
  a.assertEditable(p);
  const state = readPageNumbers(a, p.sec, p.para);
  let bodyOffset: number | undefined;
  if (p.kind === "body") {
    const offset = a.textOffset(p);
    const adjacent = state.bodyOffsets.filter(i => i === offset || i + 1 === offset);
    bodyOffset = state.bodyOffsets.length === 1 ? state.bodyOffsets[0] : adjacent.length === 1 ? adjacent[0] : undefined;
  }
  return {p, state, bodyOffset};
}

export function pageNumberReason(a: RhwpAdapter, s: Selection) {
  try { pageNumberTarget(a, s); return ""; }
  catch (error) { return editorFeedbackText(error); }
}

export function preparePageNumber(a: RhwpAdapter, s: Selection, change: PageNumberChange): (() => Selection) | undefined {
  const {p, state, bodyOffset} = pageNumberTarget(a, s);
  if ("removeBody" in change) {
    if (p.kind !== "body" || bodyOffset === undefined || change.removeBody !== bodyOffset)
      throw Error("지울 본문 번호 옆에 커서를 놓고 다시 여세요.");
    const nextText = Array.from(a.text(p));
    if (nextText[bodyOffset] !== " ") throw Error("본문 번호의 위치가 바뀌었습니다.");
    nextText.splice(bodyOffset, 1);
    const caret = a.textOffset(p);
    return () => {
      a.call("removeEditorBodyPageNumber", p.sec, p.para, bodyOffset);
      const after = readPageNumbers(a, p.sec, p.para);
      if (a.text(p) !== nextText.join("") || after.bodyOffsets.length !== state.bodyOffsets.length - 1)
        throw Error("본문 번호 삭제 결과를 확인할 수 없습니다.");
      return {kind: "caret", focus: {...p, offset: a.logical(p, caret > bodyOffset ? caret - 1 : caret)}};
    };
  }
  const {position,start}=change;
  if (!Number.isInteger(position)||position<0||position>6) throw Error("쪽 번호 위치를 확인하세요.");
  if (start!==undefined && (!position || !Number.isSafeInteger(start)||start<1||start>65535))
    throw Error("시작 번호는 1~65535 사이 정수로 입력하세요.");
  const restart=start!==undefined && start!==state.start;
  const move=state.position!==position && !(position===0 && state.position==null);
  if (!move&&!restart) return;
  const owners = move ? (position === 0 ? [...state.owners] : [state.owners.at(-1) ?? 0]) : [];
  if (restart&&!owners.includes(0)) owners.push(0);
  const bodyOwner = (para: number) => ({kind: "body" as const, sec: p.sec, para, offset: 0});
  for (const para of owners) a.assertEditable(bodyOwner(para));
  const text = owners.map(para => a.text(bodyOwner(para)));
  return () => {
    if (move) a.call("setEditorPageNumber", p.sec, position);
    if (restart) a.call("setEditorPageNumberStart", p.sec, start);
    const updated=readPageNumbers(a,p.sec,p.para);
    if (updated.position !== (position || null) || (restart && updated.start!==start) ||
        owners.some((para, i) => a.text(bodyOwner(para)) !== text[i]))
      throw Error("쪽 번호 적용 후 본문 또는 쪽 번호를 확인할 수 없습니다.");
    return copy(s);
  };
}
