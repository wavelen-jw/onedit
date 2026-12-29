// Jobs for one room enter from its ordered mailbox. At most one job per lane
// crosses the worker boundary. No room or worker owns a port or a WebSocket.
import {Worker,MessageChannel} from 'node:worker_threads';
import {deflateRawSync} from 'node:zlib';
import {createCommitter,durations} from './workspace-commits.mjs';
import assert from 'node:assert/strict';

// Only the current, live recovery epoch. A worker can leave RAM without
// discarding a still-authenticated window's atom identities or undo groups.
// No tickets, draft state or pending requests are part of this mirror.
function epochCache(){
  const rooms=new Map(),roomLimit=64<<20,totalLimit=128<<20;
  let bytes=0,hits=0,refusals=0;
  function drop(id){
    const e=rooms.get(id);
    if(e){bytes-=e.weight;rooms.delete(id)}
  }
  function charge(id,e,growth){
    if(e.weight+growth>roomLimit||bytes+growth>totalLimit){
      // Leave other sessions alone. A hot worker can continue, but the
      // next cold entry must re-admit rather than guess the missing prefix.
      refusals++;drop(id);return false;
    }
    e.weight+=growth;bytes+=growth;return true;
  }
  function session(id,expect,hot){
    if(!expect){drop(id);return}
    const e=rooms.get(id);
    if(!e){
      if(hot)return;
      throw Error('SESSION_STALE');
    }
    if(e.head!==expect.head||e.edition!==expect.edition||e.revision!==expect.revision||
        e.digest!==expect.digest||e.fileSha!==expect.fileSha||e.memberSha!==expect.memberSha){
      drop(id);throw Error('SESSION_STALE');
    }
    if(hot)return;
    hits++;
    return {head:e.head,edition:e.edition,bytes:e.bytes,continued:e.continued,blocks:e.blocks,tail:e.tail.map(s=>JSON.parse(s))};
  }
  function committed(id,expect,m,write){
    if(m.error){
      if(m.error==='SESSION_STALE')drop(id);
      return;
    }
    const stamp=m.value.stamp;
    if(!stamp)return;
    let e=rooms.get(id);
    if(!expect){
      if(write||stamp.revision!==0||stamp.edition!==stamp.head)return;
      const seed=m.epoch;
      if((stamp.edition||seed!==undefined)&&(!(seed instanceof Uint8Array)||!seed.byteLength))return;
      e={weight:0,blocks:[],tail:[],tailWeight:0,fileSha:stamp.fileSha,memberSha:stamp.memberSha};
      rooms.set(id,e);
      if(!charge(id,e,1024+(seed?.byteLength??0)+(m.continued?2*JSON.stringify(m.continued).length:0)))return;
      e.continued=m.continued;
      e.expanded=seed?.byteLength??0;
      if(seed)e.bytes=Uint8Array.from(seed);
    }else{
      if(!e)return;
      if(m.epoch!==undefined||stamp.edition!==e.edition||stamp.fileSha!==e.fileSha||
          stamp.memberSha!==e.memberSha||stamp.head!==e.head+Number(write)||
          stamp.revision!==e.revision+Number(write)||(!write&&stamp.digest!==e.digest)){
        drop(id);return;
      }
      if(!write)return;
      const entry=m.value.result.entry;
      if(entry.seq!==stamp.revision){drop(id);return}
      // Detach canonical worker results from the transport. Never retain
      // the incoming action or append a duplicate acknowledgement.
      const text=JSON.stringify(entry.action),weight=text.length*2+128;
      // A long highly compressible epoch still has to fit the worker when
      // decoded. Limit the expanded JSON stream as well as retained bytes.
      e.expanded+=Buffer.byteLength(text)+3;
      if(e.expanded>roomLimit){refusals++;drop(id);return}
      if(e.tail.length===255||e.tailWeight+weight>=256*1024){
        const raw='['+[...e.tail,text].join(',')+']';
        // Avoid expensive compression of a single large media command.
        const packed=deflateRawSync(raw,{level:weight>512*1024?0:1});
        if(!charge(id,e,packed.byteLength+256-e.tailWeight))return;
        e.blocks.push(Uint8Array.from(packed));e.tail=[];e.tailWeight=0;
      }else{
        if(!charge(id,e,weight))return;
        e.tail.push(text);e.tailWeight+=weight;
      }
    }
    e.head=stamp.head;e.edition=stamp.edition;e.revision=stamp.revision;e.digest=stamp.digest;
  }
  return {session,drop,committed,
    sweep:keep=>{if(keep)for(const id of rooms.keys())if(!keep(id))drop(id)},
    clear(){rooms.clear();bytes=0},
    stats:()=>({rooms:rooms.size,bytes,hits,refusals,roomLimit,totalLimit})
  };
}

