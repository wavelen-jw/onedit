import type { Command, DiagnosticSnapshot, ErrorCode, Result, SourceFrame, TimedEvent } from "./recorder.js";

// This buffers discrete editor operations only. The input text, clipboard,
// filenames, error messages and document identifiers never become events.
const windowMs = 180_000;
const maxEvents = 64;
const commands = new Set<Command>([
  "open", "save", "undo", "redo", "insert", "delete", "other",
  "paste", "cut-object", "break", "delete-word", "delete-current-line", "delete-line-end",
  "insert-table", "table-object", "table-split", "cell", "cell-equal",
  "cell-block", "cell-range", "table-select", "clear-cells",
  "picture", "textbox-insert", "textbox-edit", "shape-size", "object-group", "object-ungroup",
  "char", "paragraph", "format-copy", "style", "paper", "page-break", "page-number",
  "header-footer", "column-break", "columns",
]);
const isQualifiedCommand = (command: Command) =>
  /^table[.](?:merge|split|row-add|row-delete|col-add|col-delete)$/.test(command) ||
  /^resize[.](?:(?:height|width|both)[.](?:increase|decrease|mixed)(?:[.]range)?|reason[.](?:content-floor|frame|stale|protected|unsupported))$/.test(command);
const snapshots: DiagnosticSnapshot[] = [];
const events: TimedEvent[] = [];
let scope: (() => string) | undefined;
let lastScope: string | undefined;
let current: DiagnosticSnapshot | undefined;
const capturedAt = new WeakMap<DiagnosticSnapshot, number>();
const failures = new WeakMap<object, WeakRef<DiagnosticSnapshot>>();
let synchronousFailure: { error: unknown; snapshot: DiagnosticSnapshot } | undefined;

function updateScope() {
  const activeScope = scope?.();
  if (lastScope !== activeScope) {
    diagnostics.clear();
    lastScope = activeScope;
  }
}
export function setDiagnosticScope(readScope: () => string) {
  scope = readScope;
  updateScope();
}
export const diagnostics = {
  listSnapshots: (): readonly DiagnosticSnapshot[] => [...snapshots],
  clear() { events.length = 0; snapshots.length = 0; current = undefined; synchronousFailure = undefined; },
};
export const diagnosticCapturedAt = (snapshot: DiagnosticSnapshot | null) =>
  snapshot ? capturedAt.get(snapshot) ?? null : null;

export function recentDiagnosticEvents(atMs: number): readonly TimedEvent[] {
  updateScope();
  while (events.length && atMs - events[0].atMs > windowMs) events.shift();
  return [...events];
}
export function recordDiagnosticCommand(command: Command, result: Result, atMs = performance.now()) {
  if (!commands.has(command) && !isQualifiedCommand(command)) {
    if (result !== "fail") return;
    command = "other";
  }
  updateScope();
  // Held shortcuts should leave room for the steps leading up to them.
  const last = events.at(-1);
  if (result !== "fail" && last?.type === "command" && last.command === command &&
    last.result === result && atMs - last.atMs < 350) events.pop();
  if (events.length === maxEvents) events.shift();
  events.push(Object.freeze({ type: "command", command, result, atMs }));
}

export function freezeDiagnostic(
  code: ErrorCode = "UNKNOWN_ERROR", frame: SourceFrame = "unknown", command?: Command,
) {
  try {
    if (!["STARTUP_FAILED", "LOAD_FAILED", "COMMAND_FAILED", "SAVE_FAILED", "RENDER_FAILED", "UNKNOWN_ERROR"].includes(code) ||
      !["workspace-startup", "interaction", "file-lifecycle", "file-open", "page-presenter", "unknown"].includes(frame)) return null;
    const atMs = performance.now();
    if (command) recordDiagnosticCommand(command, "fail", atMs);
    const snapshot: DiagnosticSnapshot = Object.freeze({
      version: 1, occurredAt: new Date().toISOString(), code,
      frames: Object.freeze([frame]), events: Object.freeze(recentDiagnosticEvents(atMs)), detail: false,
    });
    if (snapshots.length === 3) snapshots.shift();
    snapshots.push(snapshot);
    capturedAt.set(snapshot, atMs);
    current = snapshot;
    return snapshot;
  } catch { return null; }
}
export function currentDiagnostic() {
  updateScope();
  return current ?? null;
}
/** Associate only object identity with a safe snapshot. */
export function freezeDiagnosticFor(error: unknown, code: ErrorCode, frame: SourceFrame, command?: Command) {
  const snapshot = freezeDiagnostic(code, frame, command);
  if (snapshot && error !== null && (typeof error === "object" || typeof error === "function")) {
    failures.set(error, new WeakRef(snapshot));
  } else if (snapshot && error != null) {
    // wasm-bindgen can throw a primitive. Match it only in the synchronous
    // reporting path. The value never enters the timeline or the payload.
    const pending = { error, snapshot };
    synchronousFailure = pending;
    queueMicrotask(() => { if (synchronousFailure === pending) synchronousFailure = undefined; });
  }
  return snapshot;
}
export function knownDiagnosticError(error: unknown) {
  try {
    updateScope();
    const snapshot = error !== null && (typeof error === "object" || typeof error === "function")
      ? failures.get(error)?.deref()
      : synchronousFailure && Object.is(synchronousFailure.error, error) ? synchronousFailure.snapshot : undefined;
    if (snapshot && snapshots.includes(snapshot)) {
      current = snapshot;
      return snapshot;
    }
  } catch {}
  return freezeDiagnostic();
}
