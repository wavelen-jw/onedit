import {HU_PER_CSS_PX} from "./layout-units.js";
import {nativeStop} from "./core-command-errors.js";
import {coreRuntimeHasCapability} from "./core-runtime.js";
import {prepareNativeTrackResize} from "./table-track-resize.js";
import {InlineTableRecoveryRequired} from "./inline-table-recovery.js";
import {UnsupportedTableOperation} from "./table-capability.js";
import {lowerPairGrid} from "./table-boundary-grid.js";
import {RhwpAdapter} from "./adapter.js";
import {resizeHistorySelection} from "./history-selection.js";
import {type Selection, type Position, type Command, copy, nested} from "./model.js";
import type {Interaction} from "./interaction.js";

type Resize = Extract<Command, {type:"resize"}>;
type Scope = Pick<Interaction, "adapter" | "cells">;

// Existing resizeTableCells batch contract; no new Core entry point. Only a
// complete ordinary track and its immediate neighbor may compensate each other.
export function redistribution(ctx: Scope, command: Resize, s: Selection) {
  const p = s.focus, axis = command.redistribute;
  if (p.kind !== "cell" || nested(p) || !axis || s.kind !== "cells")
    throw new UnsupportedTableOperation("resize-boundary", "일반 표 내부 경계만 재분배할 수 있습니다.");
  const a = ctx.adapter, all = a.cells(p);
  let selected = ctx.cells(s);
  if(command.trackBoundary){
    if(command.cellOnly)throw Error('서로 다른 셀 크기 조절 요청입니다.');
    const focus=all.find(c=>c.cellIdx===p.cell),axisKey=axis==='x'?'col':'row';
    if(!focus||selected.some(c=>c[axisKey]!==focus[axisKey]))throw new UnsupportedTableOperation('resize-boundary', '크기 고정 조절은 하나의 행·열에서 실행하세요.');
    // Native Alt moves the complete shared boundary, even when F5 selected
    // just one cell. Keep the original Selection/History owner unchanged.
    selected=all.filter(c=>c[axisKey]===focus[axisKey]);
  }
  const independentRowWidth=!!command.cellOnly&&axis==='x'&&a.heightCandidateIdentified&&all.length>0&&all.every(c=>c.rowSpan===1&&c.colSpan===1);
  if(command.cellOnly&&!independentRowWidth&&(selected.length!==1||selected[0].cellIdx!==p.cell||all.some(c=>c.rowSpan!==1||c.colSpan!==1)||new Set(all.map(c=>axis==='x'?c.row:c.col)).size!==1))
    return {p,axis,updates:[]};
  if(command.cellOnly&&selected.length&&new Set(selected.map(c=>axis==='x'?c.col:c.row)).size>1)
    return {p,axis,updates:[]};
  if(independentRowWidth){
    const grid=a.readLayout('getTableDimensions',p.sec,p.para,p.control),width=a.readModel('getTableProperties',p.sec,p.para,p.control).tableWidth;
    if(all.length!==grid.rowCount*grid.colCount||!Number.isSafeInteger(width)||width<=0||Array.from({length:grid.rowCount},(_,row)=>all.filter(c=>c.row===row).reduce((sum,c)=>sum+a.cellProps({...p,cell:c.cellIdx}).width,0)).some(sum=>sum!==width))
      throw new UnsupportedTableOperation('local-width-closed-row','각 행의 선언 너비가 정확히 닫힌 일반 표에서만 부분 가로 경계를 조절합니다.');
  }
  const partial = axis === "x" && lowerPairGrid(all);
  const index = axis === "x" ? "col" : "row", cross = axis === "x" ? "row" : "col";
  const delta = axis === "x" ? command.width : command.height;
  if (!Number.isSafeInteger(delta) || (axis === "x" ? command.height : command.width) !== 0 ||
      !all.length || all.some(c => c.rowSpan !== 1 || (!partial && c.colSpan !== 1) || c.pageIndex !== all[0].pageIndex) ||
      new Set(all.map(c => c.cellIdx)).size !== all.length || !selected.length ||
      new Set(selected.map(c => c[index])).size !== 1 ||
      (axis === "y" && !a.heightCandidateIdentified))
    throw new UnsupportedTableOperation("resize-boundary", "병합하거나 분할한 셀이 있는 이 경계에서는 양쪽 크기를 동시에 변경할 수 없습니다.");
  const track = selected[0][index], first = independentRowWidth?selected:all.filter(c => c[index] === track && (!partial || c.row === 1)),
    second = all.filter(c => c[index] === track + 1 && (!partial || c.row === 1) && (!independentRowWidth||selected.some(t=>t.row===c.row)));
  if(!second.length&&track===Math.max(...all.map(c=>c[index])))return{p,axis,updates:[]};
  if ((partial && track !== 0) || first.length !== selected.length || first.some(c => !selected.some(t => t.cellIdx === c.cellIdx)) ||
      !second.length || first.length !== second.length ||
      first.some(c => !second.some(t => t[cross] === c[cross])))
    throw new UnsupportedTableOperation("resize-boundary", "인접한 전체 행·열의 대응을 확인할 수 없습니다.");
  const updates = [...first, ...second].map(c => {
    // This is a whole-cell permission check. The focused character offset
    // belongs to p only; another cell can contain fewer characters/paragraphs.
    const target = {...p, cell:c.cellIdx, cellPara:0, offset:0}; a.assertEditable(target);
    if (a.call("getCellTextDirection",p.sec,p.para,p.control,c.cellIdx) !== 0)
      throw new UnsupportedTableOperation("resize-boundary", "세로쓰기 경계 조절 미지원");
    const props = a.readModel("getCellProperties",p.sec,p.para,p.control,c.cellIdx);
    const signed = c[index] === track ? delta : -delta;
    // CellBox is rounded to 0.1 CSS px. Only use a declared row height
    // that agrees within that serialization precision; expanded rows need
    // an exact public measurement before compensating an adjacent row.
    if (axis === "y" && Math.abs(c.h * HU_PER_CSS_PX - props.height) >= 4)
      throw new UnsupportedTableOperation("resize-boundary", "전체 높이를 유지하려면 행의 내용과 높이 설정을 먼저 확인하세요.");
    const base = axis === "x" ? props.width : props.height;
    const expected = base + signed;
    if(Number.isSafeInteger(expected)&&expected<200)
      throw new UnsupportedTableOperation('resize-neighbor-floor','인접 셀이 최소 크기입니다.');
    if (!Number.isSafeInteger(expected) || expected > 2147483647)
      throw new UnsupportedTableOperation("resize-boundary", "인접 셀의 기존 최소 크기를 침범하는 재분배입니다.");
    return {cellIdx:c.cellIdx,widthDelta:axis === "x" ? signed : 0,
      heightDelta:axis === "y" ? signed : 0,...(command.cellOnly?{localResize:true}:{}),expected};
  });
  return {p, axis, updates};
}