// Match the complete response to its source job before touching the writer.
// Duplicates and per-row refusals do not advance the durable chain.
function checkedWrites({id,job},m){
  const accepted=[];
  if(job.kind==='submit'&&!m.error){
    const responses=job.batch?m.value.result.items:[m.value.result];
    assert(responses.length===(job.batch?.length??1));
    for(const [i,result] of responses.entries()){
      if(result.error||result.duplicate)continue;
      const action=job.hostEdit?result.entry.action:(job.batch?.[i]??job).action;
      if(job.hostEdit)assert(action.actor===job.actor&&action.hostReceipt===job.hostEdit.receipt);
      const record=m.records?.[accepted.length],seq=job.expect.head+accepted.length+1;
      assert(record?.room===id&&record.row.seq===seq&&record.row.parent===seq-1);
      assert(record.previous===(accepted.at(-1)?.record.next??job.expect.digest));
      assert(record.row.op===action.id&&action.id===result.entry.action.id);
      assert(result.entry.seq===job.expect.revision+accepted.length+1);
      accepted.push({record,entry:result.entry});
    }
  }
  assert(accepted.length===(m.records?.length??0));
  if(accepted.length){
    const stamp=m.value.stamp,record=accepted.at(-1).record;
    assert(stamp.head===record.row.seq&&record.next===stamp.digest);
    assert(stamp.edition===job.expect.edition&&stamp.revision===accepted.at(-1).entry.seq);
  }
  return accepted;
}

// Jobs are already serialized per room. FIFO within each class, at most
// eight hot submissions while background work is eligible. After a 100 ms
// wait, schedule an older cold job after 4 hot jobs, even if the cold queue
// stays full. A blocked export or open cannot take the reserved slot.
export function nextLaneJob(w,ready,now,totals){
  const high=w.jobs.findIndex(t=>t.job.kind==='submit'&&w.cache.has(t.id));
  const low=w.jobs.findIndex(t=>ready(t)&&(t.job.kind!=='submit'||!w.cache.has(t.id)));
  if(high<0&&low<0)return -1;
  if(high<0||low<0){w.ahead=0;return high<0?low:high}
  const aged=w.ahead>=4&&w.jobs[low].at<=w.jobs[high].at&&now-w.jobs[low].at>=100;
  if(w.ahead>=8||aged){
    if(aged&&w.ahead<8)totals.aged++;
    w.ahead=0;
    return low;
  }
  w.ahead++;
  if(high)totals.priority++;
  return high;
}

