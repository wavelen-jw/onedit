import type { RhwpAdapter, NavigationRect } from "./adapter.js";
import type { Interaction } from "./interaction.js";
import { type CellBox, type Run, type Selection, type Position, nested, ordered, paraIndex, sameContainer, samePosition, sameTable } from "./model.js";

type Lines = ReturnType<Interaction["lines"]>;
// Retain the existing page-order key for cross-sheet arrow navigation.
// A viewport step instead uses actual paper heights.
const visualOrder = (page: number, y: number) => page * 100000 + y;

type Step = {
  key: string;
  focus: Position;
  selecting: boolean;
  rect: NavigationRect;
  x: number;
  viewport: number;
};

export function navigationOrigin(
  selection: Extract<Selection, {kind: "caret" | "text"}>, direction: -1 | 1, extend: boolean,
) {
  if (extend || selection.kind !== "text" || samePosition(selection.anchor, selection.focus)) return selection.focus;
  return ordered(selection.anchor, selection.focus)[direction > 0 ? 1 : 0];
}

// Both a cell block and a text caret cross the full span of a merged cell.
// The caller owns selection mode, ambiguity checks and the destination offset.
export function adjacentGridSlot(c: CellBox, key: string) {
  const row = c.row + (key === "ArrowDown" ? c.rowSpan : key === "ArrowUp" ? -1 : 0);
  const col = c.col + (key === "ArrowRight" ? c.colSpan : key === "ArrowLeft" ? -1 : 0);
  return {row, col};
}

export function occupiesSlot(c: CellBox, row: number, col: number) {
  return row >= c.row && row < c.row + c.rowSpan && col >= c.col && col < c.col + c.colSpan;
}

export function runInParagraph(a: RhwpAdapter, run: Run, p: Position) {
  const owner = a.position(run, 0);
  return sameContainer(owner, p) && paraIndex(owner) === paraIndex(p);
}
export function linesAtCaret(a: RhwpAdapter,
  lines: Lines, p: Position, rect: NavigationRect,
) {
  const offset = a.textOffset(p);
  return lines.filter(line => line.page === rect.pageIndex && line.y <= rect.y + 2 &&
    line.runs.some(run => runInParagraph(a, run, p) && run.y + run.h >= rect.y &&
      (run.text === ""
        ? samePosition(a.position(run, run.charStart), p)
        : offset >= run.charStart && offset <= run.charStart + Array.from(run.text).length)));
}
function visualTextLineEdgeRun(a: RhwpAdapter,
  lines: Lines, p: Position, atEnd: boolean,
) {
  const runs = lines.flatMap(line => line.runs).filter(run => runInParagraph(a, run, p));
  const run = atEnd ? runs.at(-1) : runs[0];
  if (run) return { run, length: Array.from(run.text).length };
}
export function visualTextLineEdge(a: RhwpAdapter,
  lines: Lines, p: Position, atEnd: boolean,
) {
  const edge = visualTextLineEdgeRun(a, lines, p, atEnd);
  if (edge) return a.position(edge.run, edge.run.charStart + (atEnd ? edge.length : 0));
}

