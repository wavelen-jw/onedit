import {projectReplacementStyle,exactMemo,replaceMemoBody,memos,type ReviewMemo} from './review-memo.js';
import { memoStyles, styleSources } from "./live-replacement.js";
import { bodyParagraphIndex } from "./body-paragraph-owners.js";
import { digest, limits } from "./ai-integration/contract.js";
import { RhwpAdapter } from "./adapter.js";
import { siblingDocument } from "./core-runtime.js";
import { applyFontEnvironment } from "./font-provider.js";
import {
  assertMarkdownSafety,
  bodyRunGeometry,
  existingHwpxLayoutProof,
} from "./markdown-compose.js";
import { assertSafeHwpxEntryNames } from "./hwpx-open-boundary.js";
import { Interaction } from "./interaction.js";
import {
  copy,
  nested,
  paraIndex,
  sameContainer,
  ordered,
  withPara,
  type CellBox,
  type Position,
  type Selection,
} from "./model.js";

export class AiNativeError extends Error {
  constructor(
    readonly code: string,
    readonly detail?: string,
  ) {
    super(code);
  }
}
function need(
  condition: unknown,
  code: string,
  detail?: string,
): asserts condition {
  if (!condition) throw new AiNativeError(code, detail);
}
const equal = (x: unknown, y: unknown) =>
  JSON.stringify(x) === JSON.stringify(y);
export const forbiddenRangeText =
  /[\u0000-\u001f\u007f-\u009f\u2028\u2029\uFFFC\p{Surrogate}]/u;
type Version = { documentInstanceId: string; mutationRevision: number };
type Intent = { readonly rangeId: string; readonly replacement: string };
type Range = {
  memo?: ReviewMemo;
  version: Version;
  start: Position;
  end: Position;
  scalarStart: number;
  scalarEnd: number;
  paragraph: string;
  text: string;
  charShapeId: number;
  shapes?: number[];
  properties: unknown;
  nativeOwner: unknown;
  semanticControl: number | undefined;
};
type CapturedRange = Range & { segments?: Range[] };
type SealedRange = CapturedRange & {
  doc: RhwpAdapter["doc"];
  rangeId: string;
  sourceHash: string;
  formatDigest: string;
  targetId: string;
};
type Receipt = {
  committed: boolean;
  before: Version;
  after: Version;
  target: { start: Position; end: Position };
  historyEntries: number;
};
const documentWriters = new WeakSet<RhwpAdapter["doc"]>();
const recovery = new WeakSet<RhwpAdapter["doc"]>();
const segmenter =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("und", { granularity: "grapheme" })
    : undefined;
