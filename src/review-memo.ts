import { memoStyles } from "./live-replacement.js";
import { sameContainer, type Selection, type Position } from "./model.js";
import type { RhwpAdapter } from "./adapter.js";
import type { Interaction } from "./interaction.js";

export type MemoChange =
  | {
      action: "create";
      text: string;
      author: string;
      created: string;
      quote: string;
    }
  | {
      action: "replace";
      id: number;
      previous: string;
      quote: string;
      text: string;
    }
  | {
      action: "update" | "delete";
      id: number;
      previous: string;
      quote: string;
      text?: string;
    };
type Target = {
  section: number;
  para: number;
  cellPath: [number, number, number][];
};
export type ReviewMemo = {
  id: number;
  target: Target;
  start: number | null;
  end: number | null;
  quote: string | null;
  text: string;
  author: string | null;
  created: string | null;
  number: number;
  editable: boolean;
};
export function memos(a: RhwpAdapter) {
  return a.call("listEditorMemos") as ReviewMemo[];
}
const stale = () =>
  Error("메모 위치나 내용이 바뀌었습니다. 목록에서 다시 확인하세요.");
export function selectedQuote(a: RhwpAdapter, s: Selection) {
  if (
    s.kind !== "text" ||
    !sameContainer(s.anchor, s.focus) ||
    s.anchor.para !== s.focus.para ||
    (s.focus.kind === "cell" &&
      (s.focus.textbox ||
        (s.focus.ancestors?.length ?? 0) > 2 ||
        s.anchor.kind !== "cell" ||
        s.anchor.cellPara !== s.focus.cellPara))
  )
    throw Error("본문이나 한 셀의 한 문단에서 글자를 선택하세요.");
  const p = s.focus;
  const [start, end] = [a.textOffset(s.anchor), a.textOffset(p)].sort(
    (x, y) => x - y,
  );
  const quote = Array.from(a.text(p)).slice(start, end).join("");
  if (!quote || quote.length > 8192)
    throw Error("메모를 붙일 글자를 8,192자 이내로 선택하세요.");
  const target: Target = {
    section: p.sec,
    para: p.para,
    cellPath:
      p.kind === "body"
        ? []
        : [
            ...(p.ancestors ?? []).map(
              (v) =>
                [v.controlIndex, v.cellIndex, v.cellParaIndex] as [
                  number,
                  number,
                  number,
                ],
            ),
            [p.control, p.cell, p.cellPara],
          ],
  };
  return { target, start, end, quote };
}
export function memoSelection(a: RhwpAdapter, m: ReviewMemo): Selection {
  const { section: sec, para, cellPath } = m.target;
  if (!m.quote || m.start === null || m.end === null || cellPath.length > 3)
    throw stale();
  const last = cellPath.at(-1);
  const base: Position = last
    ? {
        kind: "cell",
        sec,
        para,
        offset: 0,
        control: last[0],
        cell: last[1],
        cellPara: last[2],
        ...(cellPath.length > 1
          ? {
              ancestors: cellPath
                .slice(0, -1)
                .map(([controlIndex, cellIndex, cellParaIndex]) => ({
                  controlIndex,
                  cellIndex,
                  cellParaIndex,
                })),
            }
          : {}),
      }
    : { kind: "body", sec, para, offset: 0 };
  const at = (n: number) => ({
    ...base,
    offset: base.kind === "body" ? a.logical(base, n) : n,
  });
  const s: Selection = { kind: "text", anchor: at(m.start), focus: at(m.end) };
  if (selectedQuote(a, s).quote !== m.quote) throw stale();
  return s;
}
export function prepareMemo(a: RhwpAdapter, s: Selection, c: MemoChange) {
  a.assertEditable(s.focus);
  const range = selectedQuote(a, s);
  if (
    range.quote !== c.quote ||
    (c.action !== "delete" &&
      (!c.text?.trim() ||
        c.text.length > 4000 ||
        c.text.split("\n", 65).length > 64 ||
        (c.action === "replace" && c.text.includes("\n")) ||
        /[\x00-\x09\x0b-\x1f\x7f]/.test(c.text)))
  )
    throw stale();
  if (c.action === "replace") {
    const memo = exactMemo(a, s);
    if (!memo || memo.id !== c.id || memo.text !== c.previous) throw stale();
    return () => {
      const p = s.focus;
      const runs =
        p.kind === "body"
          ? a.readModel(
              "getCharShapeRuns",
              p.sec,
              p.para,
              range.start,
              range.end,
            )
          : a.readModel(
              "getCharShapeRunsInCellByPath",
              p.sec,
              p.para,
              a.path(p),
              range.start,
              range.end,
            );
      const shapes: number[] = [];
      for (const run of runs) {
        if (
          run.startOffset !== range.start + shapes.length ||
          run.endOffset > range.end
        )
          throw stale();
        for (let i = run.startOffset; i < run.endOffset; i++)
          shapes.push(run.charShapeId);
      }
      if (shapes.length !== range.end - range.start) throw stale();
      const projected = memoStyles(c.quote, c.text, shapes);
      replaceMemoBody(a, memo, c.text);
      projectReplacementStyle(a, p, range.start, projected);
      return {
        kind: "caret" as const,
        focus: { ...s.focus, offset: range.start + Array.from(c.text).length },
      };
    };
  }
  const data =
    c.action === "create"
      ? { ...range, text: c.text, author: c.author, created: c.created }
      : {
          ...range,
          id: c.id,
          previous: c.previous,
          ...(c.action === "update" ? { text: c.text } : {}),
        };
  return () => {
    const id = a.call("editEditorMemo", JSON.stringify(data));
    const found = memos(a).filter((m) => m.id === id);
    if (
      c.action === "delete"
        ? found.length !== 0
        : found.length !== 1 ||
          found[0].quote !== range.quote ||
          found[0].text !== c.text
    )
      throw stale();
    return s;
  };
}
export function makeMemo(
  editor: Interaction,
  text: string,
  name: string,
): MemoChange {
  const author = (editor.liveText?.memoAuthor?.() || name).trim();
  if (!author || author.length > 64 || /[\\/\x00-\x1f]/.test(author))
    throw Error("작성자 이름을 확인하세요.");
  return {
    action: "create",
    text,
    author,
    created: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    quote: selectedQuote(editor.adapter, editor.selection).quote,
  };
}