// Work with the same line objects through the current-line exclusion below.
// Owner lookup stays inside the editor’s existing synchronous read fence.
function navigationLines(editor: Pick<Interaction, "adapter" | "lines">, stepInfo: Step) {
  const a = editor.adapter;
  const { key, focus: p, selecting, rect } = stepInfo;
  let boxes: ReturnType<RhwpAdapter["cells"]> | undefined;
  const ownerBoxes = () => p.kind === "cell" && !p.textbox
    ? boxes ??= a.cells(p, "owner-page") : [];
  const horizontalEdge = key === "Home" || key === "End";
  // Text motion exhausts the current cell's own lines before considering
  // another cell. A vertically centered neighbour can lie between these
  // lines but is not an intermediate caret stop inside this cell.
  const cellArrow = p.kind === 'cell' && (key === 'ArrowUp' || key === 'ArrowDown');
  const step = key === 'ArrowDown' ? 1 : -1;
  const base = visualOrder(rect.pageIndex, rect.y);
  const inDirection = (line: {page: number; y: number}) =>
    step * (visualOrder(line.page, line.y) - base) > 2;
  const textbox = p.kind === "cell" && p.textbox;
  const hostPages = textbox ? [rect.pageIndex] : cellArrow && !nested(p) && typeof a.doc.tableNavigationPages === 'function'
    ? a.doc.tableNavigationPages(p.sec, p.para, p.control) : undefined;
  const bounded = hostPages?.includes(rect.pageIndex);
  let ownLines = cellArrow && (!selecting || bounded) ? editor.lines(p, bounded ? rect.pageIndex : undefined) : [];
  if (bounded && !ownLines.some(inDirection)) {
    for (const page of (step > 0 ? hostPages! : hostPages!.slice().reverse())) {
      if ((page - rect.pageIndex) * step <= 0) continue;
      const candidates = editor.lines(p, page);
      if (candidates.length) { ownLines = ownLines.concat(candidates); break; }
    }
    ownLines.sort((left,right)=>left.page-right.page || left.y-right.y);
  }
  const canReturnToHostTable = !selecting && p.kind === "body" &&
    key === "ArrowUp" && a.text(p) === "";
  const hostTablesAbove = new Map<string, boolean>();
  const filterLines = (input: typeof ownLines) => input.map((line) => ({
    ...line,
    // An inline table's body text shares its enclosing line box, not a
    // preceding/following cell line. Leaving the table vertically must
    // not land on that same line's ABC/DEF text because of its top y.
    runs: !selecting && p.kind === "cell" && !nested(p) &&
      (key === "ArrowUp" || key === "ArrowDown")
      ? line.runs.filter((r) => !(r.cellIdx === undefined &&
          r.secIdx === p.sec && r.paraIdx === p.para && ownerBoxes().some((b) =>
            b.pageIndex === line.page && r.y < b.y + b.h && r.y + r.h > b.y)))
      : !selecting && p.kind === "body" &&
        (key === "ArrowUp" || key === "ArrowDown")
        ? line.runs.filter((r) => {
            if (r.cellIdx === undefined || r.secIdx !== p.sec || r.parentParaIdx !== p.para)
              return true;
            if (!canReturnToHostTable || line.page > rect.pageIndex || r.controlIdx === undefined)
              return false;
            const tableFrame = `${line.page}:${r.controlIdx}`;
            if (!hostTablesAbove.has(tableFrame)) {
              // Enter a table from its separate trailing host line, not from a
              // provisional marker sharing the table's leading edge.
              const boxes = a.readModel(
                "getTableCellBboxes", p.sec, p.para, r.controlIdx, line.page,
              ).filter((box) => box.pageIndex === line.page);
              hostTablesAbove.set(tableFrame, boxes.length > 0 &&
                (line.page < rect.pageIndex || boxes.every((box) => box.y + box.h <= rect.y)));
            }
            return hostTablesAbove.get(tableFrame);
          })
        : line.runs,
  })).filter((line) => line.runs.length > 0);
  let lines: typeof ownLines;
  // Selection extension stays in the same cell even at its last line.
  // If the root table range is verified, there is no body fallback.
  if (horizontalEdge) {
    lines = editor.lines(p, rect.pageIndex);
  } else if (textbox && cellArrow || ownLines.some(inDirection) || selecting && bounded) {
    lines = filterLines(ownLines);
  } else if (p.kind === "cell" && p.ancestors?.length && cellArrow && !selecting) {
    // After the current cell's last visual line, try siblings in the same
    // child table. Its numeric control index is local to its host path.
    const siblings = editor.lines(undefined).map(line => ({ ...line,
      runs: line.runs.filter(r => r.cellIdx !== undefined && sameTable(p, a.position(r, 0))),
    })).filter(line => line.runs.length > 0);
    if (siblings.some(inDirection)) {
      lines = siblings;
    } else {
      const parent = a.fromPath(p.sec, p.para, p.ancestors, 0);
      // Exit to adjacent text in the immediate parent, not to the marker
      // of the child table just left or an unrelated overlapping cell.
      lines = editor.lines(parent).map(line => ({ ...line,
        runs: line.runs.filter(r => paraIndex(a.position(r, 0)) !== paraIndex(parent)),
      })).filter(line => line.runs.length > 0);
    }
  } else if (bounded) {
    // Only the nearest eligible line can win. Do not read layout in later sections
    // once it is known. Keep the host-line exclusion used by the full traversal.
    lines = filterLines(editor.lines(undefined, rect.pageIndex));
    for (let page = rect.pageIndex + step; page >= 0 && page < a.pageCount; page += step) {
      if (lines.some(l => inDirection(l) && (l.page !== rect.pageIndex ||
          !(l.y <= rect.y + 2 && l.runs.some(r => r.y + r.h >= rect.y))))) break;
      lines.push(...filterLines(editor.lines(undefined, page)));
    }
    lines.sort((left,right)=>left.page-right.page || left.y-right.y);
  } else {
    lines = filterLines(editor.lines(selecting || nested(p) ? p : undefined));
  }
  return { lines, ownerBoxes, cellArrow, textbox, ownLines, inDirection };
}

