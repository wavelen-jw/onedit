import type { KeyRoute } from "./keyboard.js";
import type { CatalogCommand } from "./integration/a-format-menu.js";
import { webMenuCatalog } from "./web-menu-catalog.js";
import { usageLabels, validUsage } from "./usage-schema.js";

let labels: ReturnType<typeof usageLabels> | undefined;
const preference = "onedit.share-feature-counts.v1";
const endpoint = "/api/feature-usage";
const transport: RequestInit = {
  credentials: "omit",
  referrerPolicy: "no-referrer",
  redirect: "error",
  cache: "no-store",
};
type Row = [feature: string, via: string, count: number];
const recorders = new WeakMap<
  Document,
  (feature: string, via: string) => void
>();

export function recordToolbarFormat(doc: Document, keys: string[]) {
  const record = recorders.get(doc);
  if (!record) return;
  if (
    keys.some((key) => key === "fontFamily" || /^fontLanguage[0-6]$/.test(key))
  )
    record("format:font-family", "toolbar");
  for (const [key, feature] of [
    ["fontSize", "font-size"],
    ["spacings", "tracking"],
    ["textColor", "text-color"],
  ]) {
    if (keys.includes(key)) record("format:" + feature, "toolbar");
  }
  if (keys.includes("lineSpacing") || keys.includes("lineSpacingType"))
    record("format:line-spacing", "toolbar");
}

type RoutedIntent = KeyRoute | { kind: "command"; command: CatalogCommand };
function routeFeature(route: RoutedIntent): string | undefined {
  switch (route.kind) {
    case "clipboard":
      return "edit:" + route.operation;
    case "history":
      return route.redo ? "edit:redo" : "edit:undo";
    case "save":
      return route.as ? "file:save-as" : "file:save";
    case "print":
      return "file:print";
    case "search":
      return route.replace ? "edit:replace" : "edit:find";
    case "format-copy":
      return "edit:format-copy";
    case "format":
      return route.target === "char"
        ? "format:char-shape"
        : "format:para-shape";
    case "view":
      return route.operation === "all"
        ? "edit:all"
        : route.operation === "f5"
          ? "table:select-cells"
          : undefined;
    case "existing-ui": {
      const mapping: Partial<Record<typeof route.action, string>> = {
        "cell-split": "table:cell-split",
        "equal-width": "table:cell-width-equal",
        "equal-height": "table:cell-height-equal",
        "table-add": "table:insert-row-col",
        "table-delete": "table:delete-row-col",
        "table-smart-delete": "table:delete-row-col",
        "character-map": "insert:symbols",
        paper: "page:setup",
        "page-goto": "edit:goto",
      };
      return mapping[route.action];
    }
    case "command": {
      const cmd = route.command;
      switch (cmd.type) {
        case "bold":
        case "underline":
          return "format:" + cmd.type;
        case "toggle-char":
          return cmd.property === "italic" ? "format:italic" : undefined;
        case "resize":
          return "table:resize";
        case "table-edit":
          return cmd.operation === "merge" ? "table:cell-merge" : undefined;
        case "page-break":
          return "page:break";
        case "column-break":
          return "page:column-break";
      }
    }
  }
}

// Called only from the editor's admitted key paths. Do not listen to raw typing.
export function recordUsageShortcut(
  doc: Document,
  e: KeyboardEvent,
  intent: RoutedIntent | string,
  sequence?: string,
) {
  const record = recorders.get(doc);
  if (!record || e.repeat || !e.isTrusted || e.isComposing) return;
  const feature = typeof intent === "string" ? intent : routeFeature(intent);
  if (!feature || e.getModifierState("AltGraph")) return;
  const key = e.code.startsWith("Key") ? e.code.slice(3) : e.code;
  const via =
    sequence ??
    [
      e.ctrlKey && "Ctrl",
      e.metaKey && "Meta",
      e.altKey && "Alt",
      e.shiftKey && "Shift",
      key,
    ]
      .filter(Boolean)
      .join("+");
  if (labels && validUsage(labels, feature, via)) record(feature, via);
}

