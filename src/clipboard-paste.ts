import type { Interaction } from "./interaction.js";
import { sameContainer } from "./model.js";
import { clipboardMarkdown, hasMarkdownSyntax } from "./clipboard-markdown.js";
import { markdownLimits } from "./markdown-import.js";
import { marked } from "./vendor/marked.js";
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

export function clipboardMarkdownPlan(data: ClipboardRead, plain: boolean) {
  if (plain || data.structured || data.image || data.mixedPicture || hasClipboardMarker(data.html)) return;
  if (data.markdown || !data.html || htmlCarriesRawMarkdown(data.html, data.text))
    return clipboardMarkdown(data.text, data.markdown);
  // A response copy can offer literal Markdown as plain text and its
  // formatted equivalent as HTML. Compare structure before choosing Markdown.
  if (data.text.length <= markdownLimits.characters && data.html.length <= 2_000_000 &&
      hasMarkdownSyntax(data.text)) {
    try {
      const rendered = canonicalMarkdownHtml(data.html);
      if (rendered && rendered === canonicalMarkdownHtml(marked.parse(data.text, { async: false, gfm: true })))
        return clipboardMarkdown(data.text);
    } catch {
      // Keep the normal rich HTML validation for unsupported input.
    }
  }
}

// Compare inert trees without copying source markup into the editor.
// Keep semantic elements, emphasis, table boundaries and inline whitespace.
function canonicalMarkdownHtml(html: string): string | undefined {
  const fragment = document.createElement("template");
  fragment.innerHTML = html;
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
  for (const child of fragment.content.childNodes) if (!visit(child, 0, false)) return;
  return tokens.join("");
}

// Rich HTML takes precedence unless it is only a wrapper around the same
// literal source. Inert parsing does not fetch an image or run clipboard HTML.
function htmlCarriesRawMarkdown(html: string, text: string): boolean {
  const starts = [...html.matchAll(/<!--StartFragment-->/gi)];
  const ends = [...html.matchAll(/<!--EndFragment-->/gi)];
  if (starts.length || ends.length) {
    if (starts.length !== 1 || ends.length !== 1 || starts[0].index >= ends[0].index) return false;
    html = html.slice(starts[0].index + starts[0][0].length, ends[0].index);
  }
  const inert = document.createElement("template");
  inert.innerHTML = html;
  const wrappers = new Set(["DIV", "P", "SPAN", "PRE", "CODE", "BR"]);
  const root = inert.content;
  for (const element of root.querySelectorAll("*")) {
    if (element.tagName === "META" && element.attributes.length === 1 &&
        element.getAttribute("charset")?.toLowerCase() === "utf-8") {
      element.remove();
      continue;
    }
    if (!wrappers.has(element.tagName)) return false;
    if (element.attributes.length && !(element.attributes.length === 1 &&
        /^white-space:\s*(?:pre|pre-wrap|break-spaces)\s*;?\s*$/i.test(element.getAttribute("style") ?? "")))
      return false;
    if (element.tagName === "BR") element.replaceWith("\n");
  }
  // The clipboard's block wrapper can append terminal line breaks to plain
  // text. Keep indentation and all lines within the actual Markdown source.
  const normalize = (value: string) => value.replace(/^\uFEFF/u, "").replace(/\r\n?/g, "\n").replace(/\n+$/u, "");
  const expected = normalize(text);
  if (normalize(root.textContent ?? "") === expected) return true;
  // Browsers serialize lines as sibling blocks. Only take the Markdown
  // path if their reconstructed boundaries also match the plain flavor.
  for (const block of root.querySelectorAll("div, p, pre")) block.append("\n");
  return normalize(root.textContent ?? "") === expected;
}

