import {portableStyle,bindStyle} from './live-styles.js';
import {portablePaste,bindPaste,validPaste,portableFormat,bindFormat} from './command-clipboard.js';
import type {TransferIntent} from './command-transfer.js';
import {cellAccess,type Flow} from './live-flow.js';
// Address the logical drawing, never a catalogue slot. Find its current
// physical owner and check its authored state again on every replica.
import {samePosition, type Selection} from './model.js';
import type {LiveCommand as Command} from './live-model.js';
import type {RhwpAdapter} from './adapter.js';
import {bodyClipboardObjects,selectedCutObject} from './object-clipboard.js';
import {pictureFile,selectedPicture} from './pictures.js';
import {textboxView} from './textbox-edit.js';
import {maxEncoded} from './command-payload.js';
import {MAX_CLIPBOARD_BYTES,encodeClipboardBytes} from './clipboard-envelope.js';
import type {EditGraph,Entity} from './edit-entities.js';
import {must,type EditorAction} from './live-model.js';

const invalid='INVALID_OBJECT';
const whole=(n:number)=>Number.isSafeInteger(n)&&n>=0;
const plain=(v:object)=>!!v&&Object.getPrototypeOf(v)===Object.prototype;
const only=(v:object,names:string)=>plain(v)&&Object.keys(v).every(k=>names.split(' ').includes(k));
export const drawingTarget='@drawing';
export type DrawingAddress={items:{id:string,kind:string,page:number,stamp:string}[],
  text?:{paragraph:number,anchor:number,offset:number}};

