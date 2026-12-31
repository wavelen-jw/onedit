import { separateSpaceMarkers } from './view-markers.js';

type Leaf = { start: number; end: number; node: SVGElement; parent: Node };
type Source = { markup: string; leaves: Leaf[] };
const sources = new WeakMap<SVGSVGElement, Source>();
const textPattern = /<text(?=\s|>)(?:"[^"]*"|'[^']*'|[^'">])*?>[^<]*<\/text\s*>|<(?:circle|line|path|rect)(?=\s|\/)(?:"[^"]*"|'[^']*'|[^'">])*?\/>/g;
const exceptionalXml = (value: string) => value.includes('<!') || value.includes('<?');

// Capture references before the existing screen-only space-marker projection.
// The source has already passed the complete XML/sanitizer/resource pipeline.
// This metadata neither owns a document nor survives the SVG's lifetime.
export function forgetSvgTextSource(svg: SVGSVGElement) { sources.delete(svg); }

export function rememberSvgTextSource(svg: SVGSVGElement, markup: string): void {
  if (exceptionalXml(markup)) return;
  const spans = [...markup.matchAll(textPattern)];
  const nodes = [...svg.querySelectorAll<SVGElement>('text,circle,line,path,rect')];
  if (spans.length !== nodes.length || nodes.some(node => !node.parentNode)) return;
  sources.set(svg, { markup, leaves: spans.map((span, i) => ({
    start: span.index!, end: span.index! + span[0].length, node: nodes[i], parent: nodes[i].parentNode!,
  })) });
}

// The range was validated before any DOM changes. Unchanged leaves keep their
// node and parent identity. Only their source offsets after the edit may move.
function commitLeafRange(source: Source, after: string, first: number, last: number, replacement: Leaf[]) {
  const leaves = source.leaves;
  const delta = after.length - source.markup.length;
  if (delta) {
    for (let i = last + 1; i < leaves.length; i++) {
      leaves[i].start += delta;
      leaves[i].end += delta;
    }
  }
  source.leaves = leaves.slice(0, first).concat(replacement, leaves.slice(last + 1));
  source.markup = after;
}

// Only plain drawing leaves, separated by XML whitespace, form a patch. A group,
// definition, resource, namespace or complex-text change takes the full parser.
function plainLeafSpans(value: string): RegExpMatchArray[] | undefined {
  let end = 0;
  const spans: RegExpMatchArray[] = [];
  for (const match of value.matchAll(textPattern)) {
    if (!/^[\t\r\n ]*$/.test(value.slice(end, match.index))) return;
    end = match.index! + match[0].length;
    spans.push(match);
  }
  if (spans.length && /^[\t\r\n ]*$/.test(value.slice(end))) return spans;
}
const safeAttributes = new Set([
  'x', 'y', 'dx', 'dy', 'font-family', 'font-size', 'font-weight', 'font-style',
  'fill', 'fill-opacity', 'stroke', 'stroke-width', 'opacity', 'textLength', 'lengthAdjust',
  'xml:space', 'transform', 'letter-spacing', 'word-spacing', 'text-anchor',
  'cx', 'cy', 'r', 'x1', 'y1', 'x2', 'y2', 'rx', 'ry', 'width', 'height', 'd',
  'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'fill-rule',
]);
function independentLeaf(node: SVGElement): boolean {
  return node.namespaceURI === 'http://www.w3.org/2000/svg' &&
    (node.localName === 'text' ? node.childNodes.length === 1 && node.firstChild?.nodeType === Node.TEXT_NODE :
      ['circle','line','path','rect'].includes(node.localName) && node.childNodes.length === 0) &&
    [...node.attributes].every(attr => safeAttributes.has(attr.name) &&
      (attr.namespaceURI === null || attr.namespaceURI === 'http://www.w3.org/XML/1998/namespace'));
}

