import type { Props, Selection } from "./model.js";

export interface EditingState {
  selection: Selection;
  typing: Props;
  block: boolean;
  preferredX: number | undefined;
}

interface EditingSurface {
  captureEditingState(): EditingState;
  restoreEditingState(state: EditingState): void;
  readonly adapter: {readonly documentId: string; readonly doc: object; readonly revision: number};
  readonly history: object;
}

/**
 * Synchronous UI edits only. History owns document rollback and Redo. Use
 * the normal setter on failure so stale paste requests cannot come back
 * to life when the visible selection returns to the same position.
 */
export function withSelectionRollback(
  editor: EditingSurface,
  edit: (before: {selection: Selection; typing: Props}) => undefined,
) {
  const {adapter, history} = editor;
  const {documentId, doc, revision} = adapter;
  const state = editor.captureEditingState();
  try {
    edit(state);
  } catch (error) {
    if (editor.adapter === adapter && editor.history === history &&
        adapter.documentId === documentId && adapter.doc === doc && adapter.revision === revision) {
      editor.restoreEditingState(state);
    }
    throw error;
  }
}
