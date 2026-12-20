import {withSelectionRollback} from "./selection-rollback.js";
import { pixelsPerHu } from "./layout-units.js";
import {bodyVisualLines,type BodyVisualLine} from "./body-visual-lines.js";
import type {Interaction} from './interaction.js';
import {cellPath,copy,nested,samePosition,type Position,type Selection} from './model.js';
import {fragmentClipboardObjects,selectedCutObject} from './object-clipboard.js';
import {captureParentTableCut} from './parent-table-cut.js';
import {isCurrentPointerTarget,sameFormatTarget} from './integration/a-format-input-guard.js';
import {pagePoint,pageScale} from './integration/a-view-menu.js';
import {RhwpAdapter} from './adapter.js';
import {siblingDocument} from './core-runtime.js';
import type {ClipboardData} from './clipboard.js';
import {registerPageChrome} from './page-layers.js';
import {bodyPageBounds} from './body-corner-guides.js';
import {tableObjectAccess} from './table-capability.js';

type Box={page:number;x:number;y:number;w:number;h:number};
type Item={id:string;name:'표'|'중첩 표'|'그림'|'글상자';selection:Selection;inline:boolean;boxes:Box[]};
const tableKey=(p:Extract<Position,{kind:'cell'}>)=>JSON.stringify([p.sec,p.para,...cellPath(p).flatMap((v,i,all)=>[v.controlIndex,i===all.length-1?0:v.cellIndex,i===all.length-1?0:v.cellParaIndex])]);
const key=(s:Selection)=>s.kind==='table'?tableKey(s.focus):s.kind==='object'?JSON.stringify([s.focus.sec,s.focus.para,...(s.focus.kind==='cell'?cellPath(s.focus).flatMap(v=>[v.controlIndex,v.cellIndex,v.cellParaIndex]):[]),s.control]):'';

// Geometry comes from existing owner-bound cell boxes and exact layout indices.
// A page fragment never becomes an independent table or a truncated selection.
export function handleObjects(editor:Interaction):Item[]{
  const a=editor.adapter,model=a.readModel('getCursorModel'),items:Item[]=[],seen=new Set<string>();
  for(const l of model.lists.filter((l:any)=>l.isCell&&l.row!==undefined&&l.cellIndex===0)){
    try{
      const p=a.listPosition(l,model.lists);if(p.kind!=='cell')continue;
      const id=tableKey(p);if(seen.has(id))continue;seen.add(id);
      const item=tableHandleObject(a,p);if(item)items.push(item);
    }catch(error){console.debug('rhwp:object-handle-owner',error);}
  }
  return items.concat(drawingHandleObjects(editor));
}

function tableHandleObject(a:RhwpAdapter,p:Extract<Position,{kind:'cell'}>,scoped?:ReadonlyArray<Readonly<ReturnType<RhwpAdapter["cells"]>[number]>>):Item|undefined{
  const {inline,reason}=tableObjectAccess(a,p);
  if(reason)return;
  const cells=scoped??a.cells(p),boxes:Box[]=[];
  for(const page of new Set(cells.map(c=>c.pageIndex))){const cs=cells.filter(c=>c.pageIndex===page);
    const x=Math.min(...cs.map(c=>c.x)),y=Math.min(...cs.map(c=>c.y));
    boxes.push({page,x,y,w:Math.max(...cs.map(c=>c.x+c.w))-x,h:Math.max(...cs.map(c=>c.y+c.h))-y});}
  if(boxes.length&&boxes.every(b=>[b.x,b.y,b.w,b.h].every(Number.isFinite)&&b.w>0&&b.h>0))
    return{id:tableKey(p),name:nested(p)?'중첩 표':'표',selection:{kind:'table',focus:p},inline,boxes};
}

function drawingHandleObjects(editor:Interaction,selected?:string):Item[]{
  const a=editor.adapter,items:Item[]=[];
  let drawings:ReturnType<typeof fragmentClipboardObjects>=[];
  const textbox=(r:ReturnType<typeof fragmentClipboardObjects>[number])=>
    r.focus.kind==='body'&&Object.hasOwn(r.props,'roundRate')&&Object.hasOwn(r.props,'tbVerticalAlign');
  try{drawings=fragmentClipboardObjects(a).filter(r=>(r.kind==='그림'||textbox(r))&&
    (selected===undefined||key({kind:'object',focus:r.focus,control:r.control})===selected));}catch(error){console.debug('rhwp:drawing-handle-owner',error);}
  const layouts=drawings.length?Array.from({length:a.pageCount},(_,page)=>({page,controls:a.readModel('getPageControlLayout',page).controls??[]})):[];
  for(const r of drawings){
    const isTextbox=textbox(r);
    const s:Selection={kind:'object',focus:r.focus,control:r.control},id=key(s),boxes:Box[]=[];
    for(const {page,controls}of layouts)for(const c of controls){
      if(c.type===(isTextbox?'shape':'image')&&JSON.stringify(c.stableIndex)===id&&
          (!isTextbox||(!c.cellPath?.length&&!c.path?.length&&!c.headerFooter&&!c.noteRef))&&
          [c.x,c.y,c.w,c.h].every(Number.isFinite)&&c.w>0&&c.h>0)
        boxes.push({page,x:c.x,y:c.y,w:c.w,h:c.h});
    }
    if(boxes.length===1)items.push({id,name:isTextbox?'글상자':'그림',selection:s,inline:!!r.props.treatAsChar,boxes});
  }
  return items;
}

function handleTarget(selection:Selection):Selection|undefined{
  if(selection.kind==='object')return copy(selection);
  const p=selection.focus;if(p.kind!=='cell')return;
  if(p.textbox)return {kind:'object',focus:{kind:'body',sec:p.sec,para:p.para,offset:0},control:p.control};
  // Normalize only the last cell of this exact current path. Ancestor cell and
  // paragraph identities stay intact; the native owner check still runs below.
  return{kind:'table',focus:{...copy(p),cell:0,cellPara:0,offset:0}};
}

