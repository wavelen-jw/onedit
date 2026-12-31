import {pairMode} from './clipboard-envelope.js';
import {styleSources} from './live-replacement.js';
import {bodyRangeEdit,inheritLastGlyph,maxWriteLines,validAtomText} from './command-transaction.js';
import type {Command, Props} from "./model.js";
// Text flows are disjoint. An admitted line break is an atom owned by
// exactly one flow. The engine keeps tables, sections and objects in place.
// Stable scalar identity survives remote edits. The server is the sole sequencer.
// Positions index Unicode scalars, never JS UTF-16 units or visual x/y.
export type Seed = Record<string,string>;
export type Mark = {shape:number, prefixShape?:number, meta?:string};
export type RichSeed = Record<string,{head:Mark,chars:number[],lines:Mark[]}>;
export type Atom = {id:string, value:string, owner:string, cuts:string[],shape?:number,after?:Mark,paragraphAnchor?:string};
type Base = {actor:string, id:string, base:number, target:string, group:string,reviewAt?:number};
export type Write = Base & {type:'write',inputAt?:number,left:string|null,right:string|null,cut:string[],text:string,format?:Props,paste?:true,hostReceipt?:string;members?:Write[]};
// Addresses are local to a flow and its generation. Native indices are
// rebuilt by each replica, never accepted from an incoming command.
export type Address = {target:string,offset:number};
export type GripMove = {type:'move-grip',sourcePage:number} & (
  {inline:true,to:Address} | {inline:false,page:number,x:number,y:number} |
  {inline:'cell',to:{id:string,stamp:string,offset:number},dx:number,dy:number}
);
export type LiveCommand = Command | GripMove;
export type TableContinuation={
  ref:import('./ai-host-v1/wire.js').TableStep;
  value?:string;
  // Filled by the sequencer. A replay must resolve the very same cells.
  owners?:string[];
  record?:import('./edit-entities.js').ChangeRecord;
};
export type EditorAction = Base & {type:'edit',hostReceipt?:string,fitColumn?:true,
  batch?:{writes:Write[],following:EditorAction[],steps?:TableContinuation[]},command:import('./command-transfer.js').TransferIntent,cut?:'block'|'parent',kind:'caret'|'text'|'cells'|'table'|'object'|'objects',drawing?:import('./live-objects.js').DrawingAddress,
  offset:number,anchor?:Address,phase?:1|2|3,typing?:Props,
  record?:import('./edit-entities.js').ChangeRecord,
  // The sequencer can bind the effective style pool after verifying a stale
  // submission against its exact original branch. Never accepted on submit.
  committed?:{scope:string,effect:string,changed:number},pin?:{focus:string,anchor?:string},
  edge?:{owner:Address,end?:Address,page:number,boundary:number,axis:'column'|'row',
    intent:import('./table-track-receipt.js').BoundaryIntent,preview?:true}};
export type Action = Write | EditorAction | (Base & {type:'undo'|'redo'});
// An anchored host can accept one text run and, only for an explicit pair,
// a run of additional inline pictures. The native splice rechecks content and the
// shared transaction checks the identities and stamps of all old objects.
export function hostText(c:{type:string;text?:unknown;html?:unknown;structured?:unknown;markdown?:unknown;cellPasteMode?:unknown}){
  if(c.type==='delete')return true;
  if(c.type==='paste'&&(c.html||c.markdown||c.cellPasteMode||c.structured&&!pairMode(c.structured)))return false;
  return (c.type==='insert'||c.type==='paste')&&typeof c.text==='string'&&!/[\r\n]/.test(c.text);
}
// A carrier is not a text flow. Its paragraph and all descendants are
// resolved against the local Core graph before a change can be applied.
export function anchoredEdit(op:Action){
  return op.type==='edit'&&(op.target==='@drawing'&&!!op.drawing||
    op.target==='@memo'&&!!op.pin&&op.kind==='text'&&op.command.type==='memo'&&op.command.change.action!=='create'||
    op.target==='@body'&&!!op.pin&&(op.kind==='text'&&bodyRangeEdit(op.command)||
      (op.kind==='text'||op.kind==='caret')&&hostText(op.command))||
    op.target==='@carrier'&&!!op.pin&&(op.kind==='table'||op.kind==='cells'||
      op.kind==='caret'&&(op.command.type==='delete'&&op.command.confirmedCellTable!==undefined||
        op.command.type==='paste'&&!!pairMode(op.command.structured))));
}
export function submission(action:Action):Action {
  if(action.type!=='edit'||!action.committed)return action;
  const {committed,...original}=action;
  return original;
}
export type Entry = {seq:number, action:Action};

