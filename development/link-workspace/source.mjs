// Isolated proof, one file per room. Never edit or repackage a source to pass admission.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sha,wasmSha} from './workspace-integrity.mjs';
export {sha,wasmSha};
const srcPath='./'+readFileSync('runtime.path','utf8').trim()+'/src/';
const {loadWorkspaceCore,coreRuntimeSha256}=await import(srcPath+'core-runtime.js');
assert.equal(coreRuntimeSha256,wasmSha,'CORE_WASM');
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
export function discover(d){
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
   if(text===undefined||n>(k.kind==='cell'?8192:2048)||[...text].length!==n)return skip('complexText');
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
   if(lines.reduce((s,v)=>s+(v?.n??0)+1,-1)>8192){skip('capacity');continue}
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
 if(!Object.keys(keys).length)throw Error('NO_SAFE_TARGET');
 return {keys,meta,counts,skipped,seed};
}
export function inspectFile(bytes){
const fileSha=sha(bytes);
const source=open(bytes);
const macroProof=source.macroPreservationProof();
try{
const {keys,meta,counts,skipped,seed}=discover(source),styles=rich(source,keys,seed);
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
// Measure every affected line at the time of editing. Thousands of
// unaffected cells never need individual geometry queries during import.
function fit(d,p,rows,beforeInput=false){
 try{
  let pageCount;
  for(let i=0;i<rows.length;i++){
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
    if((p.kind==='cell'&&!b)||(r.cellOverflowed&&!emptyCaret)||!(r.x>=0&&r.y>=0&&r.height>0&&r.pageIndex>=0&&r.pageIndex<(pageCount??=d.pageCount())))
      throw Error('CELL_FIT');
   }
  }
 }catch{throw Error('CELL_FIT')}
}
// Each approved table generation has a different physical grid. Pin its
// control order before export, including hosts moved by previous line breaks.
const references=new WeakMap([[keys,originalIdentities]]);
function checkedContent(d,checkEdits=false,index=initialMap,model){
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
 assert.equal(actual.size,index.byName.size,'ROUNDTRIP_DRIFT');
 for(const [k,f] of index.byName){
   const p=actual.get(k);assert(p,'ROUNDTRIP_DRIFT');
   const rows=f.starts.map((_,i)=>fieldText(d,row(p,i)));
   if(rows.includes(undefined))throw Error('UNSAFE_RANGE');
   out[k]=rows.join('\n');
   if(checkEdits&&(k.includes('~')||model?.restyled.has(k)||out[k]!==index.seed[k]||model?.fields.get(k)?.some(a=>a.owner))){
     fit(d,p,rows,!out[k]&&!index.seed[k]);
     if(model)verifyRich(d,p,model.visible(k));
   }
 }
 return {texts:out,grid:hash(grid),remaining:hash(other),pages:d.pageCount(),sec,para};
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
  assert.deepEqual(discover(guest).keys,keys,'ROUNDTRIP_DRIFT');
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
function edit(d,target,ps,index=initialMap,before,after,previousFit){
 const k=index.byName.get(target)?.position;assert.ok(k);
 if(before&&after){
   if(!ps.length)return;
   // Only the engine can supply the immediately preceding strict post-check.
   // A new field address or document always requires a new pre-check.
   if(previousFit?.doc!==d||previousFit.target!==target||previousFit.position!==k)
     fit(d,k,index.text(d,target).split('\n'),true);
   change(d,index,target,before,after,ps);
   fit(d,k,after.map(a=>a.value).join('').split('\n'));
   return {doc:d,target,position:k};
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
return {bytes,fileSha,memberBytes,attachment,keys,meta,counts,skipped,texts,seed,styles,initial,checkedContent,control,roundtrip,edit};
}finally{source.free()}
}