/** Presentation demand only. Body typing has no table/image handle demand.
 * A cell or textbox cursor materializes its one actual container.
 * Commands/drag continue using the complete authoritative handleObjects path. */
export function activeHandleObjects(editor:Interaction):Item[]{
  const target=handleTarget(editor.selection);if(!target)return[];
  if(target.kind==='table'&&target.focus.kind==='cell'){
    const p=target.focus;
    const cells=editor.clickedTableDisplayGrid(p,"grip")??editor.adapter.cells(p,"owner-page");
    const item=tableHandleObject(editor.adapter,p,cells);return item?[item]:[];
  }
  return drawingHandleObjects(editor,key(target));
}

function sourceReason(editor:Interaction,item:Item){
  const p=item.selection.focus;
  if(item.selection.kind==='object'&&p.kind==='cell'&&!item.inline)return '셀 안의 떠 있는 그림은 전체 선택만 지원합니다. 기존 셀 배치 위치 이동 계약이 필요합니다.';
  try{
    editor.adapter.assertEditable(p);
    if(item.selection.kind==='object')selectedCutObject(editor.adapter,item.selection);
    return '';
  }
  catch(error){return String(error).replace(/^Error: /,'');}
}
type FloatingDrop={
  page:number;target:Extract<Position,{kind:'body'}>;
  x:number;y:number;width:number;height:number;
  fragmentTop?:number;
};
const fitEdge=(requested:number,pageExtent:number,objectExtent:number)=>
  Math.max(0,Math.min(requested,pageExtent-objectExtent));
type Destination={position:Extract<Position,{kind:'body'}>;rect:ReturnType<Interaction['adapter']['rect']>};
function insertion(editor:Interaction,item:Item,page:number,x:number,y:number,lines:BodyVisualLine[]):Destination{
  const a=editor.adapter;
  // Admit the nearest actual text band across its whole horizontal extent,
  // including surrounding white space. The target is that visual line's start,
  // never a guessed paragraph zero or an offset inferred from pixel division.
  const distance=(l:BodyVisualLine)=>Math.max(l.top-y,0,y-l.bottom);
  const line=lines.filter(l=>x>=l.left-40&&x<=Math.max(l.right,l.left+24)+80&&distance(l)<=Math.max(12,(l.bottom-l.top)/2))
    .sort((a,b)=>distance(a)-distance(b)||Math.abs((a.top+a.bottom)/2-y)-Math.abs((b.top+b.bottom)/2-y))[0];
  let edge=line?.start;
  if(!edge&&!lines.length){
    const {sec,para}=a.call('getFloatingDropAnchor',page);
    const position={kind:'body' as const,sec,para,offset:0};
    a.validate(position);
    const rect=a.rect(position);
    if(a.length(position)===0&&rect.pageIndex===page)edge={position,rect};
  }
  if(!edge)throw Error('본문 글줄 가까이에 놓으세요.');
  const p=edge.position;
  a.validate(p);a.assertEditable(p);
  if(p.kind!=='body'||p.sec===item.selection.focus.sec&&p.para===item.selection.focus.para)
    throw Error('개체를 다른 본문 글줄에 놓으세요.');
  a.assertTextOnly(p);
  if(a.hasBodyLayoutObject(p))throw Error('다른 개체가 있는 문단에는 놓을 수 없습니다.');
  return{position:p,rect:edge.rect};
}

// Reuse immutable capture, exact existing Cut/Delete and Paste Commands. Nothing
// writes the OS clipboard. The outer existing History owns one rollback/Undo.
export function relocateInlineObject(editor:Interaction,item:Item,to:Destination['position'],wire:ClipboardData){
  withSelectionRollback(editor, ({selection:original}) => {
    editor.retarget(copy(item.selection));
    const captured=editor.capture();
    if(!wire.structured)throw Error('자체 완결 개체 캡처를 확인할 수 없습니다.');
    const source=item.selection.kind==='object'?selectedCutObject(editor.adapter,item.selection):undefined;
    const parent=item.selection.kind==='table'?captureParentTableCut(editor.adapter,item.selection):undefined;
    const toRef=editor.adapter.captureSelection({kind:'caret',focus:to});
    editor.finishSelection(editor.history.atomic('move-inline-object',original,()=>{
      editor.execute(source?{type:'cut-object',source}:{type:'delete',backward:false},parent?{...captured,parentTableCut:parent}:captured);
      const resolved=editor.adapter.resolveSelection(toRef);
      if(resolved.kind!=='caret'||resolved.focus.kind!=='body')throw Error('이동할 본문 위치가 변경되었습니다.');
      editor.retarget(resolved);
      const nestedWire=editor.clipboard.isNested(wire.html??'',wire.structured);
      if(nestedWire&&resolved.focus.offset!==0&&resolved.focus.offset!==editor.adapter.length(resolved.focus))
        editor.execute({type:'break'},editor.capture());
      editor.execute({type:'paste',...wire},editor.capture());
      // The target was text-only. Reidentify the single inserted root by its
      // actual returned paragraph range, never by a recycled ID or geometry.
      const end=editor.selection.focus;
      if(end.kind!=='body')throw Error('이동한 개체의 본문 소유 경로가 다릅니다.');
      const inserted=handleObjects(editor).filter(i=>i.name===item.name&&i.selection.focus.sec===end.sec&&i.selection.focus.para>=resolved.focus.para&&i.selection.focus.para<=end.para&&
        (item.selection.kind==='table'?i.selection.kind==='table'&&!nested(i.selection.focus):i.selection.kind==='object'&&i.selection.focus.kind==='body'));
      if(inserted.length!==1||inserted[0].inline!==item.inline)throw Error('이동한 개체 한 개와 기존 배치를 재식별할 수 없어 원문을 복원합니다.');
      editor.retarget(copy(inserted[0].selection));
      editor.adapter.exportChecked();return editor.selection;
    }));
  });
}