// The native path, text anchor and access checks come from each replica.
// Bind a submitted command to the picture and its containing cells/tables.
// A shifted body paragraph alone does not invalidate a surviving picture.
function cellDrawing(a:RhwpAdapter,e:Entity|undefined,local?:Extract<Selection,{kind:'object'}>){
  const p=e?.parent?.position;
  must(e?.kind==='i'&&p?.kind==='cell'&&!p.textbox,'STALE_TARGET');
  must(cellAccess(a.doc,p),'PROTECTED_CELL');
  a.assertEditable(p);
  const row=selectedPicture(a,{kind:'object',focus:p,control:e.slot});
  must(row.cellPath&&'focus' in row&&(!local||samePosition(row.focus,local.focus)),'STALE_TARGET');
  const selection={kind:'object' as const,focus:row.focus,control:e.slot};
  const chain=[];
  for(let node:Entity|undefined=e;node&&node.position?.kind!=='body';node=node.parent)
    chain.push([node.id,node.stamp]);
  const stamp=a.doc.workspaceChangeDigest(JSON.stringify(chain));
  return {selection,item:{id:e.id,kind:'cell-picture',page:0,stamp}};
}
export function drawingAddress(a:RhwpAdapter,g:EditGraph,s:Selection):DrawingAddress|undefined{
  if((s.kind==='caret'||s.kind==='text')&&s.focus.kind==='cell'&&s.focus.textbox){
    const {sec,para,control,cellPara,offset}=s.focus;
    const anchor=s.kind==='text'?s.anchor:s.focus;
    must(anchor.kind==='cell'&&anchor.textbox&&anchor.sec===sec&&anchor.para===para&&
      anchor.control===control&&anchor.cellPara===cellPara,invalid);
    const address=drawingAddress(a,g,{kind:'object',control,focus:{kind:'body',sec,para,offset:0}})!;
    return {...address,text:{paragraph:cellPara,anchor:anchor.offset,offset}};
  }
  if(s.kind!=='object'&&s.kind!=='objects')return;
  if(s.kind==='object'&&s.focus.kind==='cell'){
    must(!s.textbox,invalid);
    const {item}=cellDrawing(a,g.objectAt(s.focus,s.control),s);
    return {items:[item]};
  }
  const all=bodyClipboardObjects(a);
  const points=s.kind==='object'?[{...s.focus,control:s.control,page:0}]:s.members;
  must(s.focus.kind==='body',invalid);
  const items=points.map(p=>{
    const index=all.findIndex(r=>r.sec===p.sec&&r.para===p.para&&r.control===p.control);
    must(index>=0&&!all[index].locked,invalid);
    const e=g.object(p.sec,p.para,p.control);
    must(e,invalid);
    return {id:e.id,kind:all[index].kind,page:p.page,stamp:e.stamp};
  });
  const box=s.kind==='object'?s.textbox:undefined;
  return {items,...(box?{text:{paragraph:box.target.path[0].cellParaIndex,
    anchor:box.anchor,offset:box.offset}}:{})};
}
export function drawingSelection(a:RhwpAdapter,g:EditGraph,op:EditorAction):Selection{
  must(op.target===drawingTarget&&op.offset===0&&op.drawing&&
    (op.kind!=='objects'||op.command.type==='object-group'),invalid);
  const selection=resolveDrawing(a,g,op.kind,op.drawing);
  if(selection.kind==='object'&&selection.focus.kind==='cell'){
    const c=op.command;
    must(c.type==='cut-object'||c.type==='delete'||c.type==='picture'&&
      ['properties','replace','delete'].includes(c.change.action),invalid);
  }
  return selection;
}
// A remote operation may move a picture, its containing paragraph, or the
// whole selection. Resolve the same IDs locally. Only a passive selection
// can follow changed geometry; a submitted command must match its stamp.
export function followDrawing(a:RhwpAdapter,g:EditGraph,kind:Selection['kind'],address:DrawingAddress){
  try{return resolveDrawing(a,g,kind,address,true)}catch{return undefined}
}
function resolveDrawing(a:RhwpAdapter,g:EditGraph,kind:Selection['kind'],v:DrawingAddress,passive=false):Selection{
  must(only(v,'items text')&&
    Array.isArray(v.items)&&v.items.length>0&&v.items.length<=128,'STALE_TARGET');
  const item=v.items[0];
  if(item?.kind==='cell-picture'){
    must(kind==='object'&&v.items.length===1&&!v.text&&
      only(item,'id kind page stamp')&&item.page===0,invalid);
    const resolved=cellDrawing(a,g.ids.get(item.id));
    must(passive||resolved.item.stamp===item.stamp,'STALE_TARGET');
    return resolved.selection;
  }
  const all=bodyClipboardObjects(a),seen=new Set<string>();
  const members=v.items.map(item=>{
    const {id,kind,page,stamp}=item;
    const e=g.ids.get(id),p=e?.parent?.position;
    must(only(item,'id kind page stamp')&&e&&p?.kind==='body'&&!seen.has(id)&&whole(page)&&page<a.doc.pageCount()&&
      (passive&&!v.text||e.stamp===stamp),'STALE_TARGET');
    seen.add(id);
    const row=all.find(r=>r.sec===p.sec&&r.para===p.para&&r.control===e.slot);
    must(row&&!row.locked&&row.kind===kind,'STALE_TARGET');
    const {sec,para,control}=row;
    return {sec,para,control,page};
  });
  const {sec,para,control}=members[0];
  const focus={kind:'body' as const,sec,para,offset:all.find(r=>r.sec===sec&&r.para===para&&r.control===control)!.anchor};
  if(kind==='objects'){
    must(members.length>1&&!v.text,invalid);
    return {kind:'objects',members,focus};
  }
  must(members.length===1&&(kind==='object'||v.text&&(kind==='caret'||kind==='text')),invalid);
  const s:Selection={kind:'object',control,focus};
  if(v.text){
    const {paragraph,offset,anchor}=v.text;
    must(only(v.text,'paragraph anchor offset')&&whole(paragraph)&&whole(offset)&&whole(anchor),invalid);
    const {marker}=textboxView(a,s,paragraph);
    must(offset<=marker.target.charLength&&anchor<=marker.target.charLength,invalid);
    if(kind==='caret'||kind==='text'){
      const point={kind:'cell' as const,sec,para,control,cell:0,cellPara:paragraph,offset,textbox:true as const};
      if(kind==='text')return {kind:'text',anchor:{...point,offset:anchor},focus:point};
      must(offset===anchor,invalid);
      return {kind:'caret',focus:point};
    }
    s.textbox={...marker,offset,anchor};
  }
  return s;
}
export function packCommand(c:Command,a:RhwpAdapter,graph:()=>EditGraph,flow:Flow):TransferIntent{
  if(c.type==='picture'&&'file' in c.change){
    pictureFile(c.change.file);
    if(c.change.file.bytes.length>MAX_CLIPBOARD_BYTES)throw Error('공동편집에서는 8 MiB 이하의 그림을 넣을 수 있습니다.');
    const {bytes,extension,naturalHeight,naturalWidth}=c.change.file;
    return {...c,change:{...c.change,file:{extension,naturalWidth,naturalHeight,bytes:encodeClipboardBytes(bytes)}}} as unknown as TransferIntent;
  }
  if(c.type==='replace-matches'){
    const g=graph(),matches:{owner:string;offsets:number[]}[]=[];
    for(const {start,end} of c.matches){
      const owner=g.paragraph(start)?.id;
      must(owner&&samePosition({...start,offset:end.offset},end),'STALE_TARGET');
      if(matches.at(-1)?.owner!==owner)matches.push({owner,offsets:[]});
      matches.at(-1)!.offsets.push(start.offset,end.offset);
    }
    return {...c,matches};
  }
  if(c.type==='cut-object')return {type:'cut-object'};
  if(c.type==='shape-size'){
    const {target,...change}=c.change;
    return {type:'shape-size',change};
  }
  if(c.type==='style'||c.type==='style-manage')return portableStyle(a,c);
  if(c.type==='paste')return portablePaste(c);
  if(c.type==='format-copy')return portableFormat(a,c.sample,graph(),flow);
  return c;
}
export function unpackCommand(a:RhwpAdapter,c:TransferIntent,s:Selection,graph:EditGraph,flow:Flow):Command{
  if(c.type==='replace-matches')return {...c,matches:bindMatches(c,graph,flow)};
  if(c.type==='style'||c.type==='style-manage')return bindStyle(a,c);
  if(c.type==='paste')return bindPaste(c);
  if(c.type==='format-copy')return bindFormat(a,c,graph,flow);
  if(c.type==='picture'&&'file' in c.change){
    const encoded:unknown=c.change.file.bytes;
    must(typeof encoded==='string'&&encoded.length<=maxEncoded,invalid);
    const raw=atob(encoded);must(raw.length<=MAX_CLIPBOARD_BYTES,invalid);
    const bytes=new Uint8Array(raw.length);
    for(let n=0;n<raw.length;n++)bytes[n]=raw.charCodeAt(n);
    const file={...c.change.file,bytes};pictureFile(file);
    return {...c,change:{...c.change,file}};
  }
  if(c.type==='cut-object')return {...c,source:selectedCutObject(a,s)};
  if(c.type==='shape-size'){
    must(s.kind==='object',invalid);
    const {sec,para}=s.focus,control=s.control;
    const {instanceId,scInstId}=a.readModel('getShapeProperties',sec,para,control);
    return {...c,change:{...c.change,target:{sec,para,control,instanceId,scInstId}}};
  }
  return c;
}
// Keep search scopes tied to actual paragraph identities. A shifted offset,
// retired paragraph, locked cell or partial grapheme must never redirect a hit.
export function bindMatches(c:Extract<TransferIntent,{type:'replace-matches'}>,graph:EditGraph,flow:Flow){
  return c.matches.flatMap(({owner,offsets})=>{
    const e=graph.ids.get(owner),p=e?.position;
    must(e?.kind==='p'&&p&&flow.name(p)&&offsets.length>0&&offsets.length%2===0,'STALE_TARGET');
    const matches=[];
    for(let i=0;i<offsets.length;i+=2){
      const l=offsets[i],r=offsets[i+1];
      must(whole(l)&&whole(r)&&l<r,'STALE_TARGET');
      matches.push({start:{...p,offset:l},end:{...p,offset:r}});
    }
    return matches;
  });
}

