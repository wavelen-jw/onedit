import { symbolPaste } from "./clipboard-symbols.js";
import type { Interaction } from "./interaction.js";
import { sameContainer } from "./model.js";
import { hasMarkdownSyntax, parseClipboardInput, type ClipboardInput } from "./clipboard-analysis.js";
import { inspect } from "./inspection.js";
import { OpenWork } from "./open-work.js";
import { parseClipboardFragment } from "./clipboard-fragment.js";
import { markdownLimits } from "./markdown-import.js";
import { readClipboard, readNativePaste, type ClipboardRead, type NativePastePayload } from "./clipboard-transport.js";
import { hancomFragmentRequested, readHancomQaHwpx } from "./hancom-native-qa.js";
import { encodeHancomNativeRange } from "./clipboard.js";
import { restoreHancomNativeLink, prepareHancomLinkedHwpx } from "./hancom-linked-hwpx.js";
import { inspectPreparedHancomPaste } from "./hancom-paste-adoption.js";
import { siblingDocument, wasCreatedBlank } from "./core-runtime.js";
import { hasClipboardMarker } from "./clipboard-envelope.js";
import { PasteFormatUnavailable } from "./paste-format-fallback.js";
import { prepareHancomMixedHwpx } from "./hancom-mixed-hwpx.js";
import { prepareHancomPictureDocument } from "./hancom-picture-document.js";
import { hasHancomClipboardMetadata } from "./external-text-format.js";

function carriesNativePaste(data: ClipboardRead) {
  return data.structured || data.image || data.mixedPicture || hasClipboardMarker(data.html);
}

function markdownInput(data: ClipboardRead, plain: boolean): ClipboardInput|undefined {
  if (plain || carriesNativePaste(data)) return;
  if (data.markdown || !data.html) return {text:data.text, explicit:data.markdown};
  if (data.html.length > 2_000_000 || data.text.length > markdownLimits.characters ||
      hasHancomClipboardMetadata(data.html)) return;
  const probe = data.text.replace(/^\uFEFF/u, "").replace(/\r\n?/g, "\n");
  if (probe && !hasMarkdownSyntax(probe)) return;
  const source = literalMarkdownHtml(data.html, data.text);
  if (source !== undefined) return {text:source,symbols:!/<(?:pre|code)\b/i.test(data.html)};
  // A response copy can offer literal Markdown as plain text and its
  // formatted equivalent as HTML. Compare structure before choosing Markdown.
  if (probe) return {text:data.text,probe};
}

function matching(data:ClipboardRead,input:ClipboardInput,result:Partial<ReturnType<typeof parseClipboardInput>>) {
  if (input.probe) {
    const rendered=canonicalMarkdownHtml(data.html!);
    if (!rendered || !result.html || rendered!==canonicalMarkdownHtml(result.html)) return;
  }
  return result.plan;
}

export function clipboardMarkdownPlan(data: ClipboardRead, plain: boolean) {
  const input=markdownInput(data,plain);
  if (!input) return;
  try { return matching(data,input,parseClipboardInput(input)); }
  catch(error) { if (!input.probe) throw error; }
}

export async function inspectClipboardMarkdown(data:ClipboardRead,plain:boolean,fallback=false) {
  const input=fallback?fallbackInput(data):markdownInput(data,plain);
  if (!input) return;
  if (!input.explicit && !input.probe) {
    const probe=input.text.slice(0,markdownLimits.characters).replace(/^\uFEFF/u,"").replace(/\r\n?/g,"\n");
    // Preserve the plain-text route for long copies without Markdown.
    if (!hasMarkdownSyntax(probe)) return;
  }
  try {
    if ((input.explicit || input.text).length>markdownLimits.characters)
      throw Error("Markdown 입력 한도 초과");
    const payload=input.explicit ? {text:"",explicit:input.explicit} : input;
    const result=await inspect({kind:"clipboard",input:payload},new OpenWork(()=>true,undefined,15000));
    const plan=matching(data,input,result);
    return fallback ? singleLine(plan) : plan;
  } catch (error) {
    if (input.probe || fallback) return;
    throw new PasteFormatUnavailable(error instanceof Error?error.message:"마크다운 분석 실패",input.explicit||input.text);
  }
}