const fileControls: Record<string, string> = {
  new: "file:new",
  open: "file:open",
  save: "file:save",
  "save-as": "file:save-as",
  "export-hwpx-copy": "file:export",
  "close-document": "file:close",
  "document-info-open": "file:info",
  "print-button": "file:print",
};
const toolbarControls: Record<string, string> = {
  ...fileControls,
  undo: "edit:undo",
  redo: "edit:redo",
  bold: "format:bold",
  italic: "format:italic",
  underline: "format:underline",
  character: "format:char-shape",
  paragraph: "format:para-shape",
  table: "table:create",
  "inline-table": "table:create",
  "cell-format": "table:cell-props",
};

function clickFeature(button: HTMLButtonElement): [string | undefined, string] {
  const data = button.dataset;
  const context =
    data.bodyContextAction ??
    data.tableContextClipboard ??
    data.tableContextFormat;
  if (context) {
    const aliases: Record<string, string> = {
      character: "format:char-shape",
      paragraph: "format:para-shape",
      "paste-special": "edit:paste-text",
    };
    return [aliases[context] ?? "edit:" + context, "menu"];
  }
  if (data.tableContextAction) {
    const aliases: Record<string, string> = {
      merge: "cell-merge",
      "split-dialog": "cell-split",
      "add-dialog": "insert-row-col",
      "delete-dialog": "delete-row-col",
      properties: "cell-props",
      "border-properties": "border-each",
      "block-border": "border-one",
    };
    return [
      "table:" + (aliases[data.tableContextAction] ?? data.tableContextAction),
      "menu",
    ];
  }
  if (button.closest("#main-menu")) {
    const proxy = button.dataset.commandProxy;
    const feature =
      button.dataset.studioCommand ??
      (button.dataset.fileEntry === "f"
        ? "file:pdf"
        : proxy?.startsWith("#")
          ? fileControls[proxy.slice(1)]
          : undefined);
    return [feature, "menu"];
  }
  if (!button.closest("#toolbar,#format-bar,#workspace-quickbar,body > header"))
    return [undefined, ""];
  if (data.editTool) return ["edit:" + data.editTool, "toolbar"];
  if (data.align) return ["format:align-" + data.align, "toolbar"];
  if (data.quickFormat === "strike") return ["format:strike", "toolbar"];
  if (data.resize) return ["table:resize", "toolbar"];
  if (data.table)
    return [
      "table:" +
        ({ merge: "cell-merge", split: "cell-split" }[data.table] ??
          data.table),
      "toolbar",
    ];
  return [toolbarControls[button.id], "toolbar"];
}