// Whole horizontal table resize follows the existing native track contract:
// change each selected column in every ordinary row, not only the focused
// column. The existing key delta is retained; native 283HU is NOT substituted.
export function resizeCells(ctx: Scope, command: Resize, s: Selection, displayCells?: RhwpAdapter["cells"]){
  const p=s.focus;if(p.kind!=="cell")throw Error("표의 셀을 먼저 선택하세요.");
  const a=ctx.adapter,all=displayCells?displayCells(p):a.cells(p);
  // Native Ctrl vertical resize owns the complete selected rows. A cell
  // block must not leave siblings or another selected row behind.
  if(command.height!==0&&!command.redistribute&&(s.kind==='cells'||s.kind==='table')){
    const rows=new Set(ctx.cells(s).map(c=>c.row));
    if(rows.size)return all.filter(c=>rows.has(c.row));
  }
  if(!command.trackBoundary||command.redistribute)return s.kind==="cells"||s.kind==="table"?ctx.cells(s):all.filter(c=>c.cellIdx===p.cell);
  const grid=a.readLayout("getTableDimensions",p.sec,p.para,p.control),focus=all.find(c=>c.cellIdx===p.cell);
  if(!focus)throw new UnsupportedTableOperation('resize-whole-width','전체 너비 조절의 현재 셀을 확인할 수 없습니다.');
  const columns=new Set((s.kind==='cells'||s.kind==='table'?ctx.cells(s):[focus]).map(c=>c.col));
  const ordinary=all.every(c=>c.rowSpan===1&&c.colSpan===1)&&all.length===grid.rowCount*grid.colCount;
  // A focused first-column track can cross a horizontal merge without
  // inventing a partial rectangular cell selection. Prove a complete grid,
  // one changed cell per row and equal exact source row/outer widths first.
  // Other merged tracks, vertical spans, split/duplicate frames stay held.
  const mergedFirstColumn=()=>{
    if(!a.widthContentFrameIdentified||columns.size!==1||!columns.has(0)||all.length!==grid.cellCount||all.some(c=>c.row<0||c.row>=grid.rowCount))return false;
    const t=a.readModel('getTableProperties',p.sec,p.para,p.control);
    if(!t.treatAsChar||t.hasCaption||t.cellSpacing!==0||t.textWrap!=='TopAndBottom'||!Number.isSafeInteger(t.tableWidth)||t.tableWidth<=0)return false;
    for(let row=0;row<grid.rowCount;row++){
      const cells=all.filter(c=>c.row===row).sort((a,b)=>a.col-b.col);let col=0,width=0;
      if(cells.filter(c=>c.col===0).length!==1)return false;
      for(const c of cells){
        if(c.rowSpan!==1||!Number.isSafeInteger(c.colSpan)||c.colSpan<1||c.col!==col)return false;
        col+=c.colSpan;const w=a.cellProps({...p,cell:c.cellIdx}).width;
        if(!Number.isSafeInteger(w)||w<=0)return false;width+=w;
      }
      if(col!==grid.colCount||width!==t.tableWidth)return false;
    }
    return true;
  };
  if(nested(p)||command.height!==0||!focus||new Set(all.map(c=>c.cellIdx)).size!==all.length||(!ordinary&&!mergedFirstColumn()))
    throw new UnsupportedTableOperation("resize-whole-width","병합·중첩 또는 불완전한 표의 전체 너비 조절은 아직 지원하지 않습니다.");
  return all.filter(c=>columns.has(c.col));
}

