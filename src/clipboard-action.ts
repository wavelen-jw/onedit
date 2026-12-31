import { operationNotice } from "./editor-operation-notice.js";
import { clipboardPasteTarget, prepareClipboardWrite } from "./clipboard-edit.js";
import { hasHancomClipboardMetadata, pasteCompletion } from "./external-text-format.js";
import { latexSymbols } from "./latex-symbols.js";
import { inspectClipboardMarkdown, clipboardMarkdownPlan, prepareClipboardPaste } from "./clipboard-paste.js";
import { hasClipboardMarker } from "./clipboard-envelope.js";
import { pairChoices } from "./clipboard-pair.js";
import { tabularPaste } from "./tabular-paste.js";
import { confirmTabularPaste, confirmPreviousClipboard, choosePasteAlternative, PasteFormatUnavailable } from "./paste-format-fallback.js";
import { chooseCellPaste, type CellPasteMode } from "./cell-paste-dialog.js";
import { nestedTablePastePosition } from "./clipboard.js";
import {
  clipboardSupport,
  mayRestoreClipboardFocus,
} from "./clipboard-ui-state.js";
import { writeClipboard, type ClipboardRead, type NativePastePayload } from "./clipboard-transport.js";
import { activeWorkset } from "./active-workset.js";
import { hasOpenDialog } from "./dialog-support.js";
import { editorFeedbackText } from "./editor-feedback-text.js";
import { ClippedTextEdit, type Interaction } from "./interaction.js";
import { recordTableRefusal, UnsupportedTableOperation } from "./table-capability.js";
import { samePosition } from "./model.js";
import type { FileLifecycle } from "./file-lifecycle.js";
import type { mountPasteResult } from "./paste-result-ui.js";

type ClipboardUI = {
  document: Document;
  editor: Interaction;
  files: FileLifecycle;
  viewport: HTMLElement;
  openControl: HTMLInputElement;
  pasteResult: ReturnType<typeof mountPasteResult>;
  readonly composing: boolean;
  busy: boolean;
  focus(): void;
  paint(): void;
  refreshCopy(): void;
  publishBodyPaste(before: ReturnType<Interaction["capture"]>, eligible: boolean): void;
};

// Never reinterpret a stale destination, permission failure or arbitrary
// editor error as a request to paste text. Preserve native clipboard priority.
async function pasteAlternative(error: unknown, data: ClipboardRead, plain: boolean, markdown: boolean) {
  if (plain) throw error;
  const rich = data.html || data.structured || markdown;
  if (error instanceof PasteFormatUnavailable && (rich || error.alternativeText))
    return { refused: error, fallback: markdown ? undefined : await inspectClipboardMarkdown(data,false,true) };
  if (rich && error instanceof UnsupportedTableOperation &&
      ["clipboard-target-scope", "clipboard-owner-width", "clipboard-body-oversized-table"].includes(error.code))
    return { refused: new PasteFormatUnavailable(error.message), fallback: undefined };
  throw error;
}

/** Native, keyboard and menu commands share this one clipboard lifetime. Keep
 * capture and execution in the original event turn whenever no I/O is needed. */
