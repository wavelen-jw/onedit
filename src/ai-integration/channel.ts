import {setMemoAuthor} from '../review-memo-marks.js';
import {configuredHostOrigins,validOrigin} from '../host-origins.js';
export {validOrigin} from '../host-origins.js';
import {attachDiagnostics,EditorDiagnostics} from '../editor-diagnostics.js';
import {diagnosticEnd,type DiagnosticReason} from '../ai-host-v1/diagnostics.js';
import type {LiveBridge} from '../live-bridge.js';
import {setPrintGrant} from '../embedded-print.js';
import {admitRoom,hostRoom} from '../live-host.js';
import {AIService,type Adopter,type HostPresentation,type Authority,type AuthorityRequest} from './service.js';
import {AIError,exact,isId,methods,type Permission} from './contract.js';
import {ExternalHost} from '../host-v2.js';
import {check,connectSchema,disconnectSchema,version,versionMatches} from '../ai-host-v1/wire.js';
import {routeHostV1} from '../ai-host-v1/bridge.js';
import type {NextHostAdapter} from '../host.js';
import {checkedOpenFeature,type HostOpenGate} from '../ai-host-v1/open.js';
import {configuredHostOpenGate} from '../ai-host-v1/open-gate.js';

const permissionSet=['read','edit','lifecycle','save','targets-v1','release-export-v1'] as const;
type Options={origins:readonly string[];permissions:readonly Permission[];
 openGate?:HostOpenGate;observeNative?:(publish:(()=>void)|undefined)=>void;
 presentation?:HostPresentation;
 policy:(sessionProof:string)=>Authority;adopt:Adopter;busy:()=>boolean;redraw:()=>void};
/** Parent admission is owned by the editor deployment, not request/query content.
 * Never use '*' or a received origin as the allowlist. */
