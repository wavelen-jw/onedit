import { pixelsPerHu } from "./layout-units.js";
import type { RhwpAdapter } from './adapter.js';
import { bodyPageBounds } from './body-corner-guides.js';
import { cellPath, sameTable, type CellBox, type Position } from './model.js';
import { UnsupportedTableOperation } from './table-capability.js';

type Cell = Extract<Position, {kind:'cell'}>;
type Track = { axis:'row'|'column'; index:number; count?:number; delta:number; local?:true };
type StoredCell = {cellIndex:number; row:number; col:number; rowSpan:number; colSpan:number; width:number; height:number};
type Grid = {rowCount:number; colCount:number; cells:StoredCell[]};

function refusal(reason: string) {
  return new UnsupportedTableOperation('resize-track-'+reason, '중첩 표의 크기를 변경하지 않았습니다.');
}

function structure(a: RhwpAdapter, owner: Cell): Grid {
  const {path,targetId} = a.captureParagraph(owner);
  return a.readModel('getTableStructureByPath', owner.sec, owner.para, JSON.stringify(path), targetId).table;
}

function completeGrid({cells,rowCount,colCount}: Grid) {
  const covered = new Set<number>();
  return cells.length > 0 && cells.every((c,i) => {
    if (c.cellIndex !== i || c.row < 0 || c.col < 0 || c.rowSpan < 1 || c.colSpan < 1 ||
        c.row + c.rowSpan > rowCount || c.col + c.colSpan > colCount) return false;
    for (let row = c.row; row < c.row + c.rowSpan; row++) {
      for (let col = c.col; col < c.col + c.colSpan; col++) {
        const slot = row * colCount + col;
        if (covered.has(slot)) return false;
        covered.add(slot);
      }
    }
    return true;
  }) && covered.size === rowCount * colCount;
}

function trackRange(cell: StoredCell, axis: Track['axis']) {
  return axis === 'row' ? [cell.row,cell.row + cell.rowSpan] : [cell.col,cell.col + cell.colSpan];
}

// A merged cell contributes a distance between two boundaries. Use those
// distances together with the unmerged tracks and verify every span.
function axisBoundaries(grid: Grid, axis: Track['axis']) {
  const count = axis === 'row' ? grid.rowCount : grid.colCount;
  const edges = Array.from({length:count+1}, () => [] as {index:number;offset:number}[]);
  for (const c of grid.cells) {
    const [start,end] = trackRange(c,axis);
    const extent = axis === 'row' ? c.height : c.width;
    edges[start].push({index:end,offset:extent});
    edges[end].push({index:start,offset:-extent});
  }
  const boundaries = new Map([[0,0]]);
  const queue = [0];
  for (const index of queue) {
    for (const edge of edges[index]) {
      const value = boundaries.get(index)! + edge.offset;
      const known = boundaries.get(edge.index);
      if (known === undefined) {
        boundaries.set(edge.index,value);
        queue.push(edge.index);
      } else if (known !== value) return;
    }
  }
  const result = Array.from({length:count+1},(_,index) => boundaries.get(index) ?? NaN);
  if (result.some((size,i) => !Number.isSafeInteger(size) || (i>0 && size<=result[i-1]))) return;
  return result;
}

// A local seam is a transfer between two physical cells, not a whole-column
// resize. The split child may have no painted parent box on this page.
// Reconstruct the pair on both pointer pick and command replay. A repeated
// heading or a cut cell cannot be identified by page-local proximity alone.
export function splitChildPair(boxes:readonly CellBox[], owner:Cell, page:number) {
  if (!owner.ancestors?.length || !boxes.some(b=>b.pageIndex!==page)) return;
  const left = boxes.filter(b=>b.cellIdx===owner.cell);
  if (left.length!==1 || left[0].pageIndex!==page) return;
  const cell=left[0];
  if (cell.rowSpan!==1 || cell.colSpan!==1) return;
  const right=boxes.filter(b=>b.row===cell.row && b.col===cell.col+1);
  if (right.length!==1) return;
  const peer=right[0];
  if (peer.pageIndex!==page || peer.rowSpan!==1 || peer.colSpan!==1 ||
      boxes.some(b=>b!==peer && b.cellIdx===peer.cellIdx) ||
      cell.y!==peer.y || cell.h!==peer.h || Math.abs(cell.x+cell.w-peer.x)>.2) return;
  return {cell,peer};
}

