import type { RhwpAdapter } from './adapter.js';
import { floatingCellTable } from './adapter-position.js';
import { shapeRuns } from './char-shape-runs.js';
import type { CursorListRow } from './cursor-model-memo.js';
import { cellPath, ordered, type Position, type Selection } from './model.js';
import type { SelectionBox } from './selection-display.js';

type TableParagraphSelection = Extract<Selection, { kind: 'text' }> & { cellParagraphTable: number };
type CellTableControl = {controlIndex: number; props?: {Lock?: number}};

export function selectsCellParagraphTable(s: Selection): s is TableParagraphSelection {
  return s.kind === 'text' && s.cellParagraphTable !== undefined;
}

function selectedTable(a: RhwpAdapter, s: TableParagraphSelection) {
  const [from, to] = ordered(s.anchor, s.focus);
  const table = floatingCellTable.call(a, from);
  const child = a.child(from);
  if (from.kind !== 'cell' || to.kind !== 'cell' || from.cellPara !== to.cellPara ||
      from.offset !== 0 || to.offset !== a.length(to) || !table ||
      table.controlIndex !== s.cellParagraphTable ||
      child?.kind !== 'cell' || child.control !== table.controlIndex)
    throw Error('선택한 셀 문단의 표를 확인할 수 없습니다.');
  return { from, to, table, child };
}

export function cellParagraphTableBoxes(a: RhwpAdapter, s: TableParagraphSelection): SelectionBox[] {
  return a.cells(selectedTable(a, s).child)
    .map(({pageIndex,x,y,w,h}) => ({pageIndex,x,y,width:w,height:h}));
}

export function checkCellParagraphTableEdit(
  a: RhwpAdapter, s: TableParagraphSelection, checkEditable = (p: Position) => a.assertEditable(p),
) {
  const { from, to, table } = selectedTable(a, s);
  assertCellTableRemovable(a, from, table, checkEditable);
  return { from, to, table };
}

export function assertCellTableRemovable(
  a: RhwpAdapter, from: Extract<Position, {kind: 'cell'}>,
  table: CellTableControl,
  checkEditable = (p: Position) => a.assertEditable(p),
) {
  checkEditable(from);
  const path = cellPath(from);
  for (let depth = 1; depth < path.length; depth++) {
    const props = a.call('getCellPropertiesByPath', from.sec, from.para,
      JSON.stringify(path.slice(0, depth + 1)), path[depth].cellIndex);
    if (props.cellProtect !== false) throw Error('보호된 셀은 편집할 수 없습니다.');
  }
  if (table.props?.Lock) throw Error('잠긴 표가 포함된 셀 문단은 편집할 수 없습니다.');
  const {lists} = a.call<{lists: CursorListRow[]}>('getCursorModel');
  const list = a.list(from).listId;
  const owned = lists.filter(row => row.hostListId === list &&
    row.hostPara === from.cellPara && row.controlIndex === table.controlIndex);
  if (!owned.length || owned.length !== owned[0].cellCount)
    throw Error('선택한 표의 셀 범위를 확인할 수 없습니다.');
  const descendants = new Set<number>();
  for (const row of owned) {
    if (!row.isCell || row.row === undefined || descendants.has(row.listId))
      throw Error('선택한 표의 하위 소유자를 확인할 수 없습니다.');
    descendants.add(row.listId);
    const p = a.listPosition(row, lists);
    if (a.call('getCellPropertiesByPath', from.sec, from.para, a.path(p), row.cellIndex).cellProtect)
      throw Error('보호된 하위 셀이 포함된 표는 편집할 수 없습니다.');
    owned.push(...lists.filter(item => item.hostListId === row.listId));
  }
  if (a.call<{list: number; props?: {Lock?: number}}[]>('getControls')
      .some(control => descendants.has(control.list) && control.props?.Lock))
    throw Error('잠긴 개체가 포함된 표는 편집할 수 없습니다.');
}

function prepareCellTableRemoval(a: RhwpAdapter, from: Extract<Position, {kind: 'cell'}>, controlIndex: number) {
  const path = a.path(from), text = a.text(from);
  const positions = () => a.call<number[]>('getControlTextPositions', from.sec, from.para, path);
  const before = positions();
  if (before[controlIndex] === undefined) throw Error('지울 표의 기준 위치를 확인할 수 없습니다.');
  const expected = before.filter((_, index) => index !== controlIndex);
  const length = a.length(from);
  const styles = () => length > 0 ? JSON.stringify(shapeRuns(a, from, 0, length)) : '';
  const beforeStyles = styles();
  return () => {
    const result = a.call<{ok: boolean}>('deleteCellTableControlByPath', from.sec, from.para, path, controlIndex);
    if (result.ok !== true || a.text(from) !== text || styles() !== beforeStyles ||
        JSON.stringify(positions()) !== JSON.stringify(expected))
      throw Error('지운 표와 주변 글자·서식의 보존 결과를 확인할 수 없습니다.');
  };
}

export function prepareInlineCellTableRemoval(a: RhwpAdapter, from: Extract<Position, {kind: 'cell'}>,
  table: CellTableControl) {
  assertCellTableRemovable(a, from, table);
  const remove = prepareCellTableRemoval(a, from, table.controlIndex);
  return (): Selection => {
    remove();
    a.validate(from);
    a.exportChecked();
    return {kind:'caret', focus:from};
  };
}

export function prepareCellParagraphTableEdit(
  a: RhwpAdapter, s: TableParagraphSelection, insert: (focus: ReturnType<typeof selectedTable>['from']) => Selection,
) {
  const { from, to, table } = checkCellParagraphTableEdit(a, s);
  const remove = prepareCellTableRemoval(a, from, table.controlIndex);
  return () => {
    remove();
    if (to.offset > 0) a.remove(from, to);
    if (a.length(from) !== 0 || floatingCellTable.call(a, from))
      throw Error('선택한 문자와 표가 함께 제거됐는지 확인할 수 없습니다.');
    const selection = insert(from);
    a.exportChecked();
    return selection;
  };
}
