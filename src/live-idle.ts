import type {LiveState} from './ai-host-v1/wire.js';

const minute=60_000, awayAfter=10*minute, warnAfter=30*minute;
type State=NonNullable<LiveState['idle']>;
type Hooks={
  active:()=>boolean;
  protected:()=>boolean;
  send:(type:'activity'|'idleHold'|'idleSafe'|'away'|'idlePark')=>void;
  status:()=>void;
  park:()=>void;
  wake:()=>void;
};

// Only created for an authenticated Host room advertising idleV1. Keep this
// separate from socket liveness: remote edits and probes are not user input.
export class LiveIdle {
  state:State='active';
  private last=Date.now();
  private sent=this.last;
  private next=0;
  private deadline=0;
  private hold=false;
  private notice?:HTMLElement;
  private dialog?:HTMLDialogElement;
  private readonly listeners=new AbortController();
  constructor(private hooks:Hooks){
    const signal=this.listeners.signal;
    // Scroll intent, not 'scroll': remote reflow and cursor following can
    // move the viewport programmatically. Never send a coordinate or key.
    for(const type of ['pointerdown','keydown','beforeinput','wheel','touchstart','paste','compositionstart','compositionend']){
      window.addEventListener(type,e=>{
        if(!e.isTrusted)return;
        if(this.dialog){
          // The wake gesture cannot be applied as an edit at the old caret.
          if(e.cancelable)e.preventDefault();
          e.stopImmediatePropagation();
          if(!this.waking&&(e.type!=='keydown'||!(e as KeyboardEvent).repeat))this.wake();
          return;
        }
        if(this.notice?.contains(e.target as Node)&&e.type!=='wheel')return;
        this.activity();
      },{capture:true,signal,passive:false});
    }
    document.addEventListener('visibilitychange',()=>{
      if(!this.blocked&&this.hooks.active()){
        if(document.hidden)this.updateHold(this.unsafe());
        else this.tick(true);
      }
    },{signal});
  }
  get blocked(){return !!this.dialog}
  get waking(){return this.state==='resuming'}
  // The editor owns IME state. Browsers may finish composition without a trusted end event.
  private unsafe(){return this.hooks.protected()}
  private updateHold(value:boolean){
    if(value===this.hold)return;
    this.hold=value;
    this.hooks.send(value?'idleHold':'idleSafe');
  }
  private change(state:State){
    if(state===this.state)return;
    this.state=state;
    this.hooks.status();
  }
  private clearNotice(){
    this.deadline=0;
    this.notice?.remove();this.notice=undefined;
  }
  activity(){
    const now=Date.now();
    this.last=now;
    if(this.hooks.active()&&(this.state!=='active'||now-this.sent>=15_000)){
      this.hooks.send('activity');
      this.sent=now;
    }
    this.clearNotice();
    this.change('active');
  }
  // An idle tab sends no periodic traffic. Flush a coalesced final gesture
  // once, so server-side background sweeps see the same inactivity period.
  tick(force=false){
    if(this.blocked||!this.hooks.active())return;
    const now=Date.now();
    if(!force&&now<this.next)return;
    this.next=now+1000;
    const elapsed=now-this.last;
    if(this.sent!==this.last&&elapsed>=15_000&&elapsed<awayAfter){
      this.hooks.send('activity');this.sent=this.last;
    }
    if(elapsed>=awayAfter&&this.state==='active'){
      this.hooks.send('away');this.change('away');
    }
    // Static information windows have no unfinished work to protect.
    if(elapsed>=warnAfter)for(const id of ['product-info','shortcut-results']){
      const d=document.getElementById(id);
      if(d instanceof HTMLDialogElement&&d.open)d.close();
    }
    if(elapsed>=minute||this.hold){
      this.updateHold(this.unsafe());
      if(this.hold){
        if(this.notice){this.clearNotice();this.change('away')}
        return;
      }
    }
    if(elapsed<warnAfter)return;
    if(!this.notice){
      const notice=this.notice=document.createElement('section');
      notice.id='co-idle-notice';notice.setAttribute('role','status');
      const text=document.createElement('span'),stay=document.createElement('button');
      stay.type='button';stay.id='co-stay';stay.textContent='계속 참여';
      stay.onclick=()=>this.activity();
      notice.append(text,stay);document.body.append(notice);
      this.deadline=now+minute;
      this.change('warning');
    }
    if(now>=this.deadline){
      this.hooks.send('idlePark');
      this.park();
      this.hooks.park();
      return;
    }
    this.notice.firstElementChild!.textContent=Math.ceil((this.deadline-now)/1000)+'초 후 이 창의 공동편집 연결을 잠시 끊습니다.';
  }
  warning(){
    if(this.blocked||!this.hooks.active())return;
    // A final activity can cross a server warning in transit.
    if(Date.now()-this.last<warnAfter){
      this.hooks.send('activity');this.sent=this.last;
    }else this.tick(true);
  }
  park(full=false,failed=false){
    this.clearNotice();
    if(!this.dialog){
      const d=this.dialog=document.createElement('dialog');
      d.id='co-idle-paused';d.setAttribute('aria-labelledby','co-idle-message');
      const text=document.createElement('p'),button=document.createElement('button');
      text.id='co-idle-message';button.id='co-idle-resume';button.type='button';
      button.onclick=()=>this.wake();d.oncancel=e=>e.preventDefault();
      d.append(text,button);document.body.append(d);d.showModal();
    }
    this.dialog.firstElementChild!.textContent=failed?'다시 연결하지 못했습니다. 로그인과 연결 상태를 확인하고 다시 시도하세요.':full?'참여 인원이 가득 찼습니다. 잠시 후 다시 시도하세요.':
      '오랫동안 활동이 없어 연결을 잠시 끊었습니다. 문서는 계속 공유됩니다.';
    const b=this.dialog.lastElementChild as HTMLButtonElement;
    b.disabled=false;b.textContent=full||failed?'다시 시도':'다시 참여';
    this.change(full?'full':'parked');
  }
  private wake(){
    if(!this.dialog||this.waking)return;
    this.dialog.firstElementChild!.textContent='참여 권한과 최신 문서를 확인하고 있습니다.';
    (this.dialog.lastElementChild as HTMLButtonElement).disabled=true;
    if(!navigator.onLine){this.park(false,true);return}
    this.change('resuming');
    this.hooks.wake();
  }
  // Called synchronously after validating ready and before replay. Releasing
  // the modal lets the existing reconciliation project the current selection.
  joined(){
    this.hold=false;
    if(this.blocked){
      this.last=this.sent=Date.now();this.state='active';
      this.dialog!.close();this.dialog!.remove();this.dialog=undefined;
    }
    else if(this.state!=='active')this.hooks.send('away');
    this.next=0;
  }
  dispose(){
    this.listeners.abort();
    this.clearNotice();
    this.dialog?.close();this.dialog?.remove();this.dialog=undefined;
  }
}