function utf16Boundary(text: string, scalarOffset: number) {
  return Array.from(text).slice(0, scalarOffset).join("").length;
}
function graphemeBoundaries(text: string, ...indices: number[]) {
  // Segmenter.containing() avoids segmenting the complete paragraph for every
  // endpoint. Core offsets remain scalar/logical, not UTF-16.
  need(segmenter, "UNSUPPORTED_GRAPHEME_RUNTIME");
  const segments = segmenter.segment(text);
  return indices.every(
    (i) => i === text.length || segments.containing(i)?.index === i,
  );
}
async function sha(bytes: Uint8Array<ArrayBuffer>) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}
const version = (a: RhwpAdapter): Version => ({
  documentInstanceId: a.documentId,
  mutationRevision: a.revision,
});
function editable(a: RhwpAdapter) {
  need(!recovery.has(a.doc), "RECOVERY_REQUIRED");
  need(!a.transientEdit, "COMPOSITION_IN_PROGRESS");
  need(
    a.scope === "edit" && !a.documentLocked && !a.viewerOnlyReason,
    "READ_ONLY",
  );
}
function rootTableControls(
  lists: import("./cursor-model-memo.js").CursorModelView["lists"],
  p: Extract<Position, { kind: "cell" }>,
) {
  return [
    ...new Set(
      lists
        .filter(
          (l) =>
            l.isCell &&
            l.row !== undefined &&
            l.sectionIndex === p.sec &&
            l.hostListId === 0 &&
            l.hostPara === p.para,
        )
        .map((l) => l.controlIndex as number),
    ),
  ].sort((x, y) => x - y);
}
function effectiveProperties(v: unknown): unknown {
  if ((v as any).segments) return (v as any).segments.map(effectiveProperties);
  const strip = ({
    charShapeId,
    paraShapeId,
    borderFillId,
    ...rest
  }: Record<string, unknown>) => rest;
  const r = v as {
    character: Record<string, unknown>;
    paragraph: Record<string, unknown>;
    runs?: {offset:number;character:Record<string, unknown>}[];
  };
  return { character: strip(r.character), paragraph: strip(r.paragraph),
    ...(r.runs ? {runs:r.runs.map(run=>[run.offset,strip(run.character)])} : {}) };
}
function inspectParagraph(a: RhwpAdapter, selection: Selection, mixed = false): Range {
  editable(a);
  need(selection.kind !== "caret", "NO_SELECTION");
  need(selection.kind === "text", "UNSUPPORTED_RANGE", selection.kind);
  const { anchor, focus } = selection;
  need(
    sameContainer(anchor, focus) && paraIndex(anchor) === paraIndex(focus),
    "UNSUPPORTED_RANGE",
    "MULTIPLE_PARAGRAPHS_OR_OWNERS",
  );
  const [start, end] = copy(
    anchor.offset <= focus.offset ? [anchor, focus] : [focus, anchor],
  );
  a.validate(start);
  a.validate(end);
  need(start.offset !== end.offset, "NO_SELECTION");
  const at = { ...start, offset: 0 };
  const paragraph = a.text(at);
  need(paragraph.length <= 200_000, "RANGE_TOO_LARGE");
  const scalars = Array.from(paragraph);
  need(
    !forbiddenRangeText.test(paragraph),
    "UNSUPPORTED_RANGE",
    "CONTROL_OR_INVALID_TEXT",
  );
  // A body paragraph with a structural Section/Column definition is safe only
  // if Core proves the selected text has no logical object slots.
  need(!nested(start), "UNSUPPORTED_RANGE", "NESTED_TABLE");
  const lists = a.readModel("getCursorModel").lists;
  const list = start.kind === "cell" ? a.list(at) : undefined;
  let nativeOwner: unknown, semanticControl: number | undefined;
  if (start.kind === "cell") {
    need(
      !nested(start) &&
        list?.isCell === true &&
        list.hostListId === 0 &&
        Number.isSafeInteger(list.row) &&
        Number.isSafeInteger(list.col),
      "UNSUPPORTED_RANGE",
      "NON_ROOT_TABLE_CELL",
    );
    const info = a.readModel(
      "getCellInfo",
      start.sec,
      start.para,
      start.control,
      start.cell,
    );
    need(
      info.row === list.row &&
        info.col === list.col &&
        Number.isSafeInteger(info.rowSpan) &&
        info.rowSpan >= 1 &&
        Number.isSafeInteger(info.colSpan) &&
        info.colSpan >= 1 &&
        list.rowSpan === info.rowSpan &&
        list.colSpan === info.colSpan,
      "UNSUPPORTED_RANGE",
      "CELL_SPAN_CONFLICT",
    );
    const own = a.cellProps(start);
    need(own.cellProtect === false, "READ_ONLY", "PROTECTED_CELL");
    need(
      own.fieldName === "" && !own.editableInForm,
      "UNSUPPORTED_RANGE",
      "FORM_CELL",
    );
    need(
      !lists.some((l) => l.hostListId === list.listId && l.isCell),
      "UNSUPPORTED_RANGE",
      "NESTED_CELL_CONTENT",
    );
    const target = a.resolveParagraph(a.captureParagraph(at));
    need(
      target.sectionIndex === start.sec &&
        target.parentParaIndex === start.para &&
        equal(
          a.fromPath(
            target.sectionIndex,
            target.parentParaIndex,
            target.path,
            0,
          ),
          at,
        ),
      "TARGET_CONFLICT",
    );
    nativeOwner = target;
    const controls = rootTableControls(lists, start);
    semanticControl = controls.indexOf(start.control);
    need(semanticControl >= 0, "TARGET_CONFLICT");
  }
  const controlPara = start.kind === "body" ? bodyParagraphIndex(a, start) : paraIndex(start);
  const listId = list?.listId ?? 0;
  const controls = a.readModel("getControls");
  need(
    !controls.some((c) => c.props?.Lock),
    "READ_ONLY",
    "LOCKED_DOCUMENT_CONTROL",
  );
  const owned = controls.filter(c=>c.list===listId && c.para===controlPara &&
    (start.kind==="cell" || !["secd","cold"].includes(c.ctrlId)));
  // A table anchor can occupy a logical slot without any quote text.
  // Reject structural owners before asking the memo UI to validate a quote,
  // so listTargets marks only that entry unsupported.
  need(owned.every(c=>c.ctrlId===""), "UNSUPPORTED_RANGE", "PARAGRAPH_HAS_CONTROL");
  need(
    a.length(at) === scalars.length &&
      a.textOffset(start) === start.offset &&
      a.textOffset(end) === end.offset,
    "UNSUPPORTED_RANGE",
    "LOGICAL_CONTROL_SLOT",
  );
  const memo=owned.length?exactMemo(a,selection):undefined;
  // Core reports field controls with an empty ctrlId. Require a bijection
  // with native Memo fields in this paragraph, not just that marker.
  const sameOwner=memo?memos(a).filter(m=>equal(m.target,memo.target)):[];
  need(
    (!owned.length || !!memo && owned.length===sameOwner.length &&
      sameOwner.every(m=>m.quote!==null)) &&
      !lists.some(
        (l) =>
          l.hostListId === listId &&
          l.hostPara === paraIndex(start) &&
          l.sectionIndex === start.sec &&
          l.isCell,
      ),
    "UNSUPPORTED_RANGE",
    "PARAGRAPH_HAS_CONTROL",
  );
  a.assertEditable(start);
  const scalarStart = start.offset,
    scalarEnd = end.offset;
  need(scalarEnd - scalarStart <= limits.selection, "CONTENT_LIMIT_EXCEEDED");
  need(
    graphemeBoundaries(
      paragraph,
      utf16Boundary(paragraph, scalarStart),
      utf16Boundary(paragraph, scalarEnd),
    ),
    "INVALID_GRAPHEME_BOUNDARY",
  );
  const runs: {
    startOffset: number;
    endOffset: number;
    charShapeId: number;
  }[] =
    start.kind === "body"
      ? a.readModel(
          "getCharShapeRuns",
          start.sec,
          start.para,
          scalarStart,
          scalarEnd,
        )
      : a.readModel(
          "getCharShapeRunsInCellByPath",
          start.sec,
          start.para,
          a.path(start),
          scalarStart,
          scalarEnd,
        );
  need(runs.length === 1 || ((mixed || !!memo) && runs.length > 0), "UNSUPPORTED_RANGE", "MIXED_CHARACTER_STYLES");
  const shapes:number[]=[];
  const summaries=runs.map(item=>{
    const character=copy(a.charProps({...start,offset:item.startOffset}));
    need(item.startOffset===scalarStart+shapes.length&&item.endOffset>item.startOffset&&
      item.endOffset<=scalarEnd&&Number.isSafeInteger(item.charShapeId)&&
      item.charShapeId===character.charShapeId,"TARGET_CONFLICT");
    for(let i=item.startOffset;i<item.endOffset;i++)shapes.push(item.charShapeId);
    return {offset:item.startOffset-scalarStart,character};
  });
  const run = runs[0];
  need(
    run.startOffset === scalarStart &&
      runs.at(-1)!.endOffset === scalarEnd &&
      Number.isSafeInteger(run.charShapeId) &&
      run.charShapeId === a.charProps(start).charShapeId,
    "TARGET_CONFLICT",
  );
  return {
    version: version(a),
    ...(memo?{memo}:{}),
    start,
    end,
    scalarStart,
    scalarEnd,
    paragraph,
    text: scalars.slice(scalarStart, scalarEnd).join(""),
    charShapeId: run.charShapeId,
    ...(runs.length>1 ? {shapes} : {}),
    properties: {
      ...(memo?{memo}:{}),
      ...(runs.length>1 ? {runs:summaries} : {}),
      character: copy(a.charProps(start)),
      paragraph: copy(a.paraProps(start)),
    },
    nativeOwner,
    semanticControl,
  };
}

