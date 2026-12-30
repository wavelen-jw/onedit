import type { RhwpAdapter } from "./adapter.js";
import type { CellBox, Command, Position, Selection } from "./model.js";
import { coreRuntimeHasCapability } from "./core-runtime.js";
import { UnsupportedTableOperation } from "./table-capability.js";
import {
  resizeHeightBases,
  resizeTableFrame,
  validateResizeTableFrame,
  partialHeightFloor,
  canonicalPartialHeightFloor,
  draggedHeightFloor,
  checkedReopenFrame,
} from "./resize-height-bases.js";

type Resize = Extract<Command, { type: "resize" }>;
type Cell = Extract<Position, { kind: "cell" }>;
type Dimensions = ReturnType<typeof readDimensions>;

// Read stored HU, not screen boxes. A no-op must also discard any incidental
// writes made by Core. Full save/reopen checks remain in exportChecked.
function readDimensions(a: RhwpAdapter, p: Cell) {
  const grid = a.readLayout("getTableDimensions", p.sec, p.para, p.control);
  if (!Number.isSafeInteger(grid.cellCount) || grid.cellCount <= 0)
    throw Error("크기 변경 대상 표 구성을 확인할 수 없습니다.");
  const sizes = Array.from({ length: grid.cellCount }, (_, cell) => {
    const { width, height } = a.readModel("getCellProperties", p.sec, p.para, p.control, cell);
    if (![width, height].every((v) => Number.isSafeInteger(v) && v >= 0))
      throw Error("크기 변경 셀 치수를 확인할 수 없습니다.");
    return [width, height];
  });
  return { rows: grid.rowCount, cols: grid.colCount, sizes };
}

// Row heights may be authored minima. Prove the physical frame the pinned
// Core uses before accepting a change to several rows or an inverse resize.
function heightProof(
  a: RhwpAdapter,
  focus: Cell,
  command: Resize,
  resizeBefore: Dimensions,
  readCells: () => readonly CellBox[],
) {
  const heightFrame = resizeTableFrame(a, focus, resizeBefore);
  const cells = readCells();
  const heightBases = heightFrame
    ? new Map([...heightFrame.cells].map(([cell, f]) => [cell, f.hu]))
    : resizeHeightBases(
        a,
        focus,
        cells.map((c) => c.cellIdx),
      );
  const rowCount = new Set(cells.map((c) => c.row)).size;
  const multipleHeightRows = rowCount > 1;
  const proportionalHeightRow = !!(
    heightFrame?.surplus &&
    command.width === 0 &&
    !multipleHeightRows &&
    coreRuntimeHasCapability(a.doc, "proportional-float-height") &&
    (() => {
      const props = a.readModel("getTableProperties", focus.sec, focus.para, focus.control);
      return (
        props.treatAsChar === false &&
        props.allowOverlap === false &&
        props.textWrap === "TopAndBottom" &&
        props.vertRelTo === "Para" &&
        props.cellSpacing === 0 &&
        !props.hasCaption
      );
    })()
  );

  // Compare sum(round(row)) separately from round(sum(row)). The first
  // cannot certify an explicit envelope with fractional content-owned rows.
  const anchored =
    heightFrame &&
    cells.every((c) => heightFrame.cells.get(c.cellIdx)?.hu === resizeBefore.sizes[c.cellIdx][1]);
  const closedHeightRows =
    heightFrame &&
    heightFrame.surplus &&
    anchored &&
    heightFrame.source === [...heightFrame.rows.values()].reduce((n, r) => n + r.hu, 0);
  const exactEnvelope =
    heightFrame &&
    heightFrame.source ===
      Math.round([...heightFrame.rows.values()].reduce((n, r) => n + r.height, 0) * heightFrame.units);
  const respectsMinima =
    heightFrame && [...heightFrame.cells].every(([cell, f]) => f.hu >= resizeBefore.sizes[cell][1]);
  const quantizedHeightRows =
    heightFrame &&
    a.quantizedHeightCandidateIdentified &&
    heightFrame.surplus &&
    exactEnvelope &&
    anchored &&
    respectsMinima;
  const naturalHeightRows = heightFrame && a.naturalHeightCandidateIdentified && anchored && respectsMinima;

  // The whole-grid inverse authenticates the content-owned envelope even
  // when the selected stored minima differ from the rendered rows.
  const multi = multipleHeightRows && command.width === 0;
  const contentOwnedHeightRows =
    multi && heightFrame && a.wholeHeightCandidateIdentified && exactEnvelope && respectsMinima;
  const wholeHeightRows = !!(
    contentOwnedHeightRows &&
    heightFrame &&
    new Set(cells.map((c) => c.cellIdx)).size === heightFrame.cells.size &&
    cells.every((c) => heightFrame.cells.has(c.cellIdx))
  );
  const different =
    heightFrame && [...heightFrame.cells].some(([cell, f]) => f.hu !== resizeBefore.sizes[cell][1]);
  const inverseHeightRows =
    multi &&
    heightFrame &&
    a.heightCandidateIdentified &&
    (!heightFrame.surplus ||
      closedHeightRows ||
      quantizedHeightRows ||
      naturalHeightRows ||
      contentOwnedHeightRows) &&
    rowCount < heightFrame.rows.size &&
    different;
  const certifiedHeightRows = !!inverseHeightRows || wholeHeightRows;
  if (multipleHeightRows && !certifiedHeightRows && (!heightFrame || different))
    throw new UnsupportedTableOperation(
      "resize-multirow-frame",
      "화면에 표시된 높이가 설정값과 다른 행이 있습니다. 한 행씩 조절하세요.",
    );
  return {
    heightFrame,
    heightBases,
    certifiedHeightRows,
    wholeHeightRows,
    proportionalHeightRow,
    quantizedHeightRows,
    naturalHeightRows,
  };
}

