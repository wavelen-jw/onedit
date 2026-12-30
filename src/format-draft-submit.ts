import type { Interaction } from "./interaction.js";
import type { Command, Props } from "./model.js";
import type { ParagraphListChange } from "./paragraph-lists.js";
import { paragraphAdjustmentCommand, type ParagraphAdjustment } from "./paragraph-adjustments.js";
import { cellPhysicalBorderKey } from "./cell-block-scope.js";
import { editTarget } from "./edit-target.js";
import type { formatInputGuard } from "./integration/a-format-input-guard.js";

// Per-guard synchronous lock; all compatibility exports share this one instance.
const submittingFormats = new WeakSet<ReturnType<typeof formatInputGuard>>();
// Validation precedes Command; only success consumes the correctable draft.
export function submitFormatDraft(
  editor: Interaction,
  kind: "char" | "paragraph" | "cell",
  captured: ReturnType<Interaction["capture"]>,
  guard: ReturnType<typeof formatInputGuard>,
  read: () => Props,
  readList?: () => ParagraphListChange | undefined,
  readAdjustment?: () => ParagraphAdjustment | undefined,
  cellBlock = false,
  execute: (command:Command,target:ReturnType<Interaction["capture"]>)=>void = (command,target)=>editor.execute(command,target),
  localCellCapture = false,
  tablePlacement?: Extract<Command, {type: "table-object"}>,
  physicalBorders = false,
) {
  if (!guard.ready() || submittingFormats.has(guard)) return false;
  const target = editTarget(editor, captured, {
    message: "대화상자 대상 문서 또는 선택이 변경되었습니다. 취소 후 다시 열어 주세요.",
    coalesceCellCaret: localCellCapture && kind === "cell" && !cellBlock,
  });
  target.assertCurrent();
  submittingFormats.add(guard);
  try {
    const props = read(); // Invalid drafts stay retryable and never consume History.
    const list = readList?.();
    const adjustment = readAdjustment?.();
    if(adjustment && (list || Object.keys(props).length)) throw Error("문단마다 다른 값을 조절 중입니다. 증감을 먼저 적용하거나 0으로 되돌린 후 다른 서식을 적용하세요.");
    if (adjustment || list || Object.keys(props).length || tablePlacement) {
      const command: Command = adjustment ? paragraphAdjustmentCommand(adjustment)
        : list ? { type: "paragraph-list", list, props }
        : tablePlacement && !Object.keys(props).length ? tablePlacement
        : kind === "cell" && cellBlock ? { type: kind, props, cellScope: "block" }
        : kind === "cell" && physicalBorders && Object.keys(props).some(key => cellPhysicalBorderKey.test(key))
          ? {type: kind, props, cellScope: "physical"}
        : { type: kind, props };
      target.apply(capture => execute(command, capture));
    }
    guard.consume();
    return true;
  } finally {
    // A refusal never reopens/resets the IME guard. A later retry must still pass
    // ready() and the original document/revision/selection checks above.
    submittingFormats.delete(guard);
  }
}