export async function prepareClipboardPaste(
  editor: Interaction,
  captured: ReturnType<Interaction["capture"]>,
  plain: boolean,
  native: NativePastePayload | undefined,
  assertCurrent: () => void,
) {
  const adapter = editor.adapter, document = adapter.doc, dest = captured.selection;
  const blankTarget = dest.kind === "caret" && dest.focus.kind === "body" &&
    dest.focus.sec === 0 && dest.focus.para === 0 && dest.focus.offset === 0 &&
    editor.history.undoStack.length === 0 && editor.history.redoStack.length === 0 &&
    captured.revision === 0 && wasCreatedBlank(document) && document.isEmptyDocument();
  const nativeFragment = !plain && hancomFragmentRequested();
  const qaNative = !plain && (blankTarget || nativeFragment) ? await readHancomQaHwpx(native) : undefined;
  if (qaNative && nativeFragment &&
      ((dest.kind !== "caret" && dest.kind !== "text" && dest.kind !== "cells") ||
       (dest.kind === "text" && !sameContainer(dest.anchor, dest.focus))))
    throw Error("한/글 조각은 같은 본문 구역 또는 같은 셀의 커서나 텍스트 범위에 붙여넣으세요.");
  assertCurrent();

  const fragment = qaNative && nativeFragment ? encodeHancomNativeRange(adapter, qaNative.bytes) : undefined;
  const linked = !fragment && qaNative?.sourceFormat === "hwpx" && native
    ? await restoreHancomNativeLink(qaNative.bytes, native.html, native.text) : undefined;
  const qaBytes = fragment ? undefined : linked?.bytes ?? qaNative?.bytes;
  let data: ClipboardRead | undefined;
  let refused: PasteFormatUnavailable | undefined;
  let pictureDocument: Awaited<ReturnType<typeof prepareHancomPictureDocument>>;
  try {
    if (!plain && !qaBytes && !fragment && blankTarget && native?.trusted &&
        !native.structured && !native.advertisedFiles && !native.files.length) {
      try {
        pictureDocument = await prepareHancomPictureDocument(native.html, native.text, bytes => siblingDocument(document, bytes));
      } catch {
        throw new PasteFormatUnavailable("한/글 표·그림의 위치 또는 내장 원본을 확인하지 못했습니다.", native.text);
      }
    }
    data = (fragment || qaBytes || pictureDocument) && native ? { html: native.html, text: native.text, structured: fragment } :
      native ? await readNativePaste(native) : await readClipboard(plain);
  } catch (error) {
    if (!(error instanceof PasteFormatUnavailable)) throw error;
    refused = error;
  }
  const plan = async (data: ClipboardRead, markdown: ReturnType<typeof clipboardMarkdownPlan>) => {
    if (dest.kind === "cells" && editor.cells(dest).length > 1 && !fragment &&
        !editor.clipboard.tableGridWire(data.html, data.structured))
      throw Error("여러 셀에는 복사한 표나 셀 블록을 붙여넣으세요.");
    const whole = !pictureDocument && !qaBytes && !plain && !data.structured && !data.mixedPicture && !markdown && blankTarget
      ? await prepareHancomLinkedHwpx(data.html, data.text, () => siblingDocument(document)).catch(() => {
          throw new PasteFormatUnavailable("한/글 링크 포함 붙여넣기를 확인하지 못했습니다.");
        })
      : undefined;
    const bodyTarget = dest.focus.kind === "body" &&
      (dest.kind === "caret" || dest.kind === "text" && sameContainer(dest.anchor, dest.focus));
    // Menu paste reads the system clipboard through readClipboard above.
    // For event paste only a trusted browser event has equivalent provenance.
    const cellTarget = dest.kind === "caret" && dest.focus.kind === "cell" && !data.mixedPicture;
    const mixed = !pictureDocument && !qaBytes && !plain && !data.structured && (bodyTarget || cellTarget) && (!native || native.trusted)
      ? prepareHancomMixedHwpx(data, () => siblingDocument(document), cellTarget)
      : undefined;
    // A table selection contributes a body fragment, even in a blank
    // document. Section settings belong to the receiving document.
    const adoptMixed = blankTarget && !!data.mixedPicture;
    const mixedRange = mixed && !adoptMixed ? encodeHancomNativeRange(adapter, mixed) : undefined;
    const bytes = qaBytes ?? pictureDocument?.bytes ?? whole?.bytes ?? (adoptMixed ? mixed : undefined);
    const prepared = bytes && await inspectPreparedHancomPaste(bytes,
      linked?.expected ?? whole?.expected, !!qaBytes, pictureDocument?.sections);
    return { prepared, fragment, mixedRange, nestedTable: cellTarget && !!mixedRange };
  };
  return { data, refused, plan };
}