// Compare immutable atom identities, including a replacement whose text happens
// to be identical. Never replay a redo created in a previous connection.
export function redoGuard(history:readonly (Entry|Action)[],group:string,joinedAt:number,model:Model){
  let undone=false;
  for(let i=history.length-1;i>=0;i--){
    const entry=history[i],op='action' in entry?entry.action:entry;
    if(op.group!==group)continue;
    if(op.type==='undo'){undone=true;continue}
    if(op.id!==group)continue;
    if(!undone||i<joinedAt)return 'stale';
    if(op.type==='write'){
      for(const part of [op,...op.members??[]]){
        if(!part.cut.length)continue;
        if(!model.fields.has(part.target))return 'stale';
        const view=model.visible(part.target);
        const start=view.findIndex(a=>a.id===part.cut[0]);
        if(start<0||part.cut.some((id,j)=>view[start+j]?.id!==id))return part;
      }
    }
    return;
  }
  return 'stale';
}
export type Patch = {from:number,to:number,put:string};
type Group = {id:string,target:string,tail:string|null,addOnly:boolean};
export function must(ok:unknown, why:string):asserts ok {if(!ok)throw Error(why)}
export const value = (atoms:Atom[])=>atoms.map(a=>a.value).join('');
export const textLength=(str:string)=>Array.from(str).length;
export const actorPattern=/^(?:A|[B-J](?:[1-9][0-9]{0,6})?)$/;
// Use native segmentation only to reject partial grapheme edits. No normalization.
const segmenter=new Intl.Segmenter('ko',{granularity:'grapheme'});
// A find/replace operation can touch the same flow thousands of times.
// Convert UTF-16 segments to the scalar offsets used by the document once.
export function graphemeStops(atoms:Atom[]){
  const stops=new Set([0]);
  let n=0;
  for(const {segment} of segmenter.segment(value(atoms)))stops.add(n+=textLength(segment));
  return stops;
}
// Keep the full string for Unicode context (combining marks, ZWJ, flags).
// Map both scalar endpoints to UTF-16 in one pass without allocating prefix
// arrays or dividing the text into two independently segmented substrings.
export function boundary(atoms:Atom[],from:number,to=from) {
  if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<0||to<from||to>atoms.length)return false;
  if((from===0||from===atoms.length)&&(to===from||to===atoms.length))return true;
  const segments=segmenter.segment(value(atoms));
  let i=0,offset=0;
  const stop=(at:number)=>{
    if(at===0||at===atoms.length)return true;
    while(i<at)offset+=atoms[i++].value.length;
    return segments.containing(offset)?.index===offset;
  };
  return stop(from)&&(from===to||stop(to));
}
export function operation(model:Model,actor:string,id:string,base:number,target:string,
  from:number,to:number,text:string,continuation?:string,source:'insert'|'paste'='insert'):Write{
  const before=model.visible(target);
  must(Number.isSafeInteger(from)&&Number.isSafeInteger(to)&&from>=0&&from<=to&&to<=before.length,'RANGE');
  must(boundary(before,from,to),'GRAPHEME');
  const adjacent=from>0 &&from===to && text && before[from-1].owner===continuation;
  return {type:'write',actor,id,base,target,group:adjacent&&continuation?continuation:id,
    ...(source==='paste'&&to>from&&text?{paste:true as const}:{}),
    left:before[from-1]?.id??null,right:before[to]?.id??null,cut:before.slice(from,to).map(a=>a.id),text};
}
// Both sides of a fork may keep editing. Share the index only until either
// side writes it. Values (including a version's owners) are replaced, never
// mutated in place, so detaching the container is sufficient.
class HistoryIndex<T extends object>{
  constructor(private data:T,private clone:(src:T)=>T,private shared=false){}
  fork(){
    this.shared=true;
    return new HistoryIndex(this.data,this.clone,true);
  }
  get read():Omit<T,'set'|'add'|'delete'|'clear'>{return this.data}
  write(){
    if(this.shared){
      this.data=this.clone(this.data);
      this.shared=false;
    }
    return this.data;
  }
}
function historyMap<V>(){
  return new HistoryIndex(new Map<string,V>(),src=>{
    const out=new Map<string,V>();
    src.forEach((v,k)=>out.set(k,v));
    return out;
  });
}
const historySet=()=>new HistoryIndex(new Set<string>(),src=>new Set(src));

