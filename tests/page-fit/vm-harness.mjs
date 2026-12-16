// Executes unchanged browser ESM/WASM with local file-backed fetch under Node 22.
// Hash verification, checked native external-open, export validation stay active.
// DOM rendering/keyboard events are deliberately not simulated or claimed.
import vm from 'node:vm';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {MessageChannel} from 'node:worker_threads';
import {collectBuildInputs} from '../../scripts/build-inputs.mjs';
import {verifyCandidateRuntime} from '../../scripts/candidate-runtime.mjs';
const here=path.dirname(fileURLToPath(import.meta.url)), root=path.resolve(here,'../..');
// Use the normal build, including its staged Markdown parser and verified WASM.
const {source} = await collectBuildInputs(root);
const candidate = path.join(root,'output/unified-development',source.slice(0,16));
await verifyCandidateRuntime(candidate,root);
const compiled = path.join(candidate,'src');
const development = path.join(candidate,'development');
const assets = JSON.parse(await fs.readFile(path.join(candidate,'asset-manifest.json'),'utf8')).files;

export async function harness(authorize = async () => true, {release=false,targets=false}={}){
 const origin='http://127.0.0.1:47731', modules=new Map();
 const servedAsset=p=>{
   const relative=p.slice('/editor/'.length);
   if(p.startsWith('/editor/assets/') && Object.hasOwn(assets,relative))return path.join(candidate,relative);
 };
 const location=new URL(origin+'/host.html');
 const win={location,parent:{},document:{querySelector:()=>null}};
 const context=vm.createContext({console,URL,TextEncoder,TextDecoder,crypto,performance,WebAssembly,Intl,Uint8Array,Uint16Array,Uint32Array,Int32Array,Float32Array,Float64Array,ArrayBuffer,DataView,MessageChannel,structuredClone,setTimeout,clearTimeout,queueMicrotask,AbortSignal,location,window:win,
  fetch:async raw=>{
   const url=new URL(raw);if(url.origin!==origin)throw Error('Unexpected origin');
   const basename=path.basename(url.pathname);
   if(!/^[a-f0-9]{64}-rhwp_bg.wasm$/.test(basename))throw Error('Unexpected fetch '+url);
   const bytes=await fs.readFile(servedAsset(url.pathname) ?? path.join(development,'core/rhwp_bg.wasm'));
   return {ok:true,status:200,arrayBuffer:async()=>Uint8Array.from(bytes).buffer};
  }});
 // MessagePort delivers objects into its receiving browser realm. Recreate
 // that realm boundary here; retain the product's strict prototype validation.
 const intoContext=vm.runInContext(`(function copy(v){
   if(v===null||typeof v!=='object')return v;
   if(v instanceof ArrayBuffer||ArrayBuffer.isView(v))return v;
   if(Array.isArray(v))return Array.from(v,copy);
   return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,copy(x)]));
 })`,context);
 context.structuredClone=v=>intoContext(structuredClone(v));
 class BrowserMessageChannel {
   constructor(){
     const channel=new MessageChannel();
     const wrap=port=>({postMessage:(v,t)=>port.postMessage(v,t),start:()=>port.start(),close:()=>port.close(),
       set onmessage(fn){port.onmessage=e=>fn({data:intoContext(e.data)})},
       set onmessageerror(fn){port.onmessageerror=fn}});
     this.port1=wrap(channel.port1);this.port2=wrap(channel.port2);
   }
 }
 context.MessageChannel=BrowserMessageChannel;
 function filename(identifier){
  const url=new URL(identifier), p=url.pathname;
  if(url.origin!==origin)throw Error('Unexpected module origin');
  if(p.startsWith('/editor/src/'))return path.join(compiled,p.slice('/editor/src/'.length));
  if(p.startsWith('/editor/development/'))return path.join(development,p.slice('/editor/development/'.length));
  if(p.startsWith('/sdk/'))return path.join(root,'sdk/dist',p.slice(5));
  const asset=servedAsset(p);
  if(asset)return asset;
  throw Error('Unexpected module '+identifier);
 }
 async function get(identifier){
  if(!modules.has(identifier))modules.set(identifier,(async()=>new vm.SourceTextModule(await fs.readFile(filename(identifier),'utf8'),{
   context,identifier,initializeImportMeta:meta=>{meta.url=identifier},
   importModuleDynamically:async(spec,ref)=>{const m=await get(new URL(spec,ref.identifier).href);if(m.status==='unlinked')await m.link(linker);if(m.status==='linked')await m.evaluate();return m},
  }))());
  return modules.get(identifier);
 }
 async function linker(spec,ref){return get(new URL(spec,ref.identifier).href)}
 async function load(p){const m=await get(origin+p);if(m.status==='unlinked')await m.link(linker);if(m.status==='linked')await m.evaluate();return m.namespace}
 const runtime=await load('/editor/src/core-runtime.js'), core=await runtime.loadCoreRuntime();
 // FileLifecycle's optional DOM menu mounts must stay off in this headless test.
 delete context.window;
 const {RhwpAdapter}=await load('/editor/src/adapter.js');
 const {Interaction}=await load('/editor/src/interaction.js');
 const {NextHostAdapter}=await load('/editor/src/host.js');
 const {ExternalHost}=await load('/editor/src/host-v2.js');
 const {FileLifecycle}=await load('/editor/src/file-lifecycle.js');
 const {AIService}=await load('/editor/src/ai-integration/service.js');
 const {routeHostV1}=await load('/editor/src/ai-host-v1/bridge.js');
 const sdk=await load('/sdk/index.js');
 const a=new RhwpAdapter(core.createDocument()), editor=new Interaction(a), host=new NextHostAdapter(a,editor);
 const files=new FileLifecycle(a,editor,{standalone:false,confirm:()=>true,prompt:()=>null,download:()=>{},change:()=>{},error:e=>{throw e}});
 const permissions=['read','edit','save','lifecycle',...(release?['release-export-v1']:[]),...(targets?['targets-v1']:[])];let service,port;
 const frame={src:origin+'/editor/',contentWindow:{postMessage(raw,target,ports){
  if(target!==origin||raw.feature!=='checked-open-v1')throw Error('Bad handshake');
  port=ports[0];
  service=new AIService(new ExternalHost(host),raw.sessionId,origin,permissions,authorize,
   (bytes,binding,generated,source,prepared)=>{
    if(source&&prepared)files.adoptHostOpen(prepared,source.format,source.scope,source.fileName);
    else if(generated&&!source&&!prepared)files.adoptPreparedAI(bytes);
    else throw Error('Checked prepared handle required');
    host.binding={documentId:binding.documentId,workingCopyId:binding.workingCopyId,baseVersion:binding.hostVersion};
   },()=>false,()=>{},Date.now,true,true,{formats:['hwpx'],inspect:async(current,bytes,format)=>({format,document:runtime.checkedExternalSibling(current,bytes,format)})});
  port.onmessage=async({data})=>{if(data.type==='disconnect'){service.disconnect();return}const reply=await routeHostV1(service,raw.sessionId,data,permissions);port.postMessage(reply.data,reply.transfer)};
  port.start();port.postMessage({...sdk.version,type:'connected',requestId:raw.requestId,sessionId:raw.sessionId,ok:true,result:{permissions,state:service.state()}});
 }}};
 const {client}=await sdk.OneditHostClient.connect(frame,origin,{sessionProof:'test-only',permissions,checkedOpen:true});
 const rawRequest=client.request.bind(client);
 client.request=(method,params,options)=>rawRequest(method,intoContext(params),options===undefined?undefined:intoContext(options));
 const state=()=>client.request('getState',{});
 async function open(bytes,name='chat-report.hwpx',overrides={}){
  const before=await state(),operationId=crypto.randomUUID();bytes=Uint8Array.from(bytes).buffer;
  const hash=Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex');
  const file={format:'hwpx',scope:'edit',byteLength:bytes.byteLength,sha256:hash,destination:{documentId:crypto.randomUUID(),workingCopyId:crypto.randomUUID(),hostVersion:'v1'},fileName:name,...overrides},expiresAt=Date.now()+60000;
  const approval={digest:await sdk.openApprovalDigest(client.sessionId,operationId,before.binding,intoContext(file),expiresAt),sessionId:client.sessionId,expiresAt,proof:'test-open-proof'};
  return client.request('openDocument',{...file,bytes,approval},{binding:before.binding,operationId});
 }
 const approve=(p,binding,overrides={})=>client.request('applyProposal',{proposalId:p.proposalId,approval:{subjectId:p.proposalId,digest:p.previewDigest,kind:'edit',binding,sessionId:client.sessionId,expiresAt:Math.min(Date.now()+60000,p.expiresAt),proof:'test-edit-proof',...overrides}},{binding,operationId:crypto.randomUUID()});
 const close=()=>{client.close();port.close();editor.history.clear();a.doc.free()};
 return {a,editor,host,files,client,state,open,approve,close,core,runtime,load};
}
