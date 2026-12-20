import {largeCommand,maxCommandBytes,packBinary,unpackBinary} from './command-payload.js';
import {HostDrafts} from './live-host-drafts.js';
import {BinaryOutbox} from './live-outbox.js';
import {sameSelection} from './selection-identity.js';
import {advance,editAction,enhanced,executeEdit,requiresTransaction,projectJournal,type Frame,type Origin} from './live-edit.js';
import {inspectEntities,type EditGraph} from './edit-entities.js';
import {drawingAddress,followDrawing} from './live-objects.js';
import {refreshRuns} from './edit-fields.js';
import type {Props} from './model.js';
import type {LiveCommand} from './live-model.js';
import {historyDialog,readCheckedCopy} from './live-history.js';
import { Flow, fieldKey, cellAccess, rich, change, differences, verifyRich } from './live-flow.js';
import type { Interaction } from './interaction.js';
import type { FileLifecycle } from './file-lifecycle.js';
import {largeDesktopHwpx} from './core-runtime.js';
import {captureDocumentVersion} from './document-version.js';
import {exportDocumentHwpx} from './adapter-save.js';
import {samePosition,sameTable, type Position, type Selection} from './model.js';
import {fitsTextStream,inputText,type PendingChange,type Reconcile,type SharedCommand,type SharedSession} from './command-transaction.js';
import {viewportPoint} from './integration/a-view-menu.js';
import {Model, submission, operation, patches, value, project, must, textLength, actorPattern, boundary,
  type Action,type EditorAction,type Write,type Atom,type Entry, type Seed} from './live-model.js';

type Prior={target:string;from:number;to:number;baseline:string};
type Peer={actor:string;target:string;offset:number;base:number;anchor:number;
  boxes?:{pageIndex:number,x:number,y:number,width:number,height:number}[]};
type Review = {
  target:string, original:string, mine:string, current:string, proposed?:string,
  manual:string, at:number, start?:number, scope:Action, submitting?:string, stale?:boolean, reason:string
};
type Draft={before:string, after:string,start?:number};
// A pending typing chain stores its source once. Each verified splice
// references the immutable operation text, not another paragraph copy.
class DraftStep implements Draft{
  constructor(public source:string|Draft,readonly start:number,readonly lo:number,readonly hi:number,readonly text:string){}
  get before():string{return typeof this.source==='string'?this.source:this.source.after}
  get after():string{const b=this.before;return b.slice(0,this.lo)+this.text+b.slice(this.hi)}
}
function smallDraft(op:Action,d:Draft,prev?:Draft):Draft{
  if(op.type!=='write'||op.members||d.start===undefined)return d;
  const chars=Array.from(d.before);
  const lo=chars.slice(0,d.start).join('').length,hi=lo+chars.slice(d.start,d.start+op.cut.length).join('').length;
  if(d.before.slice(0,lo)+op.text+d.before.slice(hi)!==d.after)return d;
  return new DraftStep(prev??d.before,d.start,lo,hi,op.text);
}
function packDrafts(ops:Action[],drafts:Record<string,Draft>){
  const seen=new Map<string,Draft>();
  return Object.fromEntries(ops.map(op=>{
    const d=drafts[op.id],prev=seen.get(op.target);seen.set(op.target,d);
    if(!(d instanceof DraftStep))return [op.id,d];
    if(d.source!==prev&&typeof d.source!=='string')d.source=d.before;
    return [op.id,{splice:[d.start,d.lo,d.hi],base:typeof d.source==='string'?d.source:undefined}];
  }));
}
function unpackDrafts(r:HostBackup){
  const last=new Map<string,Draft>();
  for(const op of r.pending){
    const d=r.drafts[op.id] as Draft&{splice?:number[];base?:string};
    if(d?.splice){
      const [start,lo,hi]=d.splice,base=d.base??last.get(op.target);
      if(op.type!=='write'||base===undefined||![start,lo,hi].every(x=>Number.isSafeInteger(x)&&x>=0)||hi<lo)throw Error('DRAFT');
      r.drafts[op.id]=new DraftStep(base,start,lo,hi,op.text);
    }
    last.set(op.target,r.drafts[op.id]);
  }
}
type HostBackup={v:number;room:string;file:string;actor:string;edition:number;seq:number;serial:number;
  pending:Action[];drafts:Record<string,Draft>;review?:Review;unsent?:{time:number;kind:string;after:string}[]};
