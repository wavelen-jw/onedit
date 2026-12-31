import type {Run} from "./model.js";

// Logical order can run upwards across columns. An empty paragraph, forced
// break or control at the end need not be adjacent to the final visible run.
// Read only the destination page. Never use a cell or text box as body text.
export function endContextHeights(caret:{y:number,height:number}, end:{sec:number,para:number}, runs:readonly Run[]) {
  if (!(caret.height>0)) return 0;
  let last:Run|undefined;
  for (const run of runs) {
    if (run.secIdx!==end.sec || run.paraIdx>end.para || run.cellIdx!==undefined ||
        run.cellPath?.length || run.isTextBox || run.parentParaIdx!==undefined ||
        !run.text.trim() || !(run.h>0)) continue;
    if (!last || run.paraIdx>last.paraIdx ||
        (run.paraIdx===last.paraIdx && run.charStart>=last.charStart)) last=run;
  }
  return last && last.y>caret.y ? (last.y+last.h-caret.y)/caret.height : 0;
}

// All coordinates are CSS pixels in the editor document. The browser reports
// ancestor clipping even when the embedding window is cross-origin.
const caretMargin=16;
export function caretScrollDelta(caret: Pick<DOMRect,'top'|'bottom'>, top:number, bottom:number) {
  if (!(bottom > top && caret.bottom > caret.top)) return 0;
  const padding=Math.min(caretMargin, Math.max(0,(bottom-top-(caret.bottom-caret.top))/2));
  if (caret.top < top + padding) return Math.floor(caret.top - top - padding);
  if (caret.bottom > bottom - padding) return Math.ceil(caret.bottom - bottom + padding);
  return 0;
}

export function keyboardCaretReveal(viewport: HTMLElement, pages: HTMLElement) {
  const win=viewport.ownerDocument.defaultView!;
  // scrollHeight is based on the full iframe. A clipped bottom can make
  // the last line unreachable even when the requested scroll is correct.
  // Extend only the screen scroller, never the document or page boxes.
  let reserve=0, visibility:IntersectionObserver|undefined;
  function setReserve(px:number){
    if(px===reserve)return;
    reserve=px;
    viewport.toggleAttribute("data-caret-scroll-tail",px>0);
    if(!px){
      viewport.style.removeProperty('--caret-scroll-tail');
      visibility?.disconnect();
      visibility=undefined;
      return;
    }
    viewport.style.setProperty('--caret-scroll-tail',px+'px');
    if(!visibility){
      visibility=new win.IntersectionObserver(([entry])=>{
        if(entry?.isIntersecting && entry.intersectionRect.bottom>=entry.boundingClientRect.bottom)
          setReserve(0);
      },{threshold:1});
      visibility.observe(viewport);
    }
  }
  let pending: IntersectionObserver | undefined;
  let stopJump: (()=>void) | undefined;
  return (current:()=>boolean, jump:boolean, contextHeights=0) => {
    stopJump?.();
    pending?.disconnect();
    pending=undefined;
    if (!jump && win === win.top) return;
    let scroll=viewport.scrollTop;
    const correct=(clip?:DOMRectReadOnly)=>{
      if (!current() || !viewport.isConnected || scroll!==viewport.scrollTop) return;
      const caret=pages.querySelector<HTMLElement>('.page > .overlay .caret')?.getBoundingClientRect();
      if (!caret?.height) return;
      const frame=viewport.getBoundingClientRect();
      const start=frame.top+viewport.clientTop;
      const visible=win.visualViewport;
      const top=Math.max(start,clip?.top??0,visible?.offsetTop??0);
      const bottom=Math.min(start+viewport.clientHeight,clip?.bottom??win.innerHeight,
        visible ? visible.offsetTop+visible.height : win.innerHeight);
      // At a column break the last empty line may sit above the preceding
      // body text. Include both only when the complete caret can stay visible.
      const lower=caret.top+contextHeights*caret.height;
      const range=lower>caret.bottom && bottom-top>caret.height+2
        ? {top:caret.top,bottom:Math.min(lower,caret.top+bottom-top-2)} : caret;
      // The insertion point has a measured DOM edge, but the preceding
      // column's logical line height can end just above the painted glyphs.
      // If both fit but there is no room for both normal margins, give the
      // remaining margin to the text and round towards the visible caret.
      const spare=bottom-top-(lower-caret.top);
      const delta=lower>caret.bottom && spare>=0 && spare<2*caretMargin
        ? Math.floor(caret.top-top-Math.max(0,spare-caretMargin))
        : caretScrollDelta(range,top,bottom);
      const target=scroll+delta;
      if(clip && bottom>top){
        const hidden=Math.max(0,Math.ceil(start+viewport.clientHeight-bottom));
        if(reserve || (hidden && delta>0 && target>viewport.scrollHeight-viewport.clientHeight)){
          const naturalMax=viewport.scrollHeight-viewport.clientHeight-reserve;
          setReserve(Math.min(hidden,Math.max(0,Math.ceil(target-naturalMax))));
        }
      }
      if(delta) viewport.scrollTop=target;
      scroll=viewport.scrollTop;
    };
    const measure=()=>{
      if (win===win.top || !win.IntersectionObserver) {
        correct();
        return;
      }
      // Obtain a fresh cross-origin clip, including after the host changes size.
      pending?.disconnect();
      const observer=new win.IntersectionObserver(([entry])=>{
        observer.disconnect();
        if (pending!==observer) return;
        pending=undefined;
        if(entry?.isIntersecting) correct(entry.intersectionRect);
      });
      pending=observer;
      observer.observe(viewport);
    };
    if (!jump || !win.ResizeObserver) {
      if (win===win.top || !win.IntersectionObserver) win.requestAnimationFrame(()=>correct());
      else measure();
      return;
    }

    // Only document jumps can span a host resize, delayed reflow or restored
    // scroll position. Yield immediately to any subsequent user navigation.
    const events=new AbortController();
    const options={capture:true,passive:true,signal:events.signal};
    let frame=0;
    const stop=()=>{
      if(stopJump!==stop)return;
      stopJump=undefined;
      events.abort();
      resize.disconnect();
      pending?.disconnect();
      pending=undefined;
      win.cancelAnimationFrame(frame);
      win.clearTimeout(deadline);
    };
    const refresh=()=>{
      if(frame || events.signal.aborted)return;
      frame=win.requestAnimationFrame(()=>{
        frame=0;
        if(!current() || !viewport.isConnected){stop();return;}
        scroll=viewport.scrollTop;
        measure();
      });
    };
    const resize=new win.ResizeObserver(refresh);
    const deadline=win.setTimeout(stop,900);
    stopJump=stop;
    for(const type of ['wheel','pointerdown','touchstart','keydown','blur'])
      win.addEventListener(type,stop,options);
    viewport.addEventListener('scroll',()=>{
      if(viewport.scrollTop!==scroll)refresh();
    },options);
    resize.observe(viewport);
    resize.observe(pages);
    measure();
  };
}
