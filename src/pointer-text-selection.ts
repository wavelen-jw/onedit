import type {RhwpAdapter} from './adapter.js';
import {nested, paraIndex, sameContainer, type Position, type Run} from './model.js';
import {ownedWordRange} from './f3-word-range.js';
import {bodyWordParagraph} from './word-stream.js';
import {floatingCellTable} from './adapter-position.js';

type ControlOwner = {
  list: number;
  para: number;
  ctrlId: string;
  props?: { TreatAsChar?: number };
};

function controlsAt(a: RhwpAdapter, p: Position): ControlOwner[] {
  const para = p.kind === 'body' ? bodyWordParagraph(a, p) : paraIndex(p);
  const list = p.kind === 'body' ? 0 : a.list(p).listId;
  return a.call<ControlOwner[]>('getControls').filter(c => c.list === list && c.para === para);
}

function glyphAtPoint(a: RhwpAdapter, page: number, x: number, y: number, hit: Position): Position | undefined {
  let glyph: Position | undefined;
  for (const run of a.runs(page)) {
    if (y < run.y || y >= run.y + run.h || x < run.x || x >= run.x + run.w) continue;
    if (run.cellIdx === undefined && (run.controlIdx !== undefined || run.cellPath?.length)) continue;
    const chars = [...run.text];
    if (run.charX.length !== chars.length + 1) continue;
    for (let i = 0; i < chars.length; i++) {
      if (/\s/u.test(chars[i]) || x < run.x + run.charX[i] || x >= run.x + run.charX[i + 1]) continue;
      const p = a.position(run, run.charStart + i);
      if (!sameContainer(p, hit) || paraIndex(p) !== paraIndex(hit)) continue;
      const end = a.position(run, run.charStart + i + 1);
      if (hit.offset < p.offset || hit.offset > end.offset || [...a.text(p)][a.textOffset(p)] !== chars[i]) continue;
      if (glyph) return;
      glyph = p;
    }
  }
  if (glyph) a.validate(glyph);
  return glyph;
}
type WordTarget = { position: Position; wholeParagraph?: true };

