import { must, submission, type Action, type Entry } from './live-model.js';

export type Rejection = { reason: string; id: string; head: number };
export type ReplayBatch = {
  entries: Entry[];
  head: number;
  mine: Set<string>;
  serial: number;
  remaining: Action[];
  reject?: Rejection;
};

export function acknowledged(sent: Action, confirmed: Action) {
  return sent.id === confirmed.id && JSON.stringify(sent) === JSON.stringify(submission(confirmed));
}

// A socket can redeliver a receipt while the IME or a dialog is holding the
// previous batch. Validate the entire sequence before updating either model.
// journal is the current edition only. A version switch starts at sequence 1.
export function collectReceipts(
  journal: Action[],
  incoming: Entry[],
  pending: Action[],
  actor: string,
  serial: number,
  reject?: Rejection,
): ReplayBatch | undefined {
  const entries: Entry[] = [];
  const mine = new Set<string>();
  const byId = pending.length ? new Map(pending.map((op) => [op.id, op])) : undefined;
  let head = journal.length;
  for (const entry of incoming) {
    const { seq, action } = entry;
    must(Number.isSafeInteger(seq) && seq > 0, 'SEQUENCE_GAP');
    if (seq <= head) {
      const prior = seq <= journal.length ? journal[seq - 1] : entries[seq - journal.length - 1].action;
      // Compare the complete committed witness, including any rebinding.
      must(prior.id === action.id && JSON.stringify(prior) === JSON.stringify(action), 'OP_CONFLICT');
      continue;
    }
    must(seq === head + 1, 'SEQUENCE_GAP');
    head = seq;
    entries.push(entry);
    if (action.actor !== actor) continue;
    const sent = byId?.get(action.id);
    if (sent) must(acknowledged(sent, action), 'OP_CONFLICT');
    mine.add(action.id);
    serial = Math.max(serial, Number(action.id.split('.')[1]));
  }
  if (reject && reject.head > head) return;
  const remaining = pending.filter((op) => !mine.has(op.id));
  if (reject) must(remaining[0]?.id === reject.id, 'UNKNOWN_REFUSAL');
  return { entries, head, serial, mine, remaining, reject };
}

// Ephemeral and socket-local. A disconnect discards incomplete transfers.
// Neither the document nor its acknowledgement frontier moves until the
// authenticated ready/restored envelope seals the exact interval.
export class HistoryInbox {
  private partial?:{edition:number,from:number,log:Entry[]};
  append(page:{edition:number,from:number,entries:Entry[]}) {
    const {edition,from,entries}=page;
    must(Number.isSafeInteger(edition)&&edition>=0&&Number.isSafeInteger(from)&&from>=0&&
      Array.isArray(entries)&&entries.length>0&&entries.length<=128,'SEQUENCE_GAP');
    const state=this.partial??{edition,from,log:[]};
    must(state.edition===edition&&state.from+state.log.length===from,'SEQUENCE_GAP');
    for(const [i,entry] of entries.entries())must(entry.seq===from+i+1&&entry.action,'SEQUENCE_GAP');
    state.log.push(...entries);
    this.partial=state;
  }
  finish(message:{edition:number,head:number,logFrom?:number,log?:Entry[]},from:number):Entry[]{
    const part=this.partial;
    if(message.logFrom===undefined){
      must(!part&&Array.isArray(message.log),'SEQUENCE_GAP');
      return message.log;
    }
    must(!message.log&&message.logFrom===from&&message.head===from+(part?.log.length??0)&&
      (!part||part.edition===message.edition&&part.from===from),'SEQUENCE_GAP');
    this.partial=undefined;
    return part?.log??[];
  }
}

// Commits made while this socket was catching up advance both frontiers.
// The restored branch length can differ from the original history version.
export function validRestoreHead(m:{logFrom?:number,restoredAt?:number,head:number,edition:number,historyHead:number}){
  if(m.restoredAt===undefined)return m.edition===m.historyHead;
  return m.logFrom===0&&Number.isSafeInteger(m.restoredAt)&&m.restoredAt>=0&&m.restoredAt<=m.head&&
    m.historyHead-m.edition===m.head-m.restoredAt;
}

