import {maxPeerWrites,roomMailbox,sendFrame,streamHistory} from './room-delivery.mjs';
// Same invitation, version and editing protocol for the pooled gateway and the
// local single-room controller. This module loads no WASM or document by itself.
import http from 'node:http';
import {isHostRequest,recoveryHistory} from './workspace-routes.mjs';
import {createHmac} from 'node:crypto';
import {freshCredentials,token,matches,initialLink,explicitClose,readLink,storeLink,ended,invitation,actorFor,memberToken,memberIndex} from './room-access.mjs';
import {createRequire} from 'node:module';
import {pin,runtime,createRuntimeFiles,sendBytes} from './workspace-assets.mjs';
import {sha} from './workspace-integrity.mjs';
export {pin,runtime,manifest} from './workspace-assets.mjs';
export {freshCredentials} from './room-access.mjs';
import {writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {once} from 'node:events';
import {join} from 'node:path';
import assert from 'node:assert/strict';

const {wsServer:Server}=createRequire(import.meta.url)('./app/node_modules/playwright-core/lib/utilsBundle.js');
const {clientSubmission}=await import('./'+runtime+'/src/live-model.js');
const {packBinary,unpackBinary,maxFrame,maxCommandBytes,largeCommand}=await import('./'+runtime+'/src/command-payload.js');
const {digest}=await import('./'+runtime+'/src/ai-integration/contract.js');
const encode=msg=>msg.type==='commit'&&packBinary(msg)||JSON.stringify(msg);
export const liveSockets=()=>new Server({noServer:true,perMessageDeflate:false,maxPayload:maxFrame});
const must=(ok,reason)=>{if(!ok)throw Error(reason)};
const awayMs=10*60000,warnMs=30*60000,graceMs=60000;
const visualName=name=>typeof name==='string'&&/^[\p{L}\p{N} ._-]{0,14}$/u.test(name)?name.trim():'';
function tx(s,msg,encoded){
  if(s.catchingUp&&['commit','online','cursor','blur'].includes(msg.type))return;
  sendFrame(s,encoded??encode(msg),msg.type);
}
export const reply=(res,status,code)=>{
  if(res.destroyed||res.writableEnded)return;
  if(res.headersSent){res.destroy();return}
  res.writeHead(status,{'Content-Type':'text/plain;charset=utf-8','Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'});
  res.end(code);
};
export const sendFile=(res,copy,headers,download,actor,timeout=30000)=>{
  if(res.destroyed)return;
  const release=download(copy.bytes.length,actor);
  if(!release){reply(res,503,'CAPACITY');return}
  let done=false;
  const expire=()=>{if(!done){res.destroy();finish()}};
  // A slow but active reader gets a full minute plus 1s per 32 KiB.
  const deadline=setTimeout(expire,60000+Math.ceil(copy.bytes.length/32768)*1000);
  deadline.unref();
  const finish=()=>{
    if(done)return;
    done=true;clearTimeout(deadline);res.setTimeout(0);release();
  };
  res.once('close',finish);res.once('finish',finish);res.once('error',finish);
  res.setTimeout(timeout,expire);
  try{
  res.writeHead(200,{'Content-Type':'application/octet-stream','X-Content-Type-Options':'nosniff',
    'Cache-Control':'no-store','Cross-Origin-Resource-Policy':'same-origin','Content-Length':copy.bytes.length,
    'X-Sha':copy.sha,...headers});
  sendBytes(res,copy.bytes);
  }catch(e){finish();throw e}
  return true;
};
const reserved=()=>()=>{};
const failure=(res,e)=>{
  const reason=String(e?.message||e);
  if(reason==='EXPIRED')return reply(res,410,'EXPIRED');
  if(reason==='STALE_SAVE')return reply(res,409,reason);
  if(['LIMIT','DUPLICATE_WINDOW','ALREADY_OPEN'].includes(reason))return reply(res,409,reason);
  if(['ACCESS','TICKET','OWNER_ATTACHMENT_ONLY'].includes(reason))return reply(res,403,reason);
  if(reason==='EMPTY')return reply(res,404,'EMPTY');
  if(reason==='CAPACITY')return reply(res,503,reason);
  return reply(res,503,'OFFLINE');
};

// A single ordered mailbox per document, shared by HTTP and WebSocket.
// Presence and cursor updates never enqueue engine jobs or wake sleeping editors.
export function createSession(folder,{credentials:access,expires=0,ttlMs=86400000,hostOnly=false,lifetime,history,acceptsApp=app=>app===pin.app,onLink=()=>{},dispatch,local,resumption,summaries,
    linkMs=0,source,events={push(){}},reserve=reserved,download=bytes=>reserve(bytes,'download')}){
  const {room,tickets}=access,n=tickets.length;
  const reservations=new Map(),sockets=new Map(),joining=new Set(),revoked=new Set();
  let links=existsSync(join(folder,'link.json'))?readLink(folder,access):initialLink({hostOnly,lifetime,expires});
  const persistent=hostOnly&&links.lifetime===explicitClose;
  const recoveryBase=persistent&&history===recoveryHistory;
  must(history===undefined||recoveryBase,'INVALID_ROOM_HISTORY');
  // An unoccupied recovery room may advance its edition on the next cold open.
  const summary=persistent&&!recoveryBase?summaries?.session(room):undefined;
  let detached=!!resumption;
  const grantDeadline=until=>persistent?until:Math.min(until,links.expires||until);
  const currentInvite=()=>hostOnly?'':invitation(access,links);
  let lastExport;
  const errors={exportFailures:0};
  const expired=()=>ended(links);
  const allowed=actor=>!revoked.has(actor)&&(actor==='A'||!expired());
  const still=(s)=>(!s.grant||validGrant(s.grant))&&s.readyState===1&&sockets.get(s.actor)===s&&allowed(s.actor);
  const localTrace=()=>local?[]:{push(){}};
  const received=localTrace(),refused=localTrace();
  let view=local?.stamp(),lengths={},queue=null,dropAck,held,heldMessages=[];
  let closed=false,last=Date.now(),activating=false,generation=0;
  const mailbox=roomMailbox({
    reserve,maxCommandBytes,closed:()=>closed,generation:()=>generation,settled:()=>{last=Date.now()}
  });
  const {admit}=mailbox;
  function reset(){
    // A worker may have died just after COMMIT. Re-enter from the durable
    // head and let the original operation ID resolve any lost acknowledgement.
    generation++;view=null;lengths={};reservations.clear();summary?.invalidate();
    for(const s of [...sockets.values(),...joining])s.terminate();
    sockets.clear();joining.clear();
    try{if(existsSync(join(folder,'link.json')))links=readLink(folder,access)}
    catch{links={...links,closed:true}}
  }
  async function execute(job){
    const at=generation;
    try{
      const value=await dispatch({...job,expect:view??null,...(recoveryBase?{transient:true}:{})});
      must(!closed&&at===generation,'OFFLINE');
      view=value.stamp;detached=false;
      if(view)summary?.confirmed();
      return value.result;
    }catch(e){
      if(at===generation&&['OFFLINE','SESSION_STALE'].includes(e.message))reset();
      throw e;
    }
  }
  // Only a room owner can admit an authenticated account. Never issue the
  // long-lived member MAC to an embedded client (including a reader).
  const grants=new Map();
  function validGrant(g){
    return grants.get(g.key)===g&&!closed&&!expired()&&g.generation===links.generation&&
      (!view||g.edition===view.edition&&g.source===view.fileSha)&&Date.now()<(g.actor?g.expiresAt:g.joinUntil);
  }
  // Explicit access loss only. Reuse the existing per-room member row,
  // even when there is no longer a live connection or grant.
  const memberKey=user=>sha(JSON.stringify(['host',room,links.generation,user]));
  const invalidateDraft=user=>execute({kind:'invalidateDraft',key:memberKey(user)});
  function retire(g,reason='revoked'){
    grants.delete(g.key);clearTimeout(g.timer);
    if(!g.actor)return;
    const s=sockets.get(g.actor);
    reservations.delete(g.actor);
    if(s?.grant===g){
      sockets.delete(g.actor);tx(s,{type:'closed',reason});s.close(4003,reason);presence();
    }
  }
  function arm(g,until){
    clearTimeout(g.timer);g.timer=setTimeout(()=>retire(g,expired()?'ended':'expired'),Math.max(1,until-Date.now()));g.timer.unref();
  }
  // Only the gateway can supply a detached stamp. Reuse the original finite
  // deadline and role, and let the worker compare the expected stamp on entry.
  if(resumption){
    must(persistent&&!expired()&&resumption.view,'SESSION_STALE');
    view=resumption.view;lastExport=resumption.lastExport;
    for(const g of resumption.grants){
      if(!g.actor||g.expiresAt<=Date.now()||g.generation!==links.generation||
         g.source!==view.fileSha||g.edition!==view.edition)continue;
      grants.set(g.key,g);arm(g,g.expiresAt);
    }
  }
  function roomStatus(stamp=view){
    const expiresAt=links.expires||null;
    const reason=links.closed?(links.reason??'closed'):expired()?'expired':null;
    const recoverUntil=expiresAt&&(!reason||reason==='expired')?expiresAt+7*86400000:null;
    return {room,source:stamp.fileSha,generation:links.generation,edition:stamp.edition,
      revision:stamp.revision,head:stamp.head,closed:expired(),expiresAt,reason,recoverUntil,
      recoverable:reason==='expired'&&!!recoverUntil&&Date.now()<recoverUntil,
      hostOnly,...(persistent?{lifetime:explicitClose}:{}),...(recoveryBase?{history}:{}),
      extensions:['recover-final-v1','resolve-approval-v1','refresh-session-v1','duplicate-view-v1','draft-version-v1',
        ...(hostOnly?[persistent?explicitClose:'extend-host-room-v1','archive-finished-v1']:[]),
        ...(persistent?['idle-session-v1']:[]),...(recoveryBase?[history]:[])]};
  }
  const identity=v=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,96}$/.test(v);
  async function embedded(path,h,x,res){
    const result=data=>{
      if(res.destroyed||res.writableEnded)return;
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'});
      res.end(JSON.stringify(data));
    };
    const owner=matches(h.authorization,'Bearer '+tickets[0]);
    const key=h.authorization?.startsWith('Bearer ')?h.authorization.slice(7):'';
    const grant=grants.get(key);
    if(!owner&&(!grant||!validGrant(grant)))return reply(res,403,'DENIED');
    if(path==='confirm-save'&&(!owner||!recoveryBase))return reply(res,403,'DENIED');
    // Only after all leases are gone. A disconnected window with a live
    // ticket must be able to resume the same atom graph and pending edits.
    if(recoveryBase&&owner&&path==='status'&&view?.revision>=128&&
        !grants.size&&!sockets.size&&!joining.size&&!reservations.size&&!links.closed)view=null;
    if((!view||detached)&&owner&&path==='status'&&!links.closed){
      // This shortcut is intentionally below authentication and inside the
      // same mailbox as saves. It cannot authorize any subsequent request.
      const cached=summary?.read(links.generation);
      // A parked credential is not proof of document integrity.
      if(cached&&(!view||cached.fileSha===view.fileSha&&cached.head===view.head&&
          cached.digest===view.digest&&cached.edition===view.edition&&cached.revision===view.revision))
        return result(roomStatus(cached));
      if(detached)await execute({kind:'status'});
    }
    if(!view)await execute({kind:'status'});
    if(owner&&path==='status')return result(roomStatus());
    if(owner&&path==='revoke'){
      if(!identity(x.userId))return reply(res,400,'BAD_REQUEST');
      let revoked=0;
      for(const g of grants.values())if(g.userId===x.userId){retire(g);revoked++}
      await invalidateDraft(x.userId);
      return result({revoked});
    }
    const current=x.source===view.fileSha&&x.edition===view.edition&&x.generation===links.generation&&
      (x.room===undefined||x.room===room);
    // A Host may prolong one authenticated session, never its siblings,
    // old approval proofs or a standalone invitation.
    if(owner&&path==='refresh'){
      if(!current||x.room!==room)return reply(res,409,'STALE');
      if(expired())return reply(res,410,'EXPIRED');
      const g=[...grants.values()].find(g=>g.sessionId===x.sessionId&&g.userId===x.userId);
      if(!g?.actor||!validGrant(g)||g.role!==x.role||g.documentId!==x.documentId||
         g.origin!==x.origin||sockets.get(g.actor)?.grant!==g)return reply(res,403,'DENIED');
      const now=Date.now();
      if(!Number.isSafeInteger(x.expiresAt)||x.expiresAt<g.expiresAt||x.expiresAt>now+28800000)
        return reply(res,400,'BAD_REQUEST');
      if(x.roomUntil!==undefined){
        if(!hostOnly)return reply(res,403,'DENIED');
        if(persistent||!Number.isSafeInteger(x.roomUntil)||x.roomUntil<links.expires||
            x.roomUntil>now+ttlMs)return reply(res,409,'STALE');
        if(x.roomUntil>links.expires)links=storeLink(folder,access,{...links,expires:x.roomUntil});
      }
      onLink(links);
      g.expiresAt=grantDeadline(x.expiresAt);
      arm(g,g.expiresAt);
      return result({expiresAt:g.expiresAt,roomUntil:persistent?null:links.expires});
    }
    const recovery=x.recover===true;
    const receipt=(user,edition,id)=>sha(JSON.stringify(['live-v1',room,user,edition,id]));
    const operation=id=>sha(JSON.stringify(['approval-v1',room,id]));
    if(owner&&path==='lookup'&&x.finalize!==undefined){
      if(x.finalize!==true||!identity(x.userId)||!identity(x.operationId))return reply(res,400,'BAD_REQUEST');
      if(!current||x.room!==room)return reply(res,409,'STALE');
      const r=await execute({kind:'resolveApproval',operation:operation(x.operationId),generation:links.generation,
        edition:view.edition,receipt:receipt(x.userId,x.edition,x.operationId)});
      return r.status==='denied'?reply(res,403,'DENIED'):result(r);
    }
    if(owner&&recovery&&(path==='export'||path==='finish')){
      if(!current||x.room!==room||x.revision!==view.revision||x.head!==view.head)return reply(res,409,'STALE');
      if(path==='finish'&&links.reason==='recovered')return result({closed:true});
      if(!roomStatus().recoverable)return reply(res,410,'EXPIRED');
    }else if(expired())return reply(res,410,'EXPIRED');
    if(path==='confirm-save'){
      // The Host's durable write may finish after newer edits. The engine
      // checks the exact exported revision and bytes against its ledger.
      if(x.source!==view.fileSha||x.generation!==links.generation||x.room!==room||
          !Number.isSafeInteger(x.head)||x.head<0||x.head>view.head||
          !Number.isSafeInteger(x.edition)||x.edition<0||x.edition>view.edition||
          !Number.isSafeInteger(x.revision)||x.revision<0||x.revision!==x.head-x.edition||
          typeof x.sha!=='string'||!/^[a-f0-9]{64}$/.test(x.sha))return reply(res,409,'STALE_SAVE');
      return result(await execute({kind:'confirmSave',head:x.head,revision:x.revision,sha:x.sha,edition:x.edition}));
    }
    if(owner&&(path==='export'||path==='finish')){
      if(!current||x.head!==view.head||x.revision!==view.revision)return reply(res,409,'STALE');
      if(path==='finish'){
        let archive;
        if(x.archiveSha!==undefined){
          if(!hostOnly||x.room!==room||!lastExport||lastExport.head!==view.head||
            lastExport.sha!==x.archiveSha||lastExport.edition!==view.edition)return reply(res,409,'STALE');
          archive={sha:lastExport.sha,head:view.head};
        }
        endAccess(recovery?'recovered':'finished',archive);
        return result({closed:true});
      }
      // Keep the revision check, verified bytes and response headers inside
      // one turn of the room mailbox. Never allocate an owner socket.
      let copy;
      try{copy=await execute({kind:'save',actor:'A',...(recoveryBase&&!recovery?{registerExport:true}:{})})}
      catch(e){
        if(['OFFLINE','SESSION_STALE','CAPACITY','STALE_SAVE'].includes(e.message))throw e;
        errors.exportFailures++;return reply(res,422,'EXPORT_CHECK_FAILED');
      }
      if(copy.seq!==x.revision||view.head!==x.head||(recovery?!roomStatus().recoverable:expired()))return reply(res,409,'STALE');
      lastExport={head:view.head,edition:view.edition,sha:copy.sha};
      return sendFile(res,copy,{'X-Source':view.fileSha,'X-Room':room,'X-Generation':String(links.generation),
        'X-Edition':String(view.edition),'X-Revision':String(copy.seq),'X-Head':String(view.head),'X-Original':'1'},download,'A');
    }
    if(owner&&path==='admit'){
      if(!current)return reply(res,409,'STALE');
      const {userId,documentId,sessionId,alias,role,origin,expiresAt}=x;
      let url;try{url=new URL(origin)}catch{}
      const now=Date.now();
      if(![userId,documentId,sessionId].every(identity)||!visualName(alias)||!['editor','viewer'].includes(role)||
        !url||url.origin!==origin||!(url.protocol==='https:'||url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname))||
        !Number.isSafeInteger(expiresAt)||expiresAt<=now||expiresAt>now+28800000)return reply(res,400,'BAD_REQUEST');
      if(grants.size>=64)return reply(res,409,'LIMIT');
      if(x.draftVersion!==undefined&&!identity(x.draftVersion))return reply(res,400,'BAD_REQUEST');
      const mirror=x.duplicateView===true;
      if(mirror&&(role!=='viewer'||![...grants.values()].some(g=>g.userId===userId&&g.origin===origin&&
        g.role==='editor'&&g.actor&&still(sockets.get(g.actor)??{readyState:0}))))return reply(res,409,'STALE');
      for(const g of grants.values()){
        if(g.documentId!==documentId||g.sessionId===sessionId)return reply(res,409,'STALE');
        if(g.userId===userId&&!!g.mirror===mirror){
          if(g.actor&&sockets.get(g.actor)?.grant===g)return reply(res,409,'DUPLICATE_WINDOW');
          retire(g);
        }
      }
      if(role==='viewer'&&!mirror)await invalidateDraft(userId);
      const key=token(),until=grantDeadline(expiresAt),joinUntil=Math.min(until,now+60000);
      const g={key,mirror,draftVersion:x.draftVersion,userId,documentId,sessionId,alias:visualName(alias),role,origin,expiresAt:until,joinUntil,
        generation:links.generation,source:view.fileSha,edition:view.edition};
      grants.set(key,g);arm(g,joinUntil);
      return result({sessionProof:room+'.'+key,expiresAt:until,joinUntil});
    }
    if(grant&&path==='redeem'&&!grant.actor&&validGrant(grant)&&x.origin===grant.origin&&x.sessionId===grant.sessionId){
      const copy=await execute({kind:'document',owner:false,key:grant.mirror?sha(JSON.stringify(['mirror',room,links.generation,grant.userId])):memberKey(grant.userId),
        occupied:[...sockets.keys()],available:available(true)||[...reservations.keys()],until:grant.expiresAt});
      if(!validGrant(grant))return reply(res,410,'EXPIRED');
      grants.delete(key);grant.key=token();grant.actor=copy.actor;grant.id=copy.id;grant.draftEpoch=copy.draftEpoch;
      grants.set(grant.key,grant);arm(grant,grant.expiresAt);
      const sent=sendFile(res,copy,{'X-Name':encodeURIComponent(copy.name),'X-Ticket':grant.key,
        'X-Role':grant.role,'X-Document':grant.documentId},download,copy.actor);
      if(sent)reservations.set(copy.actor,grant.joinUntil);
      return;
    }
    // These requests run on the same mailbox as submits, restores and revokes.
    const lookup=(user,edition,id)=>execute({kind:'lookup',edition,receipt:receipt(user,edition,id)});
    if(owner&&path==='lookup'&&identity(x.userId)&&identity(x.operationId)&&Number.isSafeInteger(x.edition))
      return result(await lookup(x.userId,x.edition,x.operationId));
    const g=owner&&path==='approve'?[...grants.values()].find(a=>a.userId===x.userId&&a.sessionId===x.sessionId):grant;
    const socket=g&&sockets.get(g.actor);
    if(!g||!validGrant(g)||!socket||socket.catchingUp||socket.grant!==g||!still(socket)||g.role!=='editor')return reply(res,403,'DENIED');
    const proposals=g.proposals??=new Map();
    for(const [id,p] of proposals)if(p.expiresAt<=Date.now())proposals.delete(id);
    const hex=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
    if(path==='preview'){
      if(x.discard){
        proposals.delete(x.discard);return result({discarded:true});
      }
      const {proposalId,previewDigest,range,binding,before,after,expiresAt,evidence,layout,rangeId}=x;
      if(!Number.isSafeInteger(range?.revision)||range.revision<0||range.revision>view.revision||!hex(range.stamp)||range?.edition!==view.edition||range?.generation!==links.generation)
        return reply(res,409,'STALE');
      if(!identity(proposalId)||!hex(previewDigest)||typeof before!=='string'||typeof after!=='string'||before===after||
        typeof range.target!=='string'||!Number.isSafeInteger(expiresAt)||expiresAt<=Date.now()||expiresAt>Date.now()+180000||
        binding?.documentId!==g.documentId||binding?.workingCopyId!==room||binding?.hostVersion!==String(view.edition)||
        !hex(evidence?.formatDigest)||sha(before)!==evidence?.sourceSha256||
        proposals.has(proposalId)||proposals.size>=16)return reply(res,400,'BAD_REQUEST');
      let computed;
      try{computed=await digest([proposalId,binding,rangeId,before,after,layout,expiresAt,evidence,range,g.sessionId])}
      catch{return reply(res,400,'BAD_REQUEST')}
      if(computed!==previewDigest)return reply(res,403,'DENIED');
      proposals.set(proposalId,{proposalId,previewDigest,binding,range,before,after,layout,expiresAt});
      return result({ready:true});
    }
    if(!identity(x.operationId))return reply(res,400,'BAD_REQUEST');
    if(path==='operation')return result(await lookup(g.userId,g.edition,x.operationId));
    // Some transports retry after a socket closes before response headers.
    // Only replay a receipt, never resubmit the command or accept a new proof.
    const completed=g.completed??=new Map();
    if(path==='apply'&&completed.has(x.operationId)){
      const prior=completed.get(x.operationId);
      if(prior.id!==x.proposalId||typeof x.proof!=='string'||!matches(prior.tokenHash,sha(x.proof)))return reply(res,403,'DENIED');
      return result({status:'committed',revision:prior.revision});
    }
    const p=proposals.get(x.proposalId);
    if(!p)return reply(res,409,'STALE');
    if(owner&&path==='approve'){
      if(x.previewDigest!==p.previewDigest)return reply(res,403,'DENIED');
      if(p.approval)return reply(res,409,'STALE');
      const prior=await lookup(g.userId,g.edition,x.operationId);
      if(prior.status!=='unknown')return reply(res,409,'STALE');
      const decision=await execute({kind:'reserveApproval',operation:operation(x.operationId),
        receipt:receipt(g.userId,g.edition,x.operationId),generation:links.generation,edition:g.edition});
      if(!decision.reserved||!still(socket))return reply(res,409,'STALE');
      p.operationId=x.operationId;
      p.approval={subjectId:p.proposalId,digest:p.previewDigest,binding:p.binding,sessionId:g.sessionId,kind:'edit',
        expiresAt:Math.min(Date.now()+60000,p.expiresAt,g.expiresAt),proof:token()};
      return result(p.approval);
    }
    if(path==='apply'&&p.approval&&p.operationId===x.operationId&&matches(p.approval.proof,x.proof)){
      if(!still(socket)||p.approval.expiresAt<=Date.now()||p.range.generation!==links.generation)return reply(res,409,'STALE');
      activity(socket);
      proposals.delete(x.proposalId);
      try{
        const {entry,length,lengths:all}=await execute({kind:'submit',actor:g.actor,id:g.id,joinedAt:socket.joinedAt,
          ...(recoveryBase?{undoFrom:g.undoFrom}:{}),
          hostEdit:{proposal:{range:p.range,before:p.before,after:p.after,layout:p.layout},receipt:receipt(g.userId,g.edition,x.operationId)},until:p.approval.expiresAt});
        if(all)lengths=all;else lengths[entry.action.target]=length;
        broadcast({type:'commit',entry,edition:view.edition});
        if(completed.size>=128)completed.delete(completed.keys().next().value);
        completed.set(x.operationId,{id:p.proposalId,tokenHash:sha(x.proof),revision:entry.seq});
        return result({status:'committed',revision:entry.seq});
      }catch(e){
        if(['STALE_TARGET','OP_CONFLICT','EXPIRED'].includes(e.message))return reply(res,409,'STALE');
        if(['EDIT_REFUSED','CELL_FIT','GRAPHEME'].includes(e.message))return reply(res,422,'EDIT_REFUSED');
        throw e;
      }
    }
    return reply(res,403,'DENIED');
  }
  function seat(t){
    const g=grants.get(t);if(g?.actor&&validGrant(g))return {actor:g.actor,id:g.id,until:g.expiresAt};
    if(hostOnly)return;
    if(matches(t,tickets[0]))return {actor:'A'};
    if(source&&local&&links.generation===0){
      const i=tickets.findIndex(key=>matches(key,t));
      if(i>0)return {actor:actorFor(i)};
    }
    const id=memberIndex(access,links,t);
    if(id)return {actor:actorFor(id),id,until:links.expires};
  }
  function available(hosted=false){
    const now=Date.now();
    for(const [id,until] of reservations)if(now>=until)reservations.delete(id);
    // Independent links reserve the owner seat. In an embedded room
    // the host is a server credential, not an additional participant.
    const reservedOwner=!hosted&&!sockets.has('A')?1:0;
    return sockets.size+reservations.size+reservedOwner<n;
  }
  function broadcast(msg,except){
    let frame;
    for(const [actor,s] of sockets)if(actor!==except&&allowed(actor)&&(!s.grant||validGrant(s.grant))){
      if(held===actor&&msg.type==='commit')heldMessages.push([s,msg]);
      else if(linkMs&&msg.type==='commit')setTimeout(()=>tx(s,msg),linkMs);
      else tx(s,msg,frame??=encode(msg));
    }
  }
  function release(){held=undefined;for(const [c,m] of heldMessages)tx(c,m);heldMessages=[]}
  const presence=()=>broadcast({type:'online',actors:[...sockets.keys()],
    ...(persistent?{away:[...sockets.values()].filter(s=>s.idleState?.away).map(s=>s.actor)}:{}),
    names:Object.fromEntries([...sockets].map(([actor,p])=>[actor,p.alias||actor]))});
  // Only opted-in embedded rooms park. Presence, ping, background saves and
  // permission refreshes must never prolong the user's period of activity.
  function activity(s){
    const idle=s.idleState;
    if(!idle)return;
    idle.at=Date.now();idle.deadline=0;
    if(idle.away){idle.away=false;presence()}
  }
  function park(s){
    if(!s.idleState||s.idleState.hold||!still(s))return;
    // Release the seat immediately. Keep only the existing finite grant;
    // re-entry must pass the usual role, edition, identity and capacity gates.
    sockets.delete(s.actor);
    s.grant.proposals?.clear();
    s.close(4008,'Idle');
    last=Date.now();
  }
  function idleMessage(s,type){
    const idle=s.idleState;
    if(!idle)return false;
    switch(type){
      case 'activity':activity(s);break;
      case 'away':if(!idle.away){idle.away=true;presence()}break;
      case 'idleHold':idle.hold=true;idle.deadline=0;break;
      case 'idleSafe':idle.hold=false;break;
      case 'idlePark':if(!idle.hold){park(s);presence()}break;
      default:return false;
    }
    return true;
  }
  function sweepIdle(now){
    let changed=false;
    for(const s of sockets.values()){
      const idle=s.idleState;
      if(!idle||s.catchingUp||!still(s))continue;
      const elapsed=now-idle.at;
      if(elapsed>=awayMs&&!idle.away){idle.away=true;changed=true}
      if(elapsed<warnMs||idle.hold)continue;
      // Even if a sweep ran late, allow a full minute from the actual warning.
      if(!idle.deadline){
        idle.deadline=now+graceMs;
        tx(s,{type:'idleWarning',seconds:graceMs/1000});
      }else if(now>=idle.deadline){
        park(s);changed=true;
      }
    }
    if(changed)presence();
  }
  function disconnectGuests(reason){
    for(const g of grants.values())retire(g,'ended');
    reservations.clear();
    for(const [actor,s] of sockets)if(actor!=='A'){
      sockets.delete(actor);tx(s,{type:'closed',reason});s.close(4003,reason);
    }
    presence();
  }
  function endAccess(reason='closed',archive){
    if(!links.closed||links.reason==='expired')links=storeLink(folder,access,{...links,closed:true,reason,archive,at:Date.now(),revision:view.revision});
    onLink(links);
    disconnectGuests('End of sharing');
    const owner=sockets.get('A');if(owner)tx(owner,{type:'sealed',generation:links.generation});
  }
  function renewAccess(){
    const now=Date.now();
    links=storeLink(folder,access,{generation:links.generation+1,closed:false,
      at:now,revision:view.revision,expires:now+ttlMs});
    onLink(links);
    disconnectGuests('Link replaced');
    const value={generation:links.generation,invite:currentInvite(),expires:links.expires};
    const owner=sockets.get('A');if(owner)tx(owner,{type:'renewed',...value});
    return value;
  }
  async function start(req,res){
    if(!matches(req.headers.authorization,'Bearer '+tickets[0]))return reply(res,403,'DENIED');
    if(activating||view||existsSync(join(folder,'document.json')))return reply(res,409,'ALREADY_OPEN');
    if(persistent&&Date.now()>=expires)return reply(res,410,'EXPIRED');
    const size=Number(req.headers['content-length']);
    if(!Number.isSafeInteger(size)||size<=0||size>64*1024*1024)return reply(res,413,'OPEN_RESOURCE_LIMIT');
    let name;
    try{name=decodeURIComponent(req.headers['x-name']??'')}catch{return reply(res,400,'FILENAME')}
    if(!/^[^<>:/\\|*?"\x00-\x1f\u202a-\u202e\u2066-\u2069]{1,245}\.hwpx$/iu.test(name))return reply(res,400,'FILENAME');
    const done=reserve(size);
    if(!done)return reply(res,503,'CAPACITY');
    activating=true;
    try{
      // Slow uploads never occupy a worker or hold the document's mailbox.
      const bytes=Buffer.alloc(size);
      let total=0;
      for await(const part of req){
        if(part.length>size-total)return reply(res,413,'OPEN_RESOURCE_LIMIT');
        part.copy(bytes,total);total+=part.length;
      }
      if(total!==size)return reply(res,400,'LENGTH');
      const digest=req.headers['x-sha'];
      if(!/^[a-f0-9]{64}$/.test(digest))return reply(res,400,'HASH');
      await admit(()=>execute({kind:'start',name,sha:digest,bytes,until:persistent?expires:undefined}));
      onLink(links);reply(res,201,currentInvite());
    }catch(e){
      if(e.message==='EXPIRED')return reply(res,410,'EXPIRED');
      if(e.message==='HASH')return reply(res,400,'HASH');
      if(['OFFLINE','SESSION_STALE','CAPACITY','ALREADY_OPEN'].includes(e.message))return failure(res,e);
      reply(res,422,/^(OPEN_[A-Z_]+|NO_SAFE_TARGET|ROUNDTRIP_DRIFT|READ_ONLY)$/.test(e.message)?e.message:'OPEN_CHECK_FAILED');
    }finally{activating=false;done();last=Date.now()}
  }
  function synchronize(s,from,message){
    if(!s.paged||from===view.revision){
      if(s.catchingUp){s.terminate();return}
      tx(s,s.paged?{...message,logFrom:from}:message);
      return;
    }
    streamHistory(s,from,view.edition,{
      admit,
      current:(socket,edition)=>still(socket)&&edition===view?.edition,
      read:(socket,from)=>execute({kind:'historyPage',actor:socket.actor,edition:view.edition,from}),
      finish(serial){
        s.joinedAt=view.revision;
        if(message.type==='ready'){
          message.serverNow=Date.now();
          message.expires=links.expires;message.generation=links.generation;
          message.sealed=expired();
          message.invite=s.actor==='A'&&!expired()?currentInvite():undefined;
        }
        tx(s,{...message,log:undefined,logFrom:from,head:view.revision,historyHead:view.head,serial,
          ...(message.type==='restored'?{restoredAt:message.head}:{})});
        presence();
      }
    });
  }
  async function memberCopies(requests){
    const invite='Bearer '+currentInvite(),members=[],keys=[];
    for(const {h,res} of requests){
      if(res.destroyed)continue;
      if(expired()){reply(res,410,'EXPIRED');continue}
      const id=h['x-member'];
      if(hostOnly||!matches(h.authorization,invite)||typeof id!=='string'||!/^[a-f0-9]{48}$/.test(id)){
        reply(res,403,'DENIED');continue;
      }
      members.push(res);
      keys.push(sha(JSON.stringify([room,links.generation,id])));
    }
    if(!keys.length)return;
    if(!view&&!existsSync(join(folder,'document.json')))throw Error('EMPTY');
    const copy=await execute({kind:'document',owner:false,...(keys.length===1?{key:keys[0]}:{keys}),
      occupied:[...sockets.keys()],available:available()||[...reservations.keys()],until:links.expires});
    const name=encodeURIComponent(copy.name);
    for(const [i,res] of members.entries()){
      if(res.destroyed)continue;
      try{
        if(expired()){reply(res,410,'EXPIRED');continue}
        const seat=copy.members?copy.members[i]:copy;
        if(seat.reason)throw Error(seat.reason);
        sendFile(res,copy,{'X-Name':name,'X-Ticket':memberToken(access,links,seat.id)},download,seat.actor);
      }catch(e){failure(res,e)}
    }
  }
  async function command(path,h,res){
    if(res.destroyed)return;
    const owner=matches(h.authorization,'Bearer '+tickets[0]);
    if(hostOnly)return reply(res,403,'DENIED');
    if(!owner&&expired())return reply(res,410,'EXPIRED');
    if(path==='shared/document'){
      if(!owner)return memberCopies([{h,res}]);
      if(sockets.has('A'))return reply(res,409,'DUPLICATE_WINDOW');
      if(!view&&!existsSync(join(folder,'document.json')))return reply(res,404,'EMPTY');
      const copy=await execute({kind:'document',owner:true});
      sendFile(res,copy,{'X-Name':encodeURIComponent(copy.name),
        'X-Ticket':tickets[0],...(!expired()?{'X-Link':currentInvite()}:{})},download,'A');
      return;
    }
    const who=h.authorization?.startsWith('Bearer ')?seat(h.authorization.slice(7)):null;
    if(!who||!view||!allowed(who.actor)||!sockets.has(who.actor)||h['x-session']!==room||
      h['x-source']!==view.fileSha||(!owner&&path!=='shared/save'))return reply(res,403,'DENIED');
    const current=(h['x-edition']===String(view.edition)||!view.edition&&h['x-edition']===undefined)
      &&h['x-revision']===String(view.revision);
    if(path==='shared/save'){
      if(view.attachment&&!owner)return reply(res,403,'OWNER_ATTACHMENT_ONLY');
      if(!current)return reply(res,409,'STALE_SAVE');
      let copy;
      try{copy=await execute({kind:'save',...who})}
      catch(e){if(['OFFLINE','SESSION_STALE','CAPACITY','EXPIRED'].includes(e.message))throw e;return reply(res,422,'EXPORT_CHECK_FAILED')}
      if(!allowed(who.actor))return reply(res,410,'EXPIRED');
      return sendFile(res,copy,{'X-Source':view.fileSha,'X-Revision':String(copy.seq)},download,who.actor);
    }
    if(path==='shared/close'||path==='shared/renew'){
      if(!current)return reply(res,409,'STALE_SAVE');
      if(h['x-link-generation']!==String(links.generation))return reply(res,409,'STALE_LINK');
      if(links.reason==='recovered'||links.reason==='finished')return reply(res,410,'EXPIRED');
      if(path==='shared/renew')return reply(res,200,JSON.stringify(renewAccess()));
      if(!links.closed)endAccess();
      return reply(res,200,'CLOSED');
    }
    if(!['shared/history','shared/version','shared/restore'].includes(path))return reply(res,403,'DENIED');
    if(!current||h['x-head']!==String(view.head))return reply(res,409,'STALE_HISTORY');
    const version=Number(h['x-version']);
    if(!Number.isSafeInteger(version)||String(version)!==h['x-version']||version<0||version>view.head)
      return reply(res,400,'BAD_VERSION');
    if(path==='shared/history')return reply(res,200,JSON.stringify(await execute({kind:'history',version})));
    const restore=path==='shared/restore';
    if(restore&&(version===view.head||h['x-link-generation']!==String(links.generation)))return reply(res,409,'STALE_HISTORY');
    let copy;
    try{copy=await execute({kind:restore?'restore':'version',version,actors:[...sockets.keys()],paged:[...sockets.values()].every(s=>s.paged)})}
    catch(e){if(['OFFLINE','SESSION_STALE','CAPACITY'].includes(e.message))throw e;return reply(res,422,'VERSION_CHECK_FAILED')}
    if(!restore)return sendFile(res,copy,{'X-Source':view.fileSha,'X-Version':String(version)},download,who.actor);
    for(const g of grants.values())retire(g,'restored');
    lengths=copy.lengths;
    for(const [actor,s] of sockets){
      if(!allowed(actor))continue;
      s.joinedAt=view.revision;
      synchronize(s,0,{type:'restored',room,edition:view.edition,historyHead:view.head,from:version,
        head:view.revision,log:s.paged?undefined:copy.log,serial:copy.serials[actor]});
    }
    reply(res,200,JSON.stringify({version:view.head,from:version}));
  }
  // A Host POST may still be reading its request before joining the mailbox.
  let receiving=0;
  async function share(path,req,res){
    receiving++;
    try{
      if(isHostRequest(path)){
        const limit=path==='shared/preview'?256*1024:65536;
        if(+req.headers['content-length']>limit)return reply(res,400,'BAD_REQUEST');
        const declared=Number(req.headers['content-length']);
        const budget=Number.isSafeInteger(declared)&&declared>0?declared:limit;
        // Reserve before reading, then transfer the exact byte charge to
        // the same mailbox used by WebSocket edits before yielding again.
        const received=reserve(budget,'edits');
        if(!received)return reply(res,503,'CAPACITY');
        let data,size=0;try{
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
        }catch{return reply(res,400,'BAD_REQUEST')}
        finally{received()}
        await admit(()=>embedded(path.slice(7),req.headers,data,res),size);
      }else if(path==='shared/start')await start(req,res);
      else if(path==='shared/document'&&!local&&!hostOnly&&!matches(req.headers.authorization,'Bearer '+tickets[0]))
        await mailbox.downloads(memberCopies,{h:req.headers,res},n);
      else await admit(()=>command(path,req.headers,res));
    }catch(e){failure(res,e)}
    finally{receiving--}
  }
  function writable({s,edition}){
    return still(s)&&s.grant?.role!=='viewer'&&edition===view?.edition;
  }
  function submission({s,action,receivedAt}){
    return {mailboxMs:performance.now()-receivedAt,embedded:!!s.grant,actor:s.actor,joinedAt:s.joinedAt,
      ...(recoveryBase?{undoFrom:s.grant?.undoFrom}:{}),
      action,until:s.actor==='A'?0:s.grant?.expiresAt??links.expires};
  }
  function publish({s,action},{entry,duplicate,length,lengths:all}){
    const msg={type:'commit',entry,edition:view.edition};
    if(duplicate){tx(s,msg);return}
    if(all)lengths=all;else lengths[action.target]=length;
    if(dropAck===s.actor){dropAck=null;events.push({event:'ack-lost',actor:s.actor});broadcast(msg,s.actor);s.terminate();return}
    broadcast(msg);
  }
  function reject({s,action},reason,head=view?.revision){
    if(['OFFLINE','SESSION_STALE','CAPACITY'].includes(reason)||!view){s.terminate();return}
    if(reason==='EXPIRED'){if(s.grant)retire(s.grant,expired()?'ended':'expired');else endAccess('expired');return}
    const record={reason,actor:s.actor,id:action.id};refused.push(record);
    if(held===s.actor)release();tx(s,{type:'reject',head,...record});
  }
  async function submitOne(item){
    if(!writable(item))return;
    try{publish(item,await execute({kind:'submit',...submission(item)}))}
    catch(e){reject(item,e.message)}
  }
  let burstUntil=0;
  async function submitGroup(waiting){
    // Recheck at the head of the mailbox, after any pending refresh/revoke.
    const active=waiting.filter(writable);
    if(!active.length)return;
    if(active.length===1)return submitOne(active[0]);
    burstUntil=performance.now()+1000;
    const batch=active.map(submission),until=Math.min(...batch.map(row=>row.until));
    const start=view.revision,at=generation;
    let items;
    try{
      ({items}=await execute({kind:'submit',batch,until}));
    }catch(e){
      // Only EXPIRED guarantees rollback of every row before publication.
      if(e.message==='EXPIRED'&&at===generation){
        for(const item of active)await submitOne(item);
        return;
      }
      if(e.message==='CAPACITY'){for(const {s} of active)s.terminate();return}
      if(at===generation)reset();
      return;
    }
    // Verify the complete receipt sequence before the first publication.
    // A refusal sees exactly the head reached by the preceding rows.
    if(!Array.isArray(items)||items.length!==active.length||view?.edition!==active[0].edition)return reset();
    let head=start;
    for(const [i,row] of items.entries()){
      if(typeof row?.error==='string'&&!row.entry)continue;
      const e=row?.entry;
      if(e?.action?.id!==batch[i].action.id||row.error!==undefined||!Number.isSafeInteger(e.seq))return reset();
      if(row.duplicate){
        if(e.seq<1||e.seq>head)return reset();
      }else if(e.seq!==++head)return reset();
    }
    if(view.revision!==head)return reset();
    // Write the already verified frames in one socket flush per peer.
    // Keep per-frame reservations, callbacks, permissions and wire order.
    head=start;
    const corked=[];
    try{
      for(const s of sockets.values())if(s.transport?.writable){
        s.transport.cork();corked.push(s.transport);
      }
      for(const [i,row] of items.entries()){
        if(row.error!==undefined)reject(active[i],row.error,head);
        else{
          publish(active[i],row);
          if(!row.duplicate)head=row.entry.seq;
        }
      }
    }finally{for(const stream of corked)stream.uncork()}
  }
  function submit(s,action,edition,weight=0){
    const item={s,action,edition,receivedAt:performance.now()};
    const plain=recoveryBase&&!local&&s.grant?.role==='editor'&&weight<=4096&&
      action.type==='write'&&action.reviewAt===undefined&&!Object.hasOwn(action,'format')&&!Object.hasOwn(action,'paste')&&
      typeof action.text==='string'&&action.text.length<=128&&!/[\r\n\u2028\u2029]/u.test(action.text)&&
      Array.isArray(action.cut)&&action.cut.length<=64;
    // Bound head-of-line latency for the middle of a ten-writer burst.
    const poll=sockets.size>2&&item.receivedAt<burstUntil;
    const job=plain?admit(submitGroup,weight,{item,limit:maxPeerWrites,key:s.actor,poll}):admit(()=>submitOne(item),weight);
    return job.catch(()=>s.terminate());
  }
  function connect(s,msg){
    const first=seat(msg.ticket);
    if(!first||closed||msg.type!=='enter'||!acceptsApp(msg.app)||!Number.isSafeInteger(msg.last)||
      msg.last<0){s.close(1008,'Denied');return}
    if(joining.size>=n){s.close(persistent?4009:1008,'Denied');return}
    s.reserve=reserve;joining.add(s);
    s.on('close',()=>{
      joining.delete(s);
      if(s.actor&&sockets.get(s.actor)===s){sockets.delete(s.actor);last=Date.now();presence()}
    });
    const early=()=>s.close(1008,'Denied');
    s.on('message',early);
    admit(async()=>{
      if(s.readyState!==1)return;
      const who=seat(msg.ticket),actor=who?.actor;
      must(actor&&actor===first.actor&&allowed(actor),'TICKET');
      // Retry only the same in-memory window, with a fresh ticket check.
      // The window proof is not an admission credential and is never persisted.
      const prior=sockets.get(actor);
      const windowProof=typeof msg.windowProof==='string'&&/^[a-f0-9]{36}$/.test(msg.windowProof)?msg.windowProof:undefined;
      if(prior){
        must(msg.resuming===true&&matches(windowProof,prior.windowProof)&&prior.grant===grants.get(msg.ticket),'TICKET');
      }else must(available(actor==='A'||grants.has(msg.ticket))||reservations.has(actor),'LIMIT');
      s.paged=msg.historyPages===1;
      const data=await execute({kind:'enter',paged:s.paged,...who,last:msg.last,edition:msg.edition??0,fileSha:msg.fileSha});
      if(s.readyState!==1)return;
      must(allowed(actor),'EXPIRED');
      reservations.delete(actor);joining.delete(s);
      lengths=data.lengths;s.joinedAt=view.revision;s.actor=actor;s.grant=grants.get(msg.ticket);must(seat(msg.ticket)?.actor===actor,'TICKET');s.alias=s.grant?.alias??visualName(msg.alias);
      s.windowProof=windowProof;
      if(recoveryBase){
        // This bound belongs to the authenticated ticket and window, never
        // the durable actor ID or a client-supplied history position.
        const g=s.grant;
        must(g,'TICKET');
        if(!matches(windowProof,g.windowProof)||!Number.isSafeInteger(g.undoFrom)||g.undoFrom<0||g.undoFrom>view.revision)
          g.undoFrom=view.revision;
        g.windowProof=windowProof;
      }
      if(persistent&&s.grant)s.idleState={at:Date.now(),away:false,hold:false,deadline:0};
      sockets.set(actor,s);s.off('message',early);
      // still() fences queued commands and the old close handler checks identity.
      prior?.terminate();
      s.on('message',(raw,binary)=>{
        try{
          const incoming=binary?unpackBinary(raw,'submit'):JSON.parse(raw.toString());
          must(still(s)&&incoming.room===room,'SESSION');
          if(incoming.type==='probe'){
            must(Number.isSafeInteger(incoming.nonce),'PROBE');
            tx(s,{type:'awake',nonce:incoming.nonce});return;
          }
          if(idleMessage(s,incoming.type)||s.catchingUp)return;
          if(incoming.type==='alias'){if(s.grant)return;s.alias=visualName(incoming.alias);presence();return}
          if(incoming.type==='blur'){broadcast({type:'blur',actor},actor);return}
          if((incoming.edition??0)!==view.edition)return;
          if(incoming.type==='cursor'){
            const {base,target,offset,anchor=offset}=incoming;
            if(base!==view.revision||typeof target!=='string'||!Object.hasOwn(lengths,target))return;
            if(![offset,anchor].every(i=>Number.isSafeInteger(i)&&i>=0&&i<=lengths[target]))return;
            broadcast({type:'cursor',actor,target,offset,anchor,base},actor);return;
          }
          const action=incoming.action;
          must(s.grant?.role!=='viewer'&&incoming.type==='submit'&&action?.actor===actor,'KIND');
          must(clientSubmission(action,actor),'MISSING_TRANSACTION');
          // The JSON path must never accept an action which would have to
          // change its wire representation for the first time after COMMIT.
          if(!binary&&action.type==='edit')must(!largeCommand(action.command),'PAYLOAD');
          const weight=binary?Buffer.byteLength(JSON.stringify(action)):raw.length;
          must(binary?weight<=maxCommandBytes:raw.length<=65536||raw.length<=6*1024*1024+1024&&action.type==='edit'&&
            ['picture','paste'].includes(action.command?.type)&&Buffer.byteLength(JSON.stringify(action))<=6*1024*1024,'PAYLOAD');
          activity(s);
          received.push({at:performance.now(),action});
          const entry=[s,action,view.edition,weight];
          if(queue)queue.push(entry);
          else if(linkMs)setTimeout(()=>submit(...entry),linkMs);
          else void submit(...entry);
        }catch{s.close(1008,'Denied');const timer=setTimeout(()=>s.terminate(),500);timer.unref();s.once('close',()=>clearTimeout(timer))}
      });
      // Only a freshly authenticated editor receives the in-memory draft key.
      // It has no admission authority. Never include it in broadcasts or events.
      const g=s.grant;
      const privateDraft=msg.drafts===1&&g?.role==='editor'&&still(s)
        ?createHmac('sha256',tickets[0]).update(JSON.stringify(['onedit/drafts/v1',pin.app,
          room,g.generation,recoveryBase?history:g.edition,g.source,g.origin,g.documentId,g.userId,actor,g.draftEpoch,...(g.draftVersion?[g.draftVersion]:[])])).digest('hex')
        :undefined;
      synchronize(s,data.from,{type:'ready',serverNow:Date.now(),privateDraft,probe:true,room,actor,fileSha:msg.fileSha,ownerAttachment:view.attachment,keys:data.keys,
        ...(s.idleState?{idleV1:true}:{}),
        ...(recoveryBase?{recoveryBase:true,sourceSha:view.fileSha,undoFrom:g.undoFrom}:{}),
        seed:data.seed,log:data.log,head:view.revision,edition:view.edition,historyHead:view.head,serial:data.serial,
        expires:links.expires,generation:links.generation,sealed:expired(),...(actor==='A'&&!expired()?{invite:currentInvite()}:{})});
      events.push({event:'join',actor,last:msg.last,head:view.revision});presence();
    }).catch(e=>{
      if(persistent&&e.message==='LIMIT')s.close(4009,'Full');
      else if(['OFFLINE','SESSION_STALE','CAPACITY'].includes(e.message))s.terminate();
      else s.close(1008,'Denied');
    }).finally(()=>joining.delete(s));
  }
  return {
    share,connect,reset,hasGrant:key=>grants.has(key)&&validGrant(grants.get(key)),
    expire(){
      available();
      if(view&&!links.closed&&expired()&&!mailbox.inflight)endAccess('expired');
      if(persistent&&sockets.size)sweepIdle(Date.now());
    },
    idle(now,idleMs,store){
      if(activating||receiving||mailbox.inflight||sockets.size||joining.size||reservations.size||last+idleMs>now)return false;
      if(persistent&&grants.size){
        // No reader remains. Rebuild cell lengths on authenticated enter,
        // even if the grant cannot be parked yet (approval or budget).
        lengths={};
        // Never evict an incomplete admission, a live approval or a room
        // whose worker may have failed before confirming its last write.
        if(!view||!store)return false;
        for(const g of grants.values()){
          if(!g.actor||!validGrant(g))return false;
          if(g.proposals)for(const [id,p] of g.proposals){
            if(p.expiresAt>now)return false;
            g.proposals.delete(id);
          }
        }
        if(!store.save(room,view,lastExport,grants))return false;
        summary?.retire(links.generation,view);
        return true;
      }
      if(!grants.size&&!links.closed)summary?.retire(links.generation,view);
      return !grants.size;
    },
    get exportFailures(){return errors.exportFailures},
    get queued(){return mailbox.inflight},
    get online(){return sockets.size},
    get busy(){return !!(grants.size||activating||receiving||mailbox.inflight||sockets.size||joining.size||reservations.size)},
    get ready(){return !!view},get link(){return view&&!expired()?currentInvite():undefined},
    get sealed(){return expired()},get fileSha(){return view?.fileSha},
    close(){closed=true;for(const g of grants.values())retire(g,'ended');for(const s of [...sockets.values(),...joining])s.terminate();return mailbox.tail},
    // Test controls are available only inside the in-process regression fixture.
    ...(local?{controls:{
      events,refused,received,
      get head(){return view?.revision},get log(){return local.log},
      get projection(){return local.index},get texts(){return local.texts},get pending(){return queue?.length??0},
      pause(){assert.equal(queue,null);queue=[]},flush(desc=false){
        const pending=queue;queue=null;
        if(desc)pending.sort(([a],[b])=>b.actor.localeCompare(a.actor));
        for(const args of pending)void submit(...args);
      },
      hold(actor){assert(!held);held=actor},release,
      revoke(actor){local.revoke(actor);revoked.add(actor)},loseAck(actor){dropAck=actor},
      repeat(actor,id,changes={}){return submit(sockets.get(actor),{...local.log.find(e=>e.action.id===id).action,...changes},view.edition)},
      dropLink(actor){const s=sockets.get(actor);assert.ok(s);s.terminate()},
      failStorageOnce:local.failStorageOnce,restart(){local.restart();view=local.stamp()},verify:local.verify
    }}:{})
  };
}

export function acceptSocket(s,enter,acceptsApp=app=>app===pin.app){
  s.alive=true;s.on('pong',()=>{s.alive=true});s.on('error',()=>{});
  // Chrome can finish the upgrade before its busy main thread runs onopen.
  // Keep unauthenticated sockets separately bounded at the gateway. They never
  // acquire a document, session queue, guest reservation or worker.
  const guard=setTimeout(()=>s.terminate(),5000);
  s.on('close',()=>clearTimeout(guard));
  s.once('message',raw=>{
    clearTimeout(guard);
    try{
      must(raw.length<=65536,'SEED');
      const msg=JSON.parse(raw.toString());
      must(msg?.type==='enter'&&acceptsApp(msg.app)&&typeof msg.ticket==='string','SEED');
      enter(s,msg);
    }catch{s.close(1008,'Denied');const timer=setTimeout(()=>s.terminate(),500);timer.unref();s.once('close',()=>clearTimeout(timer))}
  });
}
export function ping(ws){
  for(const s of ws.clients)if(s.readyState===1){
    if(s.alive===false){s.terminate();continue}
    s.alive=false;s.ping();
  }
}

// Direct controller for network faults and synchronized browser fixtures. The
// launcher always uses createSession with the shared pool, never this listener.
export async function startRoom(folder,n,{linkMs=0,port=0,credentials=freshCredentials(n),resume=false,
    crashHook,source,publicOrigin,loopbackOrigin,expires=0,ttlMs=86400000}={}){
  assert(Number.isInteger(linkMs)&&linkMs>=0&&linkMs<=500);
  assert(Number.isInteger(n)&&n>=2&&n<=10&&credentials.tickets.length===n);
  mkdirSync(folder,{recursive:true,mode:0o700});
  assert.equal(existsSync(join(folder,'changes.db')),resume,'EXISTING_LEDGER_REQUIRED_ON_RESTART');
  const {createDocument}=await import('./room-engine.mjs');
  const events=[],local=createDocument(folder,{credentials,expires,source,crashHook,trace:events});
  const service=createSession(folder,{credentials,expires,ttlMs,linkMs,source,local,events,dispatch:local.run});
  let host,origin;
  const files=createRuntimeFiles(),ws=liveSockets();
  const httpd=http.createServer((req,res)=>{
    if(req.headers.host!==host)return reply(res,403,'DENIED');
    if(req.method==='POST'){
      if(req.headers.origin!==origin||req.headers['x-onedit-room']!=='1')return reply(res,403,'DENIED');
      return void service.share(req.url.slice(1),req,res);
    }
    void files.serveStatic(req,res,origin);
  });
  httpd.on('upgrade',(req,socket,head)=>{
    if(req.headers.host!==host||req.headers.origin!==origin||req.url!=='/live')return socket.destroy();
    ws.handleUpgrade(req,socket,head,s=>acceptSocket(s,service.connect));
  });
  const heartbeat=setInterval(()=>{service.expire();ping(ws)},15000);heartbeat.unref();
  httpd.listen(port,'127.0.0.1');await once(httpd,'listening');
  if(publicOrigin){const u=new URL(publicOrigin);must(u.protocol==='https:'&&u.origin===publicOrigin,'REQUIRE_HTTPS');host=u.host;origin=u.origin}
  else if(loopbackOrigin){const u=new URL(loopbackOrigin);must(u.protocol==='http:'&&u.hostname==='127.0.0.1'&&u.origin===loopbackOrigin,'LOCAL_ONLY');host=u.host;origin=u.origin}
  else {host='127.0.0.1:'+httpd.address().port;origin='http://'+host}
  return Object.defineProperties({
    port:httpd.address().port,urls:source?credentials.tickets.map(secret=>origin+'/#lab='+secret):[],
    origin,ownerUrl:origin+'/#start='+credentials.tickets[0],
    get link(){return service.link?origin+'/#share='+service.link:undefined},
    get fileSha(){return service.fileSha},get sealed(){return service.sealed},get online(){return service.online},
    async close(){
      clearInterval(heartbeat);for(const s of ws.clients)s.terminate();
      ws.close();httpd.closeAllConnections();httpd.close();
      await service.close();files.clear();
      if(source)writeFileSync(join(folder,'room.json'),JSON.stringify({pin,seq:service.controls.head,
        log:local.log,events,received:service.controls.received,refused:service.controls.refused,texts:local.texts},null,2));
      local.dispose();
    }
  },Object.getOwnPropertyDescriptors(service.controls));
}