/** Continuous text in one native body/cell owner. Paragraph boundaries are
 * immutable: each replacement line maps to one sealed paragraph. No text search,
 * cross-cell addressing or implicit formatting reconstruction is permitted. */
function inspect(a: RhwpAdapter, selection: Selection, mixed = false): CapturedRange {
  editable(a);
  need(selection.kind !== "caret", "NO_SELECTION");
  need(selection.kind === "text", "UNSUPPORTED_RANGE");
  need(
    sameContainer(selection.anchor, selection.focus),
    "UNSUPPORTED_RANGE",
    "MULTIPLE_OWNERS",
  );
  const [start, end] = ordered(selection.anchor, selection.focus);
  if (paraIndex(start) === paraIndex(end))
    return inspectParagraph(a, selection, mixed);
  need(paraIndex(end) - paraIndex(start) < 64, "CONTENT_LIMIT_EXCEEDED");
  const segments: Range[] = [];
  for (let n = paraIndex(start); n <= paraIndex(end); n++) {
    const at = withPara(start, n);
    const from = { ...at, offset: n === paraIndex(start) ? start.offset : 0 };
    const to = {
      ...at,
      offset: n === paraIndex(end) ? end.offset : a.length(at),
    };
    // Empty boundary paragraphs require a separate native format proof.
    need(
      from.offset !== to.offset,
      "UNSUPPORTED_RANGE",
      "EMPTY_PARAGRAPH_SEGMENT",
    );
    segments.push(
      inspectParagraph(a, { kind: "text", anchor: from, focus: to }, mixed),
    );
  }
  need(!segments.some(r=>r.memo),'UNSUPPORTED_RANGE');
  const first = segments[0],
    last = segments.at(-1)!;
  const text = segments.map((p) => p.text).join("\n");
  const paragraph = segments.map((p) => p.paragraph).join("\n");
  need(
    [...text].length <= limits.selection && paragraph.length <= 200_000,
    "CONTENT_LIMIT_EXCEEDED",
  );
  // Each replacement line is applied with its own captured character style.
  return {
    ...first,
    end: copy(end),
    text,
    paragraph,
    scalarEnd:
      [...paragraph].length - ([...last.paragraph].length - last.scalarEnd),
    properties: {
      ...(first.properties as object),
      segments: segments.map((p) => p.properties),
    },
    segments,
  };
}
function replacementParts(r: CapturedRange, replacement: string) {
  need(
    typeof replacement === "string" &&
      !forbiddenRangeText.test(replacement.replaceAll("\n", "")),
    "INVALID_REPLACEMENT",
  );
  need([...replacement].length <= limits.selection, "CONTENT_LIMIT_EXCEEDED");
  const ranges = r.segments ?? [r],
    parts = replacement.split("\n");
  need(
    parts.length === ranges.length,
    "UNSUPPORTED_RANGE",
    "PARAGRAPH_COUNT_CHANGE",
  );
  return ranges.map((range, n) => ({
    range,
    replacement: parts[n],
    expected: replaced(range, parts[n]),
  }));
}

