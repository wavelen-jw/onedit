import type { Interaction } from './interaction.js';
import { inspectEntities, type EditGraph } from './edit-entities.js';
import { resizeHistorySelection, formatHistorySelection } from './history-selection.js';
import { followDrawing, type DrawingAddress } from './live-objects.js';
import { project, type EditorAction, type Model } from './live-model.js';
import { projectTextSelection } from './live-selection.js';
import { sameSelection } from './selection-identity.js';
import { sameTable, type Position, type Props, type Selection } from './model.js';
import type { Frame } from './live-edit.js';
import type { Flow } from './live-flow.js';

export type FrameChange = { frame: Frame; selection?: Selection; typing?: Props };
export type LocalTravel = { edit: EditorAction; redo: boolean };
type EditingState = ReturnType<Interaction['captureEditingState']>;

// Capture native owners before a command can reorder or remove them.
// The returned projection runs inside the caller's single reconcile transaction.
export function prepareFrameSelection(
  editor: Interaction,
  state: EditingState,
  before: Frame,
  graphic: DrawingAddress | undefined,
) {
  const { flow: old, model: prev } = before,
    a = editor.adapter,
    original = state.selection;
  const grouped = (p: Position) => {
    const k = old.name(p);
    return k && old.byName.get(k)!.starts.length > 1;
  };
  // A gap before the first letter is not a stable anchor on a paragraph
  // permutation. Bind it to the paragraph rather than its former neighbour.
  const owners =
    grouped(original.focus) || ('anchor' in original && original.anchor && grouped(original.anchor))
      ? inspectEntities(a.doc, { model: prev, flow: old })
      : undefined;

  return (result: FrameChange, travel?: LocalTravel, repeat?: Selection) => {
    const frame = result.frame;
    let interrupted = false;
    const { flow, model } = frame;
    let graph: EditGraph | undefined;
    const current = () => (graph ??= inspectEntities(a.doc, frame));
    const move = (p: Position, right = false) => {
      const k = old.name(p);
      const id = owners?.paragraph(p)?.id;
      if (id && k) {
        const q = current().ids.get(id)?.position;
        const name = q && flow.name(q);
        if (q && name && (k !== name || model.reordered.has(k) || prev.reordered.has(k))) {
          const part = (f: Flow, m: Model, key: string, pos: Position) => {
            const field = f.byName.get(key)!,
              n = f.index(key, pos),
              start = field.starts[n];
            return m.visible(key).slice(start, start + field.lengths[n]);
          };
          const from = part(old, prev, k, p),
            to = part(flow, model, name, q);
          return {
            ...q,
            offset: k === name ? project(p.offset, from, to, right) : Math.min(p.offset, to.length),
          };
        }
      }
      if (!k || !flow.byName.has(k)) return;
      return flow.point(k, project(old.offset(k, p), prev.visible(k), model.visible(k), right));
    };
    if (result.selection) {
      state.selection = result.selection;
      state.typing = result.typing ?? {};
      state.block = false;
    } else {
      // Paragraph moves preserve atom IDs too. The native owner maps
      // carets and field changes, never the interior of a live range.
      const text =
        original.kind === 'text'
          ? projectTextSelection(original, old, flow, move, (key) => ({
              was: prev.visible(key),
              now: model.visible(key),
            }))
          : undefined;
      const focus = text?.selection.focus ?? move(original.focus);
      const anchor = original.kind === 'cells' ? move(original.anchor) : undefined;
      const retained = graphic && followDrawing(a, current(), original.kind, graphic);
      if (retained) state.selection = retained;
      else if (text) {
        state.selection = text.selection;
        interrupted = text.interrupted;
      } else if (original.kind === 'table' && focus?.kind === 'cell')
        state.selection = { ...original, focus };
      else if (
        original.kind === 'cells' &&
        focus?.kind === 'cell' &&
        anchor?.kind === 'cell' &&
        sameTable(anchor, focus)
      )
        state.selection = { ...original, anchor, focus };
      else {
        // The old cell may have been removed, merged or split. Collapse
        // the block instead of applying the old selection to new cells.
        interrupted = original.kind === 'text' || original.kind === 'cells';
        const p = original.focus;
        const near = [...flow.byName.values()].find(
          (v) => v.position.sec === p.sec && v.position.para === p.para && v.position.kind === p.kind,
        );
        state.selection = {
          kind: 'caret',
          focus: focus ??
            near?.position ??
            flow.byName.values().next().value?.position ?? { kind: 'body', sec: 0, para: 0, offset: 0 },
        };
        state.block = false;
        if (!focus) state.typing = {};
      }
    }

    const collapsed =
      travel && !interrupted && original.kind === state.selection.kind
        ? resumeLocalSelection(editor, old, state, original, travel, repeat)
        : undefined;
    state.preferredX = undefined;
    a.validate(state.selection.focus);
    if (state.selection.kind === 'text' || state.selection.kind === 'cells')
      a.validate(state.selection.anchor);
    return { interrupted, collapsed };
  };
}

// The sender's selection is never a history bookmark for recipients.
function resumeLocalSelection(
  editor: Interaction,
  old: Flow,
  state: EditingState,
  original: Selection,
  travel: LocalTravel,
  repeat?: Selection,
) {
  let collapsed: Selection | undefined;
  const { edit, redo } = travel,
    sel = state.selection;
  if (repeat && original.kind === 'caret' && sameSelection(original, sel)) {
    state.selection = repeat;
    state.block = false;
    state.typing = {};
  } else if (
    original.kind === edit.kind &&
    old.name(original.focus) === edit.target &&
    old.offset(edit.target, original.focus) === edit.offset &&
    (!edit.anchor ||
      ('anchor' in original &&
        original.anchor &&
        old.name(original.anchor) === edit.anchor.target &&
        old.offset(edit.anchor.target, original.anchor) === edit.anchor.offset))
  ) {
    const kind = edit.command.type === 'line-spacing-step' ? 'paragraph-relative' : edit.command.type;
    const restore =
      kind === 'resize'
        ? resizeHistorySelection(sel)
        : kind === 'char' || kind === 'paragraph' || kind === 'char-relative' || kind === 'paragraph-relative'
          ? formatHistorySelection(kind, sel, () => editor.cells(sel).map((c) => c.cellIdx))
          : undefined;
    const resumed = redo ? restore?.redoSelection : restore?.undoSelection;
    if (resumed) {
      if (redo && (restore?.undoSelection.kind === 'text' || restore?.undoSelection.kind === 'cells'))
        collapsed = restore.undoSelection;
      state.selection = typeof resumed === 'function' ? resumed(sel) : resumed;
      state.block = false;
      state.typing = {};
    }
  }

  return collapsed;
}
