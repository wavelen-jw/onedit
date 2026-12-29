import type {LiveSocket} from './live-socket.js';
import type {LiveBridge} from './live-bridge.js';
export const hostRoom=typeof window!=='undefined'&&window!==window.parent&&location.pathname==='/ai/live/';
type LoadOffer=(accept:()=>void)=>void;
let admitHost:((key:string,origin:string,id:string,edit:boolean,admission:AbortController,verified:LoadOffer)=>Promise<LiveBridge>)|undefined;
export function admitRoom(key:string,origin:string,id:string,edit:boolean,admission:AbortController,verified:LoadOffer){
  if(!admitHost)throw Error('DENIED');
  const start=admitHost;admitHost=undefined;
  return start(key,origin,id,edit,admission,verified);
}
export function mountAdmission(start:NonNullable<typeof admitHost>){admitHost=start}

// Only the transport upgrade may overlap redeem. A pending socket has no
// ticket, message handlers, document or retry loop. The gateway drops idle
// unauthenticated sockets after 5 s. Leave time to deliver the first frame.
export function pendingUpgrade(room:string,open:()=>LiveSocket,cancel:()=>void){
  const deadline=Date.now()+3500;
  let socket:LiveSocket;
  try{socket=open()}catch{return}
  let pending=true;
  const timer=setTimeout(close,3500);
  function release(){
    pending=false;
    clearTimeout(timer);
    socket.onclose=null;
  }
  function close(){
    if(!pending)return;
    release();
    socket.close();
  }
  socket.onclose=event=>{
    release();
    // A policy denial is final. A network failure just discards the hint.
    if(event.code===4003||event.code===1008)cancel();
  };
  return {close,take(currentRoom:string){
    if(!pending)return;
    if(room!==currentRoom||Date.now()>=deadline||socket.readyState>1){
      close();
      return;
    }
    release();
    return socket;
  }};
}