export function applyCellResize(
  ctx: Scope, command: Resize, s: Selection, p: Extract<Position,{kind:"cell"}>,
  consumeLocalProof: () => void,
): Selection {
  const a = ctx.adapter;
  if (command.redistribute) {
    const plan = redistribution(ctx, command, s);
    if(command.cellOnly)consumeLocalProof();
    a.call("resizeTableCells",plan.p.sec,plan.p.para,plan.p.control,
      JSON.stringify(plan.updates.map(({expected,...update}) => update)));
    // Content floors can limit shrink. Never retain an uncompensated partial
    // update: throwing here restores the existing History snapshot atomically.
    for (const u of plan.updates) {
      const props = a.readModel("getCellProperties",plan.p.sec,plan.p.para,plan.p.control,u.cellIdx);
      if ((plan.axis === "x" ? props.width : props.height) !== u.expected)
        throw new UnsupportedTableOperation('resize-neighbor-floor','내용·여백 하한으로 인접 셀 보상이 불가능합니다.');
    }
    return copy(s);
  }
  const cells = resizeCells(ctx, command,s);
  const focus=p;
  const beforeWidths=command.trackBoundary?new Map(cells.map(c=>[c.cellIdx,a.cellProps({...focus,cell:c.cellIdx}).width])):new Map<number,number>();
  try{a.call(
    "resizeTableCells",
    p.sec,
    p.para,
    p.control,
    JSON.stringify(
      cells.map((c) => ({
        cellIdx: c.cellIdx,
        widthDelta: command.width,
        heightDelta: command.height,
      })),
    ),
  );}catch(error){
    if(coreRuntimeHasCapability(a.doc,'proportional-float-height')&&
      nativeStop('resizeTableCells',error) === 'resize-float-frame')
      throw new UnsupportedTableOperation('resize-float-frame',String(error));
    throw error;
  }
  if(command.trackBoundary){
    for(const c of cells){const actual=a.cellProps({...p,cell:c.cellIdx});
      // Core can clamp a shrink at its content floor. The whole-column
      // request must remain exact; transaction rollback preserves all rows.
      if(actual.width!==beforeWidths.get(c.cellIdx)!+command.width)
        throw new UnsupportedTableOperation("resize-whole-width-min","내용 하한에 도달하여 표 너비 변경을 취소했습니다.");
    }
  }
  return copy(s);
}

