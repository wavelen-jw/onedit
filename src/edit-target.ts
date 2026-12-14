import type { Interaction } from "./interaction.js";
import type { Selection } from "./model.js";
import { captureDocumentVersion } from "./document-version.js";
import { sameSelection, sameSelectionReference } from "./selection-identity.js";

type SelectionStamp = { documentId: string; revision: number; selection: Selection };
type Capture = ReturnType<Interaction["capture"]>;

export function sameEditTarget(expected: SelectionStamp, current: SelectionStamp) {
  return expected.documentId === current.documentId &&
    expected.revision === current.revision &&
    sameSelection(expected.selection, current.selection);
}

/** Keep preparation outside History. Recheck the live target before a synchronous
 * Command or prepared document adoption, which owns the existing History entry. */
export function editTarget(editor: Interaction, expected: Capture, options: {
  message: string;
  coalesceCellCaret?: boolean;
  current?: () => boolean;
}) {
  const version = captureDocumentVersion(editor.adapter);
  function checkContext() {
    if (!version.current(editor.adapter) ||
        expected.documentId !== version.documentId || expected.revision !== version.revision ||
        options.current?.() === false)
      throw Error(options.message);
  }

  function assertCurrent() {
    checkContext();
    const current = editor.capture(options.coalesceCellCaret);
    if (!sameEditTarget(expected, current) ||
        !sameSelectionReference(expected.paths, current.paths))
      throw Error(options.message);
    checkContext();
    return current;
  }

  return {
    assertCurrent,
    apply<T>(run: (target: Capture) => T): T {
      assertCurrent();
      return run(expected);
    },
  };
}
