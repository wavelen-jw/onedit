import type { HwpDocument as Doc } from '../development/core/rhwp.js';
import { inspectEntities } from './edit-entities.js';
import { advance, enhanced, type Frame, type Origin } from './live-edit.js';
import { extendConfirmed } from './live-journal.js';
import { Model, type Action } from './live-model.js';
import type { ReplayBatch } from './live-replay.js';
import type { Props, Selection } from './model.js';

type ReceiptState = {
  official: Model;
  model: Model;
  pending: Action[];
  reset: boolean;
  syncing: boolean;
  review: boolean;
  seq: number;
};

// Decide from verified receipts, without publishing any state. A plain ACK
// never borrows another actor's input or acknowledges a speculative suffix.
export function receiptPath(
  batch: ReplayBatch,
  { official, model, pending, reset, syncing, review, seq }: ReceiptState,
) {
  const { entries, head, mine, reject } = batch;
  if (
    (reset && model.commands.size) ||
    entries.some((e) => enhanced(e.action, official)) ||
    pending.some((op) => enhanced(op, model)) ||
    reject?.reason === 'STALE_TARGET'
  )
    return 'native';
  // collectReceipts has matched every submitted field. With no intervening
  // edit or speculative tail, the validated local model is already exact.
  const only = entries.length === 1 ? entries[0].action : undefined;
  if (
    !reset &&
    !reject &&
    !syncing &&
    !review &&
    only?.type === 'write' &&
    only.base === seq &&
    mine.has(only.id) &&
    pending.length === 1 &&
    pending[0].id === only.id &&
    model.seen.size === head &&
    model.seen.has(only.id)
  ) {
    return 'ack';
  }
  return 'text';
}

export function confirmedText(
  batch: ReplayBatch,
  official: Model,
  pending: Action[],
  origin: Origin,
  reset: boolean,
) {
  const { entries, head } = batch;
  const next = reset ? new Model(origin.seed, origin.styles) : official.copy();
  for (const { seq, action } of entries) {
    next.apply(action);
    // Rebuild across the final Undo and the first new edit in a single batch.
    if (
      action.type === 'undo' &&
      next.backAtTextOrigin() &&
      (seq < head || pending.some((op) => !next.seen.has(op.id)))
    ) {
      return;
    }
  }
  return next;
}

type TextReplay = { kind: 'waiting' } | { kind: 'conflict'; op: Action } | { kind: 'applied'; local: Model };
export function replayPendingText(
  next: Model,
  outstanding: Action[],
  joinedAt: number,
  inflight: string,
  review?: { submitting?: string },
): TextReplay {
  const local = outstanding.length ? next.copy() : next;
  for (const op of outstanding) {
    if (review?.submitting === op.id) continue;
    try {
      local.apply(op, op.base >= joinedAt);
    } catch (e) {
      if (!(e instanceof Error) || e.message !== 'OVERLAPPING_REPLACE') throw e;
      // Wait for an in-flight decision before offering resolution. If replay
      // discovers another incompatible pending field, keep it for later.
      if (op.id === inflight) return { kind: 'waiting' };
      if (!review && op === outstanding[0]) return { kind: 'conflict', op };
      break;
    }
  }
  return { kind: 'applied', local };
}

type NativeBatch = {
  doc: Doc;
  current: Frame;
  batch: ReplayBatch;
  journal: Action[];
  pending: Action[];
  seq: number;
  joinedAt: number;
  inflight: string;
  reset: boolean;
  syncing: boolean;
  review: boolean;
  caret: Selection;
  typing: Props;
  project: (actions: Action[]) => Frame;
};
type Projection = {
  frame: Frame;
  confirmed: Frame;
  outstanding: Action[];
  retiredOps: Action[];
  selection?: Selection;
  typing?: Props;
};

