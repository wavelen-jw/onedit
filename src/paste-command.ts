import {pairDestination,pairMode} from "./clipboard-envelope.js";
import {pairRanges} from "./clipboard-pair.js";
import {tabularPaste} from "./tabular-paste.js";
import type {Interaction} from "./interaction.js";
import type {RoutedCommand} from "./command-route.js";
import {nested, ordered, sameContainer, paraIndex, type Selection} from "./model.js";
import {PasteFormatUnavailable} from "./paste-format-fallback.js";
import {pasteClipboardMarkdown} from "./clipboard-markdown.js";
import {nestedTablePastePosition} from "./clipboard.js";
import {prepareExternalPaste} from "./external-paste.js";

type Paste = RoutedCommand<"paste">;
type Write = () => Selection;

// Preserve format precedence. Preparation may read and validate, never mutate.
// A refusal throws; only ordinary text or a body fragment may fall through.
// Markdown owns its existing checked transaction; never wrap it in a second one.
export function executePreparedPasteCommand(editor: Interaction, command: Paste, s: Selection): boolean {
  const write = prepareTableOrRange(editor, command, s);
  let next: Selection;
  if (write) {
    next = editor.history.transact("paste", s, write);
  } else if (command.markdown) {
    next = pasteClipboardMarkdown(editor, s, command.markdown);
  } else {
    const insert = prepareCellFragment(editor, command, s) ??
      (!command.structured ? prepareExternalPaste(editor, command, s) : undefined);
    if (!insert) return false;
    next = editor.history.transact("paste", s, insert);
  }
  editor.finishSelection(next);
  return true;
}

function assertMixedBody(editor: Interaction, s: Selection) {
  const a = editor.adapter;
  if (s.kind !== "caret" && s.kind !== "text")
    throw new PasteFormatUnavailable("한/글 본문 조각을 붙일 커서나 텍스트를 선택하세요.");
  const [from, to] = s.kind === "text" ? ordered(s.anchor, s.focus) : [s.focus, s.focus];
  if (from.kind !== "body" || to.kind !== "body" || !sameContainer(from, to))
    throw new PasteFormatUnavailable("한/글 본문 조각은 같은 구역의 일반 본문에 붙이세요.");
  a.validate(from);
  a.validate(to);
  for (let para = from.para; para <= to.para; para++) {
    const p = para === from.para ? from : { ...from, para, offset: 0 };
    a.assertEditable(p);
    if (a.hasBodyLayoutObject(p))
      throw new PasteFormatUnavailable("개체가 포함된 본문은 한/글 혼합 내용으로 바꿀 수 없습니다.");
  }
  a.assertTextOnly(from, to.para);
}

function prepareGrid(editor: Interaction, s: Selection, grid: string, mode: Exclude<Paste["cellPasteMode"], "nested">): Write {
  const a = editor.adapter;
  const selected = editor.cells(s);
  const cells = s.kind === "table" || s.kind === "cells" && (s.phase === 3 || selected.length > 1)
    ? selected.map(c => c.cellIdx) : [];
  let boundary: [number,number,number,number] | null = null;
  if (s.kind === "cells" && cells.length && s.phase !== 3) {
    const geometry = a.cells(s.focus);
    const first = geometry.find(c => c.cellIdx === s.anchor.cell);
    const last = geometry.find(c => c.cellIdx === s.focus.cell);
    if (!first || !last) throw Error("붙여넣기 선택 경계를 확인할 수 없습니다.");
    boundary = [Math.min(first.row, last.row), Math.min(first.col, last.col),
      Math.max(first.row + first.rowSpan, last.row + last.rowSpan),
      Math.max(first.col + first.colSpan, last.col + last.colSpan)];
  }
  const target = s.kind === "table" && selected.length ? {...s.focus, cell:selected[0].cellIdx} : s.focus;
  if (target.kind !== "cell") throw Error("표에서 붙여넣을 셀을 선택하세요.");
  return () => ({
    kind: "caret", focus: editor.clipboard.pasteGrid(a, target, cells, boundary, grid, mode),
  });
}

