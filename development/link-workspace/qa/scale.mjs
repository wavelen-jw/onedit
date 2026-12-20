// Actual production module entry points and HTTPS/WSS routes with a separate
// measured server process. All generated capabilities stay on local loopback.
import {strict as assert} from 'node:assert';
import {execFileSync,fork} from 'node:child_process';
import {readFileSync,writeFileSync,readdirSync,statSync,mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as pause} from 'node:timers/promises';
import {workspaceClient,write} from '../pool-fixture.mjs';
import {open,inspectFile,sha,checkedExport,ok} from '../source.mjs';
import {pin} from '../workspace-assets.mjs';
import {createServer} from 'node:net';
const count=Number(process.argv[2]),n=10,workers=Number(process.argv[4]||4);
const recordFile=process.argv[3];
assert([12,125,500].includes(count));
const bytes=readFileSync(process.env.ONEDIT_FILE);
const orig=inspectFile(bytes);
assert.equal(orig.fileSha,'d8905e1917b4584b543a5b9dd6a5ea62941e9140405be2972c0fc117a33a5c47');
assert(!orig.attachment);
const fields=['b0_42','c0_40_0_6'];
assert(fields.every(k=>orig.seed[k]));
const out={status:'INCOMPLETE',scope:'Loopback HTTPS+WSS with actual server and separate Node clients. One 10-page public template uploaded in full to each independent room. No browser or WAN timing.',pin,source:orig.fileSha,bytes:bytes.length,rooms:count,n,workers,node:process.version,phases:[]};
// Optional mixed run. Produce distinct native documents before starting the
// meter so neither the load generator nor document creation is timed as IO.
const alternate=process.env.ONEDIT_SMALL_FILE&&readFileSync(process.env.ONEDIT_SMALL_FILE);
let second;
if(alternate){
  assert.equal(sha(alternate),'20c60c2b7fb844fa779d168a7658a443a4625b517a82e8067fbd66bbdabb15f8');
  second=inspectFile(alternate);
  out.scope='Loopback HTTPS+WSS, separate server. Distinct native variants of 1-page synthetic and 10-page public documents. No browser or WAN timing.';
  out.alternate=second.fileSha;
}
const variants=Array.from({length:count},(_,i)=>{
  if(!second)return {bytes,fields,fileSha:orig.fileSha,firstText:orig.seed[fields[0]]};
  const short=i%2===1,base=short?second:orig,para=short?6:42;
  const keys=short?['b0_6','c0_5_0_4']:fields;
  const doc=open(base.bytes);
  const stamp=String(i).padStart(3,'0')+' ';
  try{
    ok(doc.insertText(0,para,0,stamp));
    const value=Buffer.from(checkedExport(doc));
    return {bytes:value,fields:keys,fileSha:sha(value),firstText:stamp+base.seed[keys[0]]};
  }finally{doc.free()}
});
out.uniqueDocuments=new Set(variants.map(v=>v.fileSha)).size;
assert.equal(out.uniqueDocuments,second?count:1);
out.totalInputBytes=variants.reduce((n,v)=>n+v.bytes.byteLength,0);
const store=()=>writeFileSync(recordFile,JSON.stringify(out,null,2)+'\n');
const round=x=>+x.toFixed(2),mib=x=>round(x/1048576);
function describe(times){
  const a=times.slice().sort((a,b)=>a-b);
  const q=x=>round(a[Math.ceil(a.length*x)-1]);
  return !a.length?{n:0}:{n:a.length,median:q(.5),p95:q(.95),p99:q(.99),max:q(1)};
}
// Pin an ephemeral local certificate. No public listener, proxy or live keys.
const pem=execFileSync('openssl',['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes','-keyout','-','-out','-','-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1'],{stdio:['ignore','pipe','pipe']}).toString();
const key=pem.match(/-----BEGIN PRIVATE KEY-----[\s\S]+?-----END PRIVATE KEY-----/)?.[0];
const cert=pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/)?.[0];
assert(key&&cert);
const bind='127.0.0.1';
const reservation=createServer();
reservation.listen(0,bind);
await once(reservation,'listening');
const upstreamPort=reservation.address().port;
await new Promise(resolve=>reservation.close(resolve));
const directOptions={tls:{key,cert},port:upstreamPort,publicOrigin:'https://127.0.0.1:'+upstreamPort};
const dir=mkdtempSync(join(tmpdir(),'onedit-live-many-'));
const proc=fork('qa/meter.mjs',{stdio:['ignore','ignore','pipe','ipc']});
let closed=false,client,prev,changes=0,commits=0,received=0,unexpected=0;
proc.stderr.on('data',()=>{});
const rpc=async m=>{
  const future=once(proc,'message',{signal:AbortSignal.timeout(20000)});
  proc.send(m);return (await future)[0];
};
async function sample(label,stats={}){
  const x=await rpc('stats'),p=x.assets.pool;
  const elapsed=x.time-prev.time;
  const stat={label,...stats,elapsedMs:round(elapsed),connections:x.assets.connections,
    rooms:x.rooms,cpuPctOneCore:round((x.cpu-prev.cpu)/10/elapsed),rssMiB:mib(x.rss),peakMiB:mib(x.peak),
    writes:p.commits?.written,writeMs:round(p.commits?.writeMs-prev.assets.pool.commits?.writeMs||0),submitMs:round(p.submitMs-prev.assets.pool.submitMs),writeWorkers:p.commits?.workers,writePeak:p.commits?.peak,compileCount:x.assets.compileCount,workers:p.workers,resident:p.resident,evictions:p.evictions,
    workerStarts:p.starts,workerFailures:p.failures,priority:p.priority,
    hot:p.warm-prev.assets.pool.warm,cold:p.cold-prev.assets.pool.cold,
    queuePeak:p.peakQueued,maxWaitMs:round(p.maxWaitMs),lanes:p.lanes.map(r=>({
      rooms:r.rooms,resident:r.resident,weightMiB:mib(r.weight),wasmMiB:mib(r.wasmBytes),heapMiB:mib(r.heapBytes)}))};
  prev=x;out.phases.push(stat);store();
  console.log(label,x.assets.connections,p.workers,p.resident,'RSS',stat.rssMiB,'time',stat.elapsedMs,
    'p95',stat.delivery?.p95??stat.joinMs?.p95??'-','peak',stat.peakMiB,'cold',stat.cold);
}
const rooms=Array.from({length:count},(_,i)=>({i,source:variants[i],sockets:[],ops:[],head:0,
  seen:new Map(),pending:new Map(),first:variants[i].fields.map(k=>k+'@0'),prefix:['',''],serial:[0,0]}));
