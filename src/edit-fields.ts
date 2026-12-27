// Reconcile the effect of a completed ordinary transaction. No command name,
// table index arithmetic, or clipboard/shape-specific reindexer belongs here.
import type {HwpDocument as Doc} from '../development/core/rhwp.js';
import {cellAccess,cellTextGaps,fieldKey,Flow,info,fieldText,rich,row,type Keys} from './live-flow.js';
import {must,Model,textLength,value,type Atom,type Seed} from './live-model.js';
import type {EditGraph,Entity,FrameView} from './edit-entities.js';
import type {Position} from './model.js';

export function refreshRuns(d:Doc,f:FrameView,names:Iterable<string>){
  const styles={...f.model.styles};
  for(const k of names){
    f.model.restyled.add(k);
    const p=f.flow.byName.get(k)!.position,visible=f.model.visible(k),str=value(visible);
    const marks=rich(d,{[k]:p},{[k]:str})[k];
    const updated=new Map<string,Atom>();
    let r=0;
    visible.forEach((a,i)=>updated.set(a.id,{...a,shape:marks.chars[i],...(a.value==='\n'?{after:marks.lines[r++]}:{})}));
    f.model.fields.set(k,f.model.fields.get(k)!.map(a=>updated.get(a.id)??a));styles[k]=marks;
  }
  f.model.styles=styles;
}

function admissible(d:Doc,pos:Position,n:number){
  if(n<1||n>256)return;
  const parts:string[]=[];
  for(let i=0;i<n;i++){
    const p=row(pos,i),a=info(d,p);
    if(!a||i&&!a.join)return;
    const text=fieldText(d,p);
    if(text===undefined||a.n!==textLength(text))return;
    parts.push(text);
  }
  const text=parts.join('\n');
  if(textLength(text)<=32768)return text;
}

function lockCheck(d:Doc){
  const locked=new Set<string>();
  for(const c of JSON.parse(d.getControls()))
    if(c.list===0&&c.ctrlId==='tbl'&&c.props?.Lock)locked.add(c.para+'.'+c.controlIndex);
  const offsets=[0];
  if(locked.size)for(let sec=1;sec<d.getSectionCount();sec++)
    offsets.push(offsets[sec-1]+d.getParagraphCount(sec-1));
  return (p:Extract<Position,{kind:'cell'}>)=>!locked.has((offsets[p.sec]+p.para)+'.'+(p.ancestors?.[0].controlIndex??p.control))&&cellAccess(d,p);
}

// A single text flow can contain several paragraphs joined by real newline
// atoms. A permutation of surviving paragraphs is a permutation of atom runs,
// including tombstones. It is never a replace-all on the flow.
function reorderedBody(d:Doc,model:Model,k:string,prev:Entity[],next:(Entity|undefined)[]){
  if(next.length<2||next.some(e=>e?.position?.kind!=='body'))return;
  const order=next.map((_,i)=>i).sort((a,b)=>next[a]!.slot-next[b]!.slot);
  if(order.every((i,j)=>i===j))return;
  const p=next[order[0]]!.position!;
  if(order.some((i,j)=>next[i]!.parent!==next[order[0]]!.parent||next[i]!.slot!==p.para+j||
    next[i]!.stamp!==prev[i].stamp))return;
  const visible=model.visible(k);
  const breaks=new Set(visible.filter(a=>a.value==='\n').map(a=>a.id));
  const lines:Atom[][]=[[]],separators:Atom[]=[];
  for(const a of model.fields.get(k)!){
    if(breaks.has(a.id)){lines.push([]);separators.push(a)}
    else lines[lines.length-1].push(a);
  }
  must(lines.length===order.length,'PARAGRAPH_ANCHOR');
  const old=value(visible).split('\n'),text=order.map(i=>old[i]).join('\n');
  must(admissible(d,p,order.length)===text,'FLOW_DRIFT');
  const atoms:Atom[]=[];
  for(const [j,i] of order.entries()){
    if(j)atoms.push(separators[(i||order[0])-1]);
    for(const a of lines[i])atoms.push(a);
  }
  model.fields.set(k,atoms);
  must(value(model.visible(k))===text,'FLOW_DRIFT');
  return p;
}

