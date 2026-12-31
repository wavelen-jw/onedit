import { acquireEditorPointerFocus } from "./editor-popup-focus.js";
import { huPerPixel } from "./layout-units.js";
import { paintedAboveDrawing } from './object-hit-point.js';
import type { Interaction } from './interaction.js';
import { cellPictureBoxes } from "./inline-cell-picture.js";
import { selectedPicture, pictureEditOptions, squareRotationFrame, pictureCanvasPlacement, pictureLayoutBoxes, type PictureLayoutBox } from './pictures.js';
import { isCurrentPointerTarget } from './integration/a-format-input-guard.js';
import { pagePoint, pageScale } from './integration/a-view-menu.js';
import type { Selection } from './model.js';
import { selectedBodyTextbox, textboxPaperOffsets, type ShapeTarget } from './shapes.js';
import { registerPageChrome } from './page-layers.js';
type Box = PictureLayoutBox;
export function pictureCanvasBoxes(editor:Interaction,page:number):Box[] {
  return pictureLayoutBoxes(editor.adapter,page);
}
export function pictureCanvasHit(editor:Interaction,page:number,x:number,y:number):Box|undefined {
  const contains=(c:{x:number;y:number;w:number;h:number})=>x>=c.x&&x<=c.x+c.w&&y>=c.y&&y<=c.y+c.h;
  const candidates=pictureLayoutBoxes(editor.adapter,page,{x,y}).filter(b=>b.click&&contains(b));
  if(candidates.length!==1)return;
  const b=candidates[0];
  // Preserve existing behavior for tables, tied planes and ambiguous owners.
  const layout=editor.adapter.readModel('getPageControlLayout',page).controls??[];
  const owner=layout.find((c:any)=>c.type==='image'&&!c.cellPath?.length&&!c.path?.length&&!c.headerFooter&&!c.noteRef&&c.secIdx===b.sec&&c.paraIdx===b.para&&c.controlIdx===b.control);
  if(!owner)return;
  const others=layout.filter((c:any)=>c!==owner&&!paintedAboveDrawing(owner,c));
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
type CanvasTarget = {
  box: Box;
  props: Record<string,any>;
  shape?: ShapeTarget;
  cell?: boolean;
  handles: boolean;
  canReposition: boolean;
  unitsPerPixel: number;
};

function resizeFrame(width:number,height:number,dw:number,dh:number,handle:PictureHandle,keepRatio:boolean):Resize{
  dw*=handle.x;dh*=handle.y;
  if(keepRatio&&handle.x&&handle.y){
    const scale=1+(dw*width+dh*height)/(width*width+height*height);
    const w=Math.round(width*scale),h=Math.round(height*scale);
    return {width:w,height:h,dx:handle.x<0?width-w:0,dy:handle.y<0?height-h:0};
  }
  const w=Math.round(width+dw),h=Math.round(height+dh);
  return {width:w,height:h,dx:handle.x<0?width-w:0,dy:handle.y<0?height-h:0};
}

export function mountPictureCanvas(pages:HTMLElement,editor:Interaction,actions:{busy:()=>boolean;changed:()=>void;selectionChanged?:()=>void;focus:()=>void;error:(e:unknown)=>void;selected?:(selecting:boolean)=>void}){
  type Drag={id:number;page:HTMLElement;object:CanvasTarget;target:ReturnType<Interaction['capture']>;
    start:{x:number;y:number};scale:number;handle:PictureHandle};
  let drag:Drag|undefined;
  let frame:HTMLElement|undefined;
  const doc=pages.ownerDocument,win=doc.defaultView!;
  const selection=(b:Box):Selection=>({kind:'object',focus:{kind:'body',sec:b.sec,para:b.para,offset:0},control:b.control});
  const clear=()=>{frame?.remove();frame=undefined;};
  const paint=(b:Box)=>{
    if(!frame)return;
    Object.assign(frame.style,{left:b.x+'px',top:b.y+'px',width:b.w+'px',height:b.h+'px'});
    // Keep the handle hit areas distinct even when the picture is only a few pixels wide.
    for(const handle of frame.querySelectorAll<HTMLElement>('[data-picture-handle],[data-textbox-handle]')){
      const position=pictureHandles.find(item=>item.name===(handle.dataset.pictureHandle??handle.dataset.textboxHandle))!;
      handle.style.left=(b.w+position.x*Math.max(b.w,32))/2+'px';
      handle.style.top=(b.h+position.y*Math.max(b.h,32))/2+'px';
    }
  };
  const draw=({box:b,canReposition,handles,shape,cell}:CanvasTarget)=>{
    const page=pages.querySelector<HTMLElement>(`[data-page="${b.page}"]`);
    if(!page)return;
    const name=shape?'글상자':'그림';
    frame=doc.createElement('div');frame.className=shape?'textbox-selection':'picture-selection';frame.setAttribute('aria-label',`선택한 ${cell?'셀':'본문'} ${name}`);
    Object.assign(frame.style,{position:'absolute',border:'1px solid #087bbf',boxSizing:'border-box',pointerEvents:'none',zIndex:shape?'6':'3'});
    for(const {name,x,y,cursor,label} of pictureHandles){
      if(!handles)break;
      // Only an object with verified offsets can move its starting edges.
      if(!canReposition&&(x<0||y<0))continue;
      const handle=doc.createElement('button');
      handle.type='button';
      if(shape)handle.dataset.textboxHandle=name;
      else handle.dataset.pictureHandle=name;
      handle.setAttribute('aria-label',`${shape?'글상자':'그림'} ${label} 크기 조절`);
      handle.title=`드래그하여 ${x&&y?(shape?'너비와 높이 변경':'비율 유지'):x?'너비만 변경':'높이만 변경'} · Esc 취소`;
      Object.assign(handle.style,{position:'absolute',transform:'translate(-50%,-50%)',width:'12px',height:'12px',padding:'0',
        border:'1px solid #087bbf',background:'white',pointerEvents:'auto',touchAction:'none',cursor});
      // Toolbar button minimums can otherwise overlap the next handle or
      // hide the border of a small inline picture.
      if(!shape)Object.assign(handle.style,{minWidth:'0',minHeight:'0',boxSizing:'border-box'});
      frame.append(handle);
    }
    registerPageChrome(page,frame);page.append(frame);paint(b);
  };
  const currentTarget=():CanvasTarget|undefined=>{
    // Keep editing text until a handle is actually dragged. A textbox text
    // caret carries its body owner and control, even after save/reopening.
    const current=editor.selection;
    const focus=current.focus;
    const fromText = current.kind==='caret' && focus.kind==='cell' && focus.textbox;
    const s:Selection=fromText
      ? {kind:'object', focus:{kind:'body',sec:focus.sec,para:focus.para,offset:0},control:focus.control}
      : current;
    if(s.kind!=='object')return;
    const a=editor.adapter;
    a.assertEditable(s.focus);
    const pageIndices=Array.from(pages.querySelectorAll<HTMLElement>('.page')).map(p=>Number(p.dataset.page));
    if(s.focus.kind==='cell'){
      // The cell path and the final object slot must match. Never use a
      // body control with the same numeric index or infer an anchor from a
      // point inside the table. Cell edges stay fixed at their layout anchor.
      const row=selectedPicture(a,s);
      if(!row.cellPath || !pictureEditOptions(row.props).resize)return;
      const {sec,para,control,props}=row;
      const matches=cellPictureBoxes(a,{sec,para,control,path:row.cellPath},pageIndices);
      if(matches.length!==1)return;
      const {pageIndex:page,x,y,width:w,height:h}=matches[0];
      const unitsPerPixel=huPerPixel(a.presentationDpi());
      if(Math.abs(w-props.width/unitsPerPixel)>.11||Math.abs(h-props.height/unitsPerPixel)>.11)return;
      return {box:{page,x,y,w,h,sec,para,control,click:true},props,cell:true,
        handles:true,canReposition:false,unitsPerPixel};
    }
    if(s.focus.kind!=='body')return;
    const shape=selectedBodyTextbox(a,s);
    if(shape){
      if(shape.reason)return;
      const {props,target}=shape, unitsPerPixel=huPerPixel(a.presentationDpi());
      const id=JSON.stringify([target.sec,target.para,target.control]);
      const matches=pageIndices.flatMap(page=>(a.readModel('getPageControlLayout',page).controls??[])
        .filter((b)=>b.type==='shape'&&JSON.stringify(b.stableIndex)===id&&
          !b.cellPath?.length&&!b.path?.length&&!b.headerFooter&&!b.noteRef&&
          [b.x,b.y,b.w,b.h].every(Number.isFinite)&&b.w>0&&b.h>0&&
          Math.abs(b.w-props.width/unitsPerPixel)<=.11&&Math.abs(b.h-props.height/unitsPerPixel)<=.11)
        .map(({x,y,w,h})=>({x,y,w,h,page,sec:target.sec,para:target.para,control:target.control,click:false})));
      if(matches.length===1)return {box:matches[0],props,shape:target,handles:true,
        canReposition:!!textboxPaperOffsets(props),unitsPerPixel};
      return;
    }
    if(fromText)return;
    const {props}=selectedPicture(a,s);
    const matches=pageIndices.flatMap(page=>pictureCanvasBoxes(editor,page))
      .filter(b=>b.sec===s.focus.sec&&b.para===s.focus.para&&b.control===s.control);
    if(matches.length===1&&pictureEditOptions(props).resize){
      const placement=pictureCanvasPlacement(props);
      return {box:matches[0],props,handles:placement.handles||!!props.rotationAngle,
        canReposition:!props.treatAsChar&&placement.handles,unitsPerPixel:75};
    }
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
      const object=currentTarget();
      if(object)draw(object);
    }catch{/* Unavailable selection has no handles. */}
  };
  const stop=(error?:unknown)=>{release();sync();if(error)actions.error(error);actions.focus();};
  const valid=(d:Drag)=>{
    if(!isCurrentPointerTarget(d.page,actions.busy(),d.target,()=>editor.capture())||pageScale(d.page)!==d.scale)
      throw Error('문서·선택 또는 배율이 변경되어 개체 크기 조절을 취소했습니다.');
  };
  const pointerFrame=(e:PointerEvent,d:Drag):Resize=>{
    const p=pagePoint(d.page,e.clientX,e.clientY);
    const {props,unitsPerPixel,shape}=d.object;
    const next=resizeFrame(props.width,props.height,(p.x-d.start.x)*unitsPerPixel,
      (p.y-d.start.y)*unitsPerPixel,d.handle,!shape);
    if(!shape&&squareRotationFrame(props)){
      if(!d.handle.x)next.width=next.height;
      if(!d.handle.y)next.height=next.width;
    }
    return next;
  };
  const validDimensions=(d:Drag,{width,height}:Resize)=>{
    const {shape,props}=d.object, min=shape?200:100;
    return [width,height].every(n=>Number.isInteger(n)&&n>=min&&n<=72000)&&
      (!shape||width>props.tbMarginLeft+props.tbMarginRight);
  };
  const validOffset=(d:Drag,next:Resize)=>{
    const {props,shape}=d.object;
    return [[props.horzOffset,next.dx],[props.vertOffset,next.dy]].every(([offset,delta])=>
      !delta||(offset+delta>=0&&(!shape||offset+delta<=72000)));
  };

  win.addEventListener('pointerdown',e=>{
    if(drag||e.button!==0||e.shiftKey||e.ctrlKey||e.metaKey||e.altKey)return;
    const target=e.target as Element;
    if(target.closest('.object-grip,[data-textbox-placement]'))return;
    const handle=target.closest<HTMLElement>('[data-picture-handle],[data-textbox-handle]'),page=target.closest<HTMLElement>('.page');
    if(!page||!pages.contains(page))return;
    if(handle){
      if(!frame?.contains(handle))return;
      e.preventDefault();e.stopImmediatePropagation();
    }
    try{
      const point=pagePoint(page,e.clientX,e.clientY);
      const object=handle?currentTarget():undefined;
      const b=handle?object?.box:pictureCanvasHit(editor,Number(page.dataset.page),point.x,point.y);
      if(!b)return;
      e.preventDefault();e.stopImmediatePropagation();
      if(actions.busy())throw Error('대화상자·입력 작업을 마친 후 개체를 선택하세요.');
      actions.selected?.(!handle);
      if(!handle){
        const s=selection(b);
        selectedPicture(editor.adapter,s);editor.adapter.assertEditable(s.focus);
        editor.finishSelection(s);acquireEditorPointerFocus(doc,e);
        (actions.selectionChanged??actions.changed)();actions.focus();return;
      }
      const direction=pictureHandles.find(item=>item.name===(handle.dataset.pictureHandle??handle.dataset.textboxHandle));
      if(!object?.handles||!direction||Number(page.dataset.page)!==b.page||
          (!object.canReposition&&(direction.x<0||direction.y<0)))return;
      acquireEditorPointerFocus(doc,e);
      drag={id:e.pointerId,page,object,target:editor.capture(),start:point,handle:direction,scale:pageScale(page)};
      pages.setPointerCapture(e.pointerId);
    }catch(error){stop(error);}
  },true);

  win.addEventListener('pointermove',e=>{
    const d=drag;if(!d||e.pointerId!==d.id)return;
    e.preventDefault();e.stopImmediatePropagation();
    try{
      valid(d);
      const next=pointerFrame(e,d);
      const {box,unitsPerPixel:u}=d.object;
      if(!validDimensions(d,next)||!validOffset(d,next)){paint(box);return;}
      paint({...box,x:box.x+next.dx/u,y:box.y+next.dy/u,w:next.width/u,h:next.height/u});
    }catch(error){stop(error);}
  },true);

  win.addEventListener('pointerup',e=>{
    const d=drag;if(!d||e.pointerId!==d.id)return;
    e.preventDefault();e.stopImmediatePropagation();
    try{
      valid(d);
      const current=currentTarget();
      const {box,props,shape}=d.object;
      if(!current||JSON.stringify(current.box)!==JSON.stringify(box))
        throw Error('개체 위치가 변경되었습니다. 다시 선택하세요.');
      const next=pointerFrame(e,d);
      if(!validDimensions(d,next))throw Error(shape?'글상자는 안쪽 여백을 포함해 2~720pt 범위에서 조절하세요.':'그림 크기는 1~720pt 범위입니다. 원래 크기를 유지합니다.');
      if(!validOffset(d,next))throw Error('개체를 현재 배치 기준의 시작점 밖으로 늘릴 수 없습니다.');
      release();
      if(next.width!==props.width||next.height!==props.height){
        const {width,height,dx,dy}=next;
        if(shape){
          const layout={...(dx&&{horzOffset:props.horzOffset+dx}),...(dy&&{vertOffset:props.vertOffset+dy})};
          const textFocus = d.target.selection.focus;
          const inText = d.target.selection.kind === 'caret' && textFocus.kind === 'cell' && textFocus.textbox;
          if(inText) {
            if (textFocus.sec!==shape.sec || textFocus.para!==shape.para || textFocus.control!==shape.control)
              throw Error("글상자 위치가 변경되어 크기 조절을 취소했습니다.");
            editor.finishSelection(selection(box));
          }
          editor.execute({type:'shape-size',change:{target:shape,width,height,layout}},inText?editor.capture():d.target);
        }else{
          const change=dx||dy
            ?{action:'resize-frame' as const,box,...next}
            :{action:'properties' as const,width,height};
          editor.execute({type:'picture',change},d.target);
        }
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
