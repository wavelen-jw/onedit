import { sameSelection } from "../selection-identity.js";
import { isProcessKey, shortcutKeyInput, shortcutLetter } from "../shortcut-letter.js";
import { shapeRuns, restoreShapeRuns, type ShapeRun } from "../char-shape-runs.js";
import { editorFeedbackText } from "../editor-feedback-text.js";
import { closeEditorDialog, focusEditorAfterPopup, showDocumentEditingDialog, wrapDialogTab } from "../editor-popup-focus.js";
import { assertBodySearchEdit, cellTableAnchors, floatingBodyObjectAnchors, searchBodyRange } from "../search-object-safety.js";
import { formatInputGuard } from "./a-format-input-guard.js";
import { revealCommandSelection } from "../command-state-integration.js";
import type { RhwpAdapter } from "../adapter.js";
import type { Interaction } from "../interaction.js";
import {
  cellPath,
  sameContainer,
  samePosition,
  paraIndex,
  nested,
  type CellPathEntry,
  type Position,
  type Selection,
} from "../model.js";

export type SearchHit = {
  sec: number;
  para: number;
  charOffset: number;
  length: number;
  equationControl?: number;
  cellContext?: { parentPara: number; ctrlIdx: number; cellIdx: number; cellPara: number };
  cellPath?: CellPathEntry[];
};
type SearchMatch = {start: Position; end: Position};
type ObjectAdjacentEdit = {insertFirst: boolean} | {cellTable: true};

