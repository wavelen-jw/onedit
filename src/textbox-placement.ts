import { HU_PER_CSS_PX } from "./layout-units.js";
import type {Interaction} from "./interaction.js";
import {sameFormatTarget} from "./integration/a-format-input-guard.js";
import {pagePoint, pageScale} from "./integration/a-view-menu.js";
import {registerPageChrome} from "./page-layers.js";
import type {TextboxInsert} from "./shapes.js";

const defaultSizeHu = 8504;
type Point = {x:number; y:number};

/** Slash and keyboard insertion share the same paper placement as a click. */
export function textboxAtCaret(editor:Interaction):TextboxInsert {
  const {adapter,selection}=editor;
  const r=adapter.rect(selection.focus), page=r.pageIndex;
  const bounds=adapter.readLayout("getPageInfo",page);
  const pageWidth=Math.round(bounds.width*HU_PER_CSS_PX), pageHeight=Math.round(bounds.height*HU_PER_CSS_PX);
  const width=Math.min(18000,pageWidth),height=Math.min(5400,pageHeight);
  const x=Math.min(pageWidth-width,Math.max(0,Math.round(r.x*HU_PER_CSS_PX)));
  const y=Math.min(pageHeight-height,Math.max(0,Math.round(r.y*HU_PER_CSS_PX)));
  return {width,height,paper:{page,x,y}};
}

