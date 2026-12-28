import { hasClipboardMarker } from "./clipboard-envelope.js";
import type { ClipboardRead } from "./clipboard-transport.js";
import { hasHancomClipboardMetadata } from "./external-text-format.js";
import { hasMathNotation, latexSymbols } from "./latex-symbols.js";

// Only ordinary external pastes reach this point. Retain the original flavors
// for a later explicit "paste as text" choice and for native fragment checks.
export function symbolPaste(data: ClipboardRead): ClipboardRead {
  const { text, html } = data;
  if (!hasMathNotation(text) || data.structured || data.markdown || data.image || data.mixedPicture) return data;
  if (!html) return { ...data, text: latexSymbols(text) };
  if (html.length > 2_000_000 || hasClipboardMarker(html) || hasHancomClipboardMetadata(html)) return data;

  // Match the two flavors BEFORE substitution. No HTML reserialization,
  // addresses, attributes or comments in the result can change. If the
  // mapping is ambiguous, leave the original pair to the usual HTML importer.
  const ranges: { start: number; end: number; offset: number }[] = [];
  let pos = 0, protectedDepth = 0, scanned = 0, nodes = 0;
  const entities = new Map(Object.entries({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }));
  const token = /<!--[\s\S]*?-->|<\/?[\w:-]+(?:[^<>"']|"[^"]*"|'[^']*')*>|&(?:amp|lt|gt|quot|apos|nbsp);|[^<&]+|&/gy;
  for (let m; (m = token.exec(html));) {
    if (++nodes > 40000) return data;
    scanned = token.lastIndex;
    const part = m[0];
    if (part.startsWith("<")) {
      if (/^<\/?(?:code|pre|samp|a|style|script)\b/i.test(part))
        protectedDepth += part[1] === "/" ? -1 : 1;
      if (protectedDepth < 0) return data;
      continue;
    }
    const entity = part.startsWith("&") && entities.get(part.slice(1, -1));
    const content = (entity || part).trim();
    if (!content) continue;
    while (pos < text.length && /\s/.test(text[pos])) pos++;
    if (!text.startsWith(content, pos)) return data;
    if (!protectedDepth && content.includes("$"))
      ranges.push({ start: pos, end: pos + content.length, offset: m.index + part.indexOf(content) - pos });
    pos += content.length;
  }
  if (scanned !== html.length || protectedDepth || text.slice(pos).trim() || !ranges.length) return data;
  const chunks: string[] = [];
  let cursor = 0, i = 0;
  const value = latexSymbols(text, (start, end, symbol) => {
    while (i < ranges.length && ranges[i].end <= start) i++;
    const range = ranges[i];
    if (!range || start < range.start || end > range.end) return false;
    chunks.push(html.slice(cursor, start + range.offset), symbol);
    cursor = end + range.offset;
    return true;
  });
  return cursor ? { ...data, text: value, html: chunks.join("") + html.slice(cursor) } : data;
}
