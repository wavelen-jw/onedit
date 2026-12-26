// The only pooled worker that acknowledges edit receipts. No WASM, HTTP,
// tickets, document parsing or user-supplied SQL crosses this boundary.
import {parentPort,workerData} from 'node:worker_threads';
import {workspaceLedger} from './workspace-ledger.mjs';
import {ledgerWriter} from './room-history.mjs';
const db=workspaceLedger(workerData.home,workerData.identity);
// Aggregate only, no per-edit payload or participant information.
const timing={maxCommitMs:0,commitOver100Ms:0};
const write=ledgerWriter(db,workerData.reserveMiB,timing);
parentPort.on('message',m=>{
  if(m.stop){db.close();parentPort.close();return}
  const usage=process.threadCpuUsage?.(),start=performance.now(),results=[];
  let transactions=0;
  function persist(rows){
    try{
      write(rows);transactions++;
      for(const r of rows)results.push({room:r.room,seq:r.row.seq,hash:r.next});
    }catch(e){
      // Only split after a known rollback of an invalid row. Storage failure
      // or unknown COMMIT status fences this batch and requires re-entry.
      if(!['LOW_STORAGE','EXPIRED','STALE_HISTORY','LEDGER_DIGEST'].includes(e.message)&&
        ![1555,2067].includes(e.errcode))throw e;
      if(rows.length>1){
        const k=rows.length>>1;
        persist(rows.slice(0,k));persist(rows.slice(k));return;
      }
      const r=rows[0];
      results.push({room:r.room,seq:r.row.seq,hash:r.next,error:e.message==='EXPIRED'?'EXPIRED':'OFFLINE'});
    }
  }
  timing.maxCommitMs=timing.commitOver100Ms=timing.commitMs=timing.lockMs=0;
  persist(m.records);
  const finished=performance.now(),used=usage&&process.threadCpuUsage(usage);
  parentPort.postMessage({results,transactions,...timing,ms:finished-start,began:start,finished,
    cpuMs:used&&(used.user+used.system)/1000});
});
