// Synthetic local workspace only. The killed worker does not execute its
// graceful idle checkpoint. All recovery reads pass the product HWPX gates.
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import test from 'node:test';
import {workspaceClient,write} from './pool-fixture.mjs';
import {inspectFile,sha,open,checkedExport} from './source.mjs';
import {startWorkspace} from './workspace-server.mjs';
import {History,configureLedger} from './room-history.mjs';

test('a failed save acknowledgement or torn snapshot never retires a durable edit',()=>{
  const db=new DatabaseSync(':memory:');
  try{
    configureLedger(db);
    const history=()=>new History(db,'source',/^B$/,undefined,undefined,{recovery:true});
    const h=history(),copy={bytes:Buffer.from('test'),sha:sha('test')};
    h.append({actor:'B',id:'B.1'},0,{patch:{pos:0}});
    h.snapshot(copy,'pending');
    const id={head:1,revision:1,edition:0,sha:copy.sha};
    db.exec("CREATE TRIGGER fail BEFORE INSERT ON confirmed_saves BEGIN SELECT RAISE(ABORT,'FAIL_SAVE');END");
    assert.throws(()=>h.recovery.confirm(id),/FAIL_SAVE/);
    assert.equal(history().actions(1).length,1);
    db.exec("DROP TRIGGER fail");
    h.recovery.confirm(id);
    assert.equal(history().actions(1).length,0);
    db.exec("UPDATE room_bases SET bytes=zeroblob(4)");
    assert.throws(history,/LEDGER_BASE/);
  }finally{db.close()}
});

