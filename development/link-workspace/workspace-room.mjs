// One native instance per worker, independent checked document handles per
// resident room. No listening socket, public URL or credentials in errors.
import {parentPort,workerData} from 'node:worker_threads';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {getHeapStatistics} from 'node:v8';
import assert from 'node:assert/strict';
import {createDocument} from './room-engine.mjs';
import {inspectFile,nativeCapacity} from './source.mjs';
import {workspaceLedger} from './workspace-ledger.mjs';
import {pin} from './workspace-assets.mjs';
import {residency} from './workspace-residency.mjs';
const {home,maxDocs,target=maxDocs,maxBytes,storagePin=pin}=workerData;
const cache=residency({target,limit:maxDocs,maxBytes});
const connection=workspaceLedger(home,workerData.identity);
const documents=new Map();
let weight=0;
const evicted=[];

// One voluntary recovery task per worker, never one worker per document.
// Yield between native operations to service messages and control traffic.
// Eviction, a newer base or an explicit save can retire it at any yield.
let preparing;
function cancelPreparation(id){
  if(preparing?.id!==id)return;
  const task=preparing;preparing=undefined;
  clearImmediate(task.handle);
  task.steps.return();
}
// Give continued typing the first opportunity to carry the verified
// prefix. An idle editor must not depend on a future keystroke for cleanup.
function onQuiet(id,item){
  clearTimeout(item.quiet);
  item.quiet=setTimeout(()=>{
    if(documents.get(id)!==item)return;
    const base=item.engine.prepared;
    if(base)respond(null,{maintenance:{room:id,base}});
  },50);
}
function prepare(id,head){
  const item=documents.get(id);
  if(preparing||!item||item.engine.stamp()?.head!==head||item.retry>head)return;
  // The detached projection temporarily needs two native handles. Do
  // not retain it alongside a nearly full lane's other resident rooms.
  if(weight+2*item.weight>maxBytes)return;
  function failed(error){
    if(error instanceof WebAssembly.RuntimeError)throw Error('WORKER_TRAP');
    // A projection is never an authority. On a mismatch retain the WAL
    // and use the normal, synchronous verifier at the hard boundary.
    item.retry=head+512;
    respond(null,{base:'failed'});
    cancelPreparation(id);
  }
  try{
    const work=item.engine.prepareBase();
    if(!work)return;
    const task=preparing={id,...work};
    function resume(){
      try{
        if(!task.current()){cancelPreparation(id);return}
        const start=performance.now();
        do{
          const part=task.steps.next();
          if(part.done){
            preparing=undefined;
            // Include the verified native copy in the lane's cache
            // budget until it is transferred to the writer or evicted.
            weight-=item.weight;
            item.weight=item.engine.weight;weight+=item.weight;
            trim();
            if(documents.has(id)&&item.engine.prepared)onQuiet(id,item);
            respond(null,{});
            return;
          }
        }while(performance.now()-start<1);
        task.handle=setImmediate(resume);
      }catch(e){failed(e)}
    }
    task.handle=setImmediate(resume);
  }catch(e){failed(e)}
}

