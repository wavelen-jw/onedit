// Replay data contains only committed entries. Actor-specific tickets, keys,
// serial numbers and private recovery material never enter the page cache.
const pageEntries=128, pageBytes=256*1024, cacheBytes=1024*1024;
export function historyPages(){
  const cache=new Map();
  let size=0, epoch;
  return {
    clear(){cache.clear();size=0},
    get weight(){return size},
    read(log,edition,from){
      if(epoch!==edition){this.clear();epoch=edition}
      if(!Number.isSafeInteger(from)||from<0||from>=log.length)throw Error('SEQUENCE_GAP');
      const hit=cache.get(from);
      if(hit&&hit.end<=log.length)return hit;
      const rows=[];
      let bytes=0;
      for(let i=from;i<log.length&&rows.length<pageEntries;i++){
        const entry=log[i];
        if(entry.seq!==i+1)throw Error('SEQUENCE_GAP');
        const row=JSON.stringify(entry),n=Buffer.byteLength(row)+1;
        // A media command is bounded at admission and remains indivisible.
        if(rows.length&&bytes+n>pageBytes)break;
        rows.push(row);bytes+=n;
        if(bytes>=pageBytes)break;
      }
      const end=from+rows.length;
      const frame='{"type":"historyPart","edition":'+edition+',"from":'+from+',"entries":['+rows.join(',')+']}';
      const page={end,frame};
      // Even a tiny cached page has object and Map overhead. Count strings
      // as UTF-16 and never retain a large, one-off clipboard payload.
      const weight=frame.length*2+256;
      if(weight<=cacheBytes){
        while(size+weight>cacheBytes){
          const k=cache.keys().next().value;
          size-=cache.get(k).weight;cache.delete(k);
        }
        cache.set(from,{...page,weight});size+=weight;
      }
      return page;
    }
  };
}

const transient=new Set(['cursor','blur','online']);
// A slow socket holds one history page. No reservation survives a failed
// send, timeout, close or a second invocation of the write callback.
export function sendFrame(s,frame,type,next){
  if(s.readyState!==1)return;
  if(s.bufferedAmount>128*1024&&transient.has(type))return;
  if(s.bufferedAmount>2*1024*1024){s.terminate();return}
  const release=s.reserve(Buffer.byteLength(frame),'frames');
  if(!release){if(!transient.has(type))s.terminate();return}
  let finished=false;
  const close=()=>done(true);
  const timer=next?setTimeout(()=>{done(true);s.terminate()},15000):undefined;
  function done(error){
    if(finished)return;
    finished=true;
    if(timer){clearTimeout(timer);s.off('close',close)}
    release();
    if(error){if(s.readyState===1)s.terminate();return}
    if(next&&s.readyState===1)next();
  }
  if(next)s.once('close',close);
  try{s.send(frame,done)}catch{done(true)}
}

// One mailbox operation fetches one page. Do not await a socket in the
// mailbox. A concurrent commit is picked up from the journal at the next
// frontier, so no unbounded per-socket queue of live edits is needed.
export function streamHistory(s,from,edition,{admit,read,current,finish}){
  if(s.catchingUp){s.terminate();return}
  s.catchingUp=true;
  const more=()=>admit(async()=>{
    if(!current(s,edition))throw Error('OFFLINE');
    const {page,serial}=await read(s,from);
    if(!current(s,edition))throw Error('OFFLINE');
    if(!page){
      s.catchingUp=false;
      finish(serial);
      return;
    }
    if(page.end<=from)throw Error('SEQUENCE_GAP');
    from=page.end;
    sendFrame(s,page.frame,'historyPart',more);
  }).catch(()=>s.terminate());
  void more();
}

// Limit a turn to 24 KiB of ordinary input (six <=4 KiB messages).
// A receipt and authorization decision remain separate for each edit.
export const maxPeerWrites=6;
// A link owner has no deadline (zero). Its presence in a group must never
// mask a guest expiry between staging and durable publication.
export function batchDeadline(rows){
  let earliest=0;
  for(const {until} of rows)if(until&&(!earliest||until<earliest))earliest=until;
  return earliest;
}

