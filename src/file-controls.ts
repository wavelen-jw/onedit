import { hasOpenDialog } from "./dialog-support.js";
import type { FileLifecycle } from "./file-lifecycle.js";

/** File choosers keep their own request identity and focus. Policy and the
 * decision to publish a new document stay with FileLifecycle. */
export function mountFileControls(document: Document, files: FileLifecycle, focus: () => void) {
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
  async function run(action: () => Promise<boolean>) {
    $("error").hidden = true;
    await action();
    focus();
  }
  const save = (as = false) => run(() => files.save(as));
  for (const id of ["save", "save-as"])
    $(id).onclick = e => { if (e.detail < 2) void save(id === "save-as"); };
  $("download-confirm").onclick = () => {
    const pending = files.pending;
    if (files.busy || !pending) return;
    // A fresh element owns this chooser's callbacks, even if an old chooser event
    // arrives after a later activation. Never attach "latest" to a shared input.
    const control = document.createElement("input");
    control.type = "file";
    control.accept = ".hwpx";
    $("error").hidden = true;
    control.onchange = async () => {
      const file = control.files?.[0];
      control.value = "";
      $("error").hidden = true;
      if (file) await files.confirmDownloaded(pending.requestId, file);
      focus();
    };
    control.oncancel = () => {
      files.cancelDownload(pending.requestId);
      focus();
    };
    control.click();
  };
  for (const id of ["new", "close-document"])
    $(id).onclick = e => {
      if (e.detail > 1) return;
      return run(() => id === "new" ? files.newDocument() : files.closeDocument());
    };
  const openControl = $<HTMLInputElement>("open");
  const restoreOpenFocus = () => {
    // A chooser cancel has no change event. Restore only its abandoned focus;
    // an opening document/dialog or a newer control must keep its own focus.
    if (!files.busy && !hasOpenDialog(document) &&
        (document.activeElement === openControl || document.activeElement === document.body)) focus();
  };
  openControl.oncancel = restoreOpenFocus;
  openControl.onchange = async (e) => {
    const control = e.target as HTMLInputElement,
      file = control.files?.[0];
    // Clear before every return/await, including dirty-warning cancellation. This
    // makes selecting the same file again a fresh browser change event.
    control.value = "";
    if (!file) { restoreOpenFocus(); return; }
    await run(() => files.open(file));
  };
  return { save, openControl };
}
