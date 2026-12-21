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
