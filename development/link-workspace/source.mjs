// Isolated proof, one file per room. Never edit or repackage a source to pass admission.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {workerData} from 'node:worker_threads';
import {once} from 'node:events';
import {sha,wasmSha} from './workspace-integrity.mjs';
export {sha,wasmSha};
const srcPath='./'+readFileSync('runtime.path','utf8').trim()+'/src/';
const {loadWorkspaceCore,coreRuntimeSha256}=await import(srcPath+'core-runtime.js');
assert.equal(coreRuntimeSha256,wasmSha,'CORE_WASM');
if(workerData?.pooled&&workerData.corePort){
 const port=workerData.corePort;
 try{[workerData.core]=await once(port,'message')}finally{port.close()}
}
const core=await loadWorkspaceCore();
export const nativeCapacity=core.capacity;
export function open(bytes){
 // Directly shared bytes must pass participant intake. The only
 // owner-only exception also requires a storage proof and a separate,
 // independently checked participant projection before publication.
 let doc, ownerOnly=false;
 try { doc=core.open(bytes,false); }
 catch(e){
  if(String(e)!=='OPEN_UNSUPPORTED_CONTENT')throw e;
  doc=core.open(bytes,true);
  ownerOnly=true;
 }
 try{
  if(!!doc.workspaceAttachmentProof()!==ownerOnly)throw Error('OPEN_UNSUPPORTED_CONTENT');
  return doc;
 }catch(e){doc.free();throw e}
}
export function checkedExport(d){
 const out=d.exportHwpxWithReport();
 try{
  if(JSON.parse(out.contentLoss()).count!==0)throw Error('EXPORT_LOSS');
  const b=out.takeBytes();
  if(!b.length||b.length>64*1024*1024)throw Error('OPEN_RESOURCE_LIMIT');
  return b;
 }finally{out.free()}
}
export function ok(r){const j=JSON.parse(r);assert.equal(j.ok,true);return j}
const j=JSON.parse, hash=x=>sha(JSON.stringify(x));
const {Flow,info,fieldKey:keyOf,rich,change,row,read,cellTextGaps,fieldText,shapes,verifyRich,tableCells,cellAccess,pathFor}=await import(srcPath+'live-flow.js');
const {controlRequiresReadOnly}=await import(srcPath+'core-model-reads.js');
export {keyOf};
const {RhwpAdapter}=await import(srcPath+'adapter.js');
const {pictureCatalog,pictureCanvasPlacement,pictureEditOptions}=await import(srcPath+'pictures.js');
const {selectedClipboardObject}=await import(srcPath+'object-clipboard.js');
const {EditGraph}=await import(srcPath+'edit-entities.js');
const {memos,memoSelection,exactMemo}=await import(srcPath+'review-memo.js');
const {UnsupportedTableOwner}=await import(srcPath+'adapter-core.js');
const {verifyReopenedDocument}=await import(srcPath+'adapter-save.js');
// The owner browser's checks are mandatory here as well. Compare a freshly
// checked reopen against the exact graph before publishing or saving.
// verifyReopenedDocument owns only the detached document.
export function validateCopy(doc,fresh){
 let transferred=false;
 try {
   const current=new RhwpAdapter(doc),candidate=new RhwpAdapter(fresh);
   const check=verifyReopenedDocument(current,candidate);
   transferred=true;
   while(!check.next().done){}
 }catch(e){
   if(e instanceof UnsupportedTableOwner)throw Error('READ_ONLY');
   throw Error('ROUNDTRIP_DRIFT',{cause:e});
 }finally{if(!transferred)fresh.free()}
}
// A native review field retires plain splicing for the entire paragraph.
// Check the existing @memo target independently, without inventing a writable
// field, a different selection, or privileges for the surrounding text.
function hasReviewTarget(d){
 const a=new RhwpAdapter(d),notes=memos(a);
 const m=notes.find(x=>x.editable&&x.quote&&x.quote.length<=8192&&x.target.cellPath.length<=3);
 if(!m||notes.some(x=>x!==m&&x.id===m.id))return false;
 const range=memoSelection(a,m);
 for(const p of [range.anchor,range.focus]){
   if(p.kind==='cell'&&!cellAccess(d,p))return false;
   a.validate(p);
   a.assertEditable(p);
 }
 return exactMemo(a,range)?.id===m.id;
}
// An inline image can be the only editable object. Confirm the existing
// drawing command's owner, lock, media and anchor without authorizing text
// splices on the skipped paragraph or creating a synthetic flow.
function hasPictureTarget(d,controls){
 if(!controls.some(c=>c.list===0&&c.ctrlId==='gso'&&c.userDesc==='그림'&&!c.props?.Lock))return false;
 const display=j(d.referencedPictureDisplaySummary());
 if(display.unavailable!==0||display.sampled!==0)return false;
 const a=new RhwpAdapter(d);
 const row=pictureCatalog(a).find(({sec,para,control,props:p,locked})=>
   !locked&&!p.sizeProtect&&!p.hasCaption&&p.externalPath===undefined&&
   pictureEditOptions(p).description&&pictureCanvasPlacement(p).supported&&
   d.getParagraphLength(sec,para)<=2048&&['image/png','image/jpeg'].includes(d.getControlImageMime(sec,para,'[]',control)));
 if(!row)return false;
 const {sec,para,control}=row,focus={kind:'body',sec,para,offset:0};
 a.assertEditable(focus);
 const target=selectedClipboardObject(a,{kind:'object',focus,control});
 return target.kind==='picture'&&new EditGraph(d).object(sec,para,control)?.kind==='i';
}
export function discover(d,continued){
 const keys={},meta={},seed={},skipped={},counts={sections:d.getSectionCount(),pages:d.pageCount(),paragraphs:0,body:0,physical:0,merged:0,selectableCells:0,selectableMerged:0,empty:0,nested:0,mixed:0,multi:0};
 const seen=new Set(),grids=new Map(),gaps=cellTextGaps(d);
 function skip(reason){skipped[reason]=(skipped[reason]||0)+1}
 const status=j(d.getDocumentInfo()),controls=j(d.getControls());
 if(status.encrypted||status.hwpxUnreadableSection||status.hwpxHasTrackedChanges||controlRequiresReadOnly(controls))throw Error('READ_ONLY');
 const locked=new Set(controls.filter(x=>x.ctrlId==='tbl'&&x.props?.Lock).map(x=>x.para+'_'+x.controlIndex));
 function describe(k) {
   const a=info(d,k);
   if(!a)return skip('anchored');
   const text=fieldText(d,k),n=a.n;
   // A single plain cell paragraph may use the existing whole-cell budget.
   // Keep the lower body admission cost and every rich/anchor check.
   const limit=continued?.has(keyOf(k))?32768:k.kind==='cell'?8192:2048;
   if(text===undefined||n>limit||[...text].length!==n)return skip('complexText');
   const mix=new Set(shapes(d,k,n)).size>1;
   return {text,n,join:a.join,mix,role:a.meta.style_id};
 }
 function admit(k,lines,m={},count=true){
   const key=keyOf(k)+(k.fragment?'_p'+k.cellPara:'');
   if(keys[key])throw Error('DUPLICATE');
   const text=lines.map(l=>l.text).join('\n');
   keys[key]=k;seed[key]=text;meta[key]={...m,length:[...text].length,lines:lines.length};
   if(k.kind==='cell'){if(count){counts.selectableCells++; if(m.rs>1||m.cs>1)counts.selectableMerged++}}else counts.body+=lines.length;
   counts.empty+=lines.filter(l=>l.n===0).length;
   counts.mixed+=lines.filter(l=>l.mix).length;
   if(lines.length>1)counts.multi++;
 }
 for(let sec=0;sec<counts.sections;sec++){
   let group=[],first,total=0;
   const flush=()=>{if(group.length)admit(first,group);group=[];total=0};
   for(let para=0;para<d.getParagraphCount(sec);para++){
     counts.paragraphs++;
     const p={kind:'body',sec,para,offset:0},line=describe(p);
     // Explicit page/column boundaries, control hosts and style changes
     // delimit flows. Never collapse an original line across those anchors.
     if(!line){flush();continue}
     if(!line.join||total+line.n+1>8192||group.length>=128||
        (group.length&&line.role!==group[0].role))flush();
     if(!group.length)first=p;
     group.push(line);total+=line.n+1;
   }
   flush();
 }
 for(const {list:a,p} of tableCells(d)){
   if(p.ancestors)counts.nested++;
   counts.physical++;
   const {row:r,col:c,rowSpan:rs,colSpan:cs}=a;
   if(rs>1||cs>1)counts.merged++;
   const key=keyOf({...p,cell:0});
   if(!grids.has(key))grids.set(key,j(p.ancestors?d.getTableDimensionsByPath(p.sec,p.para,pathFor(p)):
     d.getTableDimensions(p.sec,p.para,p.control)));
   const g=grids.get(key);
   assert(r>=0&&c>=0&&rs>0&&cs>0&&r+rs<=g.rowCount&&c+cs<=g.colCount&&a.cellCount===g.cellCount);
   for(let y=r;y<r+rs;y++)for(let x=c;x<c+cs;x++){
     const xy=key+'.'+y+'.'+x;assert(!seen.has(xy),'DUPLICATE_GRID_OWNER');seen.add(xy);
   }
   if(a.paraCount<1||a.paraCount>256){skip('capacity');continue}
   if(locked.has(p.para+'_'+(p.ancestors?.[0].controlIndex??p.control))||!cellAccess(d,p)){skip('restricted');continue}
   const lines=Array.from({length:a.paraCount},(_,i)=>describe(row(p,i)));
   if(lines.reduce((s,v)=>s+(v?.n??0)+1,-1)>(continued?.has(keyOf(p))?32768:8192)){skip('capacity');continue}
   const meta={r:r+1,c:c+1,rs,cs};
   if(!lines.some((v,i)=>!v||(i&&!v.join))){admit(p,lines,meta);continue}
   let added=false;
   for(const {first,count} of gaps(p,a.paraCount)){
     const parts=lines.slice(first,first+count);
     if(parts.some((v,i)=>!v||(i&&!v.join)))continue;
     admit({...row(p,first),fragment:true},parts,meta,!added);added=true;
   }
   skip('cellAnchor');
 }
 counts.tables=grids.size;
 if(!Object.keys(keys).length&&!hasReviewTarget(d)&&!hasPictureTarget(d,controls))throw Error('NO_SAFE_TARGET');
 return {keys,meta,counts,skipped,seed};
}
export function inspectFile(bytes,continuation){
// Only the server's verified checkpoint positions may keep the active edit
// budget. User uploads and ordinary document checks never carry this set.
const continued=continuation instanceof Set?continuation:undefined;
const fileSha=sha(bytes);
const source=open(bytes);
const macroProof=source.macroPreservationProof();
try{
const {keys,meta,counts,skipped,seed}=discover(source,continued),styles=rich(source,keys,seed);
const initialMap=new Flow(keys,seed);
const texts=(d,index=initialMap)=>index.texts(d);
function tables(lists,index){
 const owners=new Map();
 for(const t of lists)if(t.isCell&&t.hostListId===0){
   const key=t.sectionIndex+'.'+index.base(t.sectionIndex,t.hostPara);
   if(!owners.has(key))owners.set(key,new Set());
   owners.get(key).add(t.controlIndex);
 }
 return new Map([...owners].map(([k,v])=>[k,[...v].sort((a,b)=>a-b)]));
}
const originalIdentities=tables(j(source.getCursorModel()).lists,initialMap);
// A plain body flow can span many paragraphs. For the OTHER paragraphs
// of a single-row insertion, prove both physical edges of every run in
// one native, unrounded page projection. Never infer a position from a
// neighbouring row, a cell, or an empty, wrapped or incomplete line.
function bodyEdges(d,p,rows,edited){
 if(edited===undefined||rows.length<3||d.pageCount()!==1||d.getSectionCount()!==1)return;
 const page=j(d.getPageRenderTree(0,true));
 const inside=(b,outer)=>b&&[b.x,b.y,b.w,b.h].every(Number.isFinite)&&
   b.w>0&&b.h>0&&b.x>=outer.x&&b.y>=outer.y&&b.x+b.w<=outer.x+outer.w&&b.y+b.h<=outer.y+outer.h;
 if(page.type!=='Page'||page.bbox?.x!==0||page.bbox.y!==0||!inside(page.bbox,page.bbox))return;
 const bodies=page.children?.filter(c=>c.type==='Body');
 if(bodies?.length!==1||!inside(bodies[0].bbox,page.bbox))return;
 const columns=bodies[0].children;
 if(columns?.length!==1||columns[0].type!=='Column'||!inside(columns[0].bbox,bodies[0].bbox))return;
 const seen=new Set(),verified=new Set();
 for(const line of columns[0].children??[]){
  if(line.type!=='TextLine'||!Number.isSafeInteger(line.pi))continue;
  const i=line.pi-p.para;
  if(i===edited||!rows[i]||/[\u0000-\u001f\u2028\u2029]/u.test(rows[i]))continue;
  if(seen.has(i)){verified.delete(i);continue}
  seen.add(i);
  if(!inside(line.bbox,columns[0].bbox))continue;
  let offset=0,text='',right=line.bbox.x;
  if(line.children?.every(run=>{
   if(run.type!=='TextRun'||run.secIdx!==p.sec||run.pi!==line.pi||run.charStart!==offset||
      typeof run.text!=='string'||!run.text||!inside(run.bbox,line.bbox)||run.bbox.x<right)return false;
   offset+=[...run.text].length;text+=run.text;right=run.bbox.x+run.bbox.w;
   return text.length<=rows[i].length;
  })&&text===rows[i])verified.add(i);
 }
 return verified;
}
// Measure every affected line at the time of editing. Thousands of
// unaffected cells never need individual geometry queries during import.
function fit(d,p,rows,beforeInput=false,edited,edges){
 try{
  let pageCount;
  let measured;
  try{measured=bodyEdges(d,p,rows,edited)}
  catch(e){
   // An unavailable optional projection requires the original caret checks.
   if(e instanceof WebAssembly.RuntimeError)throw e;
  }
  for(let i=0;i<rows.length;i++){
   if(measured?.has(i))continue;
   const n=[...rows[i]].length;
   for(const offset of n?[0,n]:[0]){
    const r=j(p.ancestors?d.getCursorRectByPath(p.sec,p.para,pathFor(row(p,i)),offset):
      p.kind==='cell'?d.getCursorRectInCell(p.sec,p.para,p.control,p.cell,p.cellPara+i,offset):
      d.getCursorRect(p.sec,p.para+i,offset));
    // The empty-paragraph caret can be clipped to the row even though
    // there are no glyphs to lose. Verify the empty caret before typing and for an unchanged empty
    // cell. The resulting content and the saved copy must pass strict fit.
    const b=r.cellBounds;
    const emptyCaret=beforeInput&&p.kind==='cell'&&rows.length===1&&!n&&b&&b.w>0&&b.h>0&&
      r.x>=b.x&&r.x<=b.x+b.w&&r.y>=b.y&&r.y+r.height<=b.y+b.h;
    if(r.cellOverflowed&&!emptyCaret){
      if(!edges)throw Error('CELL_FIT');
      edges.push({i,offset,rect:r});
    }
    if((p.kind==='cell'&&!b)||!(r.x>=0&&r.y>=0&&r.height>0&&r.pageIndex>=0&&r.pageIndex<(pageCount??=d.pageCount())))
      throw Error('CELL_FIT');
   }
  }
 }catch{throw Error('CELL_FIT')}
}
// Reconciliation refreshes the styles of *all* surviving cells after a
// structural command. A previously clipped sibling is not evidence that the
// resize clipped it. Only prove unchanged, plain, nested cells. Materialize
// native page trees one at a time, and only on a failed fit check.
const admittedFit=new Map();
function fitProofs(d,items){
 const slots=new Map(tableCells(d).map(({p,list})=>[keyOf(p),list]));
 const proofs=new Map();
 let number,page;
 for(const [k,edges] of items){
   const p=keys[k],first=edges[0].rect;
   if(number!==first.pageIndex){
     number=first.pageIndex;
     page=j(d.getPageRenderTree(number,true));
   }
   // Match every owner down from the body column, not a run of the same
   // text elsewhere in a repeated table. Ambiguous projections fail closed.
   let nodes=page.children.filter(n=>n.type==='Body').flatMap(n=>n.children.filter(c=>c.type==='Column'));
   const path=j(pathFor(p)),parents=[page];
   let cell;
   for(const [i,a] of path.entries()){
     const slot=slots.get(keyOf({...p,ancestors:path.slice(0,i),control:a.controlIndex,cell:a.cellIndex}));
     const tables=nodes.flatMap(n=>n.children??[]).filter(t=>t.type==='Table'&&t.ci===a.controlIndex&&t.pi===(i?path[i-1].cellParaIndex:p.para));
     const cells=tables.flatMap(t=>t.children??[]).filter(c=>c.type==='Cell'&&c.row===slot.row&&c.col===slot.col);
     if(cells.length!==1)throw Error('CELL_FIT');
     if(cell)parents.push(cell);
     cell=cells[0];nodes=[cell];
   }
   const box=cell.bbox,inside=(b,p)=>b.x>=p.x&&b.y>=p.y&&b.x+b.w<=p.x+p.w&&b.y+b.h<=p.y+p.h;
   if(!parents.every(n=>inside(box,n.bbox)))throw Error('CELL_FIT');
   // Use the engine's native HWP units relative to the cell, so moving the
   // entire sibling without changing a line does not change its proof.
   const relative=b=>{
     if(![b.x,b.y,b.w,b.h].every(Number.isFinite)||!(b.w>0&&b.h>0))throw Error('CELL_FIT');
     return [b.x-box.x,b.y-box.y,b.w,b.h].map(v=>Math.round(v*75));
   };
   const rows=seed[k].split('\n').map(()=>''),lines=[];
   for(const line of cell.children){
     if(line.type!=='TextLine'||!Number.isInteger(line.pi)||rows[line.pi]===undefined)throw Error('CELL_FIT');
     const runs=[];
     for(const run of line.children){
       if(run.type!=='TextRun'||run.pi!==line.pi||typeof run.text!=='string'||!parents.every(n=>inside(run.bbox,n.bbox)))throw Error('CELL_FIT');
       rows[line.pi]+=run.text;runs.push([run.text,relative(run.bbox)]);
     }
     lines.push([line.pi,relative(line.bbox),runs]);
   }
   if(rows.join('\n')!==seed[k])throw Error('CELL_FIT');
   const ends=edges.map(({i,offset,rect:r})=>{
     if(r.pageIndex!==number||!['x','y','w','h'].every(a=>Number(box[a].toFixed(1))===r.cellBounds[a]))throw Error('CELL_FIT');
     return [i,offset,r.height];
   });
   const props=j(d.getCellOwnPropertiesByPath(p.sec,p.para,pathFor(p)));
   proofs.set(k,hash([number,relative(box),props,rich(d,{[k]:p},seed)[k],lines,ends]));
 }
 return proofs;
}
function checkInherited(d,items){
 try{
   const missing=new Map();
   for(const [k] of items)if(!admittedFit.has(k))missing.set(k,[]);
   if(missing.size){
     const base=open(bytes);
     try{
       for(const [k,edges] of missing){
         fit(base,keys[k],seed[k].split('\n'),false,undefined,edges);
         if(!edges.length)throw Error('CELL_FIT');
       }
       for(const [k,proof] of fitProofs(base,missing))admittedFit.set(k,proof);
     }finally{base.free()}
   }
   for(const [k,proof] of fitProofs(d,items))if(proof!==admittedFit.get(k))throw Error('CELL_FIT');
 }catch{throw Error('CELL_FIT')}
}
// Each approved table generation has a different physical grid. Pin its
// control order before export, including hosts moved by previous line breaks.
const references=new WeakMap([[keys,originalIdentities]]);
function checkedContent(...args){
 const steps=contentChecks(...args);
 let state;do{state=steps.next()}while(!state.done);
 return state.value;
}
// A detached recovery projection can pause between fields. Interactive
// edits and explicit saves consume these exact checks synchronously.
function* contentChecks(d,checkEdits=false,index=initialMap,model){
 // Bind all room replays and server exports to the original opaque parts.
 assert.equal(d.macroPreservationProof(),macroProof,'ROUNDTRIP_DRIFT');
 const lists=j(d.getCursorModel()).lists,local=tables(lists,index);
 if(!references.has(index.keys))references.set(index.keys,local);
 const identities=references.get(index.keys);
 assert.equal(local.size,identities.size,'ROUNDTRIP_DRIFT');
 for(const [k,v] of local)assert.equal(identities.get(k)?.length,v.length,'ROUNDTRIP_DRIFT');
 function first(s,p,c){
   const owner=s+'.'+index.base(s,p);
   const idx=local.get(owner)?.indexOf(c);
   if(idx===undefined||idx<0)throw Error('ROUNDTRIP_DRIFT');
   return identities.get(owner)[idx];
 }
 const out={},grid=[],other=[],para=[],sec=d.getSectionCount(),actual=new Map();
 const hostEdits=model?.hostEdits;
 let checkedHosts=0;
 for(let s=0;s<sec;s++){
   const count=d.getParagraphCount(s);
   para.push(index.base(s,count));
   for(let p=0;p<count;p++){
     const pos={kind:'body',sec:s,para:p,offset:0},k=index.name(pos);
     if(k){
       if(index.index(k,pos)!==0)continue;
       actual.set(k,pos);
     }else{
       const key='b'+s+'_'+index.base(s,p),expected=hostEdits?.get(key),text=read(d,pos);
       if(expected){
         assert.equal(text,expected.current,'ROUNDTRIP_DRIFT');
         checkedHosts++;
       }
       // Reconstruct the original stream so every unedited paragraph
       // still participates in the same admission-time digest.
       other.push([key,expected?.initial??text]);
     }
   }
 }
 for(const {list:a,p} of tableCells(d)){
   const {row:r,col:l,rowSpan,colSpan,paraCount}=a;
   const root=p.ancestors?.[0]?.controlIndex??p.control;
   const member=first(p.sec,p.para,root);
   const canonical=p.ancestors?{...p,ancestors:p.ancestors.map((v,i)=>i?v:{...v,controlIndex:member})}:{...p,control:member};
   const name=index.name(canonical),field=name&&index.byName.get(name);
   if(field&&!field.fragment){
    assert.equal(field.starts.length,paraCount,'ROUNDTRIP_DRIFT');
    actual.set(name,p);
   }else{
    const content=[];
    for(let i=0;i<paraCount;i++){
      const pos=row(canonical,i),key=index.name(pos);
      if(!key){content.push(read(d,row(p,i)));continue}
      const item=index.byName.get(key);
      assert(item?.fragment&&item.position.cellPara===i&&i+item.initial<=paraCount,'ROUNDTRIP_DRIFT');
      actual.set(key,row(p,i));content.push({key,lines:item.initial});i+=item.initial-1;
    }
    other.push([p.sec,index.base(p.sec,p.para),pathFor(canonical),content]);
   }
   grid.push([p.sec,index.base(p.sec,p.para),pathFor(canonical),r,l,rowSpan,colSpan,field&&!field.fragment?field.initial:paraCount]);
 }
 assert.equal(checkedHosts,hostEdits?.size??0,'ROUNDTRIP_DRIFT');
 let inherited;
 assert.equal(actual.size,index.byName.size,'ROUNDTRIP_DRIFT');
 for(const [k,f] of index.byName){
   const p=actual.get(k);assert(p,'ROUNDTRIP_DRIFT');
   const rows=f.starts.map((_,i)=>fieldText(d,row(p,i)));
   if(rows.includes(undefined))throw Error('UNSAFE_RANGE');
   out[k]=rows.join('\n');
   if(checkEdits&&(k.includes('~')||model?.restyled.has(k)||out[k]!==index.seed[k]||model?.fields.get(k)?.some(a=>a.owner))){
     // New fields, changed text, and direct input always keep strict fit.
     const edges=p.ancestors?.length&&!f.fragment&&k===keyOf(p)&&out[k]&&out[k]===seed[k]&&
       model?.restyled.has(k)&&!model.fields.get(k).some(a=>a.owner||a.cuts.length)?[]:undefined;
     fit(d,p,rows,!out[k]&&!index.seed[k],undefined,edges);
     if(edges?.length)(inherited??=new Map()).set(k,edges);
     if(model)verifyRich(d,p,model.visible(k));
     yield;
   }
 }
 if(inherited){
   // Reconciliation also refreshes cells when a style is created, applied
   // or renumbered. Only an exact proof against the admitted document can
   // exempt a pre-existing edge; any changed run, owner or glyph still fails.
   let rechecked=false;
   for(const [id,op] of model.commands){
     if(!model.inactive.has(id)&&['resize','style','style-manage'].includes(op.command?.type)){
       rechecked=true;break;
     }
   }
   if(!rechecked)throw Error('CELL_FIT');
   checkInherited(d,inherited);
 }
 return {...(inherited?{inherited:new Set(inherited.keys())}:{}),texts:out,grid:hash(grid),remaining:hash(other),pages:d.pageCount(),sec,para};
}
const initial=checkedContent(source);
const attachment=source.workspaceAttachmentProof();
// Participant data exists only after owner admission. An attachment is
// never transmitted through the invitation or a participant's export.
let memberBytes;
if(attachment){
 const b=core.guest(bytes);
 const guest=core.open(b,false);
 try{
  assert(b.length>0&&b.length<=64*1024*1024&&sha(b)!==fileSha,'ROUNDTRIP_DRIFT');
  assert(guest.workspaceAttachmentProof()&&guest.workspaceAttachmentProof()!==attachment,'ROUNDTRIP_DRIFT');
  assert.deepEqual(checkedContent(guest),initial,'ROUNDTRIP_DRIFT');
  assert.deepEqual(discover(guest,continued).keys,keys,'ROUNDTRIP_DRIFT');
  assert.deepEqual(rich(guest,keys,seed),styles,'ROUNDTRIP_DRIFT');
 }finally{guest.free()}
 memberBytes=b;
}
assert.deepEqual(seed,initial.texts,'ROUNDTRIP_DRIFT');
const control=checkedExport(source);
const pristine=open(control);
let roundtrip;
try{assert.equal(pristine.workspaceAttachmentProof(),attachment,"ROUNDTRIP_DRIFT");roundtrip=checkedContent(pristine)}catch(e){pristine.free();throw e}
validateCopy(source,pristine);
// A short cell edit checks both edges before and after the splice. On
// the server the pinned Core can look up both native carets in the same
// complete tree in paragraph-mark mode. Scope it to ONE read-only fit:
// entering and leaving that mode invalidate the tree. Never reuse it
// across a mutation, roll-back, snapshot, save or another document.
function editFit(d,p,rows,beforeInput,edited){
 if(p.kind!=='cell'||p.ancestors||!rows.some(s=>s.length)||d.pageCount()!==1||
    d.getShowParagraphMarks())return fit(d,p,rows,beforeInput,edited);
 let warmed=false;
 d.setShowParagraphMarks(true);
 try{
  // This narrow Core reader borrows the cached page without cloning the
  // tree or serializing all text. No image bytes or keys leave this call.
  // The actual checks still use getCursorRectInCell, including overflow,
  // the native fallback for missing runs, and both physical endpoints.
  try{d.getPageSourceImageKeys(0);warmed=true}catch(error){
   if(error instanceof WebAssembly.RuntimeError)throw error;
  }
  if(warmed)return fit(d,p,rows,beforeInput,edited);
 }finally{d.setShowParagraphMarks(false)}
 return fit(d,p,rows,beforeInput,edited);
}
function edit(d,target,ps,index=initialMap,before,after,previousFit){
 const k=index.byName.get(target)?.position;assert.ok(k);
 if(before&&after){
   if(!ps.length)return;
   const edited=k.kind==='body'&&ps.length===1&&ps[0].from===ps[0].to&&
     !/[\r\n\u2028\u2029]/u.test(ps[0].put)?index.point(target,ps[0].from).para-k.para:undefined;
   // Only the engine can supply the immediately preceding strict post-check.
   // A new field address or document always requires a new pre-check.
   if(previousFit?.doc!==d||previousFit.target!==target||previousFit.position!==k||
      previousFit.edited!==undefined&&previousFit.edited!==edited)
     editFit(d,k,index.text(d,target).split('\n'),true,edited);
   change(d,index,target,before,after,ps);
   editFit(d,k,after.map(a=>a.value).join('').split('\n'),false,edited);
   return {doc:d,target,position:k,edited};
 }
 // Native one-line reference used by the independent legacy replay checker.
 const args=[k.sec,k.para,k.control,k.cell,k.cellPara];
 const nested=k.ancestors&&pathFor(k);
 for(const {from,to,put} of ps){
  if(to>from)ok(k.kind==='body'?d.deleteBodyBlock(k.sec,k.para,from,k.para,to):nested?d.deleteRangeInCellByPath(k.sec,k.para,nested,k.cellPara,from,k.cellPara,to):d.deleteRangeInCell(...args,from,k.cellPara,to));
  if(put)ok(k.kind==='body'?d.insertText(k.sec,k.para,from,put):nested?d.insertTextInCellByPath(k.sec,k.para,nested,from,put):d.insertTextInCell(...args,from,put));
 }
 fit(d,k,[read(d,k)]);
}
assert.equal(hash(initial),hash(roundtrip),'ROUNDTRIP_DRIFT');
return {bytes,fileSha,memberBytes,attachment,keys,meta,counts,skipped,texts,seed,styles,initial,checkedContent,contentChecks,control,roundtrip,edit};
}finally{source.free()}
}
