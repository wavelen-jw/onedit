import type { Interaction } from "./interaction.js";
import { fitShortLastLine } from "./markdown-line-fit.js";
import { captureMarkdownBody, markdownInlineFormat } from "./markdown-compose.js";
import type { MarkdownPlan } from "./markdown-import.js";
import { ordered, paraIndex, samePosition, withPara, type Selection } from "./model.js";
import { PasteFormatUnavailable } from "./paste-format-fallback.js";

export { clipboardMarkdown, hasMarkdownSyntax } from "./clipboard-analysis.js";

/** Insert generated content through the existing body fragment contract.
 * The outer editor History owns the selected range, all splices and rollback. */
export function pasteClipboardMarkdown(editor: Interaction, selection: Selection, plan: MarkdownPlan): Selection {
  const a = editor.adapter;
  const single = plan.blocks.length === 1 ? plan.blocks[0] : undefined;
  const inline = single?.kind === "paragraph" && single.role === "body" && single.runs.every(run => !run.text.includes("\n"))
    ? single.runs : undefined;
  if (selection.kind !== "caret" && selection.kind !== "text")
    throw new PasteFormatUnavailable("마크다운을 붙일 위치에 커서를 두거나 글자를 선택하세요.");
  const [from, to] = selection.kind === "text" ? ordered(selection.anchor, selection.focus) : [selection.focus, selection.focus];
  const controls = from.kind === "body" ? a.readModel("getControls") : undefined;
  for (let index = paraIndex(from); index <= paraIndex(to); index++) {
    const position = index === paraIndex(from) ? from : { ...withPara(from, index), offset: 0 };
    a.assertEditable(position);
    if (a.hasBodyLayoutObject(position, controls))
      throw new PasteFormatUnavailable("표나 그림이 없는 본문 문단에 마크다운을 붙이세요.");
  }
  a.assertTextOnly(from, paraIndex(to));
  const textParagraphs = plan.blocks.flatMap(block => block.kind === "paragraph" && block.role === "body" ? [block.runs] : []);
  const paragraphs = from.kind === "cell" && textParagraphs.length === plan.blocks.length ? textParagraphs
    : inline ? [inline] : undefined;
  if (paragraphs) {
    return editor.history.atomic("paste", selection, () => {
      if (!samePosition(from, to)) a.remove(from, to);
      const emptyParagraph = a.length(from) === 0;
      let end = from;
      const starts = [];
      for (const [index, runs] of paragraphs.entries()) {
        const start = index ? a.split(end) : end;
        starts.push(start);
        const text = runs.map(run => run.text).join("");
        end = text ? a.insert(start, text) : start;
      }
      // Finish splitting before applying any pasted character formats.
      for (const [index, runs] of paragraphs.entries()) {
        const start = starts[index];
        if (emptyParagraph) a.paragraph(start, { alignment: "justify" });
        let offset = start.offset;
        for (const run of runs) {
          const next = offset + Array.from(run.text).length;
          if (next > offset && (run.bold || run.italic || run.strikethrough || run.code))
            a.format({ ...start, offset }, next, markdownInlineFormat(run));
          offset = next;
        }
      }
      // Inline Markdown bypasses fragment composition. Only adjust a whole
      // new body paragraph, never the surrounding text of an inline paste.
      if (emptyParagraph && from.kind === "body" && inline) {
        editor.retarget({kind:"caret", focus:end});
        fitShortLastLine(editor, from);
      }
      a.validate(end);
      return { kind: "caret", focus: end };
    });
  }
  if (from.kind !== "body")
    throw new PasteFormatUnavailable("제목·목록·인용·코드 블록·마크다운 표는 일반 본문에 붙이세요.");
  const hasTable = plan.blocks.some(block => block.kind === "table");
  if (hasTable && a.call("getColumnDef", from.sec).columnCount > 1)
    throw new PasteFormatUnavailable("마크다운 표는 한 단 본문에 붙이세요.");
  const { fragment, locations } = captureMarkdownBody(editor, from.sec, plan);
  try {
    return editor.history.transact("paste", selection, () => {
      if (!samePosition(from, to)) a.remove(from, to);
      const position = from.offset ? a.split(from) : from;
      if (position.kind !== "body") throw Error("마크다운을 붙일 본문 위치를 확인할 수 없습니다.");
      if (a.length(position)) a.split(position);
      const count = a.doc.getParagraphCount(position.sec);
      const result = a.call("pasteCapturedBody", fragment, position.sec, position.para, position.offset);
      if (result.ok !== true || result.paraIdx !== position.para + locations.length - 1 ||
          a.doc.getParagraphCount(position.sec) !== count + locations.length - 1)
        throw Error("붙여넣은 마크다운의 문단 위치를 확인할 수 없습니다.");
      for (const entry of locations) {
        const body = { ...position, para: position.para + entry.paragraph };
        if (entry.kind === "paragraph") {
          if (a.text(body) !== entry.text) throw Error("붙여넣은 마크다운의 원문이 일치하지 않습니다.");
          continue;
        }
        const tables = a.inline(body);
        const rows = entry.rows;
        if (!rows || tables.length !== 1) throw Error("붙여넣은 마크다운 표를 확인할 수 없습니다.");
        const control = tables[0].controlIndex, dimensions = a.readLayout("getTableDimensions", body.sec, body.para, control);
        if (dimensions.rowCount !== rows.length || dimensions.colCount !== rows[0].length)
          throw Error("붙여넣은 표의 행과 열이 원문과 다릅니다.");
        for (const [row, cells] of rows.entries()) for (const [col, text] of cells.entries()) {
          const cell = { ...body, kind: "cell" as const, control, cell: row * cells.length + col, cellPara: 0 };
          if (a.text(cell) !== text) throw Error("붙여넣은 표의 셀 내용이 원문과 다릅니다.");
        }
      }
      const end = { ...position, para: result.paraIdx, offset: result.bodyLogicalOffset };
      a.validate(end);
      a.exportChecked();
      return { kind: "caret", focus: end };
    });
  } finally { fragment.free(); }
}