test('Host save barrier, subsequent changes, periodic recovery and cold admission',async()=>{
  const folder=mkdtempSync(join(tmpdir(),'onedit-recovery-'));
  const opts={workers:1,n:2,idleMs:60000};
  const input=readFileSync(process.env.ONEDIT_FILE),source=sha(input),initial=inspectFile(input);
  const fields=Object.keys(initial.seed).filter(k=>/^b0_6$|^c0_5_0_\d+$/.test(k)).slice(0,16);
  assert(fields.length>=8);
  const expected={...initial.seed};
  const origin='https://host.invalid',json={'Content-Type':'application/json'};
  let server,c,db,r;
  const start=async resume=>{
    server=await startWorkspace(folder,{...opts,resume});
    c=workspaceClient(server.launcher);
    db=new DatabaseSync(join(folder,'changes.db'),{readOnly:true});
  };
  const stop=async()=>{db?.close();db=null;c?.close();await server?.close();server=null};
  const post=(path,x={},key=r.owner)=>c.shared(r,path,key,json,Buffer.from(JSON.stringify(x)));
  const request=async(path,x)=>JSON.parse(c.check(await post(path,x)).data);
  const rows=()=>db.prepare('SELECT count(*) n FROM edits WHERE room=?').get(r.id).n;
  async function enter(view){
    const sessionId='new'+view.head;
    const g=await request('admit',{...view,userId:'writer',sessionId,documentId:'sample',
      origin,alias:'작가',role:'editor',expiresAt:Date.now()+600000});
    const doc=c.check(await post('redeem',{sessionId,origin},g.sessionProof.split('.')[1]));
    const t={ticket:doc.h['x-ticket'],fileSha:sha(doc.data)};
    const {s,msg}=await c.join(r,t,0,view.edition);
    assert.equal(msg.recoveryBase,true);assert.equal(msg.undoFrom,view.revision);
    assert.equal(msg.historyHead,view.head);
    return {s,msg,doc:doc.data,t};
  }
  try{
    await start(false);
    const token=new URL(server.launcher).hash.slice(11);
    const headers={'X-Onedit-Mode':'host-only-v1','X-Onedit-History':'recovery-base-v1'};
    c.check(await c.post('/workspace/new',token,headers),400);
    r=JSON.parse(c.check(await c.post('/workspace/new',token,{...headers,'X-Onedit-Lifetime':'explicit-close-v1'}),201).data);
    c.check(await c.shared(r,'start',r.owner,{'X-Name':'sample.hwpx','X-Sha':source},input),201);
    const {s,t}=await enter(await request('status')),lists=new Map(fields.map(k=>[k,[]]));
    const send=async i=>{
      const k=fields[(i-1)%fields.length],list=lists.get(k),cut=list.length===8;
      const op=write(s.actor,i,i-1,k,cut?'':'나',cut||!list.length?initial.seed[k]?k+'@0':null:list[0]);
      if(cut)op.cut=list.slice();
      const ack=c.wait(s,'commit');c.submit(s,op);assert.equal((await ack).entry.seq,i);
      if(cut){expected[k]=initial.seed[k];list.length=0}
      else{expected[k]='나'+expected[k];list.unshift(op.id+':0')}
    };
    await send(1);
    const view=await request('status');
    const saved=c.check(await post('export',view)).data;
    const receipt={...view,sha:sha(saved)};
    await send(2);
    assert.equal(rows(),2);
    c.check(await post('confirm-save',{...receipt,sha:'0'.repeat(64)}),409);
    c.check(await post('confirm-save',receipt,t.ticket),403);
    assert.equal(rows(),2);
    assert.equal((await request('confirm-save',receipt)).base,1);
    assert.equal((await request('confirm-save',receipt)).base,1);
    assert.equal(rows(),1);
    for(let i=3;i<=512;i++)await send(i);
    assert.equal(rows(),511);
    await send(513);
    // Before retirement the prefix is still fully durable. Allow an
    // already completed task on a busy test client.
    assert([0,512].includes(rows()));
    for(let i=514;i<=536;i++)await send(i);
    for(let i=0;i<250&&(rows()!==23||server.runtimeStats().pool.bases.completed!==1);i++)await new Promise(resolve=>setTimeout(resolve,10));
    const pool=server.runtimeStats().pool;
    assert.deepEqual(pool.bases,{completed:1,failed:0,inline:0});
    assert.equal(pool.commits.written,536);
    assert.equal(pool.commits.failures,0);
    assert.equal(pool.commits.pending,0);
    assert.equal(pool.stages.mailbox.count,536);
    for(const [stages,fields] of [[pool.stages,['mailbox','queue','dispatch','work','return']],
      [pool.commits.stages,['queue','dispatch','work','return','lock','commit']]]){
      for(const name of fields){
        const value=stages[name];
        assert(value.count>0&&value.maxMs>=0&&value.totalMs>=value.maxMs,name);
        assert.deepEqual(Object.keys(value).sort(),['count','maxMs','over100Ms','totalMs']);
      }
      if(process.threadCpuUsage)assert(stages.cpu.count>0&&stages.nonCpu.totalMs>=0);
    }
    assert.equal(rows(),23);
    const last=await request('status');
    assert.equal(last.head,536);
    assert.equal(last.revision,536);
    const before=c.check(await post('export',last)).data;
    assert.deepEqual(inspectFile(before).seed,expected);
    const marker=db.prepare('SELECT marker FROM confirmed_saves').get().marker;
    assert.equal(JSON.parse(marker)[0],1);
    await server.stopWorker(r.id);
    assert.equal(rows(),23);
    await stop();await start(true);
    assert.equal(rows(),23);
    const now=await request('status');
    assert.equal(now.head,536);assert.equal(now.revision,0);assert.equal(now.source,source);
    const fresh=await enter(now);
    assert.equal(fresh.msg.log.length,0);
    assert.equal(fresh.msg.serial,536);
    assert.deepEqual(inspectFile(fresh.doc).seed,expected);
    assert.equal(sha(fresh.doc),sha(before));
    assert.equal(rows(),0);
    assert.equal(db.prepare('SELECT marker FROM confirmed_saves').get().marker,marker);
    assert.equal((await request('confirm-save',{...last,sha:sha(before)})).head,536);
    const dup=write(fresh.s.actor,1,0,fields[0],'X');
    const denied=c.wait(fresh.s,'reject');c.submit(fresh.s,dup,now.edition);
    assert.equal((await denied).reason,'OP_CONFLICT');
    assert.equal((await request('status')).head,536);
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
    // A good compacted base cannot mask a changed original binding.
    await stop();
    const file=join(folder,'rooms',r.id,'document.json');
    const metadata=JSON.parse(readFileSync(file));
    writeFileSync(file,JSON.stringify({...metadata,filename:'renamed.hwpx'}));
    await start(true);
    assert.notEqual((await post('status')).status,200);
  }finally{await stop();rmSync(folder,{recursive:true,force:true})}
});

