import type { CellPathEntry, PaintedRun, Run } from "./model.js";

export type Row = Record<string, unknown>;
export const row = (value:unknown): value is Row => !!value && typeof value === "object" && !Array.isArray(value);
export const index = (v:unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
export const u32 = (v:unknown): v is number => index(v) && v <= 0xffffffff;
// getPageTextLayout emits this triple as a unit. A missing triple is paint
// only. Partial and malformed addresses must not be passed to WASM or
// mistaken for generated text.
export function hasRunSource(run: PaintedRun): run is Run {
  const {secIdx, paraIdx, charStart} = run;
  if (secIdx === undefined && paraIdx === undefined && charStart === undefined) return false;
  if (!u32(secIdx) || !u32(paraIdx) || !u32(charStart))
    throw Error("글자의 원문 위치를 확인할 수 없습니다.");
  return true;
}
export const frame = (r:Row) => Number.isFinite(r.x) && Number.isFinite(r.y) && Number.isFinite(r.w) && Number.isFinite(r.h);
export function cellPathEntries(value:unknown): value is CellPathEntry[] {
  return Array.isArray(value) && value.every(e =>
    row(e) && u32(e.controlIndex) && u32(e.cellIndex) && u32(e.cellParaIndex));
}
export function cellAddress(path:unknown, allowBody = false) {
  if (typeof path !== "string") return false;
  try {
    const entries:unknown = JSON.parse(path);
    return cellPathEntries(entries) && (allowBody || entries.length > 0);
  } catch { return false; }
}
