import {shapeRuns, restoreShapeRuns, type ShapeRun} from "./char-shape-runs.js";
import {assertBodySearchEdit, cellTableAnchors, floatingBodyObjectAnchors, searchBodyRange} from "./search-object-safety.js";
import {cellPath, sameContainer, samePosition, paraIndex, type Position, type Command} from "./model.js";
import type {RhwpAdapter} from "./adapter.js";
import type {Interaction} from "./interaction.js";

export type SearchMatch = {start: Position; end: Position};
type ObjectAdjacentEdit = {insertFirst: boolean} | {cellTable: true};

// Match Core's search order: a body paragraph's hits come before its controls.
export function searchPositionOrder(a: Position, b: Position): number {
  const key = (p: Position) => [
    p.sec,
    p.para,
    ...(p.kind === "cell" ? cellPath(p).flatMap(({controlIndex, cellIndex, cellParaIndex}) =>
      [controlIndex, cellIndex, cellParaIndex]) : []),
    -1,
    p.offset,
  ];
  const first = key(a), second = key(b);
  for (let i = 0; i < first.length; i++) {
    if (first[i] !== second[i]) return first[i] - second[i];
  }
  return 0;
}

function assertSearchEdit(a: RhwpAdapter, {start: p, end}: SearchMatch): ObjectAdjacentEdit | undefined {
  // A hit never owns a paragraph separator, even when replacing with "".
  if (!sameContainer(p, end) || paraIndex(p) !== paraIndex(end) ||
      end.offset <= p.offset || end.offset > a.length(p))
    throw Error("문단 안의 검색 범위를 다시 확인하세요.");
  a.assertEditable(p);
  if (p.kind === "body") {
    const edit = assertBodySearchEdit(a, p, end);
    return edit.requiresLogicalRange ? {insertFirst: edit.insertFirst} : undefined;
  }
  if (a.cellTableTextSplice(p, end)) return {cellTable: true};
  if (p.textbox) {
    const list = a.list(p).listId;
    if (a.readModel("getControls").some(control => control.list === list))
      throw Error("내부 개체가 있는 글상자의 텍스트 바꾸기는 지원하지 않습니다.");
    return;
  }
  const path = cellPath(p);
  // assertEditable already checked the outer cell. Check each deeper owner
  // before the bulk native command, which edits text without App protection.
  for (let i = 1; i < path.length; i++) {
    const props = a.readModel("getCellPropertiesByPath", p.sec, p.para,
      JSON.stringify(path.slice(0, i + 1)), path[i].cellIndex);
    if (props.cellProtect !== false || props.fieldName !== "")
      throw Error("보호된 셀 또는 양식 셀은 바꿀 수 없습니다.");
  }
}

function replacementRuns(a: RhwpAdapter, match: { start: Position; end: Position },
  length: number, shift: number): ShapeRun[] {
  const from = a.textOffset(match.start), to = a.textOffset(match.end);
  const original = shapeRuns(a, match.start, from, to);
  if (original[0]?.startOffset !== from || original.at(-1)?.endOffset !== to)
    throw Error("바꿀 글자의 원래 서식을 확인할 수 없습니다.");
  const end = from + length;
  return original.filter(run => run.startOffset < end).map(run => ({
    startOffset: run.startOffset + shift,
    endOffset: (run.endOffset === to ? end : Math.min(end, run.endOffset)) + shift,
    charShapeId: run.charShapeId,
  }));
}

function replaceRange(a: RhwpAdapter, {start, end}: SearchMatch, text: string,
  edit?: ObjectAdjacentEdit): Position {
  if (edit && "cellTable" in edit) {
    const focus = a.tryReplaceCellTableText(start, end, text);
    if (!focus) throw Error("표가 있는 셀의 글자 바꾸기 범위를 다시 확인하세요.");
    return focus;
  }
  if (edit?.insertFirst && text) {
    // This text offset cannot distinguish the two sides of the object.
    // Insert at the far boundary before deleting the original text.
    const caret = a.insert(end, text);
    a.remove(start, end);
    return {...caret, offset: caret.offset - (end.offset - start.offset)};
  }
  a.remove(start, end);
  return text ? a.insert(start, text) : start;
}

export function isWonAmount(query:string) {
  return /^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?[ \u00a0]*원$/u.test(query);
}