test('only an already admitted long paragraph may exceed fresh intake on recovery',async()=>{
  const folder=mkdtempSync(join(tmpdir(),'onedit-continuation-'));
  const template=open(readFileSync(process.env.ONEDIT_FILE));
  const d=template.constructor.createEmpty();template.free();
  const original='i'.repeat(2048),opts={workers:1,n:2,idleMs:60000};
  let server,c;
  try{
    d.createBlankDocument();d.insertText(0,0,0,original);
    const bytes=checkedExport(d),source=sha(bytes);
    server=await startWorkspace(folder,opts);
    c=workspaceClient(server.launcher);
    const headers={'X-Onedit-Mode':'host-only-v1','X-Onedit-Lifetime':'explicit-close-v1','X-Onedit-History':'recovery-base-v1'};
    const r=JSON.parse(c.check(await c.post('/workspace/new',new URL(server.launcher).hash.slice(11),headers),201).data);
    c.check(await c.shared(r,'start',r.owner,{'X-Name':'paragraph.hwpx','X-Sha':source},bytes),201);
    const req=async(name,x={},k=r.owner)=>c.check(await c.shared(r,name,k,{'Content-Type':'application/json'},Buffer.from(JSON.stringify(x))));
    const call=async(name,x)=>JSON.parse((await req(name,x)).data);
    const enter=async()=>{
      const status=await call('status');
      const origin='https://host.invalid',sessionId='new'+status.head;
      const grant=await call('admit',{...status,origin,sessionId,userId:'writer',documentId:'long',alias:'A',role:'editor',expiresAt:Date.now()+300000});
      const doc=await req('redeem',{sessionId,origin},grant.sessionProof.split('.')[1]);
      return c.join(r,{ticket:doc.h['x-ticket'],fileSha:sha(doc.data)},0,status.edition);
    };
    const {s}=await enter();
    const op={...write(s.actor,1,0,'b0_0','x',null),left:'b0_0@2047'};
    const ack=c.wait(s,'commit');c.submit(s,op);await ack;
    const status=await call('status'),file=await req('export',status);
    assert.throws(()=>inspectFile(file.data),/NO_SAFE_TARGET/);
    await call('confirm-save',{...status,sha:sha(file.data)});
    c.close();await server.close();
    server=await startWorkspace(folder,{...opts,resume:true});
    c=workspaceClient(server.launcher);
    const next=await enter();
    assert.equal(next.msg.seed.b0_0,original+'x');
    assert.equal(next.msg.serial,1);
    const ack2=c.wait(next.s,'commit');
    c.submit(next.s,{...write(next.s.actor,2,0,'b0_0','y',null),left:'b0_0@2048'},next.msg.edition);
    await ack2;
    assert.equal((await call('status')).head,2);
  }finally{d.free();c?.close();await server?.close();rmSync(folder,{recursive:true,force:true})}
});