// A selected code line may carry an app's browser styling even when the HTML
// importer refuses it. Only recover a matching literal Markdown line.
function fallbackInput(data: ClipboardRead): ClipboardInput|undefined {
  if (!data.html || !data.text || carriesNativePaste(data) ||
      data.html.length > 2_000_000 || data.text.length > markdownLimits.characters ||
      /[\r\n]/u.test(data.text.trimEnd()) || !hasMarkdownSyntax(data.text.replace(/^\uFEFF/u, "")) ||
      hasHancomClipboardMetadata(data.html) || !literalMarkdownHtml(data.html, data.text, true)) return;
  return {text:data.text,symbols:!/<(?:pre|code)\b/i.test(data.html)};
}

function singleLine(plan:ReturnType<typeof clipboardMarkdownPlan>) {
  const first = plan?.blocks[0];
  if (plan?.blocks.length === 1 && first?.kind === "paragraph" && (
      first.role === "heading" || first.role === "body" &&
      first.runs.some(run => run.bold || run.italic || run.strikethrough || run.code))) return plan;
}

export function clipboardMarkdownFallback(data: ClipboardRead) {
  const input=fallbackInput(data);
  if (!input) return;
  try {
    return singleLine(parseClipboardInput(input).plan);
  } catch (e) {
    if (!(e instanceof PasteFormatUnavailable)) throw e;
  }
}

// Compare inert trees without copying source markup into the editor.
// Keep semantic elements, emphasis, table boundaries and inline whitespace.
function canonicalMarkdownHtml(html: string): string | undefined {
  const fragment = parseClipboardFragment(html);
  const tags = new Set("p h1 h2 h3 h4 h5 h6 strong b em i del s pre code br ol ul li blockquote table thead tbody tr th td hr div span section".split(" "));
  const aliases: Record<string,string> = { b: "strong", i: "em", s: "del" };
  const tokens: string[] = [];
  let nodes = 0;
  // A single paragraph followed only by nested lists is a tight list item's
  // label. Keep paragraph boundaries for items containing further prose.
  function itemLabelChild(parent: Element): Element | undefined {
    let label: Element | undefined;
    for (const child of parent.childNodes) {
      if (child.nodeType === Node.COMMENT_NODE ||
          child.nodeType === Node.TEXT_NODE && /^[\t\n\r ]*$/.test(child.textContent ?? "")) continue;
      if (!(child instanceof Element)) return;
      if (!label && /^(P|DIV)$/.test(child.tagName)) label = child;
      else if (!label || !/^(UL|OL)$/.test(child.tagName)) return;
    }
    return label;
  }
  function visit(node: Node, depth: number, inline: boolean, itemLabel = false): boolean {
    if (++nodes > 40000 || depth > 48) return false;
    if (node.nodeType === Node.COMMENT_NODE) return true;
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent ?? "";
      if (inline || text.trim()) tokens.push(text.replace(/&/g, "&amp;").replace(/</g, "&lt;"));
      return true;
    }
    if (!(node instanceof Element)) return false;
    const tag = aliases[node.localName] ?? node.localName;
    if (!tags.has(tag) || Array.from(node.attributes).some(a =>
      !/^data-(?:start|end)$/.test(a.name) && !(tag === "section" && a.name === "dir" && a.value === "auto"))) return false;
    // Both table serializations retain row order and distinguish th from td.
    // A sole paragraph in a cell contributes the same inline content.
    const cell = node.parentElement;
    const cellParagraph = tag === "p" && !!cell && /^(TD|TH)$/.test(cell.tagName) &&
      Array.from(cell.childNodes).every(child => child === node || child.nodeType === Node.COMMENT_NODE ||
        child.nodeType === Node.TEXT_NODE && !child.textContent?.trim());
    const wrapper = ["div", "span", "section", "thead", "tbody"].includes(tag) || cellParagraph ||
      tag === "p" && itemLabel;
    if (!wrapper) tokens.push("<" + tag + ">");
    const keepSpace = !/^(ol|ul)$/.test(tag) && (inline || /^(?:p|h[1-6]|li|pre|code|th|td|strong|em|del)$/.test(tag));
    const label = tag === "li" || tag === "div" && itemLabel ? itemLabelChild(node) : undefined;
    for (const child of node.childNodes) {
      // Pretty-printed nested lists can leave a newline after their closing tag.
      if (tag === "li" && child.nodeType === Node.TEXT_NODE && /^[\t\n\r ]*$/.test(child.textContent ?? "") &&
          child.previousSibling instanceof Element && /^(OL|UL)$/.test(child.previousSibling.tagName)) continue;
      if (!visit(child, depth + 1, keepSpace, child === label)) return false;
    }
    if (!wrapper) tokens.push("</" + tag + ">");
    return true;
  }
  for (const child of fragment.childNodes) if (!visit(child, 0, false)) return;
  return tokens.join("");
}

