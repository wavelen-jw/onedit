import {memoSelection,memos} from './review-memo.js';
import {cellAccess,type Flow} from './live-flow.js';
import {must,operation,boundary,value,type Model,type Action,type EditorAction,type TableContinuation,type Write} from './live-model.js';
import {sameTable} from './model.js';
import {RhwpAdapter} from './adapter.js';
import {inspectEntities,selectionIds} from './edit-entities.js';
import {editAction} from './live-edit.js';
import {Interaction} from './interaction.js';
import type {CellBoxInfo,TableEdit,TableStep} from './ai-host-v1/wire.js';
import {cellBlock,selectedBlockCells,uniqueCells} from './cell-block-scope.js';
import type {HwpDocument as Doc} from '../development/core/rhwp.js';

export type BlockCell=CellBoxInfo&{target:string};
export type LiveAnchor={
  memoId?:number;target:string;first:number;last:number;start:number;end:number;
  revision:number;edition:number;generation:number;block?:BlockCell[];excludedCells?:CellBoxInfo[];extended?:true;tableEdit?:TableEdit;operations?:(TableEdit|null)[];tableSteps?:TableStep[];
};
export type LiveRange=LiveAnchor&{stamp:string};
const stale='STALE_TARGET';
function locate(flow:Flow,model:Model,p:LiveAnchor,whole=false){
  const {target,first,last,start,end}=p;
  const field=flow.byName.get(target);
  must(field&&[first,last,start,end].every(Number.isSafeInteger)&&first>=0&&last>=first&&
    last-first<(whole&&p.operations?256:64)&&last<field.starts.length&&start>=0&&start<=field.lengths[first]&&
    end>=0&&end<=field.lengths[last],stale);
  const all=model.visible(target);
  const lo=field.starts[first],hi=field.starts[last]+field.lengths[last];
  const from=lo+start,to=field.starts[last]+end;
  must(from<=to&&(whole||from<to)&&to-from<=(whole&&p.operations?16384:4000)&&boundary(all,from)&&boundary(all,to),stale);
  const owner=field.position;
  const proof=JSON.stringify([target,owner.kind,owner.sec,owner.para,
    ...(owner.kind==='cell'?[owner.ancestors,owner.control,owner.cell,owner.cellPara]:[]),
    first,last,start,end,all[lo-1]?.id??null,all[hi]?.id??null,
    all.slice(lo,hi).map(a=>[a.id,a.value,a.shape,a.after]),model.styles?.[target]?.head]);
  return {target,from,to,proof,text:value(all.slice(from,to))};
}
export function locateRange(flow:Flow,model:Model,p:LiveAnchor,doc?:Doc){
  if(p.memoId!==undefined){
    must(doc&&p.target==='@memo'&&Number.isSafeInteger(p.memoId)&&!p.block&&!p.operations&&!p.tableEdit&&!p.tableSteps&&
      !p.extended&&!p.excludedCells&&p.first===0&&p.last===0,stale);
    const a=new RhwpAdapter(doc);
    const m=memos(a).find(m=>m.id===p.memoId);
    must(m?.editable&&m.quote&&m.start===p.start&&m.end===p.end&&p.end-p.start<=4000&&m.target.cellPath.length<=1,stale);
    const s=memoSelection(a,m);
    a.assertEditable(s.focus);
    const proof=JSON.stringify([m,a.text(s.focus),a.paraProps(s.focus)]);
    const part={target:p.target,from:p.start,to:p.end,proof,text:m.quote};
    return {...part,parts:[part]};
  }
  if(!p.block){
    const part=locate(flow,model,p);
    return {...part,parts:[part]};
  }
  const block=p.block;
  must(Array.isArray(block)&&block.length>0&&block.length+(p.excludedCells?.length??0)<=(p.operations?256:p.extended?128:64)&&block[0].target===p.target&&
    new Set(block.map(c=>c.target)).size===block.length,stale);
  const limit=p.operations?16384:p.extended?8192:4000;
  let budget=0;
  const parts=block.map(({target,paragraphStart,paragraphCount,group})=>{
    const f=flow.byName.get(target);
    must(f&&f.position.kind==='cell',stale);
    if(f.fragment)must(!p.tableEdit&&!p.operations?.[(group??1)-1]&&
      paragraphStart===f.position.cellPara+1&&paragraphCount===f.starts.length,stale);
    else must(f.position.cellPara===0&&paragraphStart===undefined&&paragraphCount===undefined,stale);
    const part=locate(flow,model,{...p,target,first:0,last:f.starts.length-1,start:0,end:f.lengths.at(-1)!},true);
    budget+=part.to;must(budget<=limit,stale);
    return part;
  });
  const text=JSON.stringify(parts.map(p=>p.text));
  must([...text].length<=limit,stale);
  return {...parts[0],text,parts,proof:JSON.stringify([block,p.excludedCells,p.tableEdit,p.extended,...(p.operations?[p.operations]:[]),...(p.tableSteps?[p.tableSteps]:[]),parts.map(p=>p.proof)])};
}
export function unchangedHistory(op:Action,model:Model,target:string){
  if(op.type==='write')return true;
  const command=op.type==='edit'?op:model.commands.get(op.group);
  return !command||(['char','para'].includes(command.command.type)&&
    command.target!==target&&(!command.anchor||command.anchor.target===command.target));
}
export function affectedByRange(p:LiveAnchor){
  return p.block?.map(c=>c.target)??[p.target];
}
// Large physical cells still bind their entire original value. Only shrink
// the journal splice, and only at matching grapheme boundaries on both sides.
const clusters=new Intl.Segmenter('ko',{granularity:'grapheme'});
export function cellSplice(before:string,after:string){
  const parts=(s:string)=>Array.from(clusters.segment(s),x=>x.segment);
  const a=parts(before),b=parts(after);
  let first=0,last=0;
  const n=Math.min(a.length,b.length);
  while(first<n&&a[first]===b[first])first++;
  while(first+last<n&&a[a.length-1-last]===b[b.length-1-last])last++;
  const old=a.slice(first,a.length-last).join(''),next=b.slice(first,b.length-last).join('');
  must([old,next].every(t=>[...t].length<=4000&&t.split('\n').length<=64),'EDIT_REFUSED');
  const from=[...a.slice(0,first).join('')].length;
  return {from,to:from+[...old].length,next};
}