test('one burst keeps peer order, duplicate replies, a refused target and separate undo after idle eviction',async()=>{
  const folder=mkdtempSync(join(tmpdir(),'onedit-burst-'));
  const input=readFileSync(process.env.ONEDIT_FILE),source=sha(input),initial=inspectFile(input);
  const keys=Object.keys(initial.seed).filter(k=>/^c0_5_0_\d+$/.test(k));
  assert(keys.length>=6);
  const server=await startWorkspace(folder,{workers:2,n:6,idleMs:200});
  const c=workspaceClient(server.launcher);
  try{
    const token=new URL(server.launcher).hash.slice(11),origin='https://host.invalid';
    const headers={'X-Onedit-Mode':'host-only-v1','X-Onedit-History':'recovery-base-v1','X-Onedit-Lifetime':'explicit-close-v1'};
    const r=JSON.parse(c.check(await c.post('/workspace/new',token,headers),201).data);
    c.check(await c.shared(r,'start',r.owner,{'X-Name':'burst.hwpx','X-Sha':source},input),201);
    const request=async(name,x={},ticket=r.owner)=>c.check(await c.shared(r,name,ticket,{'Content-Type':'application/json'},Buffer.from(JSON.stringify(x)))).data;
    const status=async()=>JSON.parse(await request('status'));
    const peers=[],inbox=[],seen=[];
    for(let i=0;i<6;i++){
      const sessionId='session'+i;
      const g=JSON.parse(await request('admit',{...await status(),userId:'writer'+i,sessionId,documentId:'doc',
        origin,alias:'작가',role:'editor',expiresAt:Date.now()+3600000}));
      const res=c.check(await c.shared(r,'redeem',g.sessionProof.split('.')[1],{'Content-Type':'application/json'},
        Buffer.from(JSON.stringify({sessionId,origin}))));
      const {s}=await c.join(r,{ticket:res.h['x-ticket'],fileSha:sha(res.data)});
      peers.push(s);
    }
    function action(i,serial,base,k,text,right){
      return write(peers[i].actor,serial,base,k,text,right===undefined?(initial.seed[k]?k+'@0':null):right);
    }
    function until(condition){
      return new Promise((resolve,reject)=>{
        const timer=setInterval(()=>{
          if(condition()){clearTimeout(timeout);clearInterval(timer);resolve()}
        },5);
        const timeout=setTimeout(()=>{clearInterval(timer);reject(Error('BURST_TIMEOUT'))},10000);
      });
    }
    for(const [i,s] of peers.entries()){
      inbox[i]=[];seen[i]=[];
      s.on('data-message',m=>{
        if(m.type==='reject'||m.type==='commit')inbox[i].push(m);
        if(m.type==='commit')seen[i].push(m.entry.seq);
      });
    }
    const first=action(0,1,0,keys[0],'가');
    c.submit(peers[0],first);
    await until(()=>seen.every(x=>x.length===1));
    const expected={...initial.seed};
    expected[keys[0]]='가'+expected[keys[0]];
    for(const i of [1,2,3,0,4,5]){
      const op=i===0?first:action(i,1,1,i===3?'not-a-field':keys[i],'나');
      c.submit(peers[i],op);
      if(i!==0&&i!==3)expected[keys[i]]='나'+expected[keys[i]];
    }
    await until(()=>seen.every((x,i)=>x.length>=(i===0?6:5))&&inbox[3].some(x=>x.type==='reject'));
    for(const [i,seq] of seen.entries()){
      assert.deepEqual(seq.filter((n,j)=>n!==1||!j),[1,2,3,4,5]);
      assert.equal(seq.length,i===0?6:5);
    }
    const rejected=inbox[3].find(x=>x.type==='reject');
    assert.equal(rejected.reason,'STALE_TARGET');
    assert.equal(rejected.head,inbox[3].indexOf(rejected));
    assert.equal((await status()).head,5);
    assert.deepEqual(inspectFile(await request('export',await status())).seed,expected);
    await until(()=>server.runtimeStats().pool.workers===0);
    const who=peers[1];
    c.submit(who,{type:'undo',actor:who.actor,id:who.actor+'.2',group:who.actor+'.1',target:keys[1],base:5});
    await until(()=>seen.every(x=>x.at(-1)===6));
    expected[keys[1]]=initial.seed[keys[1]];
    assert.deepEqual(inspectFile(await request('export',await status())).seed,expected);
    assert.equal(server.runtimeStats().pool.commits.written,6);
  }finally{c.close();await server.close();rmSync(folder,{recursive:true,force:true})}
});
