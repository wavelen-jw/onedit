import type {ZoomMode} from '../paper-fit.js';
import type {Selection} from '../model.js';
import {need} from './contract.js';

type View={zoom():number;mode():ZoomMode;setZoom(value:number,mode:ZoomMode):void;viewport:HTMLElement};
let current:View|undefined;
export function registerTransferView(view:View){current=view}

type Ticket={origin:string;live:boolean;documentId:string;version:string;sha256:string};
type PositionSnapshot={selection:Selection;top:number;left:number;zoom:number;mode?:ZoomMode};
type Take=(ticket:Ticket)=>PositionSnapshot|undefined;
const prefix='__onedit_view_';

// Only sibling editors in one host page can exchange a location. No storage,
// document text, serialized editor commands or host-supplied coordinates.
export function publishView(ticket:Ticket,selection:Selection,stillCurrent:()=>boolean){
 const token=crypto.randomUUID(),key=prefix+token,expiresAt=Date.now()+30000;
 const snapshot=current?{selection:structuredClone(selection),top:current.viewport.scrollTop,
  left:current.viewport.scrollLeft,zoom:current.zoom(),mode:current.mode()}:undefined;
 const clear=()=>{clearTimeout(timer);Reflect.deleteProperty(window,key)};
 const timer=setTimeout(clear,30000);
 const take:Take=other=>{
  clear();
  need(Date.now()<expiresAt&&ticket.origin===other.origin&&other.live!==ticket.live&&
   ticket.documentId===other.documentId&&ticket.version===other.version&&ticket.sha256===other.sha256&&stillCurrent(),
   'STALE_DOCUMENT','원본이나 편집 상태가 바뀌었습니다.');
  return snapshot;
 };
 Object.defineProperty(window,key,{value:take,configurable:true});
 return {token,clear};
}

export function takeView(token:string,ticket:Ticket,select:(selection:Selection)=>boolean){
 for(let i=0;i<parent.length;i++){
  const sibling=parent.frames[i];
  if(sibling===window)continue;
  let take:Take|undefined;
  try{if(sibling.location.origin===location.origin)take=Reflect.get(sibling,prefix+token)}catch{continue}
  if(typeof take!=='function')continue;
  let snap:PositionSnapshot|undefined;
  try{snap=structuredClone(take(ticket))}catch{need(false,"STALE_DOCUMENT","전환 전 문서를 다시 확인하세요.");return false}
  if(!snap||!current||!select(snap.selection))return false;
  // A fitted percentage is a measurement of the source viewport, not a
  // manual zoom. Older sibling frames only supplied that measurement.
  const mode=snap.mode==="width"||snap.mode==="page"?snap.mode:"custom";
  current.setZoom(snap.zoom,mode);
  current.viewport.scrollTo({top:snap.top,left:snap.left,behavior:'instant'});
  return true;
 }
 need(false,'STALE_DOCUMENT','위치 전달 시간이 지났거나 이미 사용했습니다.');
 return false;
}