// Both preview and the sequencer reconstruct the operation from the sealed
// ranges. Only canonical strings cross the approval boundary.
export function checkedWrite(doc:Doc,flow:Flow,model:Model,p:LiveRange,before:string,after:string,
  actor:string,id:string,rev:number,receipt:string){
  const {parts,text}=locateRange(flow,model,p,doc);
  if(p.memoId!==undefined){
    must(rev===p.revision&&text===before&&before!==after&&after.length<=4000&&after.trim().length>0,stale);
    const a=new RhwpAdapter(doc);
    const m=memos(a).find(m=>m.id===p.memoId)!;
    const selection=memoSelection(a,m);
    const command={type:'memo' as const,change:{action:'replace' as const,id:m.id,quote:before,previous:m.text,text:after}};
    return {...editAction(new Interaction(a),selection,command,{flow,model},actor,id),hostReceipt:receipt};
  }
  must(text===before&&before!==after&&[...after].length<=(p.operations?16384:p.extended?8192:4000),stale);
  let values:unknown=[after];
  const edits:EditorAction[]=[];
  let steps:TableContinuation[]|undefined;
  if(p.tableSteps)must(p.operations&&p.block&&!p.tableEdit,'EDIT_REFUSED');
  const deleting=new Set<string>();
  if(p.block){
    const adapter=new RhwpAdapter(doc);
    const groups=new Map<number,BlockCell[]>();
    for(const c of p.block){
      const n=c.group??1;
      must(Number.isInteger(n)&&n>=1&&n<=256,stale);
      if(!groups.has(n))groups.set(n,[]);
      groups.get(n)!.push(c);
    }
    if(p.operations){
      must(!p.tableEdit&&Array.isArray(p.operations)&&groups.size===p.operations.length&&
        [...groups.keys()].every((n,i)=>n===i+1),'EDIT_REFUSED');
      const parsed=JSON.parse(after);
      values=parsed.values;
      if(p.tableSteps){
        const stepValues=parsed.stepValues;
        must(JSON.stringify({operations:p.operations,values,tableSteps:p.tableSteps,stepValues})===after,'EDIT_REFUSED');
        steps=tableContinuations(p.tableSteps,stepValues,p.operations,parts.length);
      }else must(JSON.stringify({operations:p.operations,values})===after,'EDIT_REFUSED');
    }
    for(const [group,cells] of groups){
      const a=flow.byName.get(cells[0].target)!.position;
      must(a.kind==='cell',stale);
      const raw=adapter.cells(a),boxes=uniqueCells(raw);
      // The rectangle includes explicitly excluded owners, but no values
      // from those owners are ever used to construct a write.
      const skipped=p.excludedCells?.filter(c=>c.group===group)??[];
      const selected=[...cells,...skipped].map(c=>{
        const box=boxes.find(x=>x.row+1===c.row&&x.col+1===c.column);
        must(box&&box.rowSpan===c.rowSpan&&box.colSpan===c.columnSpan,stale);
        if('target' in c){
          const pos=flow.byName.get(c.target as string)!.position;
          must(pos.kind==='cell'&&sameTable(a,pos)&&pos.cell===box.cellIdx&&!pos.textbox&&cellAccess(doc,pos),stale);
          adapter.assertEditable(pos);
        }
        return box;
      });
      const top=Math.min(...selected.map(b=>b.row)),left=Math.min(...selected.map(b=>b.col));
      const bottom=Math.max(...selected.map(b=>b.row+b.rowSpan)),right=Math.max(...selected.map(b=>b.col+b.colSpan));
      const owners=boxes.filter(b=>b.row<bottom&&b.row+b.rowSpan>top&&b.col<right&&b.col+b.colSpan>left);
      const set=new Set(selected);
      must(owners.length===set.size&&owners.every(b=>set.has(b)),stale);
      // Duplicate physical owners are legal only for distinct admitted
      // text fragments of that owner. Exclusions can never alias a write.
      const unique=new Set<number>();
      for(const [i,b] of selected.entries()){
        if(unique.has(b.cellIdx))must(cells[i]?.paragraphStart!==undefined,stale);
        unique.add(b.cellIdx);
      }
      const action=p.tableEdit??p.operations?.[group-1];
      if(action){
        // Structural edits never rebase or address cells supplied by the host.
        const add=action==='row-add'||action==='col-add'||action==='col-add-fit';
        const split=action==='split-row'||action==='split-col';
        must(rev===p.revision&&(!skipped.length||p.operations&&(add||split)&&cells.length===1),stale);
        if(p.tableEdit)must(groups.size===1&&!p.excludedCells&&after===JSON.stringify({operation:action}),stale);
        must(edits.length<16,'EDIT_REFUSED');
        const revisit=edits.some(e=>sameTable(a,flow.byName.get(e.target)!.position));
        const last=flow.byName.get(cells.at(-1)!.target)!.position;
        must(last.kind==='cell',stale);
        const selection=cellBlock(a,last,2);
        const actual=uniqueCells(selectedBlockCells(raw,selection));
        must(actual.length===cells.length&&actual.every((c,i)=>c.cellIdx===selected[i].cellIdx),stale);
        const editor=new Interaction(adapter);
        const issue=(command:Parameters<typeof editAction>[2])=>{
          const key=edits.length?id+'#'+(edits.length-1):id;
          edits.push({...editAction(editor,selection,command,{flow,model},actor,key),
            // Grid edits rebase surviving fields. Pin both original paragraph
            // identities before the first mutation, never a shifted cell index.
            ...(revisit?{pin:selectionIds(inspectEntities(doc,{flow,model}),selection)}:{}),
            ...(action==='col-add-fit'?{fitColumn:true}:{}),hostReceipt:receipt});
        };
        if(action==='merge'){
          must(cells.length>1,'EDIT_REFUSED');
          issue({type:'table-edit',operation:action});continue;
        }
        if(action==='row-delete'||action==='col-delete'){
          const row=action==='row-delete';
          const affected=boxes.filter(c=>row?c.row<bottom&&c.row+c.rowSpan>top:c.col<right&&c.col+c.colSpan>left);
          const count=row?bottom-top:right-left;
          must(affected.length===set.size&&affected.length<boxes.length&&count<=16,'EDIT_REFUSED');
          for(const c of cells)deleting.add(c.target);
          issue({type:'table-edit',operation:action,fromCellBlock:true,count});continue;
        }
        // A whole selected strip can be the source of a later explicit
        // deletion. Adding still inserts exactly one neighbouring track.
        must(cells.length===1||add&&p.tableSteps&&group===groups.size&&
          (action==='row-add'?bottom-top===1:right-left===1),'EDIT_REFUSED');
        if(action==='split-row'||action==='split-col'){
          issue({type:'table-split',rows:action==='split-row'?2:1,cols:action==='split-col'?2:1,equalHeight:false});continue;
        }
        must(action==='row-add'||action==='col-add'||action==='col-add-fit','EDIT_REFUSED');
        issue({type:'table-edit',operation:action==='col-add-fit'?'col-add':action,after:true,count:1});
      }
    }
    if(p.tableEdit){must(edits.length===1,'EDIT_REFUSED');return edits[0]}
    if(!p.operations){
      try{values=JSON.parse(after)}catch{throw Error('EDIT_REFUSED')}
      must(JSON.stringify(values)===after,'EDIT_REFUSED');
    }
  }
  must(Array.isArray(values)&&values.length===parts.length,'EDIT_REFUSED');
  const changes:Write[]=[];
  for(const [i,{target,from,to,text}] of parts.entries()){
    const f=flow.byName.get(target)!,pos=f.position,next=values[i];
    must(pos.kind==='body'||!pos.textbox&&cellAccess(doc,pos),'EDIT_REFUSED');
    must(value(model.visible(target))===flow.text(doc,target),stale);
    must(typeof next==='string'&&[...next].length<=(p.operations?16384:4000)&&!/[\p{Surrogate}\x00-\x09\x0b-\x1f\x7f-\x9f\u2028\u2029\ufffc]/u.test(next)&&
      next.split('\n').length<=(p.operations?256:64)&&(!f.fragment||text.split('\n').length===next.split('\n').length),'EDIT_REFUSED');
    if(next===text)continue;
    must(!deleting.has(target),'EDIT_REFUSED');
    const ordinal=edits.length+changes.length;
    const key=ordinal?id+'#'+(ordinal-1):id;
    const splice=p.operations&&(to-from>4000||[...next].length>4000||f.starts.length>64||next.split('\n').length>64)
      ?cellSplice(text,next):{from,to,next};
    changes.push({...operation(model,actor,key,rev,target,splice.from,splice.to,splice.next),hostReceipt:receipt});
  }
  if(edits.length){
    const [root,...following]=edits;
    if(changes.length||following.length||steps)root.batch={writes:changes,following,...(steps?{steps}:{})};
    return root;
  }
  must(changes.length,'EDIT_REFUSED');
  return changes.length===1?changes[0]:{...changes[0],members:changes.slice(1)};
}

