import {canRetryFontSupply, fontRecoveryDetails, fontSupplyRevision, retryFailedFontSupply} from './font-provider.js';

/** Recheck only failed faces. No permission prompts or document commands. */
export function fontRecoveryAction(doc:Document, options:{
  blocked?:()=>boolean;
  announce?:(message:string)=>void;
}={}) {
  const button=doc.createElement('button');
  button.type='button';
  button.textContent='글꼴 다시 불러오기';
  let busy=false,revision=-1;
  function sync(){
    const next=fontSupplyRevision();
    if(revision!==next){
      revision=next;
      button.hidden=!canRetryFontSupply();
      button.title=button.hidden?'':fontRecoveryDetails().join('\n');
    }
    if(!button.hidden){
      const disabled=busy || !!options.blocked?.();
      if(button.disabled!==disabled)button.disabled=disabled;
    }
  }
  button.onclick=async()=>{
    if(busy||options.blocked?.()||!canRetryFontSupply())return;
    busy=true;
    button.setAttribute("aria-busy","true");
    button.textContent = "글꼴을 불러오는 중…";
    options.announce?.("글꼴을 다시 불러오고 있습니다.");
    sync();
    try {
      await retryFailedFontSupply();
      options.announce?.(canRetryFontSupply()
        ? '일부 글꼴을 불러오지 못했습니다. 환경 설정에서 글꼴 진단을 확인하세요.'
        : '글꼴을 다시 불러왔습니다.');
    } catch {
      options.announce?.('글꼴을 다시 불러오지 못했습니다.');
    } finally {
      busy=false;
      button.removeAttribute("aria-busy");
      button.textContent = "글꼴 다시 불러오기";
      sync();
    }
  };
  sync();
  return {button,sync};
}
