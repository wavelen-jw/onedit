import type {RhwpAdapter} from './adapter.js';
import {copy,nested,type Selection} from './model.js';
export function prepareEqualCells(a:RhwpAdapter,s:Selection,axis:'width'|'height'){
  if(s.kind!=='cells'||s.focus.kind!=='cell'||nested(s.focus))throw Error('일반 표에서 셀 블록을 선택하세요.');
  const p=s.focus;a.validate(p);a.assertEditable(p);
  const frames=a.cells(p);
  const all=[...new Map(frames.map(c=>[c.cellIdx,c])).values()];
  if(!all.length)throw Error('표의 셀 경계를 확인할 수 없습니다.');
  const multiplePages=new Set(frames.map(c=>c.pageIndex)).size>1;
  const anchor=all.find(c=>c.cellIdx===s.anchor.cell),focus=all.find(c=>c.cellIdx===s.focus.cell);if(!anchor||!focus)throw Error('셀 블록 끝점이 없습니다.');
  const selected=all.filter(c=>c.row>=Math.min(anchor.row,focus.row)&&c.row<=Math.max(anchor.row,focus.row)&&c.col>=Math.min(anchor.col,focus.col)&&c.col<=Math.max(anchor.col,focus.col));
  const groups=[...new Set(selected.map(c=>axis==='width'?c.col:c.row))].sort((a,b)=>a-b);
  const others=new Set(all.map(c=>axis==='width'?c.row:c.col));
  const before=new Map(all.map(c=>[c.cellIdx,a.cellProps({...p,cell:c.cellIdx})]));
  for(const props of before.values())if(props.cellProtect)throw Error('보호된 셀은 변경하지 않습니다.');
  const merged=all.some(c=>c.rowSpan!==1||c.colSpan!==1);
  if(multiplePages||all.length!==frames.length||merged||selected.length!==groups.length*others.size){
    const bounds={axis,anchor:anchor.cellIdx,focus:focus.cellIdx};
    type Plan={ok:boolean;changed:boolean;sizes:number[];indices:number[]};
    const run=(operation:'planPartialEqual'|'partialEqual')=>a.call<Plan>(
      'resizeTableCells',p.sec,p.para,p.control,JSON.stringify({operation,...bounds}),
    );
    const plan=run('planPartialEqual');
    if(!plan.ok||plan.sizes.length!==all.length)throw Error('셀 치수 변경 계획을 확인할 수 없습니다.');
    if(!plan.changed)return;
    return ()=>{
      const result=run('partialEqual');
      const {indices,sizes}=result;
      if(!result.ok||!result.changed||indices.length!==all.length||new Set(indices).size!==all.length
          ||indices.some(i=>!Number.isInteger(i)||i<0||i>=all.length)
          ||JSON.stringify(sizes)!==JSON.stringify(plan.sizes)){
        throw Error('크기 변경 후 셀 블록의 새 위치를 확인할 수 없습니다.');
      }
      for(const cell of all){
        const props={...before.get(cell.cellIdx)!,[axis]:sizes[cell.cellIdx]};
        const actual=a.cellProps({...p,cell:indices[cell.cellIdx]});
        if(JSON.stringify(actual)!==JSON.stringify(props)){
          throw Error('셀 치수 또는 비대상 속성이 요청과 다릅니다.');
        }
      }
      const next=copy(s);
      next.anchor.cell=indices[s.anchor.cell];
      next.focus.cell=indices[s.focus.cell];
      return next;
    };
  }
  if(groups.length<2)return;
  const values=groups.map(g=>{
    const group=selected.filter(c=>(axis==='width'?c.col:c.row)===g),v=before.get(group[0].cellIdx)![axis];
    if(!Number.isSafeInteger(v)||Number(v)<200||group.some(c=>before.get(c.cellIdx)![axis]!==v)){
      throw Error('공유 경계의 정확한 원래 치수를 조회할 수 없습니다.');
    }
    return Number(v);
  });
  // Equal-size commands round the shared average up to a whole HWP unit.
  const target=Math.ceil(values.reduce((sum,value)=>sum+value,0)/groups.length);
  const delta=axis==='width'?'widthDelta':'heightDelta';
  const updates=selected.map(c=>({cellIdx:c.cellIdx,[delta]:target-Number(before.get(c.cellIdx)![axis]),localResize:true})).filter(u=>u[delta]!==0);
  if(!updates.length)return;
  return ()=>{a.call('resizeTableCells',p.sec,p.para,p.control,JSON.stringify(updates));
    for(const c of all){const expected={...before.get(c.cellIdx)!};if(selected.some(t=>t.cellIdx===c.cellIdx))expected[axis]=target;if(JSON.stringify(a.cellProps({...p,cell:c.cellIdx}))!==JSON.stringify(expected))throw Error('셀 치수 또는 비대상 속성이 요청과 다릅니다.');}
    const after=a.cells(p);if(after.length!==all.length)throw Error('크기 변경 후 정확한 표 배치를 확인할 수 없습니다.');
    // A content floor that prevents equal visible heights is a refusal, not a
    // silent stored-only success or a relaxed layout preservation assertion.
    for(const g of groups){const boxes=after.filter(c=>(axis==='width'?c.col:c.row)===g);const visible=axis==='width'?boxes[0]?.w:boxes[0]?.h;const expected=target*96/7200;
      if(!Number.isFinite(visible)||Math.round(visible!*10)!==Math.round(expected*10)||boxes.some(c=>Math.round((axis==='width'?c.w:c.h)*10)!==Math.round(visible!*10)))throw Error('내용 하한 또는 배치 제한으로 화면 크기를 같게 할 수 없습니다. 변경을 취소했습니다.');}
    return copy(s);
  };
}
