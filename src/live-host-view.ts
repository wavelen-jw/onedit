import type {LiveBridge} from './live-bridge.js';

// No credentials, document contents or selection are persisted. Call only
// after the server has admitted this actor and replay has completed.
export function mountHostView(live:LiveBridge,origin:string,digest:string){
  const state=live.hostState(),view=document.getElementById('viewport')!;
  const key='onedit:live:view:'+JSON.stringify([origin,state.room,state.documentId,state.actor,state.generation,state.edition,digest]);
  const remember=()=>{
    const now=live.hostState();
    if(now.status!=='online'||now.pending||now.edition!==state.edition||now.generation!==state.generation)return;
    try{sessionStorage.setItem(key,JSON.stringify({at:Date.now(),revision:now.revision,x:view.scrollLeft,y:view.scrollTop}))}catch{}
  };
  if(state.role==='viewer'){
    try{
      const saved=JSON.parse(sessionStorage.getItem(key)??'null');
      sessionStorage.removeItem(key);
      if(saved&&Date.now()-saved.at<300000&&saved.revision===state.revision&&
         Number.isFinite(saved.x)&&Number.isFinite(saved.y))view.scrollTo(saved.x,saved.y);
    }catch{}
    const disable=()=>{
      for(const el of document.querySelectorAll<HTMLButtonElement|HTMLInputElement|HTMLSelectElement>(
        ':is(#toolbar,#format-bar) :is(button,input,select):enabled')){
        if(el.matches('[data-edit-tool="copy"],[data-edit-tool="find"],[data-edit-tool="all"],#print-button,#host-open-button,#review-memos')||
           el.closest('#page-navigation,[data-view-panel]'))continue;
        el.disabled=true;
        el.dataset.viewerDisabled='';
      }
    };
    disable();
    const observer=new MutationObserver(disable);
    for(const bar of document.querySelectorAll('#toolbar,#format-bar'))
      observer.observe(bar,{subtree:true,childList:true,attributeFilter:['disabled']});
  }else{
    let timer=0;
    view.addEventListener("scroll",()=>{
      if(!timer)timer=window.setTimeout(()=>{timer=0;remember()},80);
    },{passive:true});
    window.addEventListener('pagehide',remember);
    document.addEventListener('rhwp:editor-state',remember);
  }
}
