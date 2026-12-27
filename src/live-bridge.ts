import {extendConfirmed} from './live-journal.js';
import {LiveIdle} from './live-idle.js';
import {diagnostics} from './editor-diagnostics.js';
import {exactMemo} from './review-memo.js';
import {ReplacementInbox,displaced} from './live-replacements.js';
import {HostPublication,paintStatus,statusView} from './live-status.js';
import {baseKey,memberPath,sessionKey,channel,roomPost} from './live-connection.js';
import {RecoveryWindow,ReceiptTimer,receiptDelay,validRestoreHead,HistoryInbox,collectReceipts,acknowledged,type ReplayBatch,type Rejection} from './live-replay.js';
import {resizeHistorySelection,formatHistorySelection} from './history-selection.js';
import {projectTextSelection} from './live-selection.js';
import {smallDraft,packDrafts,readBackup,draftCount,draftText,type Draft,type PendingBackup,type Review} from './live-drafts.js';
import {largeCommand,maxCommandBytes,packBinary,unpackBinary} from './command-payload.js';
import {pendingUpgrade} from './live-host.js';
import {HostDrafts} from './live-host-drafts.js';
import {BinaryOutbox,LocalOutbox} from './live-outbox.js';
import {sameSelection} from './selection-identity.js';
import {advance,editAction,enhanced,executeEdit,requiresTransaction,projectJournal,type Frame,type Origin} from './live-edit.js';
import {inspectEntities,type EditGraph} from './edit-entities.js';
import {drawingAddress,followDrawing} from './live-objects.js';
import {refreshRuns} from './edit-fields.js';
import type {Props} from './model.js';
import type {LiveCommand} from './live-model.js';
import {historyDialog,readCheckedCopy} from './live-history.js';
import { Flow, fieldKey, cellAccess, rich, changeReceived, differences, verifyRich } from './live-flow.js';
import type { Interaction } from './interaction.js';
import type { FileLifecycle } from './file-lifecycle.js';
import {samePosition,sameTable, type Position, type Selection} from './model.js';
import {fitsTextStream,inputText,type PendingChange,type Reconcile,type SharedCommand,type SharedSession} from './command-transaction.js';
import {viewportPoint} from './integration/a-view-menu.js';
import {PeerOverlay,type Peer} from './live-presence.js';
import {Model, clientSubmission, operation, patches, value, project, must, textLength, actorPattern, boundary,
  redoGuard,type Action,type EditorAction,type Write,type Atom,type Entry, type Seed} from './live-model.js';
import {selectedBlockCells,uniqueCells} from './cell-block-scope.js';
import {RhwpAdapter} from './adapter.js';
import {siblingDocument} from './core-runtime.js';
import {applyFontEnvironment} from './font-provider.js';
import {existingHwpxLayoutProof} from './markdown-compose.js';
import {locateRange,unchangedHistory,affectedByRange,checkedWrite,type LiveRange,type LiveAnchor} from './live-range.js';
import {AIError,need,digest} from './ai-integration/contract.js';
import type { LiveState } from './ai-host-v1/wire.js';

type Prior={target:string;from:number;to:number;baseline:string};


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

