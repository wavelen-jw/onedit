// Compatibility boundary for the pinned WASM. Map only known complete replies.
// Unknown reasons, failed writes and malformed replies retain the original error.
const floatingResize = new Set([
  "protected table or target cell",
  "rendered rows do not certify the proportional envelope",
  "missing or split row frame",
  "not a complete painted row vector",
  "natural track has no exact source-unit inverse",
  "natural envelope overflow",
  "no exact persistent inverse for the requested step",
  "outer envelope overflow",
  "row height outside supported range",
  "forward measure would alter a non-target or miss the requested frame",
  "post-layout frame differs; original restored",
].map(reason => "렌더링 오류: Floating row resize: " + reason));

export function nativeStop(method: "hitTest" | "resizeTableCells", thrown:unknown) {
  const message = thrown instanceof Error ? thrown.message : thrown;
  if (typeof message !== "string") return;
  if (method === "hitTest" && message === "렌더링 오류: Click is outside the physical page")
    return "outside-physical-page" as const;
  if (method === "resizeTableCells" && floatingResize.has(message))
    return "resize-float-frame" as const;
}

// pasteCapturedNested returns a JSON refusal instead of throwing.
export function pasteStop(reply:unknown) {
  if (!reply || typeof reply !== "object" || Array.isArray(reply)) return;
  const r = reply as Record<string,unknown>;
  if (r.ok !== false || r.changed !== false || !Object.hasOwn(r, "reason") ||
      Object.keys(r).length !== 3) return;
  switch (r.reason) {
    case "렌더링 오류: unsupported-body-oversized-inline-table": return "clipboard-body-oversized-table" as const;
    case "렌더링 오류: fragment-exceeds-owner-width": return "clipboard-owner-width" as const;
  }
}