// A partial floor decision is final. Otherwise continue checking the outer
// width when the command also requests a track boundary.
function checkHeight(
  a: RhwpAdapter,
  focus: Cell,
  command: Resize,
  resizeBefore: Dimensions,
  after: Dimensions,
  proof: ReturnType<typeof heightProof>,
  selected: Set<number>,
  dragging: boolean,
): boolean | undefined {
  const {
    heightFrame,
    heightBases,
    certifiedHeightRows,
    wholeHeightRows,
    proportionalHeightRow,
    quantizedHeightRows,
    naturalHeightRows,
  } = proof;
  let physical: ReturnType<typeof resizeTableFrame>;
  if (
    certifiedHeightRows &&
    command.height < 0 &&
    heightFrame &&
    after.sizes.every(
      ([w, h], cell) =>
        w === resizeBefore.sizes[cell][0] &&
        (selected.has(cell)
          ? Number.isSafeInteger(h) && h >= 200 && h <= 2147483647
          : h === resizeBefore.sizes[cell][1]),
    )
  ) {
    physical = resizeTableFrame(a, focus, after);
    if (
      physical &&
      (partialHeightFloor(heightFrame, physical, selected, command.height) ||
        (wholeHeightRows &&
          canonicalPartialHeightFloor(
            a,
            focus,
            heightFrame,
            physical,
            resizeBefore,
            after,
            selected,
            command.height,
          )))
    ) {
      // Preserve the old atomic floor no-op outside the new certified
      // explicit policy. Its valid partial step is a real single edit
      // only when each selected declaration equals its physical HU.
      const anchoredPartial =
        (quantizedHeightRows || naturalHeightRows) &&
        [...selected].every((cell) => after.sizes[cell][1] === physical!.cells.get(cell)?.hu);
      // New whole-table content clamps are valid partial edits only
      // when unchanged physical rows keep every authored declaration,
      // and moving rows persist their exact integer physical target.
      // Literal geometry or the explicitly approved same-painter +
      // checked cold-source certificate above remains mandatory.
      const wholePartial =
        wholeHeightRows &&
        [...heightFrame.rows].every(([index, row]) => {
          const next = physical!.rows.get(index)!;
          return row.cells.every(
            (cell) => after.sizes[cell][1] === (next.hu === row.hu ? resizeBefore.sizes[cell][1] : next.hu),
          );
        });
      if (wholeHeightRows && !wholePartial)
        throw Error("전체 표 하한 결과의 변경·보존 행 선언이 달라 원문을 복원했습니다.");
      return !(wholePartial || anchoredPartial);
    }
  }
  // Match the native visible-frame HU base. Shrink is additionally
  // capped by cellSz so a stale minimum never grows on a negative key.
  // Unavailable/ambiguous exact frames retain the old strict base.
  const expected = (cell: number) => {
    const stored = resizeBefore.sizes[cell][1];
    if (!selected.has(cell)) return stored;
    const target = (heightBases?.get(cell) ?? stored) + command.height;
    return command.height < 0 ? Math.min(target, stored) : target;
  };
  // A partially floor-clamped negative step is a verified WHOLE no-op,
  // not an exact shrink. Never retain a partial edit or clear old Redo.
  if (
    !certifiedHeightRows &&
    command.height < 0 &&
    after.sizes.every(
      ([w, h], cell) =>
        w === resizeBefore.sizes[cell][0] &&
        (selected.has(cell)
          ? h >= expected(cell) && h <= resizeBefore.sizes[cell][1]
          : h === resizeBefore.sizes[cell][1]),
    ) &&
    after.sizes.some(([, h], cell) => selected.has(cell) && h !== expected(cell))
  ) {
    if (dragging && heightFrame) {
      physical ??= resizeTableFrame(a, focus, after);
      if (
        physical &&
        draggedHeightFloor(a, focus, heightFrame, physical, resizeBefore, after, selected, command.height)
      )
        return false;
    }
    return true;
  }
  if (
    after.sizes.some(
      ([w, h], cell) =>
        w !== resizeBefore.sizes[cell][0] ||
        ((certifiedHeightRows || proportionalHeightRow) && selected.has(cell)
          ? !Number.isSafeInteger(h) ||
            h < 200 ||
            h > 2147483647 ||
            (command.height < 0 && h > resizeBefore.sizes[cell][1])
          : h !== expected(cell)),
    )
  )
    throw Error("Core 높이 변경 결과가 요청·비대상 치수와 달라 원문을 복원했습니다.");
  if (heightFrame) {
    physical ??= resizeTableFrame(a, focus, after);
    if (!physical) throw Error("높이 변경 후 정확한 표 프레임을 확인할 수 없어 원문을 복원했습니다.");
    // A matching declared envelope does not prove the layout kept the
    // other rows. Check the physical result even for one ordinary row.
    validateResizeTableFrame(heightFrame, physical, selected, command.height);
    if (proportionalHeightRow && !checkedReopenFrame(a, focus, physical, after))
      throw new UnsupportedTableOperation(
        "resize-frame-rollback",
        "Floating inverse did not reproduce the exact saved frame",
      );
  }
}