// The signed selection fixes every step. Only the replacement strings can
// come from a suggestion. Step zero is the final original F5 block.
export function tableContinuations(refs:TableStep[],values:unknown,ops:(TableEdit|null)[],count:number):TableContinuation[]{
  const fail='EDIT_REFUSED',root=ops.at(-1);
  must(root&&root!=='row-delete'&&root!=='col-delete'&&Array.isArray(refs)&&refs.length>0&&
    refs.length<=256&&Array.isArray(values)&&count+values.length<=256,fail);
  let structures=ops.filter(Boolean).length,used=0;
  const steps=refs.map((ref,i)=>{
    const {from,cell,operation}=ref;
    const ordinal=(n:number)=>Number.isInteger(n)&&n>0&&n<=256;
    must(Number.isInteger(from)&&from>=0&&from<=i+1&&ordinal(cell)&&
      Object.keys(ref).every(k=>['operation','cell','from'].includes(k)||'through' in ref&&k==='through'&&['merge','row-delete','col-delete'].includes(operation)),fail);
    if(operation==='replace'){
      const value=values[used++];
      must(typeof value==='string'&&[...value].length<=4000&&value.split('\n').length<=64&&
        !/[\p{Surrogate}\x00-\x09\x0b-\x1f\x7f-\x9f\u2028\u2029\ufffc]/u.test(value),fail);
      return {ref,value};
    }
    must(++structures<=16&&['split-row','split-col','row-add','col-add','col-add-fit','merge','row-delete','col-delete'].includes(operation),fail);
    if(operation==='merge'||operation==='row-delete'||operation==='col-delete')
      must(ordinal(ref.through)&&ref.through>=cell+Number(operation==='merge'),fail);
    return {ref};
  });
  must(used===values.length,fail);
  return steps;
}