// A remote burst can take longer to present than the normal one-frame
// collection window. Reuse the last observed paint cost only for the next
// burst, capped at two more frames. Never debounce a receipt that frees an
// outgoing operation. A pending timer keeps its original deadline.
const frameMs = 18;
export function receiptDelay(ack:boolean, pending:boolean, scheduled:boolean, sincePaint:number, paintMs:number, cadence=0) {
  if (ack) return 0;
  // Bind the cycle to the preceding paint. Later arrivals never extend it.
  // Keep the old render-cost guard for a slow frame or pending ACK.
  if (sincePaint < cadence) return Math.ceil(cadence - sincePaint);
  const window = Math.min(3 * frameMs, Math.max(frameMs, Math.ceil(paintMs)));
  if (!pending && !scheduled && sincePaint >= window) return 0;
  return sincePaint < window ? window : frameMs;
}

// A collection timer can expire just after a writer has published new SVG.
// Let that frame finish before doing another native replay. Only peer commits
// may yield, and only up to the original burst budget, even in a hidden tab.
// Never defer a self ACK or split model publication from its presentation.
export class ReceiptTimer {
  private timer?:ReturnType<typeof setTimeout>;
  private frame?:number;
  private yielded=false;
  constructor(private readonly drain:()=>void){}
  get scheduled(){return this.timer!==undefined}
  get awaitingPaint(){return this.frame!==undefined}
  inserted(){
    if(this.awaitingPaint)return;
    this.frame=requestAnimationFrame(()=>{
      this.frame=undefined;
      if(!this.yielded)return;
      this.cancel();
      this.timer=setTimeout(this.flush,0);
    });
  }
  cancel(){
    if(this.timer!==undefined)clearTimeout(this.timer);
    this.timer=undefined;
    this.yielded=false;
  }
  private readonly flush=()=>{
    this.cancel();
    this.drain();
  };
  later(delay:number,peerOnly=false){
    if(this.scheduled)return;
    if(!peerOnly){this.timer=setTimeout(this.flush,delay);return}
    const deadline=performance.now()+3*frameMs;
    this.timer=setTimeout(()=>{
      const remaining=deadline-performance.now();
      if(!this.awaitingPaint||remaining<=0)return this.flush();
      this.yielded=true;
      this.timer=setTimeout(this.flush,Math.ceil(remaining));
    },delay);
  }
}

// The journal reconstructs the complete document, including edits made by
// this actor in older windows. Only the grant's own undo/redo suffix belongs
// to this window. The server supplies a local sequence, not an actor serial.
export class RecoveryWindow {
  private prior?:Set<string>;
  private constructor(readonly sourceSha:string, readonly undoFrom:number, private readonly actor:string){}
  static ready(m:{recoveryBase?:boolean;sourceSha?:string;undoFrom?:number;head:number;actor:string},
      embedded:boolean,first:boolean,previous?:RecoveryWindow){
    if(m.recoveryBase!==true){
      must(!previous,'SESSION');
      return;
    }
    const {sourceSha,undoFrom,head,actor}=m;
    must(embedded&&typeof sourceSha==='string'&&/^[a-f0-9]{64}$/.test(sourceSha)&&
      Number.isSafeInteger(head)&&typeof undoFrom==='number'&&Number.isSafeInteger(undoFrom)&&
      undoFrom>=0&&undoFrom<=head,'SESSION');
    if(first)return new RecoveryWindow(sourceSha,undoFrom,actor);
    must(previous&&previous.actor===actor&&previous.sourceSha===sourceSha&&
      previous.undoFrom===undoFrom,'SESSION');
    return previous;
  }
  depth(stack:readonly {id:string}[],journal:readonly Action[]){
    if(!stack.length||journal.length<this.undoFrom)return 0;
    if(!this.undoFrom)return stack.length;
    if(!this.prior){
      this.prior=new Set();
      for(let i=0;i<this.undoFrom;i++){
        const op=journal[i];
        if(op.actor===this.actor)this.prior.add(op.group);
      }
    }
    // New writes append undo groups and clear redo. Travel transfers only
    // the top group, so inaccessible groups always form a stack prefix.
    if(this.prior.has(stack[stack.length-1].id))return 0;
    if(!this.prior.has(stack[0].id))return stack.length;
    let lo=0,hi=stack.length-1;
    while(lo+1<hi){
      const mid=(lo+hi)>>>1;
      if(this.prior.has(stack[mid].id))lo=mid;
      else hi=mid;
    }
    return stack.length-hi;
  }
}