function release(id,idle=false){
  const item=documents.get(id);
  if(!item)return;
  cancelPreparation(id);
  clearTimeout(item.quiet);
  cache.forget(id);documents.delete(id);weight-=item.weight;
  if(idle)item.engine.checkpoint();
  item.engine.dispose();evicted.push(id);
}
function trim(){
  const limit=documents.size>target
    ?cache.ceiling(weight,nativeCapacity(),getHeapStatistics().used_heap_size):target;
  while(documents.size&&(documents.size>limit||weight>maxBytes))
    release(cache.victim(documents));
}
function acquire(id,session){
  const existing=documents.get(id);
  if(existing){
    documents.delete(id);documents.set(id,existing);
    return existing;
  }
  const pressure=documents.size>=maxDocs||
    (documents.size>=target&&documents.size>=cache.ceiling(weight,nativeCapacity(),getHeapStatistics().used_heap_size));
  if(pressure)release(cache.victim(documents));
  const folder=join(home,id);
  const info=JSON.parse(readFileSync(join(folder,'private.json'),'utf8'));
  assert.equal(info.credentials.room,id);assert.deepEqual(info.pin,storagePin);
  const item={weight:0};
  // Only immutable analysis of identical, already checked bytes can be reused.
  // It is scoped to this worker and disappears with its last resident owner.
  // Every document still gets a checked native open, model, ledger and history.
  function checked(bytes,sha){
    for(const prior of documents.values()){
      if(prior.input?.fileSha===sha&&Buffer.compare(bytes,prior.input.bytes)===0)
        return item.input=prior.input;
    }
    const begin=performance.now();
    const {control,roundtrip,meta,skipped,...input}=inspectFile(bytes);
    item.inspectMs=performance.now()-begin;
    return item.input=input;
  }
  item.engine=createDocument(folder,{...info,session,storagePin,connection,checked,reserveMiB:workerData.reserveMiB,stage:record=>{
    (item.records??=[]).push(record);
  }});
  // After live-epoch recovery, the original analysis no longer describes
  // the charged working document. Do not keep both in this room's cache.
  if(session?.bytes)item.input=undefined;
  cache.loaded(id,pressure);
  documents.set(id,item);
  return item;
}
function respond(id,value){
  // Heap telemetry is local to this worker. Avoid a process-wide RSS
  // inspection on every request. Cache admission still uses live weights.
  parentPort.postMessage({id,...value,evicted:evicted.splice(0),resident:documents.has(id),weight,
    wasmBytes:nativeCapacity(),heapBytes:getHeapStatistics().used_heap_size});
}
// Imports have completed the pinned Core handshake and opened this lane's ledger.
respond(null,{ready:true});
parentPort.on('message',msg=>{
  if(msg.compacted){
    const item=documents.get(msg.compacted);
    if(item){
      if(msg.retry)onQuiet(msg.compacted,item);
      else{
        item.engine.retirePrefix(msg.proof);
        weight-=item.weight;item.weight=item.engine.weight;weight+=item.weight;
        respond(null,{});
      }
    }
    return;
  }
  if(msg.prepare){prepare(msg.prepare,msg.head);return}
  if(msg.stop){
    for(const id of documents.keys())release(id,true);
    connection.close();parentPort.close();return;
  }
  if(msg.expire){
    for(const id of msg.expire)release(id,!msg.aborted);
    respond(null,{});return;
  }
  const {id,job}=msg;
  assert.match(id,/^[a-f0-9]{36}$/);
  if(job.transient&&!job.expect)release(id);
  const usage=job.kind==='submit'&&process.threadCpuUsage?.();
  const start=performance.now(),hit=documents.has(id);
  let item,output;
  try{
    item=acquire(id,msg.session);
    const loaded=performance.now();
    const value=item.engine.run(job);
    if(hit&&job.kind==='submit')cache.reused(id);
    output={value,hit,records:item.records,loadMs:loaded-start,workMs:performance.now()-loaded};
    // A cold room can first be touched by status, document or enter. Record
    // the actual cold acquisition once. Inspections are a subset of load or
    // registration work and are not performed on an identical live cache hit.
    if(job.kind==='start'||(!hit&&value.stamp)){
      const times=output.entryTimings={};
      if(item.inspectMs!==undefined)times.sourceInspect=item.inspectMs;
      if(job.kind==='start')times.sourceRegister=output.workMs-(item.inspectMs??0);
      else times.sourceRestore=output.loadMs;
      item.inspectMs=undefined;
    }
    if(job.transient&&!job.expect&&item.engine.epoch){
      output.epoch=item.engine.epoch;
      output.continued=item.engine.continued;
    }
    item.records=undefined;
  }catch(e){
    if(e instanceof WebAssembly.RuntimeError)throw Error('WORKER_TRAP');
    // Never retain uncertain state after an exception. Normal command refusals
    // are rolled back by the native snapshot before the worker replies.
    const reason=String(e?.message??e);
    const safe=/^[A-Z][A-Z_0-9]{1,59}$/.test(reason);
    const uncertain=!item||item.records||job.kind==='start'||!safe||reason==='SESSION_STALE'||
      reason.startsWith('LEDGER_')||reason==='CORE_DIVERGED';
    if(uncertain)release(id);
    const failure=!item||!safe||reason.startsWith('LEDGER_')?'OFFLINE':reason;
    output={error:failure,hit};
  }
  if(item&&documents.has(id)){
    weight-=item.weight;
    item.weight=item.engine.weight;weight+=item.weight;
    trim();
  }
  if(job.kind==='submit'){
    output.began=start;output.finished=performance.now();
    if(usage){
      const cpu=process.threadCpuUsage(usage);
      output.cpuMs=(cpu.user+cpu.system)/1000;
    }
  }
  respond(id,output);
});
