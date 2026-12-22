// Local commands must not depend on permission to submit a web form.
// Chromium also activates the default button on Enter in a single-line
// input. Cancel that click's default so it cannot dispatch a second submit.
function interceptButton(form: HTMLFormElement, run: (button: HTMLButtonElement) => void) {
  form.addEventListener("click", event => {
    if (event.defaultPrevented || !(event.target instanceof Element)) return;
    const button = event.target.closest("button");
    if (!button || button.type !== "submit" || button.form !== form || button.matches(":disabled")) return;
    event.preventDefault();
    run(button);
  });
}

export function bindLocalFormAction(form: HTMLFormElement, run: (button: HTMLElement | null) => void) {
  interceptButton(form, run);
  // Keep requestSubmit() and keyboard/accessibility submit events local too.
  form.addEventListener("submit", event => {
    if (event.defaultPrevented) return;
    event.preventDefault();
    run(event.submitter);
  });
}

// A sandbox can suppress native form submission before the submit event.
// Keep the existing submit listeners (including capture-phase validation),
// but never ask the embedded browser to send a form or navigate.
export function requestEditorSubmit(form: HTMLFormElement, button?: HTMLButtonElement) {
  const view = form.ownerDocument.defaultView;
  if (!view || !form.isConnected || (button && (button.form !== form || button.matches(":disabled")))) return;
  if (view.parent === view) return form.requestSubmit(button);
  if (!form.noValidate && !button?.formNoValidate && !form.reportValidity()) return;
  const accepted = form.dispatchEvent(new view.SubmitEvent("submit", {bubbles: true, cancelable: true, submitter: button ?? null}));
  // A dialog-method form normally closes only after an uncancelled submit.
  if (accepted && form.method === "dialog") {
    const dialog = form.closest("dialog");
    if (dialog?.open) dialog.close(button?.value);
  }
}

// Delegate once so lazy dialogs, panels and toolbar overflow use the same
// path. Existing click handlers (including IME deferral) have first refusal.
export function bindEmbeddedEditorForms(doc: Document) {
  const view = doc.defaultView;
  if (!view || view.parent === view) return;
  doc.addEventListener("click", event => {
    if (event.defaultPrevented || !(event.target instanceof view.Element)) return;
    const button = event.target.closest("button");
    if (!button || button.type !== "submit" || !button.form || button.matches(":disabled")) return;
    event.preventDefault();
    requestEditorSubmit(button.form, button);
  });
}