// Commands such as Delete Word and rich paste can change visible scalars
// without replacing a single native paragraph. Retire the changed interval,
// not its entire field. Compare *within* each surviving paragraph. With
// repeated letters, do not guess which of two coincident edges survived.
function retainText(model:Model,k:string,text:string,transaction:string){
  const was=model.visible(k),next=text.split('\n'),old=value(was).split('\n');
  must(next.length===old.length,'PARAGRAPH_ANCHOR');
  const drops=new Set<string>(),puts=new Map<string|undefined,Atom[]>();
  let start=0,serial=0;
  for(let i=0;i<old.length;i++){
    const a=[...old[i]],b=[...next[i]];
    if(old[i]!==next[i]){
      let left=0,right=0;
      const n=Math.min(a.length,b.length);
      while(left<n&&a[left]===b[left])left++;
      while(right<n&&a[a.length-1-right]===b[b.length-1-right])right++;
      const overlap=Math.max(0,left+right-n);
      left-=overlap;right-=overlap;
      for(let j=left;j<a.length-right;j++)drops.add(was[start+j].id);
      const inserted=b.slice(left,b.length-right).map(value=>({
        id:transaction+':'+k+':'+serial++,value,owner:transaction,cuts:[]
      }));
      if(inserted.length)puts.set(was[start+left]?.id,inserted);
    }
    start+=a.length+1;
  }
  const atoms:Atom[]=[];
  for(const a of model.fields.get(k)!){
    for(const b of puts.get(a.id)??[])atoms.push(b);
    atoms.push(drops.has(a.id)?{...a,cuts:[...a.cuts,transaction]}:a);
  }
  for(const b of puts.get(undefined)??[])atoms.push(b);
  must(atoms.length<=32768,'POC_SIZE');
  model.fields.set(k,atoms);
  must(value(model.visible(k))===text,'FLOW_DRIFT');
}

