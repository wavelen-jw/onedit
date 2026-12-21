import { paraIndex, samePosition, type Position, type Selection } from './model.js';
import type { Flow } from './live-flow.js';
import { project, type Atom } from './live-model.js';

type TextSelection = Extract<Selection, { kind: 'text' }>;
type Mapped = { selection: TextSelection | Extract<Selection, { kind: 'caret' }>; interrupted: boolean };
type Shift = (p: Position, right: boolean) => Position | undefined;
type Delta = { was: Atom[]; now: Atom[] };

// A selection owns the original characters, not the gap next to either
// endpoint. This rule is independent of the sender's style or input method.
export function projectTextSelection(
  range: TextSelection,
  old: Flow,
  next: Flow,
  shift: Shift,
  changed: (key: string) => Delta | undefined,
): Mapped | undefined {
  const a = range.anchor,
    b = range.focus;
  const key = old.name(a);
  const shared = key && key === old.name(b) ? key : undefined;
  const reverse = (a.sec - b.sec || paraIndex(a) - paraIndex(b) || a.offset - b.offset) > 0;
  if (shared && next.byName.has(shared) && !samePosition(a, b)) {
    const delta = changed(shared);
    if (delta) {
      const { was, now } = delta;
      const start = old.offset(shared, reverse ? b : a),
        end = old.offset(shared, reverse ? a : b);
      const selected = new Set<string>();
      for (let i = start; i < end; i++) selected.add(was[i].id);
      let first = -1,
        last = -1,
        count = 0;
      for (let i = 0; i < now.length; i++) {
        if (!selected.has(now[i].id)) continue;
        if (first < 0) first = i;
        last = i;
        count++;
      }
      // A single text range cannot represent disjoint survivors. Never
      // silently widen it over a peer's insertion or select a replacement.
      if (!count || last - first + 1 !== count) {
        const at = count ? (reverse ? first : last + 1) : project(start, was, now, true);
        return { selection: { kind: 'caret', focus: next.point(shared, at) }, interrupted: true };
      }
      const left = next.point(shared, first),
        right = next.point(shared, last + 1);
      return {
        selection: { ...range, anchor: reverse ? right : left, focus: reverse ? left : right },
        interrupted: false,
      };
    }
  }
  // When a structural edit changes field identity, use the native owner's
  // mapping. Only the leading edge follows the next surviving character.
  const anchor = shift(a, !reverse && !samePosition(a, b)),
    focus = shift(b, reverse);
  if (!anchor || !focus) return;
  return { selection: { ...range, anchor, focus }, interrupted: false };
}
