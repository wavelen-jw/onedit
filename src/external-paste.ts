import type {Interaction} from "./interaction.js";
import type {RoutedCommand} from "./command-route.js";
import {copy, nested, ordered, sameContainer, samePosition, paraIndex, type Position, type Selection} from "./model.js";
import {htmlTableFrame, placeHtmlTable, type HtmlTablePlacement} from "./html-table-width.js";
import {sectionParagraphStart} from "./body-paragraph-owners.js";
import {siblingDocument, wasCreatedBlank} from "./core-runtime.js";
import {externalTextFormat, externalCoreHTML, hancomTextDocumentModel, hasHancomClipboardMetadata, normalizeHancomClipboardText} from "./external-text-format.js";
import {PasteFormatUnavailable} from "./paste-format-fallback.js";
import {pictureCatalog} from "./pictures.js";
import {toCoreParagraph} from "./formatting.js";

type Adapter = Interaction["adapter"];
type Paste = RoutedCommand<"paste">;
type Range = [Position, Position];
type HtmlSource = {
  html: string;
  hancom: boolean;
  containsTable: boolean;
  placements: (HtmlTablePlacement | undefined)[];
};
type Write = () => Selection;

// Validate every owner before allowing a replacement to open its transaction.
function assertBodyRange(a: Adapter, [from, to]: Range, reason: string) {
  a.validate(from);
  a.validate(to);
  a.assertTextOnly(from, to.para);
  for (let para = from.para; para <= to.para; para++) {
    const p = { ...from, para, offset: para === from.para ? from.offset : 0 };
    a.assertEditable(p);
    if (a.hasBodyLayoutObject(p)) throw new PasteFormatUnavailable(reason);
  }
}

function checkExternalRuns(a: Adapter, s: Selection) {
  if (s.kind === "text" && s.anchor.kind === "body" && s.focus.kind === "body" && s.anchor.sec === s.focus.sec) {
    assertBodyRange(a, ordered(s.anchor, s.focus), "NOT_SUPPORTED: 개체가 포함된 선택의 외부 부분 서식 대체는 지원하지 않습니다.");
    return;
  }
  if (s.kind !== "caret" || s.focus.kind !== "body" || s.focus.offset !== a.length(s.focus))
    throw new PasteFormatUnavailable("NOT_SUPPORTED: 외부 부분 텍스트는 일반 본문 선택 또는 문단 끝에서 붙여넣으세요.");
  a.assertTextOnly(s.focus);
}

export function prepareExternalPaste(editor: Interaction, command: Paste, s: Selection): Write | undefined {
  const a = editor.adapter;
  const picture = command.mixedPicture;
  if (picture && s.focus.kind !== "body")
    throw new PasteFormatUnavailable("본문과 그림이 포함된 한/글 내용은 일반 본문에 붙이세요.");
  let frame: number | undefined;
  const placements: (HtmlTablePlacement | undefined)[] = [];
  const html = externalCoreHTML(command.html ?? "", command.text, picture, picture ? a.doc.getDpi() : undefined,
    () => frame ??= htmlTableFrame(a, s.focus), placements);
  if (!html) {
    // The ordinary text command applies validated external runs to the host.
    if (externalTextFormat(command.html ?? "", command.text)) checkExternalRuns(a, s);
    return;
  }
  const hancom = hasHancomClipboardMetadata(command.html ?? "");
  const containsTable = /<table[\s>]/i.test(html);
  // A click with sub-character pointer motion can leave a text range
  // whose validated endpoints are identical. It replaces no content and
  // owns the same exact insertion point as a caret. Keep the original
  // selection for History/Undo; nonempty ranges keep their refusal.
  const insertionOnly = s.kind === "caret" ||
    s.kind === "text" && samePosition(s.anchor, s.focus);
  const range = s.kind === "text" && !insertionOnly ? ordered(s.anchor, s.focus) : undefined;
  const source = {html, hancom, containsTable, placements};
  if (s.focus.kind === "cell" && !containsTable) {
    const insert = prepareCellHtml(a, s.focus, source, insertionOnly, range);
    if (insert) return insert;
  }
  return prepareBodyHtml(editor, command, s, source, insertionOnly, range);
}

