// A transaction compares two reads of the same Core. The handle joins the two
// observations locally; its numeric value is neither trusted nor persisted.
// The public document stays unmodified. The identity of a surviving entity is
// its origin in the room, or the transaction and birth ordinal that created it.
import type {HwpDocument as Doc} from '../development/core/rhwp.js';
import {fieldKey, type Flow} from './live-flow.js';
import {must,type Model,type Atom} from './live-model.js';
import {cellPath,type Position,type Selection} from './model.js';

type Kind='doc'|'sec'|'p'|'c'|'t'|'i'|'s'|'e';
type NativeRow=[Kind,number,number,number,string];
export type Entity={
  kind:Kind; handle:number; parent?:Entity; slot:number; stamp:string;
  id:string; position?:Position; children:Entity[];
};
export type FrameView={model:Model;flow:Flow};
export type ChangeRecord={
  v:1; focus:string; within:number; anchor?:string; anchorWithin?:number;
  added:number; retired:number; changed:number; moved:number;
  scope:string; effect:string; owners:string; inputs:string|null; checkCopy:boolean;
};
const pointKey=(p:Position)=>p.kind==='body'?fieldKey(p):
  (p.textbox?'x':'')+fieldKey(p)+'.'+p.cellPara;
const ownerKey=(sec:number,para:number,control:number)=>sec+'.'+para+'.'+control;

export class EditGraph {
  readonly nodes:Entity[]=[];
  readonly handles=new Map<number,Entity>();
  readonly ids=new Map<string,Entity>();
  readonly paragraphs=new Map<string,Entity>();
  readonly cells=new Map<string,Entity>();
  readonly objects=new Map<string,Entity>();
  constructor(doc:Doc){
    const rows:NativeRow[]=JSON.parse(doc.workspaceEntityGraph());
    for(const [kind,handle,owner,slot,stamp] of rows){
      const parent=this.nodes[owner];
      const e:Entity={kind,handle,parent,slot,stamp,id:'',children:[]};
      parent?.children.push(e);
      this.nodes.push(e);
      if(handle){
        must(!this.handles.has(handle),'AMBIGUOUS_ENTITY');
        this.handles.set(handle,e);
      }
      if(kind==='p'){
        if(parent.kind==='sec')e.position={kind:'body',sec:parent.slot,para:slot,offset:0};
        else if(parent.kind==='c'){
          const cell=parent.position;
          // An excluded ancestor (e.g. a table inside a drawing) has no
          // editable position. Still witness every descendant in the graph.
          if(!cell)continue;
          must(cell.kind==='cell','MISSING_CELL_OWNER');
          e.position={...cell,cellPara:slot};
        }else if(parent.kind==='s'&&parent.parent?.position?.kind==='body'){
          const {sec,para}=parent.parent.position;
          e.position={kind:'cell',sec,para,control:parent.slot,cell:0,cellPara:slot,offset:0,textbox:true};
        }
        if(e.position)this.paragraphs.set(pointKey(e.position),e);
      }else if(kind==='c'){
        const p=parent.parent?.position;
        if(!p||p.kind==='cell'&&p.textbox)continue;
        e.position={kind:'cell',sec:p.sec,para:p.para,control:parent.slot,cell:slot,cellPara:0,offset:0,
          ...(p.kind==='cell'?{ancestors:cellPath(p)}:{})};
        this.cells.set(fieldKey(e.position),e);
      }else if(parent?.position?.kind==='body'){
        const {sec,para}=parent.position;
        this.objects.set(ownerKey(sec,para,slot),e);
      }
    }
  }
  object(sec:number,para:number,control:number){return this.objects.get(ownerKey(sec,para,control))}
  // A control index is local to its owning paragraph. In particular, a
  // picture at index zero in a cell is not the table at body index zero.
  objectAt(p:Position,control:number){
    if(p.kind==='body')return this.object(p.sec,p.para,control);
    if(!p.textbox)return this.paragraph(p)?.children.find(c=>c.slot===control&&c.kind==='i');
  }
  paragraph(p:Position){return this.paragraphs.get(pointKey(p))}
  register(e:Entity,id:string){
    must(id&&!this.ids.has(id),'DUPLICATE_ENTITY');
    this.ids.set(id,e);e.id=id;
  }
  // Scalar typing has its own fast path. Derive each paragraph's address
  // from the preceding newline atom rather than walking the tree on each key.
  // For excluded body owners Flow.base reverses any intervening line breaks.
  addresses({model,flow}:FrameView,store:boolean){
    const loc=new Map<Entity,string>(),bindings=new Map<string,string>();
    const visible=new Map<string,Atom[]>();
    for(const e of this.nodes){
      let path=e.parent?loc.get(e.parent)!+'/'+e.kind+e.slot:'doc';
      const p=e.position;
      if(p&&e.kind==='p'){
        const name=flow.name(p);
        if(name){
          const i=flow.index(name,p);
          path='f/'+name;
          if(i){
            if(!visible.has(name))visible.set(name,model.visible(name));
            const br=visible.get(name)![flow.byName.get(name)!.starts[i]-1];
            must(br?.value==='\n','PARAGRAPH_ANCHOR');
            path+='/'+br.id;
          }
        }else if(p.kind==='body')path='b/'+p.sec+'/'+flow.base(p.sec,p.para);
      }
      loc.set(e,path);
      if(store){
        if(e.id!==path)bindings.set(path,e.id);
      }else this.register(e,model.bindings.get(path)??path);
    }
    if(store)model.bindings=bindings;
  }
}