function replaced(r: Range, replacement: string) {
  need(
    typeof replacement === "string" && !forbiddenRangeText.test(replacement),
    "INVALID_REPLACEMENT",
  );
  need(
    replacement.length <= 2 * limits.selection &&
      Array.from(replacement).length <= limits.selection,
    "CONTENT_LIMIT_EXCEEDED",
  );
  const left = utf16Boundary(r.paragraph, r.scalarStart),
    right = utf16Boundary(r.paragraph, r.scalarEnd);
  const paragraph =
    r.paragraph.slice(0, left) + replacement + r.paragraph.slice(right);
  need(
    graphemeBoundaries(paragraph, left, left + replacement.length),
    "INVALID_GRAPHEME_BOUNDARY",
    "JOIN",
  );
  return paragraph;
}

// Semantic comparison by exact native owner, never by searching for the
// selected string. The normalized ordinal is used only inside semantic().
function compareMutation(
  before: any,
  after: any,
  r: Range,
  expected: string,
  newLength: number,
) {
  const p = r.start;
  const row = (value: any) =>
    p.kind === "body"
      ? value.body.find((b: any) => b.sec === p.sec && b.para === p.para)
      : value.cells.find(
          (c: any) =>
            c.sec === p.sec &&
            c.para === p.para &&
            c.control === r.semanticControl &&
            c.cell === p.cell,
        )?.paragraphs[p.cellPara];
  const old = row(before),
    current = row(after);
  need(
    old && current && old.text === r.paragraph && current.text === expected,
    "PRESERVATION_FAILED",
    "TARGET_TEXT",
  );
  need(
    (equal(
      old.chars.slice(0, r.scalarStart),
      current.chars.slice(0, r.scalarStart),
    ) &&
      equal(
        old.chars.slice(r.scalarEnd),
        current.chars.slice(r.scalarStart + newLength),
      )) ||
      (expected === "" && equal(old.chars[r.scalarStart], current.chars[0])),
    "PRESERVATION_FAILED",
    "OUTSIDE_FORMAT",
  );
  current.text = old.text;
  current.chars = old.chars;
  need(equal(before, after), "PRESERVATION_FAILED", "NON_TARGET_SEMANTICS");
}

// Only the derived previews and the one targeted section may differ in the
// produced package. Compare actual compressed member bytes, not just CRCs.
function members(bytes: Uint8Array, section: number) {
  assertSafeHwpxEntryNames(bytes);
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (
    end >= Math.max(0, bytes.length - 65557) &&
    (v.getUint32(end, true) !== 0x06054b50 ||
      end + 22 + v.getUint16(end + 20, true) !== bytes.length)
  )
    end--;
  need(
    end >= Math.max(0, bytes.length - 65557),
    "PRESERVATION_FAILED",
    "ARCHIVE",
  );
  const entries = new Map<string, Uint8Array>(),
    names = new Set<string>();
  let p = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n; n--) {
    const nameLength = v.getUint16(p + 28, true),
      extra = v.getUint16(p + 30, true),
      comment = v.getUint16(p + 32, true);
    const name = new TextDecoder("utf-8", { fatal: true }).decode(
      bytes.subarray(p + 46, p + 46 + nameLength),
    );
    need(!names.has(name), "PRESERVATION_FAILED", "DUPLICATE_MEMBER");
    names.add(name);
    if (
      ![
        `Contents/section${section}.xml`,
        "Preview/PrvText.txt",
        "Preview/PrvImage.png",
      ].includes(name)
    ) {
      const local = v.getUint32(p + 42, true),
        size = v.getUint32(p + 20, true);
      need(
        local + 30 <= p && v.getUint32(local, true) === 0x04034b50,
        "PRESERVATION_FAILED",
        "LOCAL_MEMBER",
      );
      const start =
        local +
        30 +
        v.getUint16(local + 26, true) +
        v.getUint16(local + 28, true);
      need(start + size <= p, "PRESERVATION_FAILED", "MEMBER_BOUNDS");
      entries.set(name, bytes.subarray(start, start + size));
    }
    p += 46 + nameLength + extra + comment;
  }
  return entries;
}
function exact(x: Uint8Array | undefined, y: Uint8Array) {
  return !!x && x.length === y.length && y.every((b, i) => b === x[i]);
}
function preserveMembers(
  old: Map<string, Uint8Array>,
  next: Map<string, Uint8Array>,
) {
  need(
    old.size === next.size &&
      [...old].every(([name, data]) => exact(next.get(name), data)),
    "PRESERVATION_FAILED",
    "PACKAGE_MEMBERS",
  );
}