export class LiveBridge implements SharedSession{
  canTravel(redo:boolean){
    return !!(this.hostRole==='editor'&&this.active&&!this.issue&&this.actor&&this.depth(redo));
  }
  private accepting=false;
  transferSource(){
    const s=this.hostState();
    need(s.status==="online" && !s.pending && !this.unsent.length && !this.held() && !this.busy && !this.composing && !this.accepting,"BUSY","공동 작업본의 연결과 동기화를 확인하세요.");
    need(!s.edition && !s.revision && !s.head,"STALE_DOCUMENT","공동 작업본이 최초 저장본에서 변경되었습니다.");
    return this.roomSource;
  }
  memoPending(){return !this.active||!!this.terminal||!!this.issue||!!this.replacing||!!this.received.length||!!this.pending.length}
  memoAuthor(){return this.aliases[this.actor]||'참여자 '+this.actor}
  memoViewer(){return this.hostRole==="viewer"||!!this.terminal}
  canPrint(){
    return this.hostRole==="editor"&&this.active&&!this.terminal&&!this.issue&&!this.unsent.length&&!this.hostState().pending;
  }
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
      const {text,proof}=locateRange(this.flow,this.model,range,this.a.doc);
      const format={character:this.a.charProps(focus)};
      const stamp=await digest(proof);
      return {range:{...range,stamp},text,format};
    }catch{throw new AIError('UNSUPPORTED_SELECTION','편집 가능한 셀을 중복 없이 선택하세요. 기본 64셀, 확장 128셀, 일괄 256셀까지 가능합니다. 셀당 실제 교체 구간은 4,000자까지입니다.','recapture')}
  }
  previewLive(range:LiveRange,before:string,after:string){
    this.assertSynced();
    const original=this.a;
    const memo=range.memoId!==undefined;
    const proof=existingHwpxLayoutProof(original,memo);
    const doc=siblingDocument(original.doc,original.exportChecked().bytes);
    try{
      const a=new RhwpAdapter(doc);
      applyFontEnvironment(a,original);
      const beforePages=a.pageCount;
      must(beforePages===original.pageCount&&existingHwpxLayoutProof(a,memo)===proof,'SOURCE_LAYOUT');
      const op=checkedWrite(doc,this.flow,this.model,range,before,after,this.actor,this.actor+'.'+(this.serial+1),this.seq,'0'.repeat(64));
      const frame=advance(doc,{model:this.model,flow:this.flow},op);
      if(op.type!=='edit')for(const k of affectedByRange(range)){
        must(frame.flow.text(doc,k)===value(frame.model.visible(k)),'PREVIEW_DRIFT');
        verifyRich(doc,frame.flow.byName.get(k)!.position,frame.model.visible(k));
      }
      must(existingHwpxLayoutProof(a,memo)===proof,'PREVIEW_LAYOUT');
      return {beforePages,afterPages:a.pageCount,overflow:false as const};
    }finally{doc.free()}
  }
  async hostRange(source:string):Promise<LiveRange>{
    this.assertSynced();
    try{
      const s=this.editor.selection;
      const m=s.kind==="text"&&s.anchor.para===s.focus.para&&(s.anchor.kind==="body"||s.focus.kind==="cell"&&s.anchor.cellPara===s.focus.cellPara)?exactMemo(this.a,s):undefined;
      if(m&&m.quote===source){
        const range={target:'@memo',memoId:m.id,first:0,last:0,start:m.start!,end:m.end!,
          revision:this.seq,generation:this.generation,edition:this.edition};
        return {...range,stamp:await digest(locateRange(this.flow,this.model,range,this.a.doc).proof)};
      }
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
      must(this.edition===range.edition&&this.generation===range.generation&&seq>=range.revision&&(!(range.memoId!==undefined||range.tableEdit||range.operations?.some(Boolean))||seq===range.revision)&&
        affectedByRange(range).every(k=>this.journal.slice(range.revision).every(op=>unchangedHistory(op,this.model,k))),'STALE_TARGET');
      const {proof}=locateRange(this.flow,this.model,range,this.a.doc);
      must(await digest(proof)===range.stamp&&this.seq===seq,'STALE_TARGET');
    }catch{throw new AIError('STALE_DOCUMENT','선택한 문단이나 문서 구조가 바뀌었습니다. 다시 선택하세요.','recapture')}
    this.assertSynced();
  }
  async hostPost(path:'preview'|'operation'|'apply',data:unknown):Promise<{status?:string,revision?:number}>{
    if(this.terminal)throw new AIError('SESSION_CLOSED','공동편집 연결이 종료되었습니다.');
    const r=await roomPost(path,this.ticket,{headers:{'Content-Type':'application/json'},
      body:JSON.stringify(data),timeout:4000});
    if(r.status===409)throw new AIError('STALE_DOCUMENT','공동 이력이 변경되었습니다.','recapture');
    if(r.status===422||r.status===400)throw new AIError('UNSUPPORTED_SELECTION','선택 영역을 확인하세요.','recapture');
    if(r.status===403||r.status===410)throw new AIError(path==='apply'?'INVALID_APPROVAL':'PERMISSION_DENIED','권한을 확인하세요.');
    if(!r.ok)throw Error('UNAVAILABLE');
    return r.json();
  }
  async acceptHostEdit(operationId:string,proposalId:string,proof:string){
    this.assertSynced();this.endTypingRun();this.accepting=true;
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
      this.idle?.activity();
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
  sampleDiagnostics(){
    if(!diagnostics)return;
    diagnostics.participants(this.active?Math.max(1,this.others.length):0);
    diagnostics.cursor(this.active&&!document.hidden&&this.overlay.mappedCount<this.peers.size);
  }
  syncDetails=false;
  idleDetails=false;
  private idle?:LiveIdle;
  private away=new Set<string>();
  get idleEnabled(){return !!this.idle}
  get idleBlocked(){return !!this.idle?.blocked}
  private protectedInput(){
    return !!(this.pending.length||this.inflight||this.staging||this.accepting||this.busy||this.composing||
      this.held()||this.review||this.offer||this.clearing||this.reject||this.replacing||this.unsent.length||
      this.restoring||this.vault?.state==='saving');
  }
  private enableIdle(){
    this.idle??=new LiveIdle({
      active:()=>this.active&&!this.terminal&&!this.issue,
      protected:()=>this.protectedInput(),
      send:type=>this.send({type,room:this.room}),
      status:()=>this.status(),
      park:()=>{
        const socket=this.socket;
        if(socket){this.disconnected(socket,4008);socket.close()}
      },
      wake:()=>this.connect()
    });
  }
  private readonly replacements=new ReplacementInbox();
  private initialHead=0;
  hostState():LiveState{
    return {...(this.idleDetails&&this.idle?{idle:this.idle.state}:{}),room:this.room,documentId:this.hostDocument,generation:this.generation,edition:this.edition,
      revision:this.seq,head:this.version,actor:this.actor,role:this.hostRole!,
      status:this.terminal??(this.issue?'error':this.idleBlocked?'reconnecting':this.active?'online':this.ever?'reconnecting':'connecting'),
      pending:this.pending.length+this.received.length+Number(this.staging||!!this.replacing||!!this.review||!!this.offer||this.needsSync),
      ...(this.syncDetails?{sync:{queued:this.pending.length-Number(!!this.inflight&&this.pending.length>0),
        awaitingAck:Number(!!this.inflight),receiving:this.received.length,
        reviewRequired:!!this.review,recoveryPending:!!this.offer,parked:this.unsent.length}}:{}),
      peers:this.others.map(actor=>({actor,name:this.aliases[actor]||actor,cursor:this.peers.has(actor)}))};
  }
  private readonly hostPublication=new HostPublication(()=>this.hostState());
  publication(event:Event){return this.hostPublication.forEvent(event)}
  private notifyHost(){
    if(this.hostRole&&this.actor)this.hostPublication.notify();
  }
  private imeFragment='';
  private suspension?:ReturnType<LiveBridge['freeze']>;
  suspendHost(reason:string){
    return this.suspension??=this.freeze(reason);
  }
  private async freeze(reason:string){
    const awaitingAck=Number(!!this.inflight&&this.pending.length>0);
    const queued=this.pending.length-awaitingAck;
    const composing=this.composing;
    const fragment=composing?this.imeFragment:'';
    if(fragment)this.unsent.push({time:Date.now(),kind:'조합 중 · 복사 전용',after:fragment});
    const parked=this.unsent.length+(this.offer?.unsent?.length??0);
    const reviewRequired=!!this.review||!!this.offer;
    const uncertain=this.staging||this.accepting||this.busy||composing&&!fragment;
    const needed=!!(parked||this.pending.length||reviewRequired||composing||uncertain);
    // stop() clears the live vault reference. Keep the exact writer until
    // its last owner-checked IndexedDB transaction has completed.
    const vault=this.vault;
    try{this.remember()}catch{vault?.unavailable()}
    this.terminal??=reason==='room-expired'?'ended':'revoked';
    this.stop(Error('공동편집 중지 · 다시 입장하세요.'));
    document.body.inert=true;
    if(reason==='viewer'||reason==='revoked')this.offerLocalBackup(fragment);
    const state=await vault?.checkpoint();
    const backup=!needed?'empty':state==='saved'&&!uncertain?'saved':'unavailable';
    return {reason,queued,awaitingAck,parked,composing,reviewRequired,backup};
  }
  disconnectHost(){
    this.upgrade?.close();this.upgrade=undefined;
    if(this.hostRole)void this.suspendHost('room-expired')
  }
  private room='';private actor='';private documentId='';private socket?:WebSocket;
  private ownerAttachment=false;
  private active=false;private ever=false;private busy=false;private offline=false;
  private seq=0;private serial=0;private issue='';
  // Checkpoint bytes still bind the active document, WS and local drafts.
  // Only the immutable room identity is used for transfer/save contracts.
  private recoveryWindow?:RecoveryWindow;
  private get roomSource(){return this.recoveryWindow?.sourceSha??this.fileSha}
  private joinedAt=0;
  private joinedSerial=0;
  private serverOffset=0;
  private attempts=0;private reconnectTimer=0;private sealed=false;
  private expires=0;
  private generation=0;
  private edition=0;private versionOffset=0;
  private replacing?:{edition:number,offset:number,serial:number,from?:number};
  private get version(){return this.versionOffset+this.seq}
  private revisionNotice='';
  private historyNotice?:()=>void;
  private versionHeaders(revision:number){
    return {'X-Session':this.room,'X-Source':this.roomSource,'X-Revision':String(revision),
      'X-Edition':String(this.edition),'X-Link-Generation':String(this.generation)};
  }
  mountHistory(css:HTMLStyleElement){
    this.historyNotice=historyDialog(()=>{
      must(this.actor==='A','DENIED');
      const revision=this.allowExport(),edition=this.edition,head=this.version,generation=this.generation;
      const valid=()=>this.active&&!this.issue&&!this.received.length&&!this.pending.length&&!this.replacing&&
        !this.composing&&!this.review&&this.documentId===this.a.documentId&&this.edition===edition&&
        this.seq===revision&&this.generation===generation;
      const headers=this.versionHeaders(revision);
      return {head,valid,request:(path,version)=>roomPost(path,this.ticket,{timeout:60000,
        headers:{...headers,'X-Head':String(head),'X-Version':String(version)}})};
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
    const res=await roomPost('renew',this.ticket,{headers:this.versionHeaders(this.allowExport())});
    if(!res.ok)throw Error('STALE_LINK');
    const info=await res.json();
    must(info.generation===version+1,'STALE_LINK');
    this.updateInvite(info);
  }
  // Before first admission, retry only the exact source we uploaded/opened.
  // Never rebind a pending ticket to another file or start a second room.
  private joiningSource?:{id:string;revision:number;sha:string};
  onAdmission?:(failure?:string)=>void;
  get joining(){return !!this.joiningSource}
  cancelJoin(){
    if(this.joiningSource&&!this.hostRole)this.stop(Error('LOCAL_CHANGED'));
  }
  private restoring?:Promise<void>;
  private connectionWanted(){
    return (this.ever||!!this.joiningSource)&&(!this.idleBlocked||!!this.idle?.waking);
  }
  private schedule(){
    if(!this.connectionWanted()||this.issue||this.socket||this.reconnectTimer||!navigator.onLine)return;
    if(!this.ever&&this.attempts>=3)return;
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
    if(!s||this.issue||!this.connectionWanted())return;
    this.disconnected(s,1006);
    s.close();
  }
  offlineNow(){this.interrupted()}
  private hostAdmitted=false;
  finishHostAdmission(){this.hostAdmitted=true}
  get admissionTimedOut(){return !this.hostAdmitted&&this.issue==='ENTER_TIMEOUT'}
  private disconnected(s:WebSocket,code:number){
    if(s!==this.socket)return;
    if(this.hostRole&&[4003,1008].includes(code)){void this.suspendHost('revoked');return}
    this.unsentInsert=undefined;
    this.socket=undefined;this.inflight='';this.offline=true;this.active=false;this.trace('offline');diagnostics?.offline();
    this.peers.clear();this.laterPeers.clear();this.others=[];this.previousCursor=undefined;
    this.probeSince=this.joiningSince=0;
    // A failed first connection consumes the admission. Reconnection is for
    // an already established session only, including after the first replay.
    if(this.hostRole&&!this.hostAdmitted)return this.stop(Error('OFFLINE'));
    if(this.idle?.waking&&code!==4009&&code!==4008){
      // A proxy denial can arrive as an abnormal close before authentication.
      // Never keep retrying a dormant grant in the background.
      this.idle.park(false,true);this.status();return;
    }
    if(this.idle&&(code===4008||code===4009)&&(this.idleBlocked||!this.protectedInput())){
      clearTimeout(this.reconnectTimer);this.reconnectTimer=0;
      this.idle.park(code===4009);this.status();return;
    }
    if(!this.issue){
      if(code===4003||code===1008)return this.stop(Error(code===4003?'공유 종료':'참여 인증 거절'));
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
    this.overlay.clear();
    if(this.active&&this.previousCursor)this.send({type:'blur',room:this.room});
    this.previousCursor=undefined;this.probeSince=0;
  }
  resume(){
    if(document.hidden)return;
    this.suspended=false;
    if(!this.connectionWanted()||this.issue)return;
    if(!this.socket){this.connect();return}
    this.previousCursor=undefined;this.nextProbe=0;this.requestPresence();
    this.watch();
  }
  private watch(){
    if(this.joiningSource&&!this.sameSource())return this.stop(Error('LOCAL_CHANGED'));
    const now=Date.now();
    if(this.joiningSince&&now-this.joiningSince>20000){
      if(this.hostRole&&!this.hostAdmitted)return this.stop(Error('ENTER_TIMEOUT'));
      this.interrupted();return;
    }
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
  leaveShared(prepare:()=>void){
    must(this.sealed&&this.actor==='A'&&!this.hostRole&&!this.held()&&
      !this.files.busy&&!this.files.saving&&!this.needsSync,'BUSY');
    this.allowExport();
    prepare();
    this.editor.history.detachSession(this);
    this.active=this.ever=false;
    this.overlay.clear();
    const socket=this.socket;this.socket=undefined;socket?.close();
    clearTimeout(this.reconnectTimer);
    this.stopFollowing();
    this.a.doc.discardSnapshot(this.firstSnapshot);
  }
  async endSharing(){
    must(!this.sealed&&this.actor==='A'&&this.active,'DENIED');
    must(!this.files.saving&&!this.files.busy&&!this.needsSync,'BUSY');
    const seq=this.allowExport();
    const r=await roomPost('close',this.ticket,{headers:this.versionHeaders(seq)});
    if(!r.ok)throw Error('STALE_SAVE');
    this.lockInvite()
  }
  private unsent:{time:number,kind:string,after:string}[]=[];
  private inflight='';private review?:Review;private reject?:Rejection;private drafts:Record<string,Draft>={};
  private fileSha='';private sourceId='';private sourceRevision=-1;private restored=0;
  private needsSync=false;private readonly item=()=>byId('co-manual') as HTMLTextAreaElement;
  bind(id:string,digest:string,revision:number){
    if(!this.ever){this.sourceId=id;this.fileSha=digest;this.sourceRevision=revision}
  }
  isPristine(){return this.isSource()&&this.a.revision===this.sourceRevision}
  isSource(){return !!this.fileSha&&this.a.documentId===this.sourceId}
  enter(t:string){
    must(!this.connectionWanted()&&!this.issue,'BUSY');
    this.joiningSource={id:this.sourceId,revision:this.sourceRevision,sha:this.fileSha};
    this.ticket=t;this.connect();
  }
  private sameSource(){
    const source=this.joiningSource;
    return !!source&&source.id===this.sourceId&&source.revision===this.sourceRevision&&
      source.sha===this.fileSha&&this.isPristine()&&this.a.scope==='edit';
  }
  private readonly attachments=new BinaryOutbox();
  private localOutbox?:LocalOutbox;
  private staging=false;
  private outbox(pending:Action[],serial:number,drafts:Record<string,Draft>){
    return JSON.stringify({v:1,room:this.room,actor:this.actor,file:this.roomSource,seq:this.seq,serial,edition:this.edition,
      pending:this.attachments.compact(pending),drafts:packDrafts(pending,drafts),review:this.review,unsent:this.unsent});
  }
  private vault?:HostDrafts;
  private offer?:PendingBackup;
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
    if(!this.pending.length||this.terminal)this.draftTail=undefined;
    if(this.hostRole){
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
    if(!this.localOutbox)return;
    try{
      // Skip synchronous storage writes on peer-only updates after this
      // window has already cleared its last acknowledged local edit.
      if(!this.pending.length&&!this.review&&!this.unsent.length){
        this.localOutbox.clear();
        this.attachments.prune([]);return;
      }
      this.localOutbox.save(this.outbox(this.pending,this.serial,this.drafts));
      this.attachments.prune(this.pending);
    }catch{this.stop(Error('DRAFT_STORAGE'));throw Error('DRAFT_STORAGE')}
  }
  private async restore(head:number,edition:number,secret?:string){
    const scope={room:this.room,actor:this.actor,file:this.roomSource,edition,head,fields:this.fields,
      embedded:!!this.hostRole,checkpoint:!!this.recoveryWindow};
    if(this.hostRole){
      if(this.hostRole!=='editor'||!secret){this.releaseDraftDb();return}
      const db=this.draftDb;this.draftDb=undefined;
      try{
        const {vault,saved}=await Promise.race([
          HostDrafts.connect(secret,()=>this.status(),db),
          new Promise<never>((_,reject)=>setTimeout(()=>reject(Error('STORAGE')),1800))
        ]);
        if(this.issue||this.terminal)return;
        if(saved)this.offer=readBackup(saved,scope);
        this.vault=vault;
      }catch{
        this.storageWarning='이 브라우저에서 임시본을 확인할 수 없습니다. 미반영 입력은 창을 닫으면 사라질 수 있습니다.';
      }
      return;
    }
    this.localOutbox=new LocalOutbox(baseKey+'/'+this.room+'/'+this.fileSha+'/'+this.actor);
    const cache=this.localOutbox.read();
    if(!cache)return;
    const r=readBackup(cache,scope);
    await this.attachments.expand(this.localOutbox.key+'/'+(r.edition??0),r.pending);
    this.pending=r.pending;this.serial=r.serial;this.review=r.review;this.drafts=r.drafts;this.unsent=r.unsent??[];
    if((r.edition??0)!==edition)this.parkDrafts();
    this.restored=this.pending.length+Number(!!this.review);this.trace('recovered',{restored:this.restored});
  }
  // The synchronized journal is authoritative. Remove only exact receipts.
  // An edit to another text flow may be concurrent, never a structural change.
  private recoveryCheck(r:PendingBackup){
    const later=this.journal.slice(r.seq);
    const receipts=new Map(later.filter(op=>op.actor===this.actor).map(op=>[op.id,op]));
    const ops=r.pending.filter(op=>{
      const done=receipts.get(op.id);
      return !done||!acknowledged(op,done);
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
        if(op.actor===this.actor)return r.pending.some(a=>acknowledged(a,op));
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
    const copies=[...r.unsent??[],...draftText(ops,r.drafts,r.review)];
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
        const d=draftText(ops.filter(a=>a.target===t),r.drafts)[0];
        label.append(check,(d?.kind??'영역')+(check.disabled?' (충돌)':'')+' · '+(d?.after||'(빈 내용)').slice(0,64));
        box.querySelector('section')!.append(label);
      }
    }else message.textContent='이 브라우저에 보관된 변경 '+ops.length+'건이 있습니다. 복구하면 공동 문서에 반영됩니다.';
    apply.onclick=()=>{
      const now=this.recoveryCheck(r);
      if(this.clearing||!now.safe||!selected.size||now.ops.length!==ops.length||[...selected].some(t=>now.blocked.has(t)))return stale();
      const accepted=ops.filter(a=>selected.has(a.target));
      const parked=draftText(ops.filter(a=>!selected.has(a.target)),r.drafts);
      close();
      this.unsent.push(...r.unsent??[],...parked);
      this.serial=r.serial;this.pending=accepted;this.drafts=r.drafts;
      this.needsSync=true;
      try{this.drain();this.status()}catch(e){this.stop(e)}
    };
    box.oncancel=e=>{e.preventDefault();defer()};
    document.body.appendChild(box);box.showModal();
  }
  private parkDrafts(){
    // Never replay an outstanding edit onto a different historical branch.
    if(diagnostics&&(this.pending.length||this.review))diagnostics.metrics.holds++;
    this.unsent.push(...draftText(this.pending,this.drafts,this.review));
    this.review=this.reject=undefined;this.inflight='';this.pending=[];this.drafts={};
    this.endTypingRun();this.show();
  }
  private pump(){
    const op=this.pending[0];
    if(!op||this.replacing||this.issue||this.inflight||!this.active||this.reject||this.socket?.readyState!==1)return;
    if(this.review&&this.review.submitting!==op.id)return;
    if(!clientSubmission(op,this.actor)){this.stop(Error('MISSING_TRANSACTION'));return}
    this.unsentInsert=undefined;
    this.inflight=op.id;this.sentAt=Date.now();
    const message={type:'submit' as const,room:this.room,action:op,edition:this.edition};
    this.socket.send(packBinary(message)??JSON.stringify(message));diagnostics?.send(op);
    if(this.syncDetails)this.notifyHost();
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
      if(diagnostics){diagnostics.metrics.holds++;diagnostics.metrics.conflicts++}
      this.trace('parked',{target:k,reason,preserved:related.length});this.endTypingRun();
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
    if(diagnostics)diagnostics.metrics.conflicts++;this.trace('collision',{reason,target:k,preserved:related.length});this.endTypingRun();
    return all.filter(o=>o.target!==k);
  }
  private show(){
    const d=byId('co-review'),r=this.review;
    if(d.hidden!==!r)d.hidden=!r;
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
  private lockedBackup?:{time:number;kind:string;after:string}[];
  private offerLocalBackup(fragment:string){
    // draft.after contains the entire document paragraph. Only take visible
    // atoms created by this author's pending writes, never a whole undo group.
    const targets=new Map<string,Set<string>>();
    for(const op of this.pending){
      if(op.type!=='write'||op.actor!==this.actor||op.hostReceipt)continue;
      const ids=targets.get(op.target)??new Set<string>();
      ids.add(op.id);targets.set(op.target,ids);
    }
    const copies:{time:number;kind:string;after:string}[]=[];
    this.lockedBackup=copies;
    for(const [target,ids] of targets){
      if(!this.model.fields.has(target))continue;
      let after='';
      for(const atom of this.model.visible(target)){
        if(ids.has(atom.id.split(':',1)[0]))after+=atom.value;
        else if(after){copies.push({time:Date.now(),kind:'내 미확정 입력',after});after=''}
      }
      if(after)copies.push({time:Date.now(),kind:'내 미확정 입력',after});
    }
    if(fragment)copies.push({time:Date.now(),kind:'조합 중',after:fragment});
    if(!copies.length)return;
    // Only a modal escapes inherited inert. Keep the document and all
    // earlier dialogs locked even while the download control has focus.
    for(const el of document.querySelectorAll<HTMLElement>('dialog:modal'))el.inert=true;
    const box=document.createElement('dialog'),button=byId('co-unsent');
    box.id='co-local-backup';
    box.setAttribute('aria-label','내 입력 백업');
    box.style.maxWidth='min(26rem, 85vw)';
    const message=document.createElement('p');
    message.textContent='편집이 중지되었습니다. 반영 여부가 확인되지 않은 내 입력만 이 기기에 저장할 수 있습니다.';
    box.append(message,button);document.body.append(box);
    box.oncancel=e=>e.preventDefault();
    box.showModal();
  }
  downloadUnsent(){
    if(this.terminal){
      if(this.lockedBackup?.length)this.downloadText(this.lockedBackup);
      return;
    }
    const waiting=this.active&&!this.lagging()?[]:draftText(this.pending,this.drafts,this.review);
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
    this.endTypingRun();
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
  private overlay=new PeerOverlay();
  private previousCursor?:Peer;
  private cursorSentAt=0;
  private cursorCorrection=0;
  private readonly receipts=new ReceiptTimer(()=>{
    try{this.drain()}catch(e){this.stop(e)}
  });
  private lastRemotePaint=-Infinity;
  private remotePaintMs=0;
  private events:Record<string,unknown>[]=[];
  readonly editor:Interaction;
  constructor(editor:Interaction,readonly files:FileLifecycle,readonly input:HTMLTextAreaElement,
    private ticket:string,private readonly held:()=>boolean){
    this.editor=editor;
    input.addEventListener('compositionupdate',e=>{if(this.hostRole)this.imeFragment=e.data},true);
    input.addEventListener('compositionend',()=>{this.imeFragment=''},true);
  }
  private trace(type:string,data:object={}){this.events.push({type,at:performance.now(),seq:this.seq,...data});if(this.events.length>500)this.events.shift()}
  get a(){return this.editor.adapter}
  get composing(){return this.a.transientEdit}
  private flow=new Flow({},{});
  private name(p:Position){return this.flow.name(p)}
  private readAll(){return this.flow.texts(this.a.doc)}
  private verifiedText(flow:Flow,k:string,atoms:Atom[]){
    must(this.a.documentId===this.documentId,'DOCUMENT_SWITCHED');
    const text=flow.text(this.a.doc,k);
    must(text===value(atoms),'MISMATCH_'+k);
    return text;
  }
  private verify(m:Model,flow=this.flow,names=Object.keys(this.fields)){
    must(this.a.documentId===this.documentId,'DOCUMENT_SWITCHED');
    for(const k of names)this.verifiedText(flow,k,m.visible(k));
  }
  private stop(e:unknown){
    this.idle?.dispose();this.idle=undefined;
    this.releaseDraftDb();
    this.upgrade?.close();this.upgrade=undefined;
    this.warming?.close();this.warming=undefined;
    this.replacements.clear();
    this.issue=e instanceof Error?e.message:String(e);this.active=false;
    clearTimeout(this.reconnectTimer);this.reconnectTimer=0;
    const socket=this.socket;this.socket=undefined;socket?.close();
    if(diagnostics)diagnostics.metrics.failures++;this.trace('halt',{reason:this.issue});this.status();
    if(this.joiningSource&&!this.hostRole){
      this.joiningSource=undefined;
      this.onAdmission?.(this.issue);
    }
  }
  private send(m:object){if(this.socket?.readyState===1)this.socket.send(JSON.stringify({edition:this.edition,...m}))}
  private refresh(){this.status();this.files.ui.change(true)}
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
    byId('co-stop-follow').toggleAttribute('hidden',true);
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
    const hidden=!this.actor||!this.active;
    if(button.hidden!==hidden)button.hidden=hidden;
    if(button.hidden){if(panel.matches(':popover-open'))panel.hidePopover();return}
    if(this.following)this.locate(this.following);
    if(!panel.matches(':popover-open'))return;
    const roster=panel.querySelector('section')!;
    const key=JSON.stringify([this.others,this.aliases,[...this.away]]);
    if(roster.dataset.key!==key){
      roster.dataset.key=key;roster.replaceChildren();
      for(const id of this.others){
        if(id===this.actor)continue;
        const row=document.createElement('div'),jump=document.createElement('button'),follow=document.createElement('button');
        row.dataset.actor=id;
        jump.textContent=(this.aliases[id]||id)+(this.away.has(id)?' · 자리 비움':'');jump.title='편집 위치로 이동';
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
    roster.querySelectorAll('button').forEach(b=>{
      const disabled=!this.canLocate(b.parentElement!.dataset.actor!);
      if(b.disabled!==disabled)b.disabled=disabled;
    });
    const p=this.editor.selection.focus,t=this.name(p);
    const current=[key,this.edition,this.seq,t,p.para,this.pending.length].join('/');
    if(this.recentKey!==current){
      this.recentKey=current;
      panel.querySelector('output')!.textContent=!t?'본문이나 셀을 선택하세요.':this.pending.length?'반영 대기 중':
        (t.startsWith('c')?'현재 셀':'현재 문단')+' 최근 글 수정 · '+this.recentText(t,this.flow.offset(t,p));
    }
  }
  // Tied to the editor's selection generation. Moving or reselecting is
  // explicit consent to edit at the new position, unlike a remote redraw.
  private interruptedSelection?:number;
  private get reselectRequired(){
    return this.interruptedSelection===this.editor.currentSelectionGeneration;
  }
  private restoreSelection(state:ReturnType<Interaction['captureEditingState']>, interrupted:boolean){
    const protect=interrupted||this.reselectRequired;
    if(interrupted){state.block=false;state.typing={};state.preferredX=undefined}
    this.editor.restoreEditingState(state);
    this.interruptedSelection=protect&&state.selection.kind==='caret'?this.editor.currentSelectionGeneration:undefined;
  }
  private checkDelete(command:LiveCommand){
    must(command.type!=='delete'||!this.reselectRequired,'다른 참여자가 선택 영역을 수정했습니다. 지울 부분을 다시 선택하세요.');
  }
  private savedStatus(editable:boolean){
    if(this.reselectRequired)return '선택 영역이 변경됨 · 지울 부분을 다시 선택하세요.';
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
    const display={
      actor:this.actor,aliases:this.aliases,others:this.others,active:this.active,issue:this.issue,idle:this.idle?.state,
      queued:this.pending.length,receiving:!!this.received.length||this.needsSync||!!this.joiningSince&&!this.offline,
      online:navigator.onLine,offline:this.offline,composing:this.composing,replacing:!!this.replacing,
      staging:this.staging,review:this.review?.reason,lag:this.lagging(),host:!!this.hostRole,
      saved:this.savedStatus(!!this.name(this.editor.selection.focus)),backup:this.savedLocally(),vault:this.vault?.state??'none',
      warning:this.storageWarning||(this.vault?.state==='unavailable'?'임시 보관에 실패했습니다. 창을 닫기 전에 미반영 입력을 백업하세요.':''),
      ownerAttachment:this.ownerAttachment,count:this.unsent.length+(this.active&&!this.lagging()?0:draftCount(this.pending,this.drafts,this.review)),
      resume:!!(this.deferred&&this.offer),wanted:this.connectionWanted(),socket:!!this.socket,joining:!!this.joiningSource,
      sealed:this.sealed,version:this.version,ever:this.ever
    };
    this.shownLag=display.lag;
    this.requestPresence();
    const view=statusView(display);
    if(!view.showPeers)this.overlay.clear();
    paintStatus(display,view,()=>{this.deferred=false;this.showRecovery();this.status()});
    this.historyNotice?.();
    if(this.review)this.show();
  }
  // Overlap just the transport handshake with local layout. No credentials
  // or messages until enter() validates the actual adopted document.
  private transport(){
    return new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+channel('/live'));
  }
  private warming?:WebSocket;
  private upgrade?:ReturnType<typeof pendingUpgrade>;
  preconnectHostTransport(cancel:()=>void){
    if(!memberPath||this.hostRole||this.connectionWanted()||this.socket||this.upgrade)return;
    this.upgrade=pendingUpgrade(memberPath,()=>this.transport(),cancel);
  }
  private draftDb?:ReturnType<typeof HostDrafts.warm>;
  private releaseDraftDb(){
    void this.draftDb?.then(db=>db?.close());
    this.draftDb=undefined;
  }
  warmHostTransport(){
    if(!this.hostRole||this.connectionWanted()||this.socket||this.warming)return;
    if(this.hostRole==="editor")this.draftDb=HostDrafts.warm();
    if(this.upgrade)return;
    try{this.warming=this.transport()}catch{/* connect retries normally */}
  }
  connect(manual=false){
    if(this.terminal||this.issue||this.socket)return;
    if(!this.connectionWanted())return;
    if(!this.ever&&!this.sameSource())return this.stop(Error('LOCAL_CHANGED'));
    if(this.ever&&!manual&&!navigator.onLine)return;
    this.joiningSince=Date.now();
    clearTimeout(this.reconnectTimer);this.reconnectTimer=0;
    let s:WebSocket;
    const warm=this.upgrade?.take(memberPath)??this.warming;
    this.upgrade=undefined;this.warming=undefined;
    try{s=warm&&warm.readyState<=1?warm:this.transport()}
    catch(e){if(this.idle?.waking){this.joiningSince=0;this.idle.park(false,true);return}return this.stop(e)}
    this.socket=s;this.offline=false;this.status();
    const inbox=new HistoryInbox();
    let last=0,edition=0;
    const authenticate=()=>{
      if(s!==this.socket||this.issue)return;
      if(!this.ever&&!this.sameSource())return this.stop(Error('LOCAL_CHANGED'));
      let alias:string|null='';
      if(!this.hostRole)try{alias=sessionStorage.getItem(sessionKey()+'/alias')}catch{}
      last=this.seq;edition=this.edition;
      this.send({type:'enter',historyPages:1,drafts:this.hostRole==='editor'?1:undefined,resuming:this.ever||this.attempts>0,windowProof:this.windowProof,alias,ticket:this.ticket,fileSha:this.fileSha,last:this.seq,app:document.querySelector<HTMLMetaElement>('meta[name=onedit-report-build]')?.dataset.product});
    };
    if(s.readyState===1)authenticate();else s.onopen=authenticate;
    s.onclose=event=>this.disconnected(s,event.code);
    s.binaryType='arraybuffer';
    // Preserve message order when a reload has to rehydrate a large draft.
    let order=Promise.resolve();
    s.onmessage=e=>{order=order.then(()=>receive(e)).catch(e=>{if(s===this.socket)this.stop(e)})};
    const receive=async(e:MessageEvent)=>{
      if(s!==this.socket||this.issue)return;
        const msg=e.data instanceof ArrayBuffer?unpackBinary(new Uint8Array(e.data),'commit'):JSON.parse(e.data);
        if(msg.type==='idleWarning'){this.idle?.warning();return}
        if(msg.type==='awake'){
          if(this.probeSince&&this.probeNonce===msg.nonce){this.probeSince=0;this.nextProbe=Date.now()+15000}
          return;
        }
        if(msg.type==='historyPart'){
          inbox.append(msg);
          // Restoration can arrive while editing. Keep the prior edition
          // intact and park any outstanding writes when the seal arrives.
          if(this.active){this.active=false;this.probeSince=0;this.status()}
          this.joiningSince=Date.now();
          return;
        }
        if(msg.type==='ready'){
          msg.log=inbox.finish(msg,msg.edition===edition?last:0);
          this.probeSupported=msg.probe===true;this.joiningSince=this.probeSince=0;
          this.nextProbe=Date.now()+15000;
          must(actorPattern.test(msg.actor)&&msg.fileSha===this.fileSha,'SESSION');
          const first=!this.ever;
          this.recoveryWindow=RecoveryWindow.ready(msg,!!this.hostRole,first,this.recoveryWindow);
          if(this.recoveryWindow&&!first)must(msg.edition===this.edition,'WRONG_VERSION');
          if(memberPath)must(memberPath===msg.room,'WRONG_ROOM');
          this.ownerAttachment=msg.ownerAttachment===true;
          this.attempts=0;this.expires=msg.expires||0;
          if(!this.ever){
            must(!this.held()&&!this.composing&&this.sameSource(),'LOCAL_CHANGED');
            this.documentId=this.a.documentId;this.fields=msg.keys;this.room=msg.room;this.actor=msg.actor;
            this.flow=new Flow(this.fields,msg.seed as Seed);
            this.model=this.official=new Model(msg.seed as Seed,rich(this.a.doc,this.fields,msg.seed));
            // rich() already compared every native paragraph and boundary
            // to the seed. Verify the constructed atoms without reading WASM twice.
            for(const k of Object.keys(this.fields))must(value(this.model.visible(k))===msg.seed[k],'MISMATCH_'+k);
            this.origin={keys:this.fields,seed:msg.seed,styles:this.model.styles};
            this.firstSnapshot=this.a.doc.saveSnapshot();
            try{this.reconcile=this.editor.history.attachSession(this)}
            catch(e){this.a.doc.discardSnapshot(this.firstSnapshot);throw e}
            this.initialHead=msg.head;this.ever=true;
            this.joiningSource=undefined;
            this.edition=msg.edition;
            this.restoring=this.restore(msg.head,msg.edition,msg.privateDraft);
            document.dispatchEvent(new Event('onedit:session-change'));
          }else must(this.room===msg.room&&this.actor===msg.actor,'WRONG_ROOM');
          // Each socket orders its own messages. Across sockets the new ready
          // must also wait for the first IndexedDB read before draining ACKs.
          if(this.restoring){
            await this.restoring;
            if(s!==this.socket||this.issue)return;
            this.restoring=undefined;
            this.onAdmission?.();
            this.onAdmission=undefined;
            byId('co-enter').hidden=true;
          }
          if(this.hostRole&&msg.idleV1===true)this.enableIdle();
          if(this.idle){
            must(msg.idleV1===true,'SESSION');
            this.idle.joined();
          }
          if(Number.isSafeInteger(msg.serverNow))this.serverOffset=msg.serverNow-Date.now();
          this.joinedSerial=msg.serial;this.joinedAt=msg.head;this.active=true;
          const offset=msg.historyHead-msg.head;
          if(first||this.edition===msg.edition){
            this.replacing=undefined;
            this.edition=msg.edition;this.versionOffset=offset;
            this.serial=Math.max(this.serial,msg.serial);
          }else this.replacing={edition:msg.edition,offset,serial:msg.serial};
          // Only the newly attached, pristine model has no speculative
          // operations or undo state to reconcile. Reconnects still replay.
          if(!first||msg.head||msg.log.length||this.pending.length||this.review||this.reject||this.replacing){
            this.needsSync=true;this.received=msg.log;this.drain();
          }
          this.generation=msg.generation??0;
          if(msg.sealed)this.lockInvite();
          else if(msg.invite)this.updateInvite(msg);
          else if(this.expires)byId('co-expiry').textContent='링크 만료 '+new Date(this.expires).toLocaleString('ko-KR');
          if(!first&&diagnostics)diagnostics.metrics.reconnects++;this.trace('ready',{head:msg.head});this.status();if(first)this.input.focus({preventScroll:true});
        }else if(msg.type==='restored'){
          this.joiningSince=0;
          msg.log=inbox.finish(msg,0);
          must(!this.recoveryWindow&&msg.room===this.room&&msg.edition>this.edition&&msg.log.length===msg.head&&
            validRestoreHead(msg),'WRONG_VERSION');
          this.active=true;
          this.replacing={edition:msg.edition,offset:msg.historyHead-msg.head,serial:msg.serial,from:msg.from};
          this.received=msg.log;this.needsSync=true;this.joinedSerial=msg.serial;this.joinedAt=msg.head;
          this.drain();
        }else if(msg.type==='renewed'){
          this.updateInvite(msg);
        }else if(msg.type==='closed'){
          if(this.hostRole){
            if(msg.reason==='restored')this.terminal='restored';
            void this.suspendHost(msg.reason==='revoked'?'revoked':msg.reason==='expired'?'auth-expired':'room-expired');
            return;
          }
          this.stop(Error(msg.reason==='Link replaced'?'공유 링크 변경':'공유 종료'));
        }else if(msg.type==='sealed'){
          this.lockInvite();
        }else if(msg.type==='online'){
          this.away=new Set(this.idle&&Array.isArray(msg.away)?msg.away:[]);
          this.others=msg.actors;diagnostics?.participants(this.others.length);this.aliases=msg.names??{};
          for(const peers of [this.peers,this.laterPeers])for(const k of peers.keys())if(!this.others.includes(k))peers.delete(k);
          this.previousCursor=undefined;this.status();
        }else if(msg.type==='commit'){
          const entry:Entry=msg.entry;
          if(msg.edition!==(this.replacing?.edition??this.edition))return;
          if(!this.replacing&&entry.seq<=this.seq){
            collectReceipts(this.journal,[entry],[],this.actor,this.serial);
            this.trace('receipt-repeated',{id:entry.action.id});return;
          }
          this.received.push(entry);
          this.trace('arrival',{id:entry.action.id,duringIME:this.composing,waiting:this.pending.length});
          // Paint the first remote edit immediately after an idle interval.
          // Keep batching during a burst (including a slow paint). Self receipts
          // can still unblock the outbox without waiting for a display timer.
          const ack=entry.action.id===this.inflight&&entry.action.actor===this.actor;
          // A peer receipt may already have armed the timer. An ACK must
          // validate all earlier receipts in order and release the next send
          // immediately, even then. During local typing collect concurrent
          // peer arrivals into one frame until that ACK or the timer.
          if(ack)diagnostics?.ack();
          else if(entry.action.actor!==this.actor)diagnostics?.received();
          const wait=receiptDelay(ack,!!this.inflight,this.receipts.scheduled,
            performance.now()-this.lastRemotePaint,this.remotePaintMs);
          const peer=entry.action.actor!==this.actor;
          if(wait||peer&&this.receipts.awaitingPaint)this.later(wait,peer);
          else this.drain();
        }else if(msg.type==='blur'){
          this.peers.delete(msg.actor);this.laterPeers.delete(msg.actor);this.requestPresence();this.notifyHost();
        }else if(msg.type==='cursor'){
          // A cursor can follow its commit before the next paint or during IME.
          if(!this.replacing&&msg.base===this.seq){
            const first=!this.peers.has(msg.actor);
            this.peers.set(msg.actor,msg);this.requestPresence();
            if(first)this.notifyHost(); // Host only sees the presence flag.
          }else if(!this.replacing&&msg.base>this.seq)this.laterPeers.set(msg.actor,msg);
        }else if(msg.type==='reject'){
          if(['STALE_TARGET','EDIT_REFUSED','DEPENDENT_EDIT'].includes(msg.reason)||msg.reason==='OVERLAPPING_REPLACE'||msg.reason==='STALE_REVIEW'||msg.reason==='CELL_FIT'){
            this.reject=msg;if(diagnostics)diagnostics.metrics.failures++;this.trace('refusal',{reason:msg.reason});this.drain()
          }else throw Error(msg.reason);
        }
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
  // Direct format Redo collapses its block to a caret. Only its immediate
  // inverse may restore that local range, never a cursor that moved since.
  private formatRange?:{id:string,selection:Selection,epoch:number,revision:number,connection:number};
  private commitFrame(run:()=>{frame:Frame,selection?:Selection,typing?:Props},unchanged?:()=>boolean,
      travel?:{edit:EditorAction,redo:boolean}){
    const a=this.a,old=this.flow,prev=this.model;
    const state=this.editor.captureEditingState(),original=state.selection;
    const saved=this.formatRange;
    const repeat=saved&&travel&&!travel.redo&&saved.id===travel.edit.id&&
      saved.connection===this.generation&&saved.revision===a.revision&&
      saved.epoch===this.editor.currentSelectionGeneration?saved.selection:undefined;
    let collapsed:Selection|undefined;
    const graphic=this.drawingBookmark(original);
    const grouped=(p:Position)=>{
      const k=old.name(p);
      return k&&old.byName.get(k)!.starts.length>1;
    };
    // A gap before the first letter is not a stable anchor on a paragraph
    // permutation. Bind it to the paragraph rather than its former neighbour.
    const owners=grouped(original.focus)||('anchor' in original&&original.anchor&&grouped(original.anchor))
      ?inspectEntities(a.doc,{model:prev,flow:old}):undefined;
    let frame!:Frame,interrupted=false;
    this.busy=true;
    try{
      this.reconcile(original,()=>{
        let result;
        try{result=run()}finally{a.invalidateUpdateReads()}
        frame=result.frame;
        const {flow,model}=frame;
        let graph:EditGraph|undefined;
        const current=()=>graph??=inspectEntities(a.doc,frame);
        const move=(p:Position,right=false)=>{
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
              return {...q,offset:k===name?project(p.offset,from,to,right):Math.min(p.offset,to.length)};
            }
          }
          if(!k||!flow.byName.has(k))return;
          return flow.point(k,project(old.offset(k,p),prev.visible(k),model.visible(k),right));
        };
        if(result.selection){
          state.selection=result.selection;
          state.typing=result.typing??{};
          state.block=false;
        }else{
          // Paragraph moves preserve atom IDs too. The native owner maps
          // carets and field changes, never the interior of a live range.
          const text=original.kind==='text'?projectTextSelection(original,old,flow,move,key=>({
            was:prev.visible(key),now:model.visible(key)
          })):undefined;
          const focus=text?.selection.focus??move(original.focus);
          const anchor=original.kind==='cells'?move(original.anchor):undefined;
          const retained=graphic&&followDrawing(a,current(),original.kind,graphic);
          if(retained)state.selection=retained;
          else if(text){state.selection=text.selection;interrupted=text.interrupted}
          else if(original.kind==='table'&&focus?.kind==='cell')state.selection={...original,focus};
          else if(original.kind==='cells'&&focus?.kind==='cell'&&anchor?.kind==='cell'&&sameTable(anchor,focus))
            state.selection={...original,anchor,focus};
          else {
            // The old cell may have been removed, merged or split. Collapse
            // the block instead of applying the old selection to new cells.
            interrupted=original.kind==='text'||original.kind==='cells';
            const p=original.focus;
            const near=[...flow.byName.values()].find(v=>v.position.sec===p.sec&&v.position.para===p.para&&v.position.kind===p.kind);
            state.selection={kind:'caret',focus:focus??near?.position??flow.byName.values().next().value?.position??{kind:'body',sec:0,para:0,offset:0}};
            state.block=false;
            if(!focus)state.typing={};
          }
        }
        // Only a local history traversal may resume typing. Keep the peer's
        // own selection, an interrupted range or a newly selected target intact.
        if(travel&&!interrupted&&!this.reselectRequired&&original.kind===state.selection.kind){
          const {edit,redo}=travel, sel=state.selection;
          if(repeat&&original.kind==='caret'&&sameSelection(original,sel)){
            state.selection=repeat;
            state.block=false;state.typing={};
          }else if(original.kind===edit.kind&&old.name(original.focus)===edit.target&&
              old.offset(edit.target,original.focus)===edit.offset&&
              (!edit.anchor||'anchor' in original&&original.anchor&&old.name(original.anchor)===edit.anchor.target&&
               old.offset(edit.anchor.target,original.anchor)===edit.anchor.offset)){
            const kind=edit.command.type==='line-spacing-step'?'paragraph-relative':edit.command.type;
            const restore=kind==='resize'?resizeHistorySelection(sel):
              kind==='char'||kind==='paragraph'||kind==='char-relative'||kind==='paragraph-relative'
                ?formatHistorySelection(kind,sel,()=>this.editor.cells(sel).map(c=>c.cellIdx)):undefined;
            const resumed=redo?restore?.redoSelection:restore?.undoSelection;
            if(resumed){
              if(redo&&(restore?.undoSelection.kind==='text'||restore?.undoSelection.kind==='cells'))
                collapsed=restore.undoSelection;
              state.selection=typeof resumed==='function'?resumed(sel):resumed;
              state.block=false;state.typing={};
            }
          }
        }
        state.preferredX=undefined;
        a.validate(state.selection.focus);
        if(state.selection.kind==='text'||state.selection.kind==='cells')a.validate(state.selection.anchor);
        return state.selection;
      },unchanged);
      this.flow=frame.flow;this.fields=frame.flow.keys;
      this.restoreSelection(state,interrupted);
      this.formatRange=collapsed&&travel&&state.selection.kind==='caret'?
        {id:travel.edit.id,selection:collapsed,epoch:this.editor.currentSelectionGeneration,
          revision:a.revision,connection:this.generation}:undefined;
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
    this.checkDelete(command);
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
      must(this.localOutbox,'DRAFT_LOST');
      void this.attachments.stage(this.localOutbox.key+'/'+this.edition,op,packet).then(()=>{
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
    this.endTypingRun();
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
            must(this.localOutbox,'DRAFT_LOST');
            this.localOutbox.checkSize(this.outbox([...this.pending,op],this.serial+1,
              {...this.drafts,[op.id]:{before:'',after:''}}).length);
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

  // Publish the same pending queue and checkpoint after either replay path.
  private finishReplay(batch:ReplayBatch,official:Model,outstanding:Action[],refresh:boolean,refused=false){
    const reset=this.replacing;
    const count=batch.head-(reset?0:this.seq);
    if(reset){
      this.replacements.clear();this.initialHead=batch.head;this.journal=[];
      this.edition=reset.edition;this.versionOffset=reset.offset;this.replacing=undefined;
      this.revisionNotice=this.hostRole||reset.from===undefined?'복원본 동기화됨':(reset.from?'버전 '+reset.from:'시작본')+' 복원됨';
      this.trace('restored-version',{version:this.version,from:reset.from});
    }else if(count)this.revisionNotice='';
    if(refused)this.revisionNotice='다른 편집과 겹치거나 저장할 수 없는 변경입니다. 위치를 다시 확인하세요.';
    for(const e of batch.entries){
      this.journal.push(e.action);
      if(this.journal.length<=this.initialHead||reset||this.hostRole==='viewer')continue;
      const notice=displaced(this.journal,official,this.actor,batch.head);
      if(notice&&diagnostics)diagnostics.metrics.conflicts++;
      if(notice)this.replacements.add(notice,n=>{
        if(!this.active||this.issue||this.terminal||this.busy||this.held()||this.composing||
          this.seq!==n.revision||this.hostState().pending||n.mine.includes('\n'))return false;
        try{
          const atoms=this.model.visible(n.target);
          if(n.ids.length>1024||!n.ids.every((id,i)=>atoms[n.offset+i]?.id===id))return false;
          const anchor=this.flow.point(n.target,n.offset),focus=this.flow.point(n.target,n.offset+n.ids.length);
          this.endTypingRun();
          this.editor.finishSelection({kind:'text',anchor,focus});
          this.editor.execute({type:'insert',text:n.mine});
          this.refresh();
          return true;
        }catch{return false}
      });
    }
    const before=this.official;
    if(reset){this.peers.clear();this.laterPeers.clear();this.previousCursor=undefined;}
    this.official=official;this.seq=batch.head;this.serial=Math.max(this.serial,batch.serial);
    if(this.review?.submitting&&(batch.mine.has(this.review.submitting)||batch.reject?.id===this.review.submitting)){
      this.trace('resolved',{id:this.review.submitting});this.review=undefined;this.input.focus({preventScroll:true});
    }
    this.reject=undefined;
    this.trace('drain',{count,changed:refresh});
    this.unsentInsert=undefined;
    this.pending=outstanding;this.received=[];this.needsSync=false;
    const keep=new Set(outstanding.map(op=>op.id));
    for(const id of Object.keys(this.drafts))if(!keep.has(id))delete this.drafts[id];
    this.reconcilePeers(before,batch.entries.some(e=>e.action.actor!==this.actor));this.remember();this.show();this.pump();
    if(refresh){
      const started=performance.now();
      this.refresh();
      this.lastRemotePaint=performance.now();this.remotePaintMs=this.lastRemotePaint-started;
      diagnostics?.painted();
    }else this.status();
  }
  private drainEdits(batch:ReplayBatch){
    const {entries,head,mine,remaining,reject}=batch;
    const reset=this.replacing;
    let confirmed!:Frame;
    const outstanding:Action[]=[],retiredOps:Action[]=[];
    const ack=!reset&&!reject&&!remaining.length&&entries.length===mine.size&&mine.size===this.pending.length&&
      this.model.seen.size===head&&entries.every(e=>this.model.seen.has(e.action.id)&&!(e.action.type==='edit'&&e.action.committed));
    // A paragraph carrying an object is edited as @body, outside Flow.
    // If a receipt confirms only the front of the local queue we replay the
    // suffix. The native caret still belongs to that paragraph, not to the
    // first spliceable field (which may be a completely unrelated cell).
    const caret=this.editor.selection;
    const ownPrefix=!reset&&!reject&&!this.needsSync&&entries.length>0&&remaining.length>0&&
      entries.length===mine.size&&entries.every(({action},i)=>this.pending[i]?.id===action.id&&
        !(action.type==='edit'&&action.committed));
    const owner=ownPrefix&&caret.kind==='caret'&&caret.focus.kind==='body'&&!this.flow.name(caret.focus)
      ?inspectEntities(this.a.doc,{model:this.model,flow:this.flow}).paragraph(caret.focus):undefined;
    if(ack)confirmed={model:this.model,flow:this.flow};
    else this.model=this.commitFrame(()=>{
      // A single formatted insertion can advance the confirmed frame just
      // like the server does. Full replay still owns rebases and undo/redo.
      const op=entries.length===1?entries[0].action:undefined;
      if(op&&!reset&&!reject&&!this.pending.length&&
          (op.type==='edit'||(op.type==='write'&&op.format&&!op.members&&!op.cut.length&&
            !op.hostReceipt&&!this.needsSync&&op.base===this.seq))){
        confirmed=advance(this.a.doc,{model:this.model,flow:this.flow},op);
        return {frame:confirmed};
      }
      if(!reset&&!reject&&!this.needsSync&&!this.review&&!mine.size&&!this.pending.length&&entries.length>1){
        confirmed=extendConfirmed(this.a.doc,{model:this.model,flow:this.flow},this.seq,entries,advance,
          ()=>this.project(this.journal.concat(entries.map(e=>e.action))));
        return {frame:confirmed};
      }
      const actions=(reset?[]:this.journal).concat(entries.map(e=>e.action));
      confirmed=this.project(actions);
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
        retiredOps.push(op);
      }
      if(owner&&outstanding.length===remaining.length&&frame.model.seen.size===this.model.seen.size&&
          remaining.every(op=>frame.model.seen.has(op.id))){
        const restored=inspectEntities(this.a.doc,frame).ids.get(owner.id);
        if(restored?.position?.kind==='body'&&restored.stamp===owner.stamp&&
            restored.position.sec===caret.focus.sec&&restored.position.para===caret.focus.para){
          return {frame,selection:caret,typing:this.editor.typing};
        }
      }
      return {frame};
    });
    const orphan=this.review&&!confirmed.model.fields.has(this.review.target)?this.review:undefined;
    if(diagnostics&&(retiredOps.length||orphan))diagnostics.metrics.holds++;
    this.unsent.push(...draftText(retiredOps,this.drafts,orphan));
    if(orphan)this.review=undefined;
    this.finishReplay(batch,confirmed.model,outstanding,!ack,!!retiredOps.length);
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
    must(this.ever&&!this.idleBlocked&&!this.restoring&&!this.issue&&this.a.documentId===this.documentId,'공동 편집 연결을 확인하세요.');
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
    // The outbox baseline must be exactly the text just verified. Do not
    // fetch every native paragraph in the flow a second time for this key.
    const baseline=this.verifiedText(this.flow,t,this.model.visible(t));
    return {target:t,from:Math.min(x,y),to:Math.max(x,y),baseline};
  }
  private checkRange(p:Prior,limit=1024){
    const atoms=this.model.visible(p.target);
    must(p.from>=0&&p.to<=atoms.length&&p.from<=p.to&&p.to-p.from<=limit,'한 번에 편집할 수 있는 범위를 넘었습니다.');
    must(boundary(atoms,p.from,p.to),'결합한 글자 전체를 선택한 뒤 수정하세요.');
  }
  requiresTransaction(command:SharedCommand,selection:Selection){
    return requiresTransaction(this.a,this.flow,command,selection);
  }
  prepare(command:SharedCommand,selection:Selection):PendingChange{
    this.checkDelete(command);
    const p=this.capture(selection);
    if(command.type==='delete'&&p.from===p.to){
      if(command.backward)p.from--;else p.to++;
      must(p.from>=0&&p.to<=textLength(p.baseline),'표 경계, 다른 스타일 또는 보호된 위치를 합칠 수 없습니다.');
    }
    this.checkRange(p);
    if(command.type==='paste'){
      this.endTypingRun();
      const pending=this.prepareWrite(p,inputText(command.text),'paste');
      return {verify:pending.verify,publish:()=>{pending.publish();this.endTypingRun()}};
    }
    return this.prepareWrite(p,command.type==='insert'?command.text:command.type==='break'?'\n':'');
  }
  // Only the final local insertion behind an outstanding server receipt is
  // mutable. No timer, no second unacknowledged submission, no protocol change.
  private unsentInsert?:{op:Write;before:Model;start:Prior;at:number};
  private prepareWrite(p:Prior,text:string,source:'insert'|'paste'='insert'):PendingChange{
    must(fitsTextStream(text),
      '한 번에 일반 텍스트 1,024자와 64개 이하의 문단 나눔을 입력하세요.');
    const fresh=this.buildWrite(p,text,this.serial+1,source);
    const plain=source==='insert'&&p.from===p.to&&textLength(text)===1&&text!=='\n'&&
      !!this.inflight&&this.active&&!this.received.length&&!this.review&&!this.reject&&!this.replacing&&
      !fresh.inputAt&&!this.model.replacements.has(fresh.group);
    const tail=this.unsentInsert;
    const join=plain&&tail&&this.pending.at(-1)===tail.op&&tail.op.id!==this.inflight&&
      tail.op.base===this.seq&&tail.op.target===p.target&&tail.op.group===fresh.group&&
      performance.now()-tail.at<=600&&textLength(tail.op.text)<12&&
      fresh.left===tail.op.id+':'+(textLength(tail.op.text)-1)&&fresh.right===tail.op.right&&
      JSON.stringify(fresh.format)===JSON.stringify(tail.op.format) ? tail : undefined;
    const start=join?.start??p,before=join?.before??this.model;
    const op=join?{...join.op,text:join.op.text+text}:fresh;
    const next=before.copy();next.apply(op);
    const nextFlow=this.flow.updated(next,[p.target]);
    const expected=nextFlow.point(p.target,p.from+textLength(text));
    let verifiedAfter:string|undefined;
    return {
      verify:result=>{
        must(result.kind==='caret'&&samePosition(result.focus,expected),'WRONG_EDIT_ENDPOINT');
        // Interaction already applied the command once. Check the native
        // content and reconcile inherited run IDs before History commits.
        if(op.format)refreshRuns(this.a.doc,{flow:nextFlow,model:next},[p.target]);
        const atoms=next.visible(p.target);
        try{verifyRich(this.a.doc,this.flow.byName.get(p.target)!.position,atoms,true)}
        finally{this.a.invalidateUpdateReads()}
        verifiedAfter=this.verifiedText(nextFlow,p.target,atoms);
      },
      publish:()=>{
        if(join){
          must(this.pending.at(-1)===join.op&&this.inflight!==op.id,'STALE_TARGET');
          diagnostics?.merge(join.op,op);
          this.pending.pop();
        }else this.serial++;
        this.flow=nextFlow;
        this.noteTyping(op.text,op);
        this.unsentInsert=plain?{op,before,start,at:join?.at??performance.now()}:undefined;
        this.emit(next,op,{before:start.baseline,after:verifiedAfter??value(next.visible(p.target)),start:start.from});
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
    return op;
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
    this.endTypingRun();
    return this.seq;
  }
  async committedCopy(at:number){
    const edition=this.edition;
    const check=()=>must(this.active&&!this.replacing&&!this.issue&&this.seq===at&&this.edition===edition&&
      !this.pending.length&&!this.received.length&&
      !this.composing&&!this.review&&this.documentId===this.a.documentId,'공동 문서가 변경되었습니다. 다시 저장하세요.');
    check();
    const response=await roomPost('save',this.ticket,{timeout:60000,headers:this.versionHeaders(at)});
    must(response.headers.get('X-Revision')===String(at)&&response.headers.get('X-Source')===this.roomSource,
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
    if(draft&&op.type==='write'){
      const prev=this.pending.findLast(a=>a.target===op.target);
      const prior=prev&&this.drafts[prev.id],tail=this.draftTail,after=draft.after;
      draft=smallDraft(op,draft,tail&&tail.step===prior&&tail.after===draft.before?prior:undefined);
      this.draftTail={step:draft,after};
    }
    this.drafts[op.id]=draft??{before:value(this.model.visible(op.target)),after:value(next.visible(op.target)),textHistory:true};
    this.model=next;this.pending.push(op);diagnostics?.enqueue(op);
    this.trace('local',{id:op.id,kind:op.type,target:op.target,group:op.group,ime:this.composing});
    this.remember();this.pump();
    if(this.active&&this.others.length>1&&!document.hidden&&op.type==='write'&&
        op.text&&!op.paste&&!op.cut.length&&!op.text.includes('\n'))this.receipts.inserted();
    this.status();
  }
  endTypingRun(){this.typing=undefined}
  depth(redo:boolean){
    const stack=this.model.stack(this.actor,redo);
    if(this.recoveryWindow)return this.recoveryWindow.depth(stack,this.journal);
    if(!redo||!this.hostRole||!stack.length||!this.joinedAt)return stack.length;
    const top=stack.at(-1)!;
    return Number(top.id.split('.')[1])>this.joinedSerial?stack.length:0;
  }
  private compareRedo(part:Write){
    const view=this.model.visible(part.target),all=this.model.fields.get(part.target)!;
    const byId=new Map(all.map(a=>[a.id,a.value]));
    const left=part.left===null?0:view.findIndex(a=>a.id===part.left)+1;
    const right=part.right===null?view.length:view.findIndex(a=>a.id===part.right);
    const found=(!part.left||left>0)&&right>=left;
    const dialog=document.createElement('dialog');
    dialog.id='co-redo-review';
    dialog.innerHTML='<strong>다른 편집이 있어 다시 실행하지 않았습니다</strong><p>비교할 문구를 선택해 복사할 수 있습니다.</p>';
    for(const [title,content] of [['이전 문구',part.cut.map(id=>byId.get(id)).join('')],
      [found?'현재 문구':'현재 영역 전체 · 경계 변경',value(found?view.slice(left,right):view)],
      ['재적용 후보',part.text]]){
      const label=document.createElement('label'),area=document.createElement('textarea');
      label.style.display='block';area.readOnly=true;area.value=content;
      area.onfocus=()=>area.select();label.append(title,area);dialog.append(label);
    }
    const close=document.createElement('button');close.textContent='닫기';close.onclick=()=>dialog.close();
    dialog.append(close);dialog.onclose=()=>{dialog.remove();this.input.focus({preventScroll:true})};
    document.body.append(dialog);dialog.showModal();
  }
  travel(redo:boolean){
    if(!this.depth(redo))return;
    this.writer();this.endTypingRun();
    const op=this.model.travel(this.actor,this.nextId(),this.seq,redo);
    if(redo&&this.hostRole){
      const conflict=redoGuard([...this.journal,...this.pending],op.group,this.recoveryWindow?.undoFrom??this.joinedAt,this.model);
      if(conflict==='stale')throw Error('이전 연결의 작업을 다시 실행할 수 없습니다.');
      if(conflict)return this.compareRedo(conflict);
    }
    const edit=this.model.commands.get(op.group);
    if(edit){
      let next:Model;
      try{next=this.commitFrame(()=>({frame:this.project([...this.journal,...this.pending,op])}),undefined,
        edit.actor===this.actor&&!edit.batch&&!edit.hostReceipt?{edit,redo}:undefined)}
      catch{throw Error('다른 참여자의 편집이 남아 있어 표나 서식 변경을 되돌릴 수 없습니다.')}
      this.emit(next,op,{before:'',after:''});return;
    }
    must(this.model.fields.has(op.target),'표 구조가 변경되어 이 입력을 되돌릴 수 없습니다.');
    const next=this.model.copy();next.apply(op);
    const restored=redo&&!this.reselectRequired&&!next.batches.has(op.group)?next.stack(this.actor).at(-1):undefined;
    this.install(next,restored);this.emit(next,op);
  }
  private install(next:Model,restored?:{target:string,id:string,tail:string|null}){
    const a=this.a, prev=this.model, old=this.flow, sets=differences(prev,next);
    if(!sets.length)return false;
    const nextFlow=old.updated(next,sets.map(s=>s.t));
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
    let interrupted=false;
    if(sel.kind==='text'){
      const text=projectTextSelection(sel,old,nextFlow,shift,k=>sets.find(s=>s.t===k));
      must(text,'SELECTION');
      state.selection=text.selection;
      interrupted=text.interrupted;
    }else if(sel.kind==='caret'){
      // A local Redo at the insertion gap follows its own restored text.
      // Remote input, a moved cursor and an obscured group keep normal affinity.
      const p=sel.focus;
      sel.focus=shift(p);
      if(restored?.tail&&old.name(p)===restored.target){
        const g=sets.find(s=>s.t===restored.target);
        if(g){
          const end=1+g.now.findIndex(atom=>atom.owner===restored.id&&atom.id===restored.tail);
          if(end>0&&boundary(g.now,end)&&project(end,g.now,g.was)===old.offset(g.t,p))
            sel.focus=nextFlow.point(g.t,end);
        }
      }
    }else if(sel.kind==='cells'||sel.kind==='table'){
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
        changeReceived(a,old,sets);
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
      this.restoreSelection(state,interrupted);
      this.trace('patched',{targets:sets.map(x=>x.t)});
      return true;
    }finally{this.busy=false}
  }
  private later(delay=18,peerOnly=false){
    if(!this.issue)this.receipts.later(delay,peerOnly);
  }
  // Peer positions are display-only. Retain the last confirmed caret across
  // edits; use the same stable character identities as the local selection.
  private peerMapper(from:Model,to:Model){
    const fields=new Map<string,[Atom[],Atom[]]>();
    return (c:Peer):Peer|undefined=>{
      if(!from.fields.has(c.target)||!to.fields.has(c.target))return;
      if(c.offset===0&&!c.anchor)return {...c,base:this.seq};
      try{
        let pair=fields.get(c.target);
        if(!pair){
          pair=[from.visible(c.target),to.visible(c.target)];
          fields.set(c.target,pair);
        }
        const [a,b]=pair;
        const offset=project(c.offset,a,b);
        return {...c,base:this.seq,offset,
          anchor:c.anchor===undefined?undefined:c.anchor===c.offset?offset:project(c.anchor,a,b)};
      }catch{return undefined}
    };
  }
  // Both snapshots are copy-on-write. Retain the projected peer identity
  // while awaiting an ACK so idle ticks can reuse the overlay's layout.
  private readonly projections=new WeakMap<Model,{official:Model;byPeer:WeakMap<Peer,Peer>}>();
  private displayPeers(){
    if(!this.pending.length||!this.peers.size)return this.peers;
    let cache=this.projections.get(this.model);
    if(!cache||cache.official!==this.official){
      cache={official:this.official,byPeer:new WeakMap()};
      this.projections.set(this.model,cache);
    }
    const display=new Map<string,Peer>();
    const projectPeer=this.peerMapper(this.official,this.model);
    for(const [actor,c] of this.peers){
      let local=cache.byPeer.get(c);
      if(!local){
        local=projectPeer(c);
        if(!local)continue;
        cache.byPeer.set(c,local);
      }
      display.set(actor,local);
    }
    return display;
  }
  private reconcilePeers(before:Model,remote:boolean){
    const projectPeer=this.peerMapper(before,this.official);
    // Keep the last advertised selection in the same coordinates as the peers.
    // Merely receiving a new document revision must not echo a cursor from every reader.
    if(this.previousCursor&&this.previousCursor.base!==this.seq){
      this.previousCursor=projectPeer(this.previousCursor);
      // A cursor sent across a remote commit can be dropped by the revision guard.
      // Give recent movement one trailing refresh after the burst, never a heartbeat.
      const now=performance.now();
      if(remote&&(this.cursorCorrection||now-this.cursorSentAt<1200))this.cursorCorrection=now+750;
    }
    for(const [k,c] of this.peers)if(c.base!==this.seq){
      const next=projectPeer(c);
      if(next)this.peers.set(k,next);else this.peers.delete(k);
    }
    for(const [k,c] of this.laterPeers){
      if(c.base===this.seq&&this.others.includes(k))this.peers.set(k,c);
      if(c.base<=this.seq)this.laterPeers.delete(k);
    }
  }
  private drain(){
    this.receipts.cancel();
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
    must(this.journal.length===this.seq,'SEQUENCE_GAP');
    const batch=collectReceipts(reset?[]:this.journal,this.received,reset?[]:this.pending,
      this.actor,Math.max(this.serial,reset?.serial??0),reset?undefined:this.reject);
    if(!batch){this.later();return}
    if(reset){
      this.laterPeers.clear();this.parkDrafts();
    }
    const {entries,head,mine,reject}=batch;
    if(mine.has(this.inflight)||reject)this.inflight='';
    if((reset&&this.model.commands.size)||entries.some(e=>enhanced(e.action,this.official))||
        this.pending.some(op=>enhanced(op,this.model))||reject?.reason==='STALE_TARGET'){
      this.drainEdits(batch);return;
    }
    // collectReceipts has matched every submitted field. With no intervening
    // edit or speculative tail, the validated local model is already exact.
    const only=entries.length===1?entries[0].action:undefined;
    if(!reset&&!reject&&!this.needsSync&&!this.review&&only?.type==='write'&&
        only.base===this.seq&&mine.has(only.id)&&this.pending.length===1&&
        this.pending[0].id===only.id&&this.model.seen.size===head&&this.model.seen.has(only.id)){
      this.finishReplay(batch,this.model,[],false);
      return;
    }
    const next=reset?new Model(this.origin.seed,this.origin.styles):this.official.copy();
    for(const {seq,action} of entries){
      next.apply(action);
      // Rebuild across the final Undo and the first new edit in a single batch.
      if(action.type==='undo'&&next.backAtTextOrigin()&&
          (seq<head||this.pending.some(op=>!next.seen.has(op.id)))){
        this.drainEdits(batch);return;
      }
    }
    let outstanding=batch.remaining;
    if(reject)outstanding=this.collision(outstanding[0],outstanding,next,head,reject.reason);
    let local=outstanding.length?next.copy():next;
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
    this.model=local;
    this.finishReplay(batch,next,outstanding,changed);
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
  private shownLag=false;
  private presenceDirty=true;
  private presenceFrame?:number;
  private presenceSelection=-1;
  private presenceDue=0;
  private presenceHeld=false;
  requestPresence(){this.presenceDirty=true}
  tick(){
    // Liveness, unsent input and permission changes never wait for a frame.
    this.idle?.tick();
    if(!this.connectionWanted()||this.issue||document.hidden||this.suspended)return;
    this.watch();
    if(!this.active)return;
    if(this.offer&&!document.body.inert&&!this.held())this.showRecovery();
    if(this.shownLag!==this.lagging())this.status();
    if(diagnostics)this.sampleDiagnostics();
    if(this.presenceFrame!==undefined)return;
    const now=performance.now();
    if(!this.presenceDirty&&!this.overlay.needsPaint&&
       this.presenceSelection===this.editor.currentSelectionGeneration&&
       !(this.presenceDue&&now>=this.presenceDue)&&
       !(this.cursorCorrection&&now>=this.cursorCorrection&&!this.pending.length&&!this.received.length))return;
    if(this.composing||this.held()){
      if(!this.presenceHeld){this.presenceHeld=true;this.status()}
      return;
    }
    if(this.presenceHeld){this.presenceHeld=false;this.status()}
    this.presenceFrame=requestAnimationFrame(()=>{
      this.presenceFrame=undefined;
      if(!this.active||this.issue||document.hidden||this.suspended||this.composing||this.held())return;
      this.presenceDirty=false;
      this.presenceSelection=this.editor.currentSelectionGeneration;
      this.presenceDue=0;
      this.paintPresence();
    });
  }
  private paintPresence(){
    this.people();
    const p=this.editor.selection.focus;
    const t=this.name(p);
    if(!this.staging&&!this.pending.length&&!this.received.length&&!this.needsSync&&!this.review){
      const status=this.savedStatus(!!t);
      if(byId('co-status').textContent!==status){byId('co-status').textContent=status;byId('co-status').title=status}
    }
    if(!t||this.others.length<=1)this.cursorCorrection=0;
    if(!t&&this.previousCursor){this.send({type:'blur',room:this.room});this.previousCursor=undefined}
    if(!this.pending.length&&!this.received.length&&t&&this.others.length>1){
      const selected=this.editor.selection;
      const offset=this.flow.offset(t,p);
      const anchor=selected.kind==='text'&&this.name(selected.anchor)===t?this.flow.offset(t,selected.anchor):offset;
      const prev=this.previousCursor,now=performance.now();
      const moved=!prev||prev.target!==t||prev.offset!==offset||prev.anchor!==anchor;
      // Sample only the final position of a short burst. Edits and acknowledgements
      // use pump() independently and never wait for this display-only throttle.
      if(!prev||(moved?now-this.cursorSentAt>=350:this.cursorCorrection&&now>=this.cursorCorrection)){
        this.previousCursor={actor:this.actor,target:t,offset,anchor,base:this.seq};
        this.cursorSentAt=moved?now:-Infinity;
        this.cursorCorrection=0;
        this.send({type:'cursor',room:this.room,target:t,offset,anchor,base:this.seq});
      }else if(moved)this.presenceDue=this.cursorSentAt+350;
    }
    // Do not publish speculative coordinates. Only project them for local display.
    this.overlay.update(this.editor,this.flow,this.edition,this.seq,this.displayPeers(),this.others,this.aliases,t);
  }
  audit(){
    return {actor:this.actor,version:this.version,edition:this.edition,unsent:this.unsent.length,online:this.others.length,active:this.active,seq:this.seq,error:this.issue,ime:this.composing,busy:this.staging||this.held(),
      review:this.review?{at:this.review.at,target:this.review.target,stale:this.review.stale||this.review.at!==this.seq,submitting:this.review.submitting}:null,restored:this.restored,pending:this.pending.length,waiting:this.received.length,selection:structuredClone(this.editor.selection),
      undo:this.depth(false),redo:this.depth(true),texts:this.readAll(),events:structuredClone(this.events)};
  }
  point(t:string,i:number){return {...this.at(t,i),logical:this.flow.point(t,i)}}
}