export function inspectEntities(doc:Doc,frame:FrameView){
  const graph=new EditGraph(doc);
  graph.addresses(frame,false);
  return graph;
}

function endpoint(graph:EditGraph,s:Selection,p:Position){
  const item=s.kind==='object'?graph.objectAt(p,s.control):
    s.kind==='objects'?graph.object(p.sec,p.para,s.members[0].control):graph.paragraph(p);
  must(item,'STALE_TARGET');
  return item;
}

export function selectionIds(graph:EditGraph,s:Selection){
  const focus=endpoint(graph,s,s.focus).id;
  return {focus,...('anchor' in s&&s.anchor?{anchor:endpoint(graph,s,s.anchor).id}:{})};
}

// A native relocation may be implemented as one checked cut + insert. The
// ordinary grip transaction returns the uniquely identified destination.
// Only this explicit move can transfer identity across a fresh native clone.
function linkMove(before:EditGraph,after:EditGraph,start:Selection,end:Selection){
  const resolve=(g:EditGraph,s:Selection)=>s.kind==='table'?g.cells.get(fieldKey(s.focus))?.parent:
    s.kind==='object'?g.object(s.focus.sec,s.focus.para,s.control):undefined;
  const a=resolve(before,start),b=resolve(after,end);
  must(a&&b&&a.kind===b.kind,'MOVE_IDENTITY');
  const pair=(x:Entity,y:Entity)=>{
    must(x.kind===y.kind&&x.children.length===y.children.length,'MOVE_IDENTITY');
    if(x.handle!==y.handle){
      must(!after.handles.has(x.handle)&&!before.handles.has(y.handle),'MOVE_AMBIGUOUS');
      y.id=x.id;
    }
    x.children.forEach((child,i)=>pair(child,y.children[i]));
  };
  pair(a,b);
}

