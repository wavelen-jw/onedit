import {diagnosticEnd,isDiagnostic,type DiagnosticSummary,type DiagnosticEnd} from './diagnostics.js';
import {AIError,isId,isObject,limits,reportBudget,type Approval,type Binding,type ErrorBody} from '../ai-integration/contract.js';
import {check,connectSchema,connectedSchema,eventSchema,mutatingReceipt,replies,requests,version,versionMatches,
 type Input,type Output,type Method,type Scope,type Prepared,type Proposal,type State,type Snapshot} from './wire.js';

import {checkedOpenFeature} from './open.js';

type Options={binding?:Binding;operationId?:string};
type Connected={permissions:Scope[];state?:State};
export type HostEvent={type:'event';event:string;sequence:number;state?:State};
type Waiting={beginLoad?:()=>void;method:'connect'|Method;operationId?:string;resolve:(x:unknown)=>void;reject:(e:unknown)=>void;timer:ReturnType<typeof setTimeout>};

export class OutcomeUnknown extends Error {
 readonly code='OUTCOME_UNKNOWN';
 readonly recovery='check-operation';
 constructor(readonly operationId:string){super('완료 여부를 알 수 없습니다. 같은 세션의 getOperation으로 먼저 확인하세요.');}
}
const remoteError=(x:unknown)=>{const e=x as ErrorBody;return new AIError(e.code,e.message,e.recovery,e.retryable)};
async function verifyTransfer(value:unknown){
 if(!isObject(value)||!(value.bytes instanceof ArrayBuffer)||value.bytes.byteLength!==value.byteLength||
    value.bytes.byteLength<1||value.bytes.byteLength>limits.fileBytes)
  throw new AIError('INVALID_REQUEST','파일 길이가 맞지 않습니다.');
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',value.bytes)),v=>v.toString(16).padStart(2,'0')).join('');
 if(hash!==value.sha256)throw new AIError('INVALID_REQUEST','파일 SHA-256이 맞지 않습니다.');
}