export function mountFeatureUsage(
  doc: Document,
  panel: HTMLElement,
  busy: () => boolean,
) {
  const win = doc.defaultView;
  if (!win || win.parent !== win || !win.isSecureContext) return;
  const checkbox = doc.createElement("input");
  checkbox.type = "checkbox";
  const label = doc.createElement("label");
  label.append(checkbox, " 익명 사용 통계 참여");
  const description = doc.createElement("p");
  description.id = "feature-usage-description";
  description.textContent =
    "메뉴·도구모음·단축키의 사용 횟수만 보냅니다. 문서 내용과 파일명은 수집하지 않습니다.";
  checkbox.setAttribute("aria-describedby", description.id);
  let enabled = false,
    timer: number | undefined,
    idle: number | undefined;
  const counts = new Map<string, Row>();
  let batch: { id: string; rows: Row[] } | undefined;
  let batchStarted = 0;
  let sending: AbortController | undefined;
  function schedule(ms: number) {
    if (timer === undefined && idle === undefined)
      timer = win!.setTimeout(() => {
        timer = undefined;
        if (typeof win!.requestIdleCallback === "function" && !doc.hidden) {
          idle = win!.requestIdleCallback(() => {
            idle = undefined;
            void flush();
          });
        } else void flush();
      }, ms);
  }
  async function flush() {
    if (!enabled || sending || (!batch && !counts.size)) return;
    // An old suspended tab cannot replay a receipt after the server's seven-day retention.
    if (batch && Date.now() - batchStarted > 86400000) batch = undefined;
    if (!batch) {
      if (!counts.size) return;
      const rows: Row[] = [];
      for (const [key, row] of counts) {
        rows.push(row);
        counts.delete(key);
        if (rows.length === 64) break;
      }
      batch = { id: crypto.randomUUID(), rows };
      batchStarted = Date.now();
    }
    const controller = new AbortController();
    sending = controller;
    const timeout = win!.setTimeout(() => controller.abort(), 10000);
    let retry = true;
    try {
      const response = await fetch(endpoint, {
        ...transport,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(batch),
        keepalive: true,
        priority: "low",
        signal: controller.signal,
      });
      // Validation failures are permanent for this exact payload. Do not
      // block later counts behind it. Network errors, rate limiting and
      // transient writer failures still retry the original receipt ID.
      if ([204, 400, 413, 415, 422].includes(response.status)) {
        if (sending === controller) batch = undefined;
        retry = false;
      }
    } catch {
      /* Editing stays available offline. Retry the same batch ID. */
    } finally {
      win!.clearTimeout(timeout);
      if (sending === controller) {
        sending = undefined;
        if (enabled && (counts.size || batch)) schedule(retry ? 30000 : 5000);
      }
    }
  }
  function onClick(e: MouseEvent) {
    if (!e.isTrusted || !(e.target instanceof Element)) return;
    const control = e.target.closest<HTMLButtonElement | HTMLLabelElement>(
      'button,label.file[data-rhwp-file-command="open"]',
    );
    if (!control || control.getAttribute("aria-disabled") === "true") return;
    if (control instanceof HTMLLabelElement) {
      if (e.target !== doc.getElementById("open") && !busy())
        recorders.get(doc)?.("file:open", "toolbar");
    } else if (!control.disabled) {
      const [feature, via] = clickFeature(control);
      if (feature && labels && validUsage(labels, feature, via) && !busy())
        recorders.get(doc)?.(feature, via);
    }
  }
  const onHide = () => {
    if (doc.hidden) void flush();
  };
  const onPageHide = () => {
    void flush();
  };
  function setEnabled(value: boolean) {
    checkbox.checked = value;
    if (enabled === value) return;
    enabled = value;
    if (enabled) {
      labels ??= usageLabels(webMenuCatalog);
      doc.addEventListener("click", onClick, true);
      doc.addEventListener("visibilitychange", onHide);
      win!.addEventListener("pagehide", onPageHide);
      recorders.set(doc, (feature, via) => {
        const key = feature + "/" + via,
          row = counts.get(key);
        if (row) row[2] = Math.min(65535, row[2] + 1);
        else counts.set(key, [feature, via, 1]);
        if (!sending) schedule(5000);
      });
    } else {
      recorders.delete(doc);
      doc.removeEventListener("click", onClick, true);
      doc.removeEventListener("visibilitychange", onHide);
      win!.removeEventListener("pagehide", onPageHide);
      counts.clear();
      batch = undefined;
      sending?.abort();
      sending = undefined;
      win!.clearTimeout(timer);
      timer = undefined;
      if (idle !== undefined) win!.cancelIdleCallback(idle);
      idle = undefined;
    }
  }
  function readPreference() {
    try {
      const stored = win!.localStorage.getItem(preference);
      return stored === null || stored === "on";
    } catch {
      return false;
    }
  }
  // A static/offline distribution or SDK embed has no collection UI.
  const discover = () =>
    void fetch(endpoint, {
      ...transport,
      priority: "low",
      signal: AbortSignal.timeout(5000),
    })
      .then(async (response) => {
        if (
          !response.ok ||
          !response.headers
            .get("Content-Type")
            ?.startsWith("application/json") ||
          (await response.json()).enabled !== true
        )
          return;
        setEnabled(readPreference());
        panel.append(label, description);
        checkbox.onchange = () => {
          const next = checkbox.checked;
          try {
            win.localStorage.setItem(preference, next ? "on" : "off");
          } catch {
            /* This tab only. */
          }
          setEnabled(next);
        };
        win.addEventListener("storage", (e) => {
          if (e.key === preference || e.key === null)
            setEnabled(readPreference());
        });
      })
      .catch(() => {});
  if (typeof win.requestIdleCallback === "function")
    win.requestIdleCallback(discover, { timeout: 1500 });
  else win.setTimeout(discover, 0);
}
