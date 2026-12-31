import { assertPairContent, retainInlineObjects } from "./clipboard-pair.js";
import { shapeRuns, restoreShapeRuns } from "./char-shape-runs.js";
import {wholeInlineCellBlock,tableCaptureRefusal,tableObjectAccess,UnsupportedTableOperation} from './table-capability.js';
import { fragmentForDocument, siblingDocument } from "./core-runtime.js";
import { type Position, type Selection, nested, ordered, sameContainer } from "./model.js";
import { pasteStop } from "./core-command-errors.js";
import { RhwpAdapter } from "./adapter.js";
import { selectedFragmentObject, captureFragmentObject } from './object-clipboard.js';
import {tableFragmentHTML} from './clipboard-table-html.js';
import {PasteFormatUnavailable} from './paste-format-fallback.js';

import {
  clipboardEnvelope, replaceClipboardHTMLWire, wrapClipboardHTML,
  decodeEnvelope, envelopeFromHTML, hasClipboardMarker, singleCellBlockContent,
  type ClipboardFragmentMetadata, type ClipboardParagraphMode, type PairMode,
} from "./clipboard-envelope.js";
export {
  CLIPBOARD_MIME, MAX_CLIPBOARD_BYTES, encodeClipboardBytes, decodeEnvelope, envelopeFromHTML,
} from "./clipboard-envelope.js";

export type ClipboardData = { text: string; html: string; structured?: string; image?: import("./clipboard-image.js").ClipboardPicture };

export function nestedTablePastePosition(selection: Selection): Extract<Position, { kind: "cell" }> | undefined {
  const { focus } = selection;
  if (focus.kind !== "cell") return;
  if (selection.kind === "caret") return focus;
  if (selection.kind === "cells" && selection.phase !== 3 && sameContainer(selection.anchor, focus))
    return { ...focus, cellPara: 0, offset: 0 };
}

function packageFragment(bytes: Uint8Array, text: string, html: string, metadata?: ClipboardFragmentMetadata): ClipboardData {
  const structured = JSON.stringify(clipboardEnvelope(bytes, metadata));
  return Object.freeze({ text, structured, html: wrapClipboardHTML(structured, html) });
}

function assertFragmentScope(a:RhwpAdapter,fragment:{toFragmentBytes():Uint8Array},
  inspect?: (source:RhwpAdapter["doc"])=>void){
  // Inspect only a Core-validated bounded graph, never the untrusted ZIP.
  const source=siblingDocument(a.doc,fragment.toFragmentBytes());
  try {
    if(JSON.parse(source.listCharts()).length||JSON.parse(source.getControls()).some((c:any)=>c.userDesc==='차트'))
      throw Error('표차트는 사용자 제외 범위입니다. 원문을 보존합니다.');
    inspect?.(source);
  } finally {source.free();}
}
function withHancomFragment<T>(a: RhwpAdapter, wire: string,
  apply: (fragment: ReturnType<typeof fragmentForDocument>) => T): T {
  const fragment = fragmentForDocument(a.doc, decodeEnvelope(wire, true));
  try {
    assertFragmentScope(a, fragment);
    return apply(fragment);
  } finally {
    fragment.free();
  }
}

// A cell block pasted as a child table gets a new outer frame. Whole table
// objects keep their own frame, as do any tables already inside the cells.
function pasteAsNewCellTable<T>(a: RhwpAdapter, fragment: ReturnType<typeof fragmentForDocument>,
  paste: (value: typeof fragment) => T): T {
  const source = siblingDocument(a.doc, fragment.toFragmentBytes());
  try {
    const controls: {list: number; ctrlId: string; para: number; controlIndex: number}[] =
      JSON.parse(source.getControls());
    const tables = controls.filter(c => c.list === 0 && c.ctrlId === "tbl");
    if (tables.length !== 1) throw Error("붙여넣을 셀 블록의 표를 확인할 수 없습니다.");
    const {para, controlIndex} = tables[0];
    const margin = 141; // Half a millimetre in the desktop cell-paste command.
    const props = JSON.parse(source.getTableProperties(0, para, controlIndex));
    const sides = ["outerLeft", "outerRight", "outerTop", "outerBottom"];
    if (sides.every(side => props[side] === margin)) return paste(fragment);
    source.setTableProperties(0, para, controlIndex,
      JSON.stringify(Object.fromEntries(sides.map(side => [side, margin]))));
    const updated = fragmentForDocument(a.doc, source.exportHwpx());
    try { return paste(updated); } finally { updated.free(); }
  } finally { source.free(); }
}

