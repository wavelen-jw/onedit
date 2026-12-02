import { editTarget } from "./edit-target.js";
import { bindModalNavigation, closeEditorDialog, showDocumentEditingDialog } from "./editor-popup-focus.js";
import type { Interaction } from "./interaction.js";

export function mountInlinePictureDelete(document: Document, editor: Interaction, ports: {
  busy(): boolean;
  safe(action: () => void, visibleBodyEdit?: boolean): void;
  error(error: unknown): void;
}) {
  const dialog = document.createElement("dialog");
  dialog.id = "inline-picture-delete";
  dialog.setAttribute("role", "alertdialog");
  dialog.setAttribute("aria-labelledby", "inline-picture-delete-title");
  dialog.setAttribute("aria-describedby", "inline-picture-delete-question");
  dialog.innerHTML = `
    <form>
      <h2 id="inline-picture-delete-title">지우기</h2>
      <p id="inline-picture-delete-question">[그림]을 지울까요?</p>
      <menu>
        <button type="submit" autofocus>지움</button>
        <button type="button">취소</button>
      </menu>
    </form>`;
  document.body.append(dialog);
  const form = dialog.querySelector("form")!;
  const cancel = dialog.querySelector<HTMLButtonElement>('button[type="button"]')!;
  bindModalNavigation(form, dialog);

  let apply: (() => void) | undefined;
  cancel.onclick = () => closeEditorDialog(dialog);
  dialog.addEventListener("close", () => { if (!dialog.open) apply = undefined; });
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!dialog.open || !apply || ports.busy()) return;
    const action = apply;
    apply = undefined;
    closeEditorDialog(dialog);
    ports.safe(action, true);
  });
  form.addEventListener("keydown", event => {
    if (!dialog.open || event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229 ||
        event.ctrlKey || event.metaKey || event.shiftKey || event.getModifierState("AltGraph")) return;
    const key = event.key.toLowerCase();
    if (key !== "y" && key !== "n") return;
    event.preventDefault();
    if (key === "y") form.requestSubmit();
    else closeEditorDialog(dialog);
  });

  return (backward: boolean, repeat = false): boolean => {
    const selection = editor.selection;
    if (selection.kind !== "caret" || selection.focus.kind !== "body") return false;
    const a = editor.adapter;
    const start = {...selection.focus, offset: selection.focus.offset - Number(backward)};
    try {
      if (start.offset < 0 || start.offset >= a.length(start)) return false;
      // A text character advances the text offset. Only a logical slot with
      // an unchanged text offset can be an inline picture.
      const offset = start.offset;
      if (a.textOffset(start) !== a.textOffset(start, offset + 1) ||
          !a.inlinePictures(start).some(picture => picture.offset === offset)) return false;
      if (repeat || dialog.open || ports.busy()) return true;
      a.assertEditable(start);
      const target = editTarget(editor, editor.capture(), {
        message: "문서나 삭제 위치가 변경되었습니다. 그림 지우기를 다시 실행하세요.",
      });
      apply = () => target.apply(capture => editor.execute({type: "delete", backward}, capture));
      showDocumentEditingDialog(dialog);
    } catch (error) {
      ports.error(error);
    }
    return true;
  };
}