// Literal Markdown can be copied with typographic styling, e.g. from a
// highlighted source view. Only accept wrappers that preserve its text.
function literalMarkdownHtml(html: string, text: string, fallback = false): string | undefined {
  const starts = [...html.matchAll(/<!--StartFragment-->/gi)];
  const ends = [...html.matchAll(/<!--EndFragment-->/gi)];
  if (starts.length || ends.length) {
    if (starts.length !== 1 || ends.length !== 1 || starts[0].index >= ends[0].index) return;
    html = html.slice(starts[0].index + starts[0][0].length, ends[0].index);
  }
  const root = parseClipboardFragment(html, text);
  const elements = root.querySelectorAll<HTMLElement>("*");
  if (elements.length > 40_000) return;
  const markdownLanguage = /^(?:markdown|gfm|md)$/i;
  const codeLanguage = (element: HTMLElement) =>
    element.getAttribute("data-language") || element.getAttribute("data-lang") ||
    (/^(PRE|CODE)$/.test(element.tagName)
      ? [...element.classList].find(name => /^(?:language|lang)-/i.test(name))?.replace(/^(?:language|lang)-/i, "")
      : undefined);
  const styledSource = fallback || [...elements].some(element => markdownLanguage.test(codeLanguage(element) ?? ""));
  for (const element of elements) {
    if (element.tagName === "META" && element.attributes.length === 1 &&
        element.getAttribute("charset")?.toLowerCase() === "utf-8") {
      element.remove();
      continue;
    }
    const language = codeLanguage(element);
    if (language && !markdownLanguage.test(language)) return;
    if (!(styledSource ? /^(DIV|P|SPAN|PRE|CODE|BR|SECTION|SAMP)$/ : /^(DIV|P|SPAN|PRE|CODE|BR)$/).test(element.tagName) ||
        Array.from(element.attributes).some(attr => !/^(class|style|data-start|data-end)$/.test(attr.name) &&
          !(attr.name === "dir" && /^(?:ltr|auto)$/.test(attr.value)) &&
          !(attr.name === "data-d-component" && attr.value === "text" && element.tagName === "P") &&
          !(attr.name === "data-d-inline" && attr.value === "" && element.tagName === "SPAN") &&
          !(attr.name === "data-highlighted" && attr.value === "yes" && element.tagName === "CODE") &&
          !(styledSource && /^(?:id|data-[\w-]+|spellcheck|tabindex)$/.test(attr.name)))) return;
    const style = element.style;
    if (styledSource && (style.display === "none" || /^(?:hidden|collapse)$/.test(style.visibility) ||
        style.getPropertyValue("content-visibility") === "hidden" ||
        style.opacity !== "" && Number(style.opacity) === 0 ||
        style.textTransform && style.textTransform !== "none" ||
        style.cssFloat && style.cssFloat !== "none")) return;
    // Chromium adds these defaults to the span around a single selected line.
    // The explicit defaults preserve the line's content and inline boundary.
    if (!styledSource && Array.from(style).some(property =>
      !/^(?:font(?:-[a-z-]+)?|color|background-color|line-height|letter-spacing|word-spacing|orphans|widows|tab-size|white-space(?:-collapse)?|text-wrap(?:-mode|-style)?|text-align|text-indent|text-decoration(?:-[a-z-]+)?|word-break|overflow-wrap|-webkit-text-stroke-(?:color|width))$/.test(property) &&
      !(property === "text-transform" && style.textTransform === "none") &&
      !(property === "display" && element.tagName === "SPAN" && style.display === "inline") &&
      !(property === "vertical-align" && style.verticalAlign === "baseline") &&
      !(/^margin(?:-top|-right|-bottom|-left)?$/.test(property) && /^0(?:px|em|rem|%)?$/.test(style.getPropertyValue(property))) &&
      !(property === "float" && style.cssFloat === "none"))) return;
    if (element.tagName === "BR") {
      const parent = element.parentElement;
      // Chrome uses a sole BR as the placeholder of an empty clipboard line.
      if (parent?.matches("div,p") && parent.childNodes.length === 1) element.remove();
      else element.replaceWith("\n");
    }
  }
  // The clipboard's block wrapper can append terminal line breaks to plain
  // text. Keep indentation and all lines within the actual Markdown source.
  const normalize = (value: string) => value.replace(/^\uFEFF/u, "").replace(/\r\n?/g, "\n").replace(/\n+$/u, "");
  // Chrome's HTML can preserve nonbreaking spaces that its plain flavor
  // represents as ordinary spaces. Compare without changing the pasted text.
  const comparable = (value: string) => normalize(value).replace(/\u00a0/g, " ");
  const expected = comparable(text);
  if (text && comparable(root.textContent ?? "") === expected) return text;
  // Browsers can serialize lines as sibling blocks. Keep those boundaries
  // when extracting HTML-only source or matching against the plain flavor.
  for (const block of root.querySelectorAll("div, p, pre")) block.append("\n");
  const rebuilt = normalize(root.textContent ?? "");
  if (text) return comparable(rebuilt) === expected ? text : undefined;
  if (rebuilt.length <= markdownLimits.characters && hasMarkdownSyntax(rebuilt)) return rebuilt;
}