export function createClipboardAction(ui: ClipboardUI) {
  const { document, editor, files, viewport, openControl, pasteResult, focus, paint, publishBodyPaste } = ui;
  const { adapter } = editor;
  const $ = (id: string) => document.getElementById(id)!;
  let clipboardWriteFailed = false;

  function showPasteResult(data: ClipboardRead, {
    plain, markdown, nativeTableApplied, distributed, pasteApplied,
  }: {plain: boolean; markdown: boolean; nativeTableApplied: boolean; distributed: string; pasteApplied: boolean}) {
    const markdownApplied = !!markdown && !plain;
    const detail = distributed || (nativeTableApplied ? "셀 안에 표 넣기 완료" : markdownApplied ? "마크다운 붙여넣기 완료" : data.image ? "클립보드 그림 삽입 완료"
      : data.mixedPicture ? "한/글 본문과 그림 붙여넣기 완료" : pasteCompletion(data));
    $("clipboard-status").textContent = pasteApplied ? distributed || `${plain ? "텍스트만" : "서식 포함"} 붙이기 · ${detail}` : "붙여넣기 · 문서 변경 없음";
    pasteResult.applied({ detail, changed: pasteApplied, formatted: !!(markdownApplied || data.image || data.structured || data.html),
      extensionMetadata: !nativeTableApplied && !markdownApplied && !data.structured && !hasClipboardMarker(data.html) && /hwpEditorBoardContent|data-hjsonver|hwpjson/i.test(data.html) });
  }

  return async function clipboardAction(
    kind: "copy" | "cut" | "paste" | "paste-text", native?: NativePastePayload, nativeCopy?: DataTransfer,
  ) {
    const selection = editor.selection;
    if (kind === "copy" && (selection.kind === "caret" ||
        selection.kind === "text" && samePosition(selection.anchor, selection.focus) &&
          !editor.hasSelectedBodyObjects(selection))) return;
    if (ui.composing || files.busy || hasOpenDialog(document)) {
      $("clipboard-status").textContent = "한글 조합·대화상자·문서 작업을 마친 뒤 사용하세요.";
      return;
    }
    if (ui.busy) {
      $("error").textContent = "클립보드 작업이 진행 중입니다.";
      $("error").hidden = false;
      return;
    }
    const initiator = document.activeElement;
    const isPaste = kind === "paste" || kind === "paste-text";
    const canceled = () => { $("clipboard-status").textContent = "붙여넣기 취소"; };
    let fallbackDialog = false;
    let osWriteCompleted = false;
    let pasteApplied = false;
    let restoreTarget: ReturnType<Interaction["capture"]> | undefined;
    // A read-only copy transitions the command controls to busy and back.
    // Its source text and overlay are already displayed. Edits, scrolls and
    // font changes publish through their own normal render paths while waiting.
    const copyDoc = adapter.doc, copyRevision = adapter.revision, copySelection = editor.currentSelectionGeneration;
    const showClipboardState = () => {
      if (kind === "copy" && activeWorkset(document) && adapter.doc === copyDoc &&
          adapter.revision === copyRevision && editor.currentSelectionGeneration === copySelection &&
          !files.busy && !ui.composing && !adapter.transientEdit) {
        ui.refreshCopy();
      } else {
        paint();
      }
    };
    ui.busy = true;
    try {
      showClipboardState();
      if (isPaste) pasteResult.start(kind === "paste-text");
      const captured = editor.capture();
      restoreTarget = captured;
      if (kind !== "copy") editor.assertVisibleTextEdit(captured.selection);
      const support = clipboardSupport(editor, kind === "paste-text" ? "paste" : kind);
      if (!support.supported) {
        // Known selection limits are admission decisions, not failed OS work.
        // Keep them explicit and do not enter a clipboard transport or Command.
        if (support.expectedUnsupported) {
          recordTableRefusal(document, new UnsupportedTableOperation("clipboard-scope", support.reason!), editor.selection);
          $("error").hidden = true;
        } else {
          $("error").textContent = support.reason!;
          $("error").hidden = false;
        }
        $("clipboard-status").textContent = "현재 선택에서는 클립보드 명령을 사용할 수 없습니다.";
        if (isPaste) pasteResult.failed(support.reason!, false);
        return;
      }
      $("error").hidden = true;
      const status = $("clipboard-status");
      status.textContent = "클립보드 처리 중";
      if (isPaste) {
        const target = clipboardPasteTarget(editor, captured, {
          focused: () => document.hasFocus(),
          available: () => !ui.composing && !files.busy && !hasOpenDialog(document),
        });
        let plain = kind === "paste-text";
        const dest = captured.selection;
        const dismiss = native ? undefined : operationNotice(document, "클립보드 권한을 확인하고 있습니다.");
        const source = await prepareClipboardPaste(editor, captured, plain, native, target.assertCurrent).finally(dismiss);
        target.assertCurrent();
        if (clipboardWriteFailed) {
          fallbackDialog = true;
          if (!await confirmPreviousClipboard(document)) {
            return canceled();
          }
          target.assertCurrent();
          clipboardWriteFailed = false;
        }
        let { data, refused } = source;
        let markdown: ReturnType<typeof clipboardMarkdownPlan>;
        let nativeTableApplied = false;
        let distributed = "";
        if (data?.image) {
          target.insertPicture(data.image);
        } else if (!plain && data && !data.structured && !data.html && !data.markdown &&
            dest.focus.kind === "cell" && !dest.focus.textbox && data.text.includes("\t")) {
          try {
            const text = latexSymbols(data.text);
            const plan = tabularPaste(editor, dest, text);
            if (!plan.changed) {
              $("clipboard-status").textContent = "붙여넣기 · 같은 값이므로 문서 변경 없음";
              pasteResult.applied({detail:"같은 값이므로 문서 변경 없음", changed:false, formatted:false, extensionMetadata:false});
              return;
            }
            if (plan.overwrites) {
              fallbackDialog = true;
              if (!await confirmTabularPaste(document, plan)) {
                return canceled();
              }
            }
            target.assertCurrent();
            target.insertText(text, undefined, "content");
            distributed = `${plan.height}행 ${plan.width}열에 나누어 붙이기 완료`;
          } catch (error) {
            if (!(error instanceof PasteFormatUnavailable) || dest.kind !== "caret" && dest.kind !== "text") throw error;
            refused = error;
          }
        } else if (data) {
          try {
            markdown = await inspectClipboardMarkdown(data, plain);
            target.assertCurrent();
            const plan = await source.plan(markdown);
            let cellPasteMode: CellPasteMode | undefined;
            if (plan.sourceGrid) {
              target.assertCurrent();
              fallbackDialog = true;
              cellPasteMode = await chooseCellPaste(document, !!nestedTablePastePosition(dest));
              if (!cellPasteMode) {
                return canceled();
              }
            }
            target.insert(plan, cellPasteMode, next => files.ui.prepareDisplay?.(next, true));
            nativeTableApplied = cellPasteMode === "nested";
          } catch (e) {
            const alternative = await pasteAlternative(e, data, plain, !!markdown);
            target.assertCurrent();
            refused = alternative.refused;
            const { fallback } = alternative;
            if (fallback) {
              try {
                target.insertText(data.text, fallback);
                markdown = fallback;
                refused = undefined;
              } catch (retryError) {
                if (!(retryError instanceof PasteFormatUnavailable)) throw retryError;
                refused = retryError;
              }
            }
          }
        }
        if (refused) {
          const text = refused.alternativeText ?? data?.plainAlternative ?? data?.text;
          const hancomFile = !plain && files.ui.standalone && hasHancomClipboardMetadata(native?.html ?? data?.html ?? "");
          if (plain || (!text && !hancomFile)) {
            const message = "이 형식은 붙일 수 없고, 클립보드에 대신 붙일 텍스트도 없습니다.";
            pasteResult.failed(message, false);
            $("clipboard-status").textContent = "붙여넣지 않음";
            return;
          }
          // Never offer a partial group if one captured file fails validation.
          let images: NonNullable<ClipboardRead["image"]>[] | undefined;
          if (!hancomFile && refused.canCombine && target.canInsertPair()) {
            try {
              if (refused.alternativeImages) images = await refused.alternativeImages();
              else if (refused.alternativeImage) images = [await refused.alternativeImage()];
            } catch { /* The independent plain text choice is still available. */ }
          }
          const pair = !!images;
          const options = images && text ? pairChoices(editor,text,images) : undefined;
          if (!hancomFile) target.validateAlternative(pair);
          $("clipboard-status").textContent = "";
          fallbackDialog = true;
          restoreTarget = captured;
          const fileOption = hancomFile ? { canPasteText: !!text, open: () => {
            // The browser requires the original click for the standard chooser.
            // Selection and unsaved work are handled by the existing file open.
            openControl.click();
          } } : undefined;
          const choice = await choosePasteAlternative(document,
            markdown || data?.mixedPicture || refused.alternativeText && !data?.html ? editorFeedbackText(refused) : undefined,
            fileOption, images ? images.length>1 ? "group" : "both" : refused.alternativeImage ? "image" : false, options);
          if (choice === "cancel") return canceled();
          target.validateAlternative(pair);
          if (choice !== "text") {
            if (choice === "image") {
              if (!refused.alternativeImage) return canceled();
              const image = images?.[0] ?? await refused.alternativeImage();
              target.insertPicture(image);
              data = { text: "", html: "", image };
            } else {
              if (!images || !text || (options?.cells && options.selected===undefined)) return canceled();
              const structured = target.insertPair(text, images, choice, options?.selected);
              data = { text, html: "", structured };
              distributed = "텍스트와 그림 붙여넣기 완료";
            }
          } else {
            if (!text) return;
            plain = true;
            data = {text, html: ""};
            pasteResult.start(true);
            target.insertText(text);
          }
        }
        if (!data) return;
        pasteApplied = adapter.revision !== captured.revision;
        if (adapter.doc !== target.nativeDoc) files.ui.change(true);
        else publishBodyPaste(captured, !data.image);
        // Render preserves the previous scroll position. Follow the committed
        // caret after a multi-page paste, just as keyboard input does.
        if (pasteApplied && editor.selection.kind === "caret")
          document.dispatchEvent(new CustomEvent("rhwp:reveal-selection"));
        showPasteResult(data, {
          plain, markdown: !!markdown, nativeTableApplied, distributed, pasteApplied,
        });
      } else {
        const source = prepareClipboardWrite(editor, captured, kind, () => document.hasFocus());
        if (nativeCopy) source.assertCurrent();
        const path = await writeClipboard(source.data, kind, nativeCopy);
        osWriteCompleted = true;
        clipboardWriteFailed = false;
        source.afterWrite();
        if (kind === "cut") files.ui.change(true);
        $("clipboard-status").textContent =
          `${path} ${kind === "cut" ? "잘라내기" : "복사"} 완료`;
      }
      restoreTarget = editor.capture();
    } catch (e) {
      if (e instanceof UnsupportedTableOperation && !pasteApplied && !osWriteCompleted) {
        recordTableRefusal(document, e, editor.selection);
        $("error").hidden = true;
        $("clipboard-status").textContent = editorFeedbackText(e);
        return;
      }
      if (isPaste) {
        pasteResult.failed(e, pasteApplied);
        $("error").hidden = !(e instanceof ClippedTextEdit);
        if (e instanceof ClippedTextEdit) $("error").textContent = e.message;
      } else {
        if (!osWriteCompleted) clipboardWriteFailed = true;
        $("error").textContent = `클립보드 작업 실패: ${editorFeedbackText(e)}`;
        $("error").hidden = false;
      }
      $("clipboard-status").textContent = kind === 'cut' && osWriteCompleted
        ? '클립보드 기록 완료 · 잘라내기 취소 (클립보드 내용은 유지됩니다.)'
        : pasteApplied ? "붙여넣기 명령 이후 오류 · 결과 확인 필요" : "클립보드 작업 취소";
    } finally {
      ui.busy = false;
      showClipboardState();
      if (
        mayRestoreClipboardFocus(document, fallbackDialog && document.activeElement === viewport ? viewport : initiator, restoreTarget, () =>
          editor.capture(),
        )
      )
        focus();
    }
  };
}