// Sections have no native handle. At a split the first part keeps its
// identity, the new trailing section is born, and the old following sections
// must follow their own paragraphs instead of the old ordinal.
type SectionJoin=ReturnType<typeof import('./model.js').crossSectionBounds>;
function sectionOrigins(before:EditGraph,after:EditGraph,join:SectionJoin){
  const prior=before.nodes[0].children,current=after.nodes[0].children;
  // Only the ordinary, checked cross-section delete/replace can merge
  // sections. Derive the interval from resolved endpoints, never wire IDs.
  // Every surviving native paragraph must belong to its predicted section.
  if(join){
    const [first,last]=join, removed=last.sec-first.sec;
    must(removed>0&&current.length===prior.length-removed&&last.sec<prior.length,'SECTION_IDENTITY');
    for(const [i,sec] of prior.entries()){
      const expected=current[i<first.sec?i:i<=last.sec?first.sec:i-removed];
      for(const p of sec.children){
        const survivor=after.handles.get(p.handle);
        if(survivor)must(survivor.parent===expected,'SECTION_IDENTITY');
      }
    }
    return prior.filter((_,i)=>i<=first.sec||i>last.sec);
  }
  if(prior.length===current.length)return prior;
  const owners=new Map<Entity,Entity>();
  for(const sec of prior){
    const first=sec.children.map(p=>after.handles.get(p.handle)).find(Boolean);
    const parent=first?.parent;
    must(parent?.kind==='sec'&&!owners.has(parent),'SECTION_IDENTITY');
    owners.set(parent,sec);
  }
  const mapped=current.map(sec=>owners.get(sec));
  must(mapped.filter(Boolean).every((e,i)=>prior[i]===e),'SECTION_IDENTITY');
  return mapped;
}

export function trackEntities(before:EditGraph,after:EditGraph,operation:string,move?:[Selection,Selection],join?:SectionJoin){
  if(move)linkMove(before,after,...move);
  const sections=sectionOrigins(before,after,join);
  let serial=0;
  for(const e of after.nodes){
    const old=e.handle?before.handles.get(e.handle):e.kind==='doc'?before.nodes[0]:sections[e.slot];
    if(old)must(old.kind===e.kind,'ENTITY_KIND');
    after.register(e,old?.id||e.id||e.kind+'~'+operation+'~'+serial++);
  }
}

// Send only the compact witness. Each receiver runs the normal transaction,
// computes the actual change set, and verifies it *before* committing. A
// client cannot name arbitrary byte ranges to patch or install a snapshot.
export function changes(doc:Doc,before:EditGraph,after:EditGraph,s:Selection):ChangeRecord{
  const scope:string[][]=[],effects:string[][]=[];
  let added=0,retired=0,changed=0,moved=0,checkCopy=false;
  const owners:string[][]=[],inputs:string[][]=[];
  function affected(kind:string,e:Entity){
    if(e.kind==='doc')return; // pool ordinals are local to the projection
    if(e.kind!=='p'||kind!=='=')checkCopy=true;
    owners.push([kind,e.id]);
    const prior=before.ids.get(e.id);
    if(prior)inputs.push([e.id,prior.parent?.id??'',prior.stamp]);
  }
  for(const e of after.nodes){
    const old=before.ids.get(e.id);
    if(!old){
      added++;affected('+',e);scope.push(['+',e.id,e.parent!.id,String(e.slot)]);
      effects.push([e.id,e.stamp]);continue;
    }
    if(e.parent?.id!==old.parent?.id||old.slot!==e.slot){
      moved++;affected('>',e);scope.push(['>',e.id,e.parent!.id,String(e.slot)]);
    }
    if(old.stamp!==e.stamp){
      changed++;affected('=',e);scope.push(['=',e.id]);effects.push([e.id,old.stamp,e.stamp]);
    }
  }
  for(const old of before.nodes)if(!after.ids.has(old.id)){
    retired++;affected('-',old);scope.push(['-',old.id]);effects.push([old.id,old.stamp]);
  }
  return {v:1,...selectionIds(before,s),within:s.focus.offset,
    ...('anchor' in s&&s.anchor?{anchorWithin:s.anchor.offset}:{}),
    added,retired,changed,moved,checkCopy,
    owners:doc.workspaceChangeDigest(JSON.stringify(owners.sort())),
    inputs:inputs.length?doc.workspaceChangeDigest(JSON.stringify(inputs.sort())):null,
    scope:doc.workspaceChangeDigest(JSON.stringify(scope)),effect:doc.workspaceChangeDigest(JSON.stringify(effects))};
}