// An inline control can change the run that the surviving text inherits.
// Keep the receiver's existing definition IDs, including language-specific fonts.
function preserveSuffixRuns(a: RhwpAdapter, end: Position) {
  const start = a.textOffset(end), limit = a.textOffset(end, a.length(end));
  if (start >= limit) return;
  const suffix = Array.from(a.text(end)).slice(start).join("");
  const runs = shapeRuns(a, end, start, limit);
  if (!suffix || runs[0]?.startOffset !== start || runs.at(-1)?.endOffset !== limit)
    throw Error("기존 글자 서식의 범위를 확인할 수 없습니다.");
  return (next: Position) => {
    a.validate(next);
    const at = a.textOffset(next);
    if (Array.from(a.text(next)).slice(at).join("") !== suffix)
      throw Error("붙여넣기 뒤 기존 글자의 위치를 확인할 수 없습니다.");
    const shift = at - start;
    restoreShapeRuns(a, next, runs.map(run => ({ ...run,
      startOffset: run.startOffset + shift, endOffset: run.endOffset + shift })));
  };
}
function fragmentPlainText(a:RhwpAdapter,bytes:Uint8Array){
 const source=siblingDocument(a.doc,bytes);try{const text=JSON.parse(source.getTextFileUnicode());if(typeof text!=='string')throw Error('fragment 텍스트 반환 형식이 다릅니다.');return text;}finally{source.free();}
}
function fragmentExternalHTML(a:RhwpAdapter,bytes:Uint8Array){
  const source=siblingDocument(a.doc,bytes);
  try{
    if(source.getSectionCount()!==1)throw Error('외부 HTML로 내보낼 fragment 구역을 확인할 수 없습니다.');
    const view=new RhwpAdapter(source),controls=view.readModel('getControls').filter(c=>c.list===0&&['tbl','gso','eqed'].includes(c.ctrlId));
    const tables=tableFragmentHTML(view);
    if(tables!==undefined){const text=JSON.parse(source.getTextFileUnicode());if(typeof text!=='string')throw Error('fragment 텍스트 반환 형식이 다릅니다.');return{text,html:tables,tableOnly:true,hasPictureParagraph:false};}
    let html='';
    let hasPictureParagraph=false;
    for(let para=0;para<source.getParagraphCount(0);para++){
      const p={kind:'body' as const,sec:0,para,offset:0},content=view.text(p),positions=view.readModel('getControlTextPositions',0,para);let start=0;
      const paragraphControls=controls.filter(c=>c.para===para);
      for(const control of paragraphControls){
        const offset=content.length===0 ? 0 : positions[control.controlIndex];
        if(!Number.isSafeInteger(offset)||offset<start||offset>Array.from(content).length)throw Error('fragment 개체의 실제 문자 경계를 확인할 수 없습니다.');
        if(offset>start)html+=source.exportSelectionHtml(0,para,start,para,offset).replace(/<\/?(?:html|body)[^>]*>|<!--(?:Start|End)Fragment-->/gi,'');
        const object=source.exportControlHtml(0,para,'[]',control.controlIndex).replace(/<\/?(?:html|body)[^>]*>|<!--(?:Start|End)Fragment-->/gi,'');
        // Emit a block for a picture with its own body paragraph. Otherwise
        // an HTML consumer can join the bare inline image to preceding text.
        if(!content && paragraphControls.length===1 && /^\s*<img\b[^>]*>\s*$/i.test(object)){
          html+=`<p style="margin:0;">${object}</p>`;
          hasPictureParagraph=true;
        }else html+=object;
        start=offset;
      }
      if(start<Array.from(content).length)html+=source.exportSelectionHtml(0,para,start,para,Array.from(content).length).replace(/<\/?(?:html|body)[^>]*>|<!--(?:Start|End)Fragment-->/gi,'');
    }
    const text=JSON.parse(source.getTextFileUnicode());if(typeof text!=='string')throw Error('fragment 텍스트 반환 형식이 다릅니다.');
    return{text,html,tableOnly:false,hasPictureParagraph};
  }finally{source.free();}
}

// The detached input already contains only the selection delivered by Hancom.
// Capture its logical range, including inline object slots, before touching the target.
export function encodeHancomNativeRange(a: RhwpAdapter, bytes: Uint8Array): string {
  const source = siblingDocument(a.doc, bytes);
  try {
    const last = source.getParagraphCount(0) - 1;
    if (source.getSectionCount() !== 1 || last < 0)
      throw Error("한/글 복사 범위의 구역을 확인할 수 없습니다.");
    const clip = source.captureBodyClipboard(0, 0, 0, last, source.getLogicalLength(0, last));
    try {
      const fragment = clip.toFragmentBytes();
      return JSON.stringify(clipboardEnvelope(fragment, { paragraphMode: "retain-target-for-native-range" }));
    } finally {
      clip.free();
    }
  } finally {
    source.free();
  }
}

// The envelope describes where the object belongs after crossing the wire.
// A root table keeps its body placement even if captured by a cell path.
function tableMetadata(kind: "table" | "cells", inBody: boolean): ClipboardFragmentMetadata {
  if (kind === "cells") return {scope: "nested", tableGrid: true, cellGrid: true};
  return inBody ? {tableGrid: true} : {scope: "nested", tableGrid: true};
}

/** No source document, token cache or cross-tab shared memory. Each paste imports
 * a fresh immutable fragment. Core resolves its local IDs against the target pool. */
