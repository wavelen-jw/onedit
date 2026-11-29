import type { Interaction } from "./interaction.js";
import { sameContainer } from "./model.js";
import { clipboardMarkdown } from "./clipboard-markdown.js";
import { readClipboard, readNativePaste, type ClipboardRead, type NativePastePayload } from "./clipboard-transport.js";
import { hancomFragmentRequested, readHancomQaHwpx } from "./hancom-native-qa.js";
import { encodeHancomNativeRange } from "./clipboard.js";
import { restoreHancomNativeLink, prepareHancomLinkedHwpx } from "./hancom-linked-hwpx.js";
import { inspectPreparedHancomPaste } from "./hancom-paste-adoption.js";
import { siblingDocument, wasCreatedBlank } from "./core-runtime.js";
import { hasClipboardMarker } from "./clipboard-envelope.js";
import { PasteFormatUnavailable } from "./paste-format-fallback.js";
import { prepareHancomMixedHwpx } from "./hancom-mixed-hwpx.js";

export function clipboardMarkdownPlan(data: ClipboardRead, plain: boolean) {
  if (plain || data.structured || data.image || data.mixedPicture || hasClipboardMarker(data.html)) return;
  if (data.markdown || !data.html || htmlCarriesRawMarkdown(data.html, data.text))
    return clipboardMarkdown(data.text, data.markdown);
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
  const wrappers = new Set(["DIV", "SPAN", "PRE", "CODE", "BR"]);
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
  return normalize(root.textContent ?? "") === normalize(text);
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
  if (dest.kind === "cells" && editor.cells(dest).length > 1 && !fragment)
    throw Error("확인된 한/글 셀 범위가 필요합니다.");
  const linked = !fragment && qaNative?.sourceFormat === "hwpx" && native
    ? await restoreHancomNativeLink(qaNative.bytes, native.html, native.text) : undefined;
  const qaBytes = fragment ? undefined : linked?.bytes ?? qaNative?.bytes;
  let data: ClipboardRead | undefined;
  let refused: PasteFormatUnavailable | undefined;
  try {
    data = (fragment || qaBytes) && native ? { html: native.html, text: native.text, structured: fragment } :
      native ? await readNativePaste(native) : await readClipboard(plain);
  } catch (error) {
    if (!(error instanceof PasteFormatUnavailable)) throw error;
    refused = error;
  }
  const plan = async (data: ClipboardRead, markdown: ReturnType<typeof clipboardMarkdownPlan>) => {
    const whole = !qaBytes && !plain && !data.structured && !data.mixedPicture && !markdown && blankTarget
      ? await prepareHancomLinkedHwpx(data.html, data.text, () => siblingDocument(document)).catch(() => {
          throw new PasteFormatUnavailable("한/글 링크 포함 붙여넣기를 확인하지 못했습니다.");
        })
      : undefined;
    const bodyTarget = dest.focus.kind === "body" &&
      (dest.kind === "caret" || dest.kind === "text" && sameContainer(dest.anchor, dest.focus));
    const mixed = !qaBytes && !plain && !data.structured && bodyTarget && native?.trusted
      ? prepareHancomMixedHwpx(data, () => siblingDocument(document))
      : undefined;
    const mixedRange = mixed && !blankTarget ? encodeHancomNativeRange(adapter, mixed) : undefined;
    const bytes = qaBytes ?? whole?.bytes ?? (blankTarget ? mixed : undefined);
    const prepared = bytes && await inspectPreparedHancomPaste(bytes,
      linked?.expected ?? whole?.expected, !!qaBytes);
    return { prepared, fragment, mixedRange };
  };
  return { data, refused, plan };
}
