import { editTarget } from "./edit-target.js";
import { bindModalNavigation, closeEditorDialog, showDocumentEditingDialog } from "./editor-popup-focus.js";
import type { Interaction } from "./interaction.js";
import type { Command } from "./model.js";
import { bodyTableSlots } from "./table-capability.js";
import { assertInlineTableRemoval } from "./body-selection.js";

export function mountObjectDeleteConfirmation(document: Document, editor: Interaction, ports: {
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
        <button type="submit" class="popup-destructive" autofocus>지움</button>
        <button type="button">취소</button>
      </menu>
    </form>`;
  document.body.append(dialog);
  const form = dialog.querySelector("form")!;
  const question = dialog.querySelector<HTMLParagraphElement>("#inline-picture-delete-question")!;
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

  const show = (prompt: string, command: Command, message: string) => {
    const target = editTarget(editor, editor.capture(), { message });
    question.textContent = prompt;
    apply = () => target.apply(capture => editor.execute(command, capture));
    showDocumentEditingDialog(dialog);
  };

  const adjacentObject = (backward: boolean, repeat = false): boolean => {
    const selection = editor.selection;
    if (selection.kind !== "caret") return false;
    if (selection.focus.kind === "cell") {
      try {
        const target = editor.inlineCellTableDeleteTarget(backward);
        if (!target) return false;
        if (!repeat && !dialog.open && !ports.busy()) {
          show("[표]를 지울까요?", {type:"delete", backward, confirmedCellTable:target.table.controlIndex},
            "문서나 삭제 위치가 변경되었습니다. 표 지우기를 다시 실행하세요.");
        }
      } catch (error) {
        ports.error(error);
      }
      return true;
    }
    const a = editor.adapter;
    const start = {...selection.focus, offset: selection.focus.offset - Number(backward)};
    try {
      if (start.offset < 0 || start.offset >= a.length(start)) return false;
      // Text advances the physical text offset. A zero-advance logical
      // position must resolve to the adjacent object before confirmation.
      const offset = start.offset;
      if (a.textOffset(start) !== a.textOffset(start, offset + 1)) return false;
      const table = bodyTableSlots(a,start).find(t=>t.offset===offset);
      if (!table && !a.inlinePictures(start).some(picture => picture.offset === offset)) return false;
      if (repeat || dialog.open || ports.busy()) return true;
      a.assertEditable(start);
      if (table) assertInlineTableRemoval(a,start,table.controlIndex);
      show(table ? "[표]를 지울까요?" : "[그림]을 지울까요?", {type: "delete", backward},
        "문서나 삭제 위치가 변경되었습니다. 개체 지우기를 다시 실행하세요.");
    } catch (error) {
      ports.error(error);
    }
    return true;
  };
  const lineEnd = (repeat: boolean): boolean => {
    try {
      const targets = editor.lineEndObjectTargets();
      if (!targets) return false;
      if (!repeat && !dialog.open && !ports.busy()) {
        const names = targets.labels.map(label => `[${label}]`).join(", ");
        const prompt = targets.indices.length === 1 ? `${names}${targets.labels[0] === '표' ? '를' : '을'} 지울까요?`
          : `줄에 포함된 개체 ${targets.indices.length}개(${names})를 지울까요?`;
        show(prompt, {type: "delete-line-end", confirmedObjectIndices: targets.indices},
          "문서나 삭제 위치가 변경되었습니다. 줄 끝 지우기를 다시 실행하세요.");
      }
    } catch (error) {
      ports.error(error);
    }
    return true;
  };
  return {adjacentObject, lineEnd};
}
