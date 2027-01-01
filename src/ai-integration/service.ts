import {exportThumbnail} from './export-thumbnail.js';
import {memos,memoSelection,makeMemo,type ReviewMemo,type MemoChange} from '../review-memo.js';
import {confirmMemo} from '../review-memo-ui.js';
import {publishView,takeView} from './view-transfer.js';
import type {LiveRange} from '../live-range.js';
import {captureDocumentVersion,type DocumentVersion} from '../document-version.js';
import {TargetIndex,selectedCellLocation,targetAuthorization} from './targets.js';
import {documentWork} from './document-budget.js';
import {AIError,need,exact,isBinding,isApproval,isNewBinding,isId,sameBinding,limits,reportBudget,methods,digest,validateValue,contractVersion,
 type Approval,type Binding,type NewBinding,type Envelope,type Method,type Permission,type ErrorBody} from './contract.js';
import {compileDocumentSpec,catalog} from './document-spec.js';
import {captureRange,readRange,replacementText,current,type Capture} from './selection.js';
import {ExternalHost,HostError,sha256} from '../host-v2.js';
import {previewPageFit} from '../page-fit.js';
import {paraIndex,sameContainer,type Selection} from '../model.js';
import type {PageFit,SelectionReason,SelectionStatus} from '../ai-host-v1/wire.js';
import {assertMarkdownSafety,composeDocumentPlan,composeSdkDocument,measureBlocks} from '../markdown-compose.js';
import {AiNativeRange,AiNativeError} from '../ai-native-range.js';
import {assertSafeHwpxEntryNames} from '../hwpx-open-boundary.js';
import {inspectMarkdown} from '../inspection.js';
import {coreRuntimeIdentity,isCheckedExternalSibling} from '../core-runtime.js';
import type {HwpDocument} from '../../development/core/rhwp.js';
import {openApprovalDigest,OpenRefusal,sniffFile,validOpenName,type HostOpenGate,type OpenApproval,type OpenMetadata,type OpenedSource} from '../ai-host-v1/open.js';

type OperationKind='commitPreparedDocument'|'applyProposal'|'openDocument';
type OpenDenial={allowed:false;code:'STALE_DOCUMENT'|'INVALID_APPROVAL'|'PERMISSION_DENIED'};
type OpenSession={usedDocuments:Set<string>;usedCopies:Set<string>;source?:OpenedSource;instance?:string};
const hostOpenSessions=new WeakMap<ExternalHost['host'],OpenSession>();
export type AuthorityRequest={method:Method;sessionId:string;origin:string;permissions?:readonly Permission[];targetRequest?:unknown;exportId?:string;binding?:Binding;approval?:Approval;
 operation?:{id:string;kind:OperationKind;phase:'authorize-write'|'read-receipt'|'cancel-pending'};
 open?:{file:OpenMetadata;approval:OpenApproval};
 comparison?:{exportId:string;hostVersion:string;sha256:string};
 receipt?:{fileName?:string;exportId:string;binding:Binding;sha256:string;newVersion:string;proof:string};destination?:NewBinding};
export type Authority=(request:AuthorityRequest)=>Promise<boolean|OpenDenial>;
export type Adopter=(bytes:Uint8Array,binding:NewBinding,generated:boolean,source?:OpenedSource,prepared?:HwpDocument,fileName?:string)=>void;
export type HostPresentation=(update:{fileName?:string;matchesSaved?:boolean})=>void;
function displayName(value:unknown,enabled:boolean):{fileName?:string}{
 if(value===undefined)return {};
 need(enabled&&validOpenName(value,'hwpx')&&!/[\p{Bidi_Control}\p{Surrogate}]/u.test(value),
  'INVALID_REQUEST','올바른 HWPX 파일 이름이 필요합니다.');
 return {fileName:value as string};
}
type Reply={ok:true;result:unknown}|{ok:false;error:ErrorBody};
type RequestSource={comparison?:number;version:DocumentVersion;selection?:string};
type Snapshot={version:DocumentVersion;binding:Binding;expiresAt:number};
type Target=Snapshot&{id:string;digest:string};
type Draft=Target&{fileName?:string;report:boolean;bytes:Uint8Array;destination:NewBinding;replaceDirty:boolean};
type Proposal=Target&{intent:ReturnType<AiNativeRange['previewDetached']>;captureId:string;liveRange?:LiveRange};
type Operation={fingerprint:string;binding:Binding;kind:OperationKind;stage:'pending'|'committed'|'failed'|'cancelled';reply?:Reply};
type Ticket={binding:Binding;sha256:string;saveId:string};
const local=['getCapabilities','getState','getCatalog','getOperation','cancelOperation'];
const transaction=['commitPreparedDocument','applyProposal'];
const map:Record<string,ErrorBody['code']>={
 BUSY_COMPOSITION:'COMPOSITION_IN_PROGRESS',REVISION_CONFLICT:'STALE_DOCUMENT',STALE_SELECTION:'STALE_DOCUMENT',
 STALE_PROPOSAL:'PREVIEW_EXPIRED',TARGET_CONFLICT:'SOURCE_MISMATCH',PRESERVATION_FAILED:'TRANSACTION_ROLLED_BACK',
 UNSUPPORTED_STRUCTURE:'UNSUPPORTED_SELECTION',READ_ONLY:'PERMISSION_DENIED',STALE_SAVE:'SAVE_CONFLICT',
 UNSUPPORTED_RANGE:'UNSUPPORTED_SELECTION',INVALID_GRAPHEME_BOUNDARY:'UNSUPPORTED_SELECTION',
 UNSUPPORTED_GRAPHEME_RUNTIME:'UNSUPPORTED_SELECTION',INVALID_REPLACEMENT:'INVALID_SPEC',RANGE_TOO_LARGE:'CONTENT_LIMIT_EXCEEDED',
 RANGE_LIMIT:'BUSY',BUSY_TRANSACTION:'BUSY',MIXED_FORMAT_UNSUPPORTED:'MIXED_FORMAT_UNSUPPORTED',
 CONTENT_LIMIT_EXCEEDED:'CONTENT_LIMIT_EXCEEDED',STALE_DOCUMENT:'STALE_DOCUMENT',RECOVERY_REQUIRED:'RECOVERY_REQUIRED',
 COMPOSITION_IN_PROGRESS:'COMPOSITION_IN_PROGRESS',NO_SELECTION:'NO_SELECTION',
 INVALID_RECEIPT:'SAVE_CONFLICT',RECEIPT_CONFLICT:'SAVE_CONFLICT',SAVE_LIMIT:'BUSY',HANDLE_LIMIT:'BUSY',PROPOSAL_LIMIT:'BUSY',
};
const fail=(e:unknown):Reply=>({ok:false,error:(e instanceof AIError?e:
 new AIError((e instanceof HostError||e instanceof AiNativeError)?map[e.code]??'INVALID_REQUEST':'INVALID_REQUEST','요청을 적용하지 못했습니다. 현재 작업본을 확인하세요.')).toWire()});
