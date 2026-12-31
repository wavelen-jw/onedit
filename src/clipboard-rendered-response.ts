import { parseClipboardFragment } from "./clipboard-fragment.js";
import { htmlParagraphFamily, htmlParagraphLineSpacing } from "./html-block-format.js";

export type ResponseTableSpacing = { tableIndex: number; beforePt: number; following: string[] };

// Hancom retains the response table container's physical top margin on its
// host and the following text paragraphs. Keep physical points here; the
// paragraph formatter handles the destination's spacing unit convention.
function tableSpacing(root: DocumentFragment): ResponseTableSpacing[] {
  const result: ResponseTableSpacing[] = [];
  const tables = Array.from(root.querySelectorAll("table")).filter(t => !t.parentElement?.closest("table"));
  tables.forEach((table, tableIndex) => {
    const viewport = table.parentElement;
    const container = viewport?.parentElement;
    if (!viewport?.hasAttribute("data-d-table-viewport") ||
        !container?.matches('div[data-d-component="table"][data-d-column-sizing="auto"]') ||
        container.querySelectorAll("table").length !== 1) return;
    const margin = /^(\d+(?:\.\d+)?)(px|pt)$/.exec(container.style.marginTop);
    if (!margin) return;
    const beforePt = Number(margin[1]) * (margin[2] === "px" ? 0.75 : 1);
    if (!Number.isFinite(beforePt) || beforePt < 0 || beforePt * 200 > 2147483647) return;
    const following: string[] = [];
    for (let el = container.nextElementSibling; el?.tagName === "P"; el = el.nextElementSibling) {
      if (el.querySelector("br,table") || !el.textContent.trim()) break;
      following.push(el.textContent.replace(/[\t\r\n ]+/g, " ").trim());
    }
    result.push({ tableIndex, beforePt, following });
  });
  return result;
}

// Count the entire source before selectors or toolbar removal. An undefined
// return would send the original HTML to the next importer, so a budget
// refusal must use the editor's explicit plain-text alternative instead.
/** A browser selection can include the response toolbar and its SVG icon.
 * Extract only document elements into a new inert tree. No source attribute,
 * resource URL or toolbar markup is passed to the HTML importer. */