// A scalar interval is admitted only when the complete native field owns it.
// Never infer an owner by matching text elsewhere in the document.
export function exactMemo(a: RhwpAdapter, s: Selection) {
  const r = selectedQuote(a, s);
  const hits = memos(a).filter(
    (m) =>
      m.target.section === r.target.section &&
      m.target.para === r.target.para &&
      JSON.stringify(m.target.cellPath) === JSON.stringify(r.target.cellPath) &&
      m.start !== null &&
      m.end !== null &&
      m.start < r.end &&
      r.start < m.end,
  );
  const m = hits[0];
  return hits.length === 1 &&
    m.editable &&
    m.start === r.start &&
    m.end === r.end &&
    m.quote === r.quote
    ? m
    : undefined;
}
export function replaceMemoBody(a: RhwpAdapter, m: ReviewMemo, text: string) {
  const { target, start, end, quote, id } = m;
  if (
    !quote ||
    start === null ||
    end === null ||
    !text.trim() ||
    /[\x00-\x1f\x7f-\x9f\u2028\u2029\uFFFC\p{Surrogate}]/u.test(text)
  )
    throw stale();
  const before = memos(a);
  if (!before.some((v) => JSON.stringify(v) === JSON.stringify(m)))
    throw stale();
  const delta = Array.from(text).length - (end - start);
  const expected = before.map((v) => {
    if (v.id === id) return { ...v, quote: text, end: end + delta };
    if (JSON.stringify(v.target) !== JSON.stringify(target)) return v;
    if (v.start === null || v.end === null || (v.start < end && start < v.end))
      throw stale();
    return v.start >= end
      ? { ...v, start: v.start + delta, end: v.end + delta }
      : v;
  });
  const result = a.call(
    "editEditorMemo",
    JSON.stringify({
      id,
      target,
      start,
      end,
      quote,
      previous: m.text,
      replacement: text,
    }),
  );
  if (result !== id || JSON.stringify(memos(a)) !== JSON.stringify(expected))
    throw stale();
}

export function projectReplacementStyle(
  a: RhwpAdapter,
  p: Position,
  start: number,
  projected: number[],
  need: (ok: boolean, code: string, detail: string) => void = (ok) => {
    if (!ok) throw stale();
  },
) {
  const size = projected.length;

  for (let i = 0; i < size; ) {
    let j = i + 1;
    while (j < size && projected[j] === projected[i]) j++;
    const lo = start + i,
      hi = start + j;
    if (p.kind === "body")
      a.call("setCharShapeId", p.sec, p.para, lo, hi, projected[i]);
    else
      a.call(
        "setCharShapeIdInCell",
        p.sec,
        p.para,
        p.control,
        p.cell,
        p.cellPara,
        lo,
        hi,
        projected[i],
      );
    i = j;
  }
  const formatted: any[] =
    p.kind === "body"
      ? a.readModel("getCharShapeRuns", p.sec, p.para, start, start + size)
      : a.readModel(
          "getCharShapeRunsInCellByPath",
          p.sec,
          p.para,
          a.path(p),
          start,
          start + size,
        );
  let cursor = 0;
  for (const run of formatted) {
    const stop = run.endOffset - start;
    need(
      run.startOffset === start + cursor &&
        stop > cursor &&
        stop <= size &&
        projected
          .slice(cursor, stop)
          .every((shape) => shape === run.charShapeId),
      "PRESERVATION_FAILED",
      "TARGET_FORMAT",
    );
    cursor = stop;
  }
  need(cursor === size, "PRESERVATION_FAILED", "TARGET_FORMAT");
}
