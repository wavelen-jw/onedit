import type {Action,Model} from './live-model.js';
import {element} from './live-elements.js';

type Notice={target:string,original:string,mine:string,current:string,offset:number,revision:number,ids:string[]};

// Only confirmed writes to the same original scalar IDs compete. Never infer
// a collision from identical words or positions in a later document.
export function displaced(history:Action[],model:Model,actor:string,revision:number):Notice|undefined{
  const next=history.at(-1);
  if(next?.type!=='write'||!next.cut.length||next.actor===actor||next.members)return;
  const prior=model.previousOwner(next.group);
  if(!prior)return;
  for(let i=history.length-2;i>=next.base;i--){
    const old=history[i];
    if(old.group!==prior)continue;
    if(old.actor!==actor||old.type!=='write'||old.target!==next.target||old.members)return;
    if(!old.cut.length)continue;
    if(old.cut.length!==next.cut.length||old.cut.some((id,j)=>id!==next.cut[j]))return;
    const atoms=model.fields.get(old.target);
    if(!atoms)return;
    const byId=new Map(atoms.map(a=>[a.id,a.value]));
    const original=old.cut.map(id=>byId.get(id)).join('');
    const mine=atoms.filter(a=>a.owner===prior).map(a=>a.value).join('');
    const visible=model.visible(old.target),winner=visible.filter(a=>a.owner===next.group);
    const current=winner.map(a=>a.value).join('');
    if(!mine||mine===current||!original||!winner.length)return;
    return {target:old.target,original,mine,current,revision,offset:visible.indexOf(winner[0]),ids:winner.map(a=>a.id)};
  }
}

export class ReplacementInbox{
  private items:Notice[]=[];
  private button?:HTMLButtonElement;
  private dialog?:HTMLDivElement;
  clear(){this.items=[];this.button?.remove();this.button=undefined;this.dialog?.remove();this.dialog=undefined}
  add(item:Notice,restore:(n:Notice)=>boolean){
    if(this.items.length>=10)this.items.shift();
    this.items.push(item);
    if(!this.button){
      const button=this.button=document.createElement('button');
      button.id='co-replaced';button.type='button';button.setAttribute('aria-live','polite');
      button.onclick=()=>this.open(restore);
      document.getElementById('co-bar')?.prepend(button);
    }
    this.button.textContent='내 입력 대체됨 '+this.items.length;
  }
  private open(restore:(n:Notice)=>boolean){
    const item=this.items.at(-1);
    if(!item||this.dialog)return;
    const dialog=this.dialog=document.createElement('div');
    dialog.id='co-replacement';dialog.popover='auto';dialog.setAttribute('role','dialog');
    const mine=element('textarea'),current=element('textarea');
    mine.readOnly=current.readOnly=true;
    mine.value=item.mine;current.value=item.current;
    const copy=element('button','내 입력 복사'),apply=element('button','다시 적용'),
      done=element('button','확인'),close=element('button','닫기'),status=element('output');
    status.setAttribute('role','status');
    dialog.append(element('strong','같은 범위에 동료의 입력이 반영됐습니다'),
      element('p',(item.target.startsWith('c')?'표 셀':'본문')+' '+(item.offset+1)+'번째 글자부터 · 원문 '+item.original),
      element('label','내 입력',mine),element('label','반영된 입력',current),status,copy,apply,done,close);
    copy.onclick=async()=>{
      try{await navigator.clipboard.writeText(item.mine);status.textContent='복사했습니다.'}
      catch{mine.focus();mine.select();status.textContent='선택한 문구를 복사하세요.'}
    };
    const dismiss=()=>{
      this.items=this.items.filter(v=>v!==item);
      if(this.button)this.button.textContent='내 입력 대체됨 '+this.items.length;
      dialog.hidePopover();
      if(!this.items.length)this.clear();
    };
    apply.onclick=()=>{
      if(restore(item))dismiss();
      else status.textContent='문서나 연결 상태가 달라졌습니다. 내 입력을 복사해 위치를 확인하세요.';
    };
    done.onclick=dismiss;close.onclick=()=>dialog.hidePopover();
    dialog.ontoggle=()=>{if(dialog.matches(':popover-open'))return;dialog.remove();if(this.dialog===dialog)this.dialog=undefined};
    document.body.append(dialog);dialog.showPopover();
  }
}