// One owner-bound instance per live editor. No exported public SDK or host IDs;
// A owns receipts, acceptance, expiry and the approved proposal's transport.
export class AiNativeRange {
  #lifetime = 0;
  #ranges = new Map<string, SealedRange>();
  #intents = new WeakSet<Intent>();
  #existingLayouts = new WeakMap<Intent, string>();
  #travel = new WeakMap<
    Receipt,
    {
      doc: RhwpAdapter["doc"];
      v: Version;
      entry: NonNullable<Interaction["history"]["undoTop"]>;
      redo: boolean;
    }
  >();
  constructor(private readonly editor: Interaction) {}
  #current(doc: RhwpAdapter["doc"], v: Version) {
    const a = this.editor.adapter;
    need(!a.transientEdit, "COMPOSITION_IN_PROGRESS");
    need(a.doc === doc && equal(version(a), v), "STALE_DOCUMENT");
    editable(a);
  }
  #get(id: string) {
    const r = this.#ranges.get(id);
    need(r, "STALE_DOCUMENT");
    this.#current(r.doc, r.version);
    return r;
  }
  release(id: string) {
    this.#ranges.delete(id);
  }
  clear() {
    this.#lifetime++;
    this.#ranges.clear();
    this.#intents = new WeakSet();
    this.#existingLayouts = new WeakMap();
    this.#travel = new WeakMap();
  }
  travel(operation: Receipt, redo = false) {
    const record = this.#travel.get(operation),
      a = this.editor.adapter;
    editable(a);
    need(
      record &&
        a.doc === record.doc &&
        equal(version(a), record.v) &&
        record.redo === redo &&
        (redo ? this.editor.history.redoTop : this.editor.history.undoTop) === record.entry,
      redo ? "REDO_NOT_LATEST" : "UNDO_NOT_LATEST",
    );
    need(!documentWriters.has(a.doc), "BUSY_TRANSACTION");
    documentWriters.add(a.doc);
    try {
      this.editor.undo(redo);
      record.v = version(a);
      record.redo = !redo;
      return copy(record.v);
    } finally {
      documentWriters.delete(record.doc);
    }
  }
  // Discovered paragraphs and literal phrases use the same checks as a real selection.
  describeTarget(selection: Selection) {
    const r = inspectParagraph(this.editor.adapter, selection);
    need(!r.memo,"UNSUPPORTED_RANGE","EXPLICIT_MEMO_SELECTION_REQUIRED");
    return { text: r.text, format: r.properties };
  }
  // Only a live room with a matching paragraph witness may refresh a handle.
  // Never relocate by searching for the text or reading the current caret.
  refreshLive(rangeId:string){
    const old=this.#ranges.get(rangeId),a=this.editor.adapter;
    need(old && old.version.documentInstanceId===a.documentId,"STALE_DOCUMENT");
    const now=inspect(a,{kind:"text",anchor:old.start,focus:old.end},true);
    need(now.text===old.text && now.paragraph===old.paragraph &&
      equal(now.properties,old.properties),"STALE_DOCUMENT");
    this.#ranges.set(rangeId,{...old,...now,doc:a.doc});
  }
  #inspectSelection(target: Selection | undefined, mixed:boolean, allowMemo:boolean) {
    const a = this.editor.adapter;
    editable(a);
    // For supported text, resolve the Interaction-owned native selection
    // reference before sealing the range. No focus/DOM dependence thereafter.
    const s = this.editor.selection;
    if (!target && s.kind === "text")
      need(
        sameContainer(s.anchor, s.focus),
        "UNSUPPORTED_RANGE",
        "MULTIPLE_OWNERS",
      );
    const selection = target ?? (
      s.kind === "text" && !nested(s.focus) && !nested(s.anchor)
        ? this.editor.capture().selection
        : s);
    const range = inspect(a, selection, mixed);
    need(!range.memo || (allowMemo && !target), "UNSUPPORTED_RANGE", "EXPLICIT_MEMO_SELECTION_REQUIRED");
    return range;
  }
  // Use the same native owner, grapheme, length, control and shape checks as
  // capture. A status query must not retain a range or consume a capture slot.
  questionCell(p:Extract<Position,{kind:"cell"}>,length:number){
    const a=this.editor.adapter;
    editable(a);
    const props=a.cellProps(p);
    need(props.cellProtect===false&&!props.fieldName&&!props.editableInForm&&!props.textDirection,
      "UNSUPPORTED_RANGE","PROTECTED_OR_FORM_CELL");
    need(a.length(p)===length,"UNSUPPORTED_RANGE","CELL_CONTROL");
    if(!length)return "";
    const range=inspectParagraph(a,{kind:"text",anchor:p,focus:{...p,offset:length}},true);
    need(!range.memo,"UNSUPPORTED_RANGE","EXPLICIT_MEMO_SELECTION_REQUIRED");
    return range.text;
  }
  inspectForHost(allowMemo:boolean) {
    const r=this.#inspectSelection(undefined,true,allowMemo);
    return {source:r.text,mixed:(r.segments??[r]).some(part=>!!part.shapes&&!part.memo)};
  }
  async capture(target?: Selection, live=false, allowMemo=false, questionOnly=false, allowMixed=false) {
    const a = this.editor.adapter, doc = a.doc, lifetime = this.#lifetime;
    const range = this.#inspectSelection(target,live||questionOnly||allowMixed,allowMemo);
    if(allowMixed&&!live&&!questionOnly)need(!range.segments?.some(s=>s.shapes),'UNSUPPORTED_RANGE','MIXED_PARAGRAPHS');
    const encoder = new TextEncoder();
    const [sourceHash, formatDigest] = await Promise.all([
      sha(encoder.encode(range.text)),
      digest(range.properties),
    ]);
    need(lifetime === this.#lifetime, "STALE_DOCUMENT");
    this.#current(doc, range.version);
    for (const [id, r] of this.#ranges)
      if (!live && (r.doc !== doc || !equal(r.version, range.version)))
        this.#ranges.delete(id);
    need(this.#ranges.size < 32, "RANGE_LIMIT");
    const rangeId = crypto.randomUUID();
    const targetId = crypto.randomUUID();
    if(!questionOnly)this.#ranges.set(rangeId, {
      ...range,
      doc,
      rangeId,
      sourceHash,
      formatDigest,
      targetId,
    });
    return copy({
      rangeId,
      ...range.version,
      source: range.text,
      sourceHash,
      formatDigest,
      targetId,
      format: range.properties,
      paragraph: range.paragraph,
      start: range.scalarStart,
      end: range.scalarEnd,
    });
  }
  preview(rangeId: string, replacement: string) {
    const r = this.#get(rangeId);
    replacementParts(r, replacement);
    const preview = Object.freeze({
      rangeId,
      replacement,
      before: r.text,
      sourceHash: r.sourceHash,
      formatDigest: r.formatDigest,
      targetId: r.targetId,
      layout: "NOT_RUN" as const,
    });
    this.#intents.add(preview);
    return preview;
  }
  /** Same primitive on an isolated checked sibling. Never restore the live document
   * to make a preview. Core-normalized ordinals are used only to map to cold owner
   * candidates; inspect revalidates the cold native owner, source and formatting. */
  previewDetached(rangeId: string, replacement: string, existingHwpx = false, preserveRuns = false) {
    const r = this.#get(rangeId),
      live = this.editor.adapter;
    replacementParts(r, replacement);
    if(preserveRuns&&r.shapes&&!r.memo){
      // Require every original style transition to survive the same mapping
      // used by apply. A shorter or ambiguous replacement must be reselected.
      const runs=(shape:number[])=>shape.filter((v,i)=>i===0||v!==shape[i-1]);
      const projected=styleSources(r.text,replacement).map(i=>r.shapes![i]);
      need(equal(runs(projected),runs(r.shapes)),"UNSUPPORTED_RANGE","STYLE_BOUNDARY_LOST");
    }
    const existingLayout = existingHwpx || r.memo
      ? existingHwpxLayoutProof(live,!!r.memo)
      : undefined;
    const bytes = live.exportChecked().bytes;
    const doc = siblingDocument(live.doc, bytes);
    let editor: Interaction | undefined;
    try {
      const a = new RhwpAdapter(doc);
      if (existingLayout !== undefined) applyFontEnvironment(a, live);
      editor = new Interaction(a);
      const beforePages = a.pageCount;
      need(
        beforePages === live.pageCount,
        "PRESERVATION_FAILED",
        "DETACHED_SOURCE_LAYOUT",
      );
      if (existingLayout !== undefined)
        verifyExistingHwpxLayout(a, existingLayout, !!r.memo);
      let start = r.start,
        end = r.end;
      if (start.kind === "cell") {
        const control = rootTableControls(
          a.readModel("getCursorModel").lists,
          start,
        )[r.semanticControl!];
        need(Number.isSafeInteger(control), "TARGET_CONFLICT", "DETACHED_CELL");
        start = { ...start, control };
        end = { ...end, control } as Position;
      }
      editor.retarget({ kind: "text", anchor: start, focus: end });
      const cold = inspect(a, editor.capture().selection, !!r.shapes || !!r.segments?.some(s=>s.shapes));
      need(
        equal(cold.memo,r.memo) && cold.text === r.text &&
          cold.paragraph === r.paragraph &&
          equal(
            effectiveProperties(cold.properties),
            effectiveProperties(r.properties),
          ),
        "TARGET_CONFLICT",
        "DETACHED_SOURCE",
      );
      const probe = new AiNativeRange(editor);
      const id = crypto.randomUUID();
      probe.#ranges.set(id, {
        ...cold,
        rangeId: id,
        sourceHash: r.sourceHash,
        formatDigest: r.formatDigest,
        targetId: r.targetId,
        doc,
      });
      probe.apply(probe.preview(id, replacement));
      if (existingLayout === undefined) assertMarkdownSafety(a);
      else verifyExistingHwpxLayout(a, existingLayout, !!r.memo);
      const layout = Object.freeze({
        beforePages,
        afterPages: a.pageCount,
        overflow: false,
      });
      this.#current(r.doc, r.version);
      const preview = Object.freeze({
        rangeId,
        replacement,
        before: r.text,
        sourceHash: r.sourceHash,
        formatDigest: r.formatDigest,
        targetId: r.targetId,
        layout,
      });
      this.#intents.add(preview);
      if (existingLayout !== undefined)
        this.#existingLayouts.set(preview, existingLayout);
      return preview;
    } finally {
      try {
        editor?.history.clear();
      } finally {
        doc.free();
      }
    }
  }
  apply(intent: Intent): Receipt {
    need(this.#intents.has(intent), "INVALID_PROPOSAL");
    const r = this.#get(intent.rangeId),
      a = this.editor.adapter,
      doc = a.doc;
    const current = inspect(a, { kind: "text", anchor: r.start, focus: r.end }, !!r.shapes || !!r.segments?.some(s=>s.shapes));
    const {
      doc: _doc,
      rangeId: _id,
      sourceHash: _hash,
      formatDigest: _formatDigest,
      targetId: _targetId,
      ...baseline
    } = r;
    need(equal(current, baseline), "TARGET_CONFLICT");
    const parts = replacementParts(r, intent.replacement);
    const receipt = (committed: boolean, end: Position): Receipt => ({
      committed,
      before: r.version,
      after: version(a),
      target: copy({ start: r.start, end }),
      historyEntries: committed ? 1 : 0,
    });
    if (intent.replacement === r.text) {
      this.#intents.delete(intent);
      return receipt(false, r.end);
    }
    need(!documentWriters.has(doc), "BUSY_TRANSACTION");
    documentWriters.add(doc);
    try {
      const existingLayout = this.#existingLayouts.get(intent);
      if (existingLayout !== undefined)
        verifyExistingHwpxLayout(a, existingLayout, !!r.memo);
      const pre = a.exportChecked(),
        original = members(pre.bytes, r.start.sec),
        before = a.semantic();
      const originalCellFrames =
        r.start.kind === "cell" ? a.cells(r.start) : undefined;
      const selection = this.editor.selection,
        history = this.editor.history, currentHistory = history.checkpoint();
      const saved = a.savedRevision;
      this.#current(doc, r.version);
      let attempted = false;
      let next: Selection;
      try {
        next = this.editor.history.transact(
          "ai-native-range",
          selection,
          () => {
            attempted = true;
            let end = r.end;
            for (const { range: segment, replacement, expected } of parts) {
              const r = segment,
                size = [...replacement].length;
              const beforeStep = a.semantic();
              if(r.memo){
                replaceMemoBody(a,r.memo,replacement);
                end={...r.start,offset:r.start.offset+size};
              }else{
                a.remove(r.start, r.end);
                end = size ? a.insert(r.start, replacement) : r.start;
              }
              need(
                end.offset === r.start.offset + size,
                "PRESERVATION_FAILED",
                "ENDPOINT",
              );
              if (size) {
                const p = r.start;
                const projected=r.shapes?
                  (r.memo ? memoStyles(r.text,replacement,r.shapes) : styleSources(r.text,replacement).map(i=>r.shapes![i])):
                  Array<number>(size).fill(r.charShapeId);
                projectReplacementStyle(a,p,r.scalarStart,projected,need);
              }
              compareMutation(beforeStep, a.semantic(), r, expected, size);
            }
            if (r.start.kind === "cell")
              need(
                equal(originalCellFrames, a.cells(r.start)) ||
                  !!r.memo && originalCellFrames!==undefined &&
                  a.readModel("getTableProperties",r.start.sec,r.start.para,r.start.control).treatAsChar===true &&
                  stableMemoGrid(originalCellFrames,a.cells(r.start),r.start.cell),
                "PRESERVATION_FAILED",
                "CELL_FRAMES",
              );
            for (const part of parts)
              verifyLayout(a, part.range.start, part.expected);
            if (existingLayout !== undefined)
              verifyExistingHwpxLayout(a, existingLayout, !!r.memo);
            preserveMembers(
              original,
              members(a.exportChecked().bytes, r.start.sec),
            );
            a.validate(end);
            return { kind: "caret", focus: end };
          },
        );
      } catch (error) {
        if (attempted) {
          let restored = false;
          try {
            restored =
              a.doc === doc &&
              equal(version(a), r.version) &&
              a.savedRevision === saved &&
              equal(this.editor.selection, selection) &&
              this.editor.history === history && currentHistory() &&
              equal(a.semantic(), before) &&
              exact(a.exportChecked().bytes, pre.bytes);
          } catch {
            /* unverified rollback must not remain writable */
          }
          if (!restored) {
            recovery.add(doc);
            a.scope = "readonly";
            a.documentLocked = true;
            throw new AiNativeError("RECOVERY_REQUIRED");
          }
        }
        throw error;
      }
      // History has committed. No export/validation/async call belongs here.
      this.editor.finishSelection(next);
      this.editor.refreshFontGeometry();
      this.#ranges.delete(r.rangeId);
      this.#intents.delete(intent);
      const result = receipt(true, next.focus);
      this.#travel.set(result, {
        doc,
        v: version(a),
        entry: this.editor.history.undoTop!,
        redo: false,
      });
      return result;
    } finally {
      documentWriters.delete(doc);
    }
  }
}

