import type { ClipboardRead } from "./clipboard-transport.js";
import type { HwpDocument } from "../development/core/rhwp.js";
import { externalCoreHTML, normalizeHancomClipboardText } from "./external-text-format.js";

const modelControls = new Set([0x73656364, 0x636f6c64, 0x74626c20, 0x67736f20]);

/** Preserve the native table frame when a trusted mixed paste's two public
 * representations agree. The validated HTML path remains the fallback. */
export function prepareHancomMixedHwpx(data: ClipboardRead, createScratch: () => HwpDocument): Uint8Array | undefined {
  const picture = data.mixedPicture;
  if (!picture || picture.file.extension !== "png" || data.html.length > 16 * 1024 * 1024) return;
  const comments = [...data.html.matchAll(/<!--\s*\[data-hwpjson\]([\s\S]*?)-->/gi)];
  if (comments.length !== 1) return;
  const wire = comments[0][1];
  let model;
  try { model = JSON.parse(wire); } catch { return; }
  const controls: {ci?: number}[] = Object.values(model?.cs ?? {});
  if (controls.length !== modelControls.size || new Set(controls.map(control => control?.ci)).size !== modelControls.size ||
      controls.some(control => !modelControls.has(control?.ci ?? 0)) ||
      !Array.isArray(model?.bi) || model.bi.length !== 1 || Object.keys(model.bidt ?? {}).length !== 1) return;

  const scratch = createScratch();
  try {
    const html = externalCoreHTML(data.html, data.text, picture, scratch.getDpi());
    if (!html || (html.match(/<table[\s>]/gi) ?? []).length !== 1) return;
    if (JSON.parse(scratch.pasteHwpJson(0, 0, 0, wire)).ok !== true || scratch.getSectionCount() !== 1) return;
    if (normalizeHancomClipboardText(JSON.parse(scratch.getTextFileUnicode())) !== normalizeHancomClipboardText(data.text)) return;
    const imported: {ctrlId: string; list: number; para: number; controlIndex: number; props: Record<string, number>}[] =
      JSON.parse(scratch.getControls());
    if (imported.map(control => control.ctrlId).join(",") !== "secd,cold,tbl,gso" ||
        imported.some(control => control.list !== 0)) return;
    const [table, image] = imported.slice(2);
    if (table.props.TreatAsChar !== 1 || image.props.TreatAsChar !== 1 ||
        image.props.Width !== picture.width || image.props.Height !== picture.height) return;
    const visible = new DOMParser().parseFromString(html, "text/html").querySelector("table");
    const dimensions = JSON.parse(scratch.getTableDimensions(0, table.para, table.controlIndex));
    if (!visible || visible.rows.length !== dimensions.rowCount ||
        visible.querySelectorAll("td,th").length !== dimensions.cellCount) return;
    const bytes = scratch.getControlImageData(0, image.para, "[]", image.controlIndex);
    if (bytes.length !== picture.file.bytes.length || bytes.some((v, i) => v !== picture.file.bytes[i])) return;
    return scratch.exportHwpx();
  } catch { return; }
  finally { scratch.free(); }
}
