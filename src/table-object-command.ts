import {CSS_DPI,pixelsToHu} from './layout-units.js';
import type {TableProperties} from './core-model-reads.js';
import type {CellBox} from './model.js';
import { bodyParagraphIndex } from "./body-paragraph-owners.js";
import {PassiveOwnerBatchRetired} from './passive-owner-batch.js';
import type {RhwpAdapter} from './adapter.js';
import {copy,nested,samePosition,sameTable,type Position,type Props,type Selection} from './model.js';
import {isBodyTextWrap} from './body-text-wrap.js';
export function selectedTableObject(a:RhwpAdapter,s:Selection,transpose=false, prepareBatch?:(focus:Position)=>((page:number)=> (()=>boolean)|undefined)|undefined, allowCaret=false){
  const caret = s.kind === 'caret' && (transpose || allowCaret);
  const range = allowCaret && (s.kind === 'cells' || s.kind === 'text') && sameTable(s.anchor, s.focus);
  if ((!caret && !range && s.kind !== 'table') || s.focus.kind !== 'cell' || nested(s.focus)) {
    throw Error(transpose
      ? '본문의 일반 표 안에 커서를 놓거나 표 개체를 선택하세요.'
      : '본문의 일반 표 개체 한 개를 선택하세요. 셀 블록·중첩 표는 기존 별도 명령을 사용하세요.');
  }
  const p=s.focus;a.validate(p);a.assertEditable(p);
  const global = bodyParagraphIndex(a, p);
  const row=a.readModel('getControls').find(c=>c.list===0&&c.para===global&&c.controlIndex===p.control);
  if(!row||row.ctrlId!=='tbl'||row.props?.Lock)throw Error('선택 표의 정확한 owner·보호 상태를 확인하세요.');
  const raw=a.readModel('getTableProperties',p.sec,p.para,p.control);
  const passiveBatchFence=prepareBatch?.(p);
  const cells=a.cells(p);
  if(!cells.length)throw Error('표의 셀 범위를 조회할 수 없습니다.');
  let batched=false;
  if(passiveBatchFence && cells.length>=2 && cells.length<=12){
    // Read the grid first: it may have populated the exact legacy raw hit.
    const read=a.tablePreviewFence(),focus={...p};
    const current=passiveBatchFence(cells[0].pageIndex);
    if(current){
      if(!read() || s.focus!==p || !samePosition(focus,p))throw new PassiveOwnerBatchRetired();
      a.checkPassiveTableCells(p,cells,()=>read()&&current());batched=true;
    }
  }
  if(!batched)for(const c of cells)a.assertEditable({...p,cell:c.cellIdx,cellPara:0,offset:0});
  if(transpose){
    if(row.props?.SizeProtect||raw.sizeProtect)throw Error('크기가 고정된 표는 전치하지 않습니다.');
  }
  return {p,raw,cells,row};
}
const sides=['Left','Right','Top','Bottom'] as const;
function transposedAppearance(props: Record<string, unknown>, flipMargins: boolean, flipBorders = true) {
  const expected = {...props};
  for (const [prefix, flip] of [['border', flipBorders], ['padding', flipMargins]] as const) {
    if (!flip) continue;
    const sourceSides = ['Top', 'Bottom', 'Left', 'Right'];
    for (const [i, side] of sides.entries()) {
      const key = prefix + side;
      if (key in props) expected[key] = props[prefix + sourceSides[i]];
    }
  }
  delete expected.borderFillId;
  return expected;
}
export function tableObjectDelta(props:Props){
  if(Object.keys(props).some(k=>k!=='background'&&!/^border(Left|Right|Top|Bottom)\.(type|width|color)$/.test(k)))throw Error('표 개체의 방향별 테두리·단색 배경만 지원합니다.');
  const patch:Record<string,unknown>={};
  if('background'in props){const v=props.background;if(v!=='none'&&(typeof v!=='string'||!/^#[\da-f]{6}$/i.test(v)))throw Error('배경색은 #RRGGBB 또는 없음으로 지정하세요.');patch.fillType=v==='none'?'none':'solid';if(v!=='none'){patch.fillColor=v;patch.patternType=0;patch.patternColor='#000000';}}
  for(const side of sides){const keys=['type','width','color'].map(k=>`border${side}.${k}`);if(!keys.some(k=>k in props))continue;
    const [type,width,color]=keys.map(k=>props[k]);
    if(!Number.isSafeInteger(type)||Number(type)<0||Number(type)>3||!Number.isSafeInteger(width)||Number(width)<0||Number(width)>15||typeof color!=='string'||!/^#[\da-f]{6}$/i.test(color))throw Error('변경할 방향의 선 종류·굵기·색을 모두 명시하세요. 다른 방향·셀별 원값은 유지됩니다.');
    patch['border'+side]={type,width,color};
  }return patch;
}
// Transposing turns a stored line height into a column width. A native
// minimum of 1mm plus padding can still clip an indivisible glyph. Repair
// only an observed horizontal overrun, from the actual transposed layout.
// A changed track applies to its whole column. Never borrow space from a
// neighbour or grow beyond the width of the original table.
function fitTransposedColumns(a:RhwpAdapter,p:Extract<Position,{kind:'cell'}>,boxes:CellBox[],oldWidth:number,table:TableProperties){
  if((!table.treatAsChar&&table.textWrap!=='TopAndBottom')||table.tableWidth>=oldWidth||boxes.some(c=>c.rowSpan!==1||c.colSpan!==1))return;
  const byId=new Map(boxes.map(c=>[c.cellIdx,c]));
  if(byId.size!==boxes.length)return;
  const extra=new Map<number,number>();
  for(const page of new Set(boxes.map(c=>c.pageIndex))){
    for(const r of a.paintedRuns(page)){
      if(r.secIdx!==p.sec||r.parentParaIdx!==p.para||r.controlIdx!==p.control||
        r.cellIdx===undefined||r.cellPath?.length!==1||!r.text.trim())continue;
      const c=byId.get(r.cellIdx);
      if(!c||c.pageIndex!==page||r.x+r.w<=c.x+c.w||r.y<c.y||r.y+r.h>c.y+c.h)continue;
      const props=a.readModel('getCellOwnProperties',p.sec,p.para,p.control,c.cellIdx);
      // x, w and the cell origin are each rounded to the nearest 0.1px.
      const right=props.applyInnerMargin?props.paddingRight:table.paddingRight;
      const required=Math.ceil(pixelsToHu(r.x+r.w-c.x+3*0.05,CSS_DPI))+right;
      extra.set(c.col,Math.max(extra.get(c.col)??0,required-props.width));
    }
  }
  const growth=[...extra.values()].reduce((a,b)=>a+b,0);
  if(!growth||table.tableWidth+growth>oldWidth)return;
  const updates=boxes.filter(c=>extra.get(c.col)).map(c=>({
    cellIdx:c.cellIdx,widthDelta:extra.get(c.col)!,heightDelta:0
  }));
  const before=boxes.map(c=>a.readModel('getCellOwnProperties',p.sec,p.para,p.control,c.cellIdx));
  a.call('resizeTableCells',p.sec,p.para,p.control,JSON.stringify(updates));
  const changed=a.readModel('getTableProperties',p.sec,p.para,p.control);
  if(JSON.stringify(changed)!==JSON.stringify({...table,tableWidth:table.tableWidth+growth})||
    boxes.some((c,i)=>JSON.stringify({...before[i],width:before[i].width+(extra.get(c.col)??0)})!==
      JSON.stringify(a.readModel('getCellOwnProperties',p.sec,p.para,p.control,c.cellIdx))))
    throw Error('표 뒤집기 후 열 너비와 비대상 속성을 확인할 수 없어 취소했습니다.');
}
export function prepareTableObject(a:RhwpAdapter,s:Selection,action:'transpose'|'format'|'pagination',props:Props={}){
  if(s.kind==='objects')throw Error('표 한 개를 선택하세요.');
  const {p,cells,raw,row}=selectedTableObject(a,s,action==='transpose',undefined,action==='pagination'),patch=action==='format'?tableObjectDelta(props):undefined;
  const flipMargins = action === 'transpose' && props.flipMargins === true;
  // Last synchronous operation in each branch. Pagination must pass the loss
  // report and independent reopen check. Compare those exact bytes in History
  // without creating another document or retaining bytes for a later save.
  const finish = (selection:Selection) => ({
    selection, bytes: action === "pagination" ? a.exportChecked().bytes : a.doc.exportHwpx(),
  });
  if (action === 'pagination') {
    const {treatAsChar, pageBreak, textWrap: requestedWrap} = props;
    if (typeof treatAsChar !== 'boolean' || (!treatAsChar && pageBreak !== 0 && pageBreak !== 1 && pageBreak !== 2))
      throw Error('표의 배치와 쪽 나누기 방식을 확인하세요.');
    if (requestedWrap !== undefined && (!isBodyTextWrap(requestedWrap) || treatAsChar ||
      (pageBreak !== 0 && requestedWrap !== 'TopAndBottom')))
      throw Error('본문과의 배치와 쪽 나누기 방식을 확인하세요.');
    const textWrap = requestedWrap ?? (!treatAsChar && pageBreak !== 0 ? 'TopAndBottom' : raw.textWrap);
    if (treatAsChar === raw.treatAsChar && (treatAsChar ||
      (pageBreak === raw.pageBreak && (requestedWrap === undefined || textWrap === raw.textWrap)))) return;
    // An inline table's default page origin becomes active after detaching.
    const inheritedPageOrigin = raw.treatAsChar && !treatAsChar && pageBreak === 0
      && raw.vertRelTo === 'Page' && raw.vertAlign === 'Top' && raw.vertOffset === 0
      && raw.textWrap === 'TopAndBottom' && raw.horzRelTo === 'Para'
      && raw.horzAlign === 'Left' && raw.horzOffset === 0 && !raw.restrictInPage && !raw.allowOverlap;
    const body: Position = {kind:'body', sec:p.sec, para:p.para, offset:0};
    const originalText = inheritedPageOrigin && textWrap === 'TopAndBottom' ? a.text(body) : '';
    const splitOffset = Array.from(originalText).length;
    let splitTerminalTable = false;
    if (inheritedPageOrigin && originalText.trim() !== '') {
      a.assertEditable(body);
      const global = bodyParagraphIndex(a, p);
      const owner = a.readModel('getControls')
        .filter(control => control.list === 0 && control.para === global);
      const positions = a.readModel('getControlTextPositions', p.sec, p.para);
      splitTerminalTable = positions[p.control] === splitOffset
        && owner.every(control => control.controlIndex === p.control || ['secd','cold'].includes(control.ctrlId));
      if (!splitTerminalTable) throw Error('같은 문단의 글과 개체 경계를 확인할 수 없어 현재 표를 유지합니다.');
    }
    const change = treatAsChar ? {treatAsChar} : {
      treatAsChar, pageBreak, ...(isBodyTextWrap(textWrap) ? {textWrap} : {}),
      ...(inheritedPageOrigin ? {vertRelTo:'Para', restrictInPage:true} : {}),
    };
    return () => {
      selectedTableObject(a, s, false, undefined, true);
      let target = p;
      if (splitTerminalTable) {
        // Put the table, previously the only object after this text, in its
        // own paragraph. The original text and its paragraph formatting stay put.
        const split = a.call('splitParagraph', p.sec, p.para, splitOffset, undefined);
        if (split.paraIdx !== p.para + 1 || a.text(body) !== originalText
            || a.text({...body, para:split.paraIdx}).trim() !== '')
          throw Error('표 앞 문단을 정확히 분리하지 못했습니다.');
        target = {...p, para:split.paraIdx, control:0};
        a.validate(target);
        if (JSON.stringify(a.readModel('getTableProperties', target.sec, target.para, target.control)) !== JSON.stringify(raw))
          throw Error('분리한 표의 속성이 달라졌습니다.');
      }
      a.call('setTableProperties', target.sec, target.para, target.control, JSON.stringify(change));
      const after = a.readModel('getTableProperties', target.sec, target.para, target.control);
      if (JSON.stringify(after) !== JSON.stringify({...raw, ...change}))
        throw Error('표의 배치 또는 쪽 나누기 설정을 적용하지 못했습니다.');
      a.validate(target);
      if (!splitTerminalTable) return finish(copy(s));
      if (s.kind === 'cells')
        return finish({...copy(s), focus:target, anchor:{...s.anchor, para:target.para, control:target.control}});
      if (s.kind === 'text' && s.anchor.kind === 'cell')
        return finish({...copy(s), focus:target, anchor:{...s.anchor, para:target.para, control:target.control}});
      return finish({...copy(s), focus:target});
    };
  }
  if(patch&&!Object.keys(patch).length)return;
  if (patch && !(raw.cellSpacing > 0) && Object.keys(patch).some(key=>key.startsWith('border')))
    throw Error('셀 간격이 없을 때는 셀 테두리/배경에서 선을 지정하세요.');
  // The existing setter rebinds table.common.attr from table.attr even for a
  // fill-only request. Round-trip the exact already-queried wrap value so that
  // its common-control metadata cannot silently fall back to Square in hot UI.
  // Unknown/collapsed wrap variants are refused, never guessed.
  const controls=action==='format'?a.readModel('getControls'):undefined;
  if(patch){const wrap=row.props.TextWrap===undefined ? undefined : ['Square','TopAndBottom','BehindText','InFrontOfText'][row.props.TextWrap];if(!wrap||wrap!==raw.textWrap)throw Error('표 배치의 두 기존 조회가 일치하지 않아 원본을 유지합니다.');patch.textWrap=wrap;}
  const cellProps = (cell:number) => a.readModel('getCellOwnProperties',p.sec,p.para,p.control,cell);
  const before=cells.map(c=>({c,props:cellProps(c.cellIdx),text:Array.from({length:a.count({...p,cell:c.cellIdx})},(_,cellPara)=>a.text({...p,cell:c.cellIdx,cellPara,offset:0}))}));
  return ()=>{
    selectedTableObject(a,s,action==='transpose');
    let preservedCellBorderIds: number[] = [];
    if(action==='transpose'){
      const receipt = a.call('transposeTableCellsInPlace',p.sec,p.para,p.control,flipMargins);
      if (!Array.isArray(receipt.preservedCellBorderIds) || receipt.preservedCellBorderIds.some(id => !Number.isSafeInteger(id) || id <= 0))
        throw Error('표 뒤집기의 보존 테두리 정의를 확인할 수 없습니다.');
      preservedCellBorderIds = receipt.preservedCellBorderIds;
      const layout=a.readModel('getTableProperties',p.sec,p.para,p.control);
      fitTransposedColumns(a,p,a.cells(p),raw.tableWidth,layout);
      const now: Record<string,unknown> = {...layout};
      const expected = transposedAppearance(raw, flipMargins);
      delete now.tableWidth; delete now.tableHeight; delete now.borderFillId;
      delete expected.tableWidth; delete expected.tableHeight;
      if (JSON.stringify(now) !== JSON.stringify(expected))
        throw Error('표 뒤집기 후 테두리나 여백이 일치하지 않습니다.');
    }
    else {
      a.call('setTableProperties',p.sec,p.para,p.control,JSON.stringify({...patch,tableObjectOnly:true}));
      const now: Record<string,unknown> = {...a.readModel('getTableProperties',p.sec,p.para,p.control)};
      const expected: Record<string,unknown> = {...raw,...patch};
      delete expected.borderFillId;
      delete now.borderFillId;
      if(patch!.fillType==='none') Object.assign(expected,{fillColor:'#ffffff',patternColor:'#000000',patternType:0});
      if(JSON.stringify(now)!==JSON.stringify(expected))
        throw Error('표 개체 서식 변경 결과가 요청과 다릅니다. 변경을 취소합니다.');
    }
    const after=a.cells(p);if(after.length!==cells.length)throw Error('표 변경 후 셀 개수가 다릅니다. 변경을 취소합니다.');
    for(const old of before){const c=after.find(c=>action==='transpose'?c.row===old.c.col&&c.col===old.c.row:c.cellIdx===old.c.cellIdx);if(!c)throw Error('변경한 셀의 정확한 주소를 확인할 수 없습니다.');
      const now:Partial<typeof old.props>={...cellProps(c.cellIdx)};
      const expected=action==='transpose'
        ?transposedAppearance(old.props,flipMargins && old.props.applyInnerMargin === true,!preservedCellBorderIds.includes(old.props.borderFillId))
        :{...old.props};
      if(action==='transpose'){
        if(c.rowSpan!==old.c.colSpan||c.colSpan!==old.c.rowSpan)throw Error('표 뒤집기 후 병합 범위가 일치하지 않습니다. 변경을 취소합니다.');
        delete now.borderFillId;
        delete expected.width;delete expected.height;delete now.width;delete now.height;
      }
      if(JSON.stringify(now)!==JSON.stringify(expected))throw Error('표 변경 결과가 요청한 속성 또는 비대상 속성과 다릅니다. 변경을 취소합니다.');
      const text=Array.from({length:a.count({...p,cell:c.cellIdx})},(_,cellPara)=>a.text({...p,cell:c.cellIdx,cellPara,offset:0}));if(JSON.stringify(text)!==JSON.stringify(old.text))throw Error('표 변경 중 셀 내용이 달라졌습니다. 변경을 취소합니다.');
    }
    if(controls&&JSON.stringify(a.readModel('getControls'))!==JSON.stringify(controls))throw Error('서식 변경 중 개체 배치·보호·비대상 메타데이터가 달라져 취소합니다.');
    const next=copy(s);if(next.focus.kind!=='cell')throw Error('표 선택이 만료되었습니다.');
    if(action==='transpose'){const old=cells.find(c=>c.cellIdx===p.cell)!,moved=after.find(c=>c.row===old.col&&c.col===old.row)!;next.focus.cell=moved.cellIdx;}
    a.validate(next.focus);return finish(next);
  };
}
