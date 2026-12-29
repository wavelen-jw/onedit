import {Worker} from 'node:worker_threads';

// Process-local aggregate durations only. No markers, keys, room names
// or text are retained. All worker threads share performance.timeOrigin.
export function durations(){
  const data={};
  function add(stage,ms){
    if(!Number.isFinite(ms))return;
    const row=data[stage]??={count:0,totalMs:0,maxMs:0,over100Ms:0};
    row.count++;row.totalMs+=ms;row.maxMs=Math.max(row.maxMs,ms);
    if(ms>=100)row.over100Ms++;
  }
  return {add,read:()=>structuredClone(data)};
}

// A fixed-size window for distinct rooms. No second operation from a room
// can enter this queue until the previous FULL transaction has been confirmed.
export function createCommitter(home,identity,reserveMiB){
  const queue=[],maintenance=[],stages=durations();
  let ahead=0;
  const batchSize=32,windowMs=4;
  let worker,active,timer,stopping,failed,done,drain;
  const totals={starts:0,exits:0,failures:0,written:0,refused:0,maxWaitMs:0,peak:0,writeMs:0,
    transactions:0,maxBatch:0,maxCommitMs:0,commitOver100Ms:0};
  const pending=()=>queue.length+maintenance.length+(active?.length??0);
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
      stages.add('dispatch',m.began-active.sent);
      stages.add('return',performance.now()-m.finished);
      stages.add('lock',m.lockMs);
      stages.add('commit',m.commitMs);
      stages.add('work',m.ms);
      stages.add('cpu',m.cpuMs);
      if(m.cpuMs!==undefined)stages.add('nonCpu',Math.max(0,m.ms-m.cpuMs));
      totals.maxCommitMs=Math.max(totals.maxCommitMs,m.maxCommitMs);
      totals.commitOver100Ms+=m.commitOver100Ms;
      totals.writeMs+=m.ms;totals.transactions+=m.transactions;
      for(let i=0;i<active.length;i++){
        const job=active[i],res=m.results[i];
        if(res.error)reject(job,res.error);
        else{if(!job.record.maintenance)totals.written+=1+(job.record.prefix?.length??0);job.resolve()}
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
  function notifyDrained(){
    drain?.resolve();
    drain=undefined;
  }
  function pump(){
    if(!pending()){notifyDrained();return}
    if(stopping||failed||active)return;
    if(!worker){
      try{launch()}catch{
        totals.failures++;
        for(const job of [...queue.splice(0),...maintenance.splice(0)])reject(job,'OFFLINE');
        notifyDrained();return;
      }
    }
    const wait=queue.length?windowMs-(performance.now()-queue[0].start):0;
    // The last validation may finish while an earlier batch is writing.
    // Preserve its flush signal until the requested group is taken.
    if(!maintenance.length&&queue.length<batchSize&&wait>0&&!queue.some(job=>job.flush)){
      timer??=setTimeout(()=>{timer=undefined;pump()},Math.ceil(wait));
      return;
    }
    clearTimeout(timer);timer=undefined;
    // A maintenance failure must not reject normal receipts. Never
    // let an optional checkpoint share their failure boundary.
    // Give pending foreground writes priority, without starving a
    // verified prefix on a continuously busy workspace.
    if(maintenance.length&&(!queue.length||ahead>=8)){
      active=[maintenance.shift()];ahead=0;
    }else{
      active=queue.splice(0,batchSize);
      ahead=maintenance.length?ahead+1:0;
    }
    active.sent=performance.now();
    for(const job of active)stages.add('queue',active.sent-job.start);
    totals.maxWaitMs=Math.max(totals.maxWaitMs,active.sent-active[0].start);
    totals.maxBatch=Math.max(totals.maxBatch,active.length);
    try{worker.postMessage({records:active.map(j=>j.record)})}
    catch{failed=true;void worker.terminate()}
  }
  return {
    warm(){
      if(!worker&&!stopping)try{launch()}catch{totals.failures++}
    },
    append(record,until,flush=false){
      return new Promise((resolve,reject)=>{
        const target=record.maintenance?maintenance:queue;
        target.push({record:{...record,until},flush,resolve,reject,start:performance.now()});
        totals.peak=Math.max(totals.peak,pending());pump();
      });
    },
    idle:()=>!worker,
    async stop(){
      // A validated job can still be waiting for COMMIT after its lane exits.
      // Drain queued and active jobs even when the writer had to restart.
      while(pending())await (drain??=Promise.withResolvers()).promise;
      if(!worker)return;
      if(!stopping){stopping=true;worker.postMessage({stop:true})}
      return done;
    },
    stats:()=>({...totals,stages:stages.read(),pending:pending(),workers:worker?1:0,limit:1})
  };
}