export type NestedDrop = {
  position: Extract<Position, {kind:'cell'}>;
  dx: number;
  dy: number;
};

function nestedDrop(editor:Interaction,item:Item,page:number,x:number,y:number,dx:number,dy:number):NestedDrop{
  const a=editor.adapter;
  const position=a.hit(page,x,y);
  if(position.kind!=='cell'||position.textbox)throw Error('중첩 표를 놓을 셀 안을 지정하세요.');
  if(!a.cells(position).some(c=>c.pageIndex===page&&c.cellIdx===position.cell&&
    x>=c.x&&x<=c.x+c.w&&y>=c.y&&y<=c.y+c.h))throw Error('중첩 표를 놓을 셀 안을 지정하세요.');
  const source=item.selection.focus;
  if(source.kind!=='cell')throw Error('옮길 중첩 표를 확인할 수 없습니다.');
  const ancestors=cellPath(source).slice(0,-1), hitPath=cellPath(position);
  const withinSource=position.sec===source.sec&&position.para===source.para&&
    hitPath.length>ancestors.length&&ancestors.every((step,i)=>
      step.controlIndex===hitPath[i].controlIndex&&step.cellIndex===hitPath[i].cellIndex&&
      step.cellParaIndex===hitPath[i].cellParaIndex)&&
    hitPath[ancestors.length].controlIndex===source.control;
  a.assertEditable(position);
  if(withinSource){
    // The hit belongs to the table being dragged. Use its parent and its
    // current anchor so a floating table can be nudged within the same cell.
    const owner=ancestors.at(-1)!;
    const host={kind:'cell' as const,sec:source.sec,para:source.para,
      control:owner.controlIndex,cell:owner.cellIndex,cellPara:owner.cellParaIndex,
      ancestors:ancestors.slice(0,-1),offset:0};
    const anchor=a.readModel('getControlTextPositions',host.sec,host.para,JSON.stringify(ancestors))[source.control];
    if(anchor===undefined)throw Error('원래 표의 셀 안 위치를 확인할 수 없습니다.');
    return {position:{...host,offset:a.logical(host,Math.min(anchor,a.textOffset(host,a.length(host))))},dx,dy};
  }
  return {position,dx,dy};
}

function moveNested(editor:Interaction,item:Item,drop:NestedDrop){
  const a=editor.adapter,source=item.selection.focus,target=drop.position;
  if(source.kind!=='cell')throw Error('옮길 중첩 표를 확인할 수 없습니다.');
  a.assertEditable(source);
  a.assertEditable(target);
  const original=copy(editor.selection);
  editor.history.endTypingRun();
  let moved=false;
  const next=editor.history.transact('move-nested-table', original,()=>{
    const pxPerUnit=pixelsPerHu(a.presentationDpi());
    const result=a.call('moveNestedTable',
      source.sec,source.para,JSON.stringify(cellPath(source)),
      target.sec,target.para,JSON.stringify(cellPath(target)),a.textOffset(target),
      Math.round(drop.dx/pxPerUnit),Math.round(drop.dy/pxPerUnit));
    moved=result.moved;
    if(!result.moved)return original;
    const focus={kind:'cell' as const,sec:target.sec,para:target.para,
      control:result.controlIndex,cell:0,cellPara:0,offset:0,ancestors:result.path};
    a.validate(focus);
    a.exportChecked();
    return {kind:'table',focus};
  },{ unchanged: ()=>!moved, nativeVerifiedNoop: true });
  if(moved)editor.finishSelection(next);
}