// A surviving field retains even its *hidden* atoms and its personal history.
// Never infer survival from equal text: two empty cells are not interchangeable.
export function reconcileFields(d:Doc,f:FrameView,before:EditGraph,after:EditGraph,transaction:string,resizedGrid?:string){
  const {model,flow}=f;
  const add:Keys={},fresh:Seed={},map:Keys={},seed:Seed={};
  const keep=new Set<string>(),claimed=new Set<Entity>(),refresh=new Set<string>(),rebased=new Set<string>();
  const allowed=lockCheck(d),gaps=cellTextGaps(d);
  const changedGrids=new Set<string>();
  if(resizedGrid)changedGrids.add(resizedGrid);
  for(const item of after.nodes){
    if(item.kind!=='t')continue;
    const old=before.ids.get(item.id);
    if(!old||old.children.length!==item.children.length||
      item.children.some((v,i)=>v.id!==old.children[i].id))changedGrids.add(item.id);
  }
  for(const [k,field] of flow.byName){
    const prev=field.starts.map((_,i)=>before.paragraph(row(field.position,i))!);
    must(prev.every(Boolean),'MISSING_ENTITY');
    const current=prev.map(p=>after.ids.get(p.id));
    const reordered=field.position.kind==='body'?reorderedBody(d,model,k,prev,current):undefined;
    const p=reordered??current[0]?.position;
    if(!p||p.kind!==field.position.kind)continue;
    if(p.kind==='cell'){
      const cell=current[0]!.parent!;
      if(cell.kind!=='c'||cell.id!==prev[0].parent?.id||!allowed(p))continue;
      if(field.fragment){
        if(!gaps(p,cell.children.length).some(v=>v.first===p.cellPara&&v.count===current.length))continue;
      }else if(cell.children.length!==current.length)continue;
    }
    if(!reordered&&!current.every((e,i)=>e&&after.paragraph(row(p,i))===e))continue;
    let text=value(model.visible(k));
    const changed=current.some((e,i)=>e!.stamp!==prev[i].stamp);
    if(changed){
      const now=admissible(d,p,current.length);
      if(now===undefined)continue;
      if(now!==text){
        retainText(model,k,now,transaction);
        text=now;
        rebased.add(k);
      }
    }
    if(p.kind==='cell'){
      for(let owner=current[0]?.parent;owner;owner=owner.parent){
        if(changedGrids.has(owner.id))rebased.add(k);
        if(before.ids.get(owner.id)?.stamp!==owner.stamp)model.restyled.add(k);
      }
    }
    if(reordered){rebased.add(k);model.reordered.add(k)}
    if(changed||reordered)refresh.add(k);
    if(model.rebased.has(k))rebased.add(k);
    keep.add(k);
    map[k]=field.fragment?{...p,fragment:true}:p;seed[k]=text;
    for(const e of current)claimed.add(e!);
  }

  // A changed cell, a new cell and a newly plain body owner all go through
  // the same eligibility check. An untouched excluded owner stays excluded.
  const create=(pos:Position,n:number,fragment=false)=>{
    const text=admissible(d,pos,n);
    if(text===undefined)return;
    const prefix=(pos.kind==='cell'?'c':'b')+'~'+transaction+'~';
    const base=prefix+(pos.kind==='cell'?pos.cell:pos.para);
    // Keep generated field names in the same grammar as the durable outbox.
    // Cell paths use 4 + 3*n components, so the extra ordinal is unambiguous.
    const k=fragment&&pos.kind==='cell'?prefix+fieldKey(pos)+'_'+pos.cellPara:
      Object.hasOwn(add,base)?prefix+fieldKey(pos):base;
    must(!Object.hasOwn(map,k)&&!Object.hasOwn(add,k),'AMBIGUOUS_FIELD');
    add[k]=fragment?{...pos,fragment:true}:pos;fresh[k]=text;
  };
  for(const e of after.nodes){
    const p=e.position;
    if(!p||claimed.has(e))continue;
    const prior=before.ids.get(e.id);
    if(e.kind==='c'&&p.kind==='cell'){
      if(!allowed(p)||e.children.every(q=>claimed.has(q)))continue;
      if(prior&&prior.children.length===e.children.length&&prior.children.every((q,i)=>
        !flow.name(q.position!)&&q.id===e.children[i].id&&q.stamp===e.children[i].stamp))continue;
      if(e.children.length>1&&e.children.some(q=>q.children.length)){
        for(const {first,count} of gaps(p,e.children.length)){
          if(e.children.slice(first,first+count).some(q=>claimed.has(q)))continue;
          create(row(p,first),count,true);
        }
      }else create(p,e.children.length);
    }else if(e.kind==='p'&&p.kind==='body'){
      if(prior&&!flow.name(prior.position!)&&prior.stamp===e.stamp&&!prior.children.length)continue;
      create(p,1);
    }
  }
  const born=new Model(fresh,rich(d,add,fresh));
  model.styles={...model.styles,...born.styles};
  for(const k of flow.byName.keys())if(!keep.has(k)){
    model.fields.delete(k);model.reordered.delete(k);model.restyled.delete(k);delete model.styles[k];
  }
  born.fields.forEach((v,k)=>model.fields.set(k,v));
  // Keep the original reference grid and protection baseline for edits
  // that did not change topology (including style changes after typing).
  const stable=keep.size===flow.byName.size&&!born.fields.size&&after.nodes.length===before.nodes.length&&
    after.nodes.every((e,i)=>e.id===before.nodes[i].id&&e.slot===before.nodes[i].slot&&
      e.parent?.id===before.nodes[i].parent?.id);
  // A seam can change logical coordinates while retaining every physical
  // owner. Re-pin only the grid in that case, keeping all text guards intact.
  if(stable)f.flow=flow.updated(model,rebased,!!resizedGrid);
  else {
    const keys=Object.fromEntries(Object.entries({...map,...add}).sort(([,a],[,b])=>a.sec-b.sec||a.para-b.para));
    // A new physical grid takes a new, independently verified baseline.
    model.hostEdits.clear();
    f.flow=new Flow(keys,{...seed,...fresh},model);
  }
  model.rebased=rebased;
  if(refresh.size)refreshRuns(d,f,refresh);
  for(const [k,str] of Object.entries(seed))must(f.flow.text(d,k)===str,'FLOW_DRIFT');
  after.addresses(f,true);
}
