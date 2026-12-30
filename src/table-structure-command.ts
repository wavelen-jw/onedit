import {coreRuntimeHasCapability} from "./core-runtime.js";
import {uniqueCells} from "./cell-block-scope.js";
import {editNestedTable} from "./nested-table-structure.js";
import {type Selection, type Position, type Command, copy, start, sameTable, nested} from "./model.js";
import type {Interaction} from "./interaction.js";

// A single unmerged track has one edit contract. The shortcut supplies
// the dialog defaults and only changes the final caret for Tab/Ctrl+Enter.
// Both standalone and replay enter through Interaction and History.
export function trackDefaults(a:Interaction['adapter'],cmd:Extract<Command,{type:'table-edit'}>,s:Selection){
  const p=s.focus;
  if(p.kind!=='cell'||p.textbox||nested(p)||cmd.count!==undefined||cmd.after!==undefined||cmd.fromCellBlock||
    !(s.kind==='caret'||s.kind==='cells'&&s.phase===1&&s.anchor.cell===p.cell)||
    !/^(row|col)-(add|delete)$/.test(cmd.operation))return cmd;
  if(!a.cells(p).every(c=>c.rowSpan===1&&c.colSpan===1))return cmd;
  return {...cmd,count:1,...(cmd.operation.endsWith('-add')?{after:true}:{})};
}