type StopReason='auth-expired'|'viewer'|'revoked'|'room-expired';
type StopReceipt={reason:StopReason;queued:number;awaitingAck:number;parked:number;composing:boolean;reviewRequired:boolean;backup:'saved'|'empty'|'unavailable'};
export class OneditHostClient {
 private suspended=false;
 private stopping?:{id:string;finish:(r?:StopReceipt)=>void};
 suspendLive(reason:StopReason):Promise<StopReceipt>{
  if(this.closed||this.stopping||!['auth-expired','viewer','revoked','room-expired'].includes(reason))
    return Promise.reject(new AIError('INVALID_REQUEST','공동편집 연결을 확인하세요.'));
  return new Promise((resolve,reject)=>{
   const id=crypto.randomUUID();
   this.suspended=true;
   const timer=setTimeout(()=>this.stopping?.finish(),5000);
   this.stopping={id,finish:r=>{
    clearTimeout(timer);this.stopping=undefined;
    if(r)resolve(r);else reject(new AIError('TIMEOUT','보관 결과를 확인하지 못했습니다. 창을 유지하세요.'));
   }};
   try{this.port.postMessage({...version,sessionId:this.sessionId,type:'suspend-live-v1',requestId:id,reason})}
   catch{this.stopping.finish()}
  });
 }
 private pending=new Map<string,Waiting>();
 private listeners=new Set<(e:HostEvent)=>void>();
 private closed=false;
 private sequence=0;
 private constructor(private readonly port:MessagePort,readonly sessionId:string){
  port.onmessage=e=>void this.receive(e.data);
  port.onmessageerror=()=>this.close(false);port.start();
 }
 static async connect(frame:HTMLIFrameElement,origin:string,options:{sessionProof:string;permissions:Scope[];sessionId?:string;checkedOpen?:boolean;liveSync?:boolean;liveIdle?:boolean;print?:boolean;memos?:boolean;memoAuthor?:string}){
  let target:URL;
  try{target=new URL(origin);}catch{throw new AIError('ORIGIN_NOT_ALLOWED','정확한 편집기 origin이 필요합니다.');}
  if(target.origin!==origin||!(target.protocol==='https:'||target.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(target.hostname))||
   !frame.contentWindow||new URL(frame.src,location.href).origin!==origin)
   throw new AIError('ORIGIN_NOT_ALLOWED','편집기 origin과 iframe이 일치해야 합니다.');
  const sessionId=options.sessionId??crypto.randomUUID(),requestId=crypto.randomUUID();
  // A nested print surface inherits all sandbox restrictions.
  const print=options.print===true&&(!frame.hasAttribute('sandbox')||frame.sandbox.contains('allow-modals'));
  const hello={...version,...(options.memos?{memos:true,...(options.memoAuthor?{memoAuthor:options.memoAuthor}:{})}:{}),...(print?{print:true}:{}),type:'connect',sessionId,requestId,permissions:options.permissions,sessionProof:options.sessionProof,...(options.liveSync?{liveSync:true}:{}),...(options.liveIdle?{liveIdle:true}:{}),...(options.checkedOpen?{feature:checkedOpenFeature}:{})};
  check(connectSchema,hello);
  const ports=new MessageChannel(),client=new OneditHostClient(ports.port1,sessionId);
  const live=new URL(frame.src,location.href).pathname==='/ai/live/';
  const cancelled=()=>client.close(false);
  let detach:MutationObserver|undefined;
  if(live){
   ports.port1.addEventListener('close',cancelled,{once:true});
   // Some browsers never deliver MessagePort.close when a frame goes away.
   // Observe just the frame's ancestor chain, only while connect is pending.
   if(frame.isConnected){
    const target=frame.contentWindow;
    detach=new MutationObserver(()=>{
     if(!frame.isConnected||frame.contentWindow!==target)client.close();
    });
    for(let parent=frame.parentNode;parent;parent=parent.parentNode)
     detach.observe(parent,{childList:true});
   }
  }
  try{
   const connected=await client.send<Connected>('connect',requestId,()=>frame.contentWindow!.postMessage(hello,origin,[ports.port2]),
    undefined,live);
   if(!connected.permissions.every(p=>options.permissions.includes(p)))throw new AIError('INVALID_REQUEST','허용되지 않은 권한 응답입니다.');
   return {client,connected};
  }catch(e){client.close(live&&e instanceof AIError&&e.code==='TIMEOUT');ports.port2.close();throw e;}
  finally{detach?.disconnect();if(live)ports.port1.removeEventListener('close',cancelled);}
 }
 private send<T>(method:Waiting['method'],requestId:string,post:()=>void,operationId?:string,liveConnect=false):Promise<T>{
  if(this.closed)return Promise.reject(new AIError('SESSION_CLOSED','연결이 종료되었습니다.'));
  if(this.pending.size>=16)return Promise.reject(new AIError('BUSY','연결 대기 요청 한도입니다.'));
  return new Promise<T>((resolve,reject)=>{
   const timeout=()=>{
    this.pending.delete(requestId);
    reject(operationId?new OutcomeUnknown(operationId):new AIError('TIMEOUT','응답을 받지 못했습니다.'));
   };
   const timer=setTimeout(timeout,method==='prepareDocument'?reportBudget.longMarkdownLayoutMs+15000:10000);
   const waiting:Waiting={method,operationId,resolve:resolve as Waiting['resolve'],reject,timer};
   if(liveConnect&&method==='connect'){
    const until=performance.now()+10000;
    waiting.beginLoad=()=>{
     // A single progress notice for this handshake, never a rolling timeout.
     waiting.beginLoad=undefined;
     if(performance.now()>=until)return;
     try{this.port.postMessage({...version,type:'live-load-ack-v1',sessionId:this.sessionId,connectId:requestId})}
     catch{this.close(false);return}
     clearTimeout(waiting.timer);
     waiting.timer=setTimeout(timeout,32000);
    };
   }
   this.pending.set(requestId,waiting);
   try{post();}catch(e){clearTimeout(timer);this.pending.delete(requestId);reject(e);}
  });
 }
 private async receive(raw:unknown){
  if(!isObject(raw)||raw.sessionId!==this.sessionId||!versionMatches(raw))return;
  if(raw.type==='live-load-v1'){
   // No requestId: older clients ignore this optional port control message.
   if(isId(raw.connectId)&&Object.keys(raw).length===Object.keys(version).length+3)
    this.pending.get(raw.connectId)?.beginLoad?.();
   return;
  }
  if(raw.type==='suspend-live-v1'){
   const r=raw.result;
   if(this.stopping&&this.stopping.id===raw.requestId&&isObject(r)&&Object.keys(r).length===7&&
     ['auth-expired','viewer','revoked','room-expired'].includes(String(r.reason))&&
     ['saved','empty','unavailable'].includes(String(r.backup))&&
     typeof r.reason==='string'&&typeof r.backup==='string'&&
     [r.queued,r.parked,r.awaitingAck].every(n=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0)&&
     typeof r.composing==='boolean'&&typeof r.reviewRequired==='boolean')this.stopping.finish(r as StopReceipt);
   return;
  }
  if(raw.type==='diagnostics-v1'){
   const d=this.diagnostic;
   if(!d||!isDiagnostic(raw.summary))return;
   const final=raw.summary.reason!=='interval';
   if(final){this.diagnostic=undefined;d.done?.(true)}
   try{d.listener(raw.summary)}catch{}
   return;
  }
  if(raw.type==='event'){
   try{check(eventSchema,raw);}catch{return;}
   const seq=raw.sequence as number;
   if(seq<=this.sequence)return;
   if(seq!==this.sequence+1)for(const f of this.listeners)try{f({type:'event',event:'resync-required',sequence:seq});}catch{}
   this.sequence=seq;
   for(const f of this.listeners)try{f(raw as unknown as HostEvent);}catch{}
   if(raw.event==='session-closed')this.close(false);
   return;
  }
  if(!isId(raw.requestId))return;
  const w=this.pending.get(raw.requestId);if(!w)return;
  const schema=w.method==='connect'?connectedSchema:replies[w.method];
  const result=raw.result;
  try{
   check(schema,raw,w.method==='exportDocument'&&isObject(result)&&result.bytes instanceof ArrayBuffer?result.bytes:undefined);
   if(raw.ok&&w.method==='exportDocument')await verifyTransfer(result);
  }catch(e){
   if(this.pending.get(raw.requestId)!==w)return;
   this.pending.delete(raw.requestId);clearTimeout(w.timer);
   w.reject(w.operationId?new OutcomeUnknown(w.operationId):e);return;
  }
  if(this.pending.get(raw.requestId)!==w)return;
  this.pending.delete(raw.requestId);clearTimeout(w.timer);
  if(raw.ok)w.resolve(result);
  else if(w.operationId&&isObject(raw.error)&&raw.error.code==='OUTCOME_UNKNOWN')w.reject(new OutcomeUnknown(w.operationId));
  else w.reject(remoteError(raw.error));
 }
 async request<M extends Method>(method:M,params:Input[M],options:Options={}):Promise<Output[M]>{
  if(this.suspended)throw new AIError('SESSION_CLOSED','중지된 공동편집 세션입니다. 다시 입장하세요.');
  const requestId=crypto.randomUUID();
  // Keep the caller's original file bytes. Copy to an owned transferable first.
  let payload:unknown=params,transfer:ArrayBuffer[]=[];
  const file:unknown=params;
  const binary=method==='openDocument'&&isObject(file)&&file.bytes instanceof ArrayBuffer?file.bytes:undefined;
  const envelope={...version,type:'request',requestId,sessionId:this.sessionId,method,params,
    ...(options.binding!==undefined?{binding:options.binding}:{}),...(options.operationId!==undefined?{operationId:options.operationId}:{})};
  check(requests[method],envelope,binary);
  const fixedBinding=binary&&options.binding?structuredClone(options.binding):undefined;
  if(binary){
   const bytes=binary.slice(0);
   payload=structuredClone({...params,bytes},{transfer:[bytes]});
   await verifyTransfer(payload);transfer=[(payload as {bytes:ArrayBuffer}).bytes];
  }
  return this.send<Output[M]>(method,requestId,()=>this.port.postMessage({...envelope,params:payload,...(fixedBinding?{binding:fixedBinding}:{})},transfer),
   mutatingReceipt(method)?options.operationId:undefined);
 }
 subscribe(fn:(e:HostEvent)=>void){this.listeners.add(fn);return()=>this.listeners.delete(fn);}
 private diagnostic?:{listener:(s:DiagnosticSummary)=>void;done?:(ok:boolean)=>void};
 subscribeDiagnostics(listener:(summary:DiagnosticSummary)=>void){
  if(this.closed||this.diagnostic||typeof listener!=='function')
   throw new AIError('INVALID_REQUEST','진단 구독 상태를 확인하세요.');
  const current:{listener:(s:DiagnosticSummary)=>void;done?:(ok:boolean)=>void}={listener};
  const send=(action:DiagnosticEnd|'start')=>this.port.postMessage({...version,sessionId:this.sessionId,type:'diagnostics-v1',action});
  send('start');this.diagnostic=current;
  return (reason:DiagnosticEnd='unsubscribe'):Promise<boolean>=>{
   if(current!==this.diagnostic||current.done||!diagnosticEnd(reason))return Promise.resolve(false);
   return new Promise(resolve=>{
    const timer=setTimeout(()=>{if(this.diagnostic===current)this.diagnostic=undefined;resolve(false)},1500);
    current.done=ok=>{clearTimeout(timer);resolve(ok)};
    send(reason);
   });
  };
 }
 close(notify=true){
  this.stopping?.finish();
  this.diagnostic?.done?.(false);this.diagnostic=undefined;
  if(this.closed)return;this.closed=true;
  if(notify)try{this.port.postMessage({...version,type:'disconnect',sessionId:this.sessionId});}catch{}
  this.port.close();
  for(const w of this.pending.values()){
   clearTimeout(w.timer);w.reject(w.operationId?new OutcomeUnknown(w.operationId):new AIError('SESSION_CLOSED','연결이 종료되었습니다.'));
  }
  this.pending.clear();this.listeners.clear();
 }
 async createFromChat(input:Input['prepareDocument'],binding:Binding,review:(draft:Readonly<Prepared>)=>Promise<Approval|null>,operationId:string=crypto.randomUUID()){
  const draft=await this.request('prepareDocument',input,{binding});
  const approval=await review(structuredClone(draft));
  if(!approval)return {cancelled:true} as const;
  return this.request('commitPreparedDocument',{candidateId:draft.candidateId,approval},{binding,operationId});
 }
 /** Take a snapshot explicitly before moving focus. Never capture from here. */
 async revisePinnedSelection(snapshot:Snapshot,
  propose:(input:{segmentKey:string;text:string;context?:Output['readSelection']['context']})=>Promise<{segmentKey:string;replacement:string}>,
  review:(draft:Readonly<Proposal>)=>Promise<Approval|null>,operationId:string=crypto.randomUUID(),context?:Input['readSelection']['context']){
  const {binding,snapshotId,targetId,sourceSha256,formatDigest}=structuredClone(snapshot);
  let draft:Proposal|undefined,unknown=false;
  try{
   const selected=await this.request('readSelection',{snapshotId,...(context?{context}:{})},{binding});
   const change=await propose({segmentKey:selected.segmentKey,text:selected.text,...(context&&selected.context?{context:selected.context}:{})});
   if(!isObject(change)||Object.keys(change).length!==2||change.segmentKey!==selected.segmentKey||typeof change.replacement!=='string')
    throw new AIError('SOURCE_MISMATCH','선택된 대상의 수정문만 사용하세요.');
   draft=await this.request('previewEdits',{snapshotId,targetId,replacement:change.replacement},{binding});
   if(draft.targetId!==targetId||draft.sourceSha256!==sourceSha256||draft.formatDigest!==formatDigest||
      draft.before!==selected.text||draft.after!==change.replacement)
    throw new AIError('SOURCE_MISMATCH','미리보기가 선택된 대상과 다릅니다.');
   const approval=await review(structuredClone(draft));
   if(!approval)return {cancelled:true} as const;
   return await this.request('applyProposal',{proposalId:draft.proposalId,approval},{binding,operationId});
  }catch(e){unknown=e instanceof OutcomeUnknown;throw e;}
  finally{
   if(!unknown){
    if(draft)void this.request('discardProposal',{proposalId:draft.proposalId},{binding}).catch(()=>{});
    void this.request('releaseSnapshot',{snapshotId},{binding}).catch(()=>{});
   }
  }
 }
}