function edgeTarget(
  a: RhwpAdapter, {key, focus: p, rect}: Step, lines: Lines, current: Lines,
) {
  const textbox = p.kind === "cell" && p.textbox;
  const ownLine = textbox && !current.length ? lines.filter(line =>
    line.page === rect.pageIndex &&
    line.runs.some(run => runInParagraph(a, run, p) &&
      run.charStart <= p.offset && p.offset <= run.charStart + Array.from(run.text).length))
    .sort((a, b) => Math.abs(a.y - rect.y) - Math.abs(b.y - rect.y)).slice(0, 1) : current;
  const atEnd = key === "End";
  const edgeRun = visualTextLineEdgeRun(a, ownLine, p, atEnd);
  const target = edgeRun && a.visualRunCaret(edgeRun.run, rect.pageIndex, atEnd ? edgeRun.length : 0);
  if (p.kind === "body") {
    const inline = a.inline(p);
    // The host's text runs omit the table's real logical control slot.
    // Include that slot only for the sole inline table on this visual
    // line; cell End stays inside its exact cell owner above.
    const table = inline.length === 1 ? inline[0] : undefined;
    if (table?.boxes.some(b => b.pageIndex === rect.pageIndex &&
        rect.y + rect.height > b.y && rect.y < b.y + b.h)) {
      const next = target?.position ?? p;
      const offset = atEnd ? Math.max(next.offset, table.offset + 1) : Math.min(next.offset, table.offset);
      return { position: { ...p, offset }, rect: next.offset === offset ? target?.rect : undefined };
    }
  }
  return target;
}