function wordBelowRepeatedHeader(a: RhwpAdapter, page: number, x: number, header: Position): WordTarget | undefined {
  if (header.kind !== 'cell' || nested(header)) return;
  const runs = a.runs(page).filter(run => run.cellIdx !== undefined &&
    run.secIdx === header.sec && run.parentParaIdx === header.para && run.controlIdx === header.control &&
    (run.cellPath?.length ?? 0) <= 1 && run.text.length).sort((one, two) => one.y - two.y);
  const position = (run: Run, i = 0) => a.position(run, run.charStart + i);
  const real = (run: Run) => a.cellRunOwnsPage(run, position(run), page);
  const target = (run: Run, i: number): WordTarget | undefined => {
    const chars = [...run.text];
    if (i < 0 || i >= chars.length || /\s/u.test(chars[i]) || run.charX.length !== chars.length + 1) return;
    const p = position(run, i);
    if ([...a.text(p)][a.textOffset(p)] === chars[i] && a.cellRunOwnsPage(run, p, page)) return {position: p};
  };

  // Real text farther down the same column still takes precedence over a gap
  // in a continued row. A painted heading never proves an edit address.
  const underX = runs.find(run => x >= run.x && x < run.x + run.w && real(run));
  if (underX) {
    const index = underX.charX.findIndex((start, i) => x >= underX.x + start && x < underX.x + underX.charX[i + 1]);
    const word = target(underX, index);
    if (word) return word;
  }

  // The remaining Windows word shortcuts are anchored to a text line that
  // actually continues from an earlier page. A cell box alone is not enough
  // to identify this paragraph, nor a reason to redirect a different table.
  const atLine = underX ?? runs.find(run => Boolean(run.text.trim()) && real(run));
  if (!atLine) return;
  // One visual line can have several text runs due to character formatting.
  // Join only proven, contiguous scalar ranges with the same cell, paragraph
  // and painted line coordinate. Keep whitespace spans in the line endpoint.
  const line = runs.filter(run => run.cellIdx === atLine.cellIdx && run.cellParaIdx === atLine.cellParaIdx &&
    run.y === atLine.y).sort((one, two) => one.charStart - two.charStart)
    .map(run => ({run, chars: [...run.text]}));
  if (line.some(({run, chars}, i) => run.charX.length !== chars.length + 1 || !real(run) ||
      (i > 0 && (run.charStart !== line[i-1].run.charStart + line[i-1].chars.length ||
        run.x < line[i-1].run.x)))) return;
  const first = line[0].run;
  const p = position(first);
  if (p.kind !== 'cell' || p.offset === 0 || a.rect({...p, offset: p.offset - 1}).pageIndex >= page) return;
  const row = a.cells(p).filter(box => box.pageIndex === page && first.y >= box.y && first.y < box.y + box.h);
  const frame = row.find(box => box.cellIdx === p.cell);
  const atX = row.find(box => x >= box.x && x < box.x + box.w);
  if (!frame || !atX ||
      atX.cellIdx !== frame.cellIdx && runs.some(run => run.cellIdx === atX.cellIdx && run.text.trim() && real(run))) return;
  if (x < frame.x) return {position: p, wholeParagraph: true};

  const ink = line.filter(({run}) => run.text.trim());
  const tail = ink.at(-1);
  if (!tail) return;
  const last = tail.chars.findLastIndex(ch => !/\s/u.test(ch));
  if (x >= tail.run.x + tail.run.charX[last + 1]) {
    const end = line.at(-1)!;
    const next = runs.find(run => run.cellIdx === first.cellIdx && run.cellParaIdx === first.cellParaIdx &&
      run.y > first.y && run.charStart === end.run.charStart + end.chars.length && real(run));
    return next && target(next, 0);
  }
  for (let n = ink.length - 1; n >= 0; n--) {
    const {run, chars} = ink[n];
    const prior = chars.findLastIndex((ch, i) => !/\s/u.test(ch) && x >= run.x + run.charX[i]);
    if (prior >= 0) return target(run, prior);
  }
  const lead = ink[0];
  return target(lead.run, lead.chars.findIndex(ch => !/\s/u.test(ch)));
}

function textRange(a: RhwpAdapter, p: Position, from: number, to: number, controls: ControlOwner[]): [Position,Position] | undefined {
  if (from >= to) return;
  // Full-body paragraph ranges can implicitly include floating objects.
  if (from === 0 && to === a.length(p) &&
      controls.some(c => ['tbl', 'gso'].includes(c.ctrlId) && c.props?.TreatAsChar !== 1)) return;
  const range: [Position,Position] = [{...p, offset: from}, {...p, offset: to}];
  range.forEach(q => a.validate(q));
  return range;
}

function cellBackgroundTextRange(a: RhwpAdapter, page: number, x: number, y: number, hit: Position): [Position,Position] | undefined {
  if (hit.kind !== 'cell' || hit.textbox || !a.cells(hit).some(box =>
    box.pageIndex === page && box.cellIdx === hit.cell &&
    x >= box.x && x < box.x + box.w && y >= box.y && y < box.y + box.h)) return;
  const layout = a.call<{controls?: {type: string; x: number; y: number; w: number; h: number}[]}>('getPageControlLayout', page);
  if (layout.controls?.some(box => box.type !== 'table' &&
    x >= box.x && x < box.x + box.w && y >= box.y && y < box.y + box.h)) return;

  const list = a.list(hit).listId;
  const controlParas = new Set(a.call<ControlOwner[]>('getControls').filter(c => c.list === list).map(c => c.para));
  // A plain cell owns one continuous text range. In a mixed cell keep the
  // range within the clicked text paragraph so it cannot include an object.
  const first = {...hit, cellPara: controlParas.size ? hit.cellPara : 0, offset: 0};
  const last = {...first, cellPara: controlParas.size ? hit.cellPara : a.count(hit) - 1};
  if (controlParas.has(first.cellPara) || last.cellPara < first.cellPara) return;
  last.offset = a.length(last);
  if (first.cellPara === last.cellPara && last.offset === 0) return;
  a.validate(first);
  a.validate(last);
  return [first, last];
}

