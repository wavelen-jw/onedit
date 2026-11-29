import type { RhwpAdapter } from './adapter.js';
import type { Position } from './model.js';
import { bodyWordParagraph, orderedWordBoundaries, wordStream } from './word-stream.js';

// Existing Core word APIs consume root-list stream positions, not logical
// body offsets. Resolve both ways and refuse an ambiguous object/field edge.
export function f3WordRange(a: RhwpAdapter, p: Position): [Position, Position] {
  a.validate(p);
  if (p.kind !== 'body') throw Error('낱말 반복 블록은 본문에서 사용하세요. 셀 블록은 기존 F3 확장을 사용합니다.');
  const [anchor, focus] = ownedWordRange(a, p);
  if (anchor.offset === focus.offset) return [anchor, focus];

  const chars = [...a.text(p)];
  let tail = a.textOffset(focus);
  let offset = focus.offset;
  // The repeated F3 word block includes adjacent spaces in the same paragraph.
  // Stop at an inline object even if the surrounding text has only spaces.
  while (chars[tail] === ' ' && a.logical(p, tail + 1) === offset + 1) {
    tail++;
    offset++;
  }
  return [anchor, { ...focus, offset }];
}

// A rendered glyph may prove the after-object affinity for pointer selection.
// The pointer caller still clips its final range around logical object slots.
export function ownedWordRange(a: RhwpAdapter, p: Position, afterObjectGlyph = false): [Position, Position] {
  const text = a.textOffset(p), chars = [...a.text(p)];
  // No word under an empty/end/whitespace caret: retain that exact endpoint;
  // the next explicit F3 can still select its paragraph. Native affinity NV.
  if (text === chars.length || /\s/u.test(chars[text] ?? '')) return [{...p}, {...p}];
  if (!afterObjectGlyph && a.logical(p, text) !== p.offset)
    throw Error('개체 경계의 정확한 낱말 위치를 확인할 수 없습니다. 기존 선택을 유지합니다.');
  const list = p.kind === "body" ? 0 : a.list(p).listId;
  const para = p.kind === "body" ? bodyWordParagraph(a, p) : p.cellPara;
  const {stops, scalar, uniqueStop} = wordStream(a, list, para, chars.length);
  const pos = uniqueStop(text);
  if (pos === undefined)
    throw Error('필드·개체와 같은 글자 경계의 낱말 선택은 아직 지원하지 않습니다. 기존 선택을 유지합니다.');
  const starts = a.call<number[]>('getWordStarts', list, para);
  if (!orderedWordBoundaries(starts) ||
      (afterObjectGlyph && starts.some(start => !stops.includes(start))))
    throw Error('낱말 시작을 조회할 수 없습니다.');
  const from = starts.findLast(n => n <= pos), to = a.call<number | null>('getWordEnd', list, para, pos);
  if (from === undefined || !Number.isSafeInteger(to) || to! < pos || from > pos || !stops.includes(from) || !stops.includes(to!))
    throw Error('지원되는 정확한 낱말 끝점을 확인할 수 없습니다. 기존 선택을 유지합니다.');
  const begin = scalar(from), end = scalar(to!);
  if (begin > text || end <= text || chars.slice(begin,end).some(ch => /\s/u.test(ch)))
    throw Error('낱말의 문자 범위가 현재 문단과 일치하지 않습니다.');
  const range: [Position,Position] = [{...p,offset:a.logical(p,begin)},{...p,offset:a.logical(p,end)}];
  for (const q of range) a.validate(q);
  return range;
}
