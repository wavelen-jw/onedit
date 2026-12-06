import type { ClipboardRead } from "./clipboard-transport.js";
import type { HwpDocument } from "../development/core/rhwp.js";
import type { CellBox } from "./model.js";
import { externalCoreHTML, hasHancomClipboardMetadata, normalizeHancomClipboardText } from "./external-text-format.js";

const tableControls = [0x73656364, 0x636f6c64, 0x74626c20];

/** Preserve the native table frame when a trusted mixed paste's two public
 * representations agree. The validated HTML path remains the fallback. */
export function prepareHancomMixedHwpx(data: ClipboardRead, createScratch: () => HwpDocument, tableOnly = false): Uint8Array | undefined {
  const picture = data.mixedPicture;
  if (data.html.length > 16 * 1024 * 1024 || !hasHancomClipboardMetadata(data.html) ||
      !/<table[\s>]/i.test(data.html) || (picture && picture.file.extension !== "png")) return;
  const modelControls = new Set(picture ? [...tableControls, 0x67736f20] : tableControls);
  const resourceCount = picture ? 1 : 0;
  const comments = [...data.html.matchAll(/<!--\s*\[data-hwpjson\]([\s\S]*?)-->/gi)];
  if (comments.length !== 1) return;
  const wire = comments[0][1];
  let model;
  try { model = JSON.parse(wire); } catch { return; }
  const controls: {ci?: number}[] = Object.values(model?.cs ?? {});
  if (controls.length !== modelControls.size || new Set(controls.map(control => control?.ci)).size !== modelControls.size ||
      controls.some(control => !modelControls.has(control?.ci ?? 0)) ||
      !Array.isArray(model?.bi) || model.bi.length !== resourceCount || Object.keys(model.bidt ?? {}).length !== resourceCount) return;

  const scratch = createScratch();
  try {
    const html = externalCoreHTML(data.html, data.text, picture, scratch.getDpi());
    if (!html || (html.match(/<table[\s>]/gi) ?? []).length !== 1) return;
    if (JSON.parse(scratch.pasteHwpJson(0, 0, 0, wire)).ok !== true || scratch.getSectionCount() !== 1) return;
    if (normalizeHancomClipboardText(JSON.parse(scratch.getTextFileUnicode())) !== normalizeHancomClipboardText(data.text)) return;
    const imported: {ctrlId: string; list: number; para: number; controlIndex: number; props: Record<string, number>}[] =
      JSON.parse(scratch.getControls());
    if (imported.map(control => control.ctrlId).join(",") !== (picture ? "secd,cold,tbl,gso" : "secd,cold,tbl") ||
        imported.some(control => control.list !== 0)) return;
    const [table, image] = imported.slice(2);
    // A full body selection carries the floating table's anchor in the
    // validated Core fragment. A source cell grid or a table with an embedded
    // picture still needs its existing inline placement contract.
    const inline = table.props.TreatAsChar === 1;
    if (!inline && (table.props.TreatAsChar !== 0 || tableOnly || picture)) return;
    if (tableOnly && (picture || scratch.getParagraphCount(0) !== 1 ||
        scratch.getTextRange(0, 0, 0, scratch.getParagraphLength(0, 0)) !== "")) return;
    const visible = new DOMParser().parseFromString(html, "text/html").querySelector("table");
    const dimensions = JSON.parse(scratch.getTableDimensions(0, table.para, table.controlIndex));
    if (!visible || visible.rows.length !== dimensions.rowCount ||
        visible.querySelectorAll("td,th").length !== dimensions.cellCount) return;
    if (!picture) {
      const boxes: CellBox[] = JSON.parse(scratch.getTableCellBboxes(0, table.para, table.controlIndex));
      const byRow = new Map<number, CellBox[]>();
      for (const box of boxes) {
        const row = byRow.get(box.row) ?? [];
        row.push(box);
        byRow.set(box.row, row);
      }
      for (const row of visible.rows) {
        const owners = byRow.get(row.rowIndex)?.sort((a, b) => a.col - b.col) ?? [];
        if (owners.length !== row.cells.length) return;
        for (const cell of row.cells) {
          const owner = owners[cell.cellIndex];
          if (owner.colSpan !== cell.colSpan || owner.rowSpan !== cell.rowSpan) return;
          const paragraphs = scratch.getCellParagraphCount(0, table.para, table.controlIndex, owner.cellIdx);
          let text = "";
          for (let i = 0; i < paragraphs; i++) {
            const length = scratch.getCellParagraphLength(0, table.para, table.controlIndex, owner.cellIdx, i);
            text += scratch.getTextInCell(0, table.para, table.controlIndex, owner.cellIdx, i, 0, length);
          }
          if (normalizeHancomClipboardText(text) !== normalizeHancomClipboardText(cell.textContent ?? "")) return;
        }
      }
    }
    if (picture) {
      if (image.props.TreatAsChar !== 1 || image.props.Width !== picture.width || image.props.Height !== picture.height) return;
      const bytes = scratch.getControlImageData(0, image.para, "[]", image.controlIndex);
      if (bytes.length !== picture.file.bytes.length || bytes.some((v, i) => v !== picture.file.bytes[i])) return;
    }
    return scratch.exportHwpx();
  } catch { return; }
  finally { scratch.free(); }
}
