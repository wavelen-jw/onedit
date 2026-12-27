import {spliceId} from './live-model.js';
import type { HwpDocument as Doc } from "../development/core/rhwp.js";
import { cellPath, type CellPathEntry,type Position } from "./model.js";
import {must, patches, textLength, value, type Atom, type Model, type RichSeed, type Seed} from "./live-model.js";

type Field = {position:Position, fragment:boolean, initial:number, starts:number[], lengths:number[]};
type Segment = {startOffset:number,endOffset:number,charShapeId:number};
type Info={n:number,join:boolean,shape:number,prefixShape?:number|null,meta:Record<string,unknown>};
export type Keys=Record<string,Position & {fragment?:true}>;
const size=(s:string)=>s.split('\n').length;
const ok=(json:string)=>{const result=JSON.parse(json);must(result.ok===true,'NATIVE_SPLICE');return result};
export function row(p:Position,i:number):Position {
  return p.kind==='body'?{...p,para:p.para+i,offset:0}:{...p,cellPara:p.cellPara+i,offset:0};
}
export function info(d:Doc,p:Position):Info|undefined{
  const raw=p.kind==='body'?d.plainSpliceInfo(p.sec,p.para,undefined,undefined,0):
    p.ancestors?.length?d.plainSpliceInfoByPath(p.sec,p.para,pathFor(p)):
    d.plainSpliceInfo(p.sec,p.para,p.control,p.cell,p.cellPara);
  return raw?JSON.parse(raw):undefined;
}
export function read(d:Doc,p:Position){
  if(p.kind==='body')return d.getTextRange(p.sec,p.para,0,d.getParagraphLength(p.sec,p.para));
  if(p.ancestors?.length){
    const path=pathFor(p);
    return d.getTextInCellByPath(p.sec,p.para,path,0,d.getCellParagraphLengthByPath(p.sec,p.para,path));
  }
  const a=[p.sec,p.para,p.control,p.cell,p.cellPara] as const;
  return d.getTextInCell(...a,0,d.getCellParagraphLength(...a));
}
// In Core a hard paragraph boundary has no scalar and Shift+Enter is a
// literal LF inside one paragraph. Reserve LINE SEPARATOR for the latter on
// the atom side, preserving one scalar per native offset. It is never legal
// in an incoming write or as a substitute for an unsupported native control.
const soft='\u2028';
export function fieldText(d:Doc,p:Position){
  const text=read(d,p);
  if(!/[\u0000-\u0008\u000b-\u001f\u007f\u2028\u2029]/u.test(text))return text.replaceAll('\n',soft);
}
function paragraphText(d:Doc,p:Position){
  const text=fieldText(d,p);
  must(text!==undefined,'UNSAFE_RANGE');
  return text;
}
export function shapes(d:Doc,p:Position,n:number):number[]{
  if(!n)return [];
  const segments:Segment[]=JSON.parse(p.kind==='body'?d.getCharShapeRuns(p.sec,p.para,0,n):
    d.getCharShapeRunsInCellByPath(p.sec,p.para,pathFor(p),0,n));
  const chars:number[]=[];
  for(const s of segments){
    must(s.startOffset===chars.length&&s.endOffset<=n&&s.endOffset>s.startOffset&&Number.isSafeInteger(s.charShapeId),'BAD_RUN');
    while(chars.length<s.endOffset)chars.push(s.charShapeId);
  }
  must(chars.length===n,'MISSING_RUN');
  return chars;
}
// Formatting and native IDs are always read from this instance of the original
// document. The wire carries style intent, never native indices.
export function rich(d:Doc,keys:Keys,seed:Seed):RichSeed {
  const out:RichSeed={};
  for(const [k,p] of Object.entries(keys)){
    const parts=seed[k].split('\n');
    const lines:RichSeed[string]['lines']=[],chars:number[]=[];
    for(let i=0;i<parts.length;i++){
      const pos=row(p,i),r=info(d,pos);
      must(r&&r.n===textLength(parts[i])&&paragraphText(d,pos)===parts[i]&&(!i||r.join),'UNSAFE_RANGE');
      if(i)chars.push(chars.at(-1)??lines.at(-1)!.shape);
      chars.push(...shapes(d,pos,r.n));
      lines.push({shape:r.shape,meta:JSON.stringify(r.meta),
        ...(r.prefixShape!=null?{prefixShape:r.prefixShape}:{})});
    }
    out[k]={head:lines[0],lines:lines.slice(1),chars};
  }
  return out;
}
type Cell=Extract<Position,{kind:'cell'}>;
export const pathFor=(p:Cell)=>JSON.stringify(cellPath(p));
const ancestry=(path:CellPathEntry[])=>path.flatMap(a=>[a.controlIndex,a.cellIndex,a.cellParaIndex]);
export function tableContains(table:Cell,p:Position){
  if(p.kind!=='cell'||p.sec!==table.sec||p.para!==table.para)return false;
  const a=ancestry(table.ancestors??[]),b=ancestry(p.ancestors??[]);
  return b.length>=a.length&&a.every((v,i)=>v===b[i])&&(b[a.length]??p.control)===table.control;
}