function verifyExistingHwpxLayout(a: RhwpAdapter, proof: string, memo: boolean) {
  need(
    existingHwpxLayoutProof(a,memo) === proof,
    "PRESERVATION_FAILED",
    "DECORATION_LAYOUT",
  );
}

// Native layout is allowed to repaginate. Check actual run ownership/coverage
// and containment; this is not a painted-ink or installed-Hancom claim.
// Only the row containing the memo may reflow. The rest of an inline
// single-page grid must translate as a unit. The native cell-box API rounds
// each coordinate to 0.1 px. Compare edge differences in the same units.
// Exact containment of actual runs and the full page are checked separately.
function stableMemoGrid(before: CellBox[], after: CellBox[], cell: number){
  const root=before.find(b=>b.cellIdx===cell);
  if(!root||root.rowSpan!==1||before.length!==after.length||
     new Set(before.map(b=>b.cellIdx)).size!==before.length)return false;
  const units=(v:number)=>Math.round(v*10);
  const next=after.find(b=>b.cellIdx===cell);
  if(!next)return false;
  const delta=units(next.h)-units(root.h);
  return before.every((b,i)=>{
    const n=after[i];
    if(b.pageIndex!==root.pageIndex||n.h<=0||n.w<=0||
       !equal({...b,h:n.h,y:n.y},n))return false;
    const dy=units(n.y)-units(b.y), dh=units(n.h)-units(b.h);
    if(b.row>root.row)return !dh&&Math.abs(dy-delta)<=1;
    if(b.row+b.rowSpan<=root.row)return !dh&&!dy;
    return !dy&&Math.abs(dh-delta)<=1;
  });
}

