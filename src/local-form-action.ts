// Local commands must not depend on permission to submit a web form.
// Chromium also activates the default button on Enter in a single-line
// input. Cancel that click's default so it cannot dispatch a second submit.
export function bindLocalFormAction(form: HTMLFormElement, run: (button: HTMLElement | null) => void) {
  form.addEventListener("click", event => {
    if (event.defaultPrevented || !(event.target instanceof Element)) return;
    const button = event.target.closest("button");
    if (!button || button.type !== "submit" || button.form !== form || button.matches(":disabled")) return;
    event.preventDefault();
    run(button);
  });
  // Keep requestSubmit() and keyboard/accessibility submit events local too.
  form.addEventListener("submit", event => {
    if (event.defaultPrevented) return;
    event.preventDefault();
    run(event.submitter);
  });
}