function moveFloating(editor:Interaction,item:Item,drop:FloatingDrop,box:Box){
  const a=editor.adapter,s=item.selection,p=s.focus;
  if(s.kind!=='table'&&s.kind!=='object')throw Error('옮길 표, 그림 또는 글상자를 선택하세요.');
  const table=s.kind==='table',index=table?s.focus.control:s.control;
  const layoutType=table?'table':item.name==='글상자'?'shape':'image';
  const properties=table?'getTableProperties':item.name==='글상자'?'getShapeProperties':'getPictureProperties';
  a.assertEditable(p);
  a.assertEditable(drop.target);
  const pxPerUnit=pixelsPerHu(a.presentationDpi());
  const position=(size:{w:number;h:number})=>({
    x:Math.round(fitEdge(drop.x,drop.width,size.w)/pxPerUnit),
    y:Math.round((drop.fragmentTop??fitEdge(drop.y,drop.height,size.h))/pxPerUnit),
  });
  const initial=position(box);
  if(drop.page===box.page&&Math.abs(initial.x*pxPerUnit-box.x)<=pxPerUnit&&
      Math.abs(initial.y*pxPerUnit-box.y)<=pxPerUnit)return;
  const moveProperties=(owner:{sec:number;para:number},control:number)=>{
    const props=a.call(properties,owner.sec,owner.para,control);
    const size=table?[props.tableWidth,props.tableHeight]:[props.width,props.height];
    return {size, placement:[props.textWrap,props.treatAsChar,props.restrictInPage,props.allowOverlap,props.pageBreak]};
  };
  const before=moveProperties(p,index);
  const original=copy(editor.selection);
  editor.history.endTypingRun();
  editor.finishSelection(editor.history.atomic('move-floating-object',original,()=>{
    const {sec,para}=drop.target;
    let {x,y}=initial;
    const {controlIndex}=a.call('placeFloatingBodyObject',
      p.sec,p.para,index,sec,para,x,y);
    const id=JSON.stringify([sec,para,controlIndex]);
    const tableStart={kind:'cell' as const,sec,para,control:controlIndex,cell:0,cellPara:0,offset:0};
    const paint=():Omit<Box,'page'>=>{
      // Moving a spanning table repaginates the body. The destination
      // paragraph keeps its identity even when its physical page changes.
      const page=drop.fragmentTop===undefined?drop.page:a.rect(tableStart).pageIndex;
      const controls=a.readModel('getPageControlLayout',page).controls??[];
      const matches=controls.filter((c:any)=>JSON.stringify(c.stableIndex)===id&&c.type===layoutType);
      if(matches.length!==1)throw Error('놓은 쪽에서 개체를 찾을 수 없어 이동을 취소했습니다.');
      return matches[0];
    };
    const atDrop=(c:Omit<Box,'page'>)=>{
      const target=position(c);
      const reached=(offset:number,painted:number,requested:number)=> {
        const difference=painted-requested*pxPerUnit;
        // A stored outer margin can put the visible edge inside the paper
        // even when the control offset has already reached zero.
        return Math.abs(difference)<=.15||(offset===0&&difference>0);
      };
      return reached(x,c.x,target.x)&&reached(y,c.y,target.y);
    };
    let displayed=paint();
    for(let pass=0;pass<2&&!atDrop(displayed);pass++){
      // Calibrate against the actual frame because its outer margins, caption,
      // and page-dependent table height are accounted for by the renderer.
      const desired=position(displayed);
      x=Math.max(0,x+desired.x-Math.round(displayed.x/pxPerUnit));
      y=Math.max(0,y+desired.y-Math.round(displayed.y/pxPerUnit));
      a.call('placeFloatingBodyObject',sec,para,controlIndex,sec,para,x,y);
      displayed=paint();
    }
    if(!atDrop(displayed))throw Error('놓은 위치에 개체를 배치할 수 없습니다.');
    const after=moveProperties(drop.target,controlIndex);
    if(after.size.some((value,i)=>value!==before.size[i]))throw Error('개체의 저장 크기가 바뀌어 이동을 취소했습니다.');
    if(after.placement.some((value,i)=>value!==before.placement[i]))
      throw Error('개체의 본문 배치 설정이 바뀌어 이동을 취소했습니다.');
    const selection:Selection=table
      ?{kind:'table',focus:tableStart}
      :{kind:'object',focus:{kind:'body',sec,para,offset:0},control:controlIndex};
    a.validate(selection.focus);
    a.exportChecked();
    return selection;
  }));
}

// Replay the validated grip gesture using this replica's layout. No wire
// handle, control index, OS clipboard or client-supplied paper size is trusted.
export type GripDrop=Destination['position']|{page:number,x:number,y:number}|NestedDrop;
export function applyGripMove(editor:Interaction,s:Selection,sourcePage:number,drop:GripDrop){
  const a=editor.adapter;
  const item=handleObjects(editor).find(it=>it.id===key(s));
  const box=item?.boxes.find(b=>b.page===sourcePage);
  if(!item||!box||sourceReason(editor,item))throw Error('STALE_TARGET');
  if('position' in drop){
    if(item.name!=='중첩 표')throw Error('STALE_TARGET');
    moveNested(editor,item,drop);
    return;
  }
  if(item.name==='중첩 표')throw Error('STALE_TARGET');
  if('kind' in drop){
    if(!item.inline||drop.sec!==s.focus.sec||drop.para===s.focus.para||a.hasBodyLayoutObject(drop))
      throw Error('STALE_TARGET');
    a.validate(drop);a.assertEditable(drop);a.assertTextOnly(drop);
    relocateInlineObject(editor,item,drop,editor.copyClipboard(item.selection,'relocate'));
    return;
  }
  if(item.inline||drop.page>=a.pageCount)throw Error('STALE_TARGET');
  const page=a.call('getPageInfo',drop.page);
  const {width,height}=page;
  const multi=item.boxes.length>1;
  const first=multi?Math.min(...item.boxes.map(b=>b.page)):box.page;
  const {sec,para}=first===drop.page?s.focus:a.call('getFloatingDropAnchor',drop.page);
  const bounds=multi?bodyPageBounds(page):undefined;
  moveFloating(editor,item,{page:drop.page,x:drop.x,y:drop.y,width,height,
    target:{kind:'body',sec,para,offset:0},
    fragmentTop:bounds?Math.max(fitEdge(drop.y,height,box.h),bounds.top):undefined},box);
}