function verifyLayout(a: RhwpAdapter, p: Position, text: string) {
  const cover = new Set<number>(),
    chars = Array.from(text);
  const boxes =
    p.kind === "cell" ? a.cells(p).filter((b) => b.cellIdx === p.cell) : [];
  const hasCell = p.kind === "cell";
  for (let page = 0; page < a.pageCount; page++) {
    const info = a.readLayout("getPageInfo", page);
    const runs = a.runs(page);
    const exact = hasCell ? undefined : bodyRunGeometry(a, page, runs);
    for (const run of runs) {
      if (!run.text || run.secIdx !== p.sec) continue;
      const matches =
        p.kind === "body"
          ? run.parentParaIdx === undefined && run.paraIdx === p.para
          : run.parentParaIdx === p.para &&
            run.controlIdx === p.control &&
            run.cellIdx === p.cell &&
            run.cellParaIdx === p.cellPara &&
            (run.cellPath?.length ?? 1) === 1;
      if (!matches) continue;
      need(
        exact ? exact.has(run) : (run.x >= info.bodyLeft &&
          run.x + run.w <= info.bodyRight &&
          run.y >= info.headerArea.y + info.headerArea.height &&
          run.y + run.h <= info.footerArea.y),
        "PRESERVATION_FAILED",
        "BODY_CONTAINMENT",
      );
      if (hasCell)
        need(
          boxes.some(
            (b) =>
              b.pageIndex === page &&
              run.x >= b.x &&
              run.x + run.w <= b.x + b.w &&
              run.y >= b.y &&
              run.y + run.h <= b.y + b.h,
          ),
          "PRESERVATION_FAILED",
          "CELL_CONTAINMENT",
        );
      for (const [i, c] of Array.from(run.text).entries()) {
        const index = run.charStart + i;
        need(
          chars[index] === c && !cover.has(index),
          "PRESERVATION_FAILED",
          "RUN_COVERAGE",
        );
        cover.add(index);
      }
    }
  }
  need(
    chars.every((c, i) => cover.has(i) || c === " "),
    "PRESERVATION_FAILED",
    "MISSING_RUN",
  );
}
export async function checkedAiHwpx(a: RhwpAdapter) {
  need(!recovery.has(a.doc), "RECOVERY_REQUIRED");
  need(!a.transientEdit, "COMPOSITION_IN_PROGRESS");
  const doc = a.doc,
    v = version(a),
    out = a.exportChecked();
  assertSafeHwpxEntryNames(out.bytes);
  need(out.bytes.byteLength <= limits.fileBytes, "CONTENT_LIMIT_EXCEEDED");
  const checksum = await sha(Uint8Array.from(out.bytes));
  // Bytes remain a revision-bound artifact even when editing happens while
  // hashing; do not call them current, save to a host, or mark saved here.
  return {
    bytes: out.bytes,
    ...v,
    exportRevision: v.mutationRevision,
    checksum,
    current: a.doc === doc && equal(v, version(a)) && !a.transientEdit,
  };
}