function verticalTarget(
  a: RhwpAdapter, {key, focus: p, rect, selecting, x, viewport}: Step, current: Lines,
  {lines, ownerBoxes, cellArrow, textbox, ownLines, inDirection}: ReturnType<typeof navigationLines>,
) {
  const down = key === "ArrowDown" || key === "PageDown";
  const base = visualOrder(rect.pageIndex, rect.y);
  const verticalArrow = key === "ArrowUp" || key === "ArrowDown";
  let eligible = lines.filter((l) => !current.includes(l) &&
    // Empty object-host runs can have different text and caret metrics.
    // Their one logical stop cannot be the next stop on the current page.
    !(verticalArrow && l.page === rect.pageIndex && l.runs.every(r =>
      r.text === "" && samePosition(a.position(r, r.charStart), p))) && (
    down
      ? visualOrder(l.page, l.y) > base + 2
      : visualOrder(l.page, l.y) < base - 2
  ));
  if (cellArrow && !textbox && !selecting && !ownLines.some(inDirection)) {
    // A tall or merged neighbour can have a closer baseline in another
    // column. Stay in the column under the preserved x when it has a row.
    const column = eligible.map(line => ({ ...line, runs: line.runs.filter(run => {
      if (run.cellIdx === undefined) return false;
      const owner = a.position(run, 0);
      return owner.kind === "cell" && sameTable(p, owner) && ownerBoxes().some(box =>
        box.cellIdx === owner.cell && box.pageIndex === line.page &&
        x >= box.x && x < box.x + box.w);
    }) })).filter(line => line.runs.length > 0);
    if (column.length) eligible = column;
  }
  if (!eligible.length) return;
  let targetY: number;
  let page: number;
  if (key.startsWith("Page")) {
    const offsets: number[] = [];
    let height = 0;
    for (let n = 0; n < a.pageCount; n++) {
      offsets.push(height);
      height += a.readLayout("getPageInfo", n).height;
    }
    const global = (l: { page: number; y: number }) =>
      offsets[l.page] + l.y;
    const target =
      offsets[rect.pageIndex] + rect.y + (down ? viewport : -viewport);
    const chosen = eligible.reduce((best, l) =>
      Math.abs(global(l) - target) < Math.abs(global(best) - target)
        ? l
        : best,
    );
    targetY = chosen.y;
    page = chosen.page;
  } else {
    const chosen = down ? eligible[0] : eligible.at(-1)!;
    targetY = chosen.y;
    page = chosen.page;
  }
  let candidates = eligible
    .filter((l) => l.page === page && Math.abs(l.y - targetY) < 2)
    .flatMap((l) => l.runs);
  // Enter the inline cell occupying the preferred x rather than its
  // enclosing ABC/DEF line. Boxes and run ownership come from Core;
  // no fabricated offsets or nested-cell traversal policy.
  if (!selecting && p.kind === "body" && (key === "ArrowUp" || key === "ArrowDown")) {
    for (const host of candidates.filter((r) => r.cellIdx === undefined)) {
      const hostPosition = a.position(host, host.charStart);
      const tables = a.inline(hostPosition);
      const available = tables.flatMap((t) => t.boxes.filter((b) =>
        b.pageIndex === page && host.y < b.y + b.h && host.y + host.h > b.y)
        .map((b) => ({ table: t.controlIndex, cell: b.cellIdx, box: b })));
      const inside = available.filter(({ box: b }) => x >= b.x && x < b.x + b.w);
      const distance = ({ box: b }: typeof available[number]) => Math.max(b.x - x, x - b.x - b.w, 0);
      const nearest = Math.min(...available.map(distance));
      const entries = inside.length ? inside : available.filter((e) => distance(e) === nearest);
      const cellLines = eligible.map((l) => ({ ...l, runs: l.runs.filter((r) =>
        l.page === page && r.secIdx === host.secIdx && r.parentParaIdx === host.paraIdx &&
        (r.cellPath?.length ?? 0) <= 1 && entries.some((e) => r.controlIdx === e.table && r.cellIdx === e.cell))
      })).filter((l) => l.runs.length);
      const edge = down ? cellLines[0] : cellLines.at(-1);
      if (edge) { candidates = edge.runs; break; }
    }
  }
  const nearestStop = (r: typeof candidates[number]) => {
    let index = 0, distance = Math.abs(r.x + (r.charX[0] ?? 0) - x);
    for (let i = 1; i < r.charX.length; i++) {
      const delta = Math.abs(r.x + r.charX[i] - x);
      if (delta < distance) { index = i; distance = delta; }
    }
    return {r, index, distance};
  };
  if (key === "ArrowUp" || key === "ArrowDown") {
    // Compare actual caret stops on the chosen line. An edge of a
    // neighbouring run can be nearer than either edge of a wide run
    // even when a caret inside that wide run is at the requested X.
    const stop = candidates.map(nearestStop).reduce((best, current) =>
      current.distance < best.distance ? current : best);
    return a.visualRunCaret(stop.r, page, stop.index);
  } else {
    const r = candidates.reduce((b, r) =>
      Math.min(Math.abs(x - r.x), Math.abs(x - r.x - r.w)) <
      Math.min(Math.abs(x - b.x), Math.abs(x - b.x - b.w)) ? r : b);
    return a.visualRunCaret(r, page, nearestStop(r).index);
  }
}

// Resolve a target only. Interaction publishes the resulting caret/selection
// after all native lookups have succeeded.
export function visualMoveTarget(editor: Pick<Interaction, "adapter" | "lines">, step: Step) {
  const view = navigationLines(editor, step);
  const current = linesAtCaret(editor.adapter, view.lines, step.focus, step.rect);
  return step.key === "Home" || step.key === "End"
    ? edgeTarget(editor.adapter, step, view.lines, current)
    : verticalTarget(editor.adapter, step, current, view);
}