export function createPool({home,identity,storagePin,reserveMiB,files,workers,maxDocs,residentTarget=maxDocs,maxBytes,idleMs,limit,
    warmIdleMs=0,warmReserveMiB=256,warmRssMiB=768}){
  const warmup={idleMs:warmIdleMs,reserveMiB:warmReserveMiB,rssMiB:warmRssMiB,
    prestarts:0,skipped:0,reuses:0,pressureRetired:0,idleRetired:0};
  // Only the opt-in, speculative worker uses this budget. Never deny an
  // ordinary authenticated request or raise the configured worker limit.
  // Leave additional space before launch for the isolate and verified WASM.
  function hasHeadroom(starting=false){
    const mib=1024*1024,extra=starting?96:0;
    try{
      const available=process.availableMemory(),rss=process.memoryUsage.rss();
      return Number.isFinite(available)&&available>=(warmReserveMiB+extra)*mib&&
        rss>0&&rss+extra*mib<=warmRssMiB*mib;
    }catch{return false}
  }
  const lanes=Array.from({length:workers},(_,i)=>({
    target:Math.floor(residentTarget/workers)+(i<residentTarget%workers?1:0),
    limit:Math.floor(maxDocs/workers)+(i<maxDocs%workers?1:0),
    rooms:new Set(),cache:new Map(),jobs:[],active:null,worker:null,starting:false,retiring:false,
    last:0,ahead:0,weight:0,wasmBytes:0,heapBytes:0,ready:false,standby:false
  }));
  const commits=createCommitter(home,identity,reserveMiB);
  const epochs=epochCache(),stages=durations();
  // An idle eviction can still be checkpointing after its hot-cache
  // hint was removed. Fence that lane until it confirms native release.
  const owners=new Map(),compacting=new Map();
  function compact(w,worker,{room:id,base}){
    if(stopping||w.retiring||!w.cache.has(id)||owners.get(id)!==w)return;
    if(pending.has(id)||compacting.has(id)){
      worker.postMessage({compacted:id,retry:true});return;
    }
    // The worker stays available to unrelated rooms. Fence ONLY this
    // room until the receipt (or cache invalidation) is enqueued first.
    const record={room:id,maintenance:true,base,row:{seq:base.seq},next:base.proof};
    const barrier=commits.append(record,0,true).then(()=>{
      bases.completed++;
      if(w.worker===worker&&!w.retiring)worker.postMessage({compacted:id,proof:base.proof});
    }).catch(()=>{
      bases.failed++;
      if(w.worker===worker&&!w.retiring&&w.cache.delete(id))worker.postMessage({expire:[id],aborted:true});
    }).finally(()=>compacting.delete(id));
    compacting.set(id,barrier);
  }
  const affinity=new Map(),pending=new Set();
  let stopping=false,turn=0,scheduled;
  const bases={completed:0,failed:0,inline:0};
  const totals={rerouted:0,starts:0,exits:0,failures:0,evictions:0,warm:0,cold:0,completed:0,
    peakExports:0,peakOpening:0,peakResident:0,peakQueued:0,priority:0,aged:0,maxWaitMs:0,elapsedMs:0,submitMs:0,openMs:0,kinds:{}};
  function laneFor(id){
    let w=affinity.get(id);
    if(w)return w;
    if((w=owners.get(id))){
      affinity.set(id,w);w.rooms.add(id);
      return w;
    }
    // Small workspaces need at most two lanes. Grow lazily as active rooms
    // arrive, preserving the original lane for every already assigned room.
    const step=Math.min(8,lanes.at(-1).limit);
    const width=Math.min(workers,Math.max(2,Math.ceil((affinity.size+1)/step)));
    const first=turn++%width;
    w=lanes[first];
    for(let j=1;j<width;j++){
      const other=lanes[(first+j)%width];
      const load=other.rooms.size/other.limit,current=w.rooms.size/w.limit;
      if(load<current||load===current&&other.standby&&!other.retiring&&!w.standby)w=other;
    }
    affinity.set(id,w);w.rooms.add(id);
    return w;
  }
  function resident(){return lanes.reduce((n,w)=>n+w.cache.size,0)}
  function stats(){
    return {...totals,stages:stages.read(),bases:{...bases},commits:commits.stats(),epochs:epochs.stats(),kinds:{...totals.kinds},workers:lanes.filter(w=>w.worker).length,
      warmup:{...warmup,ready:lanes.filter(w=>w.ready&&!w.retiring).length,
        standby:lanes.filter(w=>w.ready&&w.standby&&!w.retiring).length},
      maxWorkers:workers,maxResident:maxDocs,residentTarget,bytesPerWorker:maxBytes,
      resident:resident(),pending:pending.size,
      lanes:lanes.map(w=>({rooms:w.rooms.size,resident:w.cache.size,queued:w.jobs.length,
        busy:!!w.active,weight:w.weight,wasmBytes:w.wasmBytes,heapBytes:w.heapBytes}))};
  }
  function finish(task,err,result){
    pending.delete(task.id);
    if(err)task.reject(Error(err));
    else task.resolve(result);
  }
  function rememberCommitted({job,id},m,accepted){
    // Only after the durable acknowledgement. This optional mirror must
    // not turn an accepted write into a rejection if compression fails.
    if(job.transient&&!stopping){
      try{
        if(!job.batch)epochs.committed(id,job.expect,m,accepted.length===1);
        else if(!accepted.length)epochs.committed(id,job.expect,m,false);
        else{
          let expect=job.expect;
          for(const {record,entry} of accepted){
            const stamp={...m.value.stamp,head:record.row.seq,digest:record.next,revision:entry.seq};
            epochs.committed(id,expect,{value:{stamp,result:{entry}}},true);
            expect=stamp;
          }
        }
      }catch{epochs.drop(id)}
    }
  }
  function scheduleBase(w,id,accepted,head){
    for(const {record} of accepted)if(record.base){
      if(record.base.seq<record.row.seq)bases.completed++;
      else bases.inline++;
    }
    if(!accepted.some(x=>x.record.prepareBase)||!w.worker||w.retiring||!w.cache.has(id))return;
    // Optional checkpoint. The committed rows are authoritative even on exit.
    try{w.worker.postMessage({prepare:id,head})}catch{}
  }
  // The room keeps its pending slot while unrelated rooms use the worker.
  // Only a matched SQLite receipt lets us publish, cache or start a checkpoint.
  async function publish(w,task,m){
    const {id,job}=task;
    let accepted;
    try{
      accepted=checkedWrites(task,m);
      if(accepted.length){
        const record=accepted.at(-1).record;
        const drained=lanes.every(l=>l.active?.job.kind!=='submit'&&!l.jobs.some(t=>t.job.kind==='submit'));
        await commits.append(accepted.length>1?{...record,prefix:m.records.slice(0,-1)}:record,job.until,drained);
      }
    }catch(e){
      // Invalidate the speculative copy before another request for this room.
      // If the channel itself fails, retire the lane rather than reuse the copy.
      if(job.transient&&e.message!=='EXPIRED')epochs.drop(id);
      if(w.worker&&!w.retiring&&w.cache.delete(id)){
        try{w.worker.postMessage({expire:[id],aborted:true})}
        catch{void retire(w,true)}
      }
      finish(task,e.message==='EXPIRED'?'EXPIRED':'OFFLINE');
      return;
    }
    if(accepted.length)scheduleBase(w,id,accepted,m.value.stamp.head);
    rememberCommitted(task,m,accepted);
    finish(task,m.error,m.value);
  }
  function retire(w,force=false){
    const worker=w.worker;
    if(!worker)return Promise.resolve();
    if(force){w.retiring=true;void worker.terminate()}
    else if(!w.retiring){w.retiring=true;worker.postMessage({stop:true})}
    return w.done;
  }
  async function spawn(w,standby=false){
    const boot=performance.now();
    w.starting=true;w.standby=standby;w.last=Date.now();
    try{
      // Overlap isolate/module loading with the single verified compile.
      // The startup port never carries jobs. Nothing can open a document
      // until the worker has received and checked the pinned module.
      const {port1,port2}=new MessageChannel();
      const worker=new Worker(new URL('./workspace-room.mjs',import.meta.url),{
        workerData:{home,identity,storagePin,reserveMiB,pooled:true,corePort:port2,maxDocs:w.limit,target:w.target,maxBytes},
        transferList:[port2],
        resourceLimits:{maxYoungGenerationSizeMb:8}
      });
      w.worker=worker;totals.starts++;
      // An exit, including an intentional fault test, fences the old thread.
      // Its one in-flight job is ambiguous. Queued jobs never reached it.
      worker.once('error',()=>{w.crashed=true});
      w.done=new Promise(done=>worker.once('exit',code=>{
        totals.exits++;
        if(w.crashed||(!w.retiring&&code!==0))totals.failures++;
        for(const [id,lane] of owners)if(lane===w)owners.delete(id);
        w.cache.clear();w.weight=w.wasmBytes=w.heapBytes=0;
        w.worker=null;w.ready=w.standby=w.retiring=w.crashed=false;w.ahead=0;
        if(w.active){finish(w.active,'OFFLINE');w.active=null}
        done();wake();
      }));
      worker.on('message',m=>{
        if(w.worker!==worker)return;
        for(const id of m.evicted){
          if(owners.get(id)===w)owners.delete(id);
          if(w.cache.delete(id))totals.evictions++;
        }
        w.weight=m.weight;w.wasmBytes=m.wasmBytes;w.heapBytes=m.heapBytes;
        if(m.ready){
          w.ready=true;
          stages.add('workerReady',performance.now()-boot);
        }
        if(m.base==='failed')bases.failed++;
        if(m.maintenance)compact(w,worker,m.maintenance);
        if(m.id===null)return;
        const task=w.active;
        if(!task||task.id!==m.id){void retire(w,true);return}
        if(m.resident&&task.job.transient)owners.set(m.id,w);
        if(m.resident)w.cache.set(m.id,Date.now());
        else w.cache.delete(m.id);
        w.last=Date.now();w.active=null;
        totals.peakResident=Math.max(totals.peakResident,resident());
        totals[m.hit?'warm':'cold']++;totals.completed++;
        totals.elapsedMs+=m.workMs??0;
        const kind=task.job.kind;
        if(!m.error){
          if(m.entryTimings){
            for(const name of ['sourceInspect','sourceRegister','sourceRestore'])
              stages.add(name,m.entryTimings[name]);
          }
          if(kind==='enter'||kind==='start'){
            const stage=kind==='start'?'new':'existing';
            stages.add(stage+'Queue',task.sent-task.at);
            stages.add(stage+'Load',m.loadMs);
            stages.add(stage+'Work',m.workMs);
            if(kind==='enter'){
              stages.add(m.hit?'existingHit':'existingCold',performance.now()-task.at);
              commits.warm();
            }
          }
        }
        if(kind==='submit'){
          totals.submitMs+=m.workMs??0;
          for(const row of task.job.batch??[task.job])stages.add('mailbox',row.mailboxMs);
          stages.add('queue',task.sent-task.at);
          stages.add('dispatch',m.began-task.sent);
          stages.add('return',performance.now()-m.finished);
          stages.add('work',m.finished-m.began);
          stages.add('cpu',m.cpuMs);
          if(m.cpuMs!==undefined)stages.add('nonCpu',Math.max(0,m.finished-m.began-m.cpuMs));
        }
        totals.openMs+=m.loadMs??0;
        totals.kinds[kind]=(totals.kinds[kind]??0)+1;
        void publish(w,task,m);
        if(expensive(task)||kind==='start')wake();else pump(w);
      });
      try{
        const start=performance.now();
        const core=await files.core();
        stages.add('coreReady',performance.now()-start);
        if(w.worker===worker)port1.postMessage(core);
      }catch(e){
        if(w.worker===worker)await retire(w,true);
        throw e;
      }finally{port1.close()}
    }catch{
      totals.failures++;
      for(const task of w.jobs.splice(0))finish(task,'OFFLINE');
    }finally{w.starting=false;pump(w)}
  }
  // Exports verify a full HWPX and reopen it. Keep at most one such job
  // in flight instead of blocking all active editors on a burst of saves.
  // Opening new documents also leaves a lane free on multi-lane servers.
  const expensive=t=>t&&['save','version','restore'].includes(t.job.kind);
  function wake(){
    const waiting=lanes.filter(w=>w.jobs.length&&!w.active);
    waiting.sort((a,b)=>a.jobs[0].at-b.jobs[0].at);
    for(const w of waiting)pump(w);
  }
  function pump(w){
    if(stopping||w.starting||w.retiring||w.active||!w.jobs.length)return;
    if(!w.worker){void spawn(w);return}
    const exporting=lanes.some(l=>expensive(l.active));
    const opening=lanes.filter(l=>l.active?.job.kind==='start').length;
    const openLimit=Math.max(1,workers-1);
    const ready=t=>!(expensive(t)&&exporting)&&!(t.job.kind==='start'&&opening>=openLimit);
    const now=performance.now(),next=nextLaneJob(w,ready,now,totals);
    if(next<0)return;
    const [task]=w.jobs.splice(next,1);
    totals.maxWaitMs=Math.max(totals.maxWaitMs,now-task.at);
    w.active=task;
    if(expensive(task))totals.peakExports=Math.max(totals.peakExports,lanes.filter(l=>expensive(l.active)).length);
    if(task.job.kind==='start')totals.peakOpening=Math.max(totals.peakOpening,opening+1);
    const {id,job}=task;
    let session;
    if(job.transient){
      try{session=epochs.session(id,job.expect,w.cache.has(id))}
      catch{
        epochs.drop(id);w.active=null;finish(task,'SESSION_STALE');
        queueMicrotask(wake);return;
      }
    }
    // Upload buffers are allocated once by the gateway, never pooled slabs.
    if(w.standby){w.standby=false;warmup.reuses++}
    task.sent=performance.now();
    try{w.worker.postMessage(session?{id,job,session}:{id,job},job.kind==='start'?[job.bytes.buffer]:[])}
    catch{w.active=null;finish(task,'OFFLINE');void retire(w,true)}
  }
  function run(id,job){
    assert(!pending.has(id),'MULTIPLE_WRITERS');
    if(stopping||pending.size>=limit)return Promise.reject(Error(stopping?'OFFLINE':'CAPACITY'));
    let w=laneFor(id);
    // A cold room can skip a blocked lane. A hot room may move only when
    // the previous lane is doing a full document job for a different room.
    // pending excludes any unacknowledged writer for this room.
    if(!owners.has(id)&&w.active&&(expensive(w.active)||w.active.job.kind==='start'||!w.cache.has(id))&&job.kind==='submit'){
      const free=lanes.find(l=>l!==w&&!l.active&&!l.jobs.length&&!l.retiring&&!l.starting&&l.worker);
      if(free){
        if(w.cache.delete(id))w.worker.postMessage({expire:[id]});
        w.rooms.delete(id);free.rooms.add(id);affinity.set(id,free);w=free;totals.rerouted++;
      }
    }
    pending.add(id);
    totals.peakQueued=Math.max(totals.peakQueued,pending.size);
    return new Promise((resolve,reject)=>{
      const task={id,job,resolve,reject,at:performance.now()};
      const enqueue=()=>{
        if(stopping){finish(task,'OFFLINE');return}
        w.jobs.push(task);pump(w);
      };
      const barrier=compacting.get(id);
      if(barrier)void barrier.then(()=>{
        stages.add('maintenanceFence',performance.now()-task.at);
        enqueue();
      });else enqueue();
    });
  }
  function evict(w,ids){
    // Invalidate the hot hint now. The worker receives this message after
    // its current job and before any future acquisition from this lane.
    // Its reply updates memory weights; count each eviction only once.
    if(!ids.length)return;
    for(const id of ids)if(w.cache.delete(id))totals.evictions++;
    // Reclaim can precede a sweep while an idle prefix is in flight.
    // Skip the competing optional checkpoint. The journal is durable.
    const safe=ids.filter(id=>!compacting.has(id));
    if(safe.length)w.worker.postMessage({expire:safe});
    if(safe.length!==ids.length)
      w.worker.postMessage({expire:ids.filter(id=>compacting.has(id)),aborted:true});
  }
  function sweep(now,keepEpoch){
    if(stopping)return;
    epochs.sweep(keepEpoch);
    // First observe the usual room timeout. A standby lane keeps only
    // the validated Core and the empty isolate, never idle documents.
    let retained,available;
    for(const w of lanes){
      if(!w.worker||w.retiring)continue;
      if(!w.active&&!w.jobs.length&&(w.standby||w.last+idleMs<=now)&&
          ![...w.rooms].some(id=>pending.has(id)||compacting.has(id))){
        if(!warmIdleMs||retained||w.last+warmIdleMs<=now){
          if(w.standby)warmup.idleRetired++;
          void retire(w);continue;
        }
        available??=hasHeadroom();
        if(!available||w.wasmBytes+w.heapBytes>maxBytes){
          warmup.pressureRetired++;
          void retire(w);continue;
        }
        retained=w;w.standby=true;
      }
      // One busy room must not pin idle siblings. Pending covers queued
      // jobs, the current job and responses awaiting durable publication.
      const expire=[];
      for(const [id,time] of w.cache)if(time+idleMs<=now&&!pending.has(id)&&!compacting.has(id))expire.push(id);
      // Prefer recent work over keeping the extra slots warm until full
      // expiry. Never race a queued job, durable commit or checkpoint.
      const excess=w.cache.size-expire.length-w.target;
      if(excess>0){
        const quiet=now-Math.ceil(idleMs/3);
        // Cache order is independent of use order in this process.
        const older=[...w.cache].filter(([id,time])=>time<=quiet&&time+idleMs>now&&
          !pending.has(id)&&!compacting.has(id)).sort((a,b)=>a[1]-b[1]);
        for(const [id] of older.slice(0,excess))expire.push(id);
      }
      evict(w,expire);
    }
    if(!pending.size&&!compacting.size&&lanes.every(w=>!w.worker||w.retiring||w.standby)&&!commits.idle())void commits.stop();
  }
  // A pool slot remains pending until durable publication. Do not add a
  // scheduling delay to a room with no competing work.
  function competing(id){
    return pending.size>(pending.has(id)?1:0);
  }
  return {run,stats,sweep,competing,
    prime(){
      if(!warmIdleMs||scheduled||stopping||lanes.some(w=>w.worker||w.starting))return;
      if(!hasHeadroom(true)){warmup.skipped++;return}
      // Hand the checked listener to its caller first. Immediate demand
      // owns the normal lane and supersedes the hint. Later demand uses
      // that same lane even if its worker is still starting.
      scheduled=setImmediate(()=>{
        scheduled=undefined;
        if(stopping||pending.size||lanes.some(w=>w.worker||w.starting))return;
        if(!hasHeadroom(true)){warmup.skipped++;return}
        warmup.prestarts++;void spawn(lanes[0],true);
      });
      scheduled.unref();
    },
    get standby(){return !pending.size&&lanes.some(w=>w.standby&&!w.retiring)&&lanes.every(w=>!w.worker||w.retiring||w.standby)},
    get idle(){return commits.idle()&&!pending.size&&!lanes.some(w=>w.worker||w.starting)},
    forget(id,parked=false){
      if(!parked)epochs.drop(id);
      const w=affinity.get(id);
      if(!w)return;
      assert(!pending.has(id));
      if(w.worker&&!w.retiring&&w.cache.has(id))evict(w,[id]);
      w.rooms.delete(id);affinity.delete(id);
    },
    async stopWorker(id){const w=affinity.get(id);if(w)await retire(w,true)},
    async close(){
      stopping=true;if(scheduled)clearImmediate(scheduled);epochs.clear();
      for(const w of lanes)for(const job of w.jobs.splice(0))finish(job,'OFFLINE');
      await Promise.all(compacting.values());
      await Promise.all(lanes.map(w=>retire(w)));
      await commits.stop();affinity.clear();owners.clear();
      for(const w of lanes)w.rooms.clear();
    }
  };
}