type PasteContext = {
  editor: Interaction;
  dest: ReturnType<Interaction["capture"]>["selection"];
  plain: boolean;
  blankTarget: boolean;
  native?: NativePastePayload;
  assertCurrent: () => void;
};

// Keep the one OS read and its verified source together. A later format or
// placement choice must never re-read a clipboard which may already differ.
export async function prepareClipboardPaste(
  editor: Interaction,
  captured: ReturnType<Interaction["capture"]>,
  plain: boolean,
  native: NativePastePayload | undefined,
  assertCurrent: () => void,
) {
  const document = editor.adapter.doc, dest = captured.selection;
  const blankTarget = dest.kind === "caret" && dest.focus.kind === "body" &&
    dest.focus.sec === 0 && dest.focus.para === 0 && dest.focus.offset === 0 &&
    editor.history.undoDepth === 0 && editor.history.redoDepth === 0 &&
    captured.revision === 0 && wasCreatedBlank(document) && document.isEmptyDocument();
  const context = { editor, dest, plain, blankTarget, native, assertCurrent };
  const source = await readPasteSource(context);
  assertCurrent();
  return {
    data: source.data,
    refused: source.refused,
    plan(markdown: ReturnType<typeof clipboardMarkdownPlan>) {
      assertCurrent();
      if (!source.data) throw source.refused ?? Error("붙여넣을 내용이 없습니다.");
      return planClipboardPaste(context, source, source.data, markdown);
    },
  };
}

async function readPasteSource({editor, dest, plain, blankTarget, native, assertCurrent}: PasteContext) {
  const adapter = editor.adapter, document = adapter.doc;
  const nativeExternal = !plain && native && !native.structured && !hasClipboardMarker(native.html);
  const nativeFragment = nativeExternal && hancomFragmentRequested();
  const qaNative = nativeExternal && (blankTarget || nativeFragment) ? await readHancomQaHwpx(native) : undefined;
  if (qaNative && nativeFragment &&
      ((dest.kind !== "caret" && dest.kind !== "text" && dest.kind !== "cells") ||
       (dest.kind === "text" && !sameContainer(dest.anchor, dest.focus))))
    throw Error("한/글 조각은 같은 본문 구역 또는 같은 셀의 커서나 텍스트 범위에 붙여넣으세요.");
  assertCurrent();

  const fragment = qaNative && nativeFragment ? encodeHancomNativeRange(adapter, qaNative.bytes) : undefined;
  const linked = !fragment && qaNative?.sourceFormat === "hwpx" && native
    ? await restoreHancomNativeLink(qaNative.bytes, native.html, native.text) : undefined;
  if (qaNative) assertCurrent();
  const qaBytes = fragment ? undefined : linked?.bytes ?? qaNative?.bytes;
  let data: ClipboardRead | undefined;
  let refused: PasteFormatUnavailable | undefined;
  let pictureDocument: Awaited<ReturnType<typeof prepareHancomPictureDocument>>;
  try {
    if (nativeExternal && !qaBytes && !fragment && blankTarget && native.trusted &&
        !native.advertisedFiles && !native.files.length) {
      try {
        pictureDocument = await prepareHancomPictureDocument(native.html, native.text, bytes => {
          assertCurrent();
          return siblingDocument(document, bytes);
        });
      } catch {
        assertCurrent();
        throw new PasteFormatUnavailable("한/글 표·그림의 위치 또는 내장 원본을 확인하지 못했습니다.", native.text);
      }
    }
    data = (fragment || qaBytes || pictureDocument) && native ? { html: native.html, text: native.text, structured: fragment } :
      native ? await readNativePaste(native, plain) : await readClipboard(plain);
  } catch (error) {
    if (!(error instanceof PasteFormatUnavailable)) throw error;
    refused = error;
  }
  return { data, refused, linked, qaBytes, fragment, pictureDocument };
}