export class StructuredClipboard {
  captureBodySection(a: RhwpAdapter, end: Position): ClipboardData {
    const owner = (para: number) => a.readModel("getClipboardTarget", end.sec, para, "[]").expectedTargetId;
    const fragment = a.doc.captureNestedClipboard(end.sec, 0, "[]", owner(0), JSON.stringify({
      kind: "bodySection", endParagraph: end.para, endOffset: end.offset, endTargetId: owner(end.para),
    }));
    try {
      const bytes = fragment.toFragmentBytes();
      const external = fragmentExternalHTML(a, bytes);
      return packageFragment(bytes, external.text, external.html);
    } finally {
      fragment.free();
    }
  }
  captureObject(a:RhwpAdapter,s:Selection):ClipboardData {
    const row=selectedFragmentObject(a,s);
    // Existing Core local identity disambiguates co-anchored controls during
    // capture only. Nothing references it after immutable bytes reach the OS.
    const clip=captureFragmentObject(a,row);
    try {
      const bytes = clip.toFragmentBytes();
      assertFragmentScope(a, clip);
      const text=`[${row.kind}]`;
      const html = row.kind === '그림'
        ? fragmentExternalHTML(a, bytes).html
        : text;
      return packageFragment(bytes, text, html);
    }finally{clip.free();}
  }
  capture(a: RhwpAdapter, from: Position, to: Position, grid?: "table" | "cells"): ClipboardData {
    const fragment = a.doc.captureBodyClipboard(
      from.sec,
      from.para,
      from.offset,
      to.para,
      to.offset,
    );
    try {
      const payload = fragment.toFragmentBytes();
      const inlineText = from.para === to.para && !a.hasBodyLayoutObject(from);
      const completeParagraph = inlineText && from.offset === 0 && to.offset === a.length(to);
      const data = a.call(
        "copyBodyBlock",
        from.sec,
        from.para,
        from.offset,
        to.para,
        to.offset,
      );
      let body = String(data.html).replace(/<\/?(?:html|body)[^>]*>/gi, "");
      const hasTable=/<table\b/i.test(body);
      const external=hasTable || /<img\b/i.test(body)?fragmentExternalHTML(a,payload):undefined;
      if(external?.tableOnly || external?.hasPictureParagraph)body=external.html;
      const metadata: ClipboardFragmentMetadata | undefined = grid
        ? tableMetadata(grid, true)
        : inlineText ? {paragraphMode:"retain-target-for-inline-text", ...(completeParagraph ? {completeParagraph:true as const} : {})} : undefined;
      return packageFragment(payload, hasTable && external ? external.text : data.text, body, metadata);
    } finally {
      fragment.free();
    }
  }
  supportsNested(a: RhwpAdapter) {
    return [
      "captureNestedClipboard",
      "getClipboardTarget",
      "pasteCapturedNested",
    ].every((k) => typeof (a.doc as any)[k] === "function");
  }
  captureCellText(a: RhwpAdapter, s: Selection, text: string): ClipboardData {
    if (s.kind !== "text" || s.anchor.kind !== "cell" || s.focus.kind !== "cell")
      throw Error("셀 문단 텍스트 범위가 필요합니다.");
    const [from, to] = ordered(s.anchor, s.focus);
    let paragraphMode: ClipboardParagraphMode | undefined;
    if (from.kind === "cell" && to.kind === "cell" && from.cellPara === to.cellPara) {
      if (!nested(from)) paragraphMode = "retain-target-for-inline-text";
      else if (from.offset !== 0 || to.offset !== a.length(to))
        paragraphMode = "retain-target-at-body-end";
    }
    return this.captureNested(a, s, [], { text, paragraphMode });
  }
  captureSingleCellBlock(a: RhwpAdapter, block: Extract<Selection, { kind: "cells" }>,
    cell: { cellIdx: number; row: number; col: number; rowSpan: number; colSpan: number },
    text: string): ClipboardData {
    const from = { ...block.focus, cell: cell.cellIdx, cellPara: 0, offset: 0 };
    const to = { ...from, cellPara: a.count(from) - 1 };
    to.offset = a.length(to);
    const table = this.captureNested(a, block, [cell]);
    try {
      a.assertTextOnly(from, to.cellPara);
    } catch (error) {
      if (!(error instanceof UnsupportedTableOperation) || error.code !== "nested-parent-text") throw error;
      // The checked table fragment already owns the nested object. Only the
      // optional text splice needs an object-free paragraph list.
      return table;
    }
    const content = this.captureNested(a, { kind: "text", anchor: from, focus: to });
    const envelope = JSON.parse(table.structured!);
    // The existing table-fragment path owns geometry. The separate paragraph
    // fragment is used only by the established text-in-cell paste paths.
    envelope.cellBlockContent = JSON.parse(content.structured!).payload;
    const structured = JSON.stringify(envelope);
    decodeEnvelope(structured);
    const html = replaceClipboardHTMLWire(table.html, table.structured!, structured);
    return Object.freeze({ text, structured, html });
  }
  captureNested(
    a: RhwpAdapter,
    s: Selection,
    cells: {
      cellIdx: number;
      row: number;
      col: number;
      rowSpan: number;
      colSpan: number;
    }[] = [],
    textFragment?: { text: string; paragraphMode?: ClipboardParagraphMode },
    purpose: 'clipboard'|'relocate' = 'clipboard',
  ): ClipboardData {
    if (!this.supportsNested(a) || s.focus.kind !== "cell")
      throw Error("Core API 미지원: 중첩 구조화 클립보드");
    let p = s.focus,
      request: Record<string, unknown>;
    const whole=wholeInlineCellBlock(a,s,cells);
    if(whole&&tableCaptureRefusal(a,p,cells.length===1?'cells':'table'))return this.capture(a,{kind:'body',sec:p.sec,para:p.para,offset:whole.offset},{kind:'body',sec:p.sec,para:p.para,offset:whole.offset+1},"cells");
    if (s.kind === "text") {
      const [from, to] = ordered(s.anchor, s.focus);
      if (from.kind !== "cell" || to.kind !== "cell")
        throw Error("같은 셀 문단 범위만 복사할 수 있습니다.");
      p = from;
      const end = a.captureParagraph(to);
      request = {
        kind: "paragraphs",
        startParagraph: from.cellPara,
        endParagraph: to.cellPara,
        endTargetId: end.targetId,
      };
      // Full paragraph boundaries omit offsets, allowing existing Core control capture.
      if (from.offset !== 0) request.startOffset = from.offset;
      if (to.offset !== a.length(to)) request.endOffset = to.offset;
    } else {
      const t = a.captureParagraph(p);
      const table = a.readModel(
        "getTableStructureByPath",
        t.sectionIndex,
        t.parentParaIndex,
        JSON.stringify(t.path),
        t.targetId,
      ).table;
      request = {
        kind: s.kind === "table" ? "table" : "cells",
        expectedRevision: table.revision,
      };
      if (s.kind === "cells") {
        if (!cells.length) throw Error("셀 블록을 선택하세요.");
        Object.assign(request, {
          startRow: Math.min(...cells.map((c) => c.row)),
          startCol: Math.min(...cells.map((c) => c.col)),
          endRow: Math.max(...cells.map((c) => c.row + c.rowSpan - 1)),
          endCol: Math.max(...cells.map((c) => c.col + c.colSpan - 1)),
        });
      } else if (s.kind !== "table")
        throw Error("구조화 복사할 선택이 없습니다.");
    }
    // A whole anchored table belongs to the body. Capture by exact owner
    // and revision, but paste through the same path as a body selection.
    // A block of cells, even if it covers the whole grid, has no anchor.
    let bodyObject = false;
    if (s.kind === "table" && !nested(p)) {
      const access = tableObjectAccess(a, p);
      if (access.reason) throw Error(access.reason);
      bodyObject = true;
    }
    if (!bodyObject && (s.kind === "cells" || s.kind === "table")) {
      const refusal = tableCaptureRefusal(a, p, s.kind);
      if (refusal) throw refusal;
    }
    const target = a.captureParagraph(p);
    const fragment = a.doc.captureNestedClipboard(
      target.sectionIndex,
      target.parentParaIndex,
      JSON.stringify(target.path),
      target.targetId,
      JSON.stringify(request),
    );
    try {
      const bytes = fragment.toFragmentBytes();
      // A drag remains inside this document. Only the native fragment is
      // consumed; generating HTML here would depend on a browser DOM even
      // for the headless replay of the exact same transaction.
      const external = purpose==='relocate' && s.kind==='table'
        ? {text:'',html:''} : fragmentExternalHTML(a, bytes);
      let metadata: ClipboardFragmentMetadata | undefined;
      if (s.kind === "cells" || s.kind === "table")
        metadata = tableMetadata(s.kind, bodyObject);
      else if (!textFragment) metadata = {scope: "nested"};
      else if (textFragment.paragraphMode) metadata = {paragraphMode: textFragment.paragraphMode};
      return packageFragment(bytes, textFragment?.text ?? external.text, external.html, metadata);
    } finally {
      fragment.free();
    }
  }
  isNested(html: string, wire?: string) {
    try {
      const envelope = wire ?? envelopeFromHTML(html);
      if (!envelope) return false;
      decodeEnvelope(envelope); // Existing shape/size/encoding checks before routing.
      const scope = JSON.parse(envelope).scope;
      if (scope !== undefined && scope !== "nested")
        throw Error("지원하지 않는 클립보드 scope입니다.");
      return scope === "nested";
    } catch(e) {
      throw new PasteFormatUnavailable(e instanceof Error ? e.message : String(e));
    }
  }
  pasteNested(
    a: RhwpAdapter,
    p: Position,
    html: string,
    wire?: string,
  ): Position {
    if (!this.supportsNested(a))
      throw new UnsupportedTableOperation("clipboard-target-scope","Core API 미지원: 중첩 구조화 붙여넣기");
    const envelope = wire ?? envelopeFromHTML(html);
    if (!envelope || !this.isNested(html, envelope))
      throw Error("중첩 fragment envelope가 필요합니다.");
    const metadata = JSON.parse(envelope);
    const cellBlock = p.kind === "body" && metadata.cellGrid === true;
    const inlineBody = p.kind === "body" && (cellBlock || metadata.cellBlockContent !== undefined);
    const length = a.length(p);
    if (!inlineBody && p.offset !== 0 && p.offset !== length)
      throw new PasteFormatUnavailable("문단 시작/끝 경계에서만 이 형식의 붙여넣기를 지원합니다.");
    const target = a.clipboardTarget(p);
    const fragment = fragmentForDocument(a.doc,
      decodeEnvelope(envelope),
    );
    try {
      const boundary = { ...target, after: p.offset !== 0 };
      const r = JSON.parse(
        a.doc.pasteCapturedNested(
          fragment,
          JSON.stringify(inlineBody ? {target:boundary, inlineBodyOffset:p.offset, ...(cellBlock ? {cellBlock} : {})} : boundary),
        ),
      );
      // This exact Core capability code is a bounded admission refusal, not a
      // parse/resource/save failure. The caller's History still rolls back.
      const stop = pasteStop(r);
      if (stop === 'clipboard-body-oversized-table')
        throw new UnsupportedTableOperation(stop,'현재 본문 쪽 높이를 넘는 인라인 표 붙여넣기는 아직 지원하지 않습니다.');
      if (stop === 'clipboard-owner-width')
        throw new UnsupportedTableOperation(stop,'붙일 표가 현재 대상의 가용 너비를 넘습니다. 원문 크기는 변경하지 않습니다.');
      if (inlineBody && r.ok && Number.isSafeInteger(r.paraIdx) && Number.isSafeInteger(r.bodyLogicalOffset)) {
        const position = { ...p, para: r.paraIdx, offset: r.bodyLogicalOffset };
        a.validate(position);
        a.exportChecked();
        return position;
      }
      if (!r.ok || !r.changed)
        throw Error(
          `중첩 붙여넣기 거절: ${r.reason ?? r.error ?? "no-change"}`,
        );
      const last = r.inserted?.at(-1);
      if (!last) throw Error("Core 붙여넣기 경로 결과가 없습니다.");
      const position = a.clipboardInsertedPosition(last);
      // Existing loss/reopen checks run inside the host transaction. Any
      // target-document integrity mismatch rolls back before dirty/History.
      a.exportChecked();
      return position;
    } finally {
      fragment.free();
    }
  }
  recognizes(html: string) {
    return hasClipboardMarker(html);
  }
  singleCellBlockWire(html: string, wire?: string): string | undefined {
    const envelope = wire ?? envelopeFromHTML(html);
    return envelope && singleCellBlockContent(envelope);
  }
  tableGridWire(html: string, wire?: string): string | undefined {
    const envelope = wire ?? envelopeFromHTML(html);
    return envelope && JSON.parse(envelope).tableGrid === true ? envelope : undefined;
  }