export function searchMatches(a: RhwpAdapter, query: string, sensitive: boolean, cells: boolean, wholeAmount=false) {
  const hits = a.call(
    "searchAllText",
    query,
    sensitive,
    cells,
  );
  // Core uses cell index 0 for both the first table cell and a root drawing
  // text list. The owner model tells them apart without guessing from offsets.
  const boxOwners = new Set<string>();
  if (hits.some(h => h.cellContext?.cellIdx === 0)) {
    for (const owner of a.readCursorModelForLookup().lists) {
      if (!owner.isCell && owner.hostListId === 0)
        boxOwners.add(`${owner.sectionIndex}/${owner.hostPara}/${owner.controlIndex}`);
    }
  }
  // Core enumerates hits in document order. Read a paragraph's text once
  // even when a short query matches many positions in that paragraph.
  let paragraph: {owner: Position; characters: string[]; anchorBoundaries: number[]} | undefined;
  const expected = sensitive ? query : query.toLowerCase();
  let partialAmounts = 0;
  const matches = hits.flatMap<SearchMatch>(h => {
    if (h.equationControl !== undefined)
      throw Error("수식의 검색 결과는 바꿀 수 없습니다.");
    const c = h.cellContext;
    const p: Position = h.cellPath
      ? a.fromPath(h.sec, h.para, h.cellPath, 0)
      : c
      ? {
          kind: "cell",
          sec: h.sec,
          para: c.parentPara,
          control: c.ctrlIdx,
          cell: c.cellIdx,
          cellPara: c.cellPara,
          ...(c.cellIdx === 0 && boxOwners.has(`${h.sec}/${c.parentPara}/${c.ctrlIdx}`)
            ? { textbox: true as const } : {}),
          offset: 0,
        }
      : { kind: "body", sec: h.sec, para: h.para, offset: 0 };
    if (!paragraph || !samePosition(paragraph.owner, p)) {
      a.validate(p);
      paragraph = {
        owner: p,
        characters: Array.from(a.text(p)),
        anchorBoundaries: h.length <= 1 ? [] : p.kind === "body"
          ? floatingBodyObjectAnchors(a, p) : cellTableAnchors(a, p) ?? [],
      };
    }
    const actual = paragraph.characters.slice(h.charOffset, h.charOffset + h.length).join("");
    if ((sensitive ? actual : actual.toLowerCase()) !== expected)
      throw Error("Core 검색 위치를 확인할 수 없습니다.");
    const end = h.charOffset + h.length;
    if (wholeAmount) {
      // Text offsets count Unicode scalars, including in cells. Do not
      // treat an amount after a list comma as the tail of another number.
      const chars = paragraph.characters, prev=chars[h.charOffset-1] ?? "";
      if (/\p{Nd}/u.test(prev) || (/[,.]/.test(prev) && /\p{Nd}/u.test(chars[h.charOffset-2] ?? ""))) {
        partialAmounts++;
        return [];
      }
    }
    if (paragraph.anchorBoundaries.some(anchor => h.charOffset < anchor && anchor < end)) return [];
    if (p.kind === "body") {
      const range = searchBodyRange(a, p, h.charOffset, end);
      return range ? [range] : [];
    }
    return [{start: {...p, offset: h.charOffset}, end: {...p, offset: end}}];
  });
  return {matches, rawCount: hits.length, partialAmounts};
}

// A selection, a whole document, or a cell block all use the same command.
// Consume only the original, non-overlapping results, in native search order.
// Never perform a fresh "replace all" over a peer's additional occurrences.
export function applySearchReplacement(editor: Interaction, cmd: Extract<Command,{type:"replace-matches"}>) {
  const e = editor, a = editor.adapter, {mode,matches,text} = cmd, count = matches.length;
  const stale = "바꿀 검색 결과가 변경되었습니다. 다시 찾으세요.";
  if (!cmd.query || !count || /[\r\n]/.test(text) || /[\r\n]/.test(cmd.query) ||
      (mode === "one" && count !== 1)) throw Error(stale);
  const hits = searchMatches(a, cmd.query, cmd.sensitive, cmd.includeCells);
  const objectEdits = new Map<SearchMatch, ObjectAdjacentEdit>();
  let k = 0, last: Position | undefined;
  for (const m of matches) {
    while (k < hits.matches.length &&
        (!samePosition(m.start, hits.matches[k].start) || !samePosition(m.end, hits.matches[k].end))) k++;
    if (k === hits.matches.length || (last && sameContainer(last,m.start) &&
        paraIndex(last) === paraIndex(m.start) && last.offset > m.start.offset)) throw Error(stale);
    k++;
    last = m.end;
    const edit = assertSearchEdit(a,m);
    if (edit) objectEdits.set(m, edit);
  }
  if (mode === "one") {
    const m = matches[0], token = editor.capture(), s = token.selection, edit = objectEdits.get(m);
    if (s.kind !== "text" || !((samePosition(s.anchor,m.start) && samePosition(s.focus,m.end)) ||
        (samePosition(s.focus,m.start) && samePosition(s.anchor,m.end)))) throw Error(stale);
    const command = { type: "insert" as const, text };
    if (edit || !text) {
      const runs = text ? replacementRuns(a, m, Array.from(text).length, 0) : [];
      editor.finishSelection(editor.history.transact("바꾸기", editor.selection, () => {
        const focus = replaceRange(a, m, text, edit);
        if (runs.length) restoreShapeRuns(a, m.start, runs);
        a.validate(focus);
        return {kind: "caret", focus};
      }));
    } else {
      const runs = replacementRuns(a, m, Array.from(text).length, 0);
      const rollback = editor.captureDocumentReplacementRollback();
      try {
        editor.finishSelection(editor.history.atomic("바꾸기", editor.selection, () => {
          editor.execute(command, token);
          a.completeLocalBodyFlow();
          restoreShapeRuns(a, m.start, runs);
          return editor.selection;
        }));
      } catch (error) {
        rollback();
        throw error;
      }
    }
    return;
  }
  const position = { ...matches[0].start };
  const length = Array.from(text).length;
  let previous: Position | undefined;
  let shift = 0;
  const styles = length ? matches.map(match => {
    const p = match.start;
    if (!previous || !sameContainer(previous, p) || paraIndex(previous) !== paraIndex(p))
      shift = 0;
    const runs = replacementRuns(a, match, length, shift);
    shift += length - (a.textOffset(match.end) - a.textOffset(p));
    previous = p;
    return { p, runs };
  }) : [];
  e.finishSelection(e.history.transact("모두 바꾸기", e.selection, () => {
    if (mode === "document" && cmd.includeCells && !objectEdits.size && count === hits.rawCount) {
      const result = a.call("replaceAll", cmd.query, text, cmd.sensitive);
      if (result.count !== count)
        throw Error("Core 치환 범위가 검색 결과와 다릅니다.");
    } else {
      // Reverse edits apply only the chosen ranges without shifting the earlier offsets.
      for (const m of [...matches].reverse())
        replaceRange(a, m, text, objectEdits.get(m));
    }
    for (const { p, runs } of styles)
      restoreShapeRuns(a, p, runs);
    a.validate(position);
    return { kind: "caret", focus: position };
  }));
}