// Resolve the cell path from the document. Never trust a participant's
// list indices. Paragraph numbers inside a containing cell are relative.
export function tableCells(d:Doc){
  type List={listId:number;isCell:boolean;hostListId:number;sectionIndex:number;hostPara:number;
    controlIndex:number;cellIndex:number;paraCount:number;row:number;col:number;rowSpan:number;colSpan:number;cellCount:number};
  const lists:List[]=JSON.parse(d.getCursorModel()).lists;
  const byID=new Map(lists.map(l=>[l.listId,l]));
  const out:{p:Cell;list:List}[]=[];
  for(const list of lists){
    if(!list.isCell)continue;
    const ancestors:CellPathEntry[]=[];
    let node:List|undefined=list;
    while(node?.hostListId){
      const parent:List|undefined=byID.get(node.hostListId);
      if(!parent?.isCell||ancestors.length>=16){node=undefined;break}
      ancestors.unshift({controlIndex:parent.controlIndex,cellIndex:parent.cellIndex,cellParaIndex:node.hostPara});
      node=parent;
    }
    if(!node)continue;
    out.push({list,p:{kind:'cell',sec:node.sectionIndex,para:node.hostPara,control:list.controlIndex,
      cell:list.cellIndex,cellPara:0,offset:0,...(ancestors.length?{ancestors}:{})}});
  }
  return out;
}

export function cellAccess(d:Doc,p:Cell){
  const path=cellPath(p);
  for(let i=1;i<=path.length;i++){
    const v=JSON.parse(i===1?d.getCellOwnProperties(p.sec,p.para,path[0].controlIndex,path[0].cellIndex):
      d.getCellOwnPropertiesByPath(p.sec,p.para,JSON.stringify(path.slice(0,i))));
    if(v.cellProtect||v.editableInForm||v.fieldName||v.textDirection)return false;
  }
  return true;
}
export const fieldKey=(p:Position)=>p.kind==='body'?'b'+p.sec+'_'+p.para:
  'c'+[p.sec,p.para,...ancestry(p.ancestors??[]),p.control,p.cell].join('_');

// A cell may contain real paragraphs on either side of an anchored table.
// Only consider gaps separated exclusively by identifiable table paragraphs.
// Field prompts, locked controls, drawings and the host paragraphs themselves
// stay outside this path. Each gap must still pass ordinary text admission.
export function cellTextGaps(d:Doc) {
  let hosts:Map<string,Set<number>>|undefined;
  return (p:Cell,n:number)=>{
    const spans:{first:number,count:number}[]=[];
    if(n<2||n>128)return spans;
    if(!hosts){
      hosts=new Map();
      const cells=new Map(tableCells(d).map(({p,list})=>[list.listId,fieldKey(p)]));
      const blocked=new Set<string>();
      for(const c of JSON.parse(d.getControls())){
        const key=cells.get(c.list);
        if(!key)continue;
        if(c.ctrlId!=='tbl'||c.props?.Lock||!Number.isInteger(c.para)||c.para<0){blocked.add(key);continue}
        if(!hosts.has(key))hosts.set(key,new Set());
        hosts.get(key)!.add(c.para);
      }
      for(const key of blocked)hosts.delete(key);
    }
    const occupied=hosts.get(fieldKey(p));
    if(!occupied||[...occupied].some(i=>i>=n))return spans;
    for(let i=0;i<n;){
      if(occupied.has(i)){i++;continue}
      const first=i;
      while(i<n&&!occupied.has(i))i++;
      spans.push({first,count:i-first});
    }
    return spans;
  };
}
export const paragraphAddress=(p:Position)=>p.kind==='body'?fieldKey(p):fieldKey(p)+'.'+p.cellPara;

