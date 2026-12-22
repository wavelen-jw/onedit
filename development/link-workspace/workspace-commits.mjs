import {Worker} from 'node:worker_threads';

// A fixed-size window for distinct rooms. No second operation from a room
// can enter this queue until the previous FULL transaction has been confirmed.
export function createCommitter(home,identity,reserveMiB){
  const queue=[];
  const batchSize=32,windowMs=4;
  let worker,active,timer,stopping,failed,done;
  const totals={starts:0,exits:0,failures:0,written:0,refused:0,maxWaitMs:0,peak:0,writeMs:0,
    transactions:0,maxBatch:0};
  const pending=()=>queue.length+(active?.length??0);
  function reject(job,reason){
    totals.refused++;job.reject(Error(reason));
  }
  function launch(){
    const instance=worker=new Worker(new URL('./workspace-writer.mjs',import.meta.url),{
      workerData:{home,identity,reserveMiB,writer:true}
    });
    totals.starts++;
    instance.on('message',m=>{
      // Acknowledge nothing if even one receipt does not match what the
      // validation workers handed us. The on-disk chain resolves uncertainty.
      if(!active||m.results.length!==active.length||active.some(({record:r},i)=>{
        const v=m.results[i];
        return r.room!==v.room||r.row.seq!==v.seq||r.next!==v.hash;
      })){
        failed=true;void instance.terminate();return;
      }
      totals.writeMs+=m.ms;totals.transactions+=m.transactions;
      for(let i=0;i<active.length;i++){
        const job=active[i],res=m.results[i];
        if(res.error)reject(job,res.error);
        else{totals.written++;job.resolve()}
      }
      active=null;pump();
    });
    instance.once('error',()=>{failed=true});
    done=new Promise(resolve=>instance.once('exit',code=>{
      totals.exits++;
      if(failed||!stopping||code)totals.failures++;
      worker=null;stopping=failed=false;
      // Only this batch reached SQLite. Queued, unsubmitted work stays valid.
      if(active)for(const job of active)reject(job,'OFFLINE');
      active=null;pump();resolve();
    }));
  }
  function pump(){
    if(stopping||failed||active||!queue.length)return;
    if(!worker){
      try{launch()}catch{
        totals.failures++;
        for(const job of queue.splice(0))reject(job,'OFFLINE');
        return;
      }
    }
    const wait=windowMs-(performance.now()-queue[0].start);
    if(!queue[0].alone&&queue.length<batchSize&&wait>0){
      timer??=setTimeout(()=>{timer=undefined;pump()},Math.ceil(wait));
      return;
    }
    clearTimeout(timer);timer=undefined;
    active=queue.splice(0,batchSize);
    totals.maxWaitMs=Math.max(totals.maxWaitMs,performance.now()-active[0].start);
    totals.maxBatch=Math.max(totals.maxBatch,active.length);
    try{worker.postMessage({records:active.map(j=>j.record)})}
    catch{failed=true;void worker.terminate()}
  }
  return {
    warm(){
      if(!worker&&!stopping)try{launch()}catch{totals.failures++}
    },
    append(record,until,alone=false){
      return new Promise((resolve,reject)=>{
        queue.push({record:{...record,until},alone,resolve,reject,start:performance.now()});
        totals.peak=Math.max(totals.peak,pending());pump();
      });
    },
    idle:()=>!worker,
    stop(){
      if(!worker)return;
      if(!stopping&&!pending()){stopping=true;worker.postMessage({stop:true})}
      return done;
    },
    stats:()=>({...totals,pending:pending(),workers:worker?1:0,limit:1})
  };
}