function checkWidth(
  a: RhwpAdapter,
  focus: Cell,
  command: Resize,
  resizeBefore: Dimensions,
  after: Dimensions,
  wholeWidthBefore: number | undefined,
  cells: readonly CellBox[],
) {
  const selected = new Set(cells.map((c) => c.cellIdx));
  // Width reflow changes the content frame in either direction, not
  // authored cell-height minima. The fixed Core keeps every cellSz
  // height exact; derived row growth must not become a stored floor.
  // Requested widths/outer width and non-target declarations stay strict.
  if (
    after.sizes.some(
      ([w, h], cell) =>
        w !== resizeBefore.sizes[cell][0] + (selected.has(cell) ? command.width : 0) ||
        h !== resizeBefore.sizes[cell][1],
    )
  )
    throw Error("전체 표 너비 변경의 대상·비대상 치수가 달라 원문을 복원했습니다.");
  const columns = new Set(cells.map((c) => c.col)).size;
  if (
    !Number.isSafeInteger(wholeWidthBefore) ||
    a.readModel("getTableProperties", focus.sec, focus.para, focus.control).tableWidth !==
      wholeWidthBefore! + command.width * columns
  )
    throw Error("전체 표 외곽 너비가 요청과 달라 원문을 복원했습니다.");
}

// History calls the returned function after applying the command. True means
// restore the original snapshot without adding history. Throw on a mismatch.
export function prepareResizeVerification(
  a: RhwpAdapter,
  s: Selection,
  command: Resize,
  readCells: () => readonly CellBox[],
  dragging: boolean,
): () => boolean {
  const focus = s.focus;
  if (focus.kind !== "cell") throw Error("크기 변경 대상 셀이 없습니다.");
  const resizeBefore = readDimensions(a, focus);
  const proof =
    !command.redistribute && command.height !== 0
      ? heightProof(a, focus, command, resizeBefore, readCells)
      : undefined;
  const verifyWidth = command.trackBoundary && !command.redistribute;
  const wholeWidthBefore = verifyWidth
    ? (a.readModel("getTableProperties", focus.sec, focus.para, focus.control).tableWidth as number)
    : undefined;
  return () => {
    const after = readDimensions(a, focus);
    if (
      after.rows !== resizeBefore.rows ||
      after.cols !== resizeBefore.cols ||
      after.sizes.length !== resizeBefore.sizes.length
    )
      throw Error("크기 변경 중 표 구성이 변경되어 취소했습니다.");
    const unchanged = after.sizes.every(
      ([w, h], cell) => w === resizeBefore.sizes[cell][0] && h === resizeBefore.sizes[cell][1],
    );
    if (unchanged) return true;
    if (!proof && !verifyWidth) return false;
    const cells = readCells(); // A fresh selection after layout, never the pre-edit boxes.
    if (proof) {
      const restore = checkHeight(
        a,
        focus,
        command,
        resizeBefore,
        after,
        proof,
        new Set(cells.map((c) => c.cellIdx)),
        dragging,
      );
      if (restore !== undefined) return restore;
    }
    if (verifyWidth) checkWidth(a, focus, command, resizeBefore, after, wholeWidthBefore, cells);
    return false;
  };
}