// Room-local HTTP and socket operations share this queue. A failed command
// must release its own reservation and leave later requests runnable.
export function roomMailbox({reserve,maxCommandBytes,closed,generation,settled}){
  let inflight=0,queuedBytes=0,tail=Promise.resolve(),waiting;
  const admit=(work,bytes=0,group)=>{
    // Only one expanded media operation may occupy this mailbox on its own.
    // Charge the expanded action to the shared worker budget.
    if(closed()||inflight>=256||bytes>maxCommandBytes||queuedBytes+bytes>Math.max(8*1024*1024,bytes))return Promise.reject(Error('CAPACITY'));
    const release=bytes?reserve(bytes,'edits'):null;
    if(bytes&&!release)return Promise.reject(Error('CAPACITY'));
    const at=generation();
    inflight++;queuedBytes+=bytes;
    // Only adjacent requests already waiting in this mailbox share a turn.
    // No timer, no crossing a command, reset, repeated writer or started job.
    const finish=()=>{inflight--;queuedBytes-=bytes;release?.()};
    if(group&&waiting?.work===work&&waiting.at===at&&waiting.items.length<group.limit&&
        !waiting.keys?.has(group.key)){
      waiting.items.push(group.item);
      waiting.keys?.add(group.key);
      waiting.releases.push(finish);
      return waiting.job;
    }
    const current=waiting=group?{work,at,items:[group.item],releases:[finish],
      keys:group.key===undefined?undefined:new Set([group.key])}:undefined;
    // A new burst from several live editors can span multiple socket
    // callbacks in this poll. Let those callbacks join the first turn;
    // never add a timer, or yield behind an already queued request.
    // Two check-phase callbacks span one complete I/O poll, even if
    // this message was the last event in the current poll.
    const start=group?.poll&&inflight===1
      ?new Promise(resolve=>setImmediate(()=>setImmediate(resolve))):tail;
    const job=start.then(()=>{
      if(waiting===current)waiting=undefined;
      if(closed()||at!==generation())throw Error('OFFLINE');
      return current?work(current.items):work();
    }).finally(()=>{
      if(current)for(const done of current.releases)done();
      else finish();
      settled();
    });
    if(current)current.job=job;
    tail=job.catch(()=>{});
    return job;
  };
  return {admit,downloads:(work,item,limit)=>admit(work,0,{item,limit}),get inflight(){return inflight},get tail(){return tail}};
}

// Only compact unformatted text submissions are eligible for a shared turn.
// Permission and edition are checked again at the front of the mailbox.
export function groupableWrite(action,weight){
  return weight<=4096&&action.type==='write'&&action.reviewAt===undefined&&
    !Object.hasOwn(action,'format')&&!Object.hasOwn(action,'paste')&&
    typeof action.text==='string'&&action.text.length<=128&&!/[\r\n\u2028\u2029]/u.test(action.text)&&
    Array.isArray(action.cut)&&action.cut.length<=64;
}

// One sample per durable plain-text turn. Elapsed time starts at this
// room's mailbox and includes lane wait, engine work and the SQLite receipt.
// Ignore the current group when counting requests still waiting behind it.
// Keep only a coarse, short-lived level here, never in a journal entry.
export function writePressure(){
  let level=0,quiet=0,last=-Infinity;
  function current(now){
    if(now-last>=2000)level=quiet=0;
    return level;
  }
  function sample(receivedAt,now,waiting){
    current(now);
    last=now;
    const ms=now-receivedAt;
    const next=ms>=140||waiting>=8?2:ms>=40||waiting>=3?1:0;
    if(next>level){level=next;quiet=0}
    else if(level===2?ms>=90||waiting>=5:!level||ms>=25||waiting>=2)quiet=0;
    else if(++quiet===2){level--;quiet=0}
    return level;
  }
  return {current,sample};
}

// A refusal consumes no revision. A repeated receipt can only acknowledge
// an existing revision. Verify the entire response before sending any row.
export function validBatchReceipts(items,batch,start,edition,view){
  if(!Array.isArray(items)||items.length!==batch.length||!view||view.edition!==edition)return false;
  let head=start;
  for(const [i,row] of items.entries()){
    if(typeof row?.error==='string'&&!row.entry)continue;
    const entry=row?.entry;
    if(!entry||entry.action?.id!==batch[i].action.id||row.error!==undefined||!Number.isSafeInteger(entry.seq))return false;
    if(row.duplicate){
      if(entry.seq<1||entry.seq>head)return false;
    }else if(entry.seq!==++head)return false;
  }
  return view.revision===head;
}

// One socket flush per peer. Keep reservations, callbacks and wire order per
// frame, including the exact head each refusal saw before the next row.
export function deliverBatch(sockets,active,items,start,publish,reject){
  let head=start;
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