export function startTextboxPlacement(
  editor: Interaction,
  doc: Document,
  busy: () => boolean,
  apply: (change: TextboxInsert, target: ReturnType<Interaction["capture"]>) => void,
  focus: () => void,
  error: (reason: unknown) => void,
) {
  const win=doc.defaultView!;
  const target=editor.capture();
  const s=target.selection;
  if (s.kind!=="table" && !(s.kind==="caret" && s.focus.kind==="body")) throw Error("본문 입력 위치를 선택하세요.");
  const pages=doc.getElementById("pages");
  if (!pages) throw Error("문서 용지를 확인할 수 없습니다.");
  const rendered=".page[data-page]:not([data-render-pending])";
  const surfaces=new Map<HTMLElement,HTMLDivElement>();
  const viewStatus=doc.getElementById("view-status");
  const zoom=viewStatus?.dataset.viewZoom;
  const preview=doc.createElement("div");
  preview.hidden=true;
  Object.assign(preview.style,{position:"absolute",border:"1px dashed #087bbf",boxSizing:"border-box",pointerEvents:"none"});
  const guide=doc.createElement("div");
  guide.id="textbox-placement-guide";
  guide.textContent="글상자를 놓을 곳을 클릭하거나 끌어 주세요. Enter로 바로 삽입 · Esc로 취소";
  guide.setAttribute("role","status");
  doc.body.append(guide);
  const life=new AbortController();
  const options={capture:true,signal:life.signal};
  let start:{point:Point; pointer:number; page:HTMLElement; surface:HTMLDivElement; scale:number}|undefined;
  const observer=new MutationObserver(sync);
  const stop=()=>{
    life.abort();
    observer.disconnect();
    guide.remove();
    for (const surface of surfaces.values()) surface.remove();
    surfaces.clear();
    start=undefined;
  };
  const current=()=>!busy()&&sameFormatTarget(target,editor.capture())&&viewStatus?.dataset.viewZoom===zoom;
  const validPage=(page:HTMLElement)=>page.parentElement===pages&&page.matches(rendered);
  function sync() {
    if (life.signal.aborted) return;
    if (!current() || (start && (!validPage(start.page) || start.surface.parentElement!==start.page))) {
      stop();
      return;
    }
    for (const [page,surface] of surfaces) {
      if (validPage(page)&&surface.parentElement===page) continue;
      surface.remove();
      surfaces.delete(page);
    }
    for (const page of pages!.querySelectorAll<HTMLElement>(`:scope > ${rendered}`)) {
      if (surfaces.has(page)) continue;
      const surface=doc.createElement("div");
      surface.dataset.textboxPlacement="";
      Object.assign(surface.style,{position:"absolute",inset:"0",zIndex:"8",cursor:"crosshair",touchAction:"none"});
      registerPageChrome(page,surface);
      page.append(surface);
      surfaces.set(page,surface);
      surface.addEventListener("lostpointercapture",stop,options);
    }
  }
  const reject=(reason:unknown)=>{stop();focus();error(reason);};
  const point=(page:HTMLElement,e:PointerEvent)=>pagePoint(page,e.clientX,e.clientY);
  const drawingIsCurrent=(draw:NonNullable<typeof start>)=>current()&&validPage(draw.page)&&
    draw.surface.parentElement===draw.page&&Math.abs(pageScale(draw.page)-draw.scale)<0.0001;
  const consume=(e:Event)=>{e.preventDefault();e.stopImmediatePropagation();};
  function rectangle(from:Point,to:Point) {
    return {x:Math.min(from.x,to.x),y:Math.min(from.y,to.y),w:Math.abs(to.x-from.x),h:Math.abs(to.y-from.y)};
  }
  win.addEventListener("pointerdown",e=>{
    const page=(e.target as Element)?.closest<HTMLElement>(".page");
    const surface=page&&surfaces.get(page);
    if (e.button!==0 || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || !page || !surface ||
        !surface.contains(e.target as Node)){
      stop();return;
    }
    consume(e);
    try {
      const draw={point:point(page,e),pointer:e.pointerId,page,surface,scale:pageScale(page)};
      if (!drawingIsCurrent(draw)) throw Error("문서나 표 선택이 변경됐습니다. 글상자를 다시 선택하세요.");
      start=draw;
      preview.hidden=true;
      surface.append(preview);
      surface.setPointerCapture(e.pointerId);
    } catch (reason) {reject(reason);}
  },options);
  win.addEventListener("pointermove",e=>{
    if (e.pointerId!==start?.pointer) return;
    consume(e);
    try {
      if (!drawingIsCurrent(start)) {stop();return;}
      const {x,y,w,h}=rectangle(start.point,point(start.page,e));
      preview.hidden=false;
      Object.assign(preview.style,{left:x+"px",top:y+"px",width:w+"px",height:h+"px"});
    } catch (reason) {reject(reason);}
  },options);
  win.addEventListener("pointerup",e=>{
    if (e.pointerId!==start?.pointer) return;
    consume(e);
    try {
      if (!drawingIsCurrent(start)) throw Error("문서나 표 선택이 변경됐습니다. 글상자를 다시 선택하세요.");
      const {page,scale,point:from}=start;
      const pageIndex=Number(page.dataset.page);
      const dimensions=editor.adapter.readLayout("getPageInfo",pageIndex);
      const inside=({x,y}:Point)=>x>=0&&y>=0&&x<=dimensions.width&&y<=dimensions.height;
      const finish=point(page,e);
      if (!inside(from)||!inside(finish)) throw Error("글상자 전체가 용지 안에 들어오게 놓으세요.");
      const {x,y,w,h}=rectangle(from,finish);
      const click=Math.hypot(w,h)*scale<3;
      const change={width:click?defaultSizeHu:Math.round(w*HU_PER_CSS_PX),height:click?defaultSizeHu:Math.round(h*HU_PER_CSS_PX),
        paper:{page:pageIndex,x:Math.round((click?from.x:x)*HU_PER_CSS_PX),y:Math.round((click?from.y:y)*HU_PER_CSS_PX)}};
      stop();
      apply(change,target);
      focus();
    } catch (reason) {reject(reason);}
  },options);
  win.addEventListener("pointercancel",stop,options);
  // Closing the input menu moves focus between elements in this window.
  // Only losing the window itself cancels paper placement.
  win.addEventListener("blur",stop,{signal:life.signal});
  win.addEventListener("keydown",e=>{
    if (e.key==="Enter"&&!start&&!e.isComposing&&e.keyCode!==229&&!e.altKey&&!e.shiftKey&&!e.metaKey&&!e.ctrlKey){
      consume(e);
      try {
        if(!current()) throw Error("문서가 변경되었습니다. 다시 글상자를 선택하세요.");
        const change=textboxAtCaret(editor);
        stop();apply(change,target);focus();
      }catch (reason){reject(reason);}
    } else if (e.key==="Escape"&&!e.isComposing&&e.keyCode!==229){
      consume(e);stop();focus();
    } else if (!e.isComposing && !["Shift","Control","Alt","Meta"].includes(e.key)) stop();
  },options);
  observer.observe(pages,{childList:true,subtree:true,attributes:true,attributeFilter:["data-render-pending"]});
  sync();
  return {stop,sync};
}