type LiveEditor = Pick<Interaction, "adapter" | "selection" | "currentSelectionGeneration" | "history" | "capture">;

// True means this gesture has a native owner, including a verified stop.
// Only gestures with no native owner may continue to direct cell resize.
export function tryNativeTrackResize(
  ctx: LiveEditor, command: Resize, s: Selection,
  hitPage: number | undefined, boxes: () => ReturnType<RhwpAdapter["cells"]>,
  validate: () => void, publish: (next: Selection) => void,
): boolean {
  const a = ctx.adapter;
  const generation=ctx.currentSelectionGeneration,live=copy(ctx.selection);
  const outline=command.nativeEdge?.intent==='firstObjectOutline'?command.nativeEdge.owner:undefined;
  const plan=prepareNativeTrackResize(a,s,command,boxes,hitPage);
  if(plan){
    if(plan.unchanged)return true;
    if('recover' in plan){
      if(live.kind!=='cells' || live.anchor.kind!=='cell') throw Error('표 복구 대상을 확인하세요.');
      const current = ctx.capture();
      throw new InlineTableRecoveryRequired(() => {
        if(ctx.adapter!==a || a.documentId!==current.documentId || a.revision!==current.revision || ctx.currentSelectionGeneration!==generation)
          throw Error('문서나 표 선택이 바뀌었습니다. 표를 선택해 다시 실행하세요.');
        publish(ctx.history.transact('recover-inline-table',live,()=>{
          const target=plan.recover();
          const focus={...live.focus,para:target.para,control:target.control};
          const anchor={...live.anchor,para:target.para,control:target.control};
          a.validate(focus);
          a.validate(anchor);
          return {...live,anchor,focus};
        }));
      });
    }
    const reference=a.captureSelection(live);
    // An outline gesture selects the object. Other edges keep the live
    // selection while editing and share the keyboard's history policy.
    const restore = outline ? {} : resizeHistorySelection(live);
    let stopped=false;
    const next=ctx.history.transact('resize-table-tracks',live,()=>{
      if(ctx.currentSelectionGeneration!==generation||ctx.adapter!==a)throw Error('표 크기 조절 선택이 변경되었습니다.');
      if(plan.apply()===false){stopped=true;return live;}
      if(outline){
        const focus={...outline,cell:0,cellPara:0,offset:0};
        a.validate(focus);
        return {kind:'table',focus};
      }
      return a.resolveSelection(reference);
    },{ ...restore, unchanged: ()=>stopped });
    if(stopped)return true;
    publish(next);
    return true;
  }
  // F5 x 3 selects every cell. There is no outside neighbour for
  // redistribution. Never route a whole child selection to the legacy
  // root-table writer if no native plan owns it.
  if(command.nativeTrackKeys&&!command.nativeEdge&&!command.nativeTrackRequired&&
      s.kind==='cells'&&s.phase===3&&(command.redistribute||nested(s.focus))){
    validate();
    a.assertEditable(s.focus);
    return true;
  }
  if(command.nativeEdge||command.nativeTrackRequired)
    throw new UnsupportedTableOperation('resize-track-unsupported','현재 표 경계나 선택 범위를 조절할 수 없습니다.');
  return false;
}
