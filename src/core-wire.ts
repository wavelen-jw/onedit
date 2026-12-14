import type { CellPathEntry } from "./model.js";

export type Row = Record<string, unknown>;
export const row = (value:unknown): value is Row => !!value && typeof value === "object" && !Array.isArray(value);
export const index = (v:unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
export const u32 = (v:unknown): v is number => index(v) && v <= 0xffffffff;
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