type Rejection={reason:string,id:string,head:number};
import {selectedBlockCells,uniqueCells} from './cell-block-scope.js';
import {RhwpAdapter} from './adapter.js';
import {siblingDocument} from './core-runtime.js';
import {applyFontEnvironment} from './font-provider.js';
import {existingHwpxLayoutProof} from './markdown-compose.js';
import {locateRange,unchangedHistory,affectedByRange,checkedWrite,type LiveRange,type LiveAnchor} from './live-range.js';
import {AIError,need,digest} from './ai-integration/contract.js';
import type { LiveState } from './ai-host-v1/wire.js';
import {hostRoom,mountAdmission} from './live-host.js';
const baseKey='onedit.link.v3';
let memberPath=location.search.match(/^\?room=([a-f0-9]{36})$/)?.[1]??'';
const sessionKey=()=>baseKey+'/'+(memberPath||'local');
const channel=(path:string)=>(memberPath?'/r/'+memberPath:'')+path;
const pageUrl=()=>location.origin+'/'+(memberPath?'?room='+memberPath:'');
const isLoopback=location.hostname==='127.0.0.1';
export function labSession(){
  if(window!==window.parent||!(isLoopback||location.protocol==='https:'))return '';
  if(location.search&&!memberPath)return '';
  const ticket=location.hash.match(/^#((?:lab|start|share|workspace)=[a-f0-9]{36})$/)?.[1];
  if(ticket){
    if(memberPath&&ticket.startsWith('workspace='))return '';
    sessionStorage.setItem(sessionKey(),ticket);
    if(ticket.startsWith('workspace='))sessionStorage.setItem(baseKey+'/launcher',ticket);
    return ticket;
  }
  return sessionStorage.getItem(sessionKey())??'';
}
function oneSpan(current:Atom[],desired:string){
  const a=current.map(x=>x.value),b=[...desired];
  let i=0,j=0;
  while(i<a.length&&a[i]===b[i])i++;
  while(j<a.length-i&&j<b.length-i&&a[a.length-1-j]===b[b.length-1-j])j++;
  while(i>0&&!boundary(current,i))i--;
  while(j>0&&!boundary(current,a.length-j))j--;
  return {from:i,to:a.length-j,put:b.slice(i,b.length-j).join('')};
}
const byId=(id:string)=>document.getElementById(id)!;
const inks=['#1552b6','#b34323','#038069','#7645b5','#a12a79','#8a5e1d','#087795','#53598e','#36793b','#993b50'];

export class LiveBridge implements SharedSession{
  canTravel(redo:boolean){
    return !!(this.hostRole==='editor'&&this.active&&!this.issue&&this.actor&&this.model.stack(this.actor,redo).length);
  }
  private accepting=false;
  assertSynced(){
    need(this.hostRole==='editor'&&!this.issue&&!this.terminal,'PERMISSION_DENIED','공동편집 권한이 없습니다.');
    need(!this.composing&&!this.a.transientEdit,'COMPOSITION_IN_PROGRESS','한글 입력을 마치세요.');
    need(this.active&&!this.held()&&!this.busy&&!this.accepting&&!this.hostState().pending,
      'BUSY','공동편집 동기화를 기다리세요.');
  }
  async hostBlock(previous?:LiveRange,skip=false,extended=false,tableEdit?:LiveRange["tableEdit"],combined=false,tableSteps?:LiveRange["tableSteps"],includeParts=false){
    this.assertSynced();
    const s=this.editor.selection,focus=s.focus;
    const epoch={revision:this.seq,generation:this.generation,edition:this.edition};
    try{
      let range:LiveAnchor;
      if(s.kind==='cells'||s.kind==='table'){
        must(focus.kind==='cell'&&(s.kind==='table'||sameTable(s.anchor,focus)),'SELECTION');
        const group=(previous?.block?.at(-1)?.group??(previous?1:0))+1;
        const grouped=!!previous||skip||combined;
        const operations=combined?[...(previous?.operations??Array(group-1).fill(null)),tableEdit??null]:undefined;
        const excludedCells=[...(previous?.excludedCells??[])];
        const block:NonNullable<LiveAnchor["block"]>=(previous?.block??[]).map(c=>({...c,group:c.group??1}));
        const first=block.length;
        const boxes=uniqueCells(selectedBlockCells(this.a.cells(focus),s));
        extended=extended||!!previous?.extended;
        must(boxes.length+block.length+excludedCells.length<=(combined?256:extended?128:64),'LIMIT');
        // Only expose already admitted text intervals, never an anchor or
        // a flattened view of its nested contents. A physical owner can
        // contribute several separately approval-bound paragraph ranges.
        const fragments=new Map<string,{target:string,paragraphStart:number,paragraphCount:number}[]>();
        if(includeParts)for(const [name,field] of this.flow.byName){
          const p=field.position;
          if(!field.fragment||p.kind!=='cell'||!sameTable(focus,p))continue;
          const key=fieldKey(p);
          const entries=fragments.get(key)??[];
          entries.push({target:name,
            paragraphStart:p.cellPara+1,paragraphCount:field.starts.length});
          fragments.set(key,entries);
        }
        for(const c of boxes){
          const pos={...focus,cell:c.cellIdx,cellPara:0,offset:0};
          const target=this.name(pos),f=target&&this.flow.byName.get(target);
          const box={row:c.row+1,column:c.col+1,rowSpan:c.rowSpan,columnSpan:c.colSpan,...(grouped?{group}:{})};
          const parts=fragments.get(fieldKey(pos));
          if(parts&&cellAccess(this.a.doc,pos)){
            for(const entry of parts.sort((a,b)=>a.paragraphStart-b.paragraphStart)){
              this.a.assertEditable(this.flow.byName.get(entry.target)!.position);
              block.push({...entry,...box});
            }
            continue;
          }
          if(!target||!f||f.fragment||f.position.kind!=='cell'||f.position.cellPara!==0||!cellAccess(this.a.doc,pos)){
            must(skip,'SELECTION');
            excludedCells.push(box);
            continue;
          }
          this.a.assertEditable(pos);
          block.push({target,...box});
        }
        must(block.length>first,'SELECTION');
        range={...epoch,target:block[0].target,first:0,last:0,start:0,end:0,block,
          ...(excludedCells.length?{excludedCells}:{}),...(extended?{extended:true}:{}),...(tableSteps?{tableSteps}:{}),...(operations?{operations}:tableEdit?{tableEdit}:{})};
      }else{
        must(s.kind==='text'&&focus.kind==='cell'&&focus.ancestors?.length,'SELECTION');
        const p=this.capture(s);
        this.checkRange(p,4000);
        const {target}=p,left=this.flow.point(target,p.from),right=this.flow.point(target,p.to);
        range={...epoch,target,first:this.flow.index(target,left),last:this.flow.index(target,right),start:left.offset,end:right.offset};
      }
      this.verify(this.model,this.flow,affectedByRange(range));
      const {text,proof}=locateRange(this.flow,this.model,range);
      const format={character:this.a.charProps(focus)};
      const stamp=await digest(proof);
      return {range:{...range,stamp},text,format};
    }catch{throw new AIError('UNSUPPORTED_SELECTION','편집 가능한 셀을 중복 없이 선택하세요. 기본 64셀, 확장 128셀, 일괄 256셀까지 가능합니다. 셀당 실제 교체 구간은 4,000자까지입니다.','recapture')}
  }
  previewLive(range:LiveRange,before:string,after:string){
    this.assertSynced();
    const original=this.a;
    const proof=existingHwpxLayoutProof(original);
    const doc=siblingDocument(original.doc,original.exportChecked().bytes);
    try{
      const a=new RhwpAdapter(doc);
      applyFontEnvironment(a,original);
      const beforePages=a.pageCount;
      must(beforePages===original.pageCount&&existingHwpxLayoutProof(a)===proof,'SOURCE_LAYOUT');
      const op=checkedWrite(doc,this.flow,this.model,range,before,after,this.actor,this.actor+'.'+(this.serial+1),this.seq,'0'.repeat(64));
      const frame=advance(doc,{model:this.model,flow:this.flow},op);
      if(op.type!=='edit')for(const k of affectedByRange(range)){
        must(frame.flow.text(doc,k)===value(frame.model.visible(k)),'PREVIEW_DRIFT');
        verifyRich(doc,frame.flow.byName.get(k)!.position,frame.model.visible(k));
      }
      must(existingHwpxLayoutProof(a)===proof,'PREVIEW_LAYOUT');
      return {beforePages,afterPages:a.pageCount,overflow:false as const};
    }finally{doc.free()}
  }
  async hostRange(source:string):Promise<LiveRange>{
    this.assertSynced();
    try{
      const p=this.capture(this.editor.selection);
      this.checkRange(p,4000);
      must(source&&[...p.baseline].slice(p.from,p.to).join('')===source,'SELECTION');
      const {target}=p,left=this.flow.point(target,p.from),right=this.flow.point(target,p.to);
      const range={target,first:this.flow.index(target,left),last:this.flow.index(target,right),
        start:left.offset,end:right.offset,revision:this.seq,generation:this.generation,edition:this.edition};
      return {...range,stamp:await digest(locateRange(this.flow,this.model,range).proof)};
    }catch{throw new AIError('UNSUPPORTED_SELECTION','같은 본문 영역 또는 같은 셀의 일반 문단을 선택하세요.','recapture')}
  }
  async confirmRange(range:LiveRange){
    this.assertSynced();
    const seq=this.seq;
    try{
      must(this.edition===range.edition&&this.generation===range.generation&&seq>=range.revision&&(!(range.tableEdit||range.operations?.some(Boolean))||seq===range.revision)&&
        affectedByRange(range).every(k=>this.journal.slice(range.revision).every(op=>unchangedHistory(op,this.model,k))),'STALE_TARGET');
      const {proof}=locateRange(this.flow,this.model,range);
      must(await digest(proof)===range.stamp&&this.seq===seq,'STALE_TARGET');
    }catch{throw new AIError('STALE_DOCUMENT','선택한 문단이나 문서 구조가 바뀌었습니다. 다시 선택하세요.','recapture')}
    this.assertSynced();
  }
  async hostPost(path:'preview'|'operation'|'apply',data:unknown):Promise<{status?:string,revision?:number}>{
    const r=await fetch(channel('/shared/'+path),{method:'POST',redirect:'error',cache:'no-store',
      headers:{'Authorization':'Bearer '+this.ticket,'X-Onedit-Room':'1','Content-Type':'application/json'},
      body:JSON.stringify(data),signal:AbortSignal.timeout(4000)});
    if(r.status===409)throw new AIError('STALE_DOCUMENT','공동 이력이 변경되었습니다.','recapture');
    if(r.status===422||r.status===400)throw new AIError('UNSUPPORTED_SELECTION','선택 영역을 확인하세요.','recapture');
    if(r.status===403||r.status===410)throw new AIError(path==='apply'?'INVALID_APPROVAL':'PERMISSION_DENIED','권한을 확인하세요.');
    if(!r.ok)throw Error('UNAVAILABLE');
    return r.json();
  }
  async acceptHostEdit(operationId:string,proposalId:string,proof:string){
    this.assertSynced();this.split();this.accepting=true;
    // Reserve the next author serial until the sequenced echo arrives. A lost
    // HTTP response must never reuse a possibly committed ID for a keystroke.
    this.serial++;
    try{
      let receipt;
      try{receipt=await this.hostPost('apply',{operationId,proposalId,proof})}
      catch(e){
        if(e instanceof AIError)throw e;
        receipt=await this.hostPost('operation',{operationId});
      }
      const deadline=Date.now()+2500;
      if(receipt.status!=='committed'||!receipt.revision)throw Error('UNKNOWN');
      while(this.seq<receipt.revision&&Date.now()<deadline&&!this.terminal)
        await new Promise(r=>setTimeout(r,25));
      return this.seq>=receipt.revision;
    }catch(e){
      if(e instanceof AIError)throw e;
      throw new AIError('TIMEOUT','적용 결과를 확인하세요.','check-operation');
    }finally{this.accepting=false;this.status()}
  }
  hostRole?:LiveState['role'];
  hostDocument='';
  terminal?:LiveState['status'];
  private hostStamp='';
  hostState():LiveState{
    return {room:this.room,documentId:this.hostDocument,generation:this.generation,edition:this.edition,
      revision:this.seq,head:this.version,actor:this.actor,role:this.hostRole!,
      status:this.terminal??(this.issue?'error':this.active?'online':this.ever?'reconnecting':'connecting'),
      pending:this.pending.length+this.received.length+Number(this.staging||!!this.replacing||!!this.review||!!this.offer||this.needsSync),
      peers:this.others.map(actor=>({actor,name:this.aliases[actor]||actor,cursor:this.peers.has(actor)}))};
  }
  private notifyHost(){
    if(!this.hostRole||!this.actor)return;
    const stamp=JSON.stringify(this.hostState());
    if(this.hostStamp!==stamp){this.hostStamp=stamp;queueMicrotask(()=>document.dispatchEvent(new Event('rhwp:editor-state')))}
  }
  disconnectHost(){
    if(this.hostRole){this.terminal??='ended';this.stop(Error('공동편집 연결 종료'));document.body.inert=true}
  }
  private room='';private actor='';private documentId='';private socket?:WebSocket;
  private ownerAttachment=false;
  private active=false;private ever=false;private busy=false;private offline=false;
  private seq=0;private serial=0;private issue='';
  private joinedAt=0;
  private serverOffset=0;
  private attempts=0;private reconnectTimer=0;private sealed=false;
  private expires=0;
  private generation=0;
  private edition=0;private versionOffset=0;
  private replacing?:{edition:number,offset:number,serial:number,from?:number};
  private get version(){return this.versionOffset+this.seq}
  private revisionNotice='';
  private historyNotice?:()=>void;
  mountHistory(css:HTMLStyleElement){
    this.historyNotice=historyDialog(()=>{
      must(this.actor==='A','DENIED');
      const revision=this.allowExport(),edition=this.edition,head=this.version,generation=this.generation;
      const valid=()=>this.active&&!this.issue&&!this.received.length&&!this.pending.length&&!this.replacing&&
        !this.composing&&!this.review&&this.documentId===this.a.documentId&&this.edition===edition&&
        this.seq===revision&&this.generation===generation;
      return {head,valid,request:(path,version)=>fetch(channel('/shared/'+path),{
        method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(60000),
        headers:{Authorization:'Bearer '+this.ticket,'X-Onedit-Room':'1','X-Session':this.room,
          'X-Source':this.fileSha,'X-Revision':String(revision),'X-Edition':String(edition),'X-Head':String(head),
          'X-Link-Generation':String(generation),'X-Version':String(version)}})};
    },this.input,css);
  }
  onInvitation?: (key:string)=>void;
  private updateInvite(info:{invite:string,generation:number,expires:number}){
    if(this.actor!=='A'||info.generation<this.generation||!this.active)return;
    this.generation=info.generation;
    this.expires=info.expires;this.sealed=false;
    this.onInvitation?.(info.invite);
    byId('co-expiry').textContent=info.expires?'링크 만료 '+new Date(info.expires).toLocaleString('ko-KR'):'';
    this.status();
  }
  async renewSharing(){
    must(this.active&&this.actor==='A','DENIED');
    const version=this.generation;
    const res=await fetch(channel('/shared/renew'),{method:'POST',cache:'no-store',redirect:'error',
      headers:{Authorization:'Bearer '+this.ticket,'X-Onedit-Room':'1','X-Session':this.room,
      'X-Link-Generation':String(version),'X-Edition':String(this.edition),'X-Source':this.fileSha,'X-Revision':String(this.allowExport())}});
    if(!res.ok)throw Error('STALE_LINK');
    const info=await res.json();
    must(info.generation===version+1,'STALE_LINK');
    this.updateInvite(info);
  }
  private schedule(){
    if(!this.ever||this.issue||this.socket||this.reconnectTimer||!navigator.onLine)return;
    const delay=Math.min(8000,500*2**Math.min(this.attempts++,5))+Math.random()*200;
    this.reconnectTimer=window.setTimeout(()=>{
      this.reconnectTimer=0;
      if(!this.issue&&!this.socket)this.connect();
    },delay);
  }
  private readonly windowProof=Array.from(crypto.getRandomValues(new Uint8Array(18)),b=>b.toString(16).padStart(2,'0')).join('');
  private probeSupported=false;
  private probeNonce=0;
  private probeSince=0;
  private nextProbe=0;
  private joiningSince=0;
  private suspended=false;
  private laterPeers=new Map<string,Peer>();
  private interrupted(){
    const s=this.socket;
    if(!s||this.issue||!this.ever)return;
    this.disconnected(s,1006);
    s.close();
  }
  offlineNow(){this.interrupted()}
  private disconnected(s:WebSocket,code:number){
    if(s!==this.socket)return;
    this.socket=undefined;this.inflight='';this.offline=true;this.active=false;this.trace('offline');
    this.peers.clear();this.laterPeers.clear();this.others=[];this.previousCursor='';
    this.probeSince=this.joiningSince=0;
    if(!this.issue){
      if(this.hostRole&&[4003,1008].includes(code)){this.terminal??='revoked';this.issue='권한 만료'}
      else if(code===4003)this.issue='공유 종료';
      else if(!this.ever||code===1008)this.issue='참여 인증 거절';
      else this.schedule();
    }
    this.status();
  }
  cachePage(){
    this.suspend();
    this.interrupted();
    clearTimeout(this.reconnectTimer);this.reconnectTimer=0;
  }
  suspend(){
    this.suspended=true;
    if(this.active&&this.previousCursor)this.send({type:'blur',room:this.room});
    this.previousCursor='';this.probeSince=0;
  }
  resume(){
    if(document.hidden)return;
    this.suspended=false;
    if(!this.ever||this.issue)return;
    if(!this.socket){this.connect();return}
    this.previousCursor='';this.nextProbe=0;
    this.watch();
  }
  private watch(){
    const now=Date.now();
    if(this.joiningSince&&now-this.joiningSince>20000){this.interrupted();return}
    if(!this.active||!this.probeSupported)return;
    if(this.probeSince){
      if(now-this.probeSince>6000)this.interrupted();
    }else if(now>=this.nextProbe){
      this.probeSince=now;
      this.send({type:'probe',room:this.room,nonce:++this.probeNonce});
    }
  }
  protectInput(e:BeforeUnloadEvent){
    if(this.ever&&(this.pending.length||this.review||this.composing||this.staging||this.accepting)){
      e.preventDefault();e.returnValue=true;
    }
  }
  private lockInvite(){
    this.sealed=true;
    byId('co-copy').hidden=true;byId('co-link').hidden=true;
    (document.querySelector('#co-link input') as HTMLInputElement).value='';
    byId('co-close').hidden=true;
    byId('co-expiry').textContent='공유 종료';
    this.status();
  }
  get hasParkedInput(){return !!this.unsent.length}
  leaveShared(){
    must(this.sealed&&this.actor==='A'&&!this.hostRole&&!this.held()&&
      !this.files.busy&&!this.files.saving&&!this.needsSync,'BUSY');
    this.allowExport();
    this.editor.history.detachSession(this);
    this.active=this.ever=false;
    const socket=this.socket;this.socket=undefined;socket?.close();
    clearTimeout(this.reconnectTimer);
    this.stopFollowing();
    this.a.doc.discardSnapshot(this.firstSnapshot);
  }
  async endSharing(){
    must(!this.sealed&&this.actor==='A'&&this.active,'DENIED');
    must(!this.files.saving&&!this.files.busy&&!this.needsSync,'BUSY');
    const seq=this.allowExport();
    const r=await fetch(channel('/shared/close'),{method:'POST',cache:'no-store',redirect:'error',
      headers:{'Authorization':'Bearer '+this.ticket,'X-Onedit-Room':'1','X-Session':this.room,
      'X-Revision':String(seq),'X-Edition':String(this.edition),'X-Source':this.fileSha,'X-Link-Generation':String(this.generation)}});
    if(!r.ok)throw Error('STALE_SAVE');
    this.lockInvite()
  }
  private unsent:{time:number,kind:string,after:string}[]=[];
  private inflight='';private review?:Review;private reject?:Rejection;private drafts:Record<string,Draft>={};
  private fileSha='';private sourceId='';private sourceRevision=-1;private storage='';private restored=0;
  private needsSync=false;private readonly item=()=>byId('co-manual') as HTMLTextAreaElement;
  bind(id:string,digest:string,revision:number){
    if(!this.ever){this.sourceId=id;this.fileSha=digest;this.sourceRevision=revision}
  }
  isPristine(){return this.isSource()&&this.a.revision===this.sourceRevision}
  isSource(){return !!this.fileSha&&this.a.documentId===this.sourceId}
  enter(t:string){this.ticket=t;this.connect()}
  private readonly attachments=new BinaryOutbox();
  private staging=false;
  private outbox(pending:Action[],serial:number,drafts:Record<string,Draft>){
    return JSON.stringify({v:1,room:this.room,actor:this.actor,file:this.fileSha,seq:this.seq,serial,edition:this.edition,
      pending:this.attachments.compact(pending),drafts:this.hostRole?packDrafts(pending,drafts):drafts,review:this.review,unsent:this.unsent});
  }
  private vault?:HostDrafts;
  private offer?:HostBackup;
  private deferred=false;
  private clearing=false;
  private recoveryDialog?:HTMLDialogElement;
  private pauseRecovery?:()=>void;
  private storageWarning='';
  private savedLocally(){
    if(!this.hostRole)return '기기에 임시 보관';
    if(this.storageWarning||!this.vault||this.vault.state==='unavailable')return '임시 보관 불가 · 창 유지';
    return this.vault.state==='saved'?'이 브라우저에 암호화 보관':'암호화 보관 중 · 창 유지';
  }
  private remember(){
    if(this.hostRole){
      if(!this.pending.length||this.terminal)this.draftTail=undefined;
      if(!this.vault||this.offer||this.terminal)return;
      const keep=this.pending.length||this.review||this.unsent.length;
      // No empty rewrite on peer activity. Do not encode large binary commands
      // for a text outbox; keep the last committed prefix until acknowledged.
      if(this.pending.some(op=>op.type==='edit'&&largeCommand(op.command))){
        this.vault.unavailable();return;
      }
      this.vault.save(keep?this.outbox(this.pending,this.serial,this.drafts):'');
      return;
    }
    if(!this.storage)return;
    try{
      if(!this.pending.length&&!this.review&&!this.unsent.length){localStorage.removeItem(this.storage);this.attachments.prune([]);return}
      localStorage.setItem(this.storage,this.outbox(this.pending,this.serial,this.drafts));
      this.attachments.prune(this.pending);
    }catch{this.stop(Error('DRAFT_STORAGE'));throw Error('DRAFT_STORAGE')}
  }
  private async restore(head:number,edition:number,secret?:string){
    if(this.hostRole){
      if(this.hostRole!=='editor'||!secret)return;
      try{
        const {vault,saved}=await Promise.race([
          HostDrafts.connect(secret,()=>this.status()),
          new Promise<never>((_,reject)=>setTimeout(()=>reject(Error('STORAGE')),1800))
        ]);
        if(this.issue||this.terminal)return;
        if(saved){
          const r:HostBackup=JSON.parse(saved);
          must(r.v===1&&r.room===this.room&&r.actor===this.actor&&r.file===this.fileSha&&r.edition===edition&&
            Number.isSafeInteger(r.seq)&&r.seq>=0&&Number.isSafeInteger(r.serial)&&r.serial>=0&&
            Array.isArray(r.pending)&&r.pending.length<=128&&r.pending.every(op=>op.actor===this.actor&&
              op.id.startsWith(this.actor+'.')&&!('hostReceipt' in op)),'RECOVERY_MISMATCH');
          unpackDrafts(r);this.offer=r;
        }
        this.vault=vault;
      }catch{
        this.storageWarning='이 브라우저에서 임시본을 확인할 수 없습니다. 미반영 입력은 창을 닫으면 사라질 수 있습니다.';
      }
      return;
    }
    this.storage=baseKey+'/'+this.room+'/'+this.fileSha+'/'+this.actor;
    const cache=localStorage.getItem(this.storage);if(!cache)return;
    const r=JSON.parse(cache);
    must(r.v===1&&r.room===this.room&&r.actor===this.actor&&r.file===this.fileSha&&((r.edition??0)!==edition||r.seq<=head)&&
     Number.isSafeInteger(r.serial)&&r.serial>=0&&Array.isArray(r.pending)&&r.pending.length<=128&&
     r.pending.every((a:Action)=>a.actor===this.actor&&(Object.hasOwn(this.fields,a.target)||a.target==='@drawing'||a.target==='@carrier'||a.target==='@body'||
       /^[cb]~[A-J][0-9]*\.[0-9]+~[cb]?\d+(?:_\d+)*$/.test(a.target))),'RECOVERY_MISMATCH');
    await this.attachments.expand(this.storage+'/'+(r.edition??0),r.pending);
    this.pending=r.pending;this.serial=r.serial;this.review=r.review;this.drafts=r.drafts;this.unsent=r.unsent??[];
    if((r.edition??0)!==edition)this.parkDrafts();
    this.restored=this.pending.length+Number(!!this.review);this.trace('recovered',{restored:this.restored});
  }
  // The synchronized journal is authoritative. Remove only exact receipts.
  // An edit to another text flow may be concurrent, never a structural change.
  private recoveryCheck(r:HostBackup){
    const later=this.journal.slice(r.seq);
    const receipts=new Map(later.filter(op=>op.actor===this.actor).map(op=>[op.id,op]));
    const ops=r.pending.filter(op=>{
      const done=receipts.get(op.id);
      return !done||JSON.stringify(op)!==JSON.stringify(submission(done));
    });
    let serial=this.serial;
    const simple=ops.every(a=>a.type==='write'&&!a.members&&a.reviewAt===undefined);
    const blocked=new Set<string>();
    const safe=this.active&&!this.issue&&!this.replacing&&!this.received.length&&!this.needsSync&&
      this.edition===r.edition&&r.seq<=this.seq&&!r.review&&
      ops.every(op=>{
        const n=Number(op.id.split('.')[1]);
        if(!Number.isSafeInteger(n)||n<=serial||op.id!==this.actor+'.'+n||n>r.serial)return false;
        serial=n;return true;
      })&&later.every(op=>{
        if(op.actor===this.actor)return r.pending.some(a=>a.id===op.id&&JSON.stringify(a)===JSON.stringify(submission(op)));
        if(!simple||op.type!=='write'||op.members)return false;
        blocked.add(op.target);return true;
      });
    const targets=[...new Set(ops.map(op=>op.target))];
    return {ops,safe,targets,blocked,simple};
  }
  showRecovery(){
    const r=this.offer;
    if(!r||this.deferred||this.clearing||this.recoveryDialog||this.issue||!this.active||this.needsSync)return;
    const {ops,safe,targets,blocked,simple}=this.recoveryCheck(r);
    if(!ops.length&&!r.review&&!r.unsent?.length){
      this.offer=undefined;this.remember();this.status();return;
    }
    const box=document.createElement('dialog');box.id='co-recover';
    this.recoveryDialog=box;
    box.setAttribute('aria-labelledby','co-recover-title');
    box.innerHTML='<h2 id="co-recover-title">미반영 입력 복구</h2><p role="status"></p><section></section><pre></pre><footer><button id="co-later">나중에 복구</button><button id="co-salvage">텍스트 백업</button><button id="co-discard-draft">입력 버리기</button><button id="co-restore">복구하고 반영</button></footer>';
    const copies=[...r.unsent??[],...this.draftText(ops,r.drafts,r.review)];
    const preview=box.querySelector('pre')!;
    preview.textContent=copies.map(x=>x.kind+' · '+(x.after||'(빈 내용)')).join('\n\n');
    preview.hidden=!copies.length;
    const message=box.querySelector('p')!,apply=box.querySelector<HTMLButtonElement>('#co-restore')!;
    const download=box.querySelector<HTMLButtonElement>('#co-salvage')!;
    download.hidden=!copies.length;download.onclick=()=>this.downloadText(copies);
    const discard=box.querySelector<HTMLButtonElement>('#co-discard-draft')!;
    const close=(keep=false)=>{
      this.pauseRecovery=undefined;this.recoveryDialog=undefined;this.deferred=keep;
      if(!keep)this.offer=undefined;
      box.close();box.remove();this.input.focus({preventScroll:true});
    };
    const defer=()=>{if(!this.clearing){close(true);this.status()}};
    box.querySelector<HTMLButtonElement>('#co-later')!.onclick=defer;
    discard.onclick=async()=>{
      if(discard.dataset.step!=='confirm'){
        discard.dataset.step='confirm';discard.textContent='삭제 확인';return;
      }
      this.clearing=true;discard.disabled=apply.disabled=true;
      try{
        await this.vault!.discard();
        if(this.offer===r){close();this.status()}
      }catch{
        discard.disabled=false;discard.textContent='삭제 재시도';
        message.textContent='삭제 실패 · 임시본을 유지했습니다. 백업하거나 다시 시도하세요.';
      }finally{this.clearing=false;this.later()}
    };
    const stale=()=>{
      apply.disabled=true;
      message.textContent='문서 변경 또는 연결 상태 때문에 바로 반영할 수 없습니다. '+(copies.length?'텍스트를 백업한 뒤 현재 문서를 확인하세요.':'현재 문서는 그대로 유지됩니다.');
    };
    this.pauseRecovery=stale;
    const selected=new Set(targets.filter(t=>!blocked.has(t)));
    if(!safe||!selected.size)stale();
    else if(simple&&targets.length>1){
      message.textContent='복구할 영역을 선택하세요. 충돌하거나 선택하지 않은 영역은 입력 백업에 텍스트로 남습니다.';
      for(const t of targets){
        const label=document.createElement('label'),check=document.createElement('input');
        check.type='checkbox';check.disabled=blocked.has(t);check.checked=selected.has(t);
        check.onchange=()=>{
          if(check.checked)selected.add(t);else selected.delete(t);
          apply.disabled=this.clearing||!this.active||!selected.size;
        };
        const d=this.draftText(ops.filter(a=>a.target===t),r.drafts)[0];
        label.append(check,(d?.kind??'영역')+(check.disabled?' (충돌)':'')+' · '+(d?.after||'(빈 내용)').slice(0,64));
        box.querySelector('section')!.append(label);
      }
    }else message.textContent='이 브라우저에 보관된 변경 '+ops.length+'건이 있습니다. 복구하면 공동 문서에 반영됩니다.';
    apply.onclick=()=>{
      const now=this.recoveryCheck(r);
      if(this.clearing||!now.safe||!selected.size||now.ops.length!==ops.length||[...selected].some(t=>now.blocked.has(t)))return stale();
      const accepted=ops.filter(a=>selected.has(a.target));
      const parked=this.draftText(ops.filter(a=>!selected.has(a.target)),r.drafts);
      close();
      this.unsent.push(...r.unsent??[],...parked);
      this.serial=r.serial;this.pending=accepted;this.drafts=r.drafts;
      this.needsSync=true;
      try{this.drain();this.status()}catch(e){this.stop(e)}
    };
    box.oncancel=e=>{e.preventDefault();defer()};
    document.body.appendChild(box);box.showModal();
  }
  private draftText(pending=this.pending,drafts=this.drafts,review=this.review){
    const latest=new Map<string,Draft>();
    for(const op of pending){
      const draft=drafts[op.id];if(draft&&op.type==='write')latest.set(op.target,draft);
    }
    const texts=new Map(Array.from(latest,([t,d])=>[t,d.after] as const));
    if(review)texts.set(review.target,review.manual);
    return Array.from(texts,([target,after])=>({time:Date.now(),kind:target.startsWith('c')?'표 셀':'본문 문단',after}));
  }
  private parkDrafts(){
    // Never replay an outstanding edit onto a different historical branch.
    this.unsent.push(...this.draftText());
    this.review=this.reject=undefined;this.inflight='';this.pending=[];this.drafts={};
    this.split();this.show();
  }
  private pump(){
    const op=this.pending[0];
    if(!op||this.replacing||this.issue||this.inflight||!this.active||this.reject||this.socket?.readyState!==1)return;
    if(this.review&&this.review.submitting!==op.id)return;
    this.inflight=op.id;this.sentAt=Date.now();
    const message={type:'submit' as const,room:this.room,action:op,edition:this.edition};
    this.socket.send(packBinary(message)??JSON.stringify(message));
  }
  private proposal(op:Action,draft:Draft,now:Atom[]){
    // Retain changes to text outside the original interval, including a
    // teammate's later insertion elsewhere in the same paragraph.
    if(op.type!=='write')return;
    const cut=op.cut.length,change=[...op.text].length;
    const a=[...draft.before],b=[...draft.after];
    const lo=op.left===null?0:now.findIndex(v=>v.id===op.left)+1;
    const hi=op.right===null?now.length:now.findIndex(v=>v.id===op.right);
    if((op.left!==null&&!lo)||hi<lo||!cut)return;
    // Only offer "mine" for an unambiguous replacement recorded as one splice.
    const pos=draft.start;
    if(pos===undefined||a.length-cut+change!==b.length||
       a.slice(0,pos).join('')+op.text+a.slice(pos+cut).join('')!==draft.after)return;
    return value(now.slice(0,lo))+op.text+value(now.slice(hi));
  }
  private collision(action:Action,all:Action[],next:Model,head:number,reason:string){
    const k=action.target, was=this.drafts[action.id];must(was,'DRAFT_LOST');
    const related=all.filter(o=>o.target===k);
    const after=this.drafts[related.at(-1)!.id].after, at=next.visible(k),current=value(at);
    if(reason==='OVERLAPPING_REPLACE'&&!this.review){
      // Partial overlaps and older offline edits cannot safely replace a live
      // version. Keep the local text out of the document and out of its Undo.
      this.unsent.push({time:Date.now(),kind:k.startsWith('c')?'표 셀':'본문 문단',after});
      this.trace('parked',{target:k,reason,preserved:related.length});this.split();
      return all.filter(o=>o.target!==k);
    }
    if(this.review?.submitting===action.id){
      this.review.submitting=undefined;
      this.review.stale=reason!=='CELL_FIT'||this.review.at!==head;
      this.review.reason=reason;
    }else{
      const scope=action,proposed=this.proposal(scope,{before:was.before,after,start:was.start},at);
      this.review={target:k,start:was.start,original:was.before,mine:after,current,proposed,manual:proposed??after,at:head,scope,reason};
    }
    this.trace('collision',{reason,target:k,preserved:related.length});this.split();
    return all.filter(o=>o.target!==k);
  }
  private show(){
    const d=byId('co-review'),r=this.review;d.hidden=!r;
    if(!r)return;
    const stale=r.at!==this.seq||!!r.stale,paused=!this.active||!!this.issue||!!r.submitting;
    const fit=r.reason==='CELL_FIT';
    byId('co-heading').textContent=fit?'셀에 들어갈 내용 확인':'동시 수정 확인';
    byId('co-origin').textContent=r.original||'(빈칸)';
    byId('co-current').textContent=r.current||'(빈칸)';
    byId('co-own').textContent=r.mine||'(빈칸)';
    byId('co-scope').textContent=(r.target.startsWith('c')?'표 셀':'본문 문단')+' · 변경 '+r.at;
    byId('co-warning').textContent=r.submitting?'선택한 내용을 확인하고 있습니다.':
      stale?'검토 중에 문서가 변경됐습니다. 최신 내용을 다시 확인하세요.':
      fit?'셀 경계에서 글자가 잘릴 수 있어 반영하지 않았습니다. 입력한 내용을 복사하거나 직접 조정해 주세요.':
      r.proposed===undefined?'주변 내용도 바뀌었습니다. 직접 조정하거나 현재 내용을 유지하세요.':
      '같은 부분이 바뀌었습니다. 적용할 내용을 확인하세요.';
    byId('co-warning').dataset.state=stale?'stale':'compare';
    if(this.item().value!==r.manual)this.item().value=r.manual;
    this.item().disabled=paused;
    for(const id of ['co-keep','co-mine','co-merge'])(byId(id) as HTMLButtonElement).disabled=paused||stale;
    byId('co-mine').hidden=fit||r.proposed===undefined;
    byId('co-refresh').hidden=!stale;
    (byId('co-refresh') as HTMLButtonElement).disabled=paused;
    byId('co-candidate').textContent=!fit&&r.proposed!==undefined&&r.proposed!==r.mine?'내 수정 반영 결과　'+(r.proposed||'(빈칸)'):'';
  }
  downloadUnsent(){
    const waiting=this.active?[]:this.draftText();
    if(!waiting.length&&!this.unsent.length)return;
    this.downloadText([...this.unsent,...waiting]);
  }
  private downloadText(copies:{time:number;kind:string;after:string}[]){
    const content=copies.map(({time,kind,after})=>new Date(time).toLocaleString('ko-KR')+' · '+kind+'\n'+after).join('\n\n');
    const url=URL.createObjectURL(new Blob(['\ufeff'+content],{type:'text/plain;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download='공동편집-미반영-입력.txt';
    link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  manual(text:string){if(this.review&&!this.review.submitting){this.review.manual=text;this.remember()}}
  choose(mode:string){
    const r=this.review;
    if(!r||this.busy||this.held()||!this.active||this.issue||this.composing||r.submitting)return;
    this.drain();
    if(this.received.length||r!==this.review)return;
    if(mode==='refresh'){
      const at=this.official.visible(r.target);
      r.at=this.seq;r.current=value(at);r.stale=false;
      r.proposed=this.proposal(r.scope,{before:r.original,after:r.mine,start:r.start},at);
      this.trace('recheck',{target:r.target});this.show();this.remember();return;
    }
    if(this.seq!==r.at||r.stale)return;
    this.split();
    const desired=mode==='keep'?r.current:mode==='mine'?r.proposed:r.manual;
    if(desired===undefined||textLength(desired)>1024||/[\u0000-\u001f\u007f\u2028\u2029]/u.test(desired)){
      byId('co-warning').textContent='한 문단 안의 일반 텍스트만 입력해 주세요.';return;
    }
    if(desired===r.current){
      this.review=undefined;this.trace('keep',{target:r.target});this.remember();this.show();
      this.needsSync=true;this.drain();this.input.focus({preventScroll:true});return;
    }
    const {from,to,put}=oneSpan(this.official.visible(r.target),desired);
    const op=operation(this.official,this.actor,this.nextId(),this.seq,r.target,from,to,put);
    op.reviewAt=r.at;r.submitting=op.id;
    this.trace('resolve',{mode,id:op.id,target:r.target,at:r.at});
    // A reviewed write remains a proposal until the authority confirms the exact revision.
    this.drafts[op.id]={before:r.current,after:desired};this.pending.unshift(op);
    this.remember();this.show();this.pump();this.status();
  }
  private reconcile!:Reconcile;
  private fields:Record<string,Position>={};
  private official=new Model({});private model=this.official;
  private pending:Action[]=[];private received:Entry[]=[];
  private typing?:{target:string;group:string;endID:string;at:number};
  private others:string[]=[];
  private aliases:Record<string,string>={};
  rename(alias:string){
    if(!this.active||!this.actor)return;
    sessionStorage.setItem(sessionKey()+'/alias',alias);
    this.send({type:'alias',room:this.room,alias});
  }
  private peers=new Map<string,Peer>();
  private previousCursor='';private queued=false;
  private events:Record<string,unknown>[]=[];
  readonly editor:Interaction;
  constructor(editor:Interaction,readonly files:FileLifecycle,readonly input:HTMLTextAreaElement,
    private ticket:string,private readonly held:()=>boolean){
    this.editor=editor;
  }
  private trace(type:string,data:object={}){this.events.push({type,at:performance.now(),seq:this.seq,...data});if(this.events.length>500)this.events.shift()}
  get a(){return this.editor.adapter}
  get composing(){return this.a.transientEdit}
  private flow=new Flow({},{});
  private name(p:Position){return this.flow.name(p)}
  private readAll(){return this.flow.texts(this.a.doc)}
  private verify(m:Model,flow=this.flow,names=Object.keys(this.fields)){
    must(this.a.documentId===this.documentId,'DOCUMENT_SWITCHED');
    for(const k of names)must(flow.text(this.a.doc,k)===value(m.visible(k)),'MISMATCH_'+k);
  }
  private stop(e:unknown){
    this.issue=e instanceof Error?e.message:String(e);this.active=false;this.socket?.close();
    this.trace('halt',{reason:this.issue});this.status();
  }
  private send(m:object){if(this.socket?.readyState===1)this.socket.send(JSON.stringify({edition:this.edition,...m}))}
  private refresh(){this.previousCursor='';this.status();this.files.ui.change(true)}
  private sentAt=0;
  private following='';
  private followed='';
  private recentKey='';
  private lagging(){
    const now=Date.now();
    return !!(this.active&&(this.inflight&&now-this.sentAt>=1500||this.probeSince&&now-this.probeSince>=1500));
  }
  private canLocate(actor:string){
    return this.active&&!this.pending.length&&!this.received.length&&!this.needsSync&&!this.composing&&
      this.others.includes(actor)&&this.peers.get(actor)?.base===this.seq;
  }
  private locate(actor:string,once=false){
    if(!this.canLocate(actor))return false;
    const c=this.peers.get(actor)!;
    const stamp=[actor,c.base,c.target,c.offset].join('/');
    if(!once&&stamp===this.followed)return true;
    try{
      const at=this.at(c.target,c.offset),v=byId('viewport'),rect=v.getBoundingClientRect();
      v.scrollBy({top:at.y+at.h/2-at.top-v.clientHeight/2,
        left:at.x<rect.left||at.x>rect.right?at.x-rect.left-v.clientWidth/2:0,behavior:'instant'});
      this.followed=stamp;return true;
    }catch{return false}
  }
  stopFollowing(){
    this.following=this.followed='';
    byId('co-stop-follow').hidden=true;
  }
  // Only attribute text changes whose stable atoms still belong to this
  // paragraph, or whose deletion anchors can still be resolved here.
  private recentText(t:string,offset:number){
    const cell=t.startsWith('c'),atoms=this.model.visible(t);
    let lo=cell?0:offset,hi=cell?atoms.length:offset;
    while(lo>0&&atoms[lo-1]?.value!=='\n')lo--;
    while(hi<atoms.length&&atoms[hi].value!=='\n')hi++;
    const ids=new Set(atoms.slice(lo,hi).map(a=>a.id));
    const owners=new Set(atoms.slice(lo,hi).map(a=>a.owner));
    for(let i=this.journal.length-1;i>=0;i--){
      const a=this.journal[i];
      if(a.type!=='write'||this.model.inactive.has(a.group))continue;
      const w=a.members?.find(x=>x.target===t)??a;
      if(w.target!==t)continue;
      if(cell||owners.has(w.group)||(!w.text&&w.cut.length&&
        (w.left===null?lo===0:ids.has(w.left))&&(w.right===null?hi===atoms.length:ids.has(w.right))))
        return (this.aliases[a.actor]||'참여자 '+a.actor)+(a.actor===this.actor?' (나)':'');
    }
    return '확인된 변경 없음';
  }
  private people(){
    if(this.following&&(!this.active||!this.others.includes(this.following)))this.stopFollowing();
    const button=byId('co-people'),panel=byId('co-directory');
    button.hidden=!this.actor||!this.active;
    if(button.hidden){if(panel.matches(':popover-open'))panel.hidePopover();return}
    if(this.following)this.locate(this.following);
    if(!panel.matches(':popover-open'))return;
    const roster=panel.querySelector('section')!;
    const key=JSON.stringify([this.others,this.aliases]);
    if(roster.dataset.key!==key){
      roster.dataset.key=key;roster.replaceChildren();
      for(const id of this.others){
        if(id===this.actor)continue;
        const row=document.createElement('div'),jump=document.createElement('button'),follow=document.createElement('button');
        row.dataset.actor=id;
        jump.textContent=this.aliases[id]||id;jump.title='편집 위치로 이동';
        follow.textContent='따라가기';
        const go=(track:boolean)=>{
          if(!this.locate(id,true))return;
          this.stopFollowing();
          if(track){
            this.following=id;
            const stop=byId('co-stop-follow');stop.hidden=false;
            stop.title=jump.textContent+' 따라가기 해제';
          }
          panel.hidePopover();
        };
        jump.onclick=()=>go(false);follow.onclick=()=>go(true);
        row.append(jump,follow);roster.append(row);
      }
      if(!roster.childElementCount)roster.textContent='다른 참여자가 없습니다.';
    }
    roster.querySelectorAll('button').forEach(b=>b.disabled=!this.canLocate(b.parentElement!.dataset.actor!));
    const p=this.editor.selection.focus,t=this.name(p);
    const current=[key,this.edition,this.seq,t,p.para,this.pending.length].join('/');
    if(this.recentKey!==current){
      this.recentKey=current;
      panel.querySelector('output')!.textContent=!t?'본문이나 셀을 선택하세요.':this.pending.length?'반영 대기 중':
        (t.startsWith('c')?'현재 셀':'현재 문단')+' 최근 글 수정 · '+this.recentText(t,this.flow.offset(t,p));
    }
  }
  private savedStatus(editable:boolean){
    if(this.lagging())return '연결 지연 · 응답 대기';
    if(this.deferred&&this.offer)return '복구 보류 · 열람 중';
    if(this.revisionNotice)return this.revisionNotice;
    if(this.hostRole)return this.hostRole==='viewer'?'열람 전용':'공동 작업본 반영됨';
    const s=this.editor.selection;
    editable ||= s.kind==='object'||s.kind==='objects'||s.kind==='table'||s.kind==='cells';
    return this.replacing?'이전 버전 불러오는 중':this.revisionNotice||
      (!editable?'이 위치는 읽기 전용':this.version?'서버 자동 저장됨':'모두 반영됨');
  }
  private status(){
    if(this.terminal){
      this.recoveryDialog?.close();this.recoveryDialog?.remove();
      this.offer=undefined;this.recoveryDialog=undefined;this.pauseRecovery=undefined;
      this.vault=undefined;this.draftTail=undefined;
    }else if(!this.active)this.pauseRecovery?.();
    this.notifyHost();
    if(!this.active||this.issue){
      this.stopFollowing();byId('co-people').hidden=true;
      const panel=byId('co-directory');if(panel.matches(':popover-open'))panel.hidePopover();
    }
    const label=!this.actor?'참여 대기':(this.aliases[this.actor]||this.actor)+' · '+this.others.length+'명';
    const why=({OVERLAPPING_REPLACE:'교체 충돌',ACCESS:'편집 권한 회수',DURABILITY_FAILED:'기록 실패'} as Record<string,string>)[this.issue]||this.issue;
    const queued=this.pending.length;
    const connection=navigator.onLine?'다시 연결 중':'오프라인';
    const lag=this.lagging();byId('co-bar').dataset.lag=String(lag);
    const waiting=queued?'미반영 '+queued+'건 · '+this.savedLocally():this.composing?'한글 조합 중':'';
    byId('co-bar').dataset.draft=this.vault?.state??'none';
    const stage=this.issue?why+' · 동기화 중단':!this.actor?'업무용 HWPX 열기':!this.active?[connection,waiting].filter(Boolean).join(' · '):this.composing?'한글 조합 중':
      this.replacing?'복원 대기 중':this.staging?'그림 전송 준비 중':this.review?(this.review.reason==='CELL_FIT'?'셀 경계 확인':'수정 충돌 확인'):queued?(lag?'연결 지연 · ':'')+'반영 대기 '+queued+'건'+(this.hostRole?' · '+this.savedLocally():''):this.received.length||this.needsSync?'동기화 중':this.savedStatus(!!this.name(this.editor.selection.focus));
    const user=byId('co-user') as HTMLButtonElement;user.hidden=false;
    user.textContent=label;user.disabled=!this.active;
    const resume=byId('co-resume-draft');
    resume.hidden=!(this.deferred&&this.offer);
    resume.onclick=()=>{this.deferred=false;this.showRecovery();this.status()};
    const unsent=byId('co-unsent');
    const count=this.unsent.length+(this.active?0:this.draftText().length);
    unsent.hidden=!count;
    if(count){
      unsent.textContent='입력 백업';
      unsent.title='서버 미반영 본문·셀 '+count+'곳의 마지막 입력을 텍스트 파일로 저장합니다.';
    }
    const status=byId('co-status');
    if(status.textContent!==stage)status.textContent=stage;
    status.title=stage;
    byId('co-bar').classList.toggle('co-attention',this.ever&&(lag||!this.active||!!queued||!!this.review||!!this.unsent.length));
    if(!this.active||this.pending.length||this.composing)byId('co-near').hidden=true;
    const attachment=byId('co-attachment');
    attachment.hidden=!this.ownerAttachment;
    attachment.textContent=this.actor==='A'?'내장 PDF는 나만 저장':'내장 PDF 미리보기 · 소유자만 저장';
    const list=byId('co-list');
    const labels=JSON.stringify([this.others,this.aliases]);
    if(list.dataset.actors!==labels){
      list.dataset.actors=labels;
      list.replaceChildren(...[...this.others].sort().map(actor=>{
        const icon=document.createElement('span');icon.textContent=actor;icon.title=(actor===this.actor?'나 · ':'참여자 '+actor+' · ')+(this.aliases[actor]||actor);
        icon.style.backgroundColor=inks[actor.charCodeAt(0)-65];return icon
      }));
    }
    byId('co-peers').hidden=!!(this.composing||this.issue||!this.active||this.pending.length);
    const help=byId('co-help');
    const warning=this.storageWarning||(this.vault?.state==='unavailable'?'임시 보관에 실패했습니다. 창을 닫기 전에 미반영 입력을 백업하세요.':'');
    help.hidden=!this.ever||(!this.issue&&!warning);
    if(!help.hidden)help.textContent=this.issue?'이 창의 미확정 입력은 공유되지 않았습니다. 다른 참여자와 내용을 확인하세요.':warning;
    byId('co-bar').dataset.mode=this.issue?'stop':!this.active?'wait':'live';
    byId('co-revision').textContent=this.actor?'버전 '+this.version:'';
    const history=byId('co-history') as HTMLButtonElement;
    history.hidden=this.actor!=='A';history.disabled=!this.active||this.staging||!!this.replacing||!!this.review||!!this.pending.length||!!this.received.length;
    this.historyNotice?.();
    byId('co-join').hidden=!!this.actor||!!this.socket;
    byId('co-retry').hidden=!this.offline||!!this.issue;
    const owner=this.actor==='A';
    byId('co-copy').hidden=!owner||this.sealed||!this.active;
    byId('co-private').hidden=!owner||!this.sealed||!this.active;
    byId('co-resume-link').hidden=!owner||!this.sealed||!this.active;
    byId('co-close').hidden=!owner||this.sealed||!this.active;
    if(this.review)this.show();
  }
  connect(manual=false){
    if(this.issue||this.socket)return;
    if(this.ever){if(!manual&&!navigator.onLine)return;this.joiningSince=Date.now()}
    clearTimeout(this.reconnectTimer);this.reconnectTimer=0;
    const s=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+channel('/live'));this.socket=s;this.offline=false;this.status();
    s.onopen=()=>{if(s===this.socket&&!this.issue)this.send({type:'enter',drafts:this.hostRole==='editor'?1:undefined,resuming:this.ever,windowProof:this.windowProof,alias:this.hostRole?'':sessionStorage.getItem(sessionKey()+'/alias'),ticket:this.ticket,fileSha:this.fileSha,last:this.seq,app:document.querySelector<HTMLMetaElement>('meta[name=onedit-report-build]')?.dataset.product});};
    s.onclose=event=>this.disconnected(s,event.code);
    s.binaryType='arraybuffer';
    // Preserve message order when a reload has to rehydrate a large draft.
    let order=Promise.resolve();
    s.onmessage=e=>{order=order.then(()=>receive(e)).catch(e=>this.stop(e))};
    const receive=async(e:MessageEvent)=>{
      if(s!==this.socket||this.issue)return;
      try{
        const msg=e.data instanceof ArrayBuffer?unpackBinary(new Uint8Array(e.data),'commit'):JSON.parse(e.data);
        if(msg.type==='awake'){
          if(this.probeSince&&this.probeNonce===msg.nonce){this.probeSince=0;this.nextProbe=Date.now()+15000}
          return;
        }
        if(msg.type==='ready'){
          this.probeSupported=msg.probe===true;this.joiningSince=this.probeSince=0;
          this.nextProbe=Date.now()+15000;
          must(actorPattern.test(msg.actor)&&msg.fileSha===this.fileSha,'SESSION');
          const first=!this.ever;
          if(memberPath)must(memberPath===msg.room,'WRONG_ROOM');
          this.ownerAttachment=msg.ownerAttachment===true;
          this.attempts=0;this.expires=msg.expires||0;
          if(!this.ever){
            must(!this.held()&&!this.composing&&this.isPristine()&&this.a.scope==='edit','공유하는 동안 문서가 바뀌었습니다. 최신 사본을 다시 열어 주세요.');
            this.documentId=this.a.documentId;this.fields=msg.keys;this.room=msg.room;this.actor=msg.actor;
            this.flow=new Flow(this.fields,msg.seed as Seed);
            this.model=this.official=new Model(msg.seed as Seed,rich(this.a.doc,this.fields,msg.seed));
            this.verify(this.model);
            this.origin={keys:this.fields,seed:msg.seed,styles:this.model.styles};
            this.firstSnapshot=this.a.doc.saveSnapshot();
            this.reconcile=this.editor.history.attachSession(this);this.ever=true;await this.restore(msg.head,msg.edition,msg.privateDraft);
            if(s!==this.socket||this.issue)return;
            if(!this.hostRole)sessionStorage.setItem(sessionKey()+'/active',labSession());byId('co-enter').hidden=true;
          }else must(this.room===msg.room&&this.actor===msg.actor,'WRONG_ROOM');
          if(Number.isSafeInteger(msg.serverNow))this.serverOffset=msg.serverNow-Date.now();
          this.joinedAt=msg.head;this.active=true;
          const offset=msg.historyHead-msg.head;
          if(first||this.edition===msg.edition){
            this.replacing=undefined;
            this.edition=msg.edition;this.versionOffset=offset;
            this.serial=Math.max(this.serial,msg.serial);
          }else this.replacing={edition:msg.edition,offset,serial:msg.serial};
          this.needsSync=true;this.received=[...msg.log];this.drain();
          this.generation=msg.generation??0;
          if(msg.sealed)this.lockInvite();
          else if(msg.invite)this.updateInvite(msg);
          else if(this.expires)byId('co-expiry').textContent='링크 만료 '+new Date(this.expires).toLocaleString('ko-KR');
          this.trace('ready',{head:msg.head});this.status();if(first)this.input.focus({preventScroll:true});
        }else if(msg.type==='restored'){
          must(msg.room===this.room&&msg.edition>this.edition&&msg.log.length===msg.head&&
            msg.edition===msg.historyHead,'WRONG_VERSION');
          this.replacing={edition:msg.edition,offset:msg.historyHead-msg.head,serial:msg.serial,from:msg.from};
          this.received=[...msg.log];this.needsSync=true;this.joinedAt=msg.head;
          this.drain();
        }else if(msg.type==='renewed'){
          this.updateInvite(msg);
        }else if(msg.type==='closed'){
          if(this.hostRole)this.terminal=msg.reason==='revoked'?'revoked':msg.reason==='restored'?'restored':'ended';
          this.stop(Error(msg.reason==='Link replaced'?'공유 링크 변경':'공유 종료'));
        }else if(msg.type==='sealed'){
          this.lockInvite();
        }else if(msg.type==='online'){
          this.others=msg.actors;this.aliases=msg.names??{};
          for(const peers of [this.peers,this.laterPeers])for(const k of peers.keys())if(!this.others.includes(k))peers.delete(k);
          this.previousCursor='';this.status();
        }else if(msg.type==='commit'){
          const entry:Entry=msg.entry;
          if(msg.edition!==(this.replacing?.edition??this.edition))return;
          if(!this.replacing&&entry.seq<=this.seq){this.trace('receipt-repeated',{id:entry.action.id});return}
          this.received.push(entry);
          this.trace('arrival',{id:entry.action.id,duringIME:this.composing,waiting:this.pending.length});
          // Fold ordered peer deltas into a single short UI frame. Each entry still
          // has its original identity, acknowledgement and place in Undo history.
          this.later();
        }else if(msg.type==='blur'){
          this.peers.delete(msg.actor);this.laterPeers.delete(msg.actor);this.notifyHost();
        }else if(msg.type==='cursor'){
          // A cursor can follow its commit before the next paint or during IME.
          if(!this.replacing&&msg.base===this.seq)this.peers.set(msg.actor,msg);
          else if(!this.replacing&&msg.base>this.seq)this.laterPeers.set(msg.actor,msg);
          this.notifyHost();
        }else if(msg.type==='reject'){
          if(['STALE_TARGET','EDIT_REFUSED','DEPENDENT_EDIT'].includes(msg.reason)||msg.reason==='OVERLAPPING_REPLACE'||msg.reason==='STALE_REVIEW'||msg.reason==='CELL_FIT'){
            this.reject=msg;this.trace('refusal',{reason:msg.reason});this.drain()
          }else throw Error(msg.reason);
        }
      }catch(e){this.stop(e)}
    };
  }
  private origin!:Origin;
  private firstSnapshot!:number;
  private journal:Action[]=[];
  private restoreOrigin(){
    must(JSON.parse(this.a.doc.restoreSnapshot(this.firstSnapshot,true)).ok,'ORIGIN_RESTORE');
    this.a.invalidateUpdateReads();
  }
  private project(actions:Action[]){
    this.restoreOrigin();
    return projectJournal(this.a.doc,this.origin,actions);
  }
  // One rollback boundary for local execution, remote commands, recovery and
  // personal travel. Never borrow the initiator's caret for a peer.
  private drawingBookmark(s:Selection){
    if(s.kind!=='object'&&s.kind!=='objects'&&!(s.focus.kind==='cell'&&s.focus.textbox))return;
    try{return drawingAddress(this.a,inspectEntities(this.a.doc,{model:this.model,flow:this.flow}),s)}
    catch{return undefined}
  }
  private commitFrame(run:()=>{frame:Frame,selection?:Selection,typing?:Props},unchanged?:()=>boolean){
    const a=this.a,old=this.flow,prev=this.model;
    const state=this.editor.captureEditingState(),original=state.selection;
    const graphic=this.drawingBookmark(original);
    const grouped=(p:Position)=>{
      const k=old.name(p);
      return k&&old.byName.get(k)!.starts.length>1;
    };
    // A gap before the first letter is not a stable anchor on a paragraph
    // permutation. Bind it to the paragraph rather than its former neighbour.
    const owners=grouped(original.focus)||('anchor' in original&&original.anchor&&grouped(original.anchor))
      ?inspectEntities(a.doc,{model:prev,flow:old}):undefined;
    let frame!:Frame;
    this.busy=true;
    try{
      this.reconcile(original,()=>{
        let result;
        try{result=run()}finally{a.invalidateUpdateReads()}
        frame=result.frame;
        const {flow,model}=frame;
        let graph:EditGraph|undefined;
        const current=()=>graph??=inspectEntities(a.doc,frame);
        const move=(p:Position)=>{
          const k=old.name(p);
          const id=owners?.paragraph(p)?.id;
          if(id&&k){
            const q=current().ids.get(id)?.position;
            const name=q&&flow.name(q);
            if(q&&name&&(k!==name||model.reordered.has(k)||prev.reordered.has(k))){
              const part=(f:Flow,m:Model,key:string,pos:Position)=>{
                const field=f.byName.get(key)!,n=f.index(key,pos),start=field.starts[n];
                return m.visible(key).slice(start,start+field.lengths[n]);
              };
              const from=part(old,prev,k,p),to=part(flow,model,name,q);
              return {...q,offset:k===name?project(p.offset,from,to):Math.min(p.offset,to.length)};
            }
          }
          if(!k||!flow.byName.has(k))return;
          return flow.point(k,project(old.offset(k,p),prev.visible(k),model.visible(k)));
        };
        if(result.selection){
          state.selection=result.selection;
          state.typing=result.typing??{};
          state.block=false;
        }else{
          const focus=move(original.focus);
          const anchor='anchor' in original&&original.anchor?move(original.anchor):undefined;
          const retained=graphic&&followDrawing(a,current(),original.kind,graphic);
          if(retained)state.selection=retained;
          else if(original.kind==='text'&&anchor&&focus)state.selection={kind:'text',anchor,focus};
          else if(original.kind==='table'&&focus?.kind==='cell')state.selection={...original,focus};
          else if(original.kind==='cells'&&focus?.kind==='cell'&&anchor?.kind==='cell'&&sameTable(anchor,focus))
            state.selection={...original,anchor,focus};
          else {
            // The old cell may have been removed, merged or split. Collapse
            // the block instead of applying the old selection to new cells.
            const p=original.focus;
            const near=[...flow.byName.values()].find(v=>v.position.sec===p.sec&&v.position.para===p.para&&v.position.kind===p.kind);
            state.selection={kind:'caret',focus:focus??near?.position??flow.byName.values().next().value?.position??{kind:'body',sec:0,para:0,offset:0}};
            state.block=false;
            if(!focus)state.typing={};
          }
        }
        state.preferredX=undefined;
        a.validate(state.selection.focus);
        if(state.selection.kind==='text'||state.selection.kind==='cells')a.validate(state.selection.anchor);
        return state.selection;
      },unchanged);
      this.flow=frame.flow;this.fields=frame.flow.keys;
      this.peers.clear();this.previousCursor='';
      this.editor.restoreEditingState(state);
      return frame.model;
    }finally{this.busy=false}
  }
  moveGrip(selection:Selection,sourcePage:number,drop:import('./object-handles.js').GripDrop){
    if('position' in drop){
      const {position,dx,dy}=drop;
      const owner=inspectEntities(this.a.doc,{flow:this.flow,model:this.model}).paragraph(position);
      must(owner,'옮길 셀의 위치가 바뀌었습니다.');
      this.executeEdit({type:'move-grip',sourcePage,inline:'cell',dx,dy,
        to:{id:owner.id,stamp:owner.stamp,offset:position.offset}},selection);
    }else if('kind' in drop){
      const target=this.flow.name(drop);
      must(target,'본문의 편집할 수 있는 문단에 놓으세요.');
      this.executeEdit({type:'move-grip',sourcePage,inline:true,to:{target,offset:this.flow.offset(target,drop)}},selection);
    }else{
      this.executeEdit({type:'move-grip',sourcePage,inline:false,page:drop.page,x:drop.x,y:drop.y},selection);
    }
  }
  executeEdit(command:LiveCommand,selection:Selection,cut?:'block'|'parent'){
    this.writer();
    must(this.active&&!this.replacing,'연결을 복구한 뒤 서식·표 변경을 다시 실행하세요.');
    const frame={flow:this.flow,model:this.model};
    const id=this.actor+'.'+(this.serial+1);
    const op=editAction(this.editor,selection,command,frame,this.actor,id,cut);
    // base is the confirmed frontier. Earlier local commands are in the
    // same FIFO and must not be counted as other authors' confirmations.
    op.base=this.seq;
    const packet=packBinary({type:'submit',action:op});
    if(packet&&!this.hostRole){
      const revision=this.a.revision,selectionBefore=structuredClone(selection);
      this.staging=true;this.status();
      void this.attachments.stage(this.storage+'/'+this.edition,op,packet).then(()=>{
        // Never replay an old UI intent at a new cursor after the asynchronous
        // storage write. No local edit has happened yet on a quota failure.
        must(!this.issue&&this.active&&!this.replacing&&!this.composing&&!this.held()&&
          this.a.documentId===this.documentId&&this.a.revision===revision&&this.model===frame.model&&
          sameSelection(this.editor.selection,selectionBefore),'STALE_TARGET');
        this.applyCommand(frame,op);
        this.refresh();
      }).catch(e=>{
        this.revisionNotice=e?.message==='STALE_TARGET'?'문서나 선택이 변경되었습니다. 삽입 위치를 다시 확인하세요.':
          '그림을 보관하거나 적용할 수 없습니다. 저장 공간과 원본을 확인하세요.';
      }).finally(()=>{
        this.attachments.prune(this.pending);
        this.staging=false;this.status();this.later();
      });
      return;
    }
    this.applyCommand(frame,op);
  }
  private applyCommand(frame:Frame,op:EditorAction){
    this.split();
    let changed=false;
    const next=this.commitFrame(()=>{
      const result=executeEdit(this.a.doc,frame,op,this.editor.typing);
      changed=result.changed;
      // The final witness contributes to the actual transport size. Fail
      // inside History, before a local commit or an oversized socket frame.
      if(changed){
        const bytes=new TextEncoder().encode(JSON.stringify(op)).length;
        const large=op.command.type==='picture'||op.command.type==='paste';
        if(largeCommand(op.command)){
          packBinary({type:'submit',action:op,room:this.room,edition:this.edition});
          if(!this.hostRole){
            // Check the compact receipt's storage budget under the native
            // rollback snapshot, without publishing an uncommitted edit.
            const prior=localStorage.getItem(this.storage)?.length??0;
            const required=this.outbox([...this.pending,op],this.serial+1,
              {...this.drafts,[op.id]:{before:'',after:''}}).length;
            if(required>prior){
              const probe=this.storage+'/quota';
              localStorage.setItem(probe,' '.repeat(required-prior));
              localStorage.removeItem(probe);
            }
          }
        }
        must(bytes<=(large?maxCommandBytes:65536-256),'공동편집 변경의 전송 한도를 초과합니다.');
      }
      return result;
    },()=>!changed);
    if(!changed)return;
    this.serial++;
    this.emit(next,op,{before:'',after:''});
  }

  private drainEdits(entries:Entry[],reset:typeof this.replacing){
    let head=reset?0:this.seq;
    const mine=new Set<string>();
    for(const {seq,action} of entries){
      must(seq===++head,'SEQUENCE_GAP');
      if(action.actor!==this.actor)continue;
      const sent=this.pending.find(op=>op.id===action.id);
      if(sent)must(JSON.stringify(sent)===JSON.stringify(submission(action)),'OP_CONFLICT');
      mine.add(action.id);this.serial=Math.max(this.serial,Number(action.id.split('.')[1]));
    }
    if(this.reject&&this.reject.head>head){this.later();return}
    const actions=(reset?[]:this.journal).concat(entries.map(e=>e.action));
    const remaining=this.pending.filter(op=>!mine.has(op.id));
    if(mine.has(this.inflight))this.inflight='';
    const reject=this.reject;
    if(reject){must(remaining[0]?.id===reject.id,'UNKNOWN_REFUSAL');this.inflight=''}
    let confirmed!:Frame;
    const outstanding:Action[]=[],parked=new Map<string,string>();
    let refused=false;
    const ack=!reset&&!reject&&!remaining.length&&entries.length===mine.size&&mine.size===this.pending.length&&
      this.model.seen.size===head&&entries.every(e=>this.model.seen.has(e.action.id)&&!(e.action.type==='edit'&&e.action.committed));
    if(ack)confirmed={model:this.model,flow:this.flow};
    else this.model=this.commitFrame(()=>{
      const direct=!reset&&!reject&&!this.pending.length&&entries.length===1&&entries[0].action.type==='edit';
      confirmed=direct?advance(this.a.doc,{model:this.model,flow:this.flow},entries[0].action):this.project(actions);
      let frame=confirmed;
      for(const op of remaining){
        let retired=reject?.id===op.id;
        if(!retired)try{
          if(op.type==='edit'&&actions.slice(op.base).some(a=>a.actor!==op.actor&&
              (a.target===op.target||a.target===op.anchor?.target)&&a.type!=='edit'))throw Error('STALE_TARGET');
          const snapshot=this.a.doc.saveSnapshot();
          try{
            frame=(op.type==='undo'||op.type==='redo')&&frame.model.commands.has(op.group)
              ?this.project([...actions,...outstanding,op]):advance(this.a.doc,frame,op,op.base>=this.joinedAt);
          }catch(e){this.a.doc.restoreSnapshot(snapshot,true);throw e}
          finally{this.a.doc.discardSnapshot(snapshot)}
        }catch{
          // Do not discard an in-flight operation on a speculative conflict.
          // The sequencer may still confirm it or reject it explicitly.
          if(op.id===this.inflight){outstanding.push(op);continue}
          retired=true;
        }
        if(!retired){outstanding.push(op);continue}
        refused=true;
        if(op.type==='write'&&this.drafts[op.id])parked.set(op.target,this.drafts[op.id].after);
      }
      return {frame};
    });
    if(this.review&&!confirmed.model.fields.has(this.review.target)){
      parked.set(this.review.target,this.review.manual);this.review=undefined;
    }
    for(const [k,after] of parked)this.unsent.push({time:Date.now(),kind:k.startsWith('c')?'표 셀':'본문 문단',after});
    if(this.review?.submitting&&(mine.has(this.review.submitting)||reject?.id===this.review.submitting)){
      this.review=undefined;this.input.focus({preventScroll:true});
    }
    this.journal=actions;this.seq=head;this.official=confirmed.model;
    if(reset){this.edition=reset.edition;this.versionOffset=reset.offset;this.replacing=undefined}
    this.revisionNotice=refused?'다른 편집과 겹치거나 저장할 수 없는 변경입니다. 위치를 다시 확인하세요.':reset?'복원본 동기화됨':'';
    this.pending=outstanding;this.received=[];this.needsSync=false;this.reject=undefined;
    for(const id of Object.keys(this.drafts))if(!outstanding.some(o=>o.id===id))delete this.drafts[id];
    this.reconcilePeers();this.remember();this.show();this.pump();
    if(!ack)this.refresh();
    this.status();
  }

  private nextId(){return this.actor+'.'+(++this.serial)}

  private writer(){
    must(!this.offer,'미반영 입력 복구 여부를 먼저 선택하세요.');
    must(!this.accepting,'승인한 수정 반영 중입니다.');
    must(this.hostRole!=='viewer','열람 전용 문서입니다.');
    // A brief disconnect or a pending version switch can coincide with an
    // OS commit (IBus may send insertText after an empty compositionend).
    // Keep writing to the old branch's local outbox. pump() never transmits
    // offline or across a branch switch. drain() parks it before switching.
    must(this.ever&&!this.issue&&this.a.documentId===this.documentId,'공동 편집 연결을 확인하세요.');
    must(!this.review,'수정 충돌을 먼저 확인해 주세요.');
    must(this.pending.length<128,'전송 대기 중입니다.');
    must(!this.busy&&!this.composing&&!this.staging,'다른 입력을 먼저 마치세요.');
  }
  private capture(selection:Selection):Prior{
    this.writer();
    must(selection.kind==='caret'||selection.kind==='text','공동편집은 일반 텍스트만 편집할 수 있습니다.');
    const t=this.name(selection.focus);must(t,'이 위치는 공동편집 중 읽기 전용입니다. 필드나 보호 설정이 없는 본문 또는 셀을 선택하세요.');
    const anchor=selection.kind==='text'?selection.anchor:selection.focus;
    must(t===this.name(anchor),'같은 본문 영역 또는 같은 셀 안에서 입력하세요.');
    const x=this.flow.offset(t,anchor),y=this.flow.offset(t,selection.focus);
    this.verify(this.model,this.flow,[t]);
    return {target:t,from:Math.min(x,y),to:Math.max(x,y),baseline:this.flow.text(this.a.doc,t)};
  }
  private checkRange(p:Prior,limit=1024){
    const atoms=this.model.visible(p.target);
    must(p.from>=0&&p.to<=atoms.length&&p.from<=p.to&&p.to-p.from<=limit,'한 번에 편집할 수 있는 범위를 넘었습니다.');
    must(boundary(atoms,p.from)&&boundary(atoms,p.to),'결합한 글자 전체를 선택한 뒤 수정하세요.');
  }
  requiresTransaction(command:SharedCommand,selection:Selection){
    return requiresTransaction(this.a,this.flow,command,selection);
  }
  prepare(command:SharedCommand,selection:Selection):PendingChange{
    const p=this.capture(selection);
    if(command.type==='delete'&&p.from===p.to){
      if(command.backward)p.from--;else p.to++;
      must(p.from>=0&&p.to<=textLength(p.baseline),'표 경계, 다른 스타일 또는 보호된 위치를 합칠 수 없습니다.');
    }
    this.checkRange(p);
    if(command.type==='paste'){
      this.split();
      const pending=this.prepareWrite(p,inputText(command.text),'paste');
      return {verify:pending.verify,publish:()=>{pending.publish();this.split()}};
    }
    return this.prepareWrite(p,command.type==='insert'?command.text:command.type==='break'?'\n':'');
  }
  private prepareWrite(p:Prior,text:string,source:'insert'|'paste'='insert'):PendingChange{
    must(fitsTextStream(text),
      '한 번에 일반 텍스트 1,024자와 64개 이하의 문단 나눔을 입력하세요.');
    const serial=this.serial+1;
    const {op,next}=this.buildWrite(p,text,serial,source);
    const nextFlow=new Flow(this.fields,this.flow.seed,next);
    const expected=nextFlow.point(p.target,p.from+textLength(text));
    return {
      verify:result=>{
        must(result.kind==='caret'&&samePosition(result.focus,expected),'WRONG_EDIT_ENDPOINT');
        // Interaction already applied the command once. Check the native
        // content and reconcile inherited run IDs before History commits.
        if(op.format)refreshRuns(this.a.doc,{flow:nextFlow,model:next},[p.target]);
        try{verifyRich(this.a.doc,this.flow.byName.get(p.target)!.position,next.visible(p.target),true)}
        finally{this.a.invalidateUpdateReads()}
        this.verify(next,nextFlow,[p.target]);
      },
      publish:()=>{
        this.serial=serial;
        this.flow=nextFlow;
        this.noteTyping(text,op);
        this.emit(next,op,{before:p.baseline,after:value(next.visible(p.target)),start:p.from});
      },
    };
  }
  private buildWrite(p:Prior,text:string,serial:number,source:'insert'|'paste'){
    const g=this.typing;
    const connect=g&&!text.includes('\n')&&g.target===p.target&&performance.now()-g.at<3000&&
      this.model.visible(p.target)[p.from-1]?.id===g.endID?g.group:undefined;
    const op=operation(this.model,this.actor,this.actor+'.'+serial,this.seq,p.target,p.from,p.to,text,connect,source);
    if(op.cut.length||op.group!==op.id&&this.model.replacements.has(op.group))op.inputAt=Date.now()+this.serverOffset;
    if(text&&Object.keys(this.editor.typing).length)op.format=structuredClone(this.editor.typing);
    const next=this.model.copy();next.apply(op);return {op,next};
  }
  private noteTyping(text:string,op:Write){
    this.typing=op.paste||!text||text.includes('\n')?undefined:
      {target:op.target,group:op.group,endID:op.id+':'+(textLength(text)-1),at:performance.now()};
  }
  allowExport(){
    this.writer();
    must(this.active&&!this.replacing,'서버 연결과 동기화가 끝난 뒤 다시 시도하세요.');
    must(!this.ownerAttachment||this.actor==='A','내장 PDF 원본을 보존하기 위해 문서 소유자만 파일을 저장할 수 있습니다. 입력한 내용은 공동 문서에 반영됩니다.');
    must(this.pending.length===0&&this.received.length===0,'모든 참여자의 변경이 반영된 뒤에 다시 저장하세요.');
    this.split();
    return this.seq;
  }
  async committedCopy(at:number){
    const edition=this.edition;
    const check=()=>must(this.active&&!this.replacing&&!this.issue&&this.seq===at&&this.edition===edition&&
      !this.pending.length&&!this.received.length&&
      !this.composing&&!this.review&&this.documentId===this.a.documentId,'공동 문서가 변경되었습니다. 다시 저장하세요.');
    check();
    const response=await fetch(channel('/shared/save'),{method:'POST',redirect:'error',cache:'no-store',
      signal:AbortSignal.timeout(60000),headers:{'Authorization':'Bearer '+this.ticket,'X-Onedit-Room':'1',
        'X-Session':this.room,'X-Source':this.fileSha,'X-Edition':String(edition),'X-Revision':String(at)}});
    must(response.headers.get('X-Revision')===String(at)&&response.headers.get('X-Source')===this.fileSha,
      '공동 문서의 확정본을 확인하지 못했습니다. 다시 저장하세요.');
    const out=await readCheckedCopy(response);
    check();
    return out;
  }
  imeStart(selection:Selection){
    const start=this.capture(selection);this.checkRange(start);
    const selected=[...start.baseline].slice(start.from,start.to).join('');
    this.trace('ime-start',{target:start.target});
    return (text:string)=>{
      if(text===selected){this.verify(this.model,this.flow,[start.target]);return}
      return this.prepareWrite(start,text);
    };
  }
  imeEnd(text:string){
    this.trace('ime-end',{nonempty:!!text});this.status();
    this.later();
  }
  // Cache one endpoint only, not the full before/after for every key.
  private draftTail?:{step:Draft;after:string};
  private emit(next:Model,op:Action,draft?:Draft){
    if(draft&&this.hostRole){
      const prev=this.pending.findLast(a=>a.target===op.target);
      const prior=prev&&this.drafts[prev.id],tail=this.draftTail,after=draft.after;
      draft=smallDraft(op,draft,tail&&tail.step===prior&&tail.after===draft.before?prior:undefined);
      this.draftTail={step:draft,after};
    }
    this.drafts[op.id]=draft??{before:value(this.model.visible(op.target)),after:value(next.visible(op.target))};
    this.model=next;this.pending.push(op);
    this.trace('local',{id:op.id,kind:op.type,target:op.target,group:op.group,ime:this.composing});
    this.remember();this.pump();this.previousCursor='';this.status();
  }
  split(){this.typing=undefined}
  depth(redo:boolean){return this.model.stack(this.actor,redo).length}
  travel(redo:boolean){
    if(!this.depth(redo))return;
    this.writer();this.split();
    const op=this.model.travel(this.actor,this.nextId(),this.seq,redo);
    if(this.model.commands.has(op.group)){
      let next:Model;
      try{next=this.commitFrame(()=>({frame:this.project([...this.journal,...this.pending,op])}))}
      catch{throw Error('다른 참여자의 편집이 남아 있어 표나 서식 변경을 되돌릴 수 없습니다.')}
      this.emit(next,op,{before:'',after:''});return;
    }
    must(this.model.fields.has(op.target),'표 구조가 변경되어 이 입력을 되돌릴 수 없습니다.');
    const next=this.model.copy();next.apply(op);
    this.install(next);this.emit(next,op);
  }
  private install(next:Model){
    const a=this.a, prev=this.model, old=this.flow, sets=differences(prev,next);
    if(!sets.length)return false;
    const nextFlow=new Flow(this.fields,old.seed,next);
    const state=this.editor.captureEditingState();
    const shift=(p:Position,after=false):Position=>{
      const name=old.name(p);
      if(!name){
        const stable=old.base(p.sec,p.para);
        return {...p,para:nextFlow.physical(p.sec,stable)};
      }
      const g=sets.find(s=>s.t===name);
      const at=old.offset(name,p);
      return nextFlow.point(name,g?project(at,g.was,g.now,after):at);
    };
    const sel=state.selection,graphic=this.drawingBookmark(sel);
    if(sel.kind==='text'){
      const name=old.name(sel.anchor);
      const reverse=name&&name===old.name(sel.focus)?old.offset(name,sel.focus)<old.offset(name,sel.anchor):
        sel.focus.para<sel.anchor.para||sel.focus.para===sel.anchor.para&&sel.focus.offset<sel.anchor.offset;
      sel.anchor=shift(sel.anchor,!reverse);sel.focus=shift(sel.focus,reverse);
    }else if(sel.kind==='caret')sel.focus=shift(sel.focus);
    else if(sel.kind==='cells'||sel.kind==='table'){
      const focus=shift(sel.focus);must(focus.kind==='cell','SELECTION');
      sel.focus=focus;
      if(sel.kind==='cells'){
        const anchor=shift(sel.anchor);must(anchor.kind==='cell'&&sameTable(anchor,focus),'SELECTION');
        sel.anchor=anchor;
      }
    }else if(!graphic){
      const moved=shift(sel.focus);
      if(moved.para!==sel.focus.para)state.selection={kind:'caret',focus:moved};
    }
    this.busy=true;
    try{
      a.completeLocalBodyFlow();
      this.reconcile(this.editor.selection,()=>{
        // Later hosts/paragraphs first, while their old absolute positions
        // are still valid. Finish with a check at the newly projected address.
        const previous=(k:string)=>old.byName.get(k)!.position;
        sets.sort((x,y)=>previous(y.t).sec-previous(x.t).sec||previous(y.t).para-previous(x.t).para);
        for(const {t,was,now} of sets){
          a.assertEditable(previous(t));
          must(old.text(a.doc,t)===value(was),'LOCAL_DRIFT');
          try{change(a.doc,old,t,was,now)}finally{a.invalidateUpdateReads()}
        }
        if(next.backAtTextOrigin())this.restoreOrigin();
        this.verify(next,nextFlow,sets.map(g=>g.t));
        if(graphic)state.selection=followDrawing(a,inspectEntities(a.doc,{model:next,flow:nextFlow}),sel.kind,graphic)??
          {kind:'caret',focus:nextFlow.byName.values().next().value!.position};
        const selection=state.selection;
        a.validate(selection.focus);
        if(selection.kind==='text'||selection.kind==='cells')a.validate(selection.anchor);
        return selection;
      });
      this.flow=nextFlow;
      this.editor.restoreEditingState(state);
      this.trace('patched',{targets:sets.map(x=>x.t)});
      return true;
    }finally{this.busy=false}
  }
  private later(){
    if(this.queued||this.issue)return;
    this.queued=true;setTimeout(()=>{this.queued=false;try{this.drain()}catch(e){this.stop(e)}},18);
  }
  private reconcilePeers(){
    for(const [k,c] of this.peers)if(c.base!==this.seq)this.peers.delete(k);
    for(const [k,c] of this.laterPeers){
      if(c.base===this.seq&&this.others.includes(k))this.peers.set(k,c);
      if(c.base<=this.seq)this.laterPeers.delete(k);
    }
    this.previousCursor='';
  }
  private drain(){
    if(this.issue||(!this.received.length&&!this.reject&&!this.needsSync))return;
    if(this.clearing)return;
    if(this.recoveryDialog?.open){
      // A peer edit or reconnect while the decision dialog is open invalidates
      // its preview. Re-evaluate against the latest journal and ask again.
      this.recoveryDialog.close();this.recoveryDialog.remove();
      this.recoveryDialog=undefined;this.pauseRecovery=undefined;
    }
    if(this.composing||this.busy||this.staging||this.held()){
      this.later();this.status();return;
    }
    const reset=this.replacing;
    if(reset){
      this.laterPeers.clear();this.parkDrafts();
      this.serial=Math.max(this.serial,reset.serial);
    }
    const batch=this.received.filter(e=>reset||e.seq>this.seq);
    if((reset&&this.model.commands.size)||batch.some(e=>enhanced(e.action,this.official))||
        this.pending.some(op=>enhanced(op,this.model))||this.reject?.reason==='STALE_TARGET'){
      this.drainEdits(batch,reset);return;
    }
    const next=reset?new Model(this.origin.seed,this.origin.styles):this.official.copy();
    let head=reset?0:this.seq;
    const mine=new Set<string>();
    for(const {seq,action} of this.received){
      if(seq<=head)continue;
      must(seq===++head,'SEQUENCE_GAP');next.apply(action);
      // A receive batch can contain the final Undo and the first change
      // after it. Rebuild across that boundary instead of coalescing away
      // the restored source. Local outstanding writes are reapplied in FIFO.
      if(action.type==='undo'&&next.backAtTextOrigin()&&
          (seq<batch.at(-1)!.seq||this.pending.some(op=>!next.seen.has(op.id)))){
        this.drainEdits(batch,reset);return;
      }
      if(action.actor===this.actor){
        const sent=this.pending.find(op=>op.id===action.id);
        if(sent)must(JSON.stringify(sent)===JSON.stringify(submission(action)),'OP_CONFLICT');
        mine.add(action.id);this.serial=Math.max(this.serial,Number(action.id.split('.')[1]));
      }
    }
    if(this.reject&&this.reject.head>head){this.later();return}
    let outstanding=this.pending.filter(op=>!mine.has(op.id));
    if(mine.has(this.inflight))this.inflight='';
    if(this.review?.submitting&&mine.has(this.review.submitting)){
      this.trace('resolved',{id:this.review.submitting});this.review=undefined;this.input.focus({preventScroll:true});
    }
    if(this.reject){
      const op=outstanding[0];
      must(op?.id===this.reject.id,'UNKNOWN_REFUSAL');
      outstanding=this.collision(op,outstanding,next,head,this.reject.reason);this.reject=undefined;this.inflight='';
    }
    let local=next.copy();
    for(const op of outstanding){
      if(this.review?.submitting===op.id)continue;
      try{local.apply(op,op.base>=this.joinedAt)}
      catch(e){
        if(!(e instanceof Error)||e.message!=='OVERLAPPING_REPLACE')throw e;
        // Wait for an in-flight decision before offering resolution. If replay
        // discovers another incompatible pending field, keep it for later.
        if(op.id===this.inflight)return;
        if(!this.review&&op===outstanding[0]){
          outstanding=this.collision(op,outstanding,next,head,e.message);
          this.inflight='';local=next.copy();
        }
        break;
      }
    }
    const changed=this.install(local);
    const count=head-this.seq;
    if(reset)this.journal=[];
    for(const e of batch)this.journal.push(e.action);
    this.official=next;this.model=local;this.seq=head;
    if(reset){
      this.edition=reset.edition;this.versionOffset=reset.offset;
      this.replacing=undefined;
      this.revisionNotice=reset.from===undefined?'복원본 동기화됨':(reset.from?'버전 '+reset.from:'시작본')+' 복원됨';
      this.trace('restored-version',{version:this.version,from:reset.from});
    }else if(count)this.revisionNotice='';
    this.trace('drain',{count,changed});
    this.pending=outstanding;this.received.length=0;this.needsSync=false;
    for(const id of Object.keys(this.drafts))if(!outstanding.some(o=>o.id===id))delete this.drafts[id];
    this.reconcilePeers();this.remember();this.show();this.pump();
    if(changed)this.refresh();
    this.status();
  }
  private at(target:string,offset:number){
    const p=this.flow.point(target,offset);
    const r=this.a.rect(p);
    const page=document.querySelector<HTMLElement>('#pages [data-page="'+r.pageIndex+'"]');
    must(page,'PAGE');
    const viewport=byId('viewport'),pt=viewportPoint(page,viewport,r.x,r.y);
    const origin=viewport.getBoundingClientRect();
    return {x:origin.left+pt.x-viewport.scrollLeft,y:origin.top+pt.y-viewport.scrollTop,h:r.height*pt.scale,page:r.pageIndex,top:origin.top,bottom:origin.bottom};
  }
  tick(){
    if(!this.ever||this.issue||document.hidden||this.suspended)return;
    this.watch();
    if(!this.active)return;
    if(this.offer&&!document.body.inert&&!this.held())this.showRecovery();
    if(this.held()||this.composing){this.status();return}
    if(byId('co-peers').hidden&&!this.pending.length||byId('co-bar').dataset.lag!==String(this.lagging()))this.status();
    this.people();
    const p=this.editor.selection.focus;
    const t=this.name(p);
    if(!this.staging&&!this.pending.length&&!this.received.length&&!this.needsSync&&!this.review){
      const status=this.savedStatus(!!t);
      if(byId('co-status').textContent!==status){byId('co-status').textContent=status;byId('co-status').title=status}
    }
    if(!t&&this.previousCursor){this.send({type:'blur',room:this.room});this.previousCursor=''}
    if(!this.pending.length&&!this.received.length&&t){
      const selected=this.editor.selection;
      const offset=this.flow.offset(t,p);
      const anchor=selected.kind==='text'&&this.name(selected.anchor)===t?this.flow.offset(t,selected.anchor):offset;
      const now=[this.seq,t,anchor,offset].join('/');
      if(now!==this.previousCursor){
        this.previousCursor=now;
        this.send({type:'cursor',room:this.room,target:t,offset,anchor,base:this.seq});
      }
    }
    const near=this.pending.length?[]:[...this.peers].filter(([actor,v])=>this.others.includes(actor)&&v.target===t&&
      (p.kind==='cell'||this.flow.point(t,v.offset).para===p.para)).map(([actor])=>this.aliases[actor]||actor).sort();
    const notice=byId('co-near'),description=near.length&&t?
      near.join('·')+(t.startsWith('c')?' · 같은 셀':' · 같은 문단'):'';
    if(notice.textContent!==description)notice.textContent=description;
    notice.hidden=!description;
    const target=byId('co-peers'),bounds=byId('viewport').getBoundingClientRect();
    const labels:{x:number;y:number}[]=[];
    for(const [actor,cursor] of this.peers){
      const line=document.getElementById('co-'+actor)??document.createElement('span');
      if(!line.id){line.id='co-'+actor;line.textContent=actor;line.dataset.peer=actor;line.style.setProperty('--color',inks[actor.charCodeAt(0)-65]);target.appendChild(line)}
      const nick=this.aliases[actor]||actor;
      const selecting=cursor.anchor!==undefined&&cursor.anchor!==cursor.offset;
      const label=(nick===actor?actor:actor+' · '+nick)+(selecting?' · 선택 중':'');
      const stamp=[cursor.base,cursor.target,cursor.offset,cursor.anchor,label].join('/');
      if(line.dataset.stamp!==stamp){
        line.dataset.stamp=stamp;line.dataset.peer=label;
        for(const animation of line.getAnimations({subtree:true}))animation.currentTime=0;
      }
      try{
        const r=this.at(cursor.target,cursor.offset);
        line.hidden=r.y<bounds.top||r.y+r.h>=bounds.bottom||r.x<bounds.left||r.x>=bounds.right||!!this.pending.length;
        if(!line.hidden){
          const x=Math.max(bounds.left,Math.min(r.x-2,bounds.right-154));
          const below=r.y-bounds.top<50;
          let y=below?r.y+r.h+5:r.y-29;
          while(labels.some(box=>Math.abs(box.x-x)<154&&Math.abs(box.y-y)<19))y+=below?19:-19;
          y=Math.max(bounds.top,Math.min(y,bounds.bottom-18));labels.push({x,y});
          line.style.setProperty('--dx',(x-r.x-2)+'px');
          line.style.setProperty('--dy',(y-r.y)+'px');
        }
        line.style.left=r.x+'px';line.style.top=r.y+'px';line.style.height=r.h+'px';
      }catch{line.hidden=true}
    }
    this.peerSelection(target,bounds);
    for(const line of target.querySelectorAll('span'))if(!this.peers.has(line.textContent!)||!this.others.includes(line.textContent!))line.remove();
  }
  // Paint only the remote range that the normal editor can map exactly.
  // Use the viewer's own line boxes and zoom. No sender pixels enter the DOM.
  private peerSelection(target:HTMLElement,view:DOMRect){
    let index=0;
    if(!this.pending.length)for(const c of this.peers.values()){
      if(c.anchor===c.offset||c.anchor===undefined||c.base!==this.seq)continue;
      try{
        const boxes=c.boxes??=this.editor.rectangles(undefined,undefined,{kind:'text',
          anchor:this.flow.point(c.target,c.anchor),focus:this.flow.point(c.target,c.offset)});
        for(const b of boxes){
          const page=document.querySelector<HTMLElement>('#pages [data-page="'+b.pageIndex+'"]');
          if(!page)continue;
          const r=page.getBoundingClientRect(),zoom=r.width/parseFloat(page.style.width);
          const x=r.x+b.x*zoom,y=r.y+b.y*zoom;
          const left=Math.max(x,view.left),top=Math.max(y,view.top);
          const w=Math.min(x+b.width*zoom,view.right)-left,h=Math.min(y+b.height*zoom,view.bottom)-top;
          if(!(w>0&&h>0))continue;
          const id='co-ink-'+index++,rect=document.getElementById(id)??document.createElement('i');
          if(!rect.id){rect.id=id;target.append(rect)}
          const stamp=[left,top,w,h,c.actor].join('/');
          if(rect.dataset.stamp!==stamp){
            rect.dataset.stamp=stamp;rect.dataset.actor=c.actor;
            rect.style.cssText='position:fixed;pointer-events:none;z-index:29;opacity:.21;border-radius:2px;left:'+left+'px;top:'+top+
              'px;width:'+w+'px;height:'+h+'px;background:'+inks[c.actor.charCodeAt(0)-65];
          }
        }
      }catch{ /* a detached page has no visible selection */ }
    }
    for(const item of target.querySelectorAll('i'))if(Number(item.id.slice(7))>=index)item.remove();
  }
  audit(){
    return {actor:this.actor,version:this.version,edition:this.edition,unsent:this.unsent.length,online:this.others.length,active:this.active,seq:this.seq,error:this.issue,ime:this.composing,busy:this.staging||this.held(),
      review:this.review?{at:this.review.at,target:this.review.target,stale:this.review.stale||this.review.at!==this.seq,submitting:this.review.submitting}:null,restored:this.restored,pending:this.pending.length,waiting:this.received.length,selection:structuredClone(this.editor.selection),
      undo:this.depth(false),redo:this.depth(true),texts:this.readAll(),events:structuredClone(this.events)};
  }
  point(t:string,i:number){return {...this.at(t,i),logical:this.flow.point(t,i)}}
}

export function installLab(editor:Interaction,files:FileLifecycle,input:HTMLTextAreaElement,held:()=>boolean){
  const launch=hostRoom?'host=':labSession();if(!launch)return;
  if(hostRoom)document.body.inert=true;
  let [mode,credential]=launch.split('=');
  let live=new LiveBridge(editor,files,input,'',held);
  history.replaceState(null,'',location.pathname+location.search);
  const css=document.createElement('style');
  css.textContent='#co-bar{position:fixed;z-index:50;right:10px;top:6px;background:#f1f6ff;color:#224986;border:1px solid #c6d7ef;display:flex;align-items:center;gap:12px;border-radius:7px;padding:4px 10px;font:13px/21px sans-serif}#co-bar [hidden]{display:none}#co-status{color:#006349}#co-user{font-weight:bold}#co-bar[data-mode="stop"] #co-status{color:#a2241a}#co-bar button{font-size:13px;background:#1a4d99;color:white;border:none;border-radius:4px;padding:0 10px;cursor:pointer}#co-peers span{position:fixed;z-index:31;pointer-events:none;border-left:2px solid var(--color);font-size:0;width:0}#co-peers span:before{content:"";display:block;background:var(--color);border-radius:50%;height:6px;position:absolute;top:-3px;left:-4px;width:6px}#co-list{display:flex;gap:3px}#co-list span{display:inline-grid;box-shadow:0 0 0 1px white;place-items:center;color:#fff;width:21px;height:21px;border-radius:50%;font-weight:bold;font-size:12px}#co-help{position:fixed;right:10px;top:40px;z-index:51;font:13px/24px sans-serif;background:#fff0e5;color:#793519;padding:4px 10px;max-width:460px;border:1px solid #debfaa;border-radius:5px}';
  document.head.appendChild(css);
  const panel=document.createElement('div');
  panel.id='co-bar';panel.setAttribute('aria-label','공동편집');
  panel.innerHTML='<strong>공동편집</strong><button type="button" id="co-user" title="공동편집 표시 이름 변경" disabled></button><button id="co-resume-draft" hidden>복구 다시 열기</button><button type="button" id="co-people" hidden popovertarget="co-directory">참여자</button><button type="button" id="co-stop-follow" hidden>따라가기 해제</button><span id="co-list"></span><span id="co-near" hidden></span><button id="co-unsent" hidden title="아직 서버에 반영되지 않은 입력을 이 기기에서 텍스트로 저장합니다.">미반영 입력 저장</button><span id="co-status" role="status">파일 열기</span><span id="co-revision"></span><button id="co-join" disabled>참여</button><button id="co-enter" hidden>이어서 열기</button><button id="co-copy" hidden>공유 링크</button><button id="co-private" hidden>일반 편집으로</button><button id="co-resume-link" hidden>다시 공유</button><button id="co-history" hidden>버전 기록</button><button id="co-rooms" hidden>내 공동 문서</button><button id="co-new" hidden>새 공동 문서</button><button id="co-retry" hidden>다시 연결</button>';
  const notice=document.createElement('span');notice.id='co-attachment';notice.hidden=true;
  notice.title='참여자에게는 내장 PDF의 그림만 표시됩니다. 원본을 포함한 파일은 소유자가 저장합니다.';
  panel.querySelector('#co-status')!.after(notice);
  const help=document.createElement('aside');help.id='co-help';help.hidden=true;help.setAttribute('role','alert');
  const directory=document.createElement('aside');
  directory.id='co-directory';directory.setAttribute('popover','auto');
  directory.innerHTML='<strong>이름을 눌러 위치로 이동</strong><section></section><output></output>';
  document.body.append(panel,help,directory);
  byId('co-stop-follow').onclick=()=>live.stopFollowing();
  for(const name of ['pointerdown','wheel','keydown','compositionstart','beforeinput']){
    document.addEventListener(name,e=>{
      if(!(e.target instanceof Element&&e.target.closest('#co-directory,#co-people')))live.stopFollowing();
    },{capture:true,passive:true});
  }
  directory.addEventListener('toggle',()=>{
    if(!directory.matches(':popover-open'))return;
    const r=byId('co-people').getBoundingClientRect();
    directory.style.top=r.top<innerHeight/2?r.bottom+6+'px':'auto';
    directory.style.bottom=r.top>=innerHeight/2?innerHeight-r.top+6+'px':'auto';
  });
  live.mountHistory(css);
  byId('co-unsent').onclick=()=>live.downloadUnsent();
  css.textContent+='#co-bar{max-width:calc(100vw - 36px);flex-wrap:wrap;gap:4px 10px}#co-near{background:#fff3da;color:#633800;border-radius:4px;padding:0 6px}#co-bar #co-unsent{background:#7a4018}#co-peers span:after{content:attr(data-peer);position:absolute;left:-2px;bottom:100%;padding:0 4px;font:600 11px/14px sans-serif;background:var(--color);color:white;border-radius:4px 4px 4px 0}';
  const peers=document.createElement('div');peers.id='co-peers';peers.setAttribute('aria-hidden','true');document.body.append(peers);
  const join=byId('co-join') as HTMLButtonElement;
  const pane=document.createElement('aside');pane.id='co-review';pane.hidden=true;
  pane.setAttribute('aria-labelledby','co-heading');
  pane.innerHTML=`<div class="co-cap"><strong id="co-heading">동시 수정 확인</strong><span id="co-scope"></span></div>
    <p id="co-warning" role="status"></p>
    <dl><dt>수정 전</dt><dd id="co-origin"></dd><dt>현재 내용</dt><dd id="co-current"></dd><dt>내 입력</dt><dd id="co-own"></dd></dl>
    <small id="co-candidate"></small>
    <div class="choices"><button id="co-keep">현재 내용 유지</button><button id="co-mine">내 수정 반영</button><button id="co-refresh" hidden>최신 내용 확인</button></div>
    <label for="co-manual">두 내용을 직접 조정</label>
    <textarea id="co-manual" rows="3" spellcheck="false"></textarea>
    <button id="co-merge">조정한 내용 반영</button>`;
  css.textContent+=`#co-review[hidden],#co-review [hidden]{display:none}
    #co-review{box-sizing:border-box;position:fixed;right:18px;top:100px;z-index:52;width:min(405px,94vw);max-height:calc(100vh - 115px);overflow:auto;box-shadow:0 14px 45px #10264e26;border:1px solid #bbcbe0;border-radius:12px;background:#fff;padding:20px;color:#172845;font:14px/1.5 sans-serif}
    #co-review .co-cap,#co-review .choices{display:flex;align-items:center;gap:8px;flex-wrap:wrap}#co-review .co-cap{justify-content:space-between}#co-heading{font-size:19px}#co-scope{font-size:12px;color:#56677f}
    #co-warning{padding:9px 12px;border-radius:6px;background:#eff5ff;color:#23467c;margin:15px 0 12px}#co-warning[data-state="stale"]{background:#fff2dc;color:#814200}
    #co-review dl{margin:0 0 12px;display:grid;grid-template-columns:80px minmax(0,1fr);align-items:baseline}#co-review dt{font-weight:bold;font-size:13px;color:#4d6077}#co-review dd{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;padding:6px 0}
    #co-review #co-current{color:#146751}#co-review #co-own{color:#224ca2}#co-review small{display:block;overflow-wrap:anywhere}
    #co-review button{border:1px solid #b3c5dc;background:#fff;font:600 13px/22px sans-serif;color:#1a4786;padding:5px 11px;border-radius:6px;cursor:pointer}#co-review button:disabled{opacity:.5;cursor:default}
    #co-review .choices{margin:12px 0 18px}#co-review label{font-weight:bold;border-top:1px solid #d9e2ee;display:block;padding-top:16px}
    #co-review textarea{box-sizing:border-box;display:block;width:100%;margin:6px 0 10px;resize:vertical;font:15px/1.5 sans-serif;border:1px solid #b3c5dc;color:#162441;border-radius:6px;padding:8px}
    #co-review #co-merge,#co-review #co-refresh{background:#164fa8;color:#fff;border-color:#164fa8}`;
  document.body.append(pane);
  const manual=byId('co-manual') as HTMLTextAreaElement;
  manual.addEventListener('input',()=>live.manual(manual.value));
  for(const e of ['keydown','keyup','paste','cut','copy','pointerdown'])pane.addEventListener(e,v=>v.stopPropagation());
  for(const name of ['keep','mine','merge','refresh'])byId('co-'+name).onclick=()=>live.choose(name);
  const share=document.createElement('section');
  const owner=mode==='start'||mode==='workspace',guest=mode==='share';
  share.id='co-link';share.hidden=true;
  share.innerHTML=`<strong>편집 링크</strong>
  <p>이 링크를 가진 사람은 누구나 이 공동 문서와 변경 이력을 확인하고 편집할 수 있습니다. 함께 작업할 사람에게만 보내세요.</p>
  <input aria-label="공동편집 주소" readonly>
  <p id="co-expiry"></p><button id="co-recopy">링크 복사</button><button id="co-rotate">새 링크 발급</button><button id="co-close" hidden>공유 종료</button><button id="co-hide">닫기</button><span role="status"></span>`;
  document.body.append(share);
  const draft=document.createElement('dialog');draft.id='co-start';
  draft.setAttribute('aria-labelledby','co-title');
  draft.innerHTML=`<h2 id="co-title">링크로 공동편집 시작</h2>
  <p>저장하지 않은 변경을 포함한 현재 편집본을 공동 작업 공간에 복사합니다. 컴퓨터의 원본 파일은 그대로 유지됩니다.</p>
  <p>링크를 받으면 로그인 없이 문서와 변경 이력을 보고 편집할 수 있습니다. 신뢰하는 사람에게만 공유하세요.</p>
  <p>본문과 표 셀에서 글을 쓰고 문단을 나눌 수 있습니다. 그림·글상자와 중첩 표도 편집할 수 있습니다. 필드와 보호된 영역은 유지합니다. 실행 취소는 참여 후 내가 입력한 내용에 적용됩니다.</p>
  <form method="dialog"><button value="back" autofocus>취소</button><button value="yes" id="co-confirm">사본으로 시작</button></form>`;
  document.body.append(draft);
  css.textContent+=`#co-bar{box-sizing:border-box;max-width:94vw;border-radius:8px;background:#fff;gap:8px;padding:4px 8px;box-shadow:0 1px 3px #0e365012}
   #co-bar button{height:26px;border-radius:5px;font-weight:600;font-size:12px;background:#184ba9}
   #co-bar button:disabled{opacity:.65;cursor:default}
   #co-link,#co-start[open]{box-sizing:border-box;background:#fff;color:#192e4d;box-shadow:0 12px 38px #12365926;border:1px solid #c9d6ed;padding:20px 22px;border-radius:12px;font:14px/1.65 sans-serif;width:min(420px,95vw)}
   #co-link{position:fixed;right:12px;top:50px;z-index:62}#co-link[hidden]{display:none}#co-link strong{font-size:18px}
   #co-link input{box-sizing:border-box;width:100%;border:1px solid #c6d6ef;background:#f7faff;padding:9px;border-radius:6px;font-size:13px;margin-bottom:14px}
   #co-link button,#co-start button{font:600 13px/24px sans-serif;cursor:pointer;padding:5px 14px;border-radius:6px;background:#fff;color:#254272;border:1px solid #bdcce5;margin-right:8px}
   #co-link #co-recopy,#co-start #co-confirm{background:#194fa6;color:#fff;border-color:#194fa6}#co-link span{color:#135a43}
   #co-start h2{font-size:20px;letter-spacing:-.3px}#co-start form{display:flex;justify-content:flex-end;padding-top:8px}#co-start::backdrop{background:#132d5340}
   @media(max-width:970px){#co-bar strong,#co-revision,#co-user{display:none}#co-bar{font-size:12px;gap:5px}#co-list span{width:17px;height:17px}}
   @media(max-width:670px){#co-list,#co-status{display:none}}`;
  css.textContent+=`#co-link{width:min(472px,95vw);max-height:calc(100dvh - 76px);overflow:auto}
    #co-link button{padding:5px 12px;margin:0 6px 6px 0}
    #co-link span{display:block}#co-link #co-close{color:#a32a20}`;
  const box=share.querySelector('input')!,linkButton=byId('co-copy');
  let original:Uint8Array|undefined,sourceDigest='',link='',connecting=false;
  let prepared:Promise<void>=Promise.resolve();
  const toHex=(b:ArrayBuffer)=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
  const hash=async(b:Uint8Array)=>toHex(await crypto.subtle.digest('SHA-256',new Uint8Array(b)));
  const headers=()=>({'Authorization':'Bearer '+credential,'X-Onedit-Room':'1'});
  const msg=(s:string)=>{byId('co-status').textContent=s};
  const warn=(e:unknown)=>{
    const reason=e instanceof Error?e.message:String(e);
    const detail:Record<string,string>={
      OPEN_UNSUPPORTED_CONTENT:'이 파일에 아직 공동편집을 지원하지 않는 요소가 있습니다. 원본은 그대로 유지됩니다.',
      OPEN_INVALID_IMAGE:'그림 또는 미리보기 데이터를 읽을 수 없습니다.', OPEN_INVALID_XML:'본문 또는 그림 참조를 안전하게 확인하지 못해 공동편집을 시작하지 않았습니다.',
      OPEN_RESOURCE_LIMIT:'공동편집에서 처리할 수 있는 문서 또는 그림 크기를 넘습니다. 원본 파일은 변경되지 않았습니다.',
      OPEN_IMAGE_PIXEL_LIMIT:'내장 그림 한 장의 크기가 공동편집 처리 한도를 넘습니다.',
      OPEN_IMAGE_TOTAL_LIMIT:'내장 그림 전체의 크기가 공동편집 처리 한도를 넘습니다.',
      OPEN_CORRUPT_CONTAINER:'문서 압축을 풀 수 없습니다. 파일을 다시 내려받아 확인해 주세요.',
      OPEN_FORMAT_MISMATCH:'공동편집에는 HWPX 파일을 사용해 주세요.',
      OPEN_CHECK_FAILED:'이 문서의 내용과 배치를 확인하지 못해 공동편집을 시작하지 않았습니다.',
      STALE_LINK:'최신 문서가 반영된 후 다시 공유하세요.',
      EXPIRED:'공유가 끝났습니다. 이 링크로는 참여할 수 없습니다.',
      CAPACITY:'현재 서버에서 새 공동 문서를 열 자리가 없습니다. 작업 중인 문서는 그대로 유지됩니다.',
      STALE_SAVE:'아직 동기화 중이거나 문서가 변경됐습니다. 모두 반영된 뒤 다시 시도해 주세요.',
      EMPTY:'공동편집이 아직 시작되지 않았습니다.', ALREADY_OPEN:'이 주소에 이미 공동 문서가 있습니다. 현재 문서의 변경을 저장해 주세요.',
      LIMIT:'공동편집 참여 인원이 가득 찼습니다.',DENIED:'공동편집 링크가 유효하지 않습니다.',
      DUPLICATE_WINDOW:'같은 참여자가 이미 편집 중입니다. 먼저 연 창을 확인하세요.',
      ROUNDTRIP_DRIFT:'저장 전후의 구조가 달라 공동편집을 시작하지 않았습니다.',
      NO_SAFE_TARGET:'함께 편집할 수 있는 일반 문단이나 셀이 없습니다.',
      READ_ONLY:'읽기 전용 문서입니다. 원본을 그대로 열어 두고 공동편집은 시작하지 않았습니다.',
      SAVE_CHECK:'저장 사본에서 내용과 서식을 보존할 수 있는지 확인하지 못해 공유하지 않았습니다.',
      LOCAL_CHANGED:'문서가 바뀌어 공유를 멈췄습니다. 현재 편집본을 확인한 후 다시 시작하세요.',
    };
    const view=editor.adapter.scope!=='edit';
    help.hidden=false;help.textContent=(detail[reason]??'이 문서에 연결하지 못했습니다. 주소와 연결 상태를 확인하세요.')+(owner&&live.isSource()&&!view&&!editor.liveText?' 지금 연 문서에서 계속 작업할 수 있습니다.':'');
    msg(owner&&live.isSource()?(view?'읽기 전용':'개인 편집 중'):'참여 대기');join.disabled=false;
  };
  function setLink(key:string){
    if(!/^[a-f0-9]{36}$/.test(key))throw Error('DENIED');
    link=pageUrl()+'#share='+key;box.value=link;
    linkButton.hidden=!editor.liveText;
  }
  async function copyLink(){
    share.hidden=false;const out=share.querySelector('span')!;
    try{await navigator.clipboard.writeText(link);out.textContent='복사했습니다.'}
    catch{box.select();out.textContent='주소를 복사하세요.'}
  }
  live.onInvitation=setLink;
  const replaceInvitation=async(restart:boolean)=>{
    if(!confirm(restart?'같은 문서를 새 링크로 다시 공유할까요? 이전 링크는 계속 사용할 수 없습니다.':
      '새 링크를 발급하면 이전 링크가 만료되고 참여자의 연결이 끊어집니다. 기존 편집 내용은 유지됩니다. 새로 발급할까요?'))return;
    const out=share.querySelector('span')!;
    try{
      await live.renewSharing();
      share.hidden=false;box.select();out.textContent='새 링크를 발급했습니다. 링크 복사를 눌러 공유하세요.';
    }catch{
      if(restart)warn(Error('STALE_LINK'));
      else out.textContent='변경이 반영된 뒤 다시 시도하세요.';
    }
  };
  byId('co-rotate').onclick=()=>void replaceInvitation(false);
  byId('co-resume-link').onclick=()=>void replaceInvitation(true);
  linkButton.onclick=copyLink;byId('co-recopy').onclick=copyLink;
  byId('co-hide').onclick=()=>{share.hidden=true;input.focus({preventScroll:true})};
  files.onRoomOpen=(id,bytes)=>{
    if(editor.liveText)return;
    const {revision}=editor.adapter;
    original=bytes;join.disabled=true;sourceDigest='';help.hidden=true;
    prepared=hash(bytes).then(digest=>{
      if(editor.adapter.documentId!==id||original!==bytes)return;
      live.bind(id,digest,revision);sourceDigest=digest;
      if(!connecting){join.disabled=!/\.hwpx$/i.test(files.filename);msg(join.disabled?'HWPX 파일이 필요합니다':editor.adapter.scope==='edit'?'공유 전':'읽기 전용')}
    });
  };
  const ready=(key:string)=>{
    if(editor.adapter.scope!=='edit')throw Error('READ_ONLY');
    if((!owner&&files.dirty)||!live.isPristine()||!sourceDigest||!(/^[a-f0-9]{36}$/.test(key)))throw Error('LOCAL_CHANGED');
    original=undefined;live.enter(key);
  };
  async function joinExisting(){
    if(connecting||editor.liveText||files.dirty||held())return;
    connecting=true;join.disabled=true;help.hidden=true;msg('공동 문서 확인 중');
    try{
      // Each profile has a different anonymous member key, even for a common
      // invitation URL. The shared address never contains a participant ticket.
      const idKey=baseKey+'/profile/'+await hash(new TextEncoder().encode(credential));
      let member=localStorage.getItem(idKey);
      if(!member){member=toHex(crypto.getRandomValues(new Uint8Array(24)).buffer);localStorage.setItem(idKey,member)}
      const originId=editor.adapter.documentId;
      const res=await fetch(channel('/shared/document'),{method:'POST',cache:'no-store',redirect:'error',headers:{...headers(),'X-Member':member}});
      if(!res.ok)throw Error(await res.text());
      const b=new Uint8Array(await res.arrayBuffer());
      const digest=await hash(b);
      if(digest!==res.headers.get('X-Sha')||editor.adapter.documentId!==originId||files.dirty||held())throw Error('LOCAL_CHANGED');
      const filename=decodeURIComponent(res.headers.get('X-Name')!);
      if(!await files.openShared(new File([b],filename),owner))throw Error('LOCAL_CHANGED');
      await prepared;
      if(sourceDigest!==digest)throw Error('LOCAL_CHANGED');
      if(owner&&res.headers.has('X-Link'))setLink(res.headers.get('X-Link')!);
      ready(res.headers.get('X-Ticket')!);
    }catch(e){warn(e)}finally{connecting=false}
  }
  if(hostRoom){
    css.textContent+='label:has(>#open),body:not([data-live-host-save]) #save,#save-as,#new,#workspace-save-state{display:none!important}#co-bar #co-join,#co-bar #co-user,#co-bar #co-enter{display:none}#co-bar{pointer-events:none;top:auto;bottom:34px}#co-bar button{pointer-events:auto}';
    mountAdmission(async(proof,origin,sessionId,edit)=>{
      if(!/^[a-f0-9]{36}\.[a-f0-9]{36}$/.test(proof)||location.hash||location.search)throw Error('DENIED');
      [memberPath,credential]=proof.split('.');
      const end=Date.now()+9000;
      const wait=async()=>{if(Date.now()>=end||live.terminal)throw Error('OFFLINE');await new Promise(r=>setTimeout(r,30))};
      connecting=true;
      try{
        const res=await fetch(channel('/shared/redeem'),{method:'POST',cache:'no-store',redirect:'error',
          headers:{...headers(),'Content-Type':'application/json'},body:JSON.stringify({origin,sessionId}),signal:AbortSignal.timeout(8000)});
        if(!res.ok)throw Error('DENIED');
        const b=new Uint8Array(await res.arrayBuffer()),digest=await hash(b),role=res.headers.get('X-Role');
        if(digest!==res.headers.get('X-Sha')||!res.headers.get('X-Document')||
          (role!=='editor'&&role!=='viewer')||edit!==(role==='editor'))throw Error('DENIED');
        while(!document.querySelector('#pages .page')||document.documentElement.dataset.workspaceStartup||held())await wait();
        live.hostDocument=res.headers.get('X-Document')!;live.hostRole=role;
        if(!await files.openAdmittedRoom(new File([b],decodeURIComponent(res.headers.get('X-Name')!))))throw Error('LOCAL_CHANGED');
        await prepared;
        if(sourceDigest!==digest)throw Error('LOCAL_CHANGED');
        ready(res.headers.get('X-Ticket')!);
        while(live.hostState().status!=='online'){if(live.hostState().status==='error')throw Error('DENIED');await wait()}
        document.body.inert=false;live.showRecovery();
        return live;
      }catch(e){live.disconnectHost();throw e}finally{connecting=false}
    });
  }
  window.addEventListener('offline',()=>live.offlineNow());
  window.addEventListener('online',()=>live.resume());
  window.addEventListener('beforeunload',e=>live.protectInput(e));
  document.addEventListener('visibilitychange',()=>document.hidden?live.suspend():live.resume());
  document.addEventListener('freeze',()=>live.suspend());
  document.addEventListener('resume',()=>live.resume());
  window.addEventListener('focus',()=>live.resume());
  const identity=document.createElement('dialog');
  identity.id='co-alias';
  identity.innerHTML='<form method="dialog"><label for="co-label">내 표시 이름</label><input id="co-label" maxlength="14" autocomplete="off" placeholder="이 창에서 쓸 이름" autofocus><p>한글·영문·숫자 등 14자까지 입력할 수 있습니다. 이름은 문서에 저장되지 않습니다.</p><footer><button value="back" type="button">취소</button><button value="ok">적용</button></footer></form>';
  css.textContent+=`#co-bar #co-user{max-width:142px;text-overflow:ellipsis;overflow:hidden;background:#f3f7fb;color:#254b77;padding:0 8px;border:none}
  #co-alias{border:1px solid #cfdaec;border-radius:12px;padding:22px;width:min(330px,80vw);color:#1c3354;font:14px/1.6 system-ui,sans-serif}
  #co-alias::backdrop{background:#15243f5c}#co-alias label{font-size:17px;font-weight:700}
  #co-alias p{font-size:13px;color:#506786}#co-alias input{display:block;width:100%;box-sizing:border-box;padding:8px 10px;margin-top:12px;border:1px solid #becde0;border-radius:5px;font:inherit}
  #co-alias footer{display:flex;justify-content:flex-end;gap:8px}
  #co-alias button{background:white;border:1px solid #b8cce4;padding:6px 14px;border-radius:6px;cursor:pointer;color:inherit;font:inherit}
  #co-alias button[value=ok]{background:#164FA8;color:#fff}
  @media print {#co-bar,#co-peers,#co-help,#co-link,#co-review,#co-library,#co-start,#co-alias{display:none!important}}
  @media(max-width:800px){#co-bar #co-list{display:none}}
  #co-peers span:after{white-space:nowrap;animation:peer-label 3.2s forwards}
  @keyframes peer-label{0%,65%{opacity:1}100%{opacity:.18}}`;
  document.body.append(identity);
  const alias=identity.querySelector('input')!;
  byId('co-user').onclick=()=>{alias.setCustomValidity('');alias.value=sessionStorage.getItem(sessionKey()+'/alias')||'';identity.showModal();alias.select()};
  identity.querySelector('button')!.onclick=()=>identity.close();
  alias.oninput=()=>alias.setCustomValidity(/^[\p{L}\p{N} ._-]{0,14}$/u.test(alias.value)?'':'이름에는 문자와 숫자, 공백, 마침표, 밑줄, 붙임표를 쓸 수 있습니다.');
  identity.onsubmit=()=>live.rename(alias.value.trim());
  const launcher=hostRoom?null:sessionStorage.getItem(baseKey+'/launcher');
  if(owner&&launcher?.startsWith('workspace=')){
    byId('co-new').hidden=mode==='workspace';
    const panel=document.createElement('dialog');panel.id='co-library';
    panel.innerHTML='<h2>내 공동 문서</h2><p>이 작업 공간에서 공유한 문서입니다. 새 창에서 열립니다.</p><div></div><form method="dialog"><button autofocus>닫기</button></form>';
    css.textContent+=`#co-library {font:14px/1.6 system-ui,sans-serif;color:#1b355c;width:min(520px,86vw);max-height:68vh;border:1px solid #b9cee9;border-radius:12px;padding:22px 26px}
      #co-library h2{margin:0;font-size:19px} #co-library::backdrop{background:#142a4340}
      #co-library button{background:white;border:1px solid #c8d8ee;border-radius:6px;padding:9px 14px;color:#124896;cursor:pointer;font:inherit}
      #co-library div button{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;text-align:left;overflow-wrap:anywhere;margin:8px auto}
      #co-library button:hover{background:#eff5ff} #co-library small{flex-shrink:0;color:#526885}
      #co-library form{display:flex;justify-content:flex-end;margin-top:16px} #co-bar #co-new,#co-bar #co-rooms{background:white;color:#17498e;border:1px solid #aec4e5}
      #co-bar{max-width:calc(100vw - 310px);top:2px;gap:6px;flex-wrap:nowrap;border:none;box-shadow:none;border-radius:0;font:12px/18px system-ui,sans-serif}
      #co-bar>*{white-space:nowrap} #co-status{overflow:hidden;text-overflow:ellipsis}
      #co-link #co-close{color:#993121}
      @media(max-width:1150px){#co-user,#co-revision,#co-bar strong{display:none} #co-bar #co-list span{width:18px;height:18px}}
      @media(max-width:1070px){#co-list,#co-new{display:none}#co-bar{max-width:68vw}#co-near{display:none}}
      @media(max-width:780px){#co-bar{overflow-x:auto;right:4px;max-width:68vw;gap:3px;padding:3px}#co-bar button{font-size:11px;padding-inline:5px}}
    `;
    document.body.appendChild(panel);
    const library=byId('co-rooms');library.hidden=false;
    library.onclick=async()=>{
      const list=panel.querySelector('div')!;
      list.textContent='목록을 불러오는 중입니다.';panel.showModal();
      try{
        const r=await fetch('/workspace/rooms',{method:'POST',redirect:'error',cache:'no-store',
          headers:{'X-Onedit-Room':'1','Authorization':'Bearer '+launcher.slice(10)}});
        if(!r.ok)throw Error('DENIED');
        const rows=await r.json();
        list.replaceChildren();
        if(!rows.length)list.textContent='아직 공유한 문서가 없습니다.';
        for(const row of rows){
          if(![row.id,row.owner].every(s=>typeof s==='string'&&/^[a-f0-9]{36}$/.test(s)))throw Error('DENIED');
          const btn=document.createElement('button'),meta=document.createElement('small');
          btn.textContent=row.name;
          meta.textContent=row.id===memberPath?'현재 문서':row.closed?'공유 종료':'공유 중';
          btn.append(meta);btn.disabled=row.id===memberPath;
          btn.onclick=()=>window.open('/?room='+row.id+'#start='+row.owner,'_blank','noopener,noreferrer');
          list.append(btn);
        }
      }catch{list.textContent='문서 목록을 확인하지 못했습니다.'}
    };
    byId('co-new').onclick=()=>window.open('/#'+launcher,'_blank','noopener,noreferrer');
  }
  let ending=false;
  const returnToLocal=async(close:boolean)=>{
    if(ending||!owner||hostRoom)return;
    if(!confirm('공유를 종료하고 현재 내용으로 일반 편집을 계속할까요? 참여자의 연결이 끊기며 실행 취소 기록은 새로 시작됩니다. 기기에 저장하려면 별도로 저장하세요.'))return;
    ending=true;
    try{
      if(live.hasParkedInput){
        if(!confirm("공동 문서에 반영되지 않은 충돌 입력이 있습니다. 별도 텍스트로 내려받고 일반 편집을 계속할까요?"))return;
        live.downloadUnsent();
      }
      if(close)await live.endSharing();
      live.leaveShared();
      // Keep the loaded document, file identity, selection and local save
      // baseline. Only the collaborative model and its channels are retired.
      sessionStorage.removeItem(sessionKey()+'/active');
      if(launcher?.startsWith('workspace=')){
        memberPath='';mode='workspace';credential=launcher.slice(10);
        history.replaceState(null,'',pageUrl());
        sessionStorage.setItem(sessionKey(),launcher);
      }
      live=new LiveBridge(editor,files,input,'',held);
      live.onInvitation=setLink;
      byId('co-versions').remove();
      live.mountHistory(document.createElement('style'));
      link=sourceDigest=box.value='';share.hidden=help.hidden=true;
      byId('co-peers').replaceChildren();byId('co-list').replaceChildren();
      delete byId('co-list').dataset.actors;
      byId('co-directory').querySelector('section')!.replaceChildren();
      delete byId('co-directory').querySelector('section')!.dataset.key;
      byId('co-directory').querySelector('output')!.textContent='';
      for(const id of ['user','people','private','history','near','resume-link','copy','enter','attachment','new','retry','peers'])byId('co-'+id).hidden=true;
      byId('co-revision').textContent='';
      join.hidden=mode!=='workspace';join.disabled=false;
      msg('일반 편집');files.ui.change(true);input.focus({preventScroll:true});
    }catch{
      help.hidden=false;help.textContent='일반 편집으로 전환하지 않았습니다. 미반영 입력과 백업을 확인하고 동기화가 끝난 뒤 다시 시도하세요.';
    }finally{ending=false}
  };
  byId('co-close').onclick=()=>void returnToLocal(true);
  byId('co-private').onclick=()=>void returnToLocal(false);
  async function publishCopy(){
    if(connecting||editor.liveText||held())return;
    if(editor.adapter.scope!=='edit')return warn(Error('READ_ONLY'));
    connecting=true;join.disabled=true;help.hidden=true;msg('현재 편집본 검사 중');
    try{
      const version=captureDocumentVersion(editor.adapter);
      const previous=original,filename=files.filename,dirty=files.dirty;
      if(!/\.hwpx$/i.test(filename))throw Error('OPEN_FORMAT_MISMATCH');
      const current=()=>version.current(editor.adapter)&&original===previous&&filename===files.filename&&
        editor.adapter.scope==='edit'&&!held()&&files.dirty===dirty&&!editor.liveText;
      await prepared;
      if(!current())throw Error('LOCAL_CHANGED');
      const useBase=!dirty&&!!previous&&live.isPristine();
      // Verify the original container too. A local edit must not remove an
      // unsupported package entry merely by being reserialized for sharing.
      if(previous&&live.isSource()&&!useBase){
        try{largeDesktopHwpx(editor.adapter.doc,previous,true).free()}
        catch{throw Error('OPEN_UNSUPPORTED_CONTENT')}
      }
      let snapshot:Awaited<ReturnType<typeof exportDocumentHwpx>>;
      try{snapshot=await exportDocumentHwpx(editor.adapter,current)}
      catch{throw Error(current()?'SAVE_CHECK':'LOCAL_CHANGED')}
      const bytes=useBase?previous!:snapshot.bytes;
      const digest=await hash(bytes);
      if(!current())throw Error('LOCAL_CHANGED');
      let key=credential,path=memberPath;
      if(mode==='workspace'){
        const r=await fetch('/workspace/new',{method:'POST',cache:'no-store',redirect:'error',headers:headers()});
        if(!r.ok)throw Error(await r.text());
        const {id,owner}=await r.json();
        if(![id,owner].every(k=>typeof k==='string'&&/^[0-9a-f]{36}$/.test(k)))throw Error('DENIED');
        path=id;key=owner;
      }
      if(!current())throw Error('LOCAL_CHANGED');
      const res=await fetch((path?'/r/'+path:'')+'/shared/start',{method:'POST',cache:'no-store',redirect:'error',
        headers:{'Authorization':'Bearer '+key,'X-Onedit-Room':'1','X-Name':encodeURIComponent(filename),
          'Content-Type':'application/octet-stream','X-Sha':digest},body:new Uint8Array(bytes)});
      const text=await res.text();
      if(!res.ok)throw Error(text);
      if(!current())throw Error('LOCAL_CHANGED');
      if(mode==='workspace'){
        memberPath=path;credential=key;mode='start';
        history.replaceState(null,'',pageUrl());
        sessionStorage.setItem(sessionKey(),'start='+credential);
        byId('co-new').hidden=false;
      }
      live.bind(version.documentId,digest,version.revision);sourceDigest=digest;
      setLink(text);ready(credential);
    }catch(e){warn(e)}finally{connecting=false}
  }
  draft.onclose=()=>{if(draft.returnValue==='yes')void publishCopy()};
  join.textContent=owner?'공동편집 시작':guest?'참여하기':'참여';
  join.disabled=!guest&&!owner;msg(owner?'공유 전':guest?'공동 문서 초대':'파일 열기');
  join.onclick=()=>{
    if(join.disabled||held())return;
    if(owner&&editor.adapter.scope!=='edit')return warn(Error('READ_ONLY'));
    if(!owner&&files.dirty)return warn(Error('LOCAL_CHANGED'));
    if(guest)void joinExisting();
    else if(owner){draft.returnValue='back';draft.showModal()}
    else ready(credential);
  };
  const resume=byId('co-enter');
  if(mode==='start'){resume.hidden=false;resume.onclick=()=>void joinExisting();if(memberPath)join.hidden=true}
  const previous=!hostRoom&&sessionStorage.getItem(sessionKey()+'/active')===launch;
  if((previous&&(guest||mode==='start'))||(memberPath&&mode==='start')){
    const whenReady=()=>{
      if(!document.querySelector('#pages .page')||document.documentElement.dataset.workspaceStartup||held()){
        setTimeout(whenReady,120);return;
      }
      void joinExisting();
    };
    setTimeout(whenReady,160);
  }
  // Commit the OS preedit through native focus change, never synthesize text.
  window.addEventListener('pointerdown',e=>{
    if(editor.liveText&&e.isTrusted&&e.button===0&&live.composing&&e.target instanceof Element&&e.target.closest('#pages,#co-review'))input.blur();
  },true);
  // Some IBus paths deliver Process/Control before cancelling preedit and
  // forwarding the shortcut. End that native composition before dispatch so
  // paste and Undo see the last Hangul syllable exactly once.
  let echo='';
  const endEcho=()=>{echo=''};
  for(const event of ['pointerdown','keyup','compositionstart','paste'])window.addEventListener(event,endEcho,true);
  window.addEventListener('keydown',e=>{
    endEcho();
    if(!editor.liveText||!e.isTrusted||e.target!==input||!live.composing||e.repeat||
      e.keyCode!==229||!e.ctrlKey||!/^Control(Left|Right)$/.test(e.code))return;
    const committed=(event:CompositionEvent)=>{if(event.isTrusted)echo=event.data};
    input.addEventListener('compositionend',committed,true);
    try{input.blur()}finally{input.removeEventListener('compositionend',committed,true)}
    input.focus({preventScroll:true});
  },true);
  // IBus may echo a native blur commit as a separate insertText before
  // forwarding the same modifier. Consume only that immediate, exact echo.
  const onEcho=(event:Event)=>{
    if(!echo||event.target!==input)return;
    const e=event as InputEvent;
    const matches=e.isTrusted&&!e.isComposing&&e.inputType==='insertText'&&e.data===echo;
    if(!matches){endEcho();return}
    if(e.type==='beforeinput'&&!e.cancelable)return;
    e.preventDefault();e.stopImmediatePropagation();endEcho();
    if(e.type==='input')input.value='';
  };
  window.addEventListener('beforeinput',onEcho,true);
  window.addEventListener('input',onEcho,true);
  // Ctrl+V, the context menu and the toolbar all use the standard clipboard
  // planner. Let it decide on Markdown, HTML, fragments and explicit text.
  window.addEventListener('paste',e=>{
    if(!editor.liveText||e.target!==input)return;
    if(live.composing)input.blur();
    if(live.composing||held()){e.preventDefault();e.stopImmediatePropagation();return}
    live.split();
    input.focus({preventScroll:true});
  },true);
  byId('co-retry').onclick=()=>live.connect(true);
  // Read only. Tests send all edits through pointer/key/IME UI events.
  if(!hostRoom)Object.defineProperty(window,'liveCheck',{value:Object.freeze({state:()=>live.audit(),rect:(key:string,i:number)=>live.point(key,i)})});
  document.addEventListener('pointerdown',()=>live.split(),true);
  document.addEventListener('keydown',e=>{if(!e.isComposing&&e.keyCode!==229&&(e.ctrlKey||e.metaKey||/^(Arrow|Home|End|Backspace|Delete|Tab|Enter)/.test(e.key)))live.split()},true);
  css.textContent+=`
    #co-directory{position:fixed;inset:auto 10px 72px auto;margin:0;width:min(300px,92vw);box-sizing:border-box;
      padding:12px;max-height:60dvh;overflow:auto;color:#14325c;background:white;
      border:1px solid #bdd0e7;border-radius:10px;box-shadow:0 6px 20px #16355020;font:13px/1.6 system-ui}
    #co-directory section{margin:8px 0}#co-directory section div{display:flex;gap:6px;margin:4px 0}
    #co-directory button{padding:6px;background:#eef4ff;color:#174392;cursor:pointer;border:none;border-radius:4px;font:inherit}
    #co-directory button:first-child{flex:1;overflow-wrap:anywhere;text-align:left}#co-directory button:disabled{opacity:.6}
    #co-directory output{display:block;border-top:1px solid #dbe4f4;padding-top:6px;overflow-wrap:anywhere}
    #co-bar #co-stop-follow{background:#78420e}#co-bar #co-people{padding:2px 6px}
    #co-recover{box-sizing:border-box;width:min(440px,95vw);max-height:90dvh;padding:20px;border:1px solid #c9d6ed;
      color:#1c3354;background:white;border-radius:12px;font:14px/1.55 system-ui,sans-serif;box-shadow:0 12px 36px #12365920}
    #co-recover::backdrop{background:#132d5340}
    #co-recover h2{font-size:18px;margin:0}#co-recover pre{white-space:pre-wrap;overflow-wrap:anywhere;
      background:#f3f7fb;padding:10px;max-height:32dvh;overflow:auto;font:inherit;border-radius:6px}
    #co-recover section label{display:flex;gap:6px;overflow-wrap:anywhere;padding:4px}#co-recover footer{display:flex;position:static;flex-wrap:wrap;gap:6px;justify-content:flex-end;height:auto;background:none;border:none;padding:0}
    #co-recover button{font:inherit;background:#fff;border:1px solid #bacbe5;color:#21477a;padding:6px 9px;border-radius:6px}
    #co-recover #co-restore{background:#194fa6;color:white}#co-recover button:disabled{opacity:.55}
    #co-bar[data-mode=wait] #co-status{color:#834308}
    #co-bar.co-attention #co-status{display:block;order:-1;flex:none;font-weight:600}
    #co-bar.co-attention{border:1px solid #edce92;background:#fff9ef}
    #co-bar.co-attention #co-unsent{order:-1}
    #co-bar #co-near{max-width:21vw;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
    #co-peers span:after{top:var(--dy);bottom:auto;left:var(--dx);max-width:144px;overflow:hidden;text-overflow:ellipsis;
      border-radius:4px;font:600 11px/17px system-ui,sans-serif;padding:0 5px;white-space:nowrap}
    @media(max-width:780px){
      #co-bar.co-attention{top:auto;bottom:34px;right:6px;max-width:calc(100vw - 12px);flex-wrap:wrap;
        gap:4px 6px;justify-content:flex-end;overflow:visible}
      #co-bar.co-attention #co-status{order:-2;font-size:11px;white-space:normal;max-width:100%;line-height:15px;overflow-wrap:anywhere}
      #co-bar.co-attention button{flex:none;white-space:nowrap}
      #co-bar.co-attention #co-unsent{font-size:11px;padding:0 5px}
      #co-bar.co-attention #co-retry{order:-1;font-size:11px;padding:0 5px}
      #co-bar[data-mode=live]:not(.co-attention):before{content:"";width:7px;height:7px;border-radius:50%;background:#087651}
    }
    @media(prefers-reduced-motion:reduce){#co-peers span:after{animation:none}}
  `;
  let timer=window.setInterval(()=>live.tick(),90);
  window.addEventListener('pagehide',e=>{clearInterval(timer);timer=0;if(e.persisted)live.cachePage();else live.suspend()});
  window.addEventListener('pageshow',()=>{
    if(!timer)timer=window.setInterval(()=>live.tick(),90);
    live.resume();
  });
}


