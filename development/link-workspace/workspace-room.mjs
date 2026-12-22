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
const {home,maxDocs,maxBytes,storagePin=pin}=workerData;
const connection=workspaceLedger(home,workerData.identity);
const documents=new Map();
let weight=0;
const evicted=[];

function release(id){
  const item=documents.get(id);
  if(!item)return;
  documents.delete(id);weight-=item.weight;
  item.engine.dispose();evicted.push(id);
}
function trim(){
  while(documents.size&&(documents.size>maxDocs||weight>maxBytes))
    release(documents.keys().next().value);
}
function acquire(id){
  const existing=documents.get(id);
  if(existing){
    documents.delete(id);documents.set(id,existing);
    return existing;
  }
  if(documents.size>=maxDocs)release(documents.keys().next().value);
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
    const {control,roundtrip,meta,skipped,...input}=inspectFile(bytes);
    return item.input=input;
  }
  item.engine=createDocument(folder,{...info,storagePin,connection,checked,stage:record=>{
    assert(!item.record,'MULTIPLE_WRITERS');
    item.record=record;
  }});
  documents.set(id,item);
  return item;
}
function respond(id,value){
  // Heap telemetry is local to this worker. Avoid a process-wide RSS
  // inspection on every request. Cache admission still uses live weights.
  parentPort.postMessage({id,...value,evicted:evicted.splice(0),resident:documents.has(id),weight,
    wasmBytes:nativeCapacity(),heapBytes:getHeapStatistics().used_heap_size});
}
parentPort.on('message',msg=>{
  if(msg.stop){
    for(const id of documents.keys())release(id);
    connection.close();parentPort.close();return;
  }
  if(msg.expire){
    for(const id of msg.expire)release(id);
    respond(null,{});return;
  }
  const {id,job}=msg;
  assert.match(id,/^[a-f0-9]{36}$/);
  const start=performance.now(),hit=documents.has(id);
  let item,output;
  try{
    item=acquire(id);
    const loaded=performance.now();
    const value=item.engine.run(job);
    output={value,hit,record:item.record,loadMs:loaded-start,workMs:performance.now()-loaded};
    item.record=undefined;
  }catch(e){
    if(e instanceof WebAssembly.RuntimeError)throw Error('WORKER_TRAP');
    // Never retain uncertain state after an exception. Normal command refusals
    // are rolled back by the native snapshot before the worker replies.
    const reason=String(e?.message??e);
    const safe=/^[A-Z][A-Z_0-9]{1,59}$/.test(reason);
    const uncertain=!item||item.record||job.kind==='start'||!safe||reason==='SESSION_STALE'||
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
  respond(id,output);
});