function measure(position:Position,fragment:boolean,initial:number,text:string):Field{
  const lengths=text.split('\n').map(textLength),starts:number[]=[];
  let n=0;
  for(const len of lengths){starts.push(n);n+=len+1}
  // A newline changing the relative position of a nested host requires
  // a structural editor transaction, never a scalar write.
  must(!fragment||initial===starts.length,'CELL_ANCHOR');
  return {position,fragment,initial,starts,lengths};
}
function register(addresses:Map<string,string>,name:string,field:Field){
  for(let i=0;i<field.starts.length;i++){
    const key=paragraphAddress(row(field.position,i));
    must(!addresses.has(key),'OVERLAP');
    addresses.set(key,name);
  }
}

// Original anchors never change. Newlines shift subsequent body paragraphs
// and their table hosts. Cell line breaks cannot affect any other cell.
export class Flow {
  readonly byName=new Map<string,Field>();
  readonly byAddress=new Map<string,string>();
  private changes=new Map<number,Array<{origin:number,here:number,diff:number}>>();
  // Targets come from the applied transaction or a verified model delta,
  // never from a peer-provided list of supposedly unaffected fields.
  updated(model:Model,targets:Iterable<string>,regrid=false):Flow{
    if(regrid)return new Flow(this.keys,this.seed,model,undefined,{});
    const changed=new Map<string,Field>();
    for(const k of targets){
      const field=this.byName.get(k);
      must(field&&model.fields.has(k),'UNKNOWN_TARGET');
      const {position,fragment,initial,lengths}=field;
      const next=measure(position,fragment,initial,value(model.visible(k)));
      // A body break may renumber later text, every table host and nested
      // descendant. Use the reference builder whenever those anchors move.
      if(position.kind==='body'&&lengths.length!==next.lengths.length)
        return new Flow(this.keys,this.seed,model,undefined,this.gridKey);
      if(lengths.length!==next.lengths.length||lengths.some((n,i)=>n!==next.lengths[i]))
        changed.set(k,next);
    }
    return changed.size?new Flow(this.keys,this.seed,undefined,{base:this,changed},this.gridKey):this;
  }
  constructor(readonly keys:Keys,readonly seed:Seed, model?:Model, patch?:{base:Flow,changed:Map<string,Field>},
              readonly gridKey:object=keys) {
    if(patch){
      const {base,changed}=patch;
      this.byName=new Map(base.byName);
      this.byAddress=base.byAddress;
      this.changes=base.changes;
      for(const [name,item] of changed){
        const old=base.byName.get(name)!;
        this.byName.set(name,item);
        if(item.starts.length===old.starts.length)continue;
        if(this.byAddress===base.byAddress)this.byAddress=new Map(base.byAddress);
        for(let i=0;i<old.starts.length;i++)this.byAddress.delete(paragraphAddress(row(old.position,i)));
        register(this.byAddress,name,item);
      }
      return;
    }
    const lines=(name:string)=>!model||(!model.reordered.has(name)&&model.fields.get(name)?.every(a=>!a.owner&&!a.cuts.length))?
      seed[name]:value(model.visible(name));
    const add=(name:string,p:Position)=>{
      const item=measure(p,keys[name].fragment===true,size(seed[name]),lines(name));
      this.byName.set(name,item);
      register(this.byAddress,name,item);
      return item;
    };
    for(const [k,p] of Object.entries(keys)){
      if(p.kind!=='body')continue;
      const cs=this.changes.get(p.sec)??[];
      const delta=cs.at(-1)?.diff??0;
      const {starts,initial}=add(k,{...p,para:p.para+delta});
      if(starts.length!==initial){
        const diff=delta+starts.length-initial;
        cs.push({origin:p.para+initial,here:p.para+initial+diff,diff});
        this.changes.set(p.sec,cs);
      }
    }
    for(const [k,{fragment,...p}] of Object.entries(keys))
      if(p.kind==='cell')add(k,{...p,para:this.physical(p.sec,p.para)});
  }
  physical(sec:number,original:number){
    return original+(this.changes.get(sec)?.findLast(c=>c.origin<=original)?.diff??0);
  }
  base(sec:number,current:number){
    return current-(this.changes.get(sec)?.findLast(c=>c.here<=current)?.diff??0);
  }
  name(p:Position){
    if(p.kind==='cell'&&p.textbox)return;
    return this.byAddress.get(paragraphAddress(p));
  }
  index(name:string,p:Position){
    const q=this.byName.get(name)!.position;
    return p.kind==='body'?p.para-q.para:p.cellPara-(q.kind==='cell'?q.cellPara:0);
  }
  offset(name:string,p:Position){
    const f=this.byName.get(name)!,i=this.index(name,p);
    must(this.name(p)===name && p.offset>=0&&p.offset<=f.lengths[i],'SELECTION');
    return f.starts[i]+p.offset;
  }
  point(name:string,offset:number):Position {
    const f=this.byName.get(name)!;
    const i=f.starts.findLastIndex(n=>n<=offset);
    must(i>=0&&offset<=f.starts[i]+f.lengths[i],'SELECTION');
    return {...row(f.position,i),offset:offset-f.starts[i]};
  }
  text(d:Doc,k:string){
    const f=this.byName.get(k)!;
    return f.starts.map((_,i)=>paragraphText(d,row(f.position,i))).join('\n');
  }
  texts(d:Doc):Seed{
    return Object.fromEntries([...this.byName.keys()].map(k=>[k,this.text(d,k)]));
  }
}

