// Keep the invitation separate from the immutable document and edit ledger.
// Rotating the link retires every old guest token without changing ownership,
// author IDs, or the hash chain used to rebuild the document.
import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import {openSync,closeSync,fsyncSync,readFileSync,writeFileSync,renameSync,linkSync,unlinkSync} from 'node:fs';
import {join,dirname} from 'node:path';
import assert from 'node:assert/strict';

export const visualName=name=>typeof name==='string'&&/^[\p{L}\p{N} ._-]{0,14}$/u.test(name)?name.trim():'';
export const token=()=>randomBytes(18).toString('hex');
export const freshCredentials=n=>({room:token(),invite:token(),tickets:Array.from({length:n},token)});
const mac=(credentials,domain,value)=>createHmac('sha256',credentials.tickets[0])
  .update(JSON.stringify(['onedit-rooms-v1',credentials.room,domain,value])).digest('hex');
export function matches(a,b){
  if(typeof a!=='string'||typeof b!=='string')return false;
  const x=Buffer.from(a),y=Buffer.from(b);
  return x.length===y.length&&timingSafeEqual(x,y);
}
export function readLink(dir,credentials){
  const {state,seal}=JSON.parse(readFileSync(join(dir,'link.json'),'utf8'));
  assert(matches(seal,mac(credentials,'state',state)),'INVALID_LINK_RECORD');
  return state;
}
// Never expose a partially written workspace/room descriptor at its final path.
// Use an exclusive link for immutable files and atomic replacement for links.
function persist(file,data,replace=false){
  const temporary=file+'.'+randomBytes(12).toString('hex');
  const fd=openSync(temporary,'wx',0o600);
  try{
    try{writeFileSync(fd,data);fsyncSync(fd)}finally{closeSync(fd)}
    if(replace)renameSync(temporary,file);
    else{linkSync(temporary,file);unlinkSync(temporary)}
  }catch(e){
    try{unlinkSync(temporary)}catch{}
    throw e;
  }
  if(process.platform!=='win32'){
    const fd=openSync(dirname(file),'r');
    try{fsyncSync(fd)}finally{closeSync(fd)}
  }
}
export function createFile(file,data){persist(file,data)}
export function createRecord(file,value){createFile(file,JSON.stringify(value))}
export function storeLink(dir,credentials,state,replace=true){
  persist(join(dir,'link.json'),JSON.stringify({state,seal:mac(credentials,'state',state)}),replace);
  return state;
}
export const explicitClose='explicit-close-v1';
// The reservation deadline remains finite in private.json. Only the signed
// initial link of an opted-in Host document gets the no-deadline sentinel.
export function initialLink({hostOnly,lifetime,expires}){
  if(lifetime!==undefined){
    assert(hostOnly===true&&lifetime===explicitClose,'INVALID_ROOM_LIFETIME');
    return {generation:0,closed:false,expires:0,lifetime};
  }
  return {generation:0,closed:false,expires};
}
export const ended=state=>state.closed||!!state.expires&&Date.now()>=state.expires;
export const invitation=(credentials,state)=>state.generation===0?credentials.invite:
  mac(credentials,'invite',state.generation).slice(0,36);
// Actor identity belongs to a browser profile for this invitation, never to
// the seat it happens to occupy. Only connected or loading guests count.
export const actorFor=id=>String.fromCharCode(66+(id-1)%9)+(id>9?String(1+Math.floor((id-1)/9)):'');
export function memberToken(credentials,state,id){
  assert(Number.isSafeInteger(id)&&id>0&&id<=0xffffff);
  return id.toString(16).padStart(6,'0')+mac(credentials,'member',[state.generation,id]).slice(0,30);
}
export function memberIndex(credentials,state,token){
  if(typeof token!=='string'||!/^[a-f0-9]{36}$/.test(token)||ended(state))return 0;
  const id=parseInt(token.slice(0,6),16);
  return id&&matches(token,memberToken(credentials,state,id))?id:0;
}

// Pending grants have a short entry deadline. After redemption they remain
// bound to the same room generation, document and edition until expiration.
export function activeGrant(g,links,view){
  return !ended(links)&&g.generation===links.generation&&
    (!view||g.edition===view.edition&&g.source===view.fileSha)&&Date.now()<(g.actor?g.expiresAt:g.joinUntil);
}
