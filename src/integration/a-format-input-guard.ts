import { requestEditorSubmit } from "../local-form-action.js";
import { sameEditTarget as sameFormatTarget } from "../edit-target.js";
export { sameFormatTarget };

type FormatInputOptions = {
  view?: {root: HTMLElement; owns: (target: EventTarget | null) => boolean};
  deferPointerSubmit?: boolean;
};

// Modal-local input state; never changes the editor's IME or document history.
export function formatInputGuard(form: HTMLElement, {view, deferPointerSubmit}: FormatInputOptions = {}) {
  const life = new AbortController();
  const doc = form.ownerDocument, win = doc.defaultView;
  const dialog = form.closest("dialog");
  const nativeForm = deferPointerSubmit && win && form instanceof win.HTMLFormElement ? form : undefined;
  const on = <K extends keyof HTMLElementEventMap>(type: K, action: (event: HTMLElementEventMap[K]) => void, capture = false) => {
    (view?.root ?? form).addEventListener(type, event => {
      if (!view || view.owns(event.target)) action(event);
    }, {capture, signal: life.signal});
  };
  let cancelDraft: (() => void) | undefined;
  let allowNativeCancel: (() => boolean) | undefined;
  let composing = false,
    settling = false,
    consumed = true,
    generation = 0;
  let pendingSubmit: HTMLButtonElement | undefined;
  const ready = () => !consumed && !composing && !settling;
  const clearSubmit = () => { pendingSubmit = undefined; };
  on("compositionstart", () => {
    clearSubmit();
    composing = true;
  });
  on("compositionend", () => {
    composing = false;
    settling = true;
    const current = generation;
    setTimeout(() => {
      if (generation !== current) return;
      settling = false;
      const submitter = pendingSubmit;
      clearSubmit();
      if (nativeForm && submitter && dialog?.open && dialog.contains(doc.activeElement) && doc.hasFocus() && ready() &&
          submitter.form === nativeForm && !submitter.matches(":disabled"))
        requestEditorSubmit(nativeForm, submitter);
    }, 0);
  });
  if (nativeForm && dialog && win) {
    // Blurring an IME field can end composition just before the click submits.
    // Keep only the explicit pointer intent until the final input has settled.
    on("click", (e) => {
      if (consumed || (!composing && !settling) || !dialog.open || e.defaultPrevented ||
          !e.isTrusted || !e.cancelable || e.button !== 0 || e.detail === 0 ||
          !(e.target instanceof win.Element)) return;
      const submitter = e.target.closest("button[type='submit']");
      if (!(submitter instanceof win.HTMLButtonElement) || submitter.form !== nativeForm ||
          submitter.matches(":disabled")) return;
      e.preventDefault();
      pendingSubmit = submitter;
    }, true);
    on("pointerdown", clearSubmit, true);
    on("keydown", clearSubmit, true);
    win.addEventListener("blur", clearSubmit, {signal: life.signal});
  }
  on(
    "keydown",
    (e) => {
      const ime = e.isComposing || e.keyCode === 229 || composing || settling;
      if ((e.key === "Enter" && (ime || e.repeat)) || (e.key === "Escape" && ime)) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );
  // Native dialog cancellation is a separate event from keydown. Object
  // dialogs must not lose their draft when Escape belongs to an active IME.
  // Reuse the same local state/settling boundary as confirmation; never reset
  // the editor IME or alter the captured target/History to keep a modal open.
  dialog?.addEventListener("cancel", (e) => {
    if (composing || settling || allowNativeCancel?.() === false) {
      e.preventDefault();
    } else if (!e.defaultPrevented && cancelDraft) {
      e.preventDefault();
      cancelDraft();
    }
  }, {signal: life.signal});
  return {
    bindCancel(button: HTMLButtonElement, close: () => void, canCancelNative?: () => boolean) {
      cancelDraft = close;
      allowNativeCancel = canCancelNative;
      button.addEventListener("click", () => close(), {signal: life.signal});
    },
    open() {
      generation++;
      clearSubmit();
      composing = settling = consumed = false;
    },
    close() {
      generation++;
      clearSubmit();
      composing = settling = false;
      consumed = true;
    },
    ready,
    consume() {
      clearSubmit();
      consumed = true;
    },
    dispose() { life.abort(); generation++; },
  };
}
export function isCurrentPointerTarget(
  node: Node, busy: boolean, target: Parameters<typeof sameFormatTarget>[0],
  capture: () => typeof target,
) {
  return !busy && node.isConnected && sameFormatTarget(target, capture());
}