export class AIService {
 private closed=false;
 private queue=Promise.resolve<unknown>(undefined);
 private pending=0;
 private drafts=new Map<string,Draft>();
 private targets=new TargetIndex();
 private captures=new Map<string,Capture&Snapshot&{liveRange?:LiveRange;special?:boolean;questionOnly?:boolean}>();
 private proposals=new Map<string,Proposal>();
 private operations=new Map<string,Operation>();
 private exports=new Map<string,Ticket>();
 private native:AiNativeRange;
 private lastEdit?:{id:string;binding:Binding};
 private recovery?:string;
 private selectionRevision=0;
 private selectionStamp?:string;
 private replacingOpen=false;
 constructor(readonly engine:ExternalHost,readonly sessionId:string,readonly origin:string,private permissions:readonly Permission[],
  private authorize:Authority,private adopt:Adopter,private busy:()=>boolean,private redraw:()=>void,
  private clock=Date.now,private hostV1=false,private openFeature=false,private openGate?:HostOpenGate){this.native=new AiNativeRange(engine.editor)}
 presentation?:HostPresentation;
 memoEnabled=false;
 memoAuthor='작성자';
 private memoHandles=new Map<string,{b:Binding;memo:ReviewMemo}>();
 openRequestEnabled=false;
 printEnabled=false;
 printReady(){
  if(!this.printEnabled||this.closed||this.replacingOpen||this.engine.a.transientEdit||
     this.recovery===this.engine.a.documentId||this.engine.a.scope!=='edit'||this.engine.a.documentLocked)return false;
  if(!this.live)return !!this.engine.host.binding&&this.openedSource()?.scope!=="readonly";
  return this.live.canPrint();
 }
 async authorizePrint(){
  const b=this.binding();
  this.ready(b,true);
  await this.auth('getState',b);
  this.ready(b,true);
 }
 isReplacingOpen(){return this.replacingOpen;}
 private canDiscoverTargets(){
  return this.hostV1&&!this.live&&this.permissions.includes('targets-v1')&&
   this.permissions.includes('read')&&this.permissions.includes('edit');
 }
 private openFormats(){
  return this.hostV1&&this.openFeature&&this.permissions.includes('lifecycle')?this.openGate?.formats??[]:[];
 }
 private openedSource():OpenedSource|undefined{
  const record=hostOpenSessions.get(this.engine.host);
  return record&&record.instance===this.engine.a.documentId?record.source:undefined;
 }
 private openSession(){
  const key=this.engine.host;let record=hostOpenSessions.get(key);
  if(!record){record={usedDocuments:new Set(),usedCopies:new Set()};hostOpenSessions.set(key,record);}
  return record;
 }
 live?:import('../live-bridge.js').LiveBridge;
 liveMethods(){return ['getCapabilities','getState',...(this.memoEnabled?['listMemos','selectMemo',...(this.live?.hostRole==='editor'?['editMemo']:[])]:[]),...(this.live?.hostRole==='editor'?
   ['captureSelection','readSelection','releaseSelection','previewEdits','applyProposal','discardProposal','getOperation']:[])]}
 binding():Binding{
  const a=this.engine.a,b=this.engine.host.binding;
  return {documentId:b?.documentId??a.documentId,documentInstanceId:a.documentId,
   workingCopyId:b?.workingCopyId??a.documentId,mutationRevision:a.revision,hostVersion:b?.baseVersion??'local'};
 }
 private observeSelection(selection=JSON.stringify(this.engine.editor.selection)){
  const stamp=JSON.stringify(this.engine.a.documentId)+':'+selection;
  if(stamp!==this.selectionStamp){this.selectionStamp=stamp;this.selectionRevision++}
  return this.selectionRevision;
 }
 // One current snapshot per emission, shared by the direct response event
 // and change detection. Never cache it across commands or async boundaries.
 notification(event?:Event){
  const lastSelection=JSON.stringify(this.engine.editor.selection);
  const current=event&&this.live?.publication(event);
  const state=this.readState(lastSelection,current?.live);
  return {last:state,lastSelection,lastLive:current?.stamp??(state.live&&JSON.stringify(state.live))};
 }
 state(){return this.readState()}
 private readState(selection?:string,live?:ReturnType<NonNullable<AIService['live']>['hostState']>){
  const a=this.engine.a,e=this.engine.editor;return {binding:this.binding(),dirty:a.revision!==a.savedRevision,pageCount:a.pageCount,
  ...(this.hostV1?{selectionRevision:this.observeSelection(selection)}:{}),
  ...(this.openFeature&&this.openedSource()?{source:this.openedSource()}:{}),
  hasSelection:(!!this.live||this.hostV1)&&(e.selection.kind==='cells'||e.selection.kind==='table')||e.selection.kind==='text'&&JSON.stringify(e.selection.focus)!==JSON.stringify(e.selection.anchor),composition:!!a.transientEdit,
   ...(this.live?{live:live??this.live.hostState()}:{}),
  readonly:this.live?.hostRole==='viewer'||!!this.live?.idleBlocked||!!this.live?.terminal||a.scope!=='edit'||a.documentLocked,canUndo:this.live?this.live.canTravel(false):e.history.undoDepth>0,canRedo:this.live?this.live.canTravel(true):e.history.redoDepth>0};}
 private liveBlock(s:Selection){
  return !!this.live&&(s.kind==='cells'||s.kind==='table'||s.kind==='text'&&s.focus.kind==='cell'&&!!s.focus.ancestors?.length);
 }
 private questionCells(){
  const {a,editor}=this.engine,s=editor.selection;
  need(this.hostV1&&!this.live&&s.kind==='cells'&&!s.focus.ancestors?.length&&
    a.scope==='edit'&&!a.documentLocked&&!a.viewerOnlyReason&&!a.transientEdit,'UNSUPPORTED_SELECTION','일반 표의 셀 블록을 선택하세요.');
  if(s.kind!=='cells')throw Error('CELL_BLOCK');
  const cells=editor.cells(s).sort((x,y)=>x.row-y.row||x.col-y.col);
  need(cells.length>0&&cells.length<=64,'CONTENT_LIMIT_EXCEEDED','셀을 64개 이내로 선택하세요.');
  let length=0;
  const lines=cells.map(c=>{
   const p={...s.focus,cell:c.cellIdx,cellPara:0,offset:0};
   a.assertEditable(p);
   need(a.doc.getCellParagraphCount(p.sec,p.para,p.control,p.cell)===1,'UNSUPPORTED_SELECTION','단일 문단 셀만 질문할 수 있습니다.');
   const n=a.doc.getCellParagraphLength(p.sec,p.para,p.control,p.cell,0);
   length+=n+1;
   need(length<=limits.selection+1,'CONTENT_LIMIT_EXCEEDED','선택 범위를 줄여 주세요.');
   const text=this.native.questionCell(p,n);
   need([...text].length===n&&!/[\r\n\t]/u.test(text),'UNSUPPORTED_SELECTION','셀의 원문을 확인할 수 없습니다.');
   return text;
  });
  need(lines.some(t=>t.trim()),'NO_SELECTION','본문이 있는 셀을 선택하세요.');
  return {text:lines.join('\n'),boxes:cells.map(c=>({row:c.row+1,column:c.col+1,rowSpan:c.rowSpan,columnSpan:c.colSpan}))};
 }
 private async selectionStatus(source:RequestSource){
  const b=this.binding(),a=this.engine.a;
  const current=()=>need(source.version.current(a)&&sameBinding(b,this.binding())&&source.selection===this.selectionKey(),
    'STALE_DOCUMENT','선택을 다시 확인하세요.','recapture');
  current();
  await this.auth('getState',b);
  current();
  const finish=(askReason:SelectionReason,editReason:SelectionReason=askReason)=>{
   current();
   const selectionStatus:SelectionStatus={canAsk:askReason==='OK',canEdit:editReason==='OK',askReason,editReason};
   return {...this.state(),selectionStatus};
  };
  const s=this.engine.editor.selection;
  if(a.transientEdit)return finish('COMPOSING');
  if(a.scope!=='edit'||a.documentLocked||a.viewerOnlyReason||this.live?.hostRole==='viewer'||this.recovery===a.documentId)
   return finish('READ_ONLY');
  if(this.busy())return finish('BUSY');
  const multiCell=s.kind==='cells'||s.kind==='table'||s.kind==='text'&&!sameContainer(s.anchor,s.focus)&&
     (s.anchor.kind==='cell'||s.focus.kind==='cell');
  const multiPara=s.kind==='text'&&sameContainer(s.anchor,s.focus)&&paraIndex(s.anchor)!==paraIndex(s.focus);
  let mixed=false;
  try{
   this.live?.assertSynced();
   if(s.kind==='caret'||s.kind==='text'&&JSON.stringify(s.anchor)===JSON.stringify(s.focus))return finish('NO_SELECTION');
   this.prune();
   if(this.captures.size>=16)return finish('BUSY');
   if(!this.live&&this.hostV1&&s.kind==='cells'){this.questionCells();return finish('OK','MULTIPLE_CELLS')}
   if(this.liveBlock(s))await this.live!.hostBlock();
   else{
    const inspected=this.native.inspectForHost(this.memoEnabled);
    mixed=inspected.mixed;
    if(this.live)await this.live.hostRange(inspected.source);
   }
   this.live?.assertSynced();
  }catch(error){
   if(error instanceof AIError&&error.code==='STALE_DOCUMENT')throw error;
   if(error instanceof AiNativeError||error instanceof AIError){
    switch(error.code){
     case 'COMPOSITION_IN_PROGRESS':return finish('COMPOSING');
     case 'READ_ONLY':case 'RECOVERY_REQUIRED':return finish('READ_ONLY');
     case 'PERMISSION_DENIED':return finish('PERMISSION_DENIED');
     case 'NO_SELECTION':return finish('NO_SELECTION');
     case 'CONTENT_LIMIT_EXCEEDED':return finish('LIMIT');
     case 'BUSY':return finish(this.live?'SYNC_REQUIRED':'BUSY');
    }
   }
   return finish(multiCell?'MULTIPLE_CELLS':multiPara?'MULTIPLE_PARAGRAPHS':'UNSUPPORTED');
  }
  // A single paragraph can project the selected native styles onto its replacement.
  return finish('OK',!this.permissions.includes('edit')?'PERMISSION_DENIED':
    mixed&&!this.live&&(!this.hostV1||multiPara)?'MIXED_FORMAT':this.proposals.size>=16?'BUSY':'OK');
 }
 private compareSequence=0;
 // A comparison is a presentation hint only. Never acknowledge an export,
 // alter History, or relax the dirty / unload / view-transfer guards.
 private async compareSaved(input:unknown,source:RequestSource){
  need(!this.live,'UNSUPPORTED_CAPABILITY','공동 작업본은 호스트에서 저장 여부를 확인하세요.');
  need(this.permissions.includes('save'),'PERMISSION_DENIED','저장 권한이 필요합니다.');
  need(exact(input,['binding','clear'])&&input.clear===true||
    exact(input,['binding','exportId','hostVersion','sha256'])&&isId(input.exportId)&&isId(input.hostVersion)&&
    typeof input.sha256==='string'&&/^[a-f0-9]{64}$/.test(input.sha256),'INVALID_REQUEST','저장본 비교 정보가 필요합니다.');
  const p=input as import('../ai-host-v1/wire.js').SavedComparison;
  const binding=p.binding;
  need(isBinding(binding),'INVALID_REQUEST','작업본 정보가 필요합니다.');
  const current=()=>need(source.comparison===this.compareSequence&&source.version.current(this.engine.a)&&
    sameBinding(binding,this.binding()),'STALE_DOCUMENT','저장본을 비교하는 동안 작업본이 바뀌었습니다.');
  current();
  this.presentation?.({matchesSaved:false});
  if('clear' in p){
   await this.auth('getState',binding);current();
   return {...this.state(),matchesSaved:false};
  }
  this.ready(binding);
  const ticket=this.exports.get(p.exportId);
  need(ticket&&sameBinding(ticket.binding,binding),'STALE_DOCUMENT','현재 작업본에서 다시 내보내세요.');
  await this.auth('getState',binding,{comparison:{exportId:p.exportId,hostVersion:p.hostVersion,sha256:p.sha256}});
  current();this.ready(binding);
  // Only a checked HWPX open or an actual successful receipt establishes
  // a baseline. Host confirms the current official version and original hash.
  const base=this.savedView;
  const matchesSaved=!!base&&binding.hostVersion===p.hostVersion&&
    sameBinding({...base.binding,mutationRevision:binding.mutationRevision},binding)&&
    base.sha256===p.sha256&&ticket!.sha256===p.sha256;
  if(matchesSaved)this.presentation?.({matchesSaved:true});
  return {...this.state(),matchesSaved};
 }
 private savedView?:{binding:Binding;sha256:string};
 private revokeView?:()=>void;
 private transfer(input:unknown){
  need(exact(input,['binding','version','sha256'],['token'])&&isBinding(input.binding)&&isId(input.version)&&
   typeof input.sha256==='string'&&/^[a-f0-9]{64}$/.test(input.sha256)&&
   (input.token===undefined||isId(input.token)),'INVALID_REQUEST','위치 전달 정보가 올바르지 않습니다.');
  const {binding,version,sha256,token}=input as {binding:Binding;version:string;sha256:string;token?:string};
  const check=()=>{
   this.alive();
   need(!this.engine.a.transientEdit,'COMPOSITION_IN_PROGRESS','조합을 완료하세요.');
   need(!this.busy()&&!this.replacingOpen,'BUSY','진행 중인 작업이 있습니다.');
   need(sameBinding(binding,this.binding())&&this.recovery!==binding.documentInstanceId,'STALE_DOCUMENT','작업본이 변경되었습니다.');
   if(this.live){
    need(this.live.hostDocument===binding.documentId&&this.live.transferSource()===sha256,'STALE_DOCUMENT','공동 원본이 다릅니다.');
   }else{
    need(!this.state().dirty,'UNSAVED_CHANGES','먼저 저장하세요.');
    need(this.savedView&&sameBinding(this.savedView.binding,binding)&&this.savedView.sha256===sha256&&
      binding.hostVersion===version,'STALE_DOCUMENT','저장 확인 정보가 다릅니다.');
   }
   return this.observeSelection();
  };
  const revision=check(),ticket={origin:this.origin,live:!!this.live,documentId:binding.documentId,version,sha256};
  const editor=this.engine.editor;
  this.revokeView?.();
  if(typeof token==='string'){
   const restored=takeView(token,ticket,s=>{
    if((s.kind!=='caret'&&s.kind!=='text')||Object.keys(s).some(k=>!['kind','anchor','focus'].includes(k)))return false;
    try{
     for(const p of s.kind==='text'?[s.focus,s.anchor]:[s.focus]){
      if(p.kind==='cell'&&(p.ancestors||p.textbox))return false;
      this.engine.a.rect(p);
     }
    }catch{return false}
    editor.retarget(s);this.redraw();return true;
   });
   return {...this.state(),handoff:{restored}};
  }
  const handle=publishView(ticket,editor.selection,()=>check()===revision);
  this.revokeView=handle.clear;
  return {...this.state(),handoff:{token:handle.token}};
 }
 close(){this.presentation?.({matchesSaved:false});this.revokeView?.();this.closed=true;this.clearHandles();this.exports.clear();this.operations.clear();}
 private alive(){need(!this.closed,'SESSION_CLOSED','연결이 종료되었습니다.');}
 private allowed(method:Method){
  this.alive();need(!this.live||this.liveMethods().includes(method),'UNSUPPORTED_CAPABILITY','공동편집에서 지원하지 않는 명령입니다.');need(this.permissions.includes(methods[method]),'PERMISSION_DENIED','이 세션에 해당 권한이 없습니다.');
 }
 private ready(b:Binding,write=false,viewerRead=false){
  this.alive();const a=this.engine.a;
  need(!a.transientEdit,'COMPOSITION_IN_PROGRESS','조합 중에는 선택을 읽거나 문서를 바꾸지 않습니다.');
  if(viewerRead&&this.live?.hostRole==='viewer')need(this.live.hostState().status==='online','BUSY','공동편집 연결을 확인하세요.');
  else this.live?.assertSynced();
  need(!this.busy(),'BUSY','현재 편집기 작업이 끝난 뒤 다시 시도하세요.');
  need(sameBinding(b,this.binding()),'STALE_DOCUMENT','문서 또는 버전이 바뀌었습니다.','recapture');
  need(this.recovery!==a.documentId,'RECOVERY_REQUIRED','복구 확인이 필요한 읽기 전용 작업본입니다.','reopen-copy');
  if(write)need(a.scope==='edit'&&!a.documentLocked,'PERMISSION_DENIED','읽기 전용 작업본입니다.');
 }
 private async auth(method:Method,binding?:Binding,extra:Partial<AuthorityRequest>={}){
  let decision:boolean|OpenDenial=false;
  try{decision=await this.authorize({method,sessionId:this.sessionId,origin:this.origin,...(binding?{binding}:{}),...extra})}catch{/* deny */}
  this.alive();
  if(method==='openDocument'&&typeof decision==='object'&&decision.allowed===false&&
   ['STALE_DOCUMENT','INVALID_APPROVAL','PERMISSION_DENIED'].includes(decision.code))
   throw new AIError(decision.code,'연결된 서비스에서 문서 열기를 승인하지 않았습니다.');
  need(decision===true,extra.approval?'INVALID_APPROVAL':extra.receipt?'SAVE_CONFLICT':'PERMISSION_DENIED','현재 권한 또는 승인 증거를 확인할 수 없습니다.');
 }
 private clearHandles(){
  this.targets.clear();this.native.clear();
  this.captures.clear();this.proposals.clear();this.drafts.clear();
 }
 private prune(){
  const now=this.clock(),binding=this.binding();
  const stale=(target:Snapshot)=>target.expiresAt<=now||(this.live?
    !sameBinding({...target.binding,mutationRevision:binding.mutationRevision},binding):
    !target.version.current(this.engine.a)||!sameBinding(target.binding,binding));
  for(const [id,c]of this.captures)if(stale(c)){
   this.captures.delete(id);this.native.release(c.rangeId);
  }
  for(const [id,p]of this.proposals)if(stale(p)){
   this.proposals.delete(id);
  }
  for(const [id,d]of this.drafts)if(stale(d))this.drafts.delete(id);
 }
 private approval(p:unknown,subject:Target,kind:Approval['kind']):Approval{
  need(p!==undefined,'APPROVAL_REQUIRED','미리보기에 대한 사용자 승인이 필요합니다.');
  need(isApproval(p),'INVALID_APPROVAL','승인 증거 형식이 올바르지 않습니다.');
  const a=p as Approval;
  need(a.kind===kind&&a.subjectId===subject.id&&a.sessionId===this.sessionId&&a.digest===subject.digest&&sameBinding(a.binding,subject.binding)&&
   a.expiresAt>this.clock()&&a.expiresAt<=subject.expiresAt,'INVALID_APPROVAL','이 미리보기·문서·세션의 승인이 아닙니다.');
  return a;
 }
 private refresh(){try{this.redraw();return {displayRefreshed:true}}catch{return{displayRefreshed:false}}}
 private ensureLive(op?:Operation){this.alive();if(op?.stage==='cancelled')throw new AIError('OPERATION_CANCELLED','작업을 적용하기 전에 취소했습니다.');}
 async request(value:unknown):Promise<Reply>{
  try{
   this.alive();
   need(exact(value,['type','contractVersion','requestId','sessionId','method'],['binding','params','idempotencyKey']),'INVALID_REQUEST','요청 헤더가 올바르지 않습니다.');
   const e=value as Envelope;
   need(e.type==='request'&&e.contractVersion===contractVersion,'UNSUPPORTED_CONTRACT','지원되지 않는 온편집 AI 계약입니다.');
   need(e.sessionId===this.sessionId&&isId(e.requestId),'INVALID_REQUEST','다른 세션 또는 요청 ID입니다.');
   need(typeof e.method==='string'&&(e.method as string)!=='connect'&&Object.hasOwn(methods,e.method),'UNSUPPORTED_CAPABILITY','지원되지 않는 명령입니다.');
   this.allowed(e.method);
   const p=e.params??{};
   const binary=e.method==='openDocument'&&p&&typeof p==='object'&&'bytes'in p&&p.bytes instanceof Uint8Array?p.bytes:undefined;
   validateValue(e,binary);
   if(e.method==='getOperation'||e.method==='cancelOperation'){
    need(exact(p,['operationId'])&&isId(p.operationId),'INVALID_REQUEST','작업 ID가 필요합니다.');
    const id=(p as {operationId:string}).operationId;
    const op=this.operations.get(id);
    if(this.live&&e.method==='getOperation'&&(!op||op.stage==='pending'&&op.reply)){
     const receipt=await this.live.hostPost('operation',{operationId:id});
     if(receipt.status==='committed'){
      if(op)this.commitOperation(op,{applied:true,state:this.state(),displayRefreshed:false});
      else return {ok:true,result:{operationId:id,status:'committed'}};
     }
    }
    need(op,'OPERATION_NOT_FOUND','이 세션의 작업이 아닙니다.');
    await this.auth(e.method,op!.binding,{operation:{id,kind:op!.kind,phase:e.method==='getOperation'?'read-receipt':'cancel-pending'}});
    if(e.method==='cancelOperation'){
     if(op!.stage==='committed')return {ok:true,result:{code:'ALREADY_COMMITTED',receipt:op!.reply}};
     if(op!.stage==='pending')op!.stage='cancelled';
    }
    return {ok:true,result:{operationId:id,status:op!.stage,...(op!.reply?{receipt:op!.reply}:{})}};
   }
   need(this.pending<1+limits.queue,'BUSY','문서 작업 대기열이 가득 찼습니다.');
   const source:RequestSource={
    comparison:this.hostV1&&e.method==='getState'&&exact(p,['compareSaved'])?++this.compareSequence:undefined,
    version:captureDocumentVersion(this.engine.a),
    selection:e.method==='captureSelection'||e.method==='pinTarget'||e.method==='getState'&&exact(p,['selectionStatus'])?this.selectionKey():undefined};
   this.pending++;
   const run=async()=>{try{return await this.execute(e,p,source)}catch(x){return fail(x)}finally{this.pending--}};
   const result=this.queue.then(run,run);this.queue=result;return await result;
  }catch(e){return fail(e)}
 }
 private selectionKey(){
  // The protocol revision counts *observed* endpoints only. Keep the internal
  // generation private so a round trip between observations still invalidates a read.
  const editor=this.engine.editor;
  return editor.currentSelectionGeneration+':'+(this.hostV1?this.observeSelection():JSON.stringify(editor.selection));
 }
 private async execute(e:Envelope,input:unknown,source:RequestSource):Promise<Reply>{
  this.allowed(e.method);
  let op:Operation|undefined,id=e.idempotencyKey;
  const open=e.method==='openDocument';
  if(open&&!this.openFormats().length)throw new AIError('UNSUPPORTED_CAPABILITY','이 편집기에는 파일 검사기가 연결되지 않았습니다.');
  let fingerprintInput=input;
  if(open){
   const p=this.checkedOpenInput(input);
   need(await sha256(p.bytes)===p.file.sha256,'INVALID_REQUEST','파일 SHA-256이 일치하지 않습니다.');
   fingerprintInput=[p.file,p.approval]; // fingerprint exact verified bytes without expanding them into JSON
  }
  if(open||transaction.includes(e.method)){
   need(isId(id)&&isBinding(e.binding),'INVALID_REQUEST','멱등성 키와 문서 바인딩이 필요합니다.');
   const kind=e.method as Operation['kind'];
   const fingerprint=await digest([e.method,e.binding??null,fingerprintInput]);this.alive();
   const existing=this.operations.get(id!);
   if(existing){
    need(existing.fingerprint===fingerprint,'IDEMPOTENCY_CONFLICT','같은 키에 다른 작업을 사용할 수 없습니다.');
    await this.auth('getOperation',existing.binding,{operation:{id:id!,kind:existing.kind,phase:'read-receipt'}});
    return structuredClone(existing.reply??{ok:true,result:{status:existing.stage}});
   }
   need(this.operations.size<limits.receipts,'BUSY','이 세션의 작업 영수증 한도입니다.');
   op={fingerprint,binding:e.binding!,kind,stage:'pending'};this.operations.set(id!,op);
  }else need(id===undefined,'INVALID_REQUEST','이 명령에는 멱등성 키를 사용하지 않습니다.');
  try{
   return {ok:true,result:await this.route(e,input,source,op)};
  }catch(x){
   const reply=fail(x);
   if(op){
    if(op.stage!=='cancelled'&&!(this.live&&x instanceof AIError&&x.code==='TIMEOUT'))op.stage='failed';
    op.reply=reply
   }
   return reply;
  }
 }
 // Publish the receipt in the same synchronous turn as the write. A cancel
 // authorization can resume before the async route's result reaches execute.
 private commitOperation<T>(op:Operation|undefined,result:T):T{
  if(op){op.reply=structuredClone({ok:true,result});op.stage='committed';}
  return result;
 }
 private checkedOpenInput(input:unknown){
  need(exact(input,['format','scope','bytes','byteLength','sha256','destination','approval'],['fileName']),'INVALID_REQUEST','문서 열기 인자를 확인하세요.');
  const p=input as Record<string,unknown>,bytes=p.bytes;
  need(bytes instanceof Uint8Array&&bytes.byteLength>0&&bytes.byteLength<=limits.fileBytes&&bytes.byteLength===p.byteLength,
   'INVALID_REQUEST','파일 길이가 일치하지 않습니다.');
  need((p.format==='hwp'||p.format==='hwpx')&&(p.scope==='edit'||p.scope==='readonly')&&isNewBinding(p.destination)&&
   typeof p.sha256==='string'&&/^[a-f0-9]{64}$/.test(p.sha256),'INVALID_REQUEST','파일 메타데이터를 확인하세요.');
  const f=sniffFile(bytes as Uint8Array);
  if(f===undefined||f!==p.format)throw new AIError('FORMAT_MISMATCH','파일 내용과 요청 형식이 다릅니다.');
  need(!Object.hasOwn(p,'fileName')||validOpenName(p.fileName,f),'INVALID_REQUEST','파일 이름과 형식을 확인하세요.');
  const proof=p.approval;
  need(exact(proof,['sessionId','expiresAt','digest','proof']),'INVALID_APPROVAL','연결된 서비스의 열기 승인이 필요합니다.');
  const approval=proof as OpenApproval;
  need(approval.sessionId===this.sessionId&&Number.isSafeInteger(approval.expiresAt)&&typeof approval.digest==='string'&&/^[a-f0-9]{64}$/.test(approval.digest)&&
   typeof approval.proof==='string'&&approval.proof.length>0&&approval.proof.length<=2048,'INVALID_APPROVAL','열기 승인 정보가 올바르지 않습니다.');
  const {format,scope,byteLength,sha256:hash,destination}=p;
  return {bytes:bytes as Uint8Array,approval,file:{format,scope,byteLength,sha256:hash,destination,
   ...(typeof p.fileName==='string'?{fileName:p.fileName}:{})} as OpenMetadata};
 }
 private async openDocument(input:unknown,b:Binding,e:Envelope,op?:Operation){
  const {file,bytes,approval}=this.checkedOpenInput(input);
  need(this.openFormats().includes(file.format),'UNSUPPORTED_CAPABILITY','이 파일 형식의 검사가 지원되지 않습니다.');
  need(file.scope==='readonly'||this.permissions.includes('edit'),'PERMISSION_DENIED','이 세션에 편집 권한이 없습니다.');
  const state=this.openSession();
  const guard=()=>{
   this.ensureLive(op);this.ready(b);
   const now=this.clock();
   need(approval.expiresAt>now&&approval.expiresAt<=now+600000,'INVALID_APPROVAL','열기 승인이 만료되었습니다.');
   need(!this.state().dirty,'UNSAVED_CHANGES','저장되지 않은 변경을 보존하려면 먼저 저장하세요.');
   need(state.usedDocuments.size<128&&state.usedCopies.size<128,'BUSY','이 편집기에서 열 수 있는 작업본 한도입니다.');
   need(b.documentId!==file.destination.documentId&&b.workingCopyId!==file.destination.workingCopyId&&
    !state.usedDocuments.has(file.destination.documentId)&&!state.usedCopies.has(file.destination.workingCopyId),
    'DUPLICATE_DOCUMENT','같은 문서 또는 작업본은 다시 열 수 없습니다.');
  };
  guard();
  const operation={id:e.idempotencyKey!,kind:'openDocument' as const,phase:'authorize-write' as const};
  need(approval.digest===await openApprovalDigest(this.sessionId,operation.id,b,file,approval.expiresAt),'INVALID_APPROVAL','다른 파일 또는 작업본의 승인입니다.');
  guard();
  const authorization={operation,destination:file.destination,open:{file,approval}};
  await this.auth('openDocument',b,authorization);
  guard();
  const original=this.engine.a.doc,identity=coreRuntimeIdentity(original);
  let inspection;
  try{inspection=await this.openGate!.inspect(original,bytes,file.format);}
  catch(error){throw new OpenRefusal(error);}
  let detached:HwpDocument|undefined=inspection?.document;
  // Never free the live document, even if a faulty trusted gate returns it.
  if(detached===original||detached===this.engine.a.doc)detached=undefined;
  try{
   need(identity&&detached&&inspection.format===file.format&&coreRuntimeIdentity(detached)===identity&&isCheckedExternalSibling(original,detached),
    'UNSUPPORTED_UNSAFE_FILE','파일 검사 결과가 현재 편집기의 런타임과 다릅니다.');
   need(await sha256(bytes)===file.sha256,'UNSUPPORTED_UNSAFE_FILE','검사 중 파일이 바뀌었습니다.');
   guard();
   await this.auth('openDocument',b,authorization);
   guard();
   // The second policy await can retire the source even if its logical binding is unchanged.
   need(this.engine.a.doc===original&&isCheckedExternalSibling(original,detached!),
    'UNSUPPORTED_UNSAFE_FILE','파일 검사 후 현재 문서 런타임이 바뀌었습니다.');
   const source:OpenedSource={format:file.format,scope:file.scope,exportFormats:file.scope==='edit'?['hwpx']:[],conversionRequired:file.format==='hwp',
    ...(file.fileName?{fileName:file.fileName}:{})};
   this.replacingOpen=true;
   try{
    const owned=detached!;detached=undefined; // adopter consumes the handle, including on refusal
    this.adopt(bytes,file.destination,false,source,owned);
    state.usedDocuments.add(file.destination.documentId);state.usedCopies.add(file.destination.workingCopyId);
    state.source=source;state.instance=this.engine.a.documentId;
    this.savedView=file.format==='hwpx'?{binding:this.binding(),sha256:file.sha256}:undefined;
    this.lastEdit=undefined;this.clearHandles();this.exports.clear();
   }catch{throw new AIError('UNSUPPORTED_UNSAFE_FILE','문서를 안전하게 준비하거나 적용하지 못했습니다.');}
   finally{this.replacingOpen=false;}
   return this.commitOperation(op,{state:this.state(),...this.refresh()});
  }finally{if(detached&&detached!==this.engine.a.doc)detached.free();}
 }
 private async route(e:Envelope,input:unknown,source:RequestSource,op?:Operation):Promise<unknown>{
  const method=e.method;
  if(local.includes(method)){
   if(this.hostV1&&method==='getState'&&exact(input,['selectionStatus'])&&input.selectionStatus===true)
    return this.selectionStatus(source);
   if(this.hostV1&&method==='getState'&&exact(input,['compareSaved']))return this.compareSaved(input.compareSaved,source);
   if(this.hostV1&&method==='getState'&&exact(input,['handoff'])){
    await this.auth(method,this.binding());
    return this.transfer(input.handoff);
   }
   need(exact(input,[]),'INVALID_REQUEST','이 명령에는 인자가 없습니다.');
   if(method==='getState'){
    // Keyboard edits can run during authorization. Only follow one edit on
    // the same working copy, never a change of document or saved version.
    const initial=this.binding();
    await this.auth(method,initial);
    const current=this.binding();
    if(!sameBinding(initial,current)){
     need(sameBinding({...initial,mutationRevision:current.mutationRevision},current),
      'STALE_DOCUMENT','상태를 조회하는 동안 문서 또는 저장본이 바뀌었습니다.','recapture');
     await this.auth(method,current);
    }
    const state=this.state();
    need(sameBinding(current,state.binding),'STALE_DOCUMENT','상태를 다시 확인하는 동안 문서가 변경되었습니다.','recapture');
    return state;
   }
   await this.auth(method);
   if(method==='getCatalog')return catalog;
   if(this.live)return {contractVersion,methods:this.liveMethods(),formats:{open:[],export:[]},
     selection:'Live workspace',limits,notes:[...(this.hostV1&&this.permissions.includes('read')?['diagnostics-v1','selection-status-v1']:[]),...(this.memoEnabled?['memo-v1','memo-range-edit-v1']:[]),...(this.openRequestEnabled?['host-open-request-v1']:[]),...(this.printEnabled?['embed-print-v1']:[]),'view-handoff-v1','live-embed-v1',...(this.live.idleEnabled?['idle-session-v1']:[]),...(this.permissions.includes('read')?['suspend-live-v1']:[]),'live-server-export-v1','live-'+this.live.hostRole+'-v1',...(this.live.hostRole==='editor'?['live-selection-v1','live-apply-v1','live-paragraph-rebase-v1','live-rich-selection-v1','live-cell-block-v1','live-nested-text-v1','live-paragraph-edit-v1','live-multi-block-v1','live-table-edit-v1','live-combined-table-v1','live-fit-column-v1','live-same-table-v1','live-table-steps-v1','live-table-step-delete-v1','live-cell-text-parts-v1','live-table-safe-scope-v1']:[])]};
   const open=this.openFormats();
   return {contractVersion,methods:Object.keys(methods).filter(k=>(k!=='openDocument'||open.length>0)&&this.permissions.includes(methods[k as Method])),
    formats:{open,export:this.openFeature&&this.openedSource()?.scope==='readonly'?[]:['hwpx']},
    ...(this.openFeature?{openPolicy:{availability:open.length?'guarded':'unavailable',scopes:open.length?(this.permissions.includes('edit')?['edit','readonly']:['readonly']):[],editRequiresCheckedExport:true,hwpOverwrite:false}}:{}),selection:'continuous text in one body or top-level cell (including merged cells); uniform selected character style; preserve paragraph count with LF',limits,
    notes:[...(this.hostV1&&this.permissions.includes('save')&&this.openedSource()?.scope!=='readonly'?['export-thumbnail-v1']:[]),...(this.hostV1?['document-name-v1','selection-status-v1']:[]),
     ...(this.hostV1&&this.permissions.includes('read')&&this.permissions.includes('save')?['saved-match-v1']:[]),...(this.canDiscoverTargets()?['exact-text-target-v1']:[]),
     ...(this.hostV1&&this.permissions.includes('read')?['diagnostics-v1']:[]),...(this.memoEnabled?['memo-v1','memo-range-edit-v1']:[]),...(this.openRequestEnabled?['host-open-request-v1']:[]),...(this.printEnabled?['embed-print-v1']:[]),...(this.hostV1?['view-handoff-v1','public-report-v1','table-alignment-v1','supersede-public-report-v1','gfm-blockquote-v1','inline-latex-symbols-v1','fit-one-page-v1','cell-info-v1',...(!this.live?['cell-question-v1','mixed-paragraph-edit-v1']:[])]:[]),'HWP original write and SWP unavailable','Exact local-font registration and native Hancom roundtrip not certified']};
  }
  need(isBinding(e.binding),'INVALID_REQUEST','문서 바인딩이 필요합니다.');
  const b=e.binding!;
  const targeting=method==='listTargets'||method==='pinTarget';
  const writing=method==='editMemo'||targeting||['commitPreparedDocument','applyProposal','undo','redo'].includes(method);
  const {version,selection}=source;
  // A handle keeps its original binding. Only a validated live selection
  // can outlast a local mutation. Every other operation uses strict equality.
  const boundLive=this.live&&['readSelection','previewEdits','releaseSelection','applyProposal','discardProposal'].includes(method);
  const checkSource=()=>{
   this.ready(boundLive?{...b,mutationRevision:version.revision}:b,writing,method==='listMemos'||method==='selectMemo');
   need(version.current(this.engine.a),'STALE_DOCUMENT','작업 도중 문서가 바뀌었습니다.','recapture');
  };
  checkSource();
  const fields=(r:string[],o:string[]=[]):Record<string,unknown>=>{need(exact(input,r,o),'INVALID_REQUEST','허용된 명령 인자만 보내세요.');return input as Record<string,unknown>};
  const id=(v:unknown):string=>{need(isId(v),'INVALID_REQUEST','올바른 핸들이 필요합니다.');return v as string};
  const h=this.engine;
  const find=<T extends Target>(map:Map<string,T>,key:unknown):T=>{
   const t=map.get(id(key));need(t&&t.expiresAt>this.clock(),'PREVIEW_EXPIRED','미리보기가 만료됐습니다.','recapture');
   need((boundLive||t!.version.current(h.a))&&sameBinding(t!.binding,b),'STALE_DOCUMENT','문서 또는 버전이 바뀌었습니다.','recapture');return t!;
  };
  // For writes with approval, validate the immutable preview before contacting policy.
  if(method==='commitPreparedDocument'||method==='applyProposal'){
   const p=fields([method==='applyProposal'?'proposalId':'candidateId'],['approval']);
   const d=method==='applyProposal'?find(this.proposals,p.proposalId):find(this.drafts,p.candidateId);
   const proof=this.approval(p.approval,d,method==='applyProposal'?'edit':'create');
   await this.auth(method,b,{approval:proof,operation:{id:e.idempotencyKey!,kind:method,phase:'authorize-write'},...('destination'in d?{destination:d.destination}:{} )});
   this.ensureLive(op);checkSource();this.approval(proof,d,proof.kind);
   if('bytes'in d){
    need(d.replaceDirty||!this.state().dirty,'UNSAVED_CHANGES','저장되지 않은 문서 교체는 따로 승인해야 합니다.');
    this.adopt(d.bytes,d.destination,true,undefined,undefined,d.fileName);this.savedView=undefined;this.clearHandles();this.exports.clear();
    return this.commitOperation(op,{state:this.state(),...this.refresh()});
   }
   if(this.live){
    need(d.liveRange,'STALE_DOCUMENT','공동 문서를 다시 선택하세요.');
    await this.live.confirmRange(d.liveRange!);
    this.ensureLive(op);checkSource();this.approval(proof,d,proof.kind);
    const displayRefreshed=await this.live.acceptHostEdit(e.idempotencyKey!,d.id,proof.proof);
    this.proposals.delete(d.id);
    return this.commitOperation(op,{applied:true,state:this.state(),displayRefreshed});
   }
   let result;
   try{result=this.native.apply(d.intent);}
   catch(error){
    if(error instanceof AiNativeError&&error.code==='RECOVERY_REQUIRED'){
     this.recovery=h.a.documentId;this.refresh();
     throw new AIError('RECOVERY_REQUIRED','원복 확인 실패. 읽기 전용 상태에서 작업본을 보존했습니다.','reopen-copy');
    }
    if(error instanceof AiNativeError&&map[error.code]&&error.code!=='PRESERVATION_FAILED')throw error;
    throw new AIError('TRANSACTION_ROLLED_BACK','수정에 실패해 이전 문서를 복원했습니다.');
   }
   this.proposals.delete(d.id);
   if(result.committed)this.lastEdit={id:e.idempotencyKey!,binding:this.binding()};
   return this.commitOperation(op,{applied:result.committed,state:this.state(),...this.refresh()});
  }
  if((method==='exportDocument'||method==='acknowledgeSaved')&&this.openedSource()?.scope==='readonly')
   throw new AIError('PERMISSION_DENIED','읽기 전용으로 연 문서는 내보낼 수 없습니다.');
  if(method==='releaseExport'){
   need(this.hostV1&&this.permissions.includes('save'),'PERMISSION_DENIED','내보내기 권한이 필요합니다.');
   const exportId=id(fields(['exportId']).exportId);
   await this.auth(method,b,{exportId});checkSource();
   const ticket=this.exports.get(exportId);
   if(!ticket)return {released:false};
   // A manual edit or another acknowledged save can advance the current binding.
   // Only dispose of the matching handle in this session and working copy.
   const source=ticket.binding;
   need(source.documentId===b.documentId&&source.documentInstanceId===b.documentInstanceId&&source.workingCopyId===b.workingCopyId,
    'STALE_DOCUMENT','현재 작업본의 내보내기가 아닙니다.');
   await h.route('releaseExport',{saveId:ticket.saveId});
   this.exports.delete(exportId);
   return {released:true};
  }
  if(method==='acknowledgeSaved'){
   const p=fields(['exportId','sha256','hostVersion','proof'],['fileName']);
   const name=displayName(p.fileName,this.hostV1);
   const t=this.exports.get(id(p.exportId));
   // Legacy receipts may acknowledge an older revision. A title change must
   // describe precisely the working copy being shown.
   if(name.fileName)need(t&&sameBinding(t.binding,b),'SAVE_CONFLICT','파일 이름을 확정하기 전에 편집 내용이 바뀌었습니다.');
   need(t&&t.binding.documentInstanceId===b.documentInstanceId&&t.binding.workingCopyId===b.workingCopyId&&
    t.binding.hostVersion===b.hostVersion&&p.sha256===t.sha256&&isId(p.hostVersion)&&p.hostVersion!==b.hostVersion&&typeof p.proof==='string'&&p.proof.length>0&&p.proof.length<=2048,
    'SAVE_CONFLICT','현재 내보내기와 서버 저장 확인이 다릅니다.');
   await this.auth(method,b,{receipt:{...name,exportId:p.exportId as string,binding:t!.binding,sha256:t!.sha256,newVersion:p.hostVersion as string,proof:p.proof as string}});
   checkSource();
   const receipt=await h.route('completeSave',{saveId:t!.saveId,success:true,sha256:t!.sha256,version:p.hostVersion}) as {status:string};
   need(receipt.status==='saved','SAVE_CONFLICT','이미 더 최신 저장이 확인됐습니다.');
   this.presentation?.({matchesSaved:false,...(name.fileName&&sameBinding({...t!.binding,hostVersion:p.hostVersion as string},this.binding())?name:{})});
   this.savedView={binding:{...t!.binding,hostVersion:p.hostVersion as string},sha256:t!.sha256};
   this.exports.delete(p.exportId as string);void h.route('releaseExport',{saveId:t!.saveId});
   return {state:this.state(),savedRevision:t!.binding.mutationRevision,...this.refresh()};
  }
  if(method==='openDocument')return this.openDocument(input,b,e,op);
  if(targeting)need(this.canDiscoverTargets(),'PERMISSION_DENIED','위치 조회 권한이 필요합니다.');
  await this.auth(method,b,targeting?{targetRequest:targetAuthorization(input)}:{});checkSource();this.prune();
  switch(method){
   case 'listMemos':case 'selectMemo':case 'editMemo':{
    need(this.hostV1&&this.memoEnabled&&this.permissions.includes('read'),'UNSUPPORTED_CAPABILITY','메모 기능을 연결하세요.');
    const items=memos(h.a);
    if(method==='listMemos'){
     const start=Number(fields([],['start']).start??0);
     for(const [key,t] of this.memoHandles)if(!sameBinding(t.b,b))this.memoHandles.delete(key);
     const entries=items.slice(start,start+16).map(m=>{
      need(m.text.length<=16384&&(m.quote?.length??0)<=8192&&(m.author?.length??0)<=512&&(m.created?.length??0)<=256,'CONTENT_LIMIT_EXCEEDED','긴 메모는 편집기에서 확인하세요.');
      const id=crypto.randomUUID();
      if(this.memoHandles.size>=256)this.memoHandles.delete(this.memoHandles.keys().next().value!);
      this.memoHandles.set(id,{b,memo:m});
      return {id,fieldId:m.id,section:m.target.section,paragraph:m.target.para,cell:!!m.target.cellPath.length,quote:m.quote,text:m.text,author:m.author,created:m.created,editable:m.editable&&this.permissions.includes('edit')&&!this.state().readonly};
     });
     return {binding:b,entries,more:start+entries.length<items.length};
    }
    const p=fields([],['action','selectionRevision','text','id']);
    const editor=h.editor;
    let change:MemoChange,range;
    if(method==='editMemo'&&p.action==='create'){
     need(p.selectionRevision===this.observeSelection(),'STALE_DOCUMENT','선택이 바뀌었습니다.');
     change=makeMemo(editor,String(p.text),this.memoAuthor);
    }else{
     const t=this.memoHandles.get(id(p.id));
     need(t&&sameBinding(t.b,b)&&t.memo.quote&&items.filter(m=>m.id===t.memo.id&&JSON.stringify(m)===JSON.stringify(t.memo)).length===1,'STALE_DOCUMENT','메모를 다시 선택하세요.');
     const m=t!.memo;
     range=memoSelection(h.a,m);
     if(method==='selectMemo'){editor.finishSelection(range);this.refresh();return {state:this.state()}}
     need(m.editable,'UNSUPPORTED_SELECTION','복합 메모는 편집할 수 없습니다.');
     change={action:p.action==='delete'?'delete':'update',id:m.id,previous:m.text,quote:m.quote!,...(p.action==='update'?{text:String(p.text)}:{})};
    }
    const rev=this.observeSelection();
    need(await confirmMemo(change),'OPERATION_CANCELLED','메모 변경을 취소했습니다.');
    checkSource();
    await this.auth(method,b);checkSource();
    need(this.observeSelection()===rev,'STALE_DOCUMENT','선택이 변경되었습니다.');
    need(!this.live?.memoPending(),'STALE_DOCUMENT','동기화 후 메모를 다시 확인하세요.');
    if(range)editor.finishSelection(range);
    editor.execute({type:'memo',change},editor.capture());
    this.refresh();return {state:this.state()};
   }
   case 'getLayoutReport':fields([]);return {pageCount:h.a.pageCount,overflow:null,fontWarnings:['FONT_FIDELITY_UNVERIFIED']};
   case 'prepareDocument':{
    const markdown=this.hostV1&&exact(input,['markdown','destination'],['replaceDirty','reportMode','supersedesPreparedId','fitPage','fileName']);
    const p=fields([markdown?'markdown':'spec','destination'],markdown?['replaceDirty','reportMode','supersedesPreparedId','fitPage','fileName']:['replaceDirty','fileName']);
    const name=displayName(p.fileName,this.hostV1);
    const report=markdown&&p.reportMode==='public-report-v1';
    need(p.fitPage===undefined||(report&&p.fitPage==='uniform-line-spacing'),'INVALID_REQUEST','한 쪽 맞춤은 공공보고서 Markdown에만 사용할 수 있습니다.');
    need(p.reportMode===undefined||report,'INVALID_SPEC','지원되지 않는 보고서 모드입니다.');
    need(isNewBinding(p.destination)&&(p.replaceDirty===undefined||typeof p.replaceDirty==='boolean'),'INVALID_SPEC','작업본과 교체 정책이 필요합니다.');
    need(p.supersedesPreparedId===undefined||report,'INVALID_REQUEST','공공보고서 미리보기만 교체할 수 있습니다.');
    const prior=p.supersedesPreparedId===undefined?undefined:find(this.drafts,p.supersedesPreparedId);
    need(!prior||prior.report,'INVALID_REQUEST','공공보고서 미리보기만 교체할 수 있습니다.');
    need(prior||this.drafts.size<2,'BUSY','준비된 문서가 이미 있습니다.');
    let plan,markdownWarnings:string[]=[];
    if(markdown){
     need(typeof p.markdown==='string','INVALID_SPEC','지원되는 Markdown 범위를 확인하세요.');
     const source=p.markdown as string;
     try{
      const analysis=await inspectMarkdown({source,mode:'report'},true,report);
      checkSource();
      // Only approved presentation changes and inert text fallbacks.
      // Surface them in the reviewed preview, but never accept content/structure diagnostics.
      const presentation=new Set(['HEADING_PRESENTATION','LITERAL_LIST_MARKERS','REPORT_PRESENTATION','QUOTE_PRESENTATION','RULE_LITERAL','ENTITY_LITERAL']);
      need(analysis.diagnostics.every(d=>d.severity==='confirm'&&presentation.has(d.code)),
       'INVALID_SPEC','지원하지 않는 Markdown 구조가 있습니다.');
      markdownWarnings=[...new Set(analysis.diagnostics.map(d=>d.code))];
      plan={...analysis,ready:true};
     }
     catch(error){if(error instanceof AIError)throw error;throw new AIError('INVALID_SPEC','Markdown 형식을 확인하세요.')}
     need(plan.ready&&plan.blocks.every(b=>b.kind==='table'||b.role!=='code'),
      'INVALID_SPEC','제목·문단·인용·목록·일반 표를 사용하세요.');
    }else plan=compileDocumentSpec(p.spec,this.hostV1);
    if(plan.latex==='converted')markdownWarnings.push('LATEX_SYMBOLS');
    const work=documentWork(plan);
    const large=this.hostV1&&(plan.blocks.length>limits.blocks||work>1600);
    const layoutMs=markdown&&plan.blocks.length>reportBudget.blocks
     ?reportBudget.longMarkdownLayoutMs:reportBudget.layoutMs;
    const deadline=performance.now()+layoutMs;
    const checkpoint=()=>{
     checkSource();
     need(performance.now()<deadline,'TIMEOUT','보고서 조판 작업 시간을 넘었습니다. 원문을 보존했습니다.');
    };
    let out, pageFit:PageFit|undefined;
    try{
     // All Markdown inputs share import typography. DocumentSpec opts out.
     const options={layout:{fitShortLines:markdown,publicReport:report},measureBlockLines:report};
     out=large?await composeSdkDocument(h.editor,plan,options,checkpoint):composeDocumentPlan(h.editor,plan,options);
     assertSafeHwpxEntryNames(out.bytes);
     if(p.fitPage==='uniform-line-spacing'){
      const source=h.a.openVerificationSibling(out.bytes);
      try{
       const preview=await previewPageFit(source,{bytes:out.bytes,checkpoint});
       pageFit=preview.report;
       const selected=preview.bytes?source.openVerificationSibling(preview.bytes):source;
       try{
        if(preview.bytes)assertSafeHwpxEntryNames(preview.bytes);
        assertMarkdownSafety(selected);
        out={...out,bytes:preview.bytes??out.bytes,pageCount:selected.pageCount,blockLines:measureBlocks(selected,out.locations)};
       }finally{if(selected!==source)selected.doc.free();}
       checkpoint();
      }finally{source.doc.free();}
     }
    }catch(error){
     if(error instanceof AIError)throw error;
     throw new AIError('INVALID_SPEC','페이지와 표가 안전하게 배치되지 않아 문서를 만들지 못했습니다. 원문을 보존했습니다.');
    }
    need(out.bytes.byteLength<=limits.fileBytes,'CONTENT_LIMIT_EXCEEDED','생성된 문서 크기 한도입니다.');
    const bytesHash=await sha256(out.bytes);checkSource();
    const d:Draft={...name,report,version,id:crypto.randomUUID(),binding:b,expiresAt:this.clock()+limits.draftMs,digest:'',
     bytes:out.bytes,destination:p.destination as NewBinding,replaceDirty:p.replaceDirty===true};
    const layout={pageCount:out.pageCount,overflow:false,fontWarnings:['FONT_FIDELITY_UNVERIFIED'],
     ...(report?{blockLines:out.blockLines}:{}),...(pageFit?{pageFit}:{})};
    const blocks=out.locations.map(v=>{
     if(v.kind!=='table')return {kind:v.kind,text:v.text};
     if(!v.grid)return {kind:v.kind,rows:v.rows};
     const {rowCount,colCount,cells}=v.grid;
     return {kind:v.kind,grid:{rowCount,colCount,cells}};
    });
    const gridPreview=blocks.some(v=>v.grid!==undefined)?[blocks]:[];
    d.digest=await digest([d.id,b,bytesHash,d.destination,d.replaceDirty,d.expiresAt,...(d.fileName?[name]:[]),...(this.hostV1?[layout,markdownWarnings,...gridPreview]:[])]);checkSource();
    // The session queue serializes prepare and commit. Keep the old handle
    // through all fallible work and recheck expiry after async layout/hash.
    if(prior){
     find(this.drafts,prior.id);
     this.drafts.delete(prior.id);
    }
    this.drafts.set(d.id,d);
    return {...name,candidateId:d.id,previewDigest:d.digest,expiresAt:d.expiresAt,bytesHash,layout,...(this.hostV1?{warnings:markdownWarnings}:{}),
     blocks,destination:d.destination,replaceDirty:d.replaceDirty};
   }
   case 'listTargets':return this.targets.list(h.a,this.native,b,this.clock(),input);
   case 'pinTarget':case 'captureSelection':{
    const options=fields(method==='pinTarget'?['id']:[],this.hostV1&&this.live&&method==='captureSelection'?
      ['selectionRevision','purpose','includeCellTextParts','tableSteps','combined','includeCellInfo','appendSnapshotId','skipUnavailable','extendedBlock','tableEdit']:this.hostV1&&method==='captureSelection'?['selectionRevision','purpose','includeCellInfo']:this.hostV1?['includeCellInfo']:[]);
    const questionOnly=options.purpose==='question';
    if(options.purpose!==undefined)need(questionOnly&&exact(input,['purpose','selectionRevision'],['includeCellInfo']),
     'INVALID_REQUEST','질문은 현재 선택 한 곳만 지원합니다.');
    if(options.selectionRevision!==undefined)need(options.selectionRevision===this.observeSelection(),
     'STALE_DOCUMENT','선택이 바뀌었습니다.','recapture');
    const target=method==='pinTarget'?this.targets.resolve(id(options.id),b,this.clock()):undefined;
    const checkSelection=()=>need(selection===this.selectionKey(),'STALE_DOCUMENT','요청 중 선택이 바뀌었습니다.','recapture');
    checkSelection();
    need(this.captures.size<16,'BUSY','선택 핸들 한도입니다.');
    const s=h.editor.selection;
    const previous=options.appendSnapshotId===undefined?undefined:this.captures.get(id(options.appendSnapshotId));
    if(options.appendSnapshotId!==undefined){
      need(previous&&previous.expiresAt>this.clock(),'PREVIEW_EXPIRED','이전 선택이 만료됐습니다.','recapture');
      need(!previous?.questionOnly&&previous?.liveRange?.block&&sameBinding(previous.binding,b)&&!previous.liveRange.tableEdit&&!previous.liveRange.tableSteps,
        'STALE_DOCUMENT','같은 공동 문서의 셀 블록을 다시 선택하세요.','recapture');
      await this.live!.confirmRange(previous!.liveRange!);
      checkSource();checkSelection();
    }
    const combined=!!(options.combined||previous?.liveRange?.operations);
    if(options.tableSteps)need(combined&&options.tableEdit&&
      options.tableEdit!=='row-delete'&&options.tableEdit!=='col-delete',
      'UNSUPPORTED_SELECTION','마지막 선택에서 셀을 나누거나 병합하거나 행·열을 추가한 뒤 후속 작업을 지정하세요.');
    if(options.includeCellTextParts)need(!options.tableEdit,'UNSUPPORTED_SELECTION','복합 셀의 문단과 구조 변경은 각각 블록을 선택해 연결하세요.');
    if(previous||options.tableEdit||options.skipUnavailable||options.extendedBlock||combined||options.includeCellTextParts)
      need((s.kind==='table'||s.kind==='cells')&&!(options.tableEdit&&(previous&&!combined||options.skipUnavailable&&!combined)),
        'UNSUPPORTED_SELECTION','셀 블록을 선택하세요. 제외 셀이 있는 구조 변경은 일괄 편집에서 지정하세요.');
    if(questionOnly&&!this.live&&s.kind==='cells'){
     const {text,boxes}=this.questionCells(),sourceHash=await sha256(new TextEncoder().encode(text)),formatDigest=await digest(boxes);
     checkSource();checkSelection();
     const c={id:crypto.randomUUID(),rangeId:crypto.randomUUID(),targetId:crypto.randomUUID(),source:text,paragraph:text,
       sourceHash,formatDigest,start:0,end:[...text].length,format:{},expiresAt:this.clock()+limits.snapshotMs};
     this.captures.set(c.id,{...c,binding:b,version,questionOnly:true});
     return {selectionSnapshotId:c.id,rangeId:c.rangeId,expiresAt:c.expiresAt,binding:b,cellBlock:boxes,
       selectionRevision:this.selectionRevision,start:0,end:c.end,targetId:c.targetId,sourceSha256:sourceHash,formatDigest};
    }
    const special=this.live&&this.liveBlock(s)
      ?await this.live.hostBlock(previous?.liveRange,!!options.skipUnavailable,!!options.extendedBlock,options.tableEdit as LiveRange["tableEdit"],combined,options.tableSteps as LiveRange["tableSteps"],!!options.includeCellTextParts):undefined;
    const c:Capture=special?{
      id:crypto.randomUUID(),targetId:crypto.randomUUID(),rangeId:crypto.randomUUID(),
      source:special.text,sourceHash:await sha256(new TextEncoder().encode(special.text)),formatDigest:special.range.stamp,
      paragraph:special.text,format:special.format,start:0,end:[...special.text].length,expiresAt:this.clock()+limits.snapshotMs
    }:await captureRange(h,this.native,this.clock(),target?.selection,!!this.live,this.hostV1&&this.memoEnabled,questionOnly,this.hostV1&&!this.live&&!target&&options.selectionRevision!==undefined);
    let details,liveRange;
    try{
     liveRange=special?.range??await this.live?.hostRange(c.source);
     checkSource();
     checkSelection();
     if(target)need(target.text===c.source&&target.expiresAt>this.clock(),'STALE_DOCUMENT','조회한 원문이 바뀌었습니다.');
     if(this.hostV1){
      const cellBlock=special?.range.block?.map(({target,...box})=>box);
      const cellLocation=!special&&options.includeCellInfo?selectedCellLocation(h.a,target?.selection??h.editor.selection):undefined;
      const {excludedCells,tableEdit,operations,tableSteps}=special?.range??{};
      details={...(tableSteps?{tableSteps}:{}),...(operations?{operations}:{}),...(excludedCells?{excludedCells}:{}),...(tableEdit?{tableEdit}:{}),...(cellBlock?{cellBlock}:{}),...(cellLocation?{cellLocation}:{}),selectionRevision:this.selectionRevision,start:c.start,end:c.end,targetId:c.targetId,sourceSha256:c.sourceHash,formatDigest:c.formatDigest};
     }
    }catch(e){this.native.release(c.rangeId);throw e}
    this.captures.set(c.id,{...c,binding:b,version,liveRange,questionOnly,special:!!special});return {selectionSnapshotId:c.id,rangeId:c.rangeId,expiresAt:c.expiresAt,binding:b,...details};
   }
   case 'readSelection':case 'releaseSelection':case 'previewEdits':{
    const p=method==='previewEdits'?fields(['selectionSnapshotId',this.hostV1?'targetId':'rangeId','replacement']):fields(['selectionSnapshotId'],method==='readSelection'?['context']:[]);
    const key=id(p.selectionSnapshotId),c=this.captures.get(key);
    need(c&&c.expiresAt>this.clock(),'PREVIEW_EXPIRED','선택 스냅샷이 만료됐습니다.','recapture');
    if(this.live)need(sameBinding(c!.binding,b),'STALE_DOCUMENT','선택 시점의 바인딩을 사용하세요.','recapture');
    if(method==='releaseSelection'){this.captures.delete(key);this.native.release(c!.rangeId);return{released:true}}
    if(this.live){
      need(c!.liveRange,'STALE_DOCUMENT','다시 선택하세요.','recapture');
      await this.live.confirmRange(c!.liveRange!);
      checkSource();
      if(!c!.questionOnly&&!c!.version.current(h.a)&&!c!.liveRange?.block&&!c!.special)this.native.refreshLive(c!.rangeId);
    }
    if(method==='readSelection')return readRange(c!,p.context);
    need(!c!.questionOnly,'PERMISSION_DENIED','질문용 선택은 수정할 수 없습니다.');
    need(this.hostV1?p.targetId===c!.targetId:p.rangeId===c!.rangeId,'SOURCE_MISMATCH','선택의 범위가 다릅니다.');
    need(this.proposals.size<16,'BUSY','수정안 한도입니다.');
    const replacement=replacementText(p.replacement,c!.liveRange?.operations?16384:c!.liveRange?.extended?8192:limits.selection);
    if(this.live)need(replacement!==c!.source,'UNSUPPORTED_SELECTION','변경된 문안을 보내세요.');
    let intent;
    try{
      if(this.live&&(c!.special||replacement.split('\n').length!==c!.source.split('\n').length)){
        const layout=this.live.previewLive(c!.liveRange!,c!.source,replacement);
        intent={rangeId:c!.rangeId,targetId:c!.targetId,sourceHash:c!.sourceHash,formatDigest:c!.formatDigest,
          before:c!.source,replacement,layout};
      }else intent=this.native.previewDetached(c!.rangeId,replacement,this.openedSource()?.format==='hwpx',this.hostV1&&!this.live);
    }
    catch(e){
     if(e instanceof AiNativeError&&map[e.code]&&e.code!=='PRESERVATION_FAILED')throw e;
     throw new AIError('UNSUPPORTED_SELECTION','분리 문서에서 조판과 보존을 확인하지 못했습니다.');
    }
    const prop:Proposal={version,id:crypto.randomUUID(),binding:b,digest:'',expiresAt:Math.min(c!.expiresAt,this.clock()+limits.proposalMs),intent,captureId:key,liveRange:c!.liveRange};
    const evidence={targetId:intent.targetId,sourceSha256:intent.sourceHash,formatDigest:intent.formatDigest};
    if(this.hostV1)need(intent.rangeId===c!.rangeId&&intent.targetId===c!.targetId&&intent.sourceHash===c!.sourceHash&&intent.formatDigest===c!.formatDigest,
     'SOURCE_MISMATCH','미리보기의 선택 증거가 다릅니다.');
    prop.digest=await digest([prop.id,b,c!.rangeId,intent.before,replacement,intent.layout,prop.expiresAt,...(this.hostV1?[evidence]:[]),
      ...(this.live?[c!.liveRange,this.sessionId]:[])]);checkSource();
    if(this.live){
      await this.live.hostPost('preview',{proposalId:prop.id,previewDigest:prop.digest,binding:b,rangeId:c!.rangeId,
        before:intent.before,after:replacement,layout:intent.layout,expiresAt:prop.expiresAt,evidence,range:c!.liveRange});
      checkSource();
    }
    this.proposals.set(prop.id,prop);
    return {proposalId:prop.id,previewDigest:prop.digest,expiresAt:prop.expiresAt,rangeId:c!.rangeId,before:intent.before,after:replacement,layout:intent.layout,
     ...(this.hostV1?evidence:{})};
   }
   case 'discardProposal':{const p=fields(['proposalId']),t=find(this.proposals,p.proposalId);
    if(this.live)await this.live.hostPost('preview',{discard:t.id});
    this.proposals.delete(t.id);return {discarded:true}}
   case 'undo':case 'redo':{
    const p=fields([],method==='undo'?['operationId']:[]);
    if(p.operationId!==undefined)need(this.lastEdit&&p.operationId===this.lastEdit.id&&sameBinding(this.lastEdit.binding,b),'UNDO_NOT_LATEST','지정한 AI 편집 이후 다른 변경이 있습니다.');
    const r=await h.route(method,current(h));return {changed:(r as {changed:boolean}).changed,state:this.state(),...this.refresh()};
   }
   case 'exportDocument':{
    const p=fields(['format'],this.hostV1&&!this.live?['thumbnail']:[]);
    need(p.thumbnail===undefined||p.thumbnail==='first-page-top','INVALID_REQUEST','지원하지 않는 미리보기 형식입니다.');
    need(p.format==='hwpx','UNSUPPORTED_EXPORT_FORMAT','HWPX 저장만 지원합니다.');
    need(this.exports.size<4,'BUSY','먼저 기존 저장 결과를 확인하세요.');
    const out=await h.route('exportHwpx',current(h)) as {bytes:Uint8Array;sha256:string;saveId:string};
    try{this.alive();need(out.bytes.byteLength<=limits.fileBytes,'CONTENT_LIMIT_EXCEEDED','내보낸 파일 크기 한도입니다.');
     const thumbnail=p.thumbnail?await exportThumbnail(h.a,out.bytes):undefined;
     this.alive();
     const exportId=crypto.randomUUID();this.exports.set(exportId,{binding:b,saveId:out.saveId,sha256:out.sha256});
     return {format:'hwpx',exportId,binding:b,exportRevision:b.mutationRevision,sha256:out.sha256,bytes:out.bytes,warnings:[],...(thumbnail?{thumbnail}:{})};
    }catch(e){void h.route('releaseExport',{saveId:out.saveId}).catch(()=>{});throw e}
   }
  }
  throw new AIError('UNSUPPORTED_CAPABILITY','이 명령은 지원되지 않습니다.');
 }
}