// A row-local drag can leave different column widths in different rows.
// Retain that freedom only for a complete unmerged grid whose rows all
// close to the same exact HU total. Each changed cell is checked below.
function independentColumnWidth(grid:Grid) {
  if (grid.cells.some(c=>c.rowSpan!==1 || c.colSpan!==1)) return;
  const rows=Array<number>(grid.rowCount).fill(0);
  for (const c of grid.cells) rows[c.row]+=c.width;
  if (rows.some(width=>width!==rows[0])) return;
  return rows[0];
}

const inside = (x:number,y:number,w:number,h:number, b:{left:number;top:number;right:number;bottom:number}) =>
  x >= b.left - .2 && y >= b.top - .2 && x + w <= b.right + .2 && y + h <= b.bottom + .2;

function visibleText(a: RhwpAdapter, usePaper = false) {
  const characters = new Map<string,string>();
  for (let page=0;page<a.pageCount;page++) {
    const info = a.readLayout('getPageInfo',page);
    const bounds = usePaper ? {left:0,top:0,right:info.width,bottom:info.height} : bodyPageBounds(info);
    if (!bounds) throw refusal('exceedsFrame');
    for (const run of a.runs(page)) {
      if (!run.text) continue;
      const inkWidth = run.charX[Array.from(run.text.trimEnd()).length] ?? run.w;
      if (!inside(run.x,run.y,inkWidth,run.h,bounds)) continue;
      const owner = JSON.stringify([run.secIdx,run.parentParaIdx,run.paraIdx,run.cellPath,run.cellIdx]);
      for (const [i,ch] of Array.from(run.text).entries())
        characters.set(`${owner}/${run.charStart+i}`,ch);
    }
  }
  return characters;
}

function containsVisibleText(a: RhwpAdapter, before: ReadonlyMap<string,string>, usePaper = false) {
  const after = visibleText(a,usePaper);
  for (const [key,char] of before) if (after.get(key) !== char) throw refusal('splitPostLayoutFlowChanged');
}

function layout(a: RhwpAdapter, owner: Cell, grid: Grid, text: readonly string[][], existingOverflowPage?: number) {
  const boxes = a.cells(owner);
  const fragments = Array.from({length:grid.cells.length}, () => [] as CellBox[]);
  const onPage = new Map<number, Map<number,CellBox>>();
  for (const box of boxes) {
    const cell = grid.cells[box.cellIdx];
    if (!cell || box.row !== cell.row || box.col !== cell.col ||
        box.rowSpan !== cell.rowSpan || box.colSpan !== cell.colSpan ||
        ![box.x,box.y,box.w,box.h].every(Number.isFinite) || box.w <= 0 || box.h <= 0)
      throw refusal('unownedRangeFrame');
    const page = onPage.get(box.pageIndex) ?? new Map<number,CellBox>();
    if (page.has(box.cellIdx)) throw refusal('unownedRangeFrame');
    page.set(box.cellIdx,box);
    onPage.set(box.pageIndex,page);
    fragments[box.cellIdx].push(box);
  }
  if (fragments.some(cell => !cell.length)) throw refusal('unownedRangeFrame');

  let overflowPage: number | undefined;
  const ink = text.map(cell => cell.map(() => new Map<number,string>()));
  const depth = cellPath(owner).length;
  for (const [page, positions] of onPage) {
    const paper = a.readLayout('getPageInfo', page);
    const bounds = bodyPageBounds(paper);
    if (!bounds) throw refusal('exceedsFrame');
    // The logical parent's content width is checked before changing a column.
    // A floating ancestor can occupy the paper margin across pages without
    // providing a separate painted parent cell fragment on each page.
    const frame = {...bounds, left:0, right:paper.width};
    const local = [...positions.values()];
    if (local.some(b => !inside(b.x,b.y,b.w,b.h,frame))) {
      // Some oversized objects are drawn in full on one sheet and clipped by
      // the paper. Only reuse that layout if every cell has its original
      // owner and an enclosing parent fragment, including below the paper edge.
      if (onPage.size !== 1 || local.length !== grid.cells.length ||
          existingOverflowPage !== undefined && existingOverflowPage !== page ||
          !local.some(b => b.y+b.h > paper.height)) throw refusal('exceedsFrame');
      const host = owner.ancestors?.at(-1);
      if (!host) throw refusal('unownedRangeFrame');
      const parent: Cell = {...owner, ancestors:owner.ancestors!.slice(0,-1),
        control:host.controlIndex, cell:host.cellIndex, cellPara:host.cellParaIndex, offset:0};
      const enclosing = a.cells(parent).filter(b => b.cellIdx===host.cellIndex && b.pageIndex===page);
      const cell = positions.get(owner.cell);
      if (enclosing.length!==1 || !cell || !inside(cell.x,cell.y,cell.w,cell.h,frame))
        throw refusal('exceedsFrame');
      const h=enclosing[0];
      const parentFrame = {left:Math.max(0,h.x),top:Math.max(bounds.top,h.y),
        right:Math.min(paper.width,h.x+h.w),bottom:h.y+h.h};
      if (!local.every(b => inside(b.x,b.y,b.w,b.h,parentFrame))) throw refusal('exceedsFrame');
      overflowPage=page;
    }
    for (const run of a.runs(page)) {
      if (!run.text || run.cellPath?.length !== depth || run.secIdx !== owner.sec || run.parentParaIdx !== owner.para) continue;
      const position = a.position(run, run.charStart);
      if (position.kind !== 'cell' || !sameTable(position, owner)) continue;
      const box = positions.get(position.cell);
      // A line's advance includes trailing whitespace outside painted ink.
      const inkLength = Array.from(run.text.trimEnd()).length;
      const inkWidth = run.charX[inkLength] ?? run.w;
      if (!box || inkLength > 0 && !inside(run.x,run.y,inkWidth,run.h,
        {left:box.x,top:box.y,right:box.x + box.w,bottom:box.y + box.h}))
        throw refusal('contentHeightFloor');
      const paragraph = ink[position.cell]?.[position.cellPara];
      if (!paragraph) throw refusal('unownedRangeFrame');
      for (const [i,character] of Array.from(run.text).entries()) {
        const offset = run.charStart + i;
        if (paragraph.has(offset)) throw refusal('unownedRangeFrame');
        paragraph.set(offset,character);
      }
    }
  }
  if (text.some((cell,c) => cell.some((paragraph,p) => {
    const chars = Array.from(paragraph);
    return ink[c][p].size !== chars.length || chars.some((char,i) => ink[c][p].get(i) !== char);
  }))) throw refusal('splitPostLayoutFlowChanged');
  return {fragments, overflowPage, partition:fragments.map(cell=>cell.map(box=>box.pageIndex).sort((a,b)=>a-b)), pages:a.pageCount};
}