export function mountObjectHandles(pages:HTMLElement,editor:Interaction,actions:{busy:()=>boolean;changed:()=>void;selectionChanged:()=>void;focus:()=>void;properties:()=>void|string;context:(kind:Item['name'],x:number,y:number)=>void;error:(e:unknown)=>void}){
  const doc=pages.ownerDocument,win=doc.defaultView!,viewport=doc.getElementById('viewport')!;
  const status=doc.createElement('div');status.className='object-move-status';status.setAttribute('role','status');status.hidden=true;viewport.after(status);
  let items:Item[]=[],catalog:Item[]=[],catalogKey='',signature='',frame=0,task=0;
  let catalogDoc:RhwpAdapter['doc']|undefined;
  type Surface={index:number;page:HTMLElement|null;ink:Element|null;pending?:string;width?:string;height?:string};
  const mountedPages=new Map<number,Surface>();
  const mountedParts:{page:HTMLElement;node:HTMLElement}[]=[];
  type Drag={id:number;item:Item;box:Box;target:ReturnType<Interaction['capture']>;start:{x:number;y:number};grab:{x:number;y:number};pointer:{clientX:number;clientY:number};moved:boolean;firstFragmentPage?:number;to?:Destination;nestedDrop?:NestedDrop;floating?:FloatingDrop;sourceError:string;reason:string;button:HTMLButtonElement;scale:number;wire?:ClipboardData;nestedWire?:boolean;fits:Map<string,string>;lines:Map<number,BodyVisualLine[]>};
  let drag:Drag|undefined,revealed:string|undefined,scrollFrame=0;
  const outlines=()=>pages.querySelectorAll<HTMLElement>('.object-handle-outline');
  const emphasize=(id?:string)=>{for(const e of outlines())e.classList.toggle('is-active',e.dataset.objectId===id);};
  const reveal=(id?:string)=>{if(revealed===id)return;revealed=id;for(const e of pages.querySelectorAll<HTMLElement>('.object-grip,.object-handle-outline'))e.classList.toggle('is-revealed',e.dataset.objectId===id);};
  const clearPreview=()=>{pages.querySelectorAll('.object-move-preview').forEach(e=>e.remove());status.hidden=true;};
  const stopScroll=()=>{win.cancelAnimationFrame(scrollFrame);scrollFrame=0;};
  const cancel=()=>{stopScroll();reveal();if(!drag)return;const d=drag;drag=undefined;d.button.style.cursor='';if(d.button.hasPointerCapture(d.id))d.button.releasePointerCapture(d.id);clearPreview();emphasize();actions.focus();};
  const pageElement=(n:number)=>{
    const page=pages.children[n] as HTMLElement|undefined;
    return page?.dataset.page===String(n)&&page.classList.contains('page')
      ?page:pages.querySelector<HTMLElement>(`.page[data-page="${n}"]`);
  };
  const surface=(n:number):Surface=>{
    const page=pageElement(n);
    return {index:n,page,ink:page?.firstElementChild??null,pending:page?.dataset.renderPending,
      width:page?.style.width,height:page?.style.height};
  };
  function clearMounted(){
    for(const {node} of mountedParts)node.remove();
    mountedParts.length=0;mountedPages.clear();signature='';revealed=undefined;
  }
  const selected=(item:Item)=>key(editor.selection)===item.id;
  function sync(){
    if(drag){if(!sameFormatTarget(drag.target,editor.capture())||actions.busy())cancel();else return;}
    const target=handleTarget(editor.selection);
    if(!target||actions.busy()){
      clearMounted();items=[];catalog=[];catalogKey='';catalogDoc=undefined;status.hidden=true;
      return;
    }
    // The existing presentation catalog is now restricted to the current owner.
    // Keep its previous revision lifetime and additionally invalidate on native
    // document replacement and font/DPR/DPI changes. Unknown environments stay fresh.
    const a=editor.adapter,environment=a.localBodyEnvironmentToken(),targetKey=key(target);
    const identity=JSON.stringify([a.documentId,a.revision,targetKey,environment]);
    const sameDoc=catalogDoc===a.doc;
    const reread=!sameDoc||environment===undefined||identity!==catalogKey;
    try{
      if(reread){catalog=activeHandleObjects(editor);catalogKey=identity;catalogDoc=a.doc;}
      items=catalog;
    }catch(error){
      clearMounted();items=[];catalog=[];catalogKey='';catalogDoc=undefined;
      console.debug('rhwp:object-handles',error);return;
    }
    // Re-read Core on each changed revision. Retain only the UI of an identical
    // resolved owner with identical boxes, on its original page surfaces.
    const stamp=JSON.stringify([a.documentId,a.scope,a.documentLocked,a.viewerOnlyReason,environment,items]);
    if(sameDoc&&environment!==undefined&&signature===stamp&&
        mountedParts.every(({node,page})=>node.parentNode===page)&&
        Array.from(mountedPages.values()).every(old=>{
          const next=surface(old.index);
          return old.page===next.page&&old.ink===next.ink&&old.pending===next.pending&&
            old.width===next.width&&old.height===next.height;
        })){
      const selectedId=key(editor.selection);
      for(const {node} of mountedParts){
        if(reread){
          if(node.classList.contains('is-revealed'))node.classList.remove('is-revealed');
          if(node.classList.contains('is-active'))node.classList.remove('is-active');
        }
        const active=node.dataset.objectId===selectedId;
        if(node.tagName==='BUTTON'){
          const pressed=String(active);
          if(node.getAttribute('aria-pressed')!==pressed)node.setAttribute('aria-pressed',pressed);
        }else node.classList.toggle('is-selected',active);
      }
      if(reread)revealed=undefined;
      return;
    }
    clearMounted();signature=stamp;
    const occupied:{page:number;x:number;y:number}[]=[];
    // Inner objects get first choice; outer handles find a free position.
    for(const item of [...items].sort((a,b)=>a.boxes[0].w*a.boxes[0].h-b.boxes[0].w*b.boxes[0].h))for(const b of item.boxes){
      let slot=mountedPages.get(b.page);
      if(!slot){slot=surface(b.page);mountedPages.set(b.page,slot);}
      const page=slot.page;if(!page||slot.pending!==undefined)continue;
      const line=doc.createElement('div');line.className='object-handle-outline';line.dataset.objectId=item.id;line.dataset.selectionLabel=`${item.name} 전체`;
      line.dataset.objectKind=item.name;
      line.classList.toggle('is-selected',selected(item));line.setAttribute('aria-hidden','true');
      Object.assign(line.style,{left:b.x+'px',top:b.y+'px',width:b.w+'px',height:b.h+'px'});registerPageChrome(page,line);page.append(line);mountedParts.push({page,node:line});
      const width=parseFloat(page.style.width),height=parseFloat(page.style.height);
      const clampX=(x:number)=>Math.max(1,Math.min(width-29,x)),clampY=(y:number)=>Math.max(1,Math.min(height-31,y));
      let place:{x:number;y:number}|undefined;
      findSlot:for(let i=0;i<Math.ceil(height/34);i++){
        for(const y of [clampY(b.y+i*34),clampY(b.y-i*34)]){
          for(const x of [clampX(b.x-40),clampX(b.x+b.w+16)]){
            if(!occupied.some(p=>p.page===b.page&&Math.abs(p.x-x)<29&&Math.abs(p.y-y)<31)){
              place={x,y};break findSlot;
            }
          }
        }
      }
      if(!place){console.debug('rhwp:object-handle-space',item.id);continue;}
      const {x,y}=place;
      occupied.push({page:b.page,x,y});
      const button=doc.createElement('button');button.type='button';button.className='object-grip';button.textContent='⋮⋮';button.dataset.objectId=item.id;
      button.dataset.objectKind=item.name;button.dataset.objectPage=String(b.page);
      const label = `${item.name} 전체 선택 · 선택하거나 끌어서 이동`;
      button.setAttribute('aria-label',label);button.title=`${label}${item.boxes.length>1?' · 여러 쪽에 걸친 같은 표 전체':''}`;
      button.setAttribute('aria-pressed',String(selected(item)));
      Object.assign(button.style,{left:x+'px',top:y+'px'});
      const hint=()=>{emphasize(item.id);if(!drag){status.hidden=false;status.textContent=label;}};
      const leave=()=>{if(!drag){emphasize();status.hidden=true;}};
      button.addEventListener('pointerenter',hint);button.addEventListener('pointerleave',leave);
      button.addEventListener('focus',hint);button.addEventListener('blur',leave);
      // Keyboard/assistive click has no pointer sequence and never initiates a move.
      button.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();if(e.detail!==0||drag||actions.busy())return;try{choose(resolveGrip(item));}catch(error){actions.error(error);}});
      registerPageChrome(page,button);page.append(button);mountedParts.push({page,node:button});
    }
  }
  function choose(item:Item){editor.adapter.validate(item.selection.focus);editor.finishSelection(copy(item.selection));actions.selectionChanged();sync();actions.focus();}
  function resolveGrip(item: Item) {
    const a = editor.adapter;
    const reference = a.captureSelection(item.selection);
    const selection = a.resolveSelection(reference);
    if (key(selection) !== item.id || !samePosition(selection.focus, item.selection.focus))
      throw Error('개체 소유권이 변경되었습니다. 다시 선택하세요.');
    const current = selection.kind === 'table' && selection.focus.kind === 'cell'
      ? tableHandleObject(a, selection.focus)
      : drawingHandleObjects(editor, item.id)[0];
    if (!current) throw Error('현재 개체를 찾을 수 없습니다. 다시 선택하세요.');
    return current;
  }
  const valid=(d:Drag)=>{
    if(!isCurrentPointerTarget(d.button, actions.busy(), d.target, () => editor.capture()))throw Error('문서·선택이 변경되어 이동을 취소했습니다.');
    const current = resolveGrip(d.item);
    // The visible handle may represent only the active page. Compare the
    // drag origin's live rectangle, rather than the whole display catalog.
    if (d.moved && (current.inline !== d.item.inline ||
        !current.boxes.some(b => b.page === d.box.page && b.x === d.box.x && b.y === d.box.y && b.w === d.box.w && b.h === d.box.h)))
      throw Error('개체 위치가 변경되어 이동을 취소했습니다.');
    return current;
  };
  function dropPage(e:Drag['pointer'],inline:boolean){
    const hit=doc.elementsFromPoint(e.clientX,e.clientY).map(el=>el.closest<HTMLElement>('.page'))
      .find(page=>page&&pages.contains(page));
    if(hit||inline)return hit;
    // The gutter to the left or right belongs to the nearest paper on the
    // same visible horizontal band. Vertical space between papers stays empty.
    const vp=viewport.getBoundingClientRect();
    if(e.clientX<vp.left||e.clientX>vp.right||e.clientY<vp.top||e.clientY>vp.bottom)return;
    let nearest:HTMLElement|undefined, distance=Infinity;
    for(const child of pages.children){
      if(!(child instanceof HTMLElement)||!child.classList.contains('page'))continue;
      const r=child.getBoundingClientRect();
      if(!r.width||e.clientY<r.top||e.clientY>r.bottom)continue;
      const gap=Math.max(r.left-e.clientX,e.clientX-r.right,0);
      if(gap<distance){nearest=child;distance=gap;}
    }
    return nearest;
  }
  function preview(e:Drag['pointer'],d:Drag){
    clearPreview();d.to=undefined;d.nestedDrop=undefined;d.floating=undefined;d.reason=d.sourceError;
    const origin=pageElement(d.box.page);
    if(!origin||Math.abs(pageScale(origin)-d.scale)>.002)d.reason='배율이 변경되어 이동을 취소합니다.';
    const page=dropPage(e,d.item.inline||d.item.name==='중첩 표');
    const overlay=doc.createElement('div');overlay.className='object-move-preview';
    if(!d.reason)try{
      if(!page||page.dataset.renderPending!==undefined)throw Error('표시된 문서 쪽 안에 놓으세요.');
      const point=pagePoint(page,e.clientX,e.clientY),index=Number(page.dataset.page);
      if(d.item.name==='중첩 표'){
        d.nestedDrop=nestedDrop(editor,d.item,index,point.x,point.y,point.x-d.grab.x-d.box.x,point.y-d.grab.y-d.box.y);
        const caret=editor.adapter.rect(d.nestedDrop.position);
        Object.assign(overlay.style,{left:caret.x+'px',top:caret.y+'px',width:'2px',height:caret.height+'px'});
        registerPageChrome(page,overlay);page.append(overlay);
      }else if(d.item.inline){if(!d.lines.has(index))d.lines.set(index,bodyVisualLines(editor,index));
        d.to=insertion(editor,d.item,index,point.x,point.y,d.lines.get(index)!);const r=d.to.rect;
        // Capture once without changing the live selection. For the existing
        // table-profile importer, ask its actual admission checks on a detached
        // sibling. Width/height refusal is shown before drop, without deleting
        // anything or rewriting the imported table's dimensions.
        if(!d.wire){d.wire=editor.copyClipboard(d.item.selection,'relocate');d.nestedWire=editor.clipboard.isNested(d.wire.html,d.wire.structured);}
        if(d.nestedWire){
          const targetKey=JSON.stringify(d.to.position);
          if(!d.fits.has(targetKey)){
            const probe=new RhwpAdapter(siblingDocument(editor.adapter.doc,editor.adapter.exportChecked().bytes));
            try{let target=d.to.position;
              if(target.offset!==0&&target.offset!==probe.length(target))target=probe.split(target) as Destination['position'];
              editor.clipboard.pasteNested(probe,target,d.wire.html,d.wire.structured);d.fits.set(targetKey,'');}
            catch(error){d.fits.set(targetKey,String(error).replace(/^(?:UnsupportedTableOperation|Error): /,''));console.debug('rhwp:object-drop-preflight',error);}
            finally{probe.doc.free();}
          }
          if(d.fits.get(targetKey))throw Error(d.fits.get(targetKey));
        }
        Object.assign(overlay.style,{left:r.x+'px',top:r.y+'px',width:'2px',height:r.height+'px'});
        const targetPage=pageElement(r.pageIndex);
        if(targetPage){registerPageChrome(targetPage,overlay);targetPage.append(overlay);}
      }else{
        const width=parseFloat(page.style.width),height=parseFloat(page.style.height);
        const x=point.x-d.grab.x,y=point.y-d.grab.y;
        const a=editor.adapter,source=d.item.selection.focus;
        const ownerPage=d.firstFragmentPage??d.box.page;
        const {sec,para}=index===ownerPage ? source : a.call('getFloatingDropAnchor',index);
        const target={kind:'body' as const,sec,para,offset:0};
        a.assertEditable(target);
        const fittedTop=fitEdge(y,height,d.box.h);
        let fragmentTop:number|undefined;
        if(d.firstFragmentPage!==undefined){
          const bounds=bodyPageBounds(a.call('getPageInfo',index));
          if(bounds)fragmentTop=Math.max(fittedTop,bounds.top);
        }
        d.floating={page:index,target,x,y,width,height,fragmentTop};
        Object.assign(overlay.style,{left:fitEdge(x,width,d.box.w)+'px',top:(fragmentTop??fittedTop)+'px',
          width:d.box.w+'px',height:d.box.h+'px'});
        registerPageChrome(page,overlay);page.append(overlay);
      }
    }catch(error){d.reason=String(error).replace(/^Error: /,'');}
    d.button.style.cursor=d.reason?'not-allowed':'grabbing';
    status.hidden=false;status.textContent=d.reason||`${d.nestedDrop?'셀 안의 삽입 위치':d.item.inline?'본문 삽입 위치':'놓은 쪽의 위치'}로 이동 · 놓아 확정 · Esc 취소`;
  }
  const edgeSpeed=(d:Drag)=>{
    const {left,right,top,bottom}=viewport.getBoundingClientRect(),{clientX:x,clientY:y}=d.pointer;
    if(x<left||x>right||y<top||y>bottom)return 0;
    const edge=48;
    if(y<top+edge)return -(top+edge-y)/2;
    if(y>bottom-edge)return (y-bottom+edge)/2;
    return 0;
  };
  function scrollAtEdge(d:Drag){
    if(scrollFrame||!edgeSpeed(d))return;
    scrollFrame=win.requestAnimationFrame(()=>{
      scrollFrame=0;
      if(drag!==d)return;
      const speed=edgeSpeed(d),before=viewport.scrollTop;
      if(!speed)return;
      viewport.scrollTop+=speed;
      if(viewport.scrollTop!==before){
        preview(d.pointer,d);
        scrollAtEdge(d);
      }
    });
  }
  const down=(e:PointerEvent)=>{
    const button=(e.target as Element).closest<HTMLButtonElement>('.object-grip');if(!button||!pages.contains(button)||e.button!==0)return;
    e.preventDefault();e.stopImmediatePropagation();if(drag||actions.busy()||editor.adapter.transientEdit||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
    const item=items.find(i=>i.id===button.dataset.objectId),box=item?.boxes.find(b=>b.page===Number(button.dataset.objectPage));if(!item||!box)return;
    const page=pageElement(box.page),pointer={clientX:e.clientX,clientY:e.clientY};
    if(!page)return;
    const point=pagePoint(page,e.clientX,e.clientY);
    drag={id:e.pointerId,item,box,target:editor.capture(),start:{x:e.clientX,y:e.clientY},
      grab:{x:point.x-box.x,y:point.y-box.y},pointer,moved:false,sourceError:sourceReason(editor,item),
      reason:'',button,scale:pageScale(page),fits:new Map(),lines:new Map()};
    button.setPointerCapture(e.pointerId);emphasize(item.id);
  };
  const move=(e:PointerEvent)=>{const d=drag;
    if(!d){
      // Presentation only: use the already resolved object boxes, never query
      // Core or change selection during hover. The smallest box owns overlaps.
      const target=e.target instanceof Element?e.target:undefined,grip=target?.closest<HTMLElement>('.object-grip'),page=target?.closest<HTMLElement>('.page');
      if(e.buttons||!page||!pages.contains(page)){reveal();return;}
      if(grip){reveal(grip.dataset.objectId);return;}
      // A fresh-render placeholder or print-hidden page has no interactive
      // geometry yet. Hover never admits an edit; leave drag validation intact.
      if(!(parseFloat(page.style.width)>0&&page.getBoundingClientRect().width>0)){reveal();return;}
      const point=pagePoint(page,e.clientX,e.clientY),index=Number(page.dataset.page);
      let near:Item|undefined,area=Infinity;
      for(const item of items)for(const b of item.boxes)if(b.page===index&&b.w*b.h<area&&point.x>=b.x-40&&point.x<=b.x+b.w+16&&point.y>=b.y-4&&point.y<=b.y+b.h+4){near=item;area=b.w*b.h;}
      reveal(near?.id);return;
    }
    if(e.pointerId!==d.id)return;e.preventDefault();e.stopImmediatePropagation();
    if(!d.moved){
      if(Math.hypot(e.clientX-d.start.x,e.clientY-d.start.y)<6)return;
      if(!d.sourceError&&!d.item.inline&&d.item.name==='표'){
        try{
          const {boxes}=resolveGrip(d.item);
          if(boxes.length>1)d.firstFragmentPage=Math.min(...boxes.map(box=>box.page));
        }
        catch(error){d.sourceError=String(error).replace(/^Error: /,'');}
      }
      d.moved=true;
    }
    if(!sameFormatTarget(d.target,editor.capture())||actions.busy()){cancel();return;}d.pointer={clientX:e.clientX,clientY:e.clientY};preview(d.pointer,d);scrollAtEdge(d);};
  const up=(e:PointerEvent)=>{const d=drag;if(!d||e.pointerId!==d.id)return;e.preventDefault();e.stopImmediatePropagation();
    stopScroll();
    try{const current=valid(d);if(!d.moved){drag=undefined;choose(current);return;}
      preview(e,d);if(d.reason){drag=undefined;clearPreview();status.hidden=false;status.textContent=d.reason;return;}
      drag=undefined;clearPreview();
      const drop=d.nestedDrop??d.floating??d.to?.position;
      if(editor.liveText?.moveGrip&&drop){
        editor.liveText.moveGrip(d.item.selection,d.box.page,drop);
      }else if(d.nestedDrop)moveNested(editor,d.item,d.nestedDrop);
      else if(d.item.inline){if(!d.to||!d.wire)throw Error('본문 삽입 위치·개체 캡처를 확인할 수 없습니다.');relocateInlineObject(editor,d.item,d.to.position,d.wire);}
      else if(d.floating)moveFloating(editor,d.item,d.floating,d.box);
      signature='';actions.changed();sync();actions.focus();
    }catch(error){drag=undefined;clearPreview();actions.error(error);actions.focus();}
    finally{d.button.style.cursor='';emphasize();}
  };
  const lostCapture=(e:PointerEvent)=>{if(drag?.id===e.pointerId)cancel();};
  const keydown=(e:KeyboardEvent)=>{if(e.key!=='Escape')return;if(drag){e.preventDefault();e.stopImmediatePropagation();cancel();}else if((e.target as Element)?.closest?.('.object-grip')){e.preventDefault();e.stopImmediatePropagation();emphasize();actions.focus();}};
  // Resolve the grip's owner, never the neighboring ink under its screen box.
  // The existing properties/context entrances capture this fresh selection.
  const ownGrip=(e:MouseEvent)=>{
    const button=(e.target as Element)?.closest?.<HTMLButtonElement>('.object-grip');if(!button||!pages.contains(button))return;
    e.preventDefault();e.stopImmediatePropagation();
    if(drag||actions.busy()||editor.adapter.transientEdit||e.shiftKey||e.ctrlKey||e.altKey||e.metaKey)return;
    try{
      const item=items.find(i=>i.id===button.dataset.objectId);
      if(!item)throw Error('개체가 변경되었습니다. 다시 선택하세요.');
      choose(resolveGrip(item));status.hidden=true;
      if(e.type==='dblclick'){const reason=actions.properties();if(reason){status.hidden=false;status.textContent=reason;}}
      else actions.context(item.name,e.clientX,e.clientY);
    }catch(error){actions.error(error);actions.focus();}
  };
  win.addEventListener('pointerdown',down,true);win.addEventListener('pointermove',move,true);win.addEventListener('pointerup',up,true);
  win.addEventListener('dblclick',ownGrip,true);win.addEventListener('contextmenu',ownGrip,true);
  win.addEventListener('pointercancel',cancel,true);win.addEventListener('lostpointercapture',lostCapture,true);win.addEventListener('blur',cancel);win.addEventListener('keydown',keydown,true);
  // These passive handles are not the document ink/caret. Their all-table
  // geometry must not occupy the input's next animation frame. Use the same
  // after-frame task boundary as menu projection; commands still revalidate
  // their live owner synchronously. A menu refresh may already have rebuilt
  // these exact page elements, so sync's surface check avoids a second rebuild.
  const schedule=()=>{if(frame||task)return;frame=win.requestAnimationFrame(()=>{frame=0;task=win.setTimeout(()=>{task=0;sync();},0);});};
  // An applied Core font environment is a layout boundary even when a supply
  // token repeats. Never retain a drag or current-owner geometry across it.
  const fontLayout=()=>{cancel();catalogKey=signature='';catalogDoc=undefined;sync();};
  doc.addEventListener('rhwp:font-layout',fontLayout);
  // Caret/cell-guide SVGs repaint inside .overlay. They do not replace a page
  // and must not tear down a focused or hovered handle on every paint.
  const observer=new MutationObserver(records=>{if(records.some(r=>r.type==='attributes'||Array.from(r.addedNodes).some(n=>n instanceof Element&&
    (r.target===pages&&n.matches('.page')||r.target instanceof Element&&r.target.matches('.page')&&n.matches('svg,canvas')))))schedule();});
  observer.observe(pages,{childList:true,subtree:true,attributes:true,attributeFilter:['data-render-pending']});
  sync();
  return{sync,dispose(){cancel();observer.disconnect();doc.removeEventListener('rhwp:font-layout',fontLayout);win.cancelAnimationFrame(frame);win.clearTimeout(task);status.remove();pages.querySelectorAll('.object-grip,.object-handle-outline').forEach(e=>e.remove());win.removeEventListener('pointerdown',down,true);win.removeEventListener('pointermove',move,true);win.removeEventListener('pointerup',up,true);win.removeEventListener('pointercancel',cancel,true);win.removeEventListener('lostpointercapture',lostCapture,true);win.removeEventListener('blur',cancel);win.removeEventListener('keydown',keydown,true);win.removeEventListener('dblclick',ownGrip,true);win.removeEventListener('contextmenu',ownGrip,true);}};
}