async function groups(arr,concurrent,fn){
  let at=0;
  await Promise.all(Array.from({length:Math.min(arr.length,concurrent)},async()=>{
    while(at<arr.length)await fn(arr[at++]);
  }));
}
let joinMs=[],uploadMs=[],downloaded=0;
async function create(r){
  const at=performance.now();
  Object.assign(r,await client.create(r.source.bytes));
  assert.equal(r.sha,r.source.fileSha);
  const p=join(dir,'rooms',r.id);
  r.path=p;r.ino=statSync(join(p,'original.hwpx')).ino;
  uploadMs.push(performance.now()-at);
}
async function connect(r){
  const at=performance.now();
  await Promise.all(Array.from({length:n},async(_,i)=>{
    const t=await client.ticket(r,i===0);
    assert.equal(t.fileSha,r.sha);downloaded+=t.length;
    const {s,msg}=await client.join(r,t);
    assert.equal(msg.head,0);assert.equal(msg.edition,0);
    assert.equal(msg.actor==='A',i===0);
    assert.equal(msg.seed[r.source.fields[0]],r.source.firstText);
    r.sockets.push(s);
    r.seen.set(s.actor,0);
    s.on('close',()=>{if(!closed)unexpected++});
    s.on('data-message',m=>{
      if(m.type==='online'||m.type==='cursor'||m.type==='blur')return;
      assert.equal(m.type,'commit','unexpected '+m.type+' '+(m.reason||''));
      const {action,seq}=m.entry;
      const task=r.pending.get(action.id);
      assert(task,'unexpected operation');
      assert.deepEqual(action,task.action);
      assert.equal(seq,r.seen.get(s.actor)+1);
      r.seen.set(s.actor,seq);
      if(!task.seq){
        task.seq=seq;assert.equal(seq,++r.head);commits++;r.ops.push(action);
      }
      assert.equal(seq,task.seq);assert.equal(m.edition,0);
      received++;
      if(++task.seen===n){
        const done=performance.now();
        task.result.delivery.push(done-task.time);
        task.result.scheduled.push(done-task.due);
        clearTimeout(task.timer);r.pending.delete(action.id);task.ok();
      }
    });
  }));
  assert.equal(r.seen.size,n);
  r.sockets.sort((s,t)=>s.actor.localeCompare(t.actor));
  assert.equal(r.sockets[0].actor,'A');assert.equal(r.sockets[1].actor,'B');
  r.initialFiles=readdirSync(r.path).sort();
  joinMs.push(performance.now()-at);
}
const times=()=>({scheduled:[],delivery:[]});
const summarize=t=>({scheduled:describe(t.scheduled),delivery:describe(t.delivery)});
function post(r,i,results,due=performance.now(),type='write'){
  const s=r.sockets[i],serial=++r.serial[i],target=r.source.fields[i];
  const text=i?'한':serial===1?String(r.i).padStart(3,'0'):'가';
  const action=type==='write'?write(s.actor,serial,r.head,target,text,r.first[i]):
    {type,actor:s.actor,id:s.actor+'.'+serial,base:r.head,target,group:r.group};
  if(type==='write'){
    r.first[i]=action.id+':0';r.prefix[i]=text+r.prefix[i];
    if(!i)r.group=action.id;
  }
  changes++;
  return new Promise((ok,fail)=>{
    const timer=setTimeout(()=>fail(Error('No full delivery in room '+r.i)),30000);
    r.pending.set(action.id,{time:performance.now(),due,action,result:results,ok,timer,seen:0});
    client.submit(s,action);
  });
}
async function pace(label,rate,total,fn){
  const t=times(),start=performance.now(),pending=[];
  for(let j=0;j<total;j++){
    const due=start+j*1000/rate;
    if(due>performance.now())await pause(due-performance.now());
    pending.push(...fn(j,t,due));
  }
  await Promise.all(pending);await sample(label,{...summarize(t),actionCount:pending.length});
}
async function stop(){
  closed=true;client?.close();
  if(proc.connected){
    const done=once(proc,'exit');
    proc.send('finish');const [exit]=await done;assert.equal(exit,0);
  }
}
try{
  const boot=await rpc({folder:dir,options:{...directOptions,workers},n});
  prev=boot.ready;out.baseMiB=mib(prev.rss);assert.deepEqual(boot.pin,pin);
  client=workspaceClient(boot.launcher,directOptions.tls.cert);
  const hot=rooms.slice(0,Math.min(50,count)),wave=rooms.slice(hot.length,hot.length+100);
  async function openGroup(list){
    await groups(list,12,create);await groups(list,5,connect);
  }
  await openGroup(hot);
  await sample('first-ready',{uploadMs:describe(uploadMs),joinMs:describe(joinMs)});
  if(wave.length){
    const tt=times();
    const opening=groups(wave,40,create);await pause(50);
    await Promise.all([opening,...hot.slice(0,25).map(r=>post(r,0,tt))]);
    await sample('during-cold-starts',{...summarize(tt),coldStarts:wave.length});
    await groups(wave,5,connect);
    await openGroup(rooms.slice(hot.length+wave.length));
  }
  await sample('all-ready',{uploadMs:describe(uploadMs),joinMs:describe(joinMs),downloaded});
  assert.equal(downloaded,out.totalInputBytes*n);assert.equal(prev.assets.connections,count*n);
  assert.equal(prev.rooms,count);assert(prev.assets.pool.workers<=workers);
  const ready=times();
  await Promise.all(rooms.slice(0,125).map(r=>post(r,0,ready)));
  await sample('ready-burst',{...summarize(ready)});
  const rounds=count===12?2:5;
  await pace('two-writers',hot.length,rounds*hot.length,(j,t,due)=>{
    const r=hot[j%hot.length];return [post(r,0,t,due),post(r,1,t,due)];
  });
  await pace('distributed-100',100,count,(j,t,due)=>[post(rooms[j],0,t,due)]);
  await pace('distributed-500',500,count*3,(j,t,due)=>[post(rooms[j%count],0,t,due)]);
  const selection=Array.from({length:10},(_,i)=>rooms[Math.floor(i*(count-1)/9)]);
  const travel=times();
  for(const type of ['undo','redo'])await Promise.all(selection.map(r=>post(r,0,travel,performance.now(),type)));
  await sample('undo-redo',{...summarize(travel)});
  const sTimings=times(),saves=[];
  const copies=await Promise.all([Promise.all(selection.map(async r=>{
    const started=performance.now();
    const res=client.check(await client.save(r,r.head));saves.push(performance.now()-started);
    assert.equal(sha(res.data),res.h['x-sha']);assert.equal(String(r.head),res.h['x-revision']);
    return {r,bytes:res.data,hash:res.h['x-sha']};
  })),(async()=>{
    await pause(20);
    await Promise.all(rooms.filter(r=>!selection.includes(r)).slice(0,25).map(r=>post(r,0,sTimings)));
  })()]);
  await sample('during-saves',{...summarize(sTimings),saveMs:describe(saves)});
  out.pool=prev.assets.pool;assert(out.pool.commits.transactions<changes);out.peakMiB=mib(prev.peak);
  assert.equal(rooms.length,prev.rooms);assert.equal(prev.assets.connections,n*count);
  assert.equal(out.pool.failures,0);assert(out.pool.peakResident<=out.pool.maxResident);
  assert.equal(unexpected,0);assert.equal(changes,commits);assert.equal(changes*n,received);
  assert.equal(changes,out.pool.commits.written);assert.equal(out.pool.commits.failures,0);assert.equal(changes,out.pool.kinds.submit);assert.equal(out.pool.kinds.save,10);
  out.changes=changes;out.confirmations=received;out.unexpectedDisconnects=unexpected;
  for(const r of rooms){
    assert.equal(r.pending.size,0);assert.equal(r.ops.length,r.head);
    for(const v of r.seen.values())assert.equal(v,r.head);
    assert.deepEqual(readdirSync(r.path).sort(),r.initialFiles);
    assert.equal(statSync(join(r.path,'original.hwpx')).ino,r.ino);
  }
  await stop();
  out.saves=[];
  for(const {r,bytes,hash} of copies[0]){
    const saved=join(dir,'verified-'+r.i+'.hwpx');writeFileSync(saved,bytes);
    execFileSync('unzip',['-tq',saved],{stdio:'pipe'});
    const expected=second?inspectFile(r.source.bytes):orig;
    const doc=open(bytes);
    try{
      const result=expected.checkedContent(doc);
      const text={...expected.initial.texts};
      r.source.fields.forEach((k,i)=>text[k]=r.prefix[i]+text[k]);
      assert.deepEqual(result.texts,text);
      for(const k of ['grid','remaining','sec','para'])assert.deepEqual(result[k],expected.initial[k]);
    }finally{doc.free()}
    out.saves.push({index:r.i,head:r.head,bytes:bytes.length,sha:hash});
  }
  assert.equal(new Set(out.saves.map(x=>x.sha)).size,10);
  let rows=0;
  const db=new DatabaseSync(join(dir,'changes.db'),{readOnly:true});
  try{
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
    assert.equal(db.prepare('SELECT count(*) n FROM anchor').get().n,count);
    assert.equal(db.prepare('SELECT count(*) n FROM edits').get().n,changes);
    assert.equal(db.prepare('SELECT count(*) n FROM clients').get().n,count*(n-1));
    for(const r of rooms){
      assert.equal(db.prepare('SELECT head FROM anchor WHERE room=?').get(r.id).head,r.head);
      const list=db.prepare('SELECT seq,op,data FROM edits WHERE room=? ORDER BY seq').all(r.id);
      assert.equal(list.length,r.head);
      list.forEach(({seq,op,data},i)=>{
        assert.equal(seq,i+1);assert.equal(op,r.ops[i].id);assert.deepEqual(JSON.parse(data),r.ops[i]);rows++;
      });
      assert.equal(sha(readFileSync(join(r.path,'original.hwpx'))),r.source.fileSha);
      assert.deepEqual(readdirSync(r.path).filter(f=>f.endsWith('.hwpx')),['original.hwpx']);
    }
    out.storage={file:'changes.db',integrity:'ok',bytes:statSync(join(dir,'changes.db')).size};
  }finally{db.close()}
  assert.equal(rows,changes);
  Object.assign(out,{rows,integrity:rooms.length,additionalHwpxPerEdit:0,status:'PASS'});store();
  console.log('PASS',rooms.length,changes,received,out.saves.length);
}finally{
  if(!closed)await stop();
  rmSync(dir,{force:true,recursive:true});
}
