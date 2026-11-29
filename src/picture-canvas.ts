import type { Interaction } from './interaction.js';
import { selectedPicture, pictureCanvasPlacement, pictureLayoutBoxes, type PictureLayoutBox } from './pictures.js';
import { isCurrentPointerTarget } from './integration/a-format-input-guard.js';
import { pagePoint, pageScale } from './integration/a-view-menu.js';
import type { Selection } from './model.js';
type Box = PictureLayoutBox;
export function pictureCanvasBoxes(editor:Interaction,page:number):Box[] {
  return pictureLayoutBoxes(editor.adapter,page);
}
export function pictureCanvasHit(editor:Interaction,page:number,x:number,y:number):Box|undefined {
  const contains=(c:{x:number;y:number;w:number;h:number})=>x>=c.x&&x<=c.x+c.w&&y>=c.y&&y<=c.y+c.h;
  const candidates=pictureCanvasBoxes(editor,page).filter(b=>b.click&&contains(b));
  if(candidates.length!==1)return;
  const b=candidates[0];
  // Do not steal a table/other object's hit where Core boxes overlap. No inferred z-order.
  const others=(editor.adapter.call('getPageControlLayout',page).controls??[]).filter((c:any)=>!(c.type==='image'&&c.secIdx===b.sec&&c.paraIdx===b.para&&c.controlIdx===b.control));
  if(others.some((c:any)=>[c.x,c.y,c.w,c.h].every(Number.isFinite)&&contains(c)))return;
  return b;
}
const pictureHandles = [
  {name:'north-west', x:-1, y:-1, cursor:'nwse-resize', label:'왼쪽 위'},
  {name:'north', x:0, y:-1, cursor:'ns-resize', label:'위'},
  {name:'north-east', x:1, y:-1, cursor:'nesw-resize', label:'오른쪽 위'},
  {name:'west', x:-1, y:0, cursor:'ew-resize', label:'왼쪽'},
  {name:'east', x:1, y:0, cursor:'ew-resize', label:'오른쪽'},
  {name:'south-west', x:-1, y:1, cursor:'nesw-resize', label:'왼쪽 아래'},
  {name:'south', x:0, y:1, cursor:'ns-resize', label:'아래'},
  {name:'corner', x:1, y:1, cursor:'nwse-resize', label:'오른쪽 아래'},
] as const;
type PictureHandle = typeof pictureHandles[number];
type Resize = {width:number;height:number;dx:number;dy:number};

function resizeFrame(width:number,height:number,dx:number,dy:number,handle:PictureHandle):Resize{
  const dw=dx*75*handle.x,dh=dy*75*handle.y;
  if(handle.x && handle.y){
    const scale=1+(dw*width+dh*height)/(width*width+height*height);
    const w=Math.round(width*scale),h=Math.round(height*scale);
    return {width:w,height:h,dx:handle.x<0?width-w:0,dy:handle.y<0?height-h:0};
  }
  const w=Math.round(width+dw),h=Math.round(height+dh);
  return {width:w,height:h,dx:handle.x<0?width-w:0,dy:handle.y<0?height-h:0};
}

