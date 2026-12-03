import { currentDiagnostic, diagnosticCapturedAt, diagnostics, knownDiagnosticError, recentDiagnosticEvents, setDiagnosticScope } from "./runtime.js";
import {
  coarseEnvironment, isSHA, makeReport, validBuild,
  type BuildIdentity, type Category, type ReportPayload,
} from "./report-contract.js";
import { firstPartyTransport, ReportFailure, type ReportTransport } from "./report-client.js";
import type { ErrorCode, SaveState, Selection, TimedEvent } from "./recorder.js";

export type ReportState = {
  revision: number;
  undoCount: number;
  redoCount: number;
  dirty: boolean;
  selection: Selection;
  selectionCount: number;
  save?: SaveState;
};

let stateProvider: (() => ReportState) | undefined;
let declared: string | undefined;
let scopeProvider: (() => string) | undefined;
let observed: (() => string | null) | undefined;

export function declareReportingRuntime(sha: string) {
  if (isSHA(sha)) declared = sha;
}

/** Only existing editor metadata is read when the user submits a report. */
export function configureReporting(context: {
  state: () => ReportState;
  wasmDeclared: string;
  scope: () => string;
  wasmObserved: () => string | null;
}) {
  stateProvider = context.state;
  scopeProvider = context.scope;
  setDiagnosticScope(context.scope);
  declareReportingRuntime(context.wasmDeclared);
  observed = context.wasmObserved;
}

const categories: Partial<Record<ErrorCode, Category>> = {
  STARTUP_FAILED: "load",
  LOAD_FAILED: "load",
  RENDER_FAILED: "layout",
  SAVE_FAILED: "save",
};
const installed = new WeakSet<Document>();
const recentWindow = 180_000;

function editorEvents(atMs: number): TimedEvent[] {
  try {
    const state = stateProvider?.();
    if (!state) return [];
    const events: TimedEvent[] = [
      { type: "state", atMs, revision: state.revision, undoCount: state.undoCount, redoCount: state.redoCount, dirty: state.dirty },
      { type: "selection", atMs, selection: state.selection, count: state.selectionCount },
    ];
    if (state.save) events.push({ type: "save", atMs, state: state.save });
    return events;
  } catch {
    return [];
  }
}

function reportCategory(code: ErrorCode | undefined, recent: readonly TimedEvent[]): Category {
  if (code && categories[code]) return categories[code]!;
  const last = recent.findLast(event => event.type === "command");
  if (last?.type !== "command") return "other";
  const command = last.command;
  if (command.startsWith("resize.") || command.startsWith("table.") || ["insert-table", "cell-block", "cell-range", "table-select"].includes(command))
    return "table";
  if (command === "paste") return "clipboard";
  return "other";
}

export function installReportUI(doc: Document, transport: ReportTransport = firstPartyTransport()) {
  const win = doc.defaultView;
  const footer = doc.querySelector("body > footer");
  if (!win || !footer || installed.has(doc)) return;
  installed.add(doc);

  const loadedProduct = /\/assets\/([a-f0-9]{64})-[^/]+\.js$/.exec(new URL(import.meta.url).pathname)?.[1];
  const version = doc.createElement("span");
  version.id = "status-build-version";
  version.textContent = loadedProduct ? "버전 " + loadedProduct.slice(0, 4) : "버전 미확인";
  if (loadedProduct) version.title = "현재 탭 빌드 " + loadedProduct;
  footer.append(version);

  const environment = coarseEnvironment(win.navigator.userAgent);
  if (win.parent !== win || environment.os === "android" || environment.os === "ios" ||
      environment.os === "macos" && win.navigator.maxTouchPoints > 1) return;

  const control = doc.createElement("div");
  control.id = "reporting-control";
  const button = doc.createElement("button");
  button.id = "reporting-open";
  button.type = "button";
  button.textContent = "문제 제보";
  button.title = "클릭하면 오류와 편집 상태를 전송합니다. 문서 본문과 파일은 전송하지 않습니다.";
  const status = doc.createElement("span");
  status.id = "reporting-status";
  status.setAttribute("role", "status");
  control.append(button, status);
  version.after(control);

  let sessionId: string | undefined;
  const buildMeta = doc.querySelector<HTMLMetaElement>('meta[name="onedit-report-build"]');
  const appHash = loadedProduct && buildMeta?.dataset.product === loadedProduct && isSHA(buildMeta.content)
    ? buildMeta.content : undefined;
  let pending: ReportPayload | undefined;
  let pendingScope: string | undefined;
  let active: AbortController | undefined;

  button.addEventListener("mousedown", event => event.preventDefault());
  button.onclick = async event => {
    if (active || event.detail > 1) return;
    const controller = new AbortController();
    active = controller;
    // Keep keyboard focus when announcing progress, while preventing duplicate sends.
    button.setAttribute("aria-disabled", "true");
    status.textContent = "제보를 보내는 중…";
    try {
      const scope = scopeProvider?.();
      if (pending && pendingScope !== scope) pending = undefined;
      if (!pending) {
        const now = performance.now();
        const latest = currentDiagnostic();
        const at = diagnosticCapturedAt(latest);
        const snapshot = at !== null && now >= at && now - at <= recentWindow ? latest : null;
        const recent = recentDiagnosticEvents(now);
        const events = [
          ...recent.filter(event => snapshot === null || at === null || event.atMs > at),
          ...editorEvents(now),
        ];
        const wasmObserved = observed?.() ?? null;
        // The HTML and its UI digest stay together for the lifetime of the tab,
        // including across a deployment that changes the current manifest.
        const build: BuildIdentity | null = loadedProduct && appHash && declared
          ? { product: loadedProduct, app: appHash, wasmDeclared: declared, wasmObserved } : null;
        if (!validBuild(build)) throw new ReportFailure("UNAVAILABLE");
        sessionId ??= win.crypto.randomUUID();
        pendingScope = scope;
        pending = makeReport({
          id: win.crypto.randomUUID(), sessionId, build, environment,
          category: reportCategory(snapshot?.code, recent),
          automatic: false, description: "상태 표시줄에서 문제를 제보했습니다.", expected: "",
          diagnostics: true, snapshot, snapshotAtMs: now, events, files: [],
        });
      }
      const receipt = await transport.send(pending, [], controller.signal);
      if (controller.signal.aborted) return;
      pending = undefined;
      status.textContent = "접수 완료 · " + receipt.reportId;
      button.textContent = "문제 제보";
    } catch (error) {
      if (controller.signal.aborted) return;
      button.textContent = "다시 제보";
      status.textContent = error instanceof ReportFailure && error.code === "RATE_LIMIT"
        ? "잠시 후 다시 눌러 주세요." : "제보를 보내지 못했습니다.";
    } finally {
      if (active === controller) {
        active = undefined;
        button.removeAttribute("aria-disabled");
      }
    }
  };

  // Keep unexpected errors locally until a person triggers the report.
  win.addEventListener("error", event => {
    if (event.error != null) knownDiagnosticError(event.error);
  });
  win.addEventListener("unhandledrejection", event => knownDiagnosticError(event.reason));
  win.addEventListener("pagehide", () => {
    active?.abort();
    active = undefined;
    pending = undefined;
    diagnostics.clear();
    button.removeAttribute("aria-disabled");
    button.textContent = "문제 제보";
    status.textContent = "";
  });
}