function prepareCellHtml(
  a: Adapter, focus: Extract<Position, {kind: "cell"}>, {html, hancom}: HtmlSource,
  insertionOnly: boolean, range?: Range,
): Write | undefined {
  const cellInline = !hancom
    ? /^\s*<p\b[^<>]*>([\s\S]*)<\/p>\s*$/i.exec(html)?.[1] : undefined;
  const plainCellOwner = !!cellInline &&
    !/<\/?(?:p|pre|div|ol|ul|li|blockquote|br|h[1-6]|img|table)\b/i.test(cellInline) &&
    (insertionOnly || !!range && sameContainer(range[0], range[1]) && paraIndex(range[0]) === paraIndex(range[1]));
  if (!(insertionOnly && focus.offset === a.length(focus) ||
        hancom && !nested(focus) && (insertionOnly || range) || plainCellOwner)) return;
  // The existing path-aware HTML importer owns whitespace and definitions.
  const p = range?.[0] ?? focus;
  a.assertEditable(p); a.assertTextOnly(p, range && paraIndex(range[1]));
  return () => {
    if (range) a.remove(range[0], range[1]);
    // The cell importer joins the first HTML paragraph to the host and
    // retains the host shape. With no surviving prefix, Hancom instead
    // gives ownership to the first source paragraph. Import it as a
    // separate paragraph so its remapped definition is available here.
    const useSourceShape = hancom && p.kind === "cell" && !nested(p) && p.offset === 0;
    const r = a.call("pasteHtmlInCellByPath", p.sec, p.para, a.path(p), a.textOffset(p),
      useSourceShape ? "<p></p>" + html : html);
    if (!Number.isSafeInteger(r.cellParaIdx) || !Number.isSafeInteger(r.charOffset))
      throw Error("외부 HTML 셀 붙여넣기 커서 결과를 확인할 수 없습니다.");
    const next = { ...p, cellPara: r.cellParaIdx, offset: 0 };
    if (useSourceShape) {
      const first = { ...p, cellPara: p.cellPara + 1 };
      if (next.cellPara < first.cellPara || a.length(p) !== 0)
        throw Error("붙여넣은 첫 셀 문단의 시작 위치를 확인할 수 없습니다.");
      const shape = a.paraProps(first).paraShapeId;
      if (typeof shape!=="number" || !Number.isSafeInteger(shape) || shape<0) throw Error("붙여넣은 셀 문단 모양을 확인할 수 없습니다.");
      a.remove(p, first);
      a.call("setCellParaShapeId", p.sec, p.para, p.control, p.cell, p.cellPara, shape);
      next.cellPara--;
    }
    next.offset = a.logical(next, r.charOffset);
    a.validate(next); a.exportChecked();
    return { kind: "caret", focus: next };
  };
}

function prepareBodyHtml(
  editor: Interaction, command: Paste, s: Selection, source: HtmlSource, insertionOnly: boolean, range?: Range,
): Write {
  const a = editor.adapter;
  const { hancom, containsTable } = source;
  const picture = command.mixedPicture;
  // Sanitize HTML and validate every ordinary body owner before mutation.
  // Only the outer History transaction may delete and insert this range.
  if (range) {
    // Imported tables may replace a Hancom paste's plain-text range.
    // Selections containing existing objects remain outside this path.
    if (containsTable && !hancom)
      throw new PasteFormatUnavailable("NOT_SUPPORTED: 표가 포함된 외부 HTML의 선택 대체는 별도 지원 범위입니다.");
    const [from,to]=range;
    if(from.kind!=="body"||to.kind!=="body"||from.sec!==to.sec)
      throw new PasteFormatUnavailable("NOT_SUPPORTED: 외부 HTML 선택 대체는 같은 구역의 일반 본문에서 지원합니다.");
    assertBodyRange(a, range, "NOT_SUPPORTED: 개체가 포함된 본문 선택의 외부 HTML 대체는 지원하지 않습니다.");
  } else {
    if (!insertionOnly || s.focus.kind !== "body" || a.hasBodyLayoutObject(s.focus))
      throw new PasteFormatUnavailable("NOT_SUPPORTED: 외부 HTML 서식은 개체 없는 일반 본문 커서 또는 본문 선택에 붙여넣으세요.");
    a.validate(s.focus);
    if (s.focus.offset !== a.length(s.focus)) {
      // Existing Core pasteHtml splits the text-only host at this exact
      // scalar boundary and merges its preserved suffix into the final
      // imported paragraph. No preliminary deletion or caret relocation.
      // The native table importer keeps both sides of an ordinary text
      // paragraph as separate owners when inserting a Hancom table.
      if (containsTable && !hancom)
        throw new PasteFormatUnavailable("NOT_SUPPORTED: 표가 포함된 외부 HTML은 문단 끝 커서에 붙여넣으세요.");
      a.assertTextOnly(s.focus);
    }
  }
  const target = range?.[0] ?? s.focus;
  const pristine = s.kind === "caret" && target.kind === "body" && target.sec === 0 && target.para === 0 &&
    target.offset === 0 && wasCreatedBlank(a.doc) && a.revision === 0 &&
    !editor.history.undoDepth && !editor.history.redoDepth && a.length(target) === 0 &&
    a.doc.getSectionCount() === 1 && a.doc.getParagraphCount(0) === 1;
  const nativeModel = hancom && !picture && !containsTable && target.kind === "body" &&
    (pristine || /[\r\n]$/.test(command.text)) && typeof a.doc.pasteHwpJson === "function"
    ? hancomTextDocumentModel(command.html ?? "", command.text)
    : undefined;
  if (nativeModel && target.kind === "body") {
    const terminalBreak = nativeModel.bodyOnly && nativeModel.paragraphs.at(-1) === "";
    if (pristine || terminalBreak) {
      a.assertEditable(target);
      return () => insertHancomText(a, target, nativeModel, terminalBreak, range);
    }
  }
  a.assertEditable(s.focus);
  return () => insertBodyHtml(a, s.focus, command, source, range);
}