async function planClipboardPaste(
  { editor, dest, plain, blankTarget, native, assertCurrent }: PasteContext,
  { linked, qaBytes, fragment, pictureDocument }: Awaited<ReturnType<typeof readPasteSource>>,
  data: ClipboardRead,
  markdown: ReturnType<typeof clipboardMarkdownPlan>,
) {
  const adapter = editor.adapter, document = adapter.doc;

  const external = !pictureDocument && !qaBytes && !plain && !data.structured && !hasClipboardMarker(data.html);
  if (external && !markdown) data = symbolPaste(data);
  let whole: Awaited<ReturnType<typeof prepareHancomLinkedHwpx>>;
  if (external && !data.mixedPicture && !markdown && blankTarget) {
    try {
      whole = await prepareHancomLinkedHwpx(data.html, data.text, () => siblingDocument(document));
    } catch {
      assertCurrent();
      throw new PasteFormatUnavailable("한/글 링크 포함 붙여넣기를 확인하지 못했습니다.");
    }
    assertCurrent();
  }
  const bodyTarget = dest.focus.kind === "body" &&
    (dest.kind === "caret" || dest.kind === "text" && sameContainer(dest.anchor, dest.focus));
  // Menu paste reads the system clipboard through readClipboard above.
  // For event paste only a trusted browser event has equivalent provenance.
  const cellTarget = dest.focus.kind === "cell" &&
    (dest.kind === "caret" || dest.kind === "cells" || dest.kind === "table") && !data.mixedPicture;
  const mixed = external && (bodyTarget || cellTarget) && (!native || native.trusted)
    ? prepareHancomMixedHwpx(data, () => siblingDocument(document), cellTarget)
    : undefined;
  // A table selection contributes a body fragment, even in a blank
  // document. Section settings belong to the receiving document.
  const adoptMixed = blankTarget && !!data.mixedPicture;
  const mixedRange = mixed && !adoptMixed ? encodeHancomNativeRange(adapter, mixed) : undefined;
  // A multi-cell target needs a grid even before the placement dialog.
  // Reuse that exact parse when constructing the paste command.
  const needsGrid = dest.kind === "cells" && editor.cells(dest).length > 1 && !fragment && !mixedRange;
  const checkedGrid = needsGrid ? editor.clipboard.tableGridWire(data.html, data.structured) : undefined;
  if (needsGrid && !checkedGrid)
    throw Error("여러 셀에는 복사한 표나 셀 블록을 붙여넣으세요.");
  const bytes = qaBytes ?? pictureDocument?.bytes ?? whole?.bytes ?? (adoptMixed ? mixed : undefined);
  const prepared = bytes && await inspectPreparedHancomPaste(bytes,
    linked?.expected ?? whole?.expected, !!qaBytes, pictureDocument?.sections);
  if (bytes) assertCurrent();
  const nestedTable = cellTarget && !!mixedRange;
  const sourceGrid = !plain && dest.focus.kind === "cell" &&
    (dest.kind === "caret" || dest.kind === "cells" || dest.kind === "table")
    ? (nestedTable ? mixedRange : checkedGrid ?? editor.clipboard.tableGridWire(data.html, data.structured))
    : undefined;
  return { data, markdown, prepared, fragment, mixedRange, nestedTable, sourceGrid };
}