  overwriteCellContent(a: RhwpAdapter, p: Extract<Position, {kind: "cell"}>, wire: string): Position {
    const from = { ...p, cellPara: 0, offset: 0 };
    const last = { ...from, cellPara: a.count(from) - 1 };
    a.assertEditable(from);
    a.assertTextOnly(from, last.cellPara);

    const fragment = fragmentForDocument(a.doc, decodeEnvelope(wire));
    try {
      const source = siblingDocument(a.doc, fragment.toFragmentBytes());
      try {
        const controls = JSON.parse(source.getControls()) as { ctrlId: string }[];
        if (source.getSectionCount() !== 1 || controls.some(c => c.ctrlId !== "secd" && c.ctrlId !== "cold"))
          throw Error("한 셀의 텍스트와 서식만 덮어쓸 수 있습니다.");
      } finally { source.free(); }
      const target = a.clipboardTarget(from);
      const result = a.call("pasteCapturedCellRange", fragment, JSON.stringify({ ...target, after: false }),
        0, last.cellPara, a.length(last));
      if (!result.ok || !Number.isSafeInteger(result.cellParaIdx) || !Number.isSafeInteger(result.charOffset))
        throw Error("덮어쓴 셀의 입력 위치를 확인하지 못했습니다.");
      const next = { ...from, cellPara: result.cellParaIdx, offset: result.charOffset };
      a.validate(next);
      a.exportChecked();
      return next;
    } finally { fragment.free(); }
  }
  /** Existing immutable importer remaps definitions; existing cell split/join
   * commands splice text paragraphs in one caller-owned History transaction. */
  pasteCell(a: RhwpAdapter, p: Position, text: string, html: string, wire?: string,
    options?: { replaceEnd?: Position; textOnly?: boolean }): Position {
    if(p.kind!=='cell')throw Error('셀 서식 붙여넣기 대상이 셀이 아닙니다.');
    if (!this.supportsNested(a))
      throw new UnsupportedTableOperation("clipboard-target-scope","Core API 미지원: 셀 서식 붙여넣기");
    const envelope = wire ?? envelopeFromHTML(html);
    if (!envelope) throw Error("RHWP 서식 fragment가 필요합니다.");
    const payload=decodeEnvelope(envelope);
    const fragment = fragmentForDocument(a.doc, payload);
    try {
      assertFragmentScope(a,fragment);
      // Inspect only the validated Core fragment through existing getters. No
      // XML parsing, HTML execution, source-document cache or second OS read.
      const source = siblingDocument(a.doc, fragment.toFragmentBytes());
      let paragraphs: string[], hasControl: boolean;
      try {
        if (source.getSectionCount() !== 1) throw Error("한 구역 fragment만 지원합니다.");
        paragraphs = Array.from({ length: source.getParagraphCount(0) }, (_, i) =>
          source.getTextRange(0, i, 0, source.getParagraphLength(0, i)));
        hasControl = JSON.parse(source.getControls()).some((c: any) => c.ctrlId === "tbl" || c.ctrlId === "gso" || c.ctrlCh === 11);
      } finally { source.free(); }
      if (!paragraphs.length) throw Error("빈 fragment입니다.");
      const insert = (after: boolean) => {
        const r = JSON.parse(a.doc.pasteCapturedNested(fragment, JSON.stringify({ ...a.clipboardTarget(p), after })));
        if (!r.ok || !r.changed || r.inserted?.length !== paragraphs.length)
          throw Error(`셀 붙여넣기 거절: ${r.reason ?? r.error ?? "잘못된 문단 결과"}`);
        return r.inserted.map((t: any) => a.clipboardInsertedPosition(t)) as Position[];
      };
      if (hasControl) {
        if (options?.textOnly || options?.replaceEnd)
          throw new PasteFormatUnavailable("글자 선택에는 글자만 붙여넣을 수 있습니다.");
        if (p.offset !== 0 && p.offset !== a.length(p))
          throw new UnsupportedTableOperation("clipboard-target-scope","NOT_SUPPORTED: 표·개체 fragment는 셀 문단 시작/끝 경계에서 붙여넣으세요.");
        const inserted = insert(p.offset !== 0);
        a.exportChecked();
        return inserted[inserted.length - 1];
      }
      if (text && text.replace(/\r\n?/g, "\n") !== paragraphs.join("\n"))
        throw Error("셀 텍스트와 서식 fragment가 일치하지 않습니다.");
      if (paragraphs.length === 1 && !paragraphs[0]) throw Error("빈 텍스트 fragment입니다.");
      const endOfSelection = options?.replaceEnd;
      if (endOfSelection && (endOfSelection.kind !== "cell" || !sameContainer(p, endOfSelection)))
        throw Error("같은 셀 안의 문자만 바꿀 수 있습니다.");
      a.assertTextOnly(p, endOfSelection?.cellPara);
      if (endOfSelection) a.remove(p, endOfSelection);
      const before = Array.from(a.text(p)), count = a.count(p), shape = a.paraProps(p).paraShapeId;
      a.split(p);
      const inserted = insert(true);
      for (const [i, at] of inserted.entries()) {
        if (at.kind !== "cell" || !sameContainer(p, at) || at.cellPara !== p.cellPara + i + 1)
          throw Error("셀 붙여넣기 대상 경로 보존 확인에 실패했습니다.");
        a.assertTextOnly(at);
        if (a.text(at) !== paragraphs[i]) throw Error("붙여넣은 셀 문단 텍스트 확인에 실패했습니다.");
      }
      const lastLength = a.length(inserted[inserted.length - 1]);
      a.remove(p, { ...inserted[0], offset: 0 });
      const end = { ...p, cellPara: p.cellPara + inserted.length - 1,
        offset: lastLength + (inserted.length === 1 ? p.offset : 0) };
      a.remove(end, { ...end, cellPara: end.cellPara + 1, offset: 0 });
      const expected = [...paragraphs];
      expected[0] = before.slice(0, p.offset).join("") + expected[0];
      expected[expected.length - 1] += before.slice(p.offset).join("");
      if (a.count(p) !== count + inserted.length - 1 || a.paraProps(p).paraShapeId !== shape ||
          expected.some((value, i) => a.text({ ...p, cellPara: p.cellPara + i }) !== value))
        throw Error("셀 텍스트·대상 문단 서식 보존 확인에 실패했습니다.");
      a.exportChecked();
      return end;
    } finally { fragment.free(); }
  }
  pasteGrid(a: RhwpAdapter, p: Extract<Position, {kind: "cell"}>, cells: number[],
    boundary: [number, number, number, number] | null, wire: string,
    mode?: Exclude<import("./cell-paste-dialog.js").CellPasteMode, "nested">): Position {
    return withHancomFragment(a, wire, fragment => {
      const focus = {...p, cellPara: 0, offset: 0};
      const target = a.clipboardTarget(focus);
      let result;
      try {
        const options = mode ? { boundary, mode, clipToTarget: mode === "overwrite" || mode === "content" } : boundary;
        result = a.call("pasteCapturedCellGrid", fragment, JSON.stringify({...target, after: false}),
          JSON.stringify(cells), JSON.stringify(options));
      } catch (error) {
        if (String(error).includes("clipboard-grid-exceeds-target"))
          throw Error("붙여넣을 표의 줄·칸이 부족합니다. 더 앞쪽 셀을 선택하거나 표를 늘려 주세요.");
        if (String(error).includes("clipboard-grid-insert-crosses-merge"))
          throw Error("선택한 방향에서 병합 셀을 가로지릅니다. 병합 셀의 바깥쪽을 선택하세요.");
        if (String(error).includes("clipboard-grid-content-cuts-cell"))
          throw Error("붙여넣기 범위에 병합 셀의 일부만 들어갑니다. 병합 셀 전체가 들어가도록 범위를 선택하세요.");
        if (String(error).includes("clipboard-grid-selection-shape-mismatch"))
          throw Error("복사한 표와 같은 줄·칸 범위를 선택하거나 시작 셀 한 곳에 커서를 놓으세요.");
        throw error;
      }
      if (!result.ok || !Array.isArray(result.cells) || !result.cells.length ||
          (cells.length > 0 && JSON.stringify(result.cells) !== JSON.stringify(cells)) ||
          !Number.isSafeInteger(result.focusCell) || result.focusCell < 0)
        throw Error("붙여넣은 표 범위를 확인하지 못했습니다.");
      const next = {...focus, cell: result.focusCell};
      a.validate(next);
      a.exportChecked();
      return next;
    });
  }
  pastePair(a: RhwpAdapter, ranges: [Position,Position][], wire:string, text:string, mode:PairMode, split:boolean) {
    const fragment = fragmentForDocument(a.doc, decodeEnvelope(wire, true));
    try {
      let next: Position | undefined;
      assertFragmentScope(a,fragment,source=>{
        assertPairContent(new RhwpAdapter(source),text,mode,ranges.length,split);
        for (const [index,[from,to]] of ranges.entries()) {
          const part = split ? source.captureBodyClipboard(0,index,0,index,source.getLogicalLength(0,index)) : fragment;
          try { next=this.applyRange(a,from,to,part,false,true); }
          finally { if (part!==fragment) part.free(); }
        }
      });
      if (!next) throw Error("붙여넣기 대상이 없습니다.");
      a.exportChecked();
      return next;
    } finally { fragment.free(); }
  }
  pasteHancomRange(a: RhwpAdapter, from: Position, to: Position, wire: string, nestedCellBlock = false): Position {
    return withHancomFragment(a, wire, fragment => {
      const next=this.applyRange(a,from,to,fragment,nestedCellBlock && JSON.parse(wire).cellGrid === true,false);
      a.exportChecked();
      return next;
    });
  }
  private applyRange(a:RhwpAdapter, from:Position, to:Position, fragment:ReturnType<typeof fragmentForDocument>,
      nestedCellBlock:boolean, pair:boolean):Position {
    let next: Position;
    if (from.kind === "cell" && to.kind === "cell") {
      const target = a.clipboardTarget(from);
      const restoreSuffix = preserveSuffixRuns(a, to);
      const paste = (value: typeof fragment) => a.call("pasteCapturedCellRange", value,
        JSON.stringify({...target, after: false, retainInlineObjects:pair ? retainInlineObjects(a,from) : undefined}), from.offset, to.cellPara, to.offset);
      const result = nestedCellBlock
        ? pasteAsNewCellTable(a, fragment, paste) : paste(fragment);
      next = {...from, cellPara: result.cellParaIdx, offset: result.charOffset};
      restoreSuffix?.(next);
    } else if (pair && from.kind === "body" && to.kind === "body" && from.para === to.para) {
      const restoreSuffix = preserveSuffixRuns(a, to);
      if (from.offset !== to.offset) a.remove(from, to);
      const result = a.call("pasteCapturedBodyRetainingOwner", fragment, from.sec, from.para, from.offset);
      next = {...from, para: result.paraIdx, offset: result.bodyLogicalOffset};
      restoreSuffix?.(next);
    } else if (from.kind === "body" && to.kind === "body") {
      const result = a.call("replaceCapturedBodyRetainingOwners", fragment, from.sec, from.para,
        from.offset, to.para, to.offset);
      next = {...from, para: result.paraIdx, offset: result.bodyLogicalOffset};
    } else {
      throw Error("한/글 조각의 붙여넣기 대상이 바뀌었습니다.");
    }
    if (!sameContainer(from, next)) throw Error("붙여넣기 후 편집 대상이 바뀌었습니다.");
    a.validate(next);
    return next;
  }
  paste(a: RhwpAdapter, p: Position, html: string, wire?: string, allowObject = true, nativeHancomRange = false): Position {
    if (p.kind !== "body") throw Error("본문 블록은 본문 위치에 붙여넣으세요.");
    const envelope = wire ?? envelopeFromHTML(html);
    if (!envelope)
      throw Error(
        "외부 HTML 표 가져오기는 아직 지원하지 않습니다. 텍스트 전용으로 복사한 내용을 붙여넣으세요.",
      );
    const payload = decodeEnvelope(envelope, nativeHancomRange);
    const {paragraphMode, completeParagraph} = JSON.parse(envelope);
    const useSourceParagraph = completeParagraph && a.length(p) === 0 && !a.hasBodyLayoutObject(p);
    const retainParagraph = paragraphMode === "retain-target-for-inline-text" && !useSourceParagraph ||
      paragraphMode === "retain-target-at-body-end" && p.offset === a.length(p);
    const shapeId = retainParagraph ? a.paraProps(p).paraShapeId : undefined;
    if (retainParagraph && (!Number.isSafeInteger(shapeId) || Number(shapeId) < 0 ||
        typeof a.doc.setParaShapeId !== "function"))
      throw Error("NOT_SUPPORTED: 대상 문단 서식 참조를 보존할 수 없습니다.");
    const fragment = fragmentForDocument(a.doc,
      payload,
    );
    try {
      assertFragmentScope(a,fragment);
      const source=siblingDocument(a.doc,fragment.toFragmentBytes());
      let object=false,objectOnly=false;
      try {
        const controls: {ctrlId:string;list:number}[] = JSON.parse(source.getControls());
        if (paragraphMode === "retain-target-for-inline-text" &&
            (source.getSectionCount() !== 1 || source.getParagraphCount(0) !== 1 ||
             controls.some(c => !["secd", "cold"].includes(c.ctrlId))))
          throw Error("글자만 복사한 범위에 문단 또는 개체 구조가 포함되어 있습니다.");
        object=controls.some(c=>c.ctrlId==='gso');
        // A picture inside a cell is owned by the table. The standalone
        // picture contract must not override its host paragraph's formatting.
        objectOnly=controls.some(c=>c.list===0&&c.ctrlId==='gso')&&
          controls.every(c=>c.list!==0||['secd','cold','gso'].includes(c.ctrlId))&&
          source.getSectionCount()===1&&source.getParagraphCount(0)===1&&source.getParagraphLength(0,0)===0;
      }finally{source.free();}
      if(object&&!allowObject && paragraphMode !== "retain-target-for-native-range")throw Error('개체 fragment는 본문 커서 위치에서 붙여넣으세요. 선택 대체는 별도 지원 범위입니다.');
      const paragraphProperties=()=>Object.fromEntries(Object.entries(a.paraProps(p)).filter(([key])=>!['paraShapeId','borderFillId'].includes(key)));
      const originalParagraph=objectOnly?JSON.stringify(paragraphProperties()):undefined;
      // When the receiving paragraph has no content, the first pasted
      // paragraph owns its alignment and spacing. A splice into surviving
      // text or an object still needs the receiving owner's paragraph shape.
      const retainNativeOwner = paragraphMode === "retain-target-for-native-range" &&
        (a.length(p) > 0 || a.hasBodyLayoutObject(p));
      const pasteMethod = retainNativeOwner ? "pasteCapturedBodyRetainingOwner" : "pasteCapturedBody";
      // A structural paste joins the last imported run to the surviving
      // destination text. Capture that suffix in text offsets, excluding
      // control slots, and retain its original document shape references.
      const restoreSuffix = retainNativeOwner ? preserveSuffixRuns(a, p) : undefined;
      const r = a.call(pasteMethod, fragment, p.sec, p.para, p.offset);
      restoreSuffix?.({ ...p, para: r.paraIdx, offset: r.bodyLogicalOffset });
      // Object-only clipboard contents do not authorize changing the existing
      // destination text's paragraph format. Preserve the real Core failure;
      // roll back this History transaction instead of overwriting its format.
      if(originalParagraph!==undefined&&JSON.stringify(paragraphProperties())!==originalParagraph)
        throw Error('개체 붙여넣기가 기존 문단 서식을 변경하여 취소했습니다. 원문은 보존됩니다.');
      if(object){
        // Preserve the existing paste caret contract. Picture properties do not
        // expose persistent IDs; never infer one from equal geometry or choose
        // an arbitrary co-anchored object after a repeated paste.
        a.validate({...p,para:r.paraIdx,offset:r.bodyLogicalOffset});
        a.exportChecked();
      }
      if (retainParagraph) {
        if (r.paraIdx !== p.para)
          throw Error("부분 텍스트 붙여넣기가 문단 구조를 변경하여 취소했습니다.");
        // The caller's existing paste transaction includes both operations.
        // Restore the raw ID; getter values mix units and must not be reapplied.
        a.call("setParaShapeId", p.sec, p.para, Number(shapeId));
        if (a.paraProps(p).paraShapeId !== shapeId)
          throw Error("대상 문단 서식 참조 보존 확인에 실패했습니다.");
      }
      return { ...p, para: r.paraIdx, offset: r.bodyLogicalOffset };
    } finally {
      fragment.free();
    }
  }
}
