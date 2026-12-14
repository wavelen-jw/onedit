import {type RoutedCommand} from "./command-route.js";
import {coreRuntimeHasCapability} from "./core-runtime.js";
import {prepareTextboxEdit} from "./textbox-edit.js";
import {prepareTableObject} from "./table-object-command.js";
import {prepareRemainingEdit, prepareTablePartEdit} from "./remaining-shortcut-commands.js";
import {preparePaper} from "./shortcut-supported2.js";
import {prepareCanvasGroup} from "./object-group-selection.js";
import {prepareUngroup} from "./object-ungroup.js";
import {prepareEqualCells} from "./cell-equal.js";
import {prepareParagraphMove} from "./paragraph-move.js";
import {prepareControlKey, prepareControlOffset} from "./control-shortcuts.js";
import {editNestedTable} from "./nested-table-structure.js";
import {type Selection, nested} from "./model.js";
import type {Interaction} from "./interaction.js";
import {prepared, type PreparedEdit} from "./prepared-edit.js";

type Target = Exclude<RoutedCommand<"target">, {type: "delete-line-end" | "delete-current-line" | "delete-word"}>;

export function prepareTargetEdit(
  ctx: Pick<Interaction, "adapter" | "tableSplitDraftTarget">, command: Target, s: Selection,
): PreparedEdit | undefined {
  const a = ctx.adapter;
  switch (command.type) {
    case "textbox-edit": return prepared(command.type, prepareTextboxEdit(a,s,command.change), "replace");
    case "remaining-edit": {
      if (command.change.kind === "table-part") {
        const {undo,apply,redo} = prepareTablePartEdit(a,s,command.change.operation);
        return prepared("remaining-table-part", apply, "structure", {undoSelection:undo, redoSelection:redo});
      }
      return prepared("remaining-"+command.change.kind, prepareRemainingEdit(a,s,command.change), "structure");
    }
    case "paragraph-move": {
      const plan = prepareParagraphMove(a,s,command.direction);
      return plan && prepared(command.type, plan.apply, "move", {undoSelection:plan.undo, redoSelection:plan.redo});
    }
    case "cell-equal": return prepared(command.type, prepareEqualCells(a,s,command.axis), "move");
    case "paper": return prepared(command.type, preparePaper(a,s,command.change), "move");
    case "table-split": return prepareSplit(ctx, command, s);
    case "table-object": {
      if (s.kind === "objects") throw Error("표 한 개를 선택하세요.");
      const apply = prepareTableObject(a,s,command.action,command.props);
      if (!apply) return;
      const before = a.doc.exportHwpx();
      let unchanged = false;
      return prepared(command.type, () => {
        const {selection,bytes} = apply();
        unchanged = before.length === bytes.length && before.every((v,i) => v === bytes[i]);
        return selection;
      }, "structure", {unchanged:() => unchanged});
    }
    case "object-group": return prepared(command.type, prepareCanvasGroup(a,s), "structure");
    case "object-ungroup": return prepared(command.type, prepareUngroup(a,s), "structure");
    case "control-offset": return prepared(command.type, prepareControlOffset(a,s,command.dx,command.dy), "move");
    case "control-key": return prepared(command.type, prepareControlKey(a,s,command.action), "move");
    default: command satisfies never; throw Error("선택 대상 편집 명령을 확인할 수 없습니다.");
  }
}

