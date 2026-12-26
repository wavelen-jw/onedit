import type { HwpDocument as Doc } from '../development/core/rhwp.js';
import { must, anchoredEdit, type Model, type Action, type Entry } from './live-model.js';
import type { Frame, Origin } from './live-edit.js';
type Start = typeof import('./live-edit.js').startFrame;
type Apply = typeof import('./live-edit.js').advance;

// An inverse splice restores text and runs, but Core can regenerate page
// line data that was absent or different in the initial package. Save one
// transient checkpoint on replay, only when the plain prefix has an Undo.
// Keep validating every action and retain inactive atoms for stable redo.
export function withTextOrigin<T>(
  d: Doc,
  actions: Action[],
  run: (after: (op: Action, model: Model) => void) => T,
): T {
  const first = actions.find(
    (op) => op.type === 'undo' || op.type === 'edit' || (op.type === 'write' && op.format),
  );
  if (first?.type !== 'undo') return run(() => {});
  const original = d.saveSnapshot();
  try {
    return run((op, model) => {
      if (op.type === 'undo' && model.backAtTextOrigin())
        must(JSON.parse(d.restoreSnapshot(original, true)).ok, 'ORIGIN_RESTORE');
    });
  } finally {
    d.discardSnapshot(original);
  }
}

// Selective undo of a native command needs a fresh projection: restoring a
// participant's old document would erase newer work. The origin is one native
// snapshot, never a file per operation. Re-run the original scalar operations
// in order, omitting only withdrawn commands and retired, inactive branches.
export function projectActions(d: Doc, origin: Origin, actions: Action[], startFrame: Start, advance: Apply) {
  return withTextOrigin(d, actions, (after) => replayJournal(d, origin, actions, after, startFrame, advance));
}
function replayJournal(
  d: Doc,
  origin: Origin,
  actions: Action[],
  after: (op: Action, model: Model) => void,
  startFrame: Start,
  advance: Apply,
) {
  const inactive = new Set<string>();
  for (const op of actions) {
    if (op.type === 'undo') inactive.add(op.group);
    if (op.type === 'redo') inactive.delete(op.group);
  }
  let f = startFrame(origin);
  const displaced = new Set<string>();
  for (const op of actions) {
    // A cold replay without withdrawn predecessors must match every byte of
    // the recorded witness. Only a deliberately different history projection
    // may compare by owner set, still bound to the same logical endpoints.
    if (op.type === 'edit' && inactive.has(op.id)) displaced.add(op.id);
    if ((op.type === 'undo' || op.type === 'redo') && f.model.commands.has(op.group)) {
      if ((op.type === 'undo') === inactive.has(op.group)) displaced.delete(op.group);
      else displaced.add(op.group);
    }
    if (
      (op.type === 'edit' && inactive.has(op.id)) ||
      ((op.type === 'undo' || op.type === 'redo') && f.model.commands.has(op.group))
    ) {
      f.model.apply(op, true, true);
      continue;
    }
    if (!f.model.fields.has(op.target) && !anchoredEdit(op)) {
      must(inactive.has(op.group), 'DEPENDENT_EDIT');
      f.model.apply(op, true, true);
      continue;
    }
    f = advance(d, f, op, true, true, displaced.size > 0);
    after(op, f.model);
  }
  return f;
}


// Advance only the exact confirmed continuation of a clean observer. We never
// replay a local proposal on this path. Moving a base, withdrawing an edit, or
// changing the set of owners requires projection from the original snapshot.
export function extendConfirmed(
  d: Doc, current: Frame, sequence: number, entries: readonly Entry[],
  advance: Apply, projectFromOrigin: () => Frame,
): Frame {
  if (entries.length < 2 || current.model.seen.size !== sequence ||
      !entries.every(({seq,action:op}, i) => seq === sequence + i + 1 && op.base === seq - 1 && (
        op.type === 'edit' ? op.record?.v === 1 && !op.committed && !op.batch && !op.hostReceipt :
        op.type === 'write' && !!op.format && !op.cut.length && !op.members && !op.hostReceipt && !op.paste
      ))) return projectFromOrigin();

  // One copy for the whole run. advance has the same strict owner and
  // effect checks used by cold replay. The caller owns a single rollback
  // boundary, including when the cold verification itself fails.
  let frame = {model: current.model.copy(), flow: current.flow};
  try {
    for (const {action} of entries) frame = advance(d, frame, action, true, true);
    return frame;
  } catch {
    // Restore the original before any further work. No partial result, undo
    // group, or acknowledgement is published until the transaction returns.
    return projectFromOrigin();
  }
}