export function applyTableStructure(
  ctx: Pick<Interaction, "adapter" | "tableTrackDraftProfile" | "cells">,
  command: Extract<Command, {type:"table-edit"}>, s: Selection, p: Extract<Position, {kind:"cell"}>,
): Selection {
  const a = ctx.adapter;
  const collapse = (focus: Position): Selection => ({kind:"caret", focus});
  const cellIndex = p.cell;
  // Merged track dialogs use the same guarded Core geometry and owner
  // checks as the structural path. Ordinary multi-track dialogs are unchanged.
  const mergedDraft = !command.fromCellBlock && !nested(p) && (command.count !== undefined || command.after !== undefined) &&
    ctx.tableTrackDraftProfile(command.operation.endsWith("-add"), s) === "merged";
  if (mergedDraft || nested(p) || coreRuntimeHasCapability(a.doc, 'structural-table-frame') &&
      command.operation !== 'split' && command.count === undefined && command.after === undefined) {
    const checkDestination=!nested(p)&&(command.fromTableTab||command.fromTableKey||command.operation==='merge');
    const grid=checkDestination?a.cells(p):undefined;
    const ordinary=grid?.every(cell=>cell.rowSpan===1&&cell.colSpan===1)===true;
    const activeCell=grid?.find(cell=>cell.cellIdx===cellIndex);
    const nestedDraft = nested(p) && (command.count !== undefined || command.after !== undefined);
    const repeatInsert = nestedDraft && command.operation.endsWith("-add");
    const draft = mergedDraft || nestedDraft
      ? { after: command.after ?? true, trackCount: repeatInsert ? undefined : command.count }
      : undefined;
    let applied=editNestedTable(
      a,
      s,
      command.operation,
      s.kind === "cells" ? ctx.cells(s).map((c) => c.cellIdx) : [p.cell],
      draft,
    );
    // Every insertion resolves the surviving original cell again. Failure
    // at any step rolls back the whole command in the outer History.
    if (repeatInsert) for (let remaining = (command.count ?? 1) - 1; remaining > 0; remaining--) {
      const focus = applied.focus;
      if (focus.kind !== "cell" || !sameTable(p, focus))
        throw Error("연속 추가의 기준 셀을 확인할 수 없습니다.");
      applied = editNestedTable(a, applied, command.operation, [focus.cell], draft);
    }
    if(ordinary&&applied.focus.kind==='cell'){
      if(activeCell&&(command.fromTableTab||command.fromTableKey&&
          (s.kind==='caret'||s.kind==='cells'&&s.phase===1))){
        const cells=a.cells(applied.focus);
        const row=command.operation==='row-add'?activeCell.row+1:
          Math.min(activeCell.row,Math.max(...cells.map(c=>c.row)));
        const col=command.fromTableKey&&command.operation==='row-add'?activeCell.col:0;
        const cell=cells.find(c=>c.row===row&&c.col===col);
        if(!cell)throw Error('줄 변경 뒤 도착 셀을 확인할 수 없습니다.');
        const destination={...applied.focus,cell:cell.cellIdx,cellPara:0,offset:0};
        a.validate(destination);
        return collapse(destination);
      }
      if(command.operation==='merge')return collapse({...applied.focus,cellPara:0,offset:0});
    }
    return applied;
  }
  const cells =
    s.kind === "cells"
      ? ctx.cells(s)
      : a.cells(p).filter((c) => c.cellIdx === cellIndex);
  const first = cells[0];
  if(command.count!==undefined||command.after!==undefined) {
    const row=command.operation.startsWith('row'),add=command.operation.endsWith('add'),at=cells.reduce((n,c)=>{
      const track=row?c.row:c.col;
      return add && (command.after??true) ? Math.max(n,track) : Math.min(n,track);
    },row?first.row:first.col);
    const count=command.count??1;
    const rowDelete=command.operation==='row-delete';
    if(command.operation==='col-delete'||rowDelete){
      const before=a.readLayout('getTableDimensions',p.sec,p.para,p.control);
      const axis=(c:{row:number;col:number})=>row?c.row:c.col;
      const grid=a.cells(p);
      const trackCount=row?before.rowCount:before.colCount;
      const adjacent=at+count<trackCount?at+count:at-1;
      const mergedBlock=command.fromCellBlock&&grid.some(c=>c.rowSpan!==1||c.colSpan!==1);
      const ordinaryCaret=(s.kind==='caret'||s.kind==='cells'&&s.phase===1)&&
        grid.every(c=>c.rowSpan===1&&c.colSpan===1);
      const survivor=grid
        .filter(c=>axis(c)<at||axis(c)>=at+count)
        .filter(c=>!ordinaryCaret||axis(c)===adjacent)
        .sort((x,y)=>x.row-y.row||x.col-y.col)[0];
      if(!survivor||count>=trackCount)
        throw Error(row?'표에는 최소 한 줄을 남겨야 합니다.':'표에는 최소 한 칸을 남겨야 합니다.');
      // Capture the live owner before any mutation. A legacy row outside
      // the identity contract may still use its previous selection path.
      const survivorPosition:Position={...p,cell:survivor.cellIdx,cellPara:0,offset:0};
      const capture=()=>a.captureParagraph(survivorPosition);
      let owner:ReturnType<typeof capture>|undefined;
      // A merged block can compact a perpendicular track. Verify the
      // surviving grid before returning its first live cell.
      if(!mergedBlock) {
        if(row) {
          try { owner=capture(); } catch { /* Require the owner only when native confirms its contract. */ }
        } else owner=capture();
      }
      const expectedGrid=command.fromCellBlock?grid.filter(c=>axis(c)<at||axis(c)>=at+count)
        .map(c=>[c.row-(row&&c.row>=at+count?count:0),c.col-(!row&&c.col>=at+count?count:0),c.rowSpan,c.colSpan]):undefined;
      if(mergedBlock && expectedGrid) {
        const across=row?1:0;
        const edges=[...new Set(expectedGrid.flatMap(c=>[c[across],c[across]+c[across+2]]))].sort((a,b)=>a-b);
        for(const cell of expectedGrid) {
          const start=edges.indexOf(cell[across]);
          cell[across+2]=edges.indexOf(cell[across]+cell[across+2])-start;
          cell[across]=start;
        }
      }
      const rowProofs:unknown[]=[];
      for(let i=0;i<count;i++){
        if(row)rowProofs.push(a.call('deleteTableRow',p.sec,p.para,p.control,at).preservedSurvivorIdentity);
        else a.call('deleteTableColumn',p.sec,p.para,p.control,at);
      }
      if(row&&rowProofs.some(v=>v!==true&&v!==false&&v!==undefined))
        throw Error('줄 삭제 후 남은 셀의 소유권을 확인할 수 없습니다.');
      if(expectedGrid) {
        const destination={...p,cell:0,cellPara:0,offset:0};
        const live=uniqueCells(a.cells(destination));
        if(JSON.stringify(live.map(c=>[c.row,c.col,c.rowSpan,c.colSpan]))!==JSON.stringify(expectedGrid))
          throw Error('삭제 후 남은 셀의 주소 또는 병합 범위가 일치하지 않습니다.');
        if(mergedBlock) {
          const after=a.readLayout('getTableDimensions',p.sec,p.para,p.control);
          if(after.rowCount!==Math.max(...expectedGrid.map(c=>c[0]+c[2]))||
             after.colCount!==Math.max(...expectedGrid.map(c=>c[1]+c[3]))||
             after.cellCount!==expectedGrid.length)
            throw Error('삭제 후 남은 표의 구성을 확인할 수 없습니다.');
          return collapse({...destination,cell:live[0].cellIdx});
        }
      }
      if(row&&rowProofs.some(v=>v===false||v===undefined)){
        const remaining=a.cells(p);
        return remaining.length
          ? collapse({...p,cell:remaining[0].cellIdx,cellPara:0,offset:0})
          : collapse({kind:'body',sec:p.sec,para:p.para,offset:0});
      }
      if(!owner)
        throw Error('줄 삭제 후 남은 셀의 소유권을 확인할 수 없습니다.');
      const live=a.resolveParagraph(owner);
      const destination=a.fromPath(live.sectionIndex,live.parentParaIndex,live.path,0);
      if(destination.kind!=='cell'||!sameTable(p,destination))
        throw Error('삭제 후 남은 셀의 표 소유자가 일치하지 않습니다.');
      a.validate(destination);
      const after=a.readLayout('getTableDimensions',destination.sec,destination.para,destination.control);
      const shift=axis(survivor)>=at+count?count:0;
      const expectedRow=survivor.row-(row?shift:0);
      const expectedCol=survivor.col-(row?0:shift);
      if(after.rowCount!==before.rowCount-(row?count:0)||
         after.colCount!==before.colCount-(row?0:count)||
         !expectedGrid&&after.cellCount!==after.rowCount*after.colCount||
         !a.cells(destination).some(c=>c.cellIdx===destination.cell&&c.row===expectedRow&&
             c.col===expectedCol&&c.rowSpan===survivor.rowSpan&&c.colSpan===survivor.colSpan))
        throw Error('삭제 후 남은 셀의 위치를 확인할 수 없습니다.');
      return collapse(destination);
    }
    const singleBlock=s.kind==='cells'&&s.phase===1;
    const caret=(s.kind==='caret'||s.kind==='cells')&&add&&a.cells(p).every(c=>c.rowSpan===1&&c.colSpan===1)
      ? a.captureParagraph(p) : undefined;
    for (let i=0;i<(command.count??1);i++) {
      if (add) a.call(row?'insertTableRow':'insertTableColumn',p.sec,p.para,p.control,at,command.after??true);
      else a.call(row?'deleteTableRow':'deleteTableColumn',p.sec,p.para,p.control,at);
    }
    if(caret){
      const live=a.resolveParagraph(caret);
      const destination=a.fromPath(live.sectionIndex,live.parentParaIndex,live.path,singleBlock?0:p.offset);
      if(destination.kind!=='cell'||!sameTable(p,destination))
        throw Error('추가 후 기존 셀의 소유자가 일치하지 않습니다.');
      a.validate(destination);
      if (command.operation==='row-add'&&(command.fromTableKey||command.fromTableTab)){
        const col=command.fromTableKey?first.col:0;
        const added=a.cells(destination).find(c=>c.row===at+1&&c.col===col);
        if(!added)throw Error('줄 변경 뒤 도착 셀을 확인할 수 없습니다.');
        const next={...destination,cell:added.cellIdx,cellPara:0,offset:0};
        a.validate(next);
        return collapse(next);
      }
      if (singleBlock)
        return {kind: 'cells', phase: 1, anchor: copy(destination), focus: destination};
      return collapse(destination);
    }
  } else switch (command.operation) {
    case "merge":
      a.call(
        "mergeTableCells",
        p.sec,
        p.para,
        p.control,
        Math.min(...cells.map((c) => c.row)),
        Math.min(...cells.map((c) => c.col)),
        Math.max(...cells.map((c) => c.row + c.rowSpan - 1)),
        Math.max(...cells.map((c) => c.col + c.colSpan - 1)),
      );
      break;
    case "split":
      a.call(
        "splitTableCellInto",
        p.sec,
        p.para,
        p.control,
        first.row,
        first.col,
        1,
        2,
        true,
        false,
      );
      break;
    case "row-add":
      a.call("insertTableRow", p.sec, p.para, p.control, first.row, true);
      break;
    case "row-delete":
      a.call("deleteTableRow", p.sec, p.para, p.control, first.row);
      break;
    case "col-add":
      a.call(
        "insertTableColumn",
        p.sec,
        p.para,
        p.control,
        first.col,
        true,
      );
      break;
    case "col-delete":
      a.call("deleteTableColumn", p.sec, p.para, p.control, first.col);
      break;
  }
  const remaining = a.cells(p);
  const destination = command.operation === "row-add"
    ? remaining.find((c) => c.row === first.row + 1) ?? remaining[0]
    : remaining[0];
  return remaining.length
    ? collapse({ ...p, cell: destination.cellIdx, cellPara: 0, offset: 0 })
    : collapse({ kind: "body", sec: p.sec, para: p.para, offset: 0 });
}
