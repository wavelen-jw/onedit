// The gateway may reject a request early. Only the room mailbox sees the
// authoritative generation, grants and revision. Never cache a decision from
// before reading a body or move an approval outside that mailbox.
import {matches,visualName} from './room-access.mjs';
import {sha} from './workspace-integrity.mjs';

export const identity=value=>typeof value==='string'&&/^[a-zA-Z0-9._-]{1,96}$/.test(value);
const hex=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
const bad=()=>({status:400,reason:'BAD_REQUEST'});
const stale=()=>({status:409,reason:'STALE'});
const denied=()=>({status:403,reason:'DENIED'});

export async function readHostRequest(path,req,reserve,admit,run,refuse){
  const limit=path==='shared/preview'?256*1024:65536;
  const declared=Number(req.headers['content-length']);
  if(declared>limit)return refuse(400,'BAD_REQUEST');
  const budget=Number.isSafeInteger(declared)&&declared>0?declared:limit;
  const release=reserve(budget,'edits');
  if(!release)return refuse(503,'CAPACITY');
  let data,size=0;
  try{
    const chunks=[];
    for await(const part of req){
      size+=part.length;
      if(size>budget)throw Error();
      chunks.push(part);
    }
    const raw=Buffer.concat(chunks);
    if(raw.length>limit)throw Error();
    data=JSON.parse(raw.toString());
    if(!data||Array.isArray(data)||typeof data!=='object')throw Error();
  }catch{return refuse(400,'BAD_REQUEST')}
  finally{release()}
  // Transfer the exact byte charge to the same queue as socket edits
  // without yielding between release and admission.
  return admit(()=>run(path.slice(7),req.headers,data),size);
}

export function hostAccess(path,authorization,ownerTicket,grants,validGrant,recoveryBase){
  const owner=matches(authorization,'Bearer '+ownerTicket);
  const key=authorization?.startsWith('Bearer ')?authorization.slice(7):'';
  const grant=grants.get(key);
  if(!owner&&(!grant||!validGrant(grant)))return;
  if(path==='confirm-save'&&(!owner||!recoveryBase))return;
  return {owner,key,grant};
}

export function currentBinding(x,room,links,view){
  return x.source===view.fileSha&&x.edition===view.edition&&x.generation===links.generation&&
    (x.room===undefined||x.room===room);
}

// Check a single authenticated session. Approval proofs and sibling grants
// do not inherit its renewed lifetime.
export function verifyRefresh(x,{grants,sockets,validGrant,hostOnly,persistent,links,ttlMs}){
  const grant=[...grants.values()].find(g=>g.sessionId===x.sessionId&&g.userId===x.userId);
  if(!grant?.actor||!validGrant(grant)||grant.role!==x.role||grant.documentId!==x.documentId||
      grant.origin!==x.origin||sockets.get(grant.actor)?.grant!==grant)return denied();
  const now=Date.now();
  if(!Number.isSafeInteger(x.expiresAt)||x.expiresAt<grant.expiresAt||x.expiresAt>now+28800000)return bad();
  if(x.roomUntil!==undefined){
    if(!hostOnly)return denied();
    if(persistent||!Number.isSafeInteger(x.roomUntil)||x.roomUntil<links.expires||
        x.roomUntil>now+ttlMs)return stale();
  }
  return {grant};
}

export function verifyAdmission(x,grants,sockets,still){
  const {userId,documentId,sessionId,alias,role,origin,expiresAt}=x;
  let url;try{url=new URL(origin)}catch{}
  const now=Date.now();
  if(![userId,documentId,sessionId].every(identity)||!visualName(alias)||!['editor','viewer'].includes(role)||
    !url||url.origin!==origin||!(url.protocol==='https:'||url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname))||
    !Number.isSafeInteger(expiresAt)||expiresAt<=now||expiresAt>now+28800000)return bad();
  if(grants.size>=64)return {status:409,reason:'LIMIT'};
  if(x.draftVersion!==undefined&&!identity(x.draftVersion))return bad();
  const mirror=x.duplicateView===true;
  if(mirror&&(role!=='viewer'||![...grants.values()].some(g=>g.userId===userId&&g.origin===origin&&
    g.role==='editor'&&g.actor&&still(sockets.get(g.actor)??{readyState:0}))))return stale();
  return {now,mirror};
}

export async function verifyPreview(x,grant,room,links,view,digest,proposals){
  const {proposalId,previewDigest,range,binding,before,after,expiresAt,evidence,layout,rangeId}=x;
  if(!Number.isSafeInteger(range?.revision)||range.revision<0||range.revision>view.revision||!hex(range.stamp)||
      range.edition!==view.edition||range.generation!==links.generation)return stale();
  if(!identity(proposalId)||!hex(previewDigest)||typeof before!=='string'||typeof after!=='string'||before===after||
      typeof range.target!=='string'||!Number.isSafeInteger(expiresAt)||expiresAt<=Date.now()||expiresAt>Date.now()+180000||
      binding?.documentId!==grant.documentId||binding?.workingCopyId!==room||binding?.hostVersion!==String(view.edition)||
      !hex(evidence?.formatDigest)||sha(before)!==evidence?.sourceSha256||
      proposals.has(proposalId)||proposals.size>=16)return bad();
  let computed;
  try{computed=await digest([proposalId,binding,rangeId,before,after,layout,expiresAt,evidence,range,grant.sessionId])}
  catch{return bad()}
  if(computed!==previewDigest)return denied();
  return {proposal:{proposalId,previewDigest,binding,range,before,after,layout,expiresAt}};
}
