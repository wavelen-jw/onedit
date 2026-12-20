import type {ParentTableCut} from "./parent-table-cut.js";
import type {CellBlockObjectCut} from "./cell-block-cut.js";
import type {Selection, SelectionReference, ParagraphTarget} from "./model.js";
import type {TransactionOptions} from "./history.js";

export type ExecutionCapture = {
  documentId: string;
  revision: number;
  selection: Selection;
  paths?: SelectionReference;
  paragraphTargets?: ParagraphTarget[];
  cellBlockCut?: CellBlockObjectCut;
  parentTableCut?: ParentTableCut;
  // Drag operation targets may differ from the actual pointerdown selection.
  resizeSelectionBefore?: Selection;
  dropSelectionBefore?: Selection;
};

// Preparing is read-only. A missing plan is a no-op. Only the transaction
// owner may run apply, change the history stacks or publish the final selection.
export interface PreparedEdit {
  label: string;
  apply: () => Selection;
  completion: "anchor" | "move" | "break" | "structure" | "replace";
  restore?: Pick<TransactionOptions, "unchanged" | "undoSelection" | "redoSelection">;
}

export function prepared(
  label: string,
  apply: (() => Selection) | undefined,
  completion: PreparedEdit["completion"],
  restore?: PreparedEdit["restore"],
): PreparedEdit | undefined {
  return apply && {label, apply, completion, restore};
}