function prepareTableOrRange(editor: Interaction, command: Paste, s: Selection): Write | undefined {
  const a = editor.adapter;
  const focus = s.focus;
  const modePair = pairMode(command.structured);
  if (modePair && command.structured) {
    if (command.cellPasteMode || command.nativeHancomRange || command.hancomMixedBody || command.html ||
        command.markdown || command.mixedPicture || command.responseSpacing)
      throw Error("텍스트와 그림의 붙여넣기 형식을 확인하세요.");
    const wire = command.structured, destination=pairDestination(wire);
    const ranges=pairRanges(editor,s,destination);
    return () => ({kind:"caret",focus:editor.clipboard.pastePair(a,ranges,wire,command.text,modePair,destination==="split")});
  }
  if (command.cellPasteMode === "content" && !command.structured && !command.html && !command.markdown)
    return tabularPaste(editor,s,command.text).apply;
  if (!command.cellPasteMode && !command.nativeHancomRange && focus.kind === "cell" &&
      (s.kind === "caret" || s.kind === "cells" && s.phase !== 3 && !nested(s.focus) && editor.cells(s).length === 1)) {
    const wire = editor.clipboard.singleCellBlockWire(command.html ?? "", command.structured);
    if (wire) {
      a.assertEditable(focus);
      return () => ({
        kind: "caret", focus: s.kind === "cells"
          ? editor.clipboard.overwriteCellContent(a, focus, wire)
          : editor.clipboard.pasteCell(a, focus, command.text, "", wire),
      });
    }
  }
  if (command.hancomMixedBody) assertMixedBody(editor, s);
  const mode = command.cellPasteMode;
  if (mode === "nested") {
    const target = nestedTablePastePosition(s);
    const wire = command.structured;
    if (!target || !wire) throw Error("표를 넣을 셀 하나를 선택하세요.");
    return () => ({
      kind: "caret", focus: editor.clipboard.pasteHancomRange(a, target, target, wire, true),
    });
  }
  const grid = s.focus.kind === "cell" &&
    (mode ? command.structured :
      command.nativeHancomRange && s.kind === "cells" ? command.structured :
      !command.nativeHancomRange && editor.clipboard.tableGridWire(command.html ?? "", command.structured));
  if (grid && (s.kind === "caret" || s.kind === "cells" || s.kind === "table"))
    return prepareGrid(editor, s, grid, mode);

  if (command.nativeHancomRange && command.structured &&
      (s.focus.kind === "cell" || s.kind === "text" && s.anchor.para !== s.focus.para)) {
    if (s.kind !== "caret" && s.kind !== "text")
      throw Error("같은 표 셀 또는 같은 본문 구역의 텍스트를 선택하세요.");
    const [from, to] = s.kind === "text" ? ordered(s.anchor, s.focus) : [s.focus, s.focus];
    if (!sameContainer(from, to)) throw Error("서로 다른 편집 영역에 붙여넣을 수 없습니다.");
    a.assertEditable(from);
    a.assertEditable(to);
    a.assertTextOnly(from, paraIndex(to));
    const wire = command.structured;
    return () => ({
      kind: "caret", focus: editor.clipboard.pasteHancomRange(a, from, to, wire),
    });
  }
}

function prepareCellFragment(editor: Interaction, command: Paste, s: Selection): Write | undefined {
  const a = editor.adapter;
  if (
    !command.nativeHancomRange && editor.clipboard.isNested(command.html ?? "", command.structured)
  ) {
    if (s.kind !== "caret")
      throw new PasteFormatUnavailable(
        "NOT_SUPPORTED: 이 형식은 선택 대체 없이 커서 위치에 붙일 수 있습니다.",
      );
    a.assertEditable(s.focus);
    const { html = "", structured } = command;
    return () => ({
      kind: "caret", focus: editor.clipboard.pasteNested(a, s.focus, html, structured),
    });
  }
  if (s.focus.kind !== "cell") return;
  const {text, html = "", structured} = command;
  if (structured || editor.clipboard.recognizes(html)) {
    if (s.kind !== "caret" && s.kind !== "text" && s.kind !== "cells")
      throw new PasteFormatUnavailable("셀 안의 커서 또는 붙여넣을 글자나 셀을 선택하세요.");
    const [from, to] = s.kind === "text" ? ordered(s.anchor, s.focus) : [s.focus, undefined];
    const firstCell = s.kind === "cells" ? editor.cells(s)[0] : undefined;
    const destination = firstCell ? { ...s.focus, cell: firstCell.cellIdx, cellPara: 0, offset: 0 } : from;
    a.assertEditable(destination);
    return () => {
      if (s.kind === "cells") editor.clear(s);
      return {
        kind: "caret",
        focus: editor.clipboard.pasteCell(a, destination, text, html, structured, {
          replaceEnd: to, textOnly: s.kind === "cells",
        }),
      };
    };
  }
  if (/<table[\s>]/i.test(html))
    throw new PasteFormatUnavailable(
      "NOT_SUPPORTED: D Studio의 셀 구조화 붙여넣기 연결은 미지원입니다. 텍스트 붙여넣기는 지원합니다.",
    );
}