// Keep inherited style IDs local to this document. Replay runs by native ID only on
// ranges where a join or caret affinity would otherwise change formatting.
function restoreRuns(d:Doc,p:Position,atoms:Atom[]){
  const n=atoms.length;
  if(!n)return;
  const actual=shapes(d,p,n);
  let changed=false;
  for(let i=0;i<n;){
    const id=atoms[i].shape;must(id!==undefined,'MISSING_STYLE');
    let end=i+1;
    while(end<n&&atoms[end].shape===id)end++;
    if(!actual.slice(i,end).every(x=>x===id)){
      ok(p.kind==='body'?d.setCharShapeId(p.sec,p.para,i,end,id):
        p.ancestors?.length?d.setCharShapeIdInCellByPath(p.sec,p.para,pathFor(p),i,end,id):
        d.setCharShapeIdInCell(p.sec,p.para,p.control,p.cell,p.cellPara,i,end,id));
      changed=true;
    }
    i=end;
  }
  if(changed)must(shapes(d,p,n).every((s,i)=>s===atoms[i].shape),'STYLE_DRIFT');
}

export function verifyRich(d:Doc,p:Position,now:Atom[],restore=false){
  let start=0,idx=0;
  for(let i=0;i<=now.length;i++){
    if(i<now.length&&now[i].value!=='\n')continue;
    const item=row(p,idx++),chars=now.slice(start,i);
    const r=info(d,item);
    must(r&&r.n===chars.length&&paragraphText(d,item)===value(chars),'FLOW_DRIFT');
    if(restore) restoreRuns(d,item,chars);
    else must(shapes(d,item,chars.length).every((s,j)=>s===chars[j].shape),'STYLE_DRIFT');
    start=i+1;
  }
}