// Capture the local owner before any replay. A complete ACK skips the native
// transaction entirely. Partial prefixes still need to reapply the suffix.
export function prepareNativeReplay(input: NativeBatch) {
  const { doc, current, batch, pending, reset, syncing, caret } = input;
  const { entries, head, mine, remaining, reject } = batch;
  const ack =
    !reset &&
    !reject &&
    !remaining.length &&
    entries.length === mine.size &&
    mine.size === pending.length &&
    current.model.seen.size === head &&
    entries.every(
      (e) => current.model.seen.has(e.action.id) && !(e.action.type === 'edit' && e.action.committed),
    );
  // A paragraph carrying an object is edited as @body, outside Flow.
  // If a receipt confirms only the front of the local queue we replay the
  // suffix. The native caret still belongs to that paragraph, not to the
  // first spliceable field (which may be a completely unrelated cell).
  const ownPrefix =
    !reset &&
    !reject &&
    !syncing &&
    entries.length > 0 &&
    remaining.length > 0 &&
    entries.length === mine.size &&
    entries.every(
      ({ action }, i) => pending[i]?.id === action.id && !(action.type === 'edit' && action.committed),
    );
  const owner =
    ownPrefix && caret.kind === 'caret' && caret.focus.kind === 'body' && !current.flow.name(caret.focus)
      ? inspectEntities(doc, current).paragraph(caret.focus)
      : undefined;
  if (ack) return;
  return (): Projection => {
    const { seq, journal, project, review, typing } = input;
    // A single formatted insertion can advance the confirmed frame just
    // like the server does. Full replay still owns rebases and undo/redo.
    const op = entries.length === 1 ? entries[0].action : undefined;
    if (
      op &&
      !reset &&
      !reject &&
      !pending.length &&
      (op.type === 'edit' ||
        (op.type === 'write' &&
          op.format &&
          !op.members &&
          !op.cut.length &&
          !op.hostReceipt &&
          !syncing &&
          op.base === seq))
    ) {
      const confirmed = advance(doc, current, op);
      return { confirmed, frame: confirmed, outstanding: [], retiredOps: [] };
    }
    if (!reset && !reject && !syncing && !review && !mine.size && !pending.length && entries.length > 1) {
      const confirmed = extendConfirmed(doc, current, seq, entries, advance, () =>
        project(journal.concat(entries.map((e) => e.action))),
      );
      return { confirmed, frame: confirmed, outstanding: [], retiredOps: [] };
    }
    const actions = (reset ? [] : journal).concat(entries.map((e) => e.action));
    const confirmed = project(actions);
    const { frame, outstanding, retiredOps } = replayPendingCommands(input, actions, confirmed);
    if (
      owner &&
      outstanding.length === remaining.length &&
      frame.model.seen.size === current.model.seen.size &&
      remaining.every((op) => frame.model.seen.has(op.id))
    ) {
      const restored = inspectEntities(doc, frame).ids.get(owner.id);
      if (
        restored?.position?.kind === 'body' &&
        restored.stamp === owner.stamp &&
        restored.position.sec === caret.focus.sec &&
        restored.position.para === caret.focus.para
      ) {
        return { frame, confirmed, outstanding, retiredOps, selection: caret, typing };
      }
    }
    return { frame, confirmed, outstanding, retiredOps };
  };
}

function replayPendingCommands(input: NativeBatch, actions: Action[], confirmed: Frame) {
  const {
    doc,
    project,
    inflight,
    joinedAt,
    batch: { remaining, reject },
  } = input;
  const outstanding: Action[] = [],
    retiredOps: Action[] = [];
  let frame = confirmed;
  for (const op of remaining) {
    let retired = reject?.id === op.id;
    if (!retired) {
      try {
        if (
          op.type === 'edit' &&
          actions
            .slice(op.base)
            .some(
              (a) =>
                a.actor !== op.actor &&
                (a.target === op.target || a.target === op.anchor?.target) &&
                a.type !== 'edit',
            )
        )
          throw Error('STALE_TARGET');
        const snapshot = doc.saveSnapshot();
        try {
          frame =
            (op.type === 'undo' || op.type === 'redo') && frame.model.commands.has(op.group)
              ? project([...actions, ...outstanding, op])
              : advance(doc, frame, op, op.base >= joinedAt);
        } catch (e) {
          doc.restoreSnapshot(snapshot, true);
          throw e;
        } finally {
          doc.discardSnapshot(snapshot);
        }
      } catch {
        // Do not discard an in-flight operation on a speculative conflict.
        // The sequencer may still confirm it or reject it explicitly.
        if (op.id === inflight) {
          outstanding.push(op);
          continue;
        }
        retired = true;
      }
    }
    if (!retired) {
      outstanding.push(op);
      continue;
    }
    retiredOps.push(op);
  }
  return { frame, outstanding, retiredOps };
}