export function renderedResponseHtml(html: string, plain: string, spacing?: ResponseTableSpacing[]): string | undefined {
  const toolbar = html.includes("data-message-content-controls") && html.includes("data-table-copy-state");
  const components = html.includes("data-d-component");
  if (!toolbar && !components) return;
  const root = parseClipboardFragment(html, plain);
  const controls = root.querySelectorAll("[data-message-content-controls]");
  // Streaming word spans disappear when a response settles. Its semantic
  // paragraph and table components survive a subsequent selection copy.
  const componentContent = components && (
    root.querySelector('div[data-d-component="table"] [data-d-table-viewport] > table tr[data-d-component="table-row"] > :is(td,th)[data-d-component="table-cell"]') ||
    root.querySelector("span[data-d-streaming-word]") &&
      root.querySelector('[data-d-component="title"], [data-d-component="text"], [data-d-component="table"]')
  );
  if ((!componentContent && !controls.length) || (controls.length && !root.querySelector("table"))) return;
  for (const control of controls) {
    if (control.tagName !== "SPAN" || control.textContent.trim() || control.children.length !== 1 ||
        !control.firstElementChild?.matches("button[data-table-copy-state]") ||
        Array.from(control.querySelectorAll("*")).some(el => !["button","span","svg","use","path"].includes(el.localName))) return;
    control.remove();
  }
  const allowed = new Set("h1 h2 h3 h4 h5 h6 p div span strong b i em del s br table thead tbody tr td th ul ol li blockquote pre code".split(" "));
  const clean = document.createElement("template");
  function copy(node: Node, parent: Node): boolean {
    if (node.nodeType === Node.COMMENT_NODE) return true;
    if (node.nodeType === Node.TEXT_NODE) {
      parent.appendChild(document.createTextNode(node.textContent ?? ""));
      return true;
    }
    if (!(node instanceof Element) || !allowed.has(node.localName)) return false;
    const tag = node.localName;
    let dest = parent;
    if (tag !== "div" && tag !== "span") {
      const el = document.createElement(tag === "del" ? "s" : tag);
      parent.appendChild(el);
      dest = el;
      if (componentContent && node instanceof HTMLTableCellElement && node.matches('[data-d-component="table-cell"]')) {
        if (["top", "middle", "bottom"].includes(node.style.verticalAlign))
          el.setAttribute("valign", node.style.verticalAlign);
        for (const side of ["paddingTop", "paddingBottom", "paddingLeft", "paddingRight"] as const) {
          const size = node.style[side];
          if (/^\d+(?:\.\d+)?(?:px|pt)$/.test(size)) el.style[side] = size;
        }
        if (/^\d+(?:\.\d+)?(?:px|pt)$/.test(node.style.height)) el.style.height = node.style.height;
      }
      const cellParent = node.parentElement instanceof HTMLTableCellElement &&
        node.parentElement.matches('[data-d-component="table-cell"]') ? node.parentElement : undefined;
      if (componentContent && node instanceof HTMLParagraphElement && cellParent) {
        const cellLine = node.style.lineHeight;
        const effective = !cellLine || cellLine === "inherit" ? cellParent.style.lineHeight : cellLine;
        const size = /^(\d+(?:\.\d+)?)(rem|%)$/.exec(effective);
        if (size) {
          const percent = Math.round(Number(size[1]) * (size[2] === "rem" ? 100 : 1));
          if (percent >= 1 && percent <= 500) el.style.lineHeight = percent + "%";
        }
      }
      if (componentContent && node instanceof HTMLParagraphElement &&
          (cellParent || node.hasAttribute("style") && !node.closest("td, th, li, blockquote, pre"))) {
        // Selection copy includes the presentation of the response body.
        // Reconstruct literal text properties in a fresh inline run.
        const src = node.style;
        if (!cellParent && ["", "inherit", "normal"].includes(src.lineHeight)) el.style.lineHeight = htmlParagraphLineSpacing + "%";
        if (["left", "right", "center", "justify"].includes(src.textAlign)) el.style.textAlign = src.textAlign;
        const run = document.createElement("span");
        const family = cellParent && (!src.fontFamily || src.fontFamily === "inherit")
          ? cellParent.style.fontFamily || htmlParagraphFamily : src.fontFamily;
        const face = family.split(",")[0].trim().replace(/^"(.*)"$/, "$1");
        if (/^[\p{L}\p{N} _.-]{1,80}$/u.test(face)) run.style.fontFamily = face;
        const size = /^(\d+(?:\.\d+)?)(px|pt)$/.exec(src.fontSize);
        if (size) {
          const pt = Number(size[1]) * (size[2] === "px" ? 0.75 : 1);
          if (pt >= 1 && pt <= 200) run.style.fontSize = pt + "pt";
        }
        if (/^rgb\(\d{1,3},\s*\d{1,3},\s*\d{1,3}\)$/.test(src.color)) run.style.color = src.color;
        if (run.style.length) dest = el.appendChild(run);
      }
      for (const attr of tag === "td" || tag === "th" ? ["rowspan","colspan"] : tag === "ol" ? ["start"] : []) {
        const value = node.getAttribute(attr);
        if (value === null) continue;
        if (!/^[1-9]\d{0,3}$/.test(value)) return false;
        el.setAttribute(attr, value);
      }
    }
    if (componentContent && node instanceof HTMLSpanElement && node.matches("[data-d-inline]")) {
      // The rendered answer uses inline CSS for emphasis during selection copy.
      // Translate only its explicit text decorations into inert semantic tags.
      const weight = node.style.fontWeight;
      if (weight === "bold" || /^\d{3}$/.test(weight) && Number(weight) >= 600)
        dest = dest.appendChild(document.createElement("strong"));
      if (node.style.fontStyle === "italic") dest = dest.appendChild(document.createElement("em"));
      if (node.style.textDecorationLine.split(/\s+/).includes("line-through"))
        dest = dest.appendChild(document.createElement("s"));
    }
    for (const child of node.childNodes) if (!copy(child, dest)) return false;
    return true;
  }
  for (const child of root.childNodes) if (!copy(child, clean.content)) return;
  // Clipboard text uses tabs and newlines for cell and paragraph boundaries.
  const compact = (value: string) => value.replace(/\s+/gu, "");
  if (!plain.trim() || compact(clean.content.textContent ?? "") !== compact(plain)) return;
  if (spacing && componentContent) spacing.push(...tableSpacing(root));
  return clean.innerHTML;
}