function insertHancomText(
  a: Adapter, target: Extract<Position, {kind: "body"}>,
  nativeModel: NonNullable<ReturnType<typeof hancomTextDocumentModel>>, terminalBreak: boolean, range?: Range,
): Selection {
  if (nativeModel.bodyOnly) {
    const source = siblingDocument(a.doc);
    try {
      const imported = JSON.parse(source.pasteHwpJson(0, 0, 0, nativeModel.wire));
      const paragraphs = nativeModel.paragraphs;
      if (!imported.ok || source.getSectionCount() !== 1 || source.getParagraphCount(0) !== paragraphs.length)
        throw Error("한/글 문단의 복사 범위를 확인할 수 없습니다.");
      // The empty endpoint after a selected paragraph mark belongs
      // to the receiver, including its paragraph and typing style.
      const last = paragraphs.length - (terminalBreak ? 2 : 1);
      const fragment = source.captureBodyClipboard(0, 0, 0, last, source.getLogicalLength(0, last));
      try {
        if (range) a.remove(range[0], range[1]);
        const count = a.doc.getParagraphCount(target.sec);
        if (terminalBreak) a.split(target);
        const prefix = a.text(target);
        const method = prefix ? "pasteCapturedBodyRetainingOwner" : "pasteCapturedBody";
        const result = a.call(method, fragment, target.sec, target.para, target.offset);
        const end = { ...target, para: result.paraIdx, offset: result.bodyLogicalOffset };
        if (end.para !== target.para + last || end.offset !== a.length(end) ||
            a.doc.getParagraphCount(target.sec) !== count + paragraphs.length - 1 ||
            paragraphs.slice(0, last + 1).some((text, index) =>
              normalizeHancomClipboardText(a.text({ ...target, para: target.para + index })) !==
              normalizeHancomClipboardText((index === 0 ? prefix : "") + text)))
          throw Error("붙여넣은 문단과 클립보드 내용이 일치하지 않습니다.");
        const next = terminalBreak ? { ...end, para: end.para + 1, offset: 0 } : end;
        a.validate(next);
        a.exportChecked();
        return { kind: "caret", focus: next };
      } finally { fragment.free(); }
    } finally { source.free(); }
  }
  const r = a.call("pasteHwpJson", 0, 0, 0, nativeModel.wire);
  if (r.ok !== true || r.paraIdx !== nativeModel.paragraphs.length - 1 ||
      !Number.isSafeInteger(r.charOffset) || a.doc.getSectionCount() !== 1 ||
      a.doc.getParagraphCount(0) !== nativeModel.paragraphs.length ||
      nativeModel.paragraphs.some((expected, para) =>
        normalizeHancomClipboardText(a.text({ ...target, para })) !== normalizeHancomClipboardText(expected)))
    throw Error("붙여넣은 한/글 본문과 클립보드 내용이 일치하지 않습니다.");
  const next = { ...target, para: r.paraIdx };
  next.offset = a.logical(next, r.charOffset);
  if (next.offset !== a.length(next))
    throw Error("붙여넣은 한/글 문서 끝의 커서 위치를 확인할 수 없습니다.");
  a.validate(next);
  a.exportChecked();
  return { kind: "caret", focus: next };
}