export function prepareNestedTrackResize(a: RhwpAdapter, owner: Cell, page: number, track: Track) {
  if (!owner.ancestors?.length || typeof a.doc.resizeTableCellsByPath !== 'function') return;
  const grid = structure(a, owner);
  if (!completeGrid(grid)) return;
  const boundaries = axisBoundaries(grid,track.axis);
  const independent = !boundaries && track.axis==='column' ? independentColumnWidth(grid) : undefined;
  const stop = track.index + (track.count ?? 1);
  if (independent!==undefined ? stop>grid.colCount : boundaries?.[stop]===undefined) return;
  const pair=track.local ? splitChildPair(a.cells(owner),owner,page) : undefined;
  if (track.local) {
    if (!pair || track.axis!=='column' || pair.cell.col!==track.index || stop!==pair.peer.col) return;
    a.assertEditable({...owner,cell:pair.peer.cellIdx,cellPara:0,offset:0});
  }

  const path = a.path(owner);
  const parent = a.readModel('getCellOwnPropertiesByPath', owner.sec, owner.para, JSON.stringify(owner.ancestors));
  const controlLists = new Set(a.readModel('getControls').map(control=>control.list));
  const texts: string[][] = [];
  for (const cell of grid.cells) {
    const position = {...owner,cell:cell.cellIndex,cellPara:0,offset:0};
    const props = a.cellAppearanceProps(position);
    if (props.cellProtect || props.editableInForm || props.fieldName) throw refusal('protectedAffectedCell');
    if (props.textDirection || controlLists.has(a.list(position).listId)) return;
    texts.push(Array.from({length:a.count(position)},(_,cellPara)=>a.text({...position,cellPara})));
  }

  const before = layout(a,owner,grid,texts);
  if (!before.partition[owner.cell]?.includes(page)) return;
  const dimension = track.axis === 'row' ? 'height' : 'width';
  const scale = pixelsPerHu(a.doc.getDpi());
  const extent = (fragments: CellBox[]) => fragments.reduce((total,box)=>total+box.h,0);
  const resizingRow = grid.cells.filter(c=>c.row<=track.index&&track.index<c.row+c.rowSpan);
  const cutRow = track.axis==='row'&&resizingRow.some(c=>before.fragments[c.cellIndex].length>1);
  // For a row split through its contents, the declared cell height can be
  // below the accepted painted extent. Step from that extent, including
  // the closing fragment, rather than growing an unused stored minimum.
  const physical = cutRow ? extent(before.fragments[resizingRow[0].cellIndex]) : 0;
  if(cutRow&&resizingRow.some(c=>c.rowSpan!==1||
      Math.abs(extent(before.fragments[c.cellIndex])-physical)>.2))
    throw refusal('unownedRangeFrame');
  const measured = cutRow ? Math.round(physical/scale) : 0;
  const expected = grid.cells.map(cell => {
    const [start,end] = trackRange(cell,track.axis);
    const affected = !pair ? Math.max(0,Math.min(end,stop)-Math.max(start,track.index))
      : cell.cellIndex===owner.cell ? 1 : cell.cellIndex===pair.peer.cellIdx ? -1 : 0;
    const base = cutRow&&affected ? Math.max(cell.height,measured) : cell[dimension];
    return {...cell,[dimension]:base + affected * track.delta};
  });
  if ((!cutRow&&!pair&&boundaries?.slice(track.index,stop).some((start,i)=>boundaries[track.index+i+1]-start+track.delta<200)) ||
      expected.some(cell => cell[dimension] < 200 || cell[dimension] > 2147483647))
    throw refusal(track.axis === 'row' ? 'contentHeightFloor' : 'contentWidthFloor');
  const increase=pair ? 0 : (stop-track.index)*track.delta;
  if (track.axis === 'column' && (independent ?? boundaries!.at(-1)!) + increase > parent.width - parent.paddingLeft - parent.paddingRight)
    throw refusal('exceedsFrame');

  const updates = expected.flatMap((cell,i) => cell[dimension] === grid.cells[i][dimension] ? [] : [{
    cellIdx:i, widthDelta:cell.width-grid.cells[i].width, heightDelta:cell.height-grid.cells[i].height,
  }]);
  if (!updates.length) return;
  const doc = a.doc, revision = a.revision;
  return {unchanged:false, apply():false|void {
    if (a.doc !== doc || a.revision !== revision || a.transientEdit) throw refusal('stalePlan');
    const clipped = before.overflowPage !== undefined;
    const body = visibleText(a,clipped);
    a.call('resizeTableCellsByPath', owner.sec, owner.para, path, JSON.stringify(updates));
    const after = structure(a,owner);
    const painted = layout(a,owner,after,texts,before.overflowPage);
    if (painted.overflowPage !== before.overflowPage) throw refusal('splitPostLayoutFlowChanged');
    if (JSON.stringify(after.cells) !== JSON.stringify(expected))
      throw refusal('splitPostLayoutFlowChanged');
    if (track.axis === 'row' && painted.fragments.some((boxes,i) =>
      boxes.some(box => !before.fragments[i].some(old => old.x === box.x && old.w === box.w))))
      throw refusal('splitPostLayoutFlowChanged');
    if (track.axis === 'column' && updates.some(({cellIdx,widthDelta}) => painted.fragments[cellIdx].some(box =>
      Math.abs(box.w - before.fragments[cellIdx][0].w - widthDelta * scale) > .2)))
      throw refusal('splitPostLayoutFlowChanged');
    if (track.axis === 'row' && updates.some(({cellIdx,heightDelta}) =>
      Math.abs(extent(painted.fragments[cellIdx]) - extent(before.fragments[cellIdx]) -
        (cutRow ? track.delta : heightDelta) * scale) > .2))
      throw refusal('contentHeightFloor');
    const repartitioned = painted.pages !== before.pages ||
      JSON.stringify(painted.partition) !== JSON.stringify(before.partition);
    if (!repartitioned && !clipped) a.exportChecked();
    else {
      containsVisibleText(a,body,clipped);
      // Page ownership may change, but each split run must still appear once
      // inside its owning cell both now and after HWPX is opened independently.
      a.withCheckedReopen(reopened => {
        const cold = layout(reopened,owner,structure(reopened,owner),texts,before.overflowPage);
        if (cold.pages !== painted.pages || JSON.stringify(cold.fragments) !== JSON.stringify(painted.fragments))
          throw refusal('splitPostLayoutFlowChanged');
        containsVisibleText(reopened,body,clipped);
      });
    }
  }} as const;
}