function prepareSplit(
  ctx: Pick<Interaction, "adapter" | "tableSplitDraftTarget">,
  command: Extract<Target,{type:"table-split"}>, s: Selection,
): PreparedEdit | undefined {
  const a = ctx.adapter;
  const {focus: p, selected, merged: mergedSplit}=ctx.tableSplitDraftTarget(s);
  const child = nested(p);
  if(![command.rows,command.cols].every(n=>Number.isSafeInteger(n)&&n>=1&&n<=16)||typeof command.equalHeight!=='boolean')throw Error('나눌 줄·칸 수는 1~16 정수로 입력하세요.');
  if(command.rows===1&&command.cols===1)return;
  const request=command;
  const r0=Math.min(...selected.map(c=>c.row)),c0=Math.min(...selected.map(c=>c.col));
  const r1=Math.max(...selected.map(c=>c.row+c.rowSpan))-1,c1=Math.max(...selected.map(c=>c.col+c.colSpan))-1;
  const area=selected.reduce((sum,c)=>sum+c.rowSpan*c.colSpan,0);
  if(area!==(r1-r0+1)*(c1-c0+1)||new Set(selected.map(c=>c.cellIdx)).size!==selected.length)throw Error('나눌 셀을 정확한 사각형으로 선택하세요.');
  const dimensions = () => {
    if (!child) return a.readLayout('getTableDimensions',p.sec,p.para,p.control);
    const cells = a.cells(p);
    return {rowCount: Math.max(...cells.map(c=>c.row+c.rowSpan)),
            colCount: Math.max(...cells.map(c=>c.col+c.colSpan))};
  };
  const structuralSplit = child || (mergedSplit || request.rows > 1)
    && coreRuntimeHasCapability(a.doc, "structural-table-frame");
  const original=structuralSplit||mergedSplit?dimensions():undefined;
  const undoSelection:Selection=s.kind==='cells'&&selected.length===1
    ? {...s,anchor:{...s.anchor,cellPara:0,offset:0},focus:{...s.focus,cellPara:0,offset:0}}
    : s;
  return prepared(command.type, () => {
    if (structuralSplit) {
      editNestedTable(a, s, "split", selected.map(c=>c.cellIdx), undefined, request);
    } else if (mergedSplit) {
      const receipt = a.call("splitTableCellsInRangeEx", JSON.stringify({
        sectionIdx: p.sec, parentParaIdx: p.para, controlIdx: p.control,
        startRow: r0, startCol: c0,
        endRow: selected.length === 1 ? r0 : r1, endCol: selected.length === 1 ? c0 : c1,
        nRows: request.rows, mCols: request.cols, equalRowHeight: request.equalHeight,
        checkedMergedCell: true,
      }));
      if (receipt.checkedMergedCell !== true) throw Error("병합 셀 나누기의 Core 검증을 확인할 수 없습니다.");
    } else {
      a.call('splitTableCellsInRange',p.sec,p.para,p.control,r0,c0,r1,c1,request.rows,request.cols,request.equalHeight);
    }
    const result=a.cells(p);
    const resized=original?dimensions():undefined;
    const rows=original&&resized?r1-r0+1+resized.rowCount-original.rowCount:(r1-r0+1)*request.rows;
    const cols=original&&resized?c1-c0+1+resized.colCount-original.colCount:(c1-c0+1)*request.cols;
    const bottom=r0+rows-1,right=c0+cols-1;
    const pieces=result.filter(c=>c.row>=r0&&c.row<=bottom&&c.col>=c0&&c.col<=right);
    const count=selected.length*request.rows*request.cols;
    if(pieces.length!==count ||
        pieces.some(c=>c.rowSpan<1||c.colSpan<1||c.row+c.rowSpan-1>bottom||c.col+c.colSpan-1>right) ||
        pieces.reduce((sum,c)=>sum+c.rowSpan*c.colSpan,0)!==rows*cols)
      throw Error('나뉜 셀의 블록을 확인할 수 없습니다.');
    const previousFocus=selected.find(c=>c.cellIdx===p.cell);
    // Preserve the active edge of a block. Splitting one cell in both axes activates its upper-right piece.
    const useBottom=previousFocus?.row===r1&&r0!==r1;
    const useRight=(previousFocus?.col===c1&&c0!==c1)||(selected.length===1&&request.rows>1&&request.cols>1);
    const at=(row:number,col:number)=>pieces.find(c=>c.row<=row&&row<c.row+c.rowSpan&&c.col<=col&&col<c.col+c.colSpan);
    if(s.kind==='caret'){
      const movesToBlank=child&&request.rows>1;
      const primary=movesToBlank
        ? request.cols===1?at(bottom,c0):at(r0,right)
        : at(r0,c0);
      if(!primary)throw Error('나눈 셀의 정확한 대상 재조회 실패');
      const focus={...p,cell:primary.cellIdx,...(movesToBlank?{cellPara:0,offset:0}:{})};
      a.validate(focus);
      return {kind:'caret',focus};
    }
    const focus=at(useBottom?bottom:r0,useRight?right:c0);
    const anchor=at(useBottom?r0:bottom,useRight?c0:right);
    if(!focus||!anchor)throw Error('나눈 셀의 정확한 대상 재조회 실패');
    const position={...p,cellPara:0,offset:0};
    return {kind:'cells',anchor:{...position,cell:anchor.cellIdx},focus:{...position,cell:focus.cellIdx},phase:2};
  }, "structure", {undoSelection});
}