function placeImportedTables(
  a: Adapter, p: Position, last: number, placements: HtmlSource["placements"], command: Paste,
) {
  let trailingTable: number | undefined;
  if (placements.some(Boolean)) {
    const sectionStart = sectionParagraphStart(a, p.sec);
    const tables = a.readModel("getControls")
      .filter(c => c.list===0 && c.ctrlId==="tbl" && c.para>=sectionStart+p.para && c.para<=sectionStart+last)
      .sort((x,y) => x.para-y.para || x.controlIndex-y.controlIndex);
    const spacingByTable = new Map(command.responseSpacing?.map(entry => [entry.tableIndex, entry]));
    if (tables.length===placements.length) tables.forEach((c,i) => {
      const placement=placements[i], host={...p, para:c.para-sectionStart, offset:0};
      if (!placement || a.readModel("getTableProperties",host.sec,host.para,c.controlIndex).tableWidth!==placement.width) return;
      if (!placeHtmlTable(a,host,c.controlIndex,placement.repeatHeader)) return;
      if (host.para===last) trailingTable=c.controlIndex;
      const spacing = spacingByTable.get(i);
      if (spacing) {
        const props = toCoreParagraph({spacingBefore:spacing.beforePt});
        a.paragraph(host, props);
        for (const [index, text] of spacing.following.entries()) {
          const next = {...host, para:host.para + index + 1};
          if (next.para > last || a.text(next) !== text || a.inline(next).length) break;
          a.paragraph(next, props);
        }
      }
    });
  }
  return trailingTable;
}

function verifyPicture(a: Adapter, p: Position, last: number, picture: NonNullable<Paste["mixedPicture"]>) {
  const imported = pictureCatalog(a).filter(entry =>
    entry.sec === p.sec && entry.para >= p.para && entry.para <= last);
  const entry = imported[0];
  if (imported.length !== 1 || !entry.props.treatAsChar ||
      Math.abs(entry.props.width - picture.width) > 1 || Math.abs(entry.props.height - picture.height) > 1)
    throw Error("붙여넣은 한/글 그림의 위치 또는 크기를 확인할 수 없습니다.");
  const bytes = a.doc.getControlImageData(entry.sec, entry.para, "[]", entry.control);
  if (bytes.length !== picture.file.bytes.length || !bytes.every((value, i) => value === picture.file.bytes[i]))
    throw Error("붙여넣은 한/글 그림의 원본이 일치하지 않습니다.");
}

function insertBodyHtml(
  a: Adapter, focus: Position, command: Paste, {html, hancom, containsTable, placements}: HtmlSource, range?: Range,
): Selection {
  const picture = command.mixedPicture;
  const p = range ? copy(range[0]) : focus;
  if(range)a.remove(range[0],range[1]);
  // At the start of a Hancom paragraph the incoming first paragraph
  // owns the format. Keep the original text and runs as a suffix
  // while Core imports the source paragraph shapes into the document.
  const separateSuffix = hancom && !containsTable && !picture &&
    p.offset === 0 && a.length(p) > 0;
  if (separateSuffix) a.split(p);
  const r = a.call("pasteHtml", p.sec, p.para, a.textOffset(p), html);
  if (!Number.isSafeInteger(r.paraIdx) || !Number.isSafeInteger(r.charOffset))
    throw Error("외부 HTML 붙여넣기 커서 결과를 확인할 수 없습니다.");
  const trailingTable = placeImportedTables(a, p, r.paraIdx, placements, command);
  if (picture) verifyPicture(a, p, r.paraIdx, picture);
  const next = { ...p, para: r.paraIdx, offset: 0 };
  next.offset = a.logical(next, r.charOffset);
  if (separateSuffix) {
    if (next.offset !== a.length(next)) throw Error("붙여넣은 문단의 끝을 확인할 수 없습니다.");
    a.remove(next, { ...next, para: next.para + 1, offset: 0 });
  }
  a.validate(next); a.exportChecked();
  return { kind: "caret", focus: next, ...(trailingTable!==undefined ? {afterBodyTable:trailingTable} : {}) };
}