export function connectAIHost(win:Window,host:NextHostAdapter,options:Options){
 const wire=version;
 const eventName=(v:string)=>v.replace(/[A-Z]/g,c=>'-'+c.toLowerCase());
 const origins=new Set(options.origins.filter(validOrigin));
 if(win.parent===win||!origins.size)return ()=>{};
 let active:{port:MessagePort;service:AIService;sessionId:string;read:boolean;editable:boolean;watchSelection?:boolean;seq:number;lastLive?:string;lastSelection?:string;last?:ReturnType<AIService['state']>}|undefined;
 let shared:LiveBridge|undefined;
 let pending=false,closed=false;
 let admitting:AbortController|undefined;
 const requestOpen=win.document.querySelector('meta[name="onedit-host-open"][content="request-v1"]');
 let clearOpen:(()=>void)|undefined;
 const requestSave=win.document.querySelector('meta[name="onedit-host-save"][content="request-v1"]');
 // Presentation only. The host still needs the normal origin, session and save grants.
 const externalBar=requestSave && !hostRoom && win.document.querySelector(
   'meta[name="onedit-host-document-bar"][content="external-v1"]');
 function syncDocumentBar(state:ReturnType<AIService['state']>|undefined){
  if(!externalBar)return;
  const enabled=!!saveHandler && !!state && !state.readonly && state.source?.scope!=='readonly' &&
    !!active?.editable && !shared;
  win.document.body.toggleAttribute('data-host-document-bar',enabled);
 }
 let saveHandler:(()=>void)|undefined;
 const save=()=>saveHandler?.();
 if(requestSave)win.document.addEventListener('onedit:host-save',save);
 const used=new Set<string>();
 let monitor:EditorDiagnostics|undefined;
 function finish(reason:DiagnosticReason){
  if(!monitor)return;
  const d=monitor;monitor=undefined;attachDiagnostics(undefined);d.close(reason);
 }
 function stop(reason:DiagnosticReason='disconnect'){
  admitting?.abort();
  finish(reason);
  const a=active;if(!a)return;active=undefined;
  clearOpen?.();clearOpen=undefined;
  saveHandler=undefined;
  syncDocumentBar(undefined);
  setPrintGrant(win.document);
  win.document.body.removeAttribute('data-live-host-save');
  try{a.port.postMessage({type:'event',event:eventName('sessionClosed'),sequence:++a.seq,sessionId:a.sessionId,...wire})}catch{}
  setMemoAuthor(host.editor);
  a.service.close();shared?.disconnectHost();a.port.close();
 }
 function publish(snapshot?:ReturnType<AIService['notification']>,source?:Event){
  const a=active;if(!a?.read||a.service.isReplacingOpen())return;
  // During IME, never sample provisional content or publish intermediate
  // document states. Invalidate an opted-in selection once per transition.
  if(a.service.engine.a.transientEdit){
   if(a.watchSelection&&a.last&&!a.last.composition){
    a.last={...a.last,composition:true,hasSelection:false};
    a.port.postMessage({type:'event',event:'selection-changed',sessionId:a.sessionId,sequence:++a.seq,...wire,state:a.last});
   }
   return;
  }
  const {last:state,lastSelection,lastLive}=snapshot??a.service.notification(source),last=a.last;
  if(state.readonly!==last?.readonly||state.source?.scope!==last?.source?.scope)syncDocumentBar(state);
  if(a.service.printEnabled)win.document.dispatchEvent(new Event('onedit:print-state'));
  const selectionChanged=!last||last.composition!==state.composition||last.hasSelection!==state.hasSelection||
   a.lastSelection!==undefined&&a.lastSelection!==lastSelection;
  const push=(event:string)=>{a.port.postMessage({type:'event',event:eventName(event),sessionId:a.sessionId,sequence:++a.seq,...wire,state});};
  try{
   if(state.binding.documentInstanceId!==last?.binding.documentInstanceId||state.binding.mutationRevision!==last?.binding.mutationRevision)push('documentChanged');
   if(state.live&&lastLive!==a.lastLive)push('operationProgress');
   if(selectionChanged)push('selectionChanged');
   if(last&&state.dirty!==last.dirty)push('dirtyChanged');
  }catch{stop();}
  a.last=state;a.lastSelection=lastSelection;a.lastLive=lastLive;
 }
 const receive=async(event:MessageEvent)=>{
  const h=event.data;
  if(closed||pending||event.source!==win.parent||!origins.has(event.origin)||event.ports.length!==1)return;
   // Only an allowed parent can receive a negotiation error; never call policy first.
   if(!h||h.protocol!==version.protocol||h.type!=='connect'||!isId(h.requestId)||!isId(h.sessionId))return;
   if(versionMatches(h)){try{check(connectSchema,h)}catch{return;}}
  const port=event.ports[0],sessionId=h.sessionId;
  const answer=(payload:unknown)=>port.postMessage(payload);
  if(!versionMatches(h)){
   answer({type:'connected',...wire,requestId:h.requestId,sessionId,ok:false,error:{code:'UNSUPPORTED_CONTRACT',message:'지원하지 않는 계약입니다.',retryable:false,recovery:'none'}});
   port.close();return;
  }
  if(used.has(sessionId)||used.size>=64){port.close();return;}
  const requested=h.permissions as unknown[];
  const permissions=options.permissions.filter(v=>requested.includes(v)&&(v!=='release-export-v1'||requested.includes('save')&&options.permissions.includes('save'))&&(v!=='targets-v1'||['read','edit'].every(p=>requested.includes(p)))&&Object.values(methods).includes(v));
  const auth:Authority=hostRoom?async()=>!!shared:options.policy(h.sessionProof);
  pending=true;
  let granted=false;
  let rejected:AIError|undefined;
  try{
    if(hostRoom){
      if(!active&&permissions.includes('read')&&!h.feature){
        const admission=admitting=new AbortController();
        const cancel=()=>admission.abort();
        let acceptLoad:(()=>void)|undefined;
        const control=({data}:MessageEvent)=>{
          if(!versionMatches(data)||data.sessionId!==sessionId)return;
          if(data.type==='disconnect'){
            try{check(disconnectSchema,data);cancel()}catch{}
          }else if(data.type==='live-load-ack-v1'&&data.connectId===h.requestId&&
                   Object.keys(data).length===Object.keys(wire).length+3){
            acceptLoad?.();
            acceptLoad=undefined;
          }
        };
        port.addEventListener('close',cancel,{once:true});
        port.addEventListener('message',control);
        port.start();
        try{
          shared=await admitRoom(h.sessionProof,event.origin,sessionId,permissions.includes('edit'),admission,
            accept=>{
              acceptLoad=accept;
              answer({type:'live-load-v1',...wire,sessionId,connectId:h.requestId});
            });
        }finally{
          port.removeEventListener('message',control);
          port.removeEventListener('close',cancel);
          admitting=undefined;
        }
        shared.syncDetails=h.liveSync===true;
        shared.idleDetails=h.liveIdle===true;
        const live=shared.hostState();
        host.binding={documentId:live.documentId,workingCopyId:live.room,baseVersion:String(live.edition)};
        granted=true;
      }
    }else granted=await auth({method:'connect',sessionId,origin:event.origin,permissions})===true;
  }catch(e){if(hostRoom&&e instanceof AIError)rejected=e}
  finally{pending=false;}
  if(closed||!granted){
   if(!closed)answer({type:'connected',...wire,requestId:h.requestId,sessionId,ok:false,error:rejected?.toWire()??{code:'PERMISSION_DENIED',message:'연결 권한을 확인할 수 없습니다.',retryable:false,recovery:'none'}});
   port.close();return;
  }
  stop("replaced");used.add(sessionId);
  const service=new AIService(new ExternalHost(host),sessionId,event.origin,permissions,auth,options.adopt,options.busy,options.redraw,Date.now,true,h.feature===checkedOpenFeature,options.openGate);
  service.live=shared;
  if(!shared)service.presentation=options.presentation;
  const read=permissions.includes('read');
  const connection={port,service,sessionId,read,editable:permissions.includes('edit'),seq:0,
   ...(read?service.notification():{})};
  active=connection;
  if(h.memos===true&&read){
   service.memoEnabled=true;
   if(!shared&&typeof h.memoAuthor==='string'){service.memoAuthor=h.memoAuthor;setMemoAuthor(host.editor,h.memoAuthor);}
  }
  if(h.print===true&&read&&permissions.includes('edit')&&(!shared||shared.hostRole==='editor')){
   service.printEnabled=true;
   setPrintGrant(win.document,{ready:()=>service.printReady(),authorize:()=>service.authorizePrint()});
  }
  if(requestOpen&&read){
   const button=win.document.querySelector<HTMLButtonElement>('#host-open-button');
   if(button){
    // Navigation intent only. Never open a picker or transfer a document here.
    const ask=()=>{
     if(active!==connection||service.isReplacingOpen()||service.engine.a.transientEdit||
        options.busy()||win.document.querySelector('dialog[open]')||
        (shared&&shared.hostState().status!=='online'))return;
     win.parent.postMessage({type:'onedit-open-request-v1',sessionId},event.origin);
    };
    service.openRequestEnabled=true;
    button.onclick=e=>{if(e.detail<2)ask()};
    button.hidden=false;button.disabled=false;
    clearOpen=()=>{button.onclick=null;button.disabled=true;button.hidden=true};
   }
  }
  if(requestSave&&read&&(shared?shared.hostRole==='editor':permissions.includes('save'))){
   if(shared)win.document.body.setAttribute('data-live-host-save','');
   saveHandler=()=>{
    if(active!==connection)return;
    const live=shared?.hostState();
    if(live&&(live.status!=='online'||live.pending||live.role!=='editor'||options.busy()||service.engine.a.transientEdit))return;
    win.parent.postMessage({type:'onedit-save-request-v1',sessionId},event.origin);
   };
  }
  syncDocumentBar(connection.last);
  let suspended=false;
  port.onmessage=async ({data})=>{
   if(active!==connection||data?.sessionId!==sessionId)return;
   if(data?.type==='suspend-live-v1'){
    if(!shared||!read||!versionMatches(data)||!isId(data.requestId)||
      !['auth-expired','viewer','revoked','room-expired'].includes(data.reason))return;
    suspended=true;
    const result=await shared.suspendHost(data.reason);
    if(active===connection)answer({...wire,sessionId,type:'suspend-live-v1',requestId:data.requestId,result});
    return;
   }
   if(suspended&&data.type!=='disconnect')return;
   if(data?.type==='diagnostics-v1'){
    if(!read||!versionMatches(data))return;
    if(data.action==='start'&&!monitor){
     monitor=new EditorDiagnostics(shared?'shared':'personal',summary=>answer({...wire,sessionId,type:'diagnostics-v1',summary}));
     attachDiagnostics(monitor);
     shared?.sampleDiagnostics();
    }else if(diagnosticEnd(data.action))finish(data.action);
    return;
   }
   if(data?.type==='disconnect'){
    try{check(disconnectSchema,data);stop()}catch{}return;
   }
   if(!isId(data?.requestId))return;
   try{
    const loading=monitor&&(data.method==='openDocument'||data.method==='commitPreparedDocument')?monitor:undefined;
    const started=loading?performance.now():0;
    const reply=await routeHostV1(service,sessionId,data,permissions);
    if(!reply||active!==connection)return;
    if(loading&&monitor===loading){
     loading.metrics.load.add(performance.now()-started);
     if(!reply.data.ok)loading.metrics.failures++;
    }
    if(data.method==='getState'&&reply.data.ok&&data.params?.selectionStatus===true)active.watchSelection=true;
    if(data.method==='applyProposal'&&reply.data.ok&&'result' in reply.data&&
       (reply.data.result as {applied?:boolean}).applied&&connection.editable&&!options.busy()){
     // Move the keyboard only on a confirmed edit, before the parent receives its receipt.
     try{
      const doc=win.document;
      const policy=(doc as Document & {featurePolicy?:{features():string[];allowsFeature(name:string):boolean}}).featurePolicy;
      const feature='focus-without-user-activation';
      // A delayed receipt can arrive after the frame lost transient activation.
      if(doc.hasFocus() || win.navigator.userActivation?.isActive ||
         (policy?.features().includes(feature) && policy.allowsFeature(feature)))
       doc.getElementById('input')?.focus({preventScroll:true});
     }catch{/* Focus cannot invalidate an applied receipt. */}
    }
    port.postMessage(reply.data,reply.transfer);
    let snapshot:ReturnType<AIService['notification']>|undefined;
    if(reply.data.ok){
     const event=data.method==='acknowledgeSave'?'saved':data.method==='previewEdits'?'proposalReady':
       data.method==='openDocument'||data.method==='applyProposal'||data.method==='commitPreparedDocument'||data.method==='cancelOperation'?'operationProgress':null;
     if(event&&connection.read){
      snapshot=service.notification();
      answer({type:'event',event:eventName(event),sequence:++connection.seq,sessionId,...wire,state:snapshot.last});
     }
    }
    publish(snapshot);
   }catch{stop();}
  };
  port.onmessageerror=()=>{if(active===connection)stop()};
  port.start();
  answer({type:'connected',...wire,requestId:h.requestId,sessionId,ok:true,result:{permissions,...(connection.read?{state:connection.last}:{})}});
  answer({type:'event',event:'ready',sequence:++connection.seq,sessionId,...wire,...(connection.read?{state:connection.last}:{})});
 };
 win.addEventListener('message',receive);
 // Reuse current UI notification for native edits without logging content.
 const changed=(event?:Event)=>{if(active)try{publish(undefined,event)}catch{stop()}};
 win.document.addEventListener('rhwp:editor-state',changed);
 const ime=(event:Event)=>{
  const session=active;
  if(!session?.read||event.target!==win.document.getElementById('input'))return;
  if(event.type==='compositionstart')session.service.presentation?.({matchesSaved:false});
  if(session.watchSelection)queueMicrotask(()=>{if(active===session)changed()});
 };
 win.document.addEventListener('compositionstart',ime);
 win.document.addEventListener('compositionend',ime);
 options.observeNative?.(changed);
 // A cached shared frame keeps its existing port. LiveBridge drops its socket
 // and reauthenticates on pageshow. Real exits and explicit disconnect still close.
 const leaving=(e:PageTransitionEvent)=>{if(!e.persisted||!shared)stop('pagehide')};
 win.addEventListener('pagehide',leaving);
 return ()=>{
  win.document.removeEventListener('compositionstart',ime);
  win.document.removeEventListener('compositionend',ime);
  win.document.removeEventListener('onedit:host-save',save);closed=true;win.removeEventListener('message',receive);win.document.removeEventListener('rhwp:editor-state',changed);win.removeEventListener('pagehide',leaving);options.observeNative?.(undefined);stop()};
}
export function connectConfiguredAIHost(host:NextHostAdapter,adopt:Adopter,busy:()=>boolean,redraw:()=>void,
 observeNative?:(publish:(()=>void)|undefined)=>void,presentation?:HostPresentation){
 // Set only in deployment-owned editor HTML; no such tag is shipped by default.
 const origins=configuredHostOrigins(document);
 if(window.parent===window||!origins)return;
 if(!origins.length)return ()=>{}; // Explicit opt-in misconfiguration fails closed.
 return connectAIHost(window,host,{origins,permissions:hostRoom?['read','edit']:permissionSet,adopt,busy,redraw,observeNative,presentation,openGate:configuredHostOpenGate(host.adapter.doc),
  policy:sessionProof=>async (request:AuthorityRequest)=>{
   const response=await fetch('/api/onedit-ai/authorize',{method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',
    headers:{'content-type':'application/json'},body:JSON.stringify({...request,...version,sessionProof}),signal:AbortSignal.timeout(5000)});
   if(!response.ok)return false;
   // The controlled policy endpoint replies with a small, typed decision.
   const reader=response.body?.getReader();if(!reader)return false;
   let size=0;const parts:Uint8Array[]=[];
   try{
    for(;;){const r=await reader.read();if(r.done)break;size+=r.value.byteLength;
     if(size>256){await reader.cancel();return false;}parts.push(r.value);}
   }finally{reader.releaseLock();}
   const bytes=new Uint8Array(size);let offset=0;
   for(const part of parts){bytes.set(part,offset);offset+=part.byteLength;}
   const answer=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
   if(exact(answer,['allowed'])&&answer.allowed===true)return true;
   if(request.method==='openDocument'&&exact(answer,['allowed','code'])&&answer.allowed===false&&
    (answer.code==='STALE_DOCUMENT'||answer.code==='INVALID_APPROVAL'||answer.code==='PERMISSION_DENIED'))
    return {allowed:false,code:answer.code};
   return false;
  }});
}
