import { formatInputGuard } from "./integration/a-format-input-guard.js";
import { submitFormatDraft } from "./format-draft-submit.js";
import { mountFields } from "./format-dialog.js";
import type { Interaction } from "./interaction.js";
import type { FormatKind } from "./formatting.js";
import { editorFeedbackText } from "./editor-feedback-text.js";
import { closeEditorDialog, showDocumentEditingDialog } from "./editor-popup-focus.js";
import { f5Render, f5SliceEnabled } from "./f5-render-transaction.js";
import { knownDiagnosticError } from "./diagnostics/runtime.js";
import { documentFontNames } from "./font-provider.js";
import { nested } from "./model.js";

type FormatUI<T extends {revision: number}> = {
  document: Document;
  dialog: HTMLDialogElement;
  editor: Interaction;
  busy(): boolean;
  focus(): void;
  presentationTarget(): T;
  presentSafeCommand(before: T): void;
  closed(): void;
};

/** The modal owns the draft and the captured target for one open lifetime.
 * Keep submit admission identical for a pointer, Enter and a Host iframe. */
export function mountEditorFormat<T extends {revision: number}>(ui: FormatUI<T>) {
  const { document, dialog, editor, focus, presentationTarget, presentSafeCommand } = ui;
  const { adapter } = editor;
  const $ = <E extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as E;
  let embeddedFormatGuard: ReturnType<typeof formatInputGuard> | undefined;
  function format(kind: FormatKind) {
    try {
      const captured = editor.capture();
      adapter.assertEditable(captured.selection.focus);
      for (const target of editor.targets(captured.selection)) adapter.assertEditable(target.p);
      if (kind === "cell" && nested(captured.selection.focus))
        throw Error("Core API 미지원: 중첩 셀 속성 변경");
      const state = editor.formatState(kind, captured.selection);
      if(kind==='char')state.__documentFonts=documentFontNames(editor.adapter);
      $("format-title").textContent = {
        char: "글자 모양",
        paragraph: "문단 모양",
        cell: "셀 속성",
      }[kind];
      $("format-note").textContent =
        kind === "cell"
          ? "선택한 셀에 적용합니다. 공유선은 선택된 이웃 셀도 함께 변경하며, 비선택 셀에 영향이 생기면 거절합니다. 그림·그라데이션 채우기는 조회·편집을 지원하지 않습니다."
          : "변경한 속성만 적용합니다. 혼합 값과 빈 항목은 유지하며, 음영 없음과 흰색은 구분됩니다.";
      if (kind === "paragraph" && nested(captured.selection.focus))
        $("format-note").textContent =
          "선택한 자식 셀 문단에 변경한 속성만 적용합니다. 혼합 값과 빈 항목은 유지합니다.";
      const changes = mountFields($("fields"), kind, state);
      const form = $<HTMLFormElement>("format-form");
      const guard = embeddedFormatGuard ??= formatInputGuard(form, {deferPointerSubmit: true});
      guard.open();
      showDocumentEditingDialog(dialog);
      if(f5SliceEnabled)f5Render.open(dialog);
      ($("fields").querySelector("input,select") as HTMLElement)?.focus();
      form.onsubmit = (e) => {
        e.preventDefault();
        if (!dialog.open || ui.busy()) return;
        const before = presentationTarget();
        try {
          if (!submitFormatDraft(editor, kind, captured, guard, changes)) return;
        } catch (error) {
          knownDiagnosticError(error);
          $("format-note").textContent = editorFeedbackText(error);
          return;
        }
        closeEditorDialog(dialog);
        if (adapter.revision === before.revision) return;
        $("error").hidden = true;
        presentSafeCommand(before);
      };
    } catch (e) {
      knownDiagnosticError(e);
      $("error").textContent = editorFeedbackText(e);
      $("error").hidden = false;
      focus();
    }
  }
  $("cancel").onclick = () => {
    if(f5SliceEnabled&&dialog.open)f5Render.armClose(dialog);
    closeEditorDialog(dialog);
  };
  dialog.addEventListener("close", () => {
    if (dialog.open) {if(f5SliceEnabled)f5Render.closed(dialog,true);return;} // Never touch a reopened form.
    embeddedFormatGuard?.close();
    ui.closed();
  });
  return format;
}
