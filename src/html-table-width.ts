import type { RhwpAdapter } from "./adapter.js";
import type { Position } from "./model.js";
import { paragraphAdjustmentRaw } from "./paragraph-adjustments.js";
import { htmlParagraphLineSpacing } from "./html-block-format.js";

// Ordinary unstyled cells imported by desktop Hancom have 1 CSS px inset.
export const htmlCellPaddingHu = 75;

// HWPX saved after desktop Hancom pastes an unpositioned HTML table.
// Only apply this to a newly pasted table with its own empty paragraph.
export type HtmlTablePlacement = {width: number; repeatHeader: boolean};

export function placeHtmlTable(a: RhwpAdapter, host: Position, control: number, repeatHeader: boolean) {
  if (host.kind !== "body" || a.text(host) !== "") return false;
  const inline = a.inline(host);
  if (inline.length !== 1 || inline[0].controlIndex !== control || a.length(host) !== 1) return false;
  a.call("setTableProperties", host.sec, host.para, control, JSON.stringify({
    // RowBreak is written as HWPX CELL. A th styles a cell; a thead groups repeating headings.
    treatAsChar:false, pageBreak:2, repeatHeader, textWrap:"TopAndBottom", vertRelTo:"Para", horzRelTo:"Para", restrictInPage:true,
    outerLeft:141, outerRight:141, outerTop:141, outerBottom:141,
  }));
  a.paragraph(host, {alignment:"justify", marginLeft:0, marginRight:0, indent:0,
    lineSpacing:htmlParagraphLineSpacing,lineSpacingType:"Percent"});
  return true;
}

// Automatic widths are optional. Leave wrapping and sizing to the regular
// importer when the destination does not have a simple body frame.
export function htmlTableFrame(a: RhwpAdapter, p: Position): number {
  if (p.kind !== "body") return 0;
  const columns = a.call("getColumnDef", p.sec);
  if (columns.columnCount !== 1 || columns.columnType !== 0) return 0;
  const page = a.readModel("getPageDef", p.sec);
  const para = paragraphAdjustmentRaw(a, p);
  const indents = [para.LeftMargin, para.RightMargin, para.Indentation];
  if (!indents.every(Number.isSafeInteger)) return 0;
  return page.width - page.marginLeft - page.marginRight - page.marginGutter
    - indents.reduce<number>((sum, value) => sum + Math.ceil(Math.max(0, Number(value)) / 2), 0);
}

type NaturalCell = string | { text: string; span: number };

export function naturalHtmlColumns(rows: NaturalCell[][], frame: number): number[] | undefined {
  const spanOf = (cell: NaturalCell) => typeof cell === "string" ? 1 : cell.span;
  const columnsIn = (row: NaturalCell[]) => row.reduce((n, cell) => n + spanOf(cell), 0);
  if (!rows.length || !Number.isFinite(frame) || frame <= 0 || typeof document === "undefined" ||
      typeof document.createElement !== "function") return;
  const cols = columnsIn(rows[0]);
  if (!Number.isSafeInteger(cols) || cols <= 0 || rows.length * cols > 4096 ||
      rows.some(row => columnsIn(row) !== cols)) return;
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return;
  // Retained-source HTML uses 10pt Gulim. The Windows font has pixel-size
  // specific strikes. Measure on the reference 144dpi grid, independently
  // of the user's browser zoom, then convert the advances to document units.
  const sample = "가나다 ABCxyz012";
  const nativeWidth = (fallback: string) => {
    ctx.font = '20px "굴림", ' + fallback;
    return ctx.measureText(sample).width;
  };
  if (nativeWidth("serif") !== nativeWidth("monospace")) return;
  const widths = Array<number>(cols).fill(0);
  for (const row of rows) {
    let col = 0;
    for (const cell of row) {
      const span = spanOf(cell);
      const text = typeof cell === "string" ? cell : cell.text;
      if (!Number.isSafeInteger(span) || span < 1) return;
      if (text.length > 4096 || /[\r\n\t]/.test(text)) return;
      // A horizontal merge spans the established tracks. Its content wraps
      // within those tracks even when it is longer than the individual cells.
      if (span === 1) widths[col] = Math.max(widths[col], Math.round(ctx.measureText(text).width * 50));
      col += span;
    }
  }
  if (widths.some(w => w <= htmlCellPaddingHu * 2) || widths.reduce((sum, w) => sum + w, 0) > frame) return;
  return widths;
}
