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