export class Model{
  // An immutable overlay maps the current logical locations to their births.
  // Scalar transactions share it. Only a change of topology replaces it.
  bindings:ReadonlyMap<string,string>=new Map();
  rebased:ReadonlySet<string>=new Set();
  readonly fields=new Map<string,Atom[]>();
  readonly restyled=new Set<string>();
  // Local proofs, never part of the wire. The server hashes the protected
  // baseline AND checks each approved string upon every guard and reopen.
  readonly hostEdits=new Map<string,{initial:string,current:string}>();
  readonly reordered=new Set<string>();
  private inactiveIds=historySet();
  private replacedIds=historySet();
  get inactive():ReadonlySet<string>{return this.inactiveIds.read}
  get replacements():ReadonlySet<string>{return this.replacedIds.read}
  // Only exact selections of the same stable atoms compete. A family links the
  // original span and full replacements of it, never a paragraph or whole cell.
  private familyByRun=historyMap<string>();
  private familyByOwner=historyMap<string>();
  private versions=historyMap<{base:string[],owners:string[]}>();
  private entered=historyMap<number>();
  previousOwner(group:string){
    const family=this.familyByOwner.read.get(group);
    if(!family||this.latest.read.get(family)!==group)return;
    const owners=this.versions.read.get(family)?.owners??[];
    for(let i=owners.length-2;i>=0;i--)if(!this.inactive.has(owners[i]))return owners[i];
  }
  private latest=historyMap<string>();
  private applied=new Set<string>();
  get seen(){return this.applied}
  // One journal sequence and one undo entry for a checked block of cells.
  readonly batches=new Map<string,Write[]>();
  readonly commands=new Map<string,EditorAction>();
  readonly undo=new Map<string,Group[]>();
  readonly redo=new Map<string,Group[]>();
  constructor(seed:Seed,public styles:RichSeed={}){
    for(const [target,text] of Object.entries(seed)){
      let row=0;
      const shape=styles[target];
      this.fields.set(target,[...text].map((value,i)=>({id:target+'@'+i,value,owner:'',cuts:[],
        shape:shape?.chars[i],after:value==='\n'?shape?.lines[row++]:undefined})));
    }
  }
  copy():Model{
    return this.fork(false);
  }
  // The server mailbox serializes one tentative scalar change. Keep the
  // append-only identity index under its old owner until the native checks
  // and journal staging succeed. A failed candidate has no shared writes.
  prepareScalar(op:Action,live:boolean){
    must(op.type!=='edit'&&!(op.type==='write'&&op.members),'INVALID_BLOCK');
    const next=this.fork(true);
    next.applyPart(op,live,false,false,this.applied);
    return {next,adopt:()=>{
      this.applied.add(op.id);
      next.applied=this.applied;
      return next;
    }};
  }
  private fork(tentative:boolean):Model{
    const out=new Model({},this.styles);
    out.bindings=this.bindings;out.rebased=this.rebased;
    this.hostEdits.forEach((v,k)=>out.hostEdits.set(k,v));
    this.restyled.forEach(k=>out.restyled.add(k));
    this.reordered.forEach(k=>out.reordered.add(k));
    this.batches.forEach((v,k)=>out.batches.set(k,v));
    this.commands.forEach((op,k)=>out.commands.set(k,op));
    // Apply is copy-on-write for the changed flow and each edited atom.
    for(const [k,atoms] of this.fields)out.fields.set(k,atoms);
    // applyPart itself copies both stacks of the changing actor.
    for(const [k,v] of this.undo)out.undo.set(k,tentative?v:v.slice());
    for(const [k,v] of this.redo)out.redo.set(k,tentative?v:v.slice());
    out.familyByRun=this.familyByRun.fork();
    out.familyByOwner=this.familyByOwner.fork();
    out.versions=this.versions.fork();
    out.entered=this.entered.fork();
    out.latest=this.latest.fork();
    out.replacedIds=this.replacedIds.fork();
    out.inactiveIds=this.inactiveIds.fork();
    // Every accepted client operation adds an ID. Clone this native Set
    // directly, preserving order and avoiding a JS callback for each ID.
    if(!tentative)out.applied=new Set(this.applied);
    return out;
  }
  visible(target:string){
    const list=this.fields.get(target);must(list,'UNKNOWN_TARGET');
    return list.filter(a=>{
      const family=this.familyByOwner.read.get(a.owner);
      return (!family||this.latest.read.get(family)===a.owner)&&
        !this.inactive.has(a.owner)&&a.cuts.every(c=>this.inactive.has(c));
    });
  }
  texts():Seed {return Object.fromEntries([...this.fields.keys()].map(k=>[k,value(this.visible(k))]))}
  stack(actor:string,redo=false){return (redo?this.redo:this.undo).get(actor)??[]}
  // A personal undo is a document-wide return to the original only when
  // no participant has an active change. Formatted atoms may depend on
  // newly allocated run IDs, and structural commands own their projection.
  backAtTextOrigin(){
    if(!this.inactive.size||this.commands.size||this.restyled.size)return false;
    for(const groups of this.undo.values())if(groups.length)return false;
    return true;
  }
  travel(actor:string,id:string,base:number,redo:boolean):Action{
    const g=this.stack(actor,redo).at(-1);must(g,'NO_HISTORY');
    return {type:redo?'redo':'undo',actor,id,base,group:g.id,target:g.target};
  }
  apply(op:Action,live=true,retired=false){
    this.applyPart(op,live,retired);
  }
  // Only a sealed parent has a journal entry and personal history slot.
  applyComponent(op:Write|EditorAction){
    must(!!op.hostReceipt&&op.id===op.group,'INVALID_BLOCK');
    this.applyPart(op,true,false,true);
  }
  private applyPart(op:Action,live:boolean,retired:boolean,member=false,prior=this.seen){
    const {actor,id,target,group}=op;
    must(validId(actor,id,member)&&!prior.has(id),'OP_ID');
    must(Number.isSafeInteger(op.base)&&op.base>=0&&op.base<=prior.size,'STALE_BASE');
    must(retired||this.fields.has(target)||anchoredEdit(op),'UNKNOWN_TARGET');
    const u=this.stack(actor).slice(),r=this.stack(actor,true).slice();
    if(op.type==='undo'||op.type==='redo'){
      const restore=op.type==='redo';
      const g=(restore?r:u).pop();
      must(g&&g.id===group&&g.target===target&&this.inactive.has(group)===restore,'NOT_OWN_TOP');
      for(const group of [g.id,...(this.batches.get(g.id)??[]).map(m=>m.id)]){
        if(restore)this.inactiveIds.write().delete(group);else this.inactiveIds.write().add(group);
        const family=this.familyByOwner.read.get(group);
        if(family){
          // Redo preserves the server's order. Undoing a superseded edit must
          // never overwrite someone else's newer version.
          const newest=this.versions.read.get(family)!.owners.findLast(id=>!this.inactive.has(id));
          if(newest)this.latest.write().set(family,newest);else this.latest.write().delete(family);
        }
      }
      (restore?u:r).push(g);
    }else if(op.type==='edit'||(retired&&op.type==='write')){
      // Reconstruct the personal stacks even for an already undone operation
      // in a table whose creator was subsequently undone.
      if(op.type==='edit'){
        must(group===id,'GROUP_OWNER');
        if(!member)this.commands.set(id,op);
      }else if(group!==id)must(u.pop()?.id===group,'GROUP_OWNER');
      u.push({id:group,target,tail:null,addOnly:false});
      r.length=0;
    }else if(op.type==='write'){
      const approved=typeof op.hostReceipt==='string'&&/^[a-f0-9]{64}$/.test(op.hostReceipt);
      if(op.members){
        must(approved&&!member&&op.members.length<256&&new Set([target,...op.members.map(m=>m.target)]).size===op.members.length+1,'INVALID_BLOCK');
        for(const [i,part] of op.members.entries()){
          must(part.id===id+'#'+i&&part.group===part.id&&part.actor===actor&&part.type==='write'&&
            part.hostReceipt===op.hostReceipt&&!part.members,'INVALID_BLOCK');
          this.applyPart(part,live,false,true);
        }
        this.batches.set(group,op.members);
      }
      must(typeof op.text==='string'&&(approved?
        [...op.text].length<=4000&&!/[\p{Surrogate}\x00-\x09\x0b-\x1f\x7f-\x9f\u2028\u2029]/u.test(op.text):validAtomText(op.text))&&
        Array.isArray(op.cut)&&op.cut.length<=(approved?4000:1024)&&(op.text||op.cut.length)&&
        (op.paste===undefined||op.paste===true&&op.cut.length>0&&op.text.length>0),'INVALID_TEXT');
      const atoms=this.fields.get(target)!;
      // Ordinary insertions need just the two immutable anchors. Build a
      // full index only for cuts or a paragraph permutation.
      const indexed=op.cut.length>0||this.reordered.has(target);
      const positions=indexed?new Map(atoms.map((a,i)=>[a.id,i])):undefined;
      const locate=(key:string)=>{
        if(positions)return positions.get(key);
        const n=atoms.findIndex(a=>a.id===key);
        return n<0?undefined:n;
      };
      const before=indexed||op.text.includes('\n')?this.visible(target):[];
      let l=op.left===null?-1:locate(op.left),h=op.right===null?atoms.length:locate(op.right);
      if(this.reordered.has(target)&&l!==undefined&&h!==undefined){
        // At a moved line's edge the delimiter may now belong to another
        // paragraph. Follow the adjacent durable character, not the gap at
        // the previous ordinal. Ambiguous, cross-line cuts still fail below.
        const liveBreaks=new Set(before.filter(a=>a.value==='\n').map(a=>a.id));
        const leftEdge=l<0||liveBreaks.has(atoms[l].id);
        const rightEdge=h===atoms.length||liveBreaks.has(atoms[h].id);
        const from=op.cut.length?locate(op.cut[0]):h;
        const to=op.cut.length?locate(op.cut[op.cut.length-1]):l;
        if(leftEdge&&from!==undefined&&from<atoms.length&&atoms[from].value!=='\n'){
          l=from-1;
          while(l>=0&&!liveBreaks.has(atoms[l].id))l--;
        }
        if(rightEdge&&to!==undefined&&to>=0&&atoms[to].value!=='\n'){
          h=to+1;
          while(h<atoms.length&&!liveBreaks.has(atoms[h].id))h++;
        }
        const removed=new Set(op.cut);
        must(!atoms.slice(l+1,h).some(a=>liveBreaks.has(a.id)&&!removed.has(a.id)),'STALE_TARGET');
      }
      must(l!==undefined&&h!==undefined&&l<h,'MISSING_ANCHOR');
      const slots=op.cut.map(c=>locate(c)??-1);
      must(slots.every((n,k)=>n>(k?slots[k-1]:l)&&n<h),'CUT_SPAN');
      must(atoms.length+textLength(op.text)<=32768,'POC_SIZE');
      must(!op.text.includes('\n') || (op.text.split('\n').length<=maxWriteLines &&
        before.filter(x=>x.value==='\n').length+op.text.split('\n').length-(approved?slots.filter(i=>atoms[i].value==='\n').length:0)<=256),'PARAGRAPH_LIMIT');
      const signature=op.cut.length?JSON.stringify(op.cut):'';
      const family=this.familyByRun.read.get(signature);
      if(op.cut.length){
        const present=new Set(before.map(a=>a.id));
        const replaces=op.text.length>0;
        const conflict=slots.some(i=>!present.has(atoms[i].id)&&
          (replaces||atoms[i].cuts.some(g=>this.replacements.has(g)&&!this.inactive.has(g))));
        const cutSet=new Set(op.cut);
        const inside=atoms.slice(slots[0]+1,slots.at(-1)).some(a=>present.has(a.id)&&!cutSet.has(a.id));
        must(!inside,'OVERLAPPING_REPLACE');
        if(conflict){
          // Offline ordering is only defined for the same intact selection.
          // A fragmented or partially edited run is not the same selection.
          must(family,'OVERLAPPING_REPLACE');
          const last=this.latest.read.get(family);
          must(last,'OVERLAPPING_REPLACE');
          if(!live){
            const time=this.entered.read.get(last);
            must(time!==undefined&&op.inputAt!==undefined&&op.inputAt>=time&&
              !member&&!op.members&&!op.hostReceipt&&op.reviewAt===undefined,'OVERLAPPING_REPLACE');
          }
          const current=before.filter(a=>a.owner===last);
          const whole=atoms.filter(a=>a.owner===last);
          must(whole.length===current.length&&
            (!current.length||before.indexOf(current.at(-1)!) - before.indexOf(current[0])===current.length-1),
            'OVERLAPPING_REPLACE');
          must(slots.every(i=>atoms[i].cuts.every(c=>this.inactive.has(c)||
            this.familyByOwner.read.get(c)===family)),'OVERLAPPING_REPLACE');
        }
      }
      // No silent overwrite of inserted peer text. A concurrent deletion only
      // covers the scalar IDs actually selected in its source revision.
      const addOnly=!slots.length&&!!op.text;
      const continuing=group!==id;
      if(continuing){
        const last=u.at(-1);
        must(addOnly&&last?.addOnly&&last.id===group&&last.target===target&&
          last.tail===op.left&&op.left!==null,'GROUP_OWNER');
        // Continued typing belongs to the winning replacement as a whole.
        if(this.entered.read.has(group)&&op.inputAt!==undefined){
          must(Number.isSafeInteger(op.inputAt)&&op.inputAt>0,'INVALID_TEXT');
          this.entered.write().set(group,op.inputAt);
        }
        u.pop();
      }
      // Derive native insertion affinity from the author's immutable gap.
      // A run boundary moves with the glyph on the right, even at a visible
      // line start preceded by section slots. Do not read the most recent
      // peer's neighbouring glyph or accept a native style ID from the wire.
      const left=atoms[l],right=atoms[h],first=atoms[slots[0]??h];
      const start=!left||left.value==='\n',end=!right||right.value==='\n';
      const head=left?.value==='\n'?left.after:this.styles[target]?.head;
      const whole=start&&end&&slots.length>0&&slots.every(n=>atoms[n].value!=='\n');
      const last=inheritLastGlyph(op.paste?'paste':'insert',op.text,whole);
      const shape=op.hostReceipt&&slots.length?first.shape:last?atoms[slots[slots.length-1]].shape:
        !start?left.shape:head?.prefixShape??(!end?right.shape:undefined)??
          (first?.value!=='\n'?first?.shape:undefined)??head?.shape;
      const insert:Atom[]=[...op.text].map((value,i)=>({id:id+':'+i,value,owner:group,cuts:[],shape,
        after:value==='\n' && shape!==undefined?{shape}:undefined}));
      if(op.cut.length&&op.text)this.replacedIds.write().add(group);
      if(approved){
        // Preserve existing paragraph marks where possible. Extra LFs use
        // the ordinary native split and deleted LFs the ordinary join.
        const original=slots.map(i=>atoms[i]);
        const breaks=original.filter(a=>a.value==='\n');
        const pieces=op.text.split('\n');
        const sameCount=pieces.length===breaks.length+1;
        const paint=(old:Atom[],dest:number,part:string)=>{
          if(!old.length||!part)return;
          const mapping=old.every(a=>a.shape===old[0].shape)?null:styleSources(value(old),part);
          for(let i=0,n=textLength(part);i<n;i++)insert[dest+i].shape=old[mapping?.[i]??0].shape;
        };
        let source=0,dest=0;
        if(!sameCount){
          const letters=original.filter(a=>a.value!=='\n');
          const mapping=letters.length?styleSources(value(letters),pieces.join('')):[];
          let i=0;
          for(const a of insert)if(a.value!=='\n'&&letters.length)a.shape=letters[mapping[i++]].shape;
        }
        for(const [i,part] of pieces.entries()){
          const br=breaks[i],end=br?original.indexOf(br):original.length;
          if(sameCount)paint(original.slice(source,end),dest,part);
          dest+=textLength(part);
          if(i<pieces.length-1){
            const mark=insert[dest++];
            if(br){
              mark.after=br.after;mark.shape=br.shape;
              mark.paragraphAnchor=br.paragraphAnchor??br.id;
            }
          }
          source=end+1;
        }
      }
      const fresh=atoms.slice();
      if(op.cut.length){
        const root=family??signature;
        const prior=this.versions.read.get(root)??{base:op.cut.slice(),owners:[]};
        this.versions.write().set(root,{base:prior.base,owners:[...prior.owners,group]});
        this.familyByRun.write().set(signature,root);
        if(insert.length)this.familyByRun.write().set(JSON.stringify(insert.map(a=>a.id)),root);
        this.familyByOwner.write().set(group,root);
        if(op.inputAt!==undefined&&!member&&!op.hostReceipt&&op.reviewAt===undefined){
          must(Number.isSafeInteger(op.inputAt)&&op.inputAt>0,'INVALID_TEXT');
          this.entered.write().set(group,op.inputAt);
        }
        this.latest.write().set(root,group);
        // The immutable original stays hidden as long as *any* version is
        // active. An older user's Undo cannot resurrect it beside the winner.
        for(const key of prior.base){
          const n=locate(key)!;fresh[n]={...atoms[n],cuts:[...atoms[n].cuts,group]};
        }
      }
      // Keep replacements attached to the first selected atom (even when
      // hidden), so neither edge can cross later adjacent insertions on Undo.
      // Ordinary appends at the same gap keep their server order.
      fresh.splice(slots.length?slots[0]:continuing?l+1:h,0,...insert);
      this.fields.set(target,fresh);
      u.push({id:group,target,tail:insert.at(-1)?.id??null,addOnly:!approved&&(addOnly||this.entered.read.has(group)&&!!op.text&&!op.paste)});
      r.length=0;
    }else throw Error('KIND');
    if(member)return;
    this.undo.set(actor,u);this.redo.set(actor,r);this.seen.add(id);
  }
}
// Splice only changed spans, right to left. Surviving text and its formatting
// never pass through delete+insert, including edits between two local letters.
export const spliceId=(a:Atom)=>a.paragraphAnchor??a.id;
export function patches(from:Atom[],to:Atom[]):Patch[]{
  const keep=new Map(to.map((a,i)=>[spliceId(a),i]));
  let a=0,b=0;
  const result:Patch[]=[];
  for(let i=0;i<=from.length;i++){
    const j=i===from.length?to.length:keep.get(spliceId(from[i]));
    if(j===undefined)continue;
    must(b<=j,'ORDER');
    if(a!==i||b!==j)result.push({from:a,to:i,put:value(to.slice(b,j))});
    a=i+1;b=j+1;
  }
  return result.reverse();
}
export function project(offset:number,from:Atom[],to:Atom[],right=false){
  must(offset>=0&&offset<=from.length,'SELECTION');
  // Projection follows the adjacent surviving character. Most peer
  // positions do not move, even when other paragraphs share a text flow.
  if(!right&&(offset===0||from[offset-1].id===to[offset-1]?.id))return offset;
  if(right&&offset<from.length&&from[offset].id===to[offset]?.id)return offset;
  const visible=new Map(to.map((a,i)=>[a.id,i]));
  if(right)for(let i=offset;i<from.length;i++){
    const n=visible.get(from[i].id);if(n!==undefined)return n;
  }
  for(let i=offset-1;i>=0;i--){
    const n=visible.get(from[i].id);if(n!==undefined)return n+1;
  }
  return 0;
}

function validId(actor:string,id:string,member=false){
  return typeof actor==='string'&&actorPattern.test(actor)&&typeof id==='string'&&
      id.startsWith(actor+'.')&&(member?/^[1-9][0-9]{0,6}#\d+$/:/^[1-9][0-9]{0,6}$/).test(id.slice(actor.length+1));
}

// Browser outboxes and the gateway admit the same kind of submission.
// Host-approved children and server witnesses may occur only in the journal.
export function clientSubmission(op:Action,actor:string){
  if(!op||op.actor!==actor||!validId(actor,op.id))return false;
  if(['batch','fitColumn','members','hostReceipt','committed'].some(k=>Object.hasOwn(op,k)))return false;
  return op.type==='edit'?op.record?.v===1:['write','undo','redo'].includes(op.type);
}