// Additional resource/authority checks only. Closed command shapes come
// from the ordinary editor's types, including all of the simple variants.
export function validPayload(c:TransferIntent){
  switch(c.type){
    case 'move-grip':return whole(c.sourcePage)&&(c.inline==='cell'?whole(c.to.offset)&&
      [c.dx,c.dy].every(n=>Math.abs(n)<=1000000):c.inline?whole(c.to.offset):
      whole(c.page)&&[c.x,c.y].every(n=>Math.abs(n)<=1000000));
    case 'insert':return c.text.length>0&&c.text.length<=32768&&!/[\x00-\x08\x0b-\x1f\x7f]/u.test(c.text);
    case 'delete':return c.confirmedCellTable===undefined||whole(c.confirmedCellTable);
    case 'delete-line-end':return c.confirmedObjectIndices===undefined;
    case 'control-offset':return [c.dx,c.dy].every(v=>Number.isSafeInteger(v)&&Math.abs(v)<=1000000);
    case 'textbox-edit':return [c.change.expected,c.change.text].every(v=>v.length<=32768)&&whole(c.change.caret);
    case 'fit-one-page':return whole(c.percent)&&[c.source,c.layout].every(v=>/^[a-f0-9]{64}$/.test(v));
    case 'replace-matches':{
      const n=c.matches.reduce((sum,row)=>sum+row.offsets.length/2,0);
      return (c.mode!=='document'||c.includeCells)&&!!c.query&&n>0&&n*Math.max(1,c.text.length)<=131072&&
        !/[\x00-\x08\x0a-\x1f\x7f\u2028\u2029]/u.test(c.text+c.query);
    }
    case 'paste':return validPaste(c);
    case 'format-copy':return /^[0-9a-f]{64}$/.test(c.sample.signature)&&(!c.sample.cell||c.sample.snapshot===true);
    case 'remaining-edit':return c.change.kind!=='object-group'; // explicit native instance ids
    default:return true;
  }
}