// A scalar coordinate is the only new source admitted without XML parsing.
// Everything else, including quoting/entities/styles/text, must be identical
// to a fully validated leaf in this very same, unmodified parent/instance.
const svgNumber = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
function positionedText(raw: string): { key: string; x: string; y: string } | undefined {
  // The usual Core spelling puts both coordinates first. Every remaining
  // attribute and text byte still belongs to the exact same reuse key.
  const prefix = /^<text x="([^"]+)" y="([^"]+)"/.exec(raw);
  if (prefix && svgNumber.test(prefix[1]) && svgNumber.test(prefix[2]) &&
      Number.isFinite(Number(prefix[1])) && Number.isFinite(Number(prefix[2]))) {
    return { key: '<text x="" y=""' + raw.slice(prefix[0].length), x: prefix[1], y: prefix[2] };
  }
  const opening = /^<text(?=\s|>)(?:"[^"]*"|'[^']*'|[^'">])*?>/.exec(raw);
  if (!opening) return;
  const tag = opening[0], values: string[] = [];
  const key = tag.replace(/\s+([^\s=/'"<>]+)\s*=\s*("[^"]*"|'[^']*')/g, (all, name, quoted) => {
    if ((name !== 'x' && name !== 'y') || quoted[0] !== '"') return all;
    const value = quoted.slice(1, -1);
    if (!svgNumber.test(value) || !Number.isFinite(Number(value))) return all;
    values.push(name, value); return all.slice(0, -quoted.length) + '""';
  }) + raw.slice(tag.length);
  if (values.length !== 4 || values[0] !== 'x' || values[2] !== 'y') return;
  return { key, x: values[1], y: values[3] };
}

function reuseDrawingLeaves(
  oldSpans: RegExpMatchArray[], spans: RegExpMatchArray[], oldLeaves: Leaf[],
  paragraphOnly: boolean, parse: (fragment: string) => SVGSVGElement, exactOnly: boolean,
): { node: SVGElement; raw: RegExpMatchArray }[] | undefined {
  if (oldSpans.length !== oldLeaves.length) return;
  const pools = new Map<string, SVGElement[]>();
  // On widespread reflow, match by the complete drawing (including x/y).
  // Glyphs already drawn at their final coordinates need no attribute writes.
  for (let i = oldSpans.length - 1; i >= 0; i--) {
    const raw = oldSpans[i][0];
    const key = exactOnly ? raw : positionedText(raw)?.key;
    if (key === undefined) continue;
    const list = pools.get(key);
    if (list) list.push(oldLeaves[i].node);
    else pools.set(key, [oldLeaves[i].node]);
  }
  const chosen = spans.map(raw => {
    const value = exactOnly ? undefined : positionedText(raw[0]);
    const key = exactOnly ? raw[0] : value?.key;
    const node = key === undefined ? undefined : pools.get(key)?.pop();
    return { raw, value, node };
  });
  if (!chosen.some(row => row.node)) return;
  // Unmatched text/format/attribute source still passes the complete existing
  // parser and resource/sanitizer checks, before any live DOM mutation.
  const missing = chosen.filter(row => !row.node);
  if (exactOnly && (chosen.length - missing.length) * 2 <= Math.max(chosen.length, oldLeaves.length)) return;
  if (missing.length) {
    let fresh: SVGSVGElement;
    try { fresh = parse('<svg xmlns="http://www.w3.org/2000/svg">' + missing.map(row => row.raw[0]).join('\n') + '</svg>'); }
    catch { return; }
    const nodes = [...fresh.querySelectorAll<SVGElement>('text,circle,line,path,rect')];
    if (nodes.length !== missing.length || nodes.some(node => node.parentNode !== fresh || !independentLeaf(node))) return;
    missing.forEach((row, i) => { row.node = nodes[i]; });
    separateSpaceMarkers(fresh, paragraphOnly);
  }
  // Existing leaves include screen-only, detached space markers. The caller
  // has validated every attached/detached owner; no scope crosses a parent.
  for (const row of chosen) {
    if (row.value) {
      if (row.node!.getAttribute('x') !== row.value.x) row.node!.setAttribute('x', row.value.x);
      if (row.node!.getAttribute('y') !== row.value.y) row.node!.setAttribute('y', row.value.y);
    }
  }
  return chosen.map(row => ({node: row.node!, raw: row.raw}));
}

// Core can adjust the page's rectangular text clip while editing a run. Its
// scoped ID and every reference stay untouched. Only these four scalar values
// in a previously validated rectangle can change without reparsing the page.
const clipCoordinates = ['x', 'y', 'width', 'height'] as const;
const clipRectTag = /^<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"\s*\/>$/;
function updateClipAndText(
  svg: SVGSVGElement, source: Source, after: string, head: number,
  paragraphOnly: boolean, parse: (fragment: string) => SVGSVGElement,
): boolean {
  const i = source.leaves.findIndex(leaf => leaf.start <= head && head < leaf.end);
  const leaf = source.leaves[i];
  if (!leaf || leaf.node.localName !== 'rect' || leaf.node.parentNode !== leaf.parent ||
      !(leaf.parent instanceof SVGClipPathElement) || leaf.parent.parentElement?.localName !== 'defs' ||
      leaf.parent.parentElement.parentNode !== svg || leaf.node.childNodes.length || leaf.node.attributes.length !== 4) return false;
  const before = source.markup;
  const oldTag = clipRectTag.exec(before.slice(leaf.start, leaf.end));
  const close = after.indexOf('>', head);
  if (!oldTag || close < 0) return false;
  const newTag = clipRectTag.exec(after.slice(leaf.start, close + 1));
  if (!newTag || !clipCoordinates.every((name, index) => {
    const value = newTag[index + 1];
    return leaf.node.getAttribute(name) === oldTag[index + 1] && svgNumber.test(value) &&
      Number.isFinite(Number(value)) && (index < 2 || Number(value) >= 0);
  })) return false;
  // Validate and apply the ordinary text delta first. Failure leaves the clip
  // untouched and the caller follows the existing full-page drawing path.
  const textOnly = after.slice(0, leaf.start) + oldTag[0] + after.slice(close + 1);
  if (textOnly !== before && !updateTextRegion(svg, source, textOnly, paragraphOnly, parse, false)) return false;
  clipCoordinates.forEach((name, index) => {
    if (oldTag[index + 1] !== newTag[index + 1]) leaf.node.setAttribute(name, newTag[index + 1]);
  });
  commitLeafRange(source, after, i, i, [{...leaf, end: close + 1}]);
  return true;
}

// Inserting a text run renumbers later Core cell clips even when the table
// did not move. Match only the simple one-definition/one-use drawing grammar.
// This key is private to the diff. Never rewrite Core output, scoped DOM IDs,
// clip geometry or resource references in the drawing sent to the parser.
function pairedCellClips(value: string): string[] | undefined {
  if (!value.includes('<clipPath id="cell-clip-') ||
      /[\\%]|&#|<style|\s(?:style|(?:xlink:)?href)\s*=|url\s*\((?!#(?:cell|body)-clip-\d+\))/i.test(value)) return;
  const definitions = new Set<string>();
  const ids: string[] = [];
  let used = 0;
  const tokens = /<clipPath id="cell-clip-(\d+)">|<g clip-path="url\(#cell-clip-(\d+)\)">|cell-clip-/g;
  for (const [, definition, reference] of value.matchAll(tokens)) {
    if (definition) {
      if (used || definitions.has(definition)) return;
      definitions.add(definition);
      ids.push(definition);
    } else if (!reference || reference !== ids[used++]) return;
  }
  if (used === ids.length) return ids;
}

/** Reuse exact validated surrounding source; parse/validate every new drawing leaf. */
export function updateSvgTextRegion(
  svg: SVGSVGElement, before: string, after: string, paragraphOnly: boolean,
  parse: (fragment: string) => SVGSVGElement,
): boolean {
  const source = sources.get(svg);
  if (!source || source.markup !== before || before === after || exceptionalXml(after) ||
      svg.querySelector('[data-control-label]')) return false;
  if (updateTextRegion(svg, source, after, paragraphOnly, parse, true)) return true;
  const old = pairedCellClips(before);
  if (!old) return false;
  const ids = pairedCellClips(after);
  if (!ids || old.length !== ids.length || old.every((id, i) => id === ids[i])) return false;
  // Each declaration and its single use have the same ordinal. Reindex
  // only the comparison copy because the decimal IDs can change length.
  let index = 0;
  const markup = before.replace(/cell-clip-\d+/g, () => 'cell-clip-' + ids[index++ % ids.length]);
  const spans = [...markup.matchAll(textPattern)];
  if (spans.length !== source.leaves.length) return false;
  const aligned = { markup, leaves: spans.map((span, i) => ({
    ...source.leaves[i], start: span.index!, end: span.index! + span[0].length,
  })) };
  // Structural and geometry changes still require a full page parse. The
  // existing text-only check parses the actual, unmodified new fragment.
  if (markup !== after && !updateTextRegion(svg, aligned, after, paragraphOnly, parse, false)) return false;
  sources.set(svg, aligned);
  return true;
}

function updateTextRegion(
  svg: SVGSVGElement, source: Source, after: string, paragraphOnly: boolean,
  parse: (fragment: string) => SVGSVGElement, allowClip: boolean,
): boolean {
  const before = source.markup;
  const length = Math.min(before.length, after.length);
  // SVG repeats long font chains for every glyph. Let the string engine compare
  // exact spans instead of executing a JS loop for every unchanged code unit.
  // Each probe skips the span already known equal. Equality is monotonic; binary search finds the identical
  // UTF-16 boundary, including surrogate/entity interiors. The existing XML
  // leaf admission below still widens and validates the complete replacement.
  let head = 0, limit = length;
  while (head < limit) {
    const mid = head + Math.ceil((limit - head) / 2);
    if (before.slice(head, mid) === after.slice(head, mid)) head = mid;
    else limit = mid - 1;
  }
  let start = before.lastIndexOf('<text', head);
  if (start < 0) return allowClip && updateClipAndText(svg, source, after, head, paragraphOnly, parse);
  let tail = 0;
  limit = length - head;
  while (tail < limit) {
    const mid = tail + Math.ceil((limit - tail) / 2);
    if (before.slice(before.length - mid, before.length - tail) === after.slice(after.length - mid, after.length - tail)) tail = mid;
    else limit = mid - 1;
  }
  const oldTail = before.length - tail, newTail = after.length - tail;
  // Include one complete common-tail leaf, giving exact matching outer bytes
  // even for insertions/deletions. No guessed glyph/paragraph coordinates.
  const close = before.indexOf('</text>', oldTail);
  if (close < 0) return false;
  let end = close + 7;
  let first = source.leaves.findIndex(leaf => leaf.start === start);
  let last = source.leaves.findIndex(leaf => leaf.end === end);
  if (first < 0 || last < first) return false;
  // Moving thousands of live glyph coordinates can cost more than a redraw.
  // Try only already identical drawings on a dense page-wide reflow.
  const touched = last - first + 1;
  const dense = !allowClip && touched >= 256 && touched * 2 > source.leaves.length;
  // The screen projection removes space indicators. Widen to real anchors,
  // retaining the exact source between them (including every removed marker).
  // The same-parent/plain-leaf checks below still reject structural crossings.
  while (first > 0 && source.leaves[first].node.parentNode === null) first--;
  while (last + 1 < source.leaves.length && source.leaves[last].node.parentNode === null) last++;
  start = source.leaves[first].start;
  end = source.leaves[last].end;
  const nextEnd = newTail + end - oldTail;
  // head and tail are exact source comparisons. Widening the leaf range must
  // leave both outer spans inside those already proven equal regions.
  if (start > head || end < oldTail || nextEnd > after.length) return false;
  const oldLeaves = source.leaves.slice(first, last + 1), parent = oldLeaves[0].parent;
  if (!svg.contains(parent) || oldLeaves.some(leaf => leaf.parent !== parent || !independentLeaf(leaf.node))) return false;
  // Detached space markers are the only allowed missing leaves. A boundary
  // must remain attached so the exact replacement range has real DOM anchors.
  if (oldLeaves[0].node.parentNode !== parent || oldLeaves.at(-1)!.node.parentNode !== parent) return false;
  if (oldLeaves.some(leaf => leaf.node.parentNode !== parent &&
      !(paragraphOnly && leaf.node.parentNode === null && leaf.node.textContent === '∨' &&
        leaf.node.attributes.length === 4 && leaf.node.getAttribute('fill') === '#0066FF' &&
        ['x', 'y', 'font-size', 'fill'].every(name => leaf.node.hasAttribute(name)) &&
        ['x', 'y', 'font-size'].every(name => Number.isFinite(Number(leaf.node.getAttribute(name))))))) return false;
  const oldChunk = before.slice(start, end), newChunk = after.slice(start, nextEnd);
  const oldSpans = plainLeafSpans(oldChunk), spans = plainLeafSpans(newChunk);
  if (!oldSpans || !spans) return false;
  // Prove the old DOM range before either the numeric-only path or the full
  // text-region replacement. External mutation always stays on full fallback.
  const attached = oldLeaves.filter(leaf => leaf.node.parentNode === parent);
  let cursor: ChildNode | null = attached[0].node;
  for (const leaf of attached) {
    while (cursor && cursor !== leaf.node && cursor.nodeType === Node.TEXT_NODE && /^[\t\r\n ]*$/.test(cursor.nodeValue ?? '')) cursor = cursor.nextSibling;
    if (cursor !== leaf.node) return false;
    cursor = cursor.nextSibling;
  }
  const positioned = reuseDrawingLeaves(oldSpans, spans, oldLeaves, paragraphOnly, parse, dense);
  if (dense && !positioned) return false;
  if (positioned) {
    const keep = new Set(positioned.map(row => row.node));
    const previous = attached[0].node.previousSibling;
    // Remove obsolete leaves first. Otherwise one replaced decoration would
    // leave the insertion cursor behind it and unnecessarily reparent every
    // retained glyph that follows it, invalidating their browser layout again.
    for (const old of attached) if (!keep.has(old.node)) old.node.remove();
    // Preserve exact source whitespace as well as element order. Reuse the
    // actual glyph nodes; do not remove/reinsert every retained sibling.
    let at: ChildNode | null = previous ? previous.nextSibling : parent.firstChild, offset = 0;
    const append = (node: Node) => {
      while (at && at !== cursor && at !== node && at.nodeType === Node.TEXT_NODE && /^[\t\r\n ]*$/.test(at.nodeValue ?? '')) {
        const next: ChildNode | null = at.nextSibling; parent.removeChild(at); at = next;
      }
      if (node === at) at = at!.nextSibling;
      else parent.insertBefore(node, at);
    };
    for (const row of positioned) {
      const gap = newChunk.slice(offset, row.raw.index);
      if (gap) {
        if (at && at !== cursor && at.nodeType === Node.TEXT_NODE && at.nodeValue === gap) at = at.nextSibling;
        else append(svg.ownerDocument.createTextNode(gap));
      }
      // A removed space-marker remains represented in source, not in paint.
      const marker = paragraphOnly && row.node.parentNode === null && row.node.textContent === '∨';
      if (!marker) append(row.node);
      offset = row.raw.index! + row.raw[0].length;
    }
    while (at && at !== cursor) { const next: ChildNode | null = at.nextSibling; parent.removeChild(at); at = next; }
    const replacement = positioned.map(({raw, node}) => ({
      start: start + raw.index!, end: start + raw.index! + raw[0].length, node, parent,
    }));
    commitLeafRange(source, after, first, last, replacement);
    return true;
  }
  let fresh: SVGSVGElement;
  try {
    // The normal parser retains duplicate-attribute/entity/namespace and
    // sanitizer/CSS-URL guards. No raw HTML insertion or bypass parser exists.
    fresh = parse('<svg xmlns="http://www.w3.org/2000/svg">' + newChunk + '</svg>');
  } catch { return false; }
  const freshLeaves = [...fresh.querySelectorAll<SVGElement>('text,circle,line,path,rect')];
  if (spans.length !== freshLeaves.length || freshLeaves.some(node => node.parentNode !== fresh || !independentLeaf(node))) return false;
  const newLeaves = freshLeaves.map((node, i) => ({start: start + spans[i].index!, end: start + spans[i].index! + spans[i][0].length, node, parent}));
  separateSpaceMarkers(fresh, paragraphOnly);
  const fragment = svg.ownerDocument.createDocumentFragment();
  while (fresh.firstChild) fragment.append(fresh.firstChild);
  const range = svg.ownerDocument.createRange();
  range.setStartBefore(attached[0].node); range.setEndAfter(attached.at(-1)!.node);
  range.deleteContents(); range.insertNode(fragment);
  commitLeafRange(source, after, first, last, newLeaves);
  return true;
}
