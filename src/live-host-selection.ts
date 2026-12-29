import type { RhwpAdapter } from './adapter.js';
import { selectedBlockCells, uniqueCells } from './cell-block-scope.js';
import { applyFontEnvironment } from './font-provider.js';
import { advance, type Frame } from './live-edit.js';
import { fieldKey, cellAccess, verifyRich, type Flow } from './live-flow.js';
import { must, value, type Action, type Model } from './live-model.js';
import {
  affectedByRange,
  checkedWrite,
  unchangedHistory,
  type LiveRange,
  type LiveAnchor,
} from './live-range.js';
import { existingHwpxLayoutProof } from './markdown-compose.js';
import { sameTable, type Position, type Selection } from './model.js';

type Epoch = Pick<LiveAnchor, 'revision' | 'generation' | 'edition'>;
type CellSelection = Extract<Selection, { kind: 'cells' | 'table' }>;
type BlockOptions = {
  previous?: LiveRange;
  skip: boolean;
  extended: boolean;
  combined: boolean;
  includeParts: boolean;
  tableEdit?: LiveRange['tableEdit'];
  tableSteps?: LiveRange['tableSteps'];
};

// Normal and nested text selections must use the same flow-relative offsets.
// The bridge checks the captured baseline and grapheme boundaries first.
export function textAnchor(
  flow: Flow,
  { target, from, to }: { target: string; from: number; to: number },
  epoch: Epoch,
): LiveAnchor {
  const left = flow.point(target, from), right = flow.point(target, to);
  return {
    target, first: flow.index(target, left), last: flow.index(target, right),
    start: left.offset, end: right.offset, ...epoch,
  };
}

type Fragment = { target: string; paragraphStart: number; paragraphCount: number };

// Only expose already admitted text intervals, never an anchor or a flattened
// view of its nested contents. One physical owner may yield multiple ranges.
function cellFragments(flow: Flow, focus: Position) {
  const fragments = new Map<string, Fragment[]>();
  for (const [target, field] of flow.byName) {
    const p = field.position;
    if (!field.fragment || p.kind !== 'cell' || !sameTable(focus, p)) continue;
    const key = fieldKey(p);
    const entries = fragments.get(key) ?? [];
    entries.push({ target, paragraphStart: p.cellPara + 1, paragraphCount: field.starts.length });
    fragments.set(key, entries);
  }
  return fragments;
}

export function blockAnchor(
  adapter: RhwpAdapter,
  flow: Flow,
  selection: CellSelection,
  epoch: Epoch,
  options: BlockOptions,
): LiveAnchor {
  const { previous, skip, combined, includeParts, tableEdit, tableSteps } = options;
  const { focus } = selection;
  must(focus.kind === 'cell' && (selection.kind === 'table' || sameTable(selection.anchor, focus)), 'SELECTION');
  const group = (previous?.block?.at(-1)?.group ?? (previous ? 1 : 0)) + 1;
  const grouped = !!previous || skip || combined;
  const operations = combined ? [...(previous?.operations ?? Array(group - 1).fill(null)), tableEdit ?? null] : undefined;
  const excludedCells = [...(previous?.excludedCells ?? [])];
  const block: NonNullable<LiveAnchor['block']> = (previous?.block ?? []).map(c => ({ ...c, group: c.group ?? 1 }));
  const first = block.length;
  const boxes = uniqueCells(selectedBlockCells(adapter.cells(focus), selection));
  const extended = options.extended || !!previous?.extended;
  must(boxes.length + first + excludedCells.length <= (combined ? 256 : extended ? 128 : 64), 'LIMIT');
  const fragments = includeParts ? cellFragments(flow, focus) : undefined;
  for (const c of boxes) {
    const pos = { ...focus, cell: c.cellIdx, cellPara: 0, offset: 0 };
    const target = flow.name(pos), f = target && flow.byName.get(target);
    const box = { row: c.row + 1, column: c.col + 1, rowSpan: c.rowSpan, columnSpan: c.colSpan, ...(grouped ? { group } : {}) };
    const parts = fragments?.get(fieldKey(pos));
    if (parts && cellAccess(adapter.doc, pos)) {
      for (const entry of parts.sort((a, b) => a.paragraphStart - b.paragraphStart)) {
        adapter.assertEditable(flow.byName.get(entry.target)!.position);
        block.push({ ...entry, ...box });
      }
      continue;
    }
    if (!target || !f || f.fragment || f.position.kind !== 'cell' || f.position.cellPara !== 0 || !cellAccess(adapter.doc, pos)) {
      must(skip, 'SELECTION');
      excludedCells.push(box);
      continue;
    }
    adapter.assertEditable(pos);
    block.push({ target, ...box });
  }
  must(block.length > first, 'SELECTION');
  return {
    ...epoch, target: block[0].target, first: 0, last: 0, start: 0, end: 0, block,
    ...(excludedCells.length ? { excludedCells } : {}),
    ...(extended ? { extended: true } : {}),
    ...(tableSteps ? { tableSteps } : {}),
    ...(operations ? { operations } : tableEdit ? { tableEdit } : {}),
  };
}

// An edit receipt can arrive between capture and approval. Memo and structural
// edits require an exact revision. Text still has to match its signed proof.
export function checkRangeHistory(
  range: LiveRange, { edition, generation, revision }: Epoch, journal: Action[], model: Model,
) {
  const exact = range.memoId !== undefined || range.tableEdit || range.operations?.some(Boolean);
  must(edition === range.edition && generation === range.generation && revision >= range.revision &&
    (!exact || revision === range.revision), 'STALE_TARGET');
  // The same immutable suffix applies to every target, including multi-cell selections.
  const suffix = journal.slice(range.revision);
  must(affectedByRange(range).every(k => suffix.every(op => unchangedHistory(op, model, k))), 'STALE_TARGET');
}

// A preview must never modify the admitted native document or publish its
// speculative command. Use the same checked write and replay as the sequencer.
export function previewLiveRange(
  original: RhwpAdapter,
  { flow, model }: Frame,
  { actor, id, revision }: { actor: string; id: string; revision: number },
  range: LiveRange,
  before: string,
  after: string,
) {
  const memo = range.memoId !== undefined;
  const proof = existingHwpxLayoutProof(original, memo);
  return original.withCheckedReopen(a => {
    const { doc } = a;
    applyFontEnvironment(a, original);
    const beforePages = a.pageCount;
    must(beforePages === original.pageCount && existingHwpxLayoutProof(a, memo) === proof, 'SOURCE_LAYOUT');
    const op = checkedWrite(doc, flow, model, range, before, after, actor, id, revision, '0'.repeat(64));
    const frame = advance(doc, { model, flow }, op);
    if (op.type !== 'edit') for (const k of affectedByRange(range)) {
      must(frame.flow.text(doc, k) === value(frame.model.visible(k)), 'PREVIEW_DRIFT');
      verifyRich(doc, frame.flow.byName.get(k)!.position, frame.model.visible(k));
    }
    must(existingHwpxLayoutProof(a, memo) === proof, 'PREVIEW_LAYOUT');
    return { beforePages, afterPages: a.pageCount, overflow: false as const };
  });
}