// Apply right-to-left so later positions never affect the coordinates of a
// pending splice. Splits and joins use the same native calls as single-user
// editing. Restoring an original newline restores its own paragraph metadata.
export function change(d:Doc,flow:Flow,key:string,before:Atom[],after:Atom[],pieces=patches(before,after)){
  const base=flow.byName.get(key)!.position;
  for(const piece of pieces){
    const a=flow.point(key,piece.from),z=flow.point(key,piece.to);
    if(piece.to>piece.from){
      if(a.kind==='body'&&z.kind==='body')ok(d.deleteBodyBlock(a.sec,a.para,a.offset,z.para,z.offset));
      else if(a.kind==='cell'&&z.kind==='cell')ok(a.ancestors?.length?
        d.deleteRangeInCellByPath(a.sec,a.para,pathFor(a),a.cellPara,a.offset,z.cellPara,z.offset):d.deleteRangeInCell(a.sec,a.para,a.control,a.cell,a.cellPara,a.offset,z.cellPara,z.offset));
      else throw Error('FOREIGN_FIELD');
    }
    if(!piece.put)continue;
    const rows=piece.put.split('\n');
    let pos=a;
    // A kept right-hand anchor locates this insertion in the result even
    // when a personal Undo generates several disjoint changes.
    const end=piece.to===before.length?after.length:after.findIndex(v=>spliceId(v)===spliceId(before[piece.to]));
    let next=end-textLength(piece.put);
    must(next>=0,'PATCH_ORDER');
    for(let i=0;i<rows.length;i++){
      if(i){
        const meta=after[next++].after?.meta;
        if(pos.kind==='body')ok(d.splitParagraph(pos.sec,pos.para,pos.offset,meta));
        else ok(pos.ancestors?.length?d.splitParagraphInCellByPath(pos.sec,pos.para,pathFor(pos),pos.offset,meta):
          d.splitParagraphInCell(pos.sec,pos.para,pos.control,pos.cell,pos.cellPara,pos.offset,meta));
        pos=pos.kind==='body'?{...pos,para:pos.para+1,offset:0}:{...pos,cellPara:pos.cellPara+1,offset:0};
      }
      const str=rows[i].replaceAll(soft,'\n');
      if(str){
        if(pos.kind==='body')ok(d.insertText(pos.sec,pos.para,pos.offset,str));
        else ok(pos.ancestors?.length?d.insertTextInCellByPath(pos.sec,pos.para,pathFor(pos),pos.offset,str):
          d.insertTextInCell(pos.sec,pos.para,pos.control,pos.cell,pos.cellPara,pos.offset,str));
        pos.offset+=textLength(str);next+=textLength(str);
      }
    }
  }
  verifyRich(d,base,after,true);
}

// One reconciliation can contain several disjoint insertions, including
// several paragraphs of a single flow. Only defer native pagination. Splices,
// per-target protection, text/style checks and the outer rollback stay live.
// Structural edits and soft line breaks retain their individual reflows.
export function changeReceived(a:Pick<import('./adapter.js').RhwpAdapter,'doc'|'assertEditable'|'invalidateUpdateReads'>,
    old:Flow,sets:ReturnType<typeof differences>){
  const d=a.doc;
  const work=sets.map(({t,was,now})=>({t,was,now,position:old.byName.get(t)!.position,pieces:patches(was,now)}));
  const batch=(work.length>1||work[0]?.pieces.length>1)&&work.every(({position,pieces})=>
    position.kind==='body'&&pieces.length>0&&pieces.every(p=>p.from===p.to&&!p.put.includes('\n')&&!p.put.includes(soft)));
  if(batch)ok(d.beginBatch());
  try{
    for(const {t,was,now,position,pieces} of work){
      a.assertEditable(position);
      must(old.text(d,t)===value(was),'LOCAL_DRIFT');
      try{change(d,old,t,was,now,pieces)}finally{a.invalidateUpdateReads()}
    }
  }finally{
    if(batch)try{ok(d.endBatch())}finally{a.invalidateUpdateReads()}
  }
}

export function differences(old:Model,now:Model){
  const result:{t:string,was:Atom[],now:Atom[]}[]=[];
  // Undo changes visibility even when the field shares its atom array.
  // The inactive groups are document-wide, so compare them once per batch.
  const sameHistory=now.inactive.size===old.inactive.size&&
    [...old.inactive].every(g=>now.inactive.has(g));
  for(const k of old.fields.keys()){
    if(sameHistory&&now.fields.get(k)===old.fields.get(k))continue;
    const a=old.visible(k), b=now.visible(k);
    if(a.length!==b.length||a.some((x,i)=>x.id!==b[i].id))result.push({t:k,was:a,now:b});
  }
  return result;
}

