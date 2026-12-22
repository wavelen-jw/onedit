// Jobs for one room enter from its ordered mailbox. At most one job per lane
// crosses the worker boundary. No room or worker owns a port or a WebSocket.
import {Worker} from 'node:worker_threads';
import {createCommitter} from './workspace-commits.mjs';
import assert from 'node:assert/strict';

export function createPool({home,identity,storagePin,reserveMiB,files,workers,maxDocs,maxBytes,idleMs,limit}){
  const lanes=Array.from({length:workers},(_,i)=>({
    limit:Math.floor(maxDocs/workers)+(i<maxDocs%workers?1:0),
    rooms:new Set(),cache:new Map(),jobs:[],active:null,worker:null,starting:false,retiring:false,
    last:0,ahead:0,weight:0,wasmBytes:0,heapBytes:0
  }));
  const commits=createCommitter(home,identity,reserveMiB);
  const affinity=new Map(),pending=new Set();
  let stopping=false,turn=0;
  const totals={rerouted:0,starts:0,exits:0,failures:0,evictions:0,warm:0,cold:0,completed:0,
    peakExports:0,peakOpening:0,peakResident:0,peakQueued:0,priority:0,maxWaitMs:0,elapsedMs:0,submitMs:0,openMs:0,kinds:{}};
  function laneFor(id){
    let w=affinity.get(id);
    if(w)return w;
    // Small workspaces need at most two lanes. Grow lazily as active rooms
    // arrive, preserving the original lane for every already assigned room.
    const step=Math.min(8,lanes.at(-1).limit);
    const width=Math.min(workers,Math.max(2,Math.ceil((affinity.size+1)/step)));
    const first=turn++%width;
    w=lanes[first];
    for(let j=1;j<width;j++){
      const other=lanes[(first+j)%width];
      if(other.rooms.size/other.limit<w.rooms.size/w.limit)w=other;
    }
    affinity.set(id,w);w.rooms.add(id);
    return w;
  }
  function resident(){return lanes.reduce((n,w)=>n+w.cache.size,0)}
  function stats(){
    return {...totals,commits:commits.stats(),kinds:{...totals.kinds},workers:lanes.filter(w=>w.worker).length,
      maxWorkers:workers,maxResident:maxDocs,bytesPerWorker:maxBytes,
      resident:resident(),pending:pending.size,
      lanes:lanes.map(w=>({rooms:w.rooms.size,resident:w.cache.size,queued:w.jobs.length,
        busy:!!w.active,weight:w.weight,wasmBytes:w.wasmBytes,heapBytes:w.heapBytes}))};
  }
  function finish(task,err,result){
    pending.delete(task.id);
    if(err)task.reject(Error(err));
    else task.resolve(result);
  }
  // After validation the same room still owns its mailbox and pending slot.
  // Only unrelated rooms can use this lane until SQLite confirms the write.
  async function publish(w,task,m){
    const {job,id}=task;
    try{
      const write=job.kind==='submit'&&!m.error&&!m.value.result.duplicate;
      if(write){
        const stamp=m.value.stamp,record=m.record;
        assert(record?.room===id&&record.next===stamp.digest&&record.previous===job.expect.digest);
        assert(record.row.seq===stamp.head&&stamp.head===job.expect.head+1);
        const action=job.hostEdit?m.value.result.entry.action:job.action;
        if(job.hostEdit)assert(action.actor===job.actor&&action.hostReceipt===job.hostEdit.receipt);
        assert(record.row.op===action.id&&record.row.parent===job.expect.head);
        // With a single pending room no other validated record can join
        // this batch yet. Still await the durable receipt before publishing.
        await commits.append(record,job.until,pending.size===1);
      }else assert(!m.record);
      finish(task,m.error,m.value);
    }catch(e){
      // Do not expose tentative document state after a refused or ambiguous
      // commit. This invalidation is ordered before the next acquire.
      if(w.worker&&!w.retiring&&w.cache.delete(id))w.worker.postMessage({expire:[id]});
      finish(task,e.message==='EXPIRED'?'EXPIRED':'OFFLINE');
    }
  }
  function retire(w,force=false){
    const worker=w.worker;
    if(!worker)return Promise.resolve();
    if(force){w.retiring=true;void worker.terminate()}
    else if(!w.retiring){w.retiring=true;worker.postMessage({stop:true})}
    return w.done;
  }
  async function spawn(w){
    w.starting=true;
    try{
      const core=await files.core();
      if(stopping||!w.jobs.length)return;
      const worker=new Worker(new URL('./workspace-room.mjs',import.meta.url),{
        workerData:{home,identity,storagePin,pooled:true,core,maxDocs:w.limit,maxBytes}
      });
      w.worker=worker;totals.starts++;
      // An exit, including an intentional fault test, fences the old thread.
      // Its one in-flight job is ambiguous. Queued jobs never reached it.
      worker.once('error',()=>{w.crashed=true});
      w.done=new Promise(done=>worker.once('exit',code=>{
        totals.exits++;
        if(w.crashed||(!w.retiring&&code!==0))totals.failures++;
        w.cache.clear();w.weight=w.wasmBytes=w.heapBytes=0;
        w.worker=null;w.retiring=w.crashed=false;w.ahead=0;
        if(w.active){finish(w.active,'OFFLINE');w.active=null}
        done();wake();
      }));
      worker.on('message',m=>{
        if(w.worker!==worker)return;
        for(const id of m.evicted)if(w.cache.delete(id))totals.evictions++;
        w.weight=m.weight;w.wasmBytes=m.wasmBytes;w.heapBytes=m.heapBytes;
        if(m.id===null)return;
        const task=w.active;
        if(!task||task.id!==m.id){void retire(w,true);return}
        if(m.resident)w.cache.set(m.id,Date.now());
        else w.cache.delete(m.id);
        w.last=Date.now();w.active=null;
        totals.peakResident=Math.max(totals.peakResident,resident());
        totals[m.hit?'warm':'cold']++;totals.completed++;
        totals.elapsedMs+=m.workMs??0;
        const kind=task.job.kind;
        if(kind==='enter'&&!m.error)commits.warm();
        if(kind==='submit')totals.submitMs+=m.workMs??0;
        totals.openMs+=m.loadMs??0;
        totals.kinds[kind]=(totals.kinds[kind]??0)+1;
        void publish(w,task,m);
        if(expensive(task)||kind==='start')wake();else pump(w);
      });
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
    // Across rooms only. Bound the number of hot edits that can overtake
    // the oldest eligible background job. Within a priority use FIFO.
    const high=w.jobs.findIndex(t=>t.job.kind==='submit'&&w.cache.has(t.id));
    const low=w.jobs.findIndex(t=>ready(t)&&(t.job.kind!=='submit'||!w.cache.has(t.id)));
    if(high<0&&low<0)return;
    let next=high>=0?high:low;
    if(high>=0&&low>=0){
      if(w.ahead<8){next=high;w.ahead++;if(next)totals.priority++}
      else {next=low;w.ahead=0}
    }else w.ahead=0;
    const [task]=w.jobs.splice(next,1);
    totals.maxWaitMs=Math.max(totals.maxWaitMs,performance.now()-task.at);
    w.active=task;
    if(expensive(task))totals.peakExports=Math.max(totals.peakExports,lanes.filter(l=>expensive(l.active)).length);
    if(task.job.kind==='start')totals.peakOpening=Math.max(totals.peakOpening,opening+1);
    const {id,job}=task;
    // Upload buffers are allocated once by the gateway, never pooled slabs.
    try{w.worker.postMessage({id,job},job.kind==='start'?[job.bytes.buffer]:[])}
    catch{w.active=null;finish(task,'OFFLINE');void retire(w,true)}
  }
  function run(id,job){
    assert(!pending.has(id),'MULTIPLE_WRITERS');
    if(stopping||pending.size>=limit)return Promise.reject(Error(stopping?'OFFLINE':'CAPACITY'));
    let w=laneFor(id);
    // A cold room can skip a blocked lane. A hot room may move only when
    // the previous lane is doing a full document job for a different room.
    // pending excludes any unacknowledged writer for this room.
    if(w.active&&(expensive(w.active)||w.active.job.kind==='start'||!w.cache.has(id))&&job.kind==='submit'){
      const free=lanes.find(l=>l!==w&&!l.active&&!l.jobs.length&&!l.retiring&&!l.starting&&l.worker);
      if(free){
        if(w.cache.delete(id))w.worker.postMessage({expire:[id]});
        w.rooms.delete(id);free.rooms.add(id);affinity.set(id,free);w=free;totals.rerouted++;
      }
    }
    pending.add(id);
    totals.peakQueued=Math.max(totals.peakQueued,pending.size);
    return new Promise((resolve,reject)=>{
      w.jobs.push({id,job,resolve,reject,at:performance.now()});pump(w);
    });
  }
  function evict(w,ids){
    // Invalidate the hot hint now. The worker receives this message after
    // its current job and before any future acquisition from this lane.
    // Its reply updates memory weights; count each eviction only once.
    if(!ids.length)return;
    for(const id of ids)if(w.cache.delete(id))totals.evictions++;
    w.worker.postMessage({expire:ids});
  }
  function sweep(now){
    if(stopping)return;
    for(const w of lanes){
      if(!w.worker||w.retiring)continue;
      if(!w.active&&!w.jobs.length&&w.last+idleMs<=now&&![...w.rooms].some(id=>pending.has(id))){
        void retire(w);continue;
      }
      // One busy room must not pin idle siblings. Pending covers queued
      // jobs, the current job and responses awaiting durable publication.
      const expire=[];
      for(const [id,time] of w.cache)if(time+idleMs<=now&&!pending.has(id))expire.push(id);
      evict(w,expire);
    }
    if(!pending.size&&lanes.every(w=>!w.worker||w.retiring)&&!commits.idle())void commits.stop();
  }
  return {run,stats,sweep,
    get idle(){return commits.idle()&&!pending.size&&!lanes.some(w=>w.worker||w.starting)},
    forget(id){
      const w=affinity.get(id);
      if(!w)return;
      assert(!pending.has(id));
      if(w.worker&&!w.retiring&&w.cache.has(id))evict(w,[id]);
      w.rooms.delete(id);affinity.delete(id);
    },
    async stopWorker(id){const w=affinity.get(id);if(w)await retire(w,true)},
    async close(){
      stopping=true;
      for(const w of lanes)for(const job of w.jobs.splice(0))finish(job,'OFFLINE');
      await Promise.all(lanes.map(w=>retire(w)));
      await commits.stop();affinity.clear();
    }
  };
}