/** Deliberate text gestures only. Object properties use their own hit targets. */
export function pointerTextRange(a: RhwpAdapter, page: number, x: number, y: number, unit: 'word' | 'sentence' | 'touch-word'): [Position,Position,number?] | undefined {
  const {position: hit, repeatedHeader, nestedRepeatedHeader} = a.hitWithRect(page, x, y);
  if (nestedRepeatedHeader) {
    if (unit !== 'word' || hit.kind !== 'cell') return;
    const table = floatingCellTable.call(a, hit);
    const tail = {...hit, offset: a.length(hit)};
    if (tail.offset === hit.offset && !table) return;
    a.validate(tail);
    return [hit, tail, table?.controlIndex];
  }
  const redirected = repeatedHeader && unit === 'word' ? wordBelowRepeatedHeader(a, page, x, hit) : undefined;
  const p = repeatedHeader ? redirected?.position : glyphAtPoint(a, page, x, y, hit);
  if (!p) return !repeatedHeader && unit === 'word' ? cellBackgroundTextRange(a, page, x, y, hit) : undefined;
  const controls = controlsAt(a, p);
  if (controls.some(c => p.kind === 'cell' || !['secd', 'cold', 'tbl', 'gso'].includes(c.ctrlId))) return;
  if (redirected?.wholeParagraph) return textRange(a, p, 0, a.length(p), controls);
  if (repeatedHeader || unit !== 'sentence' && p.kind === 'body')
    return pointerWordRange(a, p, controls, unit === 'word');

  const text = a.text(p);
  const chars = [...text];
  const clicked = chars.slice(0, a.textOffset(p)).join('').length;
  const segment = new Intl.Segmenter('ko', {granularity:unit === 'touch-word' ? 'word' : 'sentence'}).segment(text).containing(clicked);
  if (!segment) return;
  const first = [...text.slice(0, segment.index)].length;
  let from = a.logical(p, first);
  const to = a.logical(p, first + [...segment.segment.trimEnd()].length);
  // Skip object slots immediately before the selected text. Never carry
  // an object inside a text-only selection.
  while (from < to && a.textOffset(p, from + 1) === first) from++;
  for (let n = from; n < to; n++)
    if (a.textOffset(p, n + 1) === a.textOffset(p, n)) return;
  return textRange(a, p, from, to, controls);
}

function pointerWordRange(a: RhwpAdapter, p: Position, controls: ControlOwner[], includeFollowingSpace: boolean): [Position,Position] | undefined {
  const afterObject = a.logical(p,a.textOffset(p)) !== p.offset;
  const [begin,end]=ownedWordRange(a,p,afterObject),chars=[...a.text(p)],length=a.length(p);
  let from=begin.offset,to=end.offset;
  // Zero scalar advance is an existing logical control slot. Clip around the
  // clicked word owner; a word query must never drag an object into this range.
  for(let offset=from;offset<to;offset++)if(a.textOffset(p,offset+1)===a.textOffset(p,offset)){
    if(offset<p.offset)from=offset+1;else{to=offset;break;}
  }
  let text=a.textOffset(p,to);
  // Only literal ordinary spaces are newly included. Tabs, NBSP, punctuation,
  // paragraph boundaries and visual empty area retain the existing policy.
  while(includeFollowingSpace&&to<length&&chars[text]===' '&&a.textOffset(p,to+1)===text+1){to++;text++;}
  if(from>=to)return;
  return textRange(a, p, from, to, controls);
}