export function mountPictureCanvas(pages:HTMLElement,editor:Interaction,actions:{busy:()=>boolean;changed:()=>void;selectionChanged?:()=>void;focus:()=>void;error:(e:unknown)=>void;selected?:(selecting:boolean)=>void}){
  type Drag={id:number;page:HTMLElement;box:Box;target:ReturnType<Interaction['capture']>;
    width:number;height:number;start:{x:number;y:number};scale:number;handle:PictureHandle;
    horzOffset:number;vertOffset:number};
  let drag:Drag|undefined;
  let frame:HTMLElement|undefined;
  const doc=pages.ownerDocument,win=doc.defaultView!;
  const selection=(b:Box):Selection=>({kind:'object',focus:{kind:'body',sec:b.sec,para:b.para,offset:0},control:b.control});
  const clear=()=>{frame?.remove();frame=undefined;};
  const paint=(b:Box)=>{
    if(!frame)return;
    Object.assign(frame.style,{left:b.x+'px',top:b.y+'px',width:b.w+'px',height:b.h+'px'});
    // Keep the handle hit areas distinct even when the picture is only a few pixels wide.
    for(const handle of frame.querySelectorAll<HTMLElement>('[data-picture-handle]')){
      const position=pictureHandles.find(item=>item.name===handle.dataset.pictureHandle)!;
      handle.style.left=(b.w+position.x*Math.max(b.w,32))/2+'px';
      handle.style.top=(b.h+position.y*Math.max(b.h,32))/2+'px';
    }
  };
  const draw=(b:Box,canReposition:boolean,handles:boolean)=>{
    const page=pages.querySelector<HTMLElement>(`[data-page="${b.page}"]`);
    if(!page)return;
    frame=doc.createElement('div');frame.className='picture-selection';frame.setAttribute('aria-label','선택한 본문 그림');
    Object.assign(frame.style,{position:'absolute',border:'1px solid #087bbf',boxSizing:'border-box',pointerEvents:'none',zIndex:'3'});
    for(const {name,x,y,cursor,label} of pictureHandles){
      if(!handles)break;
      // Text owns the insertion origin of an inline picture.
      if(!canReposition&&(x<0||y<0))continue;
      const handle=doc.createElement('button');
      handle.type='button';handle.dataset.pictureHandle=name;
      handle.setAttribute('aria-label',`그림 ${label} 크기 조절`);
      handle.title=`드래그하여 ${x&&y?'비율 유지':x?'너비만 변경':'높이만 변경'} · Esc 취소`;
      Object.assign(handle.style,{position:'absolute',transform:'translate(-50%,-50%)',width:'12px',height:'12px',padding:'0',
        border:'1px solid #087bbf',background:'white',pointerEvents:'auto',touchAction:'none',cursor});
      frame.append(handle);
    }
    page.append(frame);paint(b);
  };
  const currentBox=()=>{
    const s=editor.selection;
    if(s.kind!=='object'||s.focus.kind!=='body')return;
    selectedPicture(editor.adapter,s);editor.adapter.assertEditable(s.focus);
    const matches=Array.from(pages.querySelectorAll<HTMLElement>('.page'))
      .flatMap(p=>pictureCanvasBoxes(editor,Number(p.dataset.page)))
      .filter(b=>b.sec===s.focus.sec&&b.para===s.focus.para&&b.control===s.control);
    return matches.length===1?matches[0]:undefined;
  };
  const release=()=>{
    const current=drag;drag=undefined;
    if(current&&pages.hasPointerCapture(current.id))pages.releasePointerCapture(current.id);
  };
  const sync=()=>{
    if(drag&&frame?.parentElement===drag.page){
      try{valid(drag);return;}catch{/* A recreated or hidden page ends the drag. */}
    }
    release();clear();
    if(actions.busy())return;
    try{
      const b=currentBox();
      if(!b)return;
      const props=selectedPicture(editor.adapter,editor.selection).props;
      if(!props.sizeProtect)draw(b,!props.treatAsChar,pictureCanvasPlacement(props).handles);
    }catch{/* Unavailable selection has no handles. */}
  };
  const stop=(error?:unknown)=>{release();sync();if(error)actions.error(error);actions.focus();};
  const valid=(d:Drag)=>{
    if(!isCurrentPointerTarget(d.page,actions.busy(),d.target,()=>editor.capture())||pageScale(d.page)!==d.scale)
      throw Error('문서·선택 또는 배율이 변경되어 그림 크기 조절을 취소했습니다.');
  };
  const pointerFrame=(e:PointerEvent,d:Drag):Resize=>{
    const p=pagePoint(d.page,e.clientX,e.clientY);
    return resizeFrame(d.width,d.height,p.x-d.start.x,p.y-d.start.y,d.handle);
  };
  const validDimensions=(next:Resize)=>[next.width,next.height].every(n=>Number.isInteger(n)&&n>=100&&n<=72000);
  const validOffset=(d:Drag,next:Resize)=>
    (!next.dx||d.horzOffset+next.dx>=0)&&(!next.dy||d.vertOffset+next.dy>=0);

  win.addEventListener('pointerdown',e=>{
    if(drag||e.button!==0||e.shiftKey||e.ctrlKey||e.metaKey||e.altKey)return;
    const target=e.target as Element;
    if(target.closest('.object-grip,[data-textbox-placement]'))return;
    const handle=target.closest<HTMLElement>('[data-picture-handle]'),page=target.closest<HTMLElement>('.page');
    if(!page||!pages.contains(page))return;
    if(handle&&frame?.contains(handle)){e.preventDefault();e.stopImmediatePropagation();}
    try{
      const point=pagePoint(page,e.clientX,e.clientY);
      const b=handle?currentBox():pictureCanvasHit(editor,Number(page.dataset.page),point.x,point.y);
      if(!b)return;
      e.preventDefault();e.stopImmediatePropagation();
      if(actions.busy())throw Error('대화상자·입력 작업을 마친 후 그림을 선택하세요.');
      const s=selection(b),{props}=selectedPicture(editor.adapter,s);
      editor.adapter.assertEditable(s.focus);
      actions.selected?.(!handle);
      if(!handle){editor.selection=s;(actions.selectionChanged??actions.changed)();actions.focus();return;}
      if(props.sizeProtect)throw Error('크기가 보호된 그림입니다.');
      const direction=pictureHandles.find(item=>item.name===handle.dataset.pictureHandle);
      if(!direction||Number(page.dataset.page)!==b.page||(props.treatAsChar&&(direction.x<0||direction.y<0)))return;
      drag={id:e.pointerId,page,box:b,target:editor.capture(),width:props.width,height:props.height,
        horzOffset:props.horzOffset,vertOffset:props.vertOffset,start:point,handle:direction,scale:pageScale(page)};
      pages.setPointerCapture(e.pointerId);
    }catch(error){stop(error);}
  },true);

  win.addEventListener('pointermove',e=>{
    const d=drag;if(!d||e.pointerId!==d.id)return;
    e.preventDefault();e.stopImmediatePropagation();
    try{
      valid(d);
      const next=pointerFrame(e,d);
      if(!validDimensions(next)||!validOffset(d,next)){paint(d.box);return;}
      paint({...d.box,x:d.box.x+next.dx/75,y:d.box.y+next.dy/75,w:next.width/75,h:next.height/75});
    }catch(error){stop(error);}
  },true);

  win.addEventListener('pointerup',e=>{
    const d=drag;if(!d||e.pointerId!==d.id)return;
    e.preventDefault();e.stopImmediatePropagation();
    try{
      valid(d);
      const current=currentBox();
      if(!current||JSON.stringify(current)!==JSON.stringify(d.box))
        throw Error('그림 위치가 변경되었습니다. 다시 선택하세요.');
      const next=pointerFrame(e,d);
      if(!validDimensions(next))throw Error('그림 크기는 1~720pt 범위입니다. 원래 크기를 유지합니다.');
      if(!validOffset(d,next))throw Error('그림을 현재 배치 기준의 시작점 밖으로 늘릴 수 없습니다.');
      release();
      if(next.width!==d.width||next.height!==d.height){
        const change=next.dx||next.dy
          ?{action:'resize-frame' as const,box:d.box,...next}
          :{action:'properties' as const,width:next.width,height:next.height};
        editor.execute({type:'picture',change},d.target);
        actions.changed();actions.focus();
      }else stop();
    }catch(error){stop(error);}
  },true);
  const cancelPointer=(e:PointerEvent)=>{if(drag?.id===e.pointerId)stop();};
  win.addEventListener('pointercancel',cancelPointer,true);
  pages.addEventListener('lostpointercapture',cancelPointer);
  win.addEventListener('blur',()=>{if(drag)stop();});
  win.addEventListener('keydown',e=>{
    if(!drag||e.key==='Shift')return;
    if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();}
    stop();
  },true);
  return {sync};
}
