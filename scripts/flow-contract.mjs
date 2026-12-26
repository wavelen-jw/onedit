import assert from "node:assert/strict";
export const call = (d, m, ...args) => {
  const r = JSON.parse(d[m](...args));
  if (r.ok === false || r.error) throw Error(`${m}: ${JSON.stringify(r)}`);
  return r;
};
export function body(d) {
  return Array.from({ length: d.getParagraphCount(0) }, (_, i) =>
    d.getTextRange(0, i, 0, d.getParagraphLength(0, i)),
  );
}
export function layout(d) {
  const pages = call(d, "getDocumentInfo").pageCount;
  const text = Array.from({ length: pages }, (_, page) =>
    call(d, "getPageTextLayout", page)
      .runs.filter((r) => r.text.length > 0)
      .map((r) => ({
        page,
        text: r.text,
        x: r.x,
        y: r.y,
        w: r.w,
        h: r.h,
        para: r.paraIdx,
        cell: r.cellIdx,
        cellPara: r.cellParaIdx,
        control: r.controlIdx,
      })),
  ).flat();
  const tables = Array.from({ length: d.getParagraphCount(0) }, (_, para) =>
    call(d, "getBodyInlineTables", 0, para).map((t) => ({
      para,
      offset: t.offset,
      control: t.controlIndex,
      boxes: t.boxes,
    })),
  ).flat();
  return { pages, text, tables };
}
export function noOverlap(state) {
  for (const t of state.tables) {
    const following = state.text.filter(
      (r) => r.cell === undefined && r.para > t.para,
    );
    if (!following.length) continue;
    const end = Math.max(
      ...t.boxes.map((b) => b.pageIndex * 100000 + b.y + b.h),
    );
    const next = Math.min(...following.map((r) => r.page * 100000 + r.y));
    assert.ok(
      next + 0.2 >= end,
      `table in paragraph ${t.para}: bottom ${end}, following ${next}`,
    );
  }
}
export function stableLayout(a, b) {
  assert.equal(b.pages, a.pages, "Page count changed after reopen");
  assert.equal(
    b.text.length,
    a.text.length,
    "Text run count changed after reopen",
  );
  assert.equal(b.tables.length, a.tables.length);
  for (let i = 0; i < a.text.length; i++) {
    for (const k of ["text", "page", "para", "cell", "cellPara", "control"])
      assert.equal(b.text[i][k], a.text[i][k], `run ${i} ${k}`);
    for (const k of ["x", "y", "w", "h"])
      assert.ok(
        Math.abs(b.text[i][k] - a.text[i][k]) <= 0.2,
        `run ${i} ${k}: ${a.text[i][k]} -> ${b.text[i][k]}`,
      );
  }
  for (let i = 0; i < a.tables.length; i++) {
    assert.equal(b.tables[i].offset, a.tables[i].offset);
    assert.equal(b.tables[i].boxes.length, a.tables[i].boxes.length);
    for (let j = 0; j < a.tables[i].boxes.length; j++)
      for (const k of [
        "pageIndex",
        "row",
        "col",
        "rowSpan",
        "colSpan",
        "x",
        "y",
        "w",
        "h",
      ])
        assert.ok(
          Math.abs(a.tables[i].boxes[j][k] - b.tables[i].boxes[j][k]) <= 0.2,
          `table ${i}/${j} ${k}`,
        );
  }
}
export function base(HwpDocument, count = 8) {
  const d = HwpDocument.createEmpty();
  call(d, "createBlankDocument");
  for (let i = 0; i < count; i++) {
    if (i) call(d, "splitParagraph", 0, i - 1, d.getParagraphLength(0, i - 1));
    call(
      d,
      "insertText",
      0,
      i,
      0,
      `PARA${String(i).padStart(3, "0")} alpha beta gamma`,
    );
  }
  return d;
}
export const insert = (d, para, rows = 2, offset = 8, heights) =>
  call(
    d,
    "createTableEx",
    JSON.stringify({
      sectionIdx: 0,
      paraIdx: para,
      charOffset: offset,
      rowCount: rows,
      colCount: 2,
      treatAsChar: true,
      colWidths: [7000, 9000],
      rowHeights:
        heights ?? Array.from({ length: rows }, (_, i) => 1800 + i * 600),
    }),
  );