// Match Core's search order: a body paragraph's hits come before its controls.
function searchPositionOrder(a: Position, b: Position): number {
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

export class TextSearch {
  private token?: ReturnType<Interaction["capture"]>;
  private selected = "";
  private baseline?: ReturnType<Interaction["capture"]>;
  private matches: SearchMatch[] = [];
  private nativeMatchCount = 0;
  private index = -1;
  private backward = false;
  private traversal?: { origin: Position; wrapped: boolean };
  constructor(readonly editor: Interaction) {}
  private scope: "document" | "body" | "selection" = "document";
  private ranges: { p: Position; end: number }[] = [];
  private scopeVersion?: { documentId: string; revision: number };
  setScope(
    scope: "document" | "body" | "selection",
    selection: Selection = this.editor.selection,
  ) {
    const ranges = scope === "selection" ? this.editor.targets(selection) : [];
    if (
      scope === "selection" &&
      (!["text", "cells"].includes(selection.kind) ||
        nested(selection.focus) ||
        !ranges.some((t) => t.end > t.p.offset))
    )
      throw Error("본문 텍스트 또는 일반 셀 블록을 먼저 선택하세요.");
    this.scope = scope;
    this.ranges = structuredClone(ranges);
    this.scopeVersion = this.editor.capture();
  }
  private inside(p: Position, end: number) {
    return this.ranges.some(
      (t) =>
        sameContainer(t.p, p) &&
        paraIndex(t.p) === paraIndex(p) &&
        p.offset >= t.p.offset &&
        end <= t.end,
    );
  }
  private adjustScope(
    changed: { start: Position; end: Position }[],
    text: string,
  ) {
    if (this.scope !== "selection") return;
    for (const t of this.ranges)
      for (const m of changed)
        if (
          sameContainer(t.p, m.start) &&
          paraIndex(t.p) === paraIndex(m.start)
        )
          t.end += Array.from(text).length - (m.end.offset - m.start.offset);
    this.scopeVersion = this.editor.capture();
  }
  reverseDirection(query: string, sensitive: boolean, cells: boolean, confirmSearch: (message: string) => boolean) {
    const selection = this.editor.selection;
    const hasBlock = selection.kind === "text" && !nested(selection.focus) &&
      !samePosition(selection.anchor, selection.focus);
    this.setScope(hasBlock ? "selection" : "document", selection);
    this.refresh(query, sensitive, cells);
    if (hasBlock && !this.matches.length) {
      if (!confirmSearch("선택한 범위에 찾는 내용이 없습니다. 문서의 나머지 부분에서 계속 찾을까요?")) return "선택한 범위에서 찾기를 마쳤습니다.";
      this.setScope("document");
      this.refresh(query, sensitive, cells);
    }
    this.backward = !this.backward;
    if (!this.matches.length) return "검색 결과 없음";

    // Reversing an already selected hit retains that hit and changes its caret end.
    if (selection.kind === "text") {
      this.index = this.matches.findIndex(({ start, end }) =>
        (samePosition(selection.anchor, start) && samePosition(selection.focus, end)) ||
        (samePosition(selection.anchor, end) && samePosition(selection.focus, start)),
      );
    }
    if (this.index < 0) {
      this.index = this.backward
        ? this.matches.findLastIndex(({ start }) => searchPositionOrder(start, selection.focus) < 0)
        : this.matches.findIndex(({ start }) => searchPositionOrder(start, selection.focus) >= 0);
    }
    if (this.index < 0) {
      // Direction persists even if the user stops at the boundary. No hit
      // should replace the current caret until the user accepts wrapping.
      if (!confirmSearch(this.wrapMessage())) return "찾기를 중지했습니다.";
      this.index = this.backward ? this.matches.length - 1 : 0;
    }
    return this.selectHit();
  }
  get count() { return this.matches.length; }
  get hasSelectedHit() { return this.token !== undefined; }
  query = "";
  sensitive = false;
  cells = true;
  refresh(query: string, sensitive: boolean, cells: boolean, keepTraversal = false) {
    if (!keepTraversal) this.traversal = undefined;
    this.baseline = undefined;
    this.token = undefined;
    this.index = -1;
    this.matches = [];
    this.nativeMatchCount = 0;
    this.query = query;
    this.sensitive = sensitive;
    this.cells = cells;
    if (!query || /[\r\n]/.test(query))
      throw Error("한 문단 안에서 찾을 문자열을 입력하세요.");
    const a = this.editor.adapter;
    if (
      this.scope === "selection" &&
      (!this.scopeVersion ||
        this.scopeVersion.documentId !== a.documentId ||
        this.scopeVersion.revision !== a.revision)
    )
      throw Error("선택 범위가 만료되었습니다. 대화상자를 다시 여세요.");
    const hits = a.call(
      "searchAllText",
      query,
      sensitive,
      this.scope !== "body" && cells,
    );
    this.nativeMatchCount = hits.length;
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
    this.matches = hits.flatMap<SearchMatch>(h => {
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
      if (paragraph.anchorBoundaries.some(anchor => h.charOffset < anchor && anchor < end)) return [];
      if (p.kind === "body") {
        const range = searchBodyRange(a, p, h.charOffset, end);
        return range ? [range] : [];
      }
      return [{start: {...p, offset: h.charOffset}, end: {...p, offset: end}}];
    });
    if (this.scope === "selection")
      this.matches = this.matches.filter((m) =>
        this.inside(m.start, m.end.offset),
      );
    this.baseline = this.editor.capture();
    return this.matches.length;
  }
  move(backward = false, limitToOneTraversal = false, askToWrap?: () => void) {
    if (
      this.baseline &&
      (this.baseline.documentId !== this.editor.adapter.documentId ||
        this.baseline.revision !== this.editor.adapter.revision)
    )
      throw Error("문서가 변경되었습니다. 다시 찾으세요.");
    if (!this.matches.length) return "검색 결과 없음";
    if (!this.traversal || this.backward !== backward) {
      const range = backward ? this.ranges.at(-1) : this.ranges[0];
      const origin = range
        ? { ...range.p, offset: backward ? range.end : range.p.offset }
        : { ...this.editor.selection.focus };
      this.traversal = { origin, wrapped: false };
    }
    this.backward = backward;
    const { origin } = this.traversal;
    if (this.index < 0) {
      this.index = backward
        ? this.matches.findLastIndex(({ end }) => searchPositionOrder(end, origin) <= 0)
        : this.matches.findIndex(({ start }) => searchPositionOrder(start, origin) >= 0);
    } else this.index += backward ? -1 : 1;
    if (this.index < 0 || this.index >= this.matches.length) {
      if (askToWrap && !this.traversal.wrapped) {
        const previous = this.editor.selection;
        if (this.hasSelectedHit && previous.kind === "text") {
          const [a, b] = [previous.anchor, previous.focus];
          const edge = (a.offset < b.offset) === !backward ? a : b;
          const adapter = this.editor.adapter;
          const offset = adapter.textOffset(edge) + (backward ? -1 : 1);
          this.editor.point({ ...edge, offset: adapter.logical(edge, offset) });
        }
        this.token = undefined;
        askToWrap();
        return this.wrapMessage();
      }
      if (limitToOneTraversal && !this.traversal.wrapped) return this.continueFromOtherEnd().message;
      if (limitToOneTraversal) {
        this.token = undefined;
        return "더 이상 찾는 내용이 없습니다.";
      }
      this.index = backward ? this.matches.length - 1 : 0;
    }
    if (limitToOneTraversal && this.traversal.wrapped && !this.inWrappedLeg(this.matches[this.index])) {
      this.token = undefined;
      return "더 이상 찾는 내용이 없습니다.";
    }
    return this.selectHit();
  }

  private inWrappedLeg({ start, end }: { start: Position; end: Position }) {
    if (!this.traversal) return false;
    const { origin } = this.traversal;
    return this.backward
      ? searchPositionOrder(start, origin) >= 0
      : searchPositionOrder(end, origin) <= 0;
  }

  private wrapMessage() {
    return this.backward
      ? "검색 범위의 처음까지 찾았습니다. 끝부터 계속 찾을까요?"
      : "검색 범위의 끝까지 찾았습니다. 처음부터 계속 찾을까요?";
  }

  continueFromOtherEnd() {
    if (this.traversal) this.traversal.wrapped = true;
    this.index = this.backward
      ? this.matches.findLastIndex(match => this.inWrappedLeg(match))
      : this.matches.findIndex(match => this.inWrappedLeg(match));
    if (this.index < 0) {
      this.token = undefined;
      return { message: "더 이상 찾는 내용이 없습니다.", selected: false };
    }
    return { message: this.selectHit(), selected: true };
  }

  private selectHit() {
    const { start, end } = this.matches[this.index];
    this.editor.point(this.backward ? end : start);
    this.editor.point(this.backward ? start : end, true);
    this.token = this.editor.capture();
    this.selected = JSON.stringify(this.editor.selection);
    return `${this.index + 1} / ${this.matches.length}`;
  }
  allReason(): string {
    const a = this.editor.adapter;

    if (a.scope !== "edit" || a.documentLocked) return "읽기 전용 문서입니다.";
    return "";
  }
  replaceAll(text: string) {
    const e = this.editor,
      a = e.adapter;
    const reason = this.allReason();
    if (reason) throw Error(reason);
    if (
      !this.baseline ||
      this.baseline.documentId !== a.documentId ||
      this.baseline.revision !== a.revision
    )
      throw Error("검색 결과가 만료되었습니다. 다시 찾으세요.");
    const expectedSelection = this.token?.selection ?? this.baseline.selection;
    if (!sameSelection(expectedSelection, e.selection))
      throw Error("검색 대상 선택이 변경되었습니다. 다시 찾으세요.");
    if (/[\r\n]/.test(text))
      throw Error("여러 문단으로 바꾸기는 미지원입니다.");
    // Search can report every starting offset. A replacement consumes the
    // original range, so the next occurrence must start after that range.
    const matches: typeof this.matches = [];
    const objectEdits = new Map<SearchMatch, ObjectAdjacentEdit>();
    for (const m of this.matches) {
      const previous = matches.at(-1);
      if (previous && sameContainer(previous.end, m.start) &&
          paraIndex(previous.end) === paraIndex(m.start) && previous.end.offset > m.start.offset)
        continue;
      const edit = assertSearchEdit(a, m);
      if (edit) objectEdits.set(m, edit);
      matches.push(m);
    }
    if (
      !matches.length ||
      matches.every(
        (m) =>
          Array.from(a.text(m.start))
            .slice(a.textOffset(m.start), a.textOffset(m.end))
            .join("") === text,
      )
    )
      return 0;
    const count = matches.length;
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
      if (this.scope === "document" && this.cells && !objectEdits.size && count === this.nativeMatchCount) {
        const result = a.call("replaceAll", this.query, text, this.sensitive);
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
    this.adjustScope(matches, text);
    this.refresh(this.query, this.sensitive, this.cells);
    return count;
  }
  replace(text: string) {
    const editor = this.editor;
    const token = this.token;
    if (!token || this.selected !== JSON.stringify(editor.selection))
      throw Error("먼저 바꿀 검색 결과를 선택하세요.");
    if (/[\r\n]/.test(text))
      throw Error("여러 문단으로 바꾸기는 미지원입니다.");
    const a = editor.adapter,
      m = this.matches[this.index];
    if (
      token.documentId !== a.documentId ||
      token.revision !== a.revision
    )
      throw Error("만료된 검색 결과입니다.");
    const edit = assertSearchEdit(a, m);
    const old = Array.from(a.text(m.start))
      .slice(a.textOffset(m.start), a.textOffset(m.end))
      .join("");
    if (old !== text) {
      const command = { type: "insert" as const, text };
      if (edit) {
        const runs = text ? replacementRuns(a, m, Array.from(text).length, 0) : [];
        editor.finishSelection(editor.history.transact("바꾸기", editor.selection, () => {
          const focus = replaceRange(a, m, text, edit);
          if (runs.length) restoreShapeRuns(a, m.start, runs);
          a.validate(focus);
          return {kind: "caret", focus};
        }));
      } else if (!text) editor.execute(command, token);
      else {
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
    }
    this.adjustScope([m], text);
    const origin = this.traversal?.origin;
    if (old !== text && origin && sameContainer(origin, m.start) &&
        paraIndex(origin) === paraIndex(m.start) && origin.offset >= m.start.offset) {
      origin.offset = origin.offset >= m.end.offset
        ? origin.offset + Array.from(text).length - (m.end.offset - m.start.offset)
        : m.start.offset;
    }
    const boundary = this.backward ? m.start : old === text ? m.end : editor.selection.focus;
    this.refresh(this.query, this.sensitive, this.cells, true);
    if (!this.matches.length)
      return { kind: "done", message: "바꾸기 완료. 남은 검색 결과가 없습니다." } as const;
    const withinSearch = (match: { start: Position; end: Position }) =>
      !this.traversal?.wrapped || this.inWrappedLeg(match);
    this.index = this.backward
      ? this.matches.findLastIndex(match => withinSearch(match) && searchPositionOrder(match.end, boundary) <= 0)
      : this.matches.findIndex(match => withinSearch(match) && searchPositionOrder(match.start, boundary) >= 0);
    if (this.index < 0) {
      if (this.traversal?.wrapped)
        return { kind: "done", message: "더 이상 찾는 내용이 없습니다." } as const;
      return { kind: "boundary", message: this.wrapMessage() } as const;
    }
    return { kind: "selected", message: `바꾸기 완료. ${this.selectHit()}` } as const;
  }
}
const searchOpeners = new WeakMap<Interaction, (replace: boolean) => void>();

export function openEditorSearch(editor: Interaction, replace = false) {
  searchOpeners.get(editor)?.(replace);
}

/** A plain, single-paragraph selection can be searched exactly as displayed. */
function selectedQuery(editor: Interaction) {
  const sel = editor.selection;
  if (sel.kind !== "text" || !sameContainer(sel.anchor, sel.focus) ||
      paraIndex(sel.anchor) !== paraIndex(sel.focus)) return;
  const a = editor.adapter;
  const from = a.textOffset(sel.anchor), to = a.textOffset(sel.focus);
  if (from === to || Math.abs(to - from) !== Math.abs(sel.focus.offset - sel.anchor.offset)) return;
  const value = Array.from(a.text(sel.focus)).slice(Math.min(from, to), Math.max(from, to)).join("");
  if (value && !/[\r\n]/.test(value)) return value;
}

export function mountSearch(
  editor: Interaction,
  changed: () => void,
  blocked: () => boolean,
) {
  const root = document.createElement("dialog");
  root.id = "search-dialog";
  root.setAttribute("aria-labelledby", "search-dialog-title");
  root.innerHTML = `
    <div class="find-heading"><h2 id="search-dialog-title">찾기</h2>
      <button type="button" data-action="close" aria-label="찾기 닫기" title="닫기 (Esc)">×</button></div>
    <div class="find-body">
      <label class="find-field">찾을 내용<input type="search" name="query" autocomplete="off" placeholder="단어나 문구 입력"></label>
      <div class="find-navigation"><output aria-live="polite" aria-atomic="true"></output>
        <div class="find-steps"><button type="button" data-action="previous" aria-label="이전 결과" title="이전 결과 (Shift+Enter)">이전</button>
        <button type="button" data-action="next" aria-label="다음 결과" title="다음 결과 (Enter)">다음</button></div></div>
      <button type="button" class="find-disclosure" data-action="mode" aria-expanded="false" aria-controls="search-replace-fields">바꾸기</button>
      <div class="search-replace-row" id="search-replace-fields" hidden>
        <label class="find-field">바꿀 내용<input type="text" name="replacement" autocomplete="off"></label>
        <div class="find-replace-actions"><button type="button" data-action="all">모두 바꾸기</button>
          <button type="button" data-action="replace" class="primary">바꾸기</button></div></div>
      <div class="find-wrap" data-wrap-choice hidden>
        <button type="button" data-action="continue-search">계속 찾기</button><button type="button" data-action="stop-search">계속 찾지 않기</button></div>
    </div>
    <details class="find-options"><summary>검색 옵션<span class="find-option-state"></span></summary>
      <div><label class="find-field">검색 범위<select name="scope"><option value="document">문서 전체</option><option value="body">본문만</option><option value="selection">처음 선택한 영역</option></select></label>
        <label><input type="checkbox" name="case">대소문자 구분</label><label><input type="checkbox" name="cells" checked>표 셀 포함</label></div></details>`;
  document.body.append(root);
  const inputGuard = formatInputGuard(root);
  const get = (n: string) =>
    root.querySelector<HTMLInputElement>(`[name="${n}"]`)!;
  const status = root.querySelector("output")!;
  const wrapChoice = root.querySelector<HTMLElement>("[data-wrap-choice]")!;
  let pendingWrap = "";
  const clearWrap = () => {
    pendingWrap = "";
    wrapChoice.hidden = true;
  };
  const search = new TextSearch(editor);
  let replacing = false;
  let lastSearch: { query: string; sensitive: boolean; cells: boolean } | undefined;
  const mode = (replace: boolean, focus?: "query" | "replacement") => {
    if (!replace) clearWrap();
    replacing = replace;
    root.querySelector<HTMLElement>(".search-replace-row")!.hidden = !replace;
    root.querySelector("#search-dialog-title")!.textContent = replace ? "찾기·바꾸기" : "찾기";
    const toggle = root.querySelector<HTMLButtonElement>('[data-action="mode"]')!;
    toggle.setAttribute("aria-expanded", String(replace));
    if (focus) get(focus).focus();
  };
  let signature = "";
  let scopeError = "";
  let dialogTarget = editor.capture();
  let scopeSelection = structuredClone(editor.selection);
  let scopeOrigin = editor.capture();
  let expired = "";
  const optionsKey = () => JSON.stringify([get("scope").value, get("query").value, get("case").checked, get("cells").checked]);
  const currentKey = () => JSON.stringify([optionsKey(), editor.adapter.documentId, editor.adapter.revision]);
  let previewTimer: ReturnType<typeof setTimeout> | undefined;
  function stopPreview() { clearTimeout(previewTimer); previewTimer = undefined; }
  function refreshMatches() {
    const count = search.refresh(get("query").value, get("case").checked, get("cells").checked);
    signature = currentKey();
    return count;
  }
  function schedulePreview() {
    stopPreview();
    signature = "";
    clearWrap();
    syncButtons();
    if (expired || scopeError) return;
    status.textContent = "";
    if (!root.open || !get("query").value) return;
    previewTimer = setTimeout(() => {
      previewTimer = undefined;
      if (!root.open || !inputGuard.ready()) return;
      sync();
      if (expired || scopeError) return;
      try {
        const total = refreshMatches();
        status.textContent = total ? `검색 결과 ${total}개` : "검색 결과 없음";
      } catch (e) {
        status.textContent = editorFeedbackText(e);
      }
      syncButtons();
    }, 280);
  }
  // Search-owned navigation/edits advance dialogTarget before repaint. External
  // changes must not silently refresh an old draft against a different target.
  function sync() {
    if (!root.open) return;
    if (!expired) {
      if (
        dialogTarget.documentId !== editor.adapter.documentId ||
        dialogTarget.revision !== editor.adapter.revision
      )
        expired = "대화상자 대상 문서가 변경되었습니다. 닫고 다시 여세요.";
      else if (!sameSelection(dialogTarget.selection, editor.selection))
        expired = "대화상자 대상 선택이 변경되었습니다. 닫고 다시 여세요.";
    }
    if (expired) {
      stopPreview();
      clearWrap();
      signature = "";
      status.textContent = expired;
      for (const action of ["next", "previous", "replace", "all"])
        root.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!.disabled = true;
    }
  }
  function showWrapChoice() {
    pendingWrap = currentKey();
    wrapChoice.hidden = false;
    wrapChoice.querySelector<HTMLButtonElement>('[data-action="continue-search"]')!.focus();
  }
  function act(action: string) {
    try {
      if (action === "close") {
        closeEditorDialog(root);
        return;
      }
      if (!root.open) return;
      if (action === "mode") { mode(!replacing, replacing ? "query" : "replacement"); return; }
      sync();
      if (expired) throw Error(expired);
      if (scopeError) throw Error(scopeError);
      stopPreview();
      const key = currentKey();
      if (action === "replace" && pendingWrap) return;
      let reveal = false;
      if (action === "continue-search" || action === "stop-search") {
        if (key !== pendingWrap) throw Error("검색 조건이 바뀌었습니다. 다시 찾으세요.");
        clearWrap();
        get(replacing ? "replacement" : "query").focus();
        if (action === "continue-search") {
          const result = search.continueFromOtherEnd();
          status.textContent = result.message;
          signature = result.selected ? key : "";
          reveal = result.selected;
        } else status.textContent = "여기까지 찾았습니다.";
      } else if (action === "all") {
        clearWrap();
        if (
          dialogTarget.documentId !== editor.adapter.documentId ||
          dialogTarget.revision !== editor.adapter.revision
        )
          throw Error("대화상자 대상 문서가 변경되었습니다. 닫고 다시 여세요.");
        if (!sameSelection(dialogTarget.selection, editor.selection))
          throw Error("대화상자 대상 선택이 변경되었습니다. 닫고 다시 여세요.");
        if (signature !== key) refreshMatches();
        const count = search.replaceAll(get("replacement").value);
        signature = currentKey();
        status.textContent = `${count}개 바꾸기 완료 (지정 범위)`;
      } else if (action === "replace" && key === signature && search.hasSelectedHit) {
        const result = search.replace(get("replacement").value);
        clearWrap();
        status.textContent = result.message;
        reveal = result.kind === "selected";
        signature = currentKey();
        if (result.kind === "boundary") {
          showWrapChoice();
        }
      } else {
        clearWrap();
        if (key !== signature) refreshMatches();
        status.textContent = search.move(action === "previous", true, replacing ? undefined : showWrapChoice);
        reveal = true;
      }
      if (action === "next" || action === "previous" || action === "replace" || action === "all")
        lastSearch = { query: search.query, sensitive: search.sensitive, cells: search.cells };
      const prior = dialogTarget;
      dialogTarget = editor.capture();
      changed();
      if (reveal)
        revealCommandSelection(root.ownerDocument, prior, dialogTarget);
    } catch (e) {
      status.textContent = editorFeedbackText(e);
    } finally {
      if (root.open) syncButtons();
    }
  }
  root
    .querySelectorAll<HTMLButtonElement>("[data-action]")
    .forEach((b) => (b.onclick = () => {
      if (!b.disabled && (b.dataset.action === "close" || inputGuard.ready()))
        act(b.dataset.action!);
    }));
  root.addEventListener("keydown", (e) => {
    // A type=search input may consume Escape itself (clear affordance) rather
    // than send dialog.cancel. Close this panel explicitly outside composition.
    if (e.key === "Escape" && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey &&
        !e.isComposing && e.keyCode !== 229 && inputGuard.ready()) {
      e.preventDefault();
      e.stopPropagation();
      if (pendingWrap) act("stop-search");
      else closeEditorDialog(root);
      return;
    }
    const keys = shortcutKeyInput(e);
    const letter = shortcutLetter(keys);
    if (e.ctrlKey !== e.metaKey && !e.altKey && !e.shiftKey && !e.isComposing &&
        !keys.altGraph && !isProcessKey(keys) && ["f", "h"].includes(letter)) {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat && inputGuard.ready()) {
        const replace = letter === "h";
        mode(replace, replace && get("query").value ? "replacement" : "query");
      }
      return;
    }
    if (e.key === "Tab" && !e.isComposing && e.keyCode !== 229) {
      wrapDialogTab(e, root);
      e.stopPropagation();
      return;
    }
    const target = e.target as HTMLElement,
      button = target.closest<HTMLButtonElement>("button[data-action]");
    if (e.key !== "Enter" && !(e.key === " " && button)) return;
    const inSearchField = target === get("query") || target === get("replacement");
    if (e.isComposing || e.keyCode === 229 || e.repeat || !inputGuard.ready() ||
        e.ctrlKey || e.metaKey || e.altKey || (e.shiftKey && !inSearchField)) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (e.key === "Enter" && button) {
      e.preventDefault(); // Suppress the native click: exactly one existing action.
      if (!button.disabled) button.click();
    } else if (e.key === "Enter" && inSearchField) {
      e.preventDefault();
      const action = e.shiftKey ? "previous" : "next";
      if (!actionButton(action).disabled) act(action);
    }
  });
  function actionButton(name: string) {
    return root.querySelector<HTMLButtonElement>(`[data-action="${name}"]`)!;
  }
  function syncButtons() {
    const current = signature !== "" && signature === currentKey();
    const available = !expired && !scopeError && !!get("query").value && (!current || search.count > 0);
    for (const name of ["next","previous"]) actionButton(name).disabled = !available;
    const reason = expired || scopeError || search.allReason();
    const bulk = actionButton("all"), single = actionButton("replace");
    bulk.disabled = !available || !!reason;
    bulk.title = reason ? editorFeedbackText(reason) : "검색 범위 안의 모든 결과를 바꿉니다.";
    single.disabled = bulk.disabled || !!pendingWrap;
    single.title = reason ? editorFeedbackText(reason) : current && search.hasSelectedHit ? "선택한 결과 한 곳을 바꿉니다." : "바꿀 첫 결과를 찾습니다.";
    const scope = get("scope").value;
    get("cells").closest("label")!.hidden = scope === "body";
    const conditions = [];
    if (scope === "selection") conditions.push("선택 영역");
    if (scope === "body" || !get("cells").checked) conditions.push("본문만");
    if (get("case").checked) conditions.push("대소문자 구분");
    root.querySelector(".find-option-state")!.textContent = conditions.join(" · ");
  }
  for (const name of ["case", "cells"])
    get(name).addEventListener("change", schedulePreview);
  get("query").addEventListener("input", schedulePreview);
  get("query").addEventListener("compositionstart", stopPreview);
  // Some IMEs commit without a trailing input event. The delayed preview
  // checks the guard after the composition transition has settled.
  get("query").addEventListener("compositionend", schedulePreview);
  get("scope").addEventListener("change", () => {
    clearWrap();
    try {
      sync();
      if (expired) throw Error(expired);
      if (
        scopeOrigin.documentId !== editor.adapter.documentId ||
        scopeOrigin.revision !== editor.adapter.revision
      )
        throw Error("원래 선택 범위가 만료되었습니다. 다시 여세요.");
      search.setScope(
        get("scope").value as "document" | "body" | "selection",
        scopeSelection,
      );
      scopeError = "";
      signature = "";
      schedulePreview();
    } catch (e) {
      scopeError = String(e);
      status.textContent = editorFeedbackText(scopeError);
      signature = "";
      stopPreview();
      syncButtons();
    }
  });
  root.addEventListener("close", () => {
    // closeEditorDialog already handed focus back synchronously. By the
    // queued close event a different menu or dialog may own keyboard input.
    if (root.open) return;
    stopPreview();
    clearWrap();
    inputGuard.close();
  });
  function show(replace: boolean) {
    if (root.open || blocked()) return;
    inputGuard.open();
    expired = "";
    signature = "";
    scopeError = "";
    status.textContent = "";
    dialogTarget = editor.capture();
    scopeOrigin = editor.capture();
    scopeSelection = structuredClone(editor.selection);
    get("scope").value = "document";
    search.setScope("document");
    get("query").value = lastSearch?.query || selectedQuery(editor) || "";
    mode(replace);
    root.querySelector("details")!.open = false;
    showDocumentEditingDialog(root);
    get("query").focus();
    get("query").select();
    schedulePreview();
  }
  searchOpeners.set(editor, show);
  return {
    sync,
    reverse() {
      if(root.open)return;
      if(!lastSearch){openEditorSearch(editor);return;}
      const prior=editor.capture();
      status.textContent=search.reverseDirection(lastSearch.query, lastSearch.sensitive, lastSearch.cells,
        message => root.ownerDocument.defaultView!.confirm(message));
      changed();
      revealCommandSelection(root.ownerDocument,prior,editor.capture());
      focusEditorAfterPopup(root.ownerDocument);
    },
    get open() {
      return root.open;
    },
    dispose() {
      if (searchOpeners.get(editor) === show) searchOpeners.delete(editor);
      stopPreview();
      inputGuard.dispose();
      root.remove();
    },
  };
}
