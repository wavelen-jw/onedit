import { diagnostics, knownDiagnosticError } from "./runtime.js";
import { coarseEnvironment } from "./report-contract.js";

/** Local-only error recording. No status-bar control or report transport. */
export function installLocalDiagnostics(win: Window) {
  const environment = coarseEnvironment(win.navigator.userAgent);
  if (win.parent !== win || environment.os === "android" || environment.os === "ios" ||
      environment.os === "macos" && win.navigator.maxTouchPoints > 1) return;
  win.addEventListener("error", event => {
    if (event.error != null) knownDiagnosticError(event.error);
  });
  win.addEventListener("unhandledrejection", event => knownDiagnosticError(event.reason));
  win.addEventListener("pagehide", () => diagnostics.clear());
}
