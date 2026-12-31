import type { Interaction } from "./interaction.js";
import type { CellPasteMode } from "./cell-paste-dialog.js";
import type { ClipboardRead } from "./clipboard-transport.js";
import type { clipboardMarkdownPlan, prepareClipboardPaste } from "./clipboard-paste.js";
import { editTarget } from "./edit-target.js";
import { selectedCutObject } from "./object-clipboard.js";
import { captureParentTableCut } from "./parent-table-cut.js";
import { captureCellBlockObjectCut } from "./cell-block-cut.js";
import { adoptPreparedHancomPaste } from "./hancom-paste-adoption.js";
import { clipboardPictureSize } from "./clipboard-image.js";
import type { PairDestination } from "./clipboard-envelope.js";
import { clipboardPair, pairRange } from "./clipboard-pair.js";

type Capture = ReturnType<Interaction["capture"]>;
type PasteSource = Awaited<ReturnType<typeof prepareClipboardPaste>>;
type PastePlan = Awaited<ReturnType<PasteSource["plan"]>>;
type Markdown = ReturnType<typeof clipboardMarkdownPlan>;

function assertFocus(focused: () => boolean) {
  if (!focused()) throw Error("클립보드 작업 중 편집기 포커스가 변경되었습니다.");
}

// Cut and paste mutate on completion. Returning to the same coordinates
// must not make a superseded write or read eligible to edit again.
function pendingClipboardEdit(editor: Interaction) {
  const { history, currentSelectionGeneration } = editor;
  const currentHistory = history.checkpoint();
  return () => !editor.adapter.transientEdit &&
    editor.currentSelectionGeneration === currentSelectionGeneration &&
    editor.history === history && currentHistory();
}

/** Capture the source synchronously while the browser copy/cut event is live.
 * Only the caller that observed a successful OS write may finish the cut. */
export function prepareClipboardWrite(
  editor: Interaction,
  captured: Capture,
  kind: "copy" | "cut",
  focused: () => boolean,
) {
  const { adapter } = editor;
  const { selection } = captured;
  const cut = kind === "cut";
  const currentCut = cut ? pendingClipboardEdit(editor) : undefined;
  const target = editTarget(editor, captured, {
    message: "클립보드 대기 중 문서 또는 선택이 변경되어 작업을 취소했습니다.",
    current: () => {
      assertFocus(focused);
      return currentCut?.() ?? true;
    },
  });
  const object = cut && selection.kind === "object" ? selectedCutObject(adapter, selection) : undefined;
  if (cut && !object) for (const { p } of editor.targets()) adapter.assertEditable(p);
  const cellBlockCut =
    cut && selection.kind === "cells"
      ? captureCellBlockObjectCut(
          adapter,
          selection,
          editor.cells(selection).map((c) => c.cellIdx),
        )
      : undefined;
  const parentTableCut = cut ? captureParentTableCut(adapter, selection) : undefined;
  const data = editor.copyClipboard();
  if (!data.text && !data.html) throw Error("복사할 영역을 선택하세요.");

  function afterWrite() {
    if (!cut) {
      target.assertCurrent();
      return;
    }
    target.apply((capture) =>
      editor.execute(
        object ? { type: "cut-object", source: object } : { type: "delete", backward: false },
        parentTableCut
          ? { ...capture, parentTableCut }
          : cellBlockCut
            ? { ...capture, cellBlockCut }
            : capture,
      ),
    );
  }
  return { data, assertCurrent: target.assertCurrent, afterWrite };
}

/** Waiting for a payload or a paste choice must not retarget an edit. Even a
 * round trip to the same caret invalidates this destination. All commands
 * below commit synchronously through the same captured edit target. */
export function clipboardPasteTarget(
  editor: Interaction,
  captured: Capture,
  context: {
    focused: () => boolean;
    available: () => boolean;
  },
) {
  const { adapter } = editor;
  const nativeDoc = adapter.doc;
  const currentPaste = pendingClipboardEdit(editor);
  const message = "붙여넣을 위치가 바뀌었습니다. 위치를 선택해 다시 붙여넣으세요.";
  const target = editTarget(editor, captured, {
    message,
    current() {
      assertFocus(context.focused);
      return context.available() && currentPaste();
    },
  });

  function assertDestination() {
    target.assertCurrent();
    if (adapter.scope !== "edit" || adapter.documentLocked) throw Error(message);
  }

  function validateAlternative(pair = false) {
    const { selection } = target.assertCurrent();
    if (pair) { if (!editor.hasMultipleSelectedCells(selection)) pairRange(editor, selection); return; }
    if (selection.kind !== "caret" && selection.kind !== "text")
      throw Error("텍스트를 붙일 위치에 커서를 두거나 텍스트를 선택하세요.");
    for (const { p } of editor.targets(selection)) {
      adapter.assertEditable(p);
      adapter.assertTextOnly(p);
      if (selection.kind === "text" && (p.kind === "body" ? adapter.hasBodyLayoutObject(p)
          : adapter.readModel("getControlTextPositions",p.sec,p.para,adapter.path(p)).length))
        throw Error("개체를 피해서 텍스트를 붙일 위치를 선택하세요.");
    }
  }

  return {
    nativeDoc,
    assertCurrent: target.assertCurrent,
    validateAlternative,
    canInsertPair() {
      target.assertCurrent();
      try { validateAlternative(true); return true; }
      catch { return false; } // Fall back to the original, separately guarded choices.
    },
    insertPair(text: string, images: NonNullable<ClipboardRead["image"]>[], order: "text-first" | "image-first",
        destination?:PairDestination) {
      validateAlternative(true);
      const structured = clipboardPair(editor, text, images, order, destination);
      target.apply((capture) => editor.execute({type: "paste", text, html: "", structured}, capture));
      return structured;
    },
    insertPicture(image: NonNullable<ClipboardRead["image"]>) {
      const size = clipboardPictureSize(image);
      target.apply((capture) =>
        editor.execute(
          {
            type: "picture",
            change: { action: "insert", file: image, ...size, placement: "inline", replaceSelection: true },
          },
          capture,
        ),
      );
    },
    insertText(text: string, markdown?: Markdown, cellPasteMode?: "content") {
      target.apply((capture) => editor.execute({ type: "paste", text, html: "", markdown, cellPasteMode }, capture));
    },
    insert(
      plan: PastePlan,
      cellPasteMode: CellPasteMode | undefined,
      prepareDisplay: Parameters<typeof adoptPreparedHancomPaste>[3],
    ) {
      const { data, markdown, prepared, fragment, mixedRange, nestedTable, sourceGrid } = plan;
      if (prepared) {
        assertDestination();
        adoptPreparedHancomPaste(editor, captured.selection, prepared, prepareDisplay, assertDestination);
        return;
      }
      target.apply((capture) =>
        editor.execute(
          {
            type: "paste",
            text: data.text,
            html: data.html,
            structured: sourceGrid ?? mixedRange ?? data.structured,
            cellPasteMode,
            responseSpacing: data.responseSpacing,
            markdown,
            mixedPicture: data.mixedPicture,
            nativeHancomRange: !!(fragment || mixedRange),
            hancomMixedBody: !!mixedRange && !nestedTable,
          },
          capture,
        ),
      );
    },
  };
}
