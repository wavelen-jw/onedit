// In the assembled directory: ONEDIT_FILE=<synthetic 공동작성.hwpx> node pool-test.mjs
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {workspaceLedger} from './workspace-ledger.mjs';
import {batchDeadline} from './room-delivery.mjs';
import {createPool} from './workspace-pool.mjs';
import {createRuntimeFiles,pin} from './workspace-assets.mjs';
import {createCommitter} from './workspace-commits.mjs';
import {History} from './room-history.mjs';
import {createDocument} from './room-engine.mjs';
import {createFile,createRecord,freshCredentials,readLink,storeLink} from './room-access.mjs';
import {once} from 'node:events';
import {readFileSync,mkdirSync,mkdtempSync,rmSync,statSync,readdirSync,renameSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {startWorkspace} from './workspace-server.mjs';
import {resumeStore} from './room-resume.mjs';
import {workspaceClient,write} from './pool-fixture.mjs';
import {open,inspectFile,sha,checkedExport} from './source.mjs';

const {executeEdit,startFrame}=await import('./'+readFileSync('runtime.path','utf8').trim()+'/src/live-edit.js');
const input=readFileSync(process.env.ONEDIT_FILE||'공동작성.hwpx');
const expected=inspectFile(input);
const body='b0_6',cell='c0_5_0_4';
assert(expected.seed[body]&&expected.seed[cell]);
const source=sha(input);
async function lab(t,options){
  const path=mkdtempSync(join(tmpdir(),'onedit-pool-'));
  const server=await startWorkspace(path,options);
  const c=workspaceClient(server.launcher);
  t.after(async()=>{c.close();await server.close();rmSync(path,{recursive:true,force:true})});
  return {server,c,path,stats:()=>server.runtimeStats().pool};
}
async function until(f){
  for(let i=0;i<180;i++){if(f())return;await delay(25)}
  assert.fail('Timeout waiting for idle release');
}
function verified(res,extra){
  assert.equal(res.status,200);
  assert.equal(sha(res.data),res.h['x-sha']);
  const doc=open(res.data);
  try{
    const result=expected.checkedContent(doc);
    assert.deepEqual(result.texts,{...expected.initial.texts,...extra});
    for(const name of ['grid','sec','para','remaining'])assert.deepEqual(result[name],expected.initial[name]);
  }finally{doc.free()}
}
async function commit(c,s,peers,action,seq){
  if(action.type==='edit'){
    // These two simultaneous submissions originate on distinct copies at v0.
    assert.equal(action.base,0);
    const d=open(input);
    try{
      assert(executeEdit(d,startFrame(expected),action).changed);
      assert.equal(action.record.v,1);
    }finally{d.free()}
  }
  const all=Promise.all(peers.map(p=>c.wait(p,'commit')));
  c.submit(s,action);
  for(const m of await all)assert.deepEqual(m.entry,{action,seq});
}
test('browser libraries retain over 32 rooms across restart without consuming active connection slots',async t=>{
  const path=mkdtempSync(join(tmpdir(),'onedit-library-'));
  const options={browserLibraries:true,workers:1,maxDocs:1,connectionLimit:2};
  const key=sha('library-owner');
  let server,c;
  const start=async resume=>{
    server=await startWorkspace(path,{...options,resume});
    c=workspaceClient(server.origin+'/#workspace='+key);
  };
  const stop=async()=>{c?.close();await server?.close();server=undefined};
  t.after(async()=>{await stop();rmSync(path,{recursive:true,force:true})});
  await start(false);
  const rooms=[];
  for(let i=0;i<30;i++)rooms.push(await c.create(input));
  // A burst is still throttled even though the library has no room quota.
  assert.equal((await c.post('/workspace/new',key)).status,429);
  const first=rooms[0],a=(await c.join(first)).s;
  await commit(c,a,[a],write('A',1,0,body,'전'),1);
  await stop();
  await start(true);
  for(let i=0;i<3;i++)rooms.push(await c.create(input));
  const last=rooms[32],older=await c.join(first),newer=await c.join(last);
  assert.equal(older.msg.head,1);
  assert.equal(newer.msg.head,0);
  assert.equal(server.runtimeStats().connections,2);
  // Register and upload even when all socket slots are occupied.
  rooms.push(await c.create(input));
  await assert.rejects(c.socket(rooms[33]),/403/);
  assert.equal(server.runtimeStats().connections,2);
  const list=async token=>JSON.parse(c.check(await c.post('/workspace/rooms',token)).data);
  assert.deepEqual((await list(key)).map(x=>x.id).sort(),rooms.map(r=>r.id).sort());
  assert.deepEqual(await list(sha('other-library')),[]);
  await commit(c,newer.s,[newer.s],write('A',1,0,cell,'후'),1);
  verified(await c.save(first,1),{[body]:'전'+expected.seed[body]});
  verified(await c.save(last,1),{[cell]:'후'+expected.seed[cell]});
  assert.equal(server.runtimeStats().pool.peakResident,1);
  older.s.close();
  await until(()=>server.runtimeStats().connections===1);
  assert.equal((await c.join(rooms[33])).msg.head,0);
});

test('twelve live rooms in two resident slots retain independent content and serials',async t=>{
  const {server,c,path,stats}=await lab(t,{workers:2,maxDocs:2,roomLimit:12,n:2});
  const rooms=await Promise.all(Array.from({length:12},()=>c.create(input)));
  for(const r of rooms){
    r.ownerWS=(await c.join(r)).s;
    r.t=await c.ticket(r);
    r.guestWS=(await c.join(r,r.t)).s;
    assert.equal(r.guestWS.actor,'B');
    r.root=join(path,'rooms',r.id);
    r.inode=statSync(join(r.root,'original.hwpx')).ino;
  }
  assert.equal(server.active,12);assert.equal(server.runtimeStats().connections,24);
  assert.equal(stats().workers,2);assert.equal(stats().resident,2);
  assert.equal(stats().starts,2);
  assert.equal((await c.shared(rooms[0],'document',rooms[1].invite,{'x-member':rooms[1].t.member})).status,403);
  await assert.rejects(c.create(input),/HTTP 503/);
  const cross=await c.socket(rooms[0]),closed=once(cross,'close');
  c.enter(cross,rooms[1].t);
  assert.equal((await closed)[0],1008);
  await Promise.all(rooms.map(async(r,i)=>{
    r.action=write('A',1,0,body,String(i));
    await commit(c,r.ownerWS,[r.ownerWS,r.guestWS],r.action,1);
  }));
  for(const r of rooms){
    await commit(c,r.ownerWS,[r.ownerWS],r.action,1);
    const bad=c.wait(r.ownerWS,'reject');
    c.submit(r.ownerWS,{...r.action,text:'다름'});
    assert.equal((await bad).reason,'OP_CONFLICT');
    await commit(c,r.guestWS,[r.ownerWS,r.guestWS],write('B',1,1,cell,'나'),2);
    assert.equal((await c.save(r,1)).status,409);
  }
  for(const [i,r] of rooms.entries()){
    await commit(c,r.ownerWS,[r.ownerWS,r.guestWS],{type:'undo',actor:'A',target:body,base:2,group:'A.1',id:'A.2'},3);
    verified(await c.save(r,3),{[cell]:'나'+expected.seed[cell]});
    await commit(c,r.ownerWS,[r.ownerWS,r.guestWS],{type:'redo',actor:'A',target:body,base:3,group:'A.1',id:'A.3'},4);
    verified(await c.save(r,4),{[body]:i+expected.seed[body],[cell]:'나'+expected.seed[cell]});
    const original=join(r.root,'original.hwpx');
    assert.equal(statSync(original).ino,r.inode);assert.equal(sha(readFileSync(original)),source);
    assert.deepEqual(readdirSync(r.root).filter(v=>v.endsWith('.hwpx')),['original.hwpx']);
  }
  assert.equal(stats().peakResident,2);assert(stats().evictions>=10);
  assert.equal(stats().failures,0);
});
test('a busy lane expires only idle siblings and reloads them in FIFO order',async t=>{
  const path=mkdtempSync(join(tmpdir(),'onedit-busy-')),home=join(path,'rooms');
  mkdirSync(home);
  const identity='busy-sweep',files=createRuntimeFiles(),idleMs=60000;
  workspaceLedger(home,identity,true).close();
  const pool=createPool({home,identity,storagePin:pin,files,idleMs,workers:1,maxDocs:3,maxBytes:64<<20,limit:3});
  t.after(async()=>{
    await pool.close();files.clear();rmSync(path,{recursive:true,force:true});
    assert.equal(pool.stats().lanes[0].rooms,0);
  });
  async function create(){
    const credentials=freshCredentials(2),id=credentials.room,dir=join(home,id);
    mkdirSync(dir);
    createRecord(join(dir,'private.json'),{credentials,expires:Date.now()+3600000,pin});
    const {stamp}=await pool.run(id,{kind:'start',bytes:new Uint8Array(input),sha:source,name:'test.hwpx'});
    return {id,stamp};
  }
  const idle=await create(),busy=await create(),queued=await create();
  const edit=await pool.run(idle.id,{kind:'submit',expect:idle.stamp,actor:'A',joinedAt:0,
    action:write('A',1,0,body,'검')});
  const before=pool.stats();
  assert.equal(before.resident,3);
  assert.equal(before.lanes[0].rooms,3);
  // Run both sweeps in this turn, before worker messages can be processed.
  const first=pool.run(busy.id,{kind:'status',expect:busy.stamp});
  const second=pool.run(queued.id,{kind:'status',expect:queued.stamp});
  assert(pool.stats().lanes[0].busy);
  assert.equal(pool.stats().lanes[0].queued,1);
  const later=Date.now()+idleMs*2;
  pool.sweep(later);pool.sweep(later);
  assert.equal(pool.stats().resident,2);
  const third=pool.run(idle.id,{kind:'save',actor:'A',expect:edit.stamp});
  const [a,b,{result}]=await Promise.all([first,second,third]);
  assert.deepEqual(a.stamp,busy.stamp);assert.deepEqual(b.stamp,queued.stamp);
  verified({status:200,data:result.bytes,h:{'x-sha':result.sha}},{[body]:'검'+expected.seed[body]});
  const after=pool.stats();
  assert.equal(after.evictions,before.evictions+1);
  assert.equal(after.warm,before.warm+2);assert.equal(after.cold,before.cold+1);
  assert.equal(after.starts,before.starts);assert.equal(after.resident,3);
});
test('idle sockets and cursor updates use zero engines, edits resume after lane loss',async t=>{
  const {server,c,stats}=await lab(t,{workers:1,idleMs:120});
  const r=await c.create(input),b=await c.create(input);
  const a=(await c.join(r)).s,guest=(await c.join(r,await c.ticket(r))).s;
  const other=(await c.join(b)).s;
  await commit(c,a,[a,guest],write('A',1,0,body,'다'),1);
  await until(()=>stats().workers===0);
  assert.equal(stats().resident,0);
  const starts=stats().starts;
  const cursor=c.wait(guest,'cursor');
  a.send(JSON.stringify({type:'cursor',room:r.id,base:1,target:body,offset:1}));
  assert.equal((await cursor).offset,1);
  assert.equal(stats().starts,starts);
  await commit(c,other,[other],write('A',1,0,cell,'라'),1);
  await server.stopWorker(b.id);
  await commit(c,guest,[guest,a],write('B',1,1,cell,'마'),2);
  verified(await c.save(r,2),{[body]:'다'+expected.seed[body],[cell]:'마'+expected.seed[cell]});
  const rejoined=await c.join(b);
  assert.equal(rejoined.msg.head,1);
  assert.equal(rejoined.msg.serial,1);
  verified(await c.save(b,1),{[cell]:'라'+expected.seed[cell]});
});
test('expiry, forged credentials and revoked guests never wake a cold document',async t=>{
  const {c,stats}=await lab(t,{workers:1,idleMs:70,ttlMs:1650});
  const r=await c.create(input),a=(await c.join(r)).s;
  const ticket=await c.ticket(r),guest=(await c.join(r,ticket)).s;
  const closed=once(guest,'close');
  await until(()=>stats().workers===0);
  assert.equal((await closed)[0],4003);
  const starts=stats().starts;
  assert.equal((await c.shared(r,'document',r.invite,{'x-member':ticket.member})).status,410);
  const cross=await c.socket(r),denied=once(cross,'close');
  c.enter(cross,ticket);
  assert.equal((await denied)[0],1008);
  assert.equal(stats().starts,starts);
  await commit(c,a,[a],write('A',1,0,body,'바'),1);
  verified(await c.save(r,1),{[body]:'바'+expected.seed[body]});
});
test('rejected upload never replaces a different live working copy',async t=>{
  const {c}=await lab(t,{workers:1,maxDocs:1});
  const r=await c.create(input),a=(await c.join(r)).s;
  await commit(c,a,[a],write('A',1,0,body,'사'),1);
  await assert.rejects(c.create(Buffer.from('invalid package')),/HTTP 422/);
  verified(await c.save(r,1),{[body]:'사'+expected.seed[body]});
});

test('an interrupted upload can only finish with its checked original and initial access',t=>{
  const path=mkdtempSync(join(tmpdir(),'onedit-start-')),home=join(path,'rooms');
  const credentials=freshCredentials(2),dir=join(home,credentials.room);
  mkdirSync(dir,{recursive:true});
  const connection=workspaceLedger(home,'test',true);
  const options={credentials,connection,expires:Date.now()+60000};
  let engine=createDocument(dir,options);
  t.after(()=>{engine.dispose();connection.close();rmSync(path,{recursive:true,force:true})});
  const start=(bytes=input,name='test.hwpx')=>engine.run({kind:'start',bytes,name,sha:sha(bytes)});
  const original=join(dir,'original.hwpx'),link=join(dir,'link.json'),record=join(dir,'document.json');
  // Start with just the original, then fail after publishing the link.
  createFile(original,input);
  const inode=statSync(original).ino;
  connection.exec("CREATE TRIGGER fail_start BEFORE INSERT ON anchor BEGIN SELECT RAISE(ABORT,'START_FAILED'); END");
  assert.throws(()=>start(),/START_FAILED/);
  connection.exec('DROP TRIGGER fail_start');
  assert.equal(engine.stamp(),null);assert(!existsSync(record));
  const inodes=()=>[statSync(original).ino,statSync(link).ino],before=inodes();
  const other=open(input);
  try{
    other.insertText(0,6,0,'타');
    assert.throws(()=>start(checkedExport(other)),/ALREADY_OPEN/);
  }finally{other.free()}
  assert(!existsSync(record));assert.equal(start().stamp.head,0);
  // Simulate interruption immediately before the last exclusive publication.
  engine.dispose();renameSync(record,join(path,'unpublished.json'));
  const anchor=()=>connection.prepare('SELECT * FROM anchor WHERE room=?').get(credentials.room);
  const initial=anchor();
  engine=createDocument(dir,options);
  assert.throws(()=>start(input,'other.hwpx'),/LEDGER_BINDING/);
  assert(!existsSync(record));assert.equal(start().stamp.fileSha,source);
  assert.deepEqual(anchor(),initial);assert.deepEqual(inodes(),before);
  assert.equal(statSync(original).ino,inode);assert.deepEqual(readFileSync(original),input);
  assert.throws(()=>start(),/ALREADY_OPEN/);
  engine.dispose();renameSync(record,join(path,'published.json'));
  const sealed=storeLink(dir,credentials,{...readLink(dir,credentials),closed:true});
  engine=createDocument(dir,options);
  assert.throws(()=>start(),/ALREADY_OPEN/);
  assert(!existsSync(record));assert.deepEqual(readLink(dir,credentials),sealed);
});

test('a missing descriptor cannot reset a committed room after worker loss',async t=>{
  const {server,c,path}=await lab(t,{workers:1});
  const r=await c.create(input),a=(await c.join(r)).s;
  await commit(c,a,[a],write('A',1,0,body,'전'),1);
  await server.stopWorker(r.id);
  const dir=join(path,'rooms',r.id),record=join(dir,'document.json'),copy=join(path,'saved.json');
  renameSync(record,copy);
  const res=await c.shared(r,'start',r.owner,{'x-name':'test.hwpx','x-sha':source},input);
  assert.equal(res.status,409);assert(!existsSync(record));
  renameSync(copy,record);
  assert.equal((await c.join(r)).msg.head,1);
  verified(await c.save(r,1),{[body]:'전'+expected.seed[body]});
});

test('only consecutive waiting guest copies can share a turn, preserving order, reset and capacity',async()=>{
  const {roomMailbox}=await import('./room-delivery.mjs');
  let generation=0;
  const history=[],gate=Promise.withResolvers();
  const q=roomMailbox({maxCommandBytes:1,closed:()=>false,generation:()=>generation,settled(){}});
  const work=async rows=>{history.push(rows.join(''));if(rows[0]==='A')await gate.promise};
  const get=id=>q.downloads(work,id,3);
  const first=get('A');
  await Promise.resolve();
  const pending=[get('B'),get('C'),get('D'),get('E'),q.admit(()=>history.push('renew')),get('F'),get('G')];
  assert.equal(q.inflight,8);
  gate.resolve();
  await Promise.all([first,...pending]);
  assert.deepEqual(history,['A','BCD','E','renew','FG']);
  const stale=[get('H'),get('I')];generation++;
  await Promise.all([...stale.map(job=>assert.rejects(job,/OFFLINE/)),get('J')]);
  assert.deepEqual(history,['A','BCD','E','renew','FG','J']);
  const full=Array.from({length:256},()=>get('K'));
  await assert.rejects(get('L'),/CAPACITY/);
  await Promise.all(full);
  assert.equal(q.inflight,0);
});

test('guest admissions commit unique IDs, isolate refusal and roll back storage errors',t=>{
  const path=mkdtempSync(join(tmpdir(),'onedit-members-')),home=join(path,'rooms');
  const credentials=freshCredentials(4),dir=join(home,credentials.room);
  mkdirSync(dir,{recursive:true});
  const connection=workspaceLedger(home,'test',true);
  const options={credentials,connection,expires:Date.now()+60000};
  let engine=createDocument(dir,options);
  t.after(()=>{engine.dispose();connection.close();rmSync(path,{recursive:true,force:true})});
  engine.run({kind:'start',bytes:input,name:'fixture.hwpx',sha:source});
  const issue=(keys,occupied=[])=>engine.run({kind:'document',owner:false,available:true,keys,occupied,until:options.expires}).result;
  const count=()=>connection.prepare('SELECT count(*) n FROM clients').get().n;
  assert.deepEqual(issue(['a','b','a']).members.map(m=>m.actor),['B','C','B']);
  assert.equal(count(),2);
  assert.deepEqual(issue(['a','c'],['B']).members.map(m=>m.reason||m.actor),['DUPLICATE_WINDOW','D']);
  assert.equal(count(),3);
  connection.exec("CREATE TRIGGER reject_member BEFORE INSERT ON clients WHEN NEW.client='e' BEGIN SELECT RAISE(ABORT,'MEMBER_FAILED'); END");
  assert.throws(()=>issue(['d','e']),/MEMBER_FAILED/);
  assert.equal(count(),3);
  assert.equal(connection.isTransaction,false);
  engine.dispose();engine=createDocument(dir,options);
  const restored=issue(['c','a','b']);
  assert.deepEqual(restored.members.map(m=>m.actor),['D','B','C']);
  assert.equal(sha(restored.bytes),source);
  assert.equal(count(),3);
});

test('uncompleted downloads cannot reserve seats, ten active users still fill a room',async t=>{
  const {c,stats}=await lab(t,{workers:2,n:10,idleMs:120});
  const r=await c.create(input),a=(await c.join(r)).s;
  const accepted=await Promise.all(Array.from({length:9},()=>c.ticket(r)));
  assert.equal(new Set(accepted.map(x=>x.ticket)).size,9);
  const extra=await c.ticket(r);
  assert(extra.ticket);
  await until(()=>stats().workers===0);
  const members=await Promise.all(accepted.map(t=>c.join(r,t)));
  assert.equal(new Set(members.map(x=>x.msg.actor)).size,9);
  const denied=await c.shared(r,'document',r.invite,{'x-member':'f'.repeat(48)});
  assert.equal(denied.status,409);
  const peers=[a,...members.map(m=>m.s)];
  await commit(c,a,peers,write('A',1,0,body,'열'),1);
});


test('stop drains both the active SQLite transaction and queued rooms, including a refusal',async t=>{
  const p=mkdtempSync(join(tmpdir(),'onedit-drain-')),home=join(p,'rooms');
  mkdirSync(home);
  const db=workspaceLedger(home,'unit',true),commits=createCommitter(home,'unit');
  t.after(async()=>{await commits.stop();db.close();rmSync(p,{recursive:true,force:true})});
  const queued=[];
  const history=(room,create=false)=>new History(db,'binding-'+room,/^A$/,undefined,r=>queued.push(r),{room,create});
  for(const room of ['first','expired','last'])history(room,true).append({type:'write',actor:'A',id:'A.1',text:room});
  const settled=Promise.allSettled(queued.map((row,i)=>commits.append(row,i===1?Date.now()-1:0,i===0)));
  const stopped=commits.stop();
  assert.equal(commits.stats().pending,3);
  const [a,b,c]=await settled;
  assert.equal(a.status,'fulfilled');assert.equal(b.reason.message,'EXPIRED');assert.equal(c.status,'fulfilled');
  assert.deepEqual(queued.map(r=>history(r.room).head),[1,0,1]);
  await until(()=>commits.idle());
  await stopped;
  assert.equal(commits.stats().pending,0);
  assert.equal(commits.stats().workers,0);
  assert.equal(commits.stats().starts,commits.stats().exits);
});

test('an expired guest in a batch rolls back alone, no cross-room receipt or stale publication',async t=>{
  const p=mkdtempSync(join(tmpdir(),'onedit-batch-')),home=join(p,'rooms');
  mkdirSync(home);
  const db=workspaceLedger(home,'unit',true),commits=createCommitter(home,'unit');
  t.after(async()=>{await commits.stop();db.close();rmSync(p,{recursive:true,force:true})});
  const queued=[];
  const history=(room,create=false)=>new History(db,'binding-'+room,/^[AB]$/,undefined,r=>queued.push(r),{room,create});
  const a=write('B',1,0,body,'열'),b=write('B',1,0,body,'림');
  history('a',true).append(a);history('b',true).append(b);
  assert.equal(history('a').head,0);assert.equal(history('b').head,0);
  const [lost,ok]=await Promise.allSettled([commits.append(queued[0],Date.now()-1),commits.append(queued[1],0)]);
  assert.equal(lost.reason.message,'EXPIRED');assert.equal(ok.status,'fulfilled');
  assert.equal(history('a').head,0);assert.deepEqual(history('b').actions(1),[b]);
  await assert.rejects(commits.append({...queued[0],room:'b'},0),/OFFLINE/);
  await assert.rejects(commits.append(queued[1],0),/OFFLINE/);
  await commits.append(queued[0],0);
  assert.deepEqual(history('a').actions(1),[a]);
  assert.deepEqual(history('b').actions(1),[b]);
  assert.equal(commits.stats().written,2);
  assert.equal(commits.stats().refused,3);
  assert.throws(()=>new History(db,'binding-a',/^B$/,undefined,undefined,{room:'b',create:false}),/LEDGER_BINDING/);
  assert.throws(()=>workspaceLedger(home,'other-identity'),/LEDGER_WORKSPACE/);
  assert.throws(()=>history('c'),/LEDGER_STATE/);
});
test('rich command ledger survives worker eviction and preserves peer formatting on undo',async t=>{
  const {server,c}=await lab(t,{workers:1,maxDocs:1,n:2});
  const r=await c.create(input),a=(await c.join(r)).s,b=(await c.join(r,await c.ticket(r))).s;
  const k='c0_5_0_5';
  await commit(c,a,[a,b],{type:'edit',actor:'A',id:'A.1',group:'A.1',target:body,offset:0,base:0,
    kind:'caret',command:{type:'paragraph',props:{alignment:'center'}}},1);
  await commit(c,b,[a,b],{type:'edit',actor:'B',id:'B.1',group:'B.1',target:k,offset:0,base:0,
    kind:'cells',phase:2,anchor:{target:cell,offset:0},command:{type:'table-edit',operation:'merge'}},2);
  await c.create(input);
  const check=async(rev,cells)=>{
    const file=await c.save(r,rev);assert.equal(file.status,200);assert.equal(sha(file.data),file.h['x-sha']);
    const d=open(file.data);
    try{
      assert.equal(JSON.parse(d.getTableDimensions(0,5,0)).cellCount,cells);
      assert.equal(JSON.parse(d.getParaPropertiesAt(0,6)).alignment,'center');
    }finally{d.free()}
  };
  await check(2,14);
  await commit(c,b,[a,b],{type:'undo',actor:'B',id:'B.2',group:'B.1',target:k,base:2},3);
  await check(3,15);
  await commit(c,b,[a,b],{type:'redo',actor:'B',id:'B.3',group:'B.1',target:k,base:3},4);
  await check(4,14);
  assert.equal(server.active,2);
});

test('paged gateway reconnect and restore stay byte-equivalent to a legacy peer',async t=>{
  const {server,c}=await lab(t,{workers:1,n:4});
  const r=await c.create(input),owner=(await c.join(r)).s;
  const source='./'+readFileSync('runtime.path','utf8').trim()+'/src/';
  const {Model,operation}=await import(source+'live-model.js');
  const {HistoryInbox}=await import(source+'live-replay.js');
  const m=new Model(expected.seed);
  const actions=[];
  for(let i=0;i<131;i++){
    const a=operation(m,'A','A.'+(i+1),i,body,0,i?1:0,i%2?'나':'가');
    m.apply(a);actions.push({seq:i+1,action:a});
    await commit(c,owner,[owner],a,i+1);
  }
  const ticket=await c.ticket(r);
  const guest=await c.socket(r),inbox=new HistoryInbox(),parts=[];
  guest.on('data-message',msg=>{
    if(msg.type==='historyPart'){parts.push(msg.entries.length);inbox.append(msg)}
  });
  const {pin}=await import('./workspace-assets.mjs');
  const ready=c.wait(guest,'ready');
  guest.send(JSON.stringify({type:'enter',...ticket,last:1,edition:0,historyPages:1,app:pin.app}));
  const received=await ready;
  assert.deepEqual(inbox.finish(received,1),actions.slice(1));
  assert.deepEqual(parts,[128,2]);
  const native=c.wait(owner,'restored'),paged=c.wait(guest,'restored');
  const result=await c.shared(r,'restore',r.owner,{...c.headers(r,131),'x-version':'129','x-head':'131','x-link-generation':'0'});
  assert.equal(result.status,200);
  const legacy=await native,after=await paged;
  assert.equal(after.edition,132);
  assert.deepEqual(inbox.finish(after,0),legacy.log);
  assert.deepEqual(legacy.log,actions.slice(0,129));
  assert.deepEqual(parts,[128,2,128,1]);
  verified(await c.save(r,129,132),{[body]:'가'+expected.seed[body]});
  await until(()=>Object.values(server.runtimeStats().buffers).every(n=>n===0));
});

test('embedded requests share the global edit budget until completion, including rejection',async t=>{
  const {createSession}=await import('./room.mjs');
  const credentials=freshCredentials(2),dir=mkdtempSync(join(tmpdir(),'onedit-budget-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const payload=Buffer.from(JSON.stringify({query:'한글'.repeat(100)}));
  let held=0,entered=0,cap=payload.length;
  const gate=Promise.withResolvers();
  const room=createSession(dir,{credentials,expires:Date.now()+60000,
    reserve(n,kind){
      assert.equal(kind,'edits');
      if(held+n>cap)return null;
      held+=n;
      return ()=>held-=n;
    },
    async dispatch(){entered++;await gate.promise;return {stamp:{fileSha:source,edition:0,revision:0,head:0}}}
  });
  const request=async(body)=>{
    const req={headers:{authorization:'Bearer '+credentials.tickets[0],'content-length':String(body.length)},
      async *[Symbol.asyncIterator](){yield body}};
    const res={writeHead(status){this.status=status},end(){}};
    await room.share('shared/status',req,res);
    return res.status;
  };
  const first=request(payload);
  await until(()=>entered===1);
  assert.equal(held,cap);
  assert.equal(await request(payload),503);
  gate.resolve();
  assert.equal(await first,200);
  assert.equal(held,0);
  assert.equal(await request(Buffer.from('invalid')),400);
  assert.equal(held,0);
});

test('silent handshakes do not displace a joined editor or prevent owner entry',async t=>{
  const {c,server}=await lab(t,{workers:1,n:2});
  const room=await c.create(input);
  const peer=await c.join(room,await c.ticket(room));
  const idle=[];
  for(let i=0;i<5;i++)idle.push(await c.socket(room));
  const owner=await c.join(room);
  assert.equal(owner.msg.actor,'A');
  assert.equal(peer.s.readyState,1);
  await delay(5100);await until(()=>server.runtimeStats().connections===2);
});

test('only persistent Host seats park after a warning and return on the same valid grant',async t=>{
  const min=60000,origin='https://host.invalid';
  let now=Date.now();
  t.mock.method(Date,'now',()=>now); // Advance this test's gateway only, not WebSocket or worker timers.
  const {c,server,stats}=await lab(t,{workers:1,n:2,idleMs:100});
  const legacy=await c.join(await c.create(input));
  assert.equal(legacy.msg.idleV1,undefined);
  const key=new URL(server.launcher).hash.split('=')[1];
  const r=JSON.parse(c.check(await c.post('/workspace/new',key,{
    'X-Onedit-Mode':'host-only-v1','X-Onedit-Lifetime':'explicit-close-v1'
  }),201).data);
  c.check(await c.shared(r,'start',r.owner,{'X-Name':'test.hwpx','X-Sha':source},input),201);
  const request=async(name,data={},cred=r.owner)=>c.check(await c.shared(r,name,cred,
    {'Content-Type':'application/json'},Buffer.from(JSON.stringify(data))));
  const {generation,edition,extensions}=JSON.parse((await request('status')).data);
  assert(extensions.includes('idle-session-v1'));
  const join=async(userId,role='editor')=>{
    const sessionId=userId+'-session';
    const grant=JSON.parse((await request('admit',{source,generation,edition,userId,sessionId,role,
      documentId:'synthetic',origin,alias:userId,expiresAt:now+120*min})).data);
    const redeemed=await request('redeem',{origin,sessionId},grant.sessionProof.split('.')[1]);
    const ticket={ticket:redeemed.h['x-ticket'],fileSha:source};
    const {s,msg}=await c.join(r,ticket);
    assert.equal(msg.idleV1,true);
    return {s,ticket};
  };
  const {s:a,ticket:ticketA}=await join('first');
  const {s:b,ticket:ticketB}=await join('second','viewer');
  const send=(s,type,fields={})=>s.send(JSON.stringify({type,room:s.room,...fields}));
  const probe=async s=>{
    const awake=c.wait(s,'awake',3000);
    send(s,'probe',{nonce:1});await awake;
  };
  const advance=(ms,s,type)=>{
    const next=c.wait(s,type,3000);now+=ms;return next;
  };
  send(b,'idleHold');await probe(b);
  const away=await advance(10*min,b,'online');
  assert.deepEqual(away.away,[a.actor,b.actor]);
  await until(()=>stats().workers===0);
  const starts=stats().starts;
  const active=c.wait(b,'online',3000);
  send(a,'activity');assert.deepEqual((await active).away,[b.actor]);
  send(a,'away');await probe(a);
  assert.equal((await advance(30*min,a,'idleWarning')).seconds,60);
  now+=59000;await delay(150);await probe(a);
  assert.equal(stats().starts,starts);
  await commit(c,a,[a,b],write(a.actor,1,0,body,'확인'),1);
  // A real edit clears the old deadline. An overdue sweep must issue a new
  // warning before removal even when a foreground timer was throttled.
  assert.equal((await advance(31*min,a,'idleWarning')).seconds,60);
  const closed=once(a,'close');now+=min;
  assert.equal((await closed)[0],4008);
  await probe(b);await probe(legacy.s);
  const third=await join('third');
  const full=await c.socket(r),busy=once(full,'close');
  c.enter(full,ticketA);
  assert.equal((await busy)[0],4009);
  send(b,'idleSafe');
  await c.wait(b,'idleWarning',3000);
  const parked=once(b,'close');send(b,'idlePark');
  assert.equal((await parked)[0],4008);
  const returned=await c.join(r,ticketA);
  assert.equal(returned.msg.head,1);
  assert.equal(returned.msg.log[0].action.text,'확인');
  await request('revoke',{userId:'second'});
  const denied=await c.socket(r),rejected=once(denied,'close');
  c.enter(denied,ticketB);
  assert.equal((await rejected)[0],1008);
  await probe(third.s);await probe(legacy.s);
});

test('resumption metadata is bounded and expires independently, without input or proposal content',()=>{
  const store=resumeStore({maxRooms:1,maxBytes:4096});
  const until=Date.now()+20000,privateText='not retained';
  const a={key:'a',expiresAt:until,privateText,proposals:new Map([['x',privateText]]),
    completed:new Map([['x',{id:'p',tokenHash:'h',revision:3,privateText}]])};
  const b={key:'b',expiresAt:until+100,role:'viewer'};
  const view={head:3,privateText},receipt={sha:'digest',privateText};
  const limited=resumeStore({maxGrants:2});
  assert(limited.save('a',view,receipt,new Map([['a',a]])));
  assert(!limited.save('blocked',view,receipt,new Map([['a',a],['b',b]])));
  assert.equal(limited.stats().grants,1);assert.equal(limited.stats().rooms,1);
  limited.forget('a');
  assert(limited.save('b',view,receipt,new Map([['a',a],['b',b]])));
  assert(store.save('one',view,receipt,[a,b]));
  const before=store.stats();
  assert.equal(before.grants,2);
  assert(!store.save('two',view,receipt,[a]));
  assert.equal(store.stats().bytes,before.bytes);
  assert(!JSON.stringify(store.peek('one')).includes(privateText));
  assert.deepEqual(store.peek('one').grants[0].completed.get('x'),{id:'p',tokenHash:'h',revision:3});
  store.sweep(until);
  assert(!store.permits('one','a'));assert(store.permits('one','b'));
  assert.equal(store.peek('one').grants[0].role,'viewer');
  assert(store.stats().bytes<before.bytes);
  store.sweep(until+100);
  assert.deepEqual(store.stats(),{rooms:0,grants:0,bytes:0,refusals:1});
  assert(!store.save('two',view,receipt,[a,{...b,alias:'가'.repeat(2000)}]));
  assert.equal(store.stats().bytes,0);assert(!store.has('two'));
  assert(store.save('two',view,receipt,[a]));
  store.forget('two');assert.equal(store.stats().grants,0);
});

async function persistentLab(t,roomLimit,options={}){
  const {server,c,path}=await lab(t,{workers:1,n:2,roomLimit,idleMs:120,...options});
  const token=new URL(server.launcher).hash.split('=')[1];
  const create=()=>c.post('/workspace/new',token,{
    'X-Onedit-Mode':'host-only-v1','X-Onedit-Lifetime':'explicit-close-v1'
  });
  const openRoom=async(index)=>{
    const r=JSON.parse(c.check(await create(),201).data);
    c.check(await c.shared(r,'start',r.owner,{'X-Name':'test.hwpx','X-Sha':source},input),201);
    const call=(op,data={},credential=r.owner)=>c.shared(r,op,credential,
      {'Content-Type':'application/json'},Buffer.from(JSON.stringify(data)));
    const status=JSON.parse(c.check(await call('status')).data);
    const sessionId='session-'+index,origin='https://host.invalid';
    const auth={source,generation:status.generation,edition:status.edition,sessionId,
      userId:'peer',documentId:'document-'+index,role:'editor',alias:'peer',origin,expiresAt:Date.now()+3600000};
    const grant=JSON.parse(c.check(await call('admit',auth)).data);
    const ticket={ticket:c.check(await call('redeem',{origin,sessionId},grant.sessionProof.split('.')[1])).h['x-ticket'],fileSha:source};
    const {s}=await c.join(r,ticket);
    await commit(c,s,[s],write(s.actor,1,0,body,'회의'+index),1);
    return {r,s,ticket,call,auth};
  };
  const park=async({s})=>{
    const end=once(s,'close');
    s.send(JSON.stringify({type:'idlePark',room:s.room}));assert.equal((await end)[0],4008);
  };
  const reject=async({r,ticket},code)=>{
    const s=await c.socket(r),end=once(s,'close');
    c.enter(s,ticket);assert.equal((await end)[0],code);
  };
  return {server,c,path,create,openRoom,park,reject,records:()=>server.runtimeStats().parked};
}

test('listener returns before speculative Core reads and shares one startup with immediate entry',async t=>{
  t.mock.method(process,'availableMemory',()=>2**32);
  const {server,c,stats}=await lab(t,{workers:2,maxDocs:2,warmIdleMs:30_000,warmRssMiB:4096});
  assert.equal(stats().workers,0);
  assert.equal(server.runtimeStats().hasCore,false);
  const room=await c.create(input),{s}=await c.join(room);
  assert.equal(s.actor,'A');
  assert.equal(stats().starts,1);
  assert.equal(server.runtimeStats().compileCount,1);
});

test('scheduled warmup rechecks memory before allocating an isolate',async t=>{
  let available=2**32;
  t.mock.method(process,'availableMemory',()=>available);
  const {server,stats}=await lab(t,{workers:2,maxDocs:2,warmIdleMs:30_000,warmRssMiB:4096});
  available=0;
  await until(()=>stats().warmup.skipped===1);
  assert.equal(stats().workers,0);
  assert.equal(server.runtimeStats().hasCore,false);
});

test('warm startup is opt-in and constrained headroom never blocks real opens',async t=>{
  for(const [key,value] of [['warmIdleMs',-1],['warmReserveMiB',127],['warmRssMiB',Infinity]])
    await assert.rejects(startWorkspace('',{[key]:value}),/WARM_/);
  const cold=await lab(t,{workers:1});
  assert.equal(cold.stats().warmup.prestarts,0);
  assert.equal(cold.stats().workers,0);
  assert.equal(cold.server.runtimeStats().hasCore,false);
  t.mock.method(process,'availableMemory',()=>0);
  const {server,c,stats}=await lab(t,{workers:1,warmIdleMs:30_000,idleMs:120});
  assert.equal(stats().warmup.skipped,1);
  assert.equal(stats().workers,0);
  const room=await c.create(input),{s}=await c.join(room);
  assert.equal(s.actor,'A');
  await until(()=>stats().workers===0);
  assert(stats().warmup.pressureRetired>0);
  assert.equal(stats().resident,0);
  assert.equal(server.runtimeStats().connections,1);
  await commit(c,s,[s],write('A',1,0,body,'재개'),1);
  verified(await c.save(room,1),{[body]:'재개'+expected.seed[body]});
});

test('warm pool retains one empty verified isolate, discards documents and enforces parked grants',async t=>{
  let available=2**32;
  t.mock.method(process,'availableMemory',()=>available);
  const {server,c,openRoom,park,reject}=await persistentLab(t,3,{
    warmIdleMs:30_000,warmRssMiB:4096,workers:2,maxDocs:2
  });
  const stats=()=>server.runtimeStats().pool;
  const idle=()=>until(()=>!server.active&&stats().warmup.standby===1&&stats().workers===1&&!stats().resident);
  await idle();
  assert.equal(stats().warmup.prestarts,1);
  assert.equal(stats().completed,0);
  assert.equal(server.runtimeStats().compileCount,1);
  assert.equal(server.runtimeStats().parked.rooms,0);
  const first=await openRoom(1);
  assert.equal(stats().warmup.reuses,1);
  await park(first);
  await idle();
  const second=await openRoom(2);
  assert.equal(stats().starts,1);
  const resume=await c.join(first.r,first.ticket);
  assert.equal(resume.msg.head,1);
  assert.equal(resume.msg.log[0].action.text,'회의1');
  assert.equal(stats().workers,2);
  assert.equal(server.runtimeStats().compileCount,1);
  await park(resume);await park(second);
  await idle();
  assert.equal(JSON.parse(c.check(await first.call('revoke',{userId:'peer'})).data).revoked,1);
  await reject(first,1008);
  assert.equal(JSON.parse(c.check(await second.call('status')).data).head,1);
  const {stages}=stats();
  for(const stage of ['coreReady','workerReady','newQueue','newLoad','newWork','existingQueue',
      'existingLoad','existingWork','existingHit','existingCold','sourceInspect','sourceRegister','sourceRestore']){
    assert(stages[stage]?.count>0&&stages[stage].totalMs>=0,stage);
  }
  assert.equal(stages.newWork.count,2);
  assert.equal(stages.existingWork.count,3);
  assert.equal(stages.existingHit.count+stages.existingCold.count,3);
  available=0;
  await until(()=>!server.runtimeStats().hasCore&&!stats().workers);
  assert.equal(stats().warmup.pressureRetired,1);
  const restored=await c.join(second.r,second.ticket);
  assert.equal(restored.msg.head,1);
  assert.equal(restored.msg.log[0].action.text,'회의2');
});

test('warm idle timeout releases speculative resources without a request or a room',async t=>{
  t.mock.method(process,'availableMemory',()=>2**32);
  const {server,stats}=await lab(t,{workers:1,warmIdleMs:1500,idleMs:100,warmRssMiB:4096});
  await until(()=>stats().warmup.standby===1);
  await until(()=>!server.runtimeStats().hasCore&&!stats().workers);
  assert.equal(stats().warmup.idleRetired,1);
  assert.equal(stats().starts,1);
  assert.equal(stats().exits,1);
  assert.equal(stats().completed,0);
  assert.equal(server.active,0);
});

test('three active rooms protect their slots, three parked grants release them and recover the exact log',async t=>{
  const {c,server,create,openRoom,park,records}=await persistentLab(t,3);
  const rooms=[await openRoom(1),await openRoom(2),await openRoom(3)];
  assert.equal((await create()).status,503);
  for(const first of rooms)await park(first);
  await until(()=>server.active===0);
  assert.equal(records().rooms,3);assert.equal(records().grants,3);
  const fourth=await openRoom(4);
  assert.equal(server.active,1);
  await park(fourth);
  for(const [i,{r,ticket,s,call,auth}] of rooms.entries()){
    const resume=await c.join(r,ticket);
    assert.equal(resume.s.actor,s.actor);assert.equal(resume.msg.head,1);
    assert.equal(resume.msg.log[0].action.text,'회의'+(i+1));
    assert.equal((await call('admit',{...auth,sessionId:auth.sessionId+'x'})).status,409);
  }
  assert.equal(records().grants,1);assert.equal(server.active,3);
  assert.equal((await create()).status,503);
});

test('owner status, revoke and explicit finish remain available while all editing slots are occupied',async t=>{
  const {server,c,openRoom,park,reject,records}=await persistentLab(t,1);
  const prior=await openRoom(1);
  await park(prior);
  const end=await openRoom(2);
  const stamp=JSON.parse(c.check(await end.call('status')).data);
  const archived=c.check(await end.call('export',stamp));
  await park(end);
  const active=await openRoom(3);
  assert.equal(records().rooms,2);
  await reject(prior,4009);
  assert.equal(JSON.parse(c.check(await prior.call('status')).data).head,1);
  assert.equal(JSON.parse(c.check(await prior.call('revoke',{userId:'peer'})).data).revoked,1);
  await reject(prior,1008);
  assert.equal(JSON.parse(c.check(await end.call('finish',{...stamp,archiveSha:sha(archived.data)})).data).closed,true);
  await reject(end,1008);
  assert.equal(records().grants,0);assert.equal(server.active,1);
  await commit(c,active.s,[active.s],write(active.s.actor,2,1,cell,'유지'),2);
});

async function quietHost(t){
  const lab=await persistentLab(t,2);
  const {server,c,openRoom,park}=lab;
  const row=await openRoom(5);
  await park(row);
  const status=()=>row.call('status').then(r=>JSON.parse(c.check(r).data));
  const before=await status();
  assert.equal(JSON.parse(c.check(await row.call('revoke',{userId:'peer'})).data).revoked,1);
  const quiet=()=>until(()=>!server.active&&!server.runtimeStats().pool.workers);
  await quiet();
  return {...lab,...row,before,status,quiet};
}

test('owner-only status of a detached document does not open Core, renew grants or skip the next checked job',async t=>{
  const {server,status,before,quiet,call,c,reject,r,ticket}=await quietHost(t);
  const stats=()=>server.runtimeStats().pool;
  const old=stats();
  assert.equal((await call('status',{},ticket.ticket)).status,403);
  for(let i=0;i<3;i++){
    assert.deepEqual(await status(),before);
    await quiet();
  }
  assert.equal(stats().cold,old.cold);
  assert.equal(stats().starts,old.starts);
  assert.equal(stats().resident,0);
  await reject({r,ticket},1008);
  const saved=c.check(await call('export',before));
  assert.equal(sha(saved.data),saved.h['x-sha']);
  assert(stats().cold>old.cold);
  verified(saved,{[body]:'회의5'+expected.seed[body]});
  await quiet();
  assert.equal(JSON.parse(c.check(await call('finish',before)).data).closed,true);
  assert.equal((await status()).closed,true);
});

test('a changed committed tip cannot use a cached owner summary',async t=>{
  const {status,before,server,call,path,r}=await quietHost(t);
  assert.deepEqual(await status(),before);
  const db=new DatabaseSync(join(path,'changes.db'));
  try{db.prepare("UPDATE anchor SET digest='changed' WHERE room=?").run(r.id)}
  finally{db.close()}
  const old=server.runtimeStats().pool.cold;
  assert.notEqual((await call('status')).status,200);
  assert(server.runtimeStats().pool.cold>old);
});

test('a replaced original invalidates a dormant owner summary without changing the document',async t=>{
  const {status,before,server,path,r}=await quietHost(t);
  const file=join(path,'rooms',r.id,'original.hwpx');
  const old=server.runtimeStats().pool.cold;
  renameSync(file,file+'.previous');
  createFile(file,input);
  assert.deepEqual(await status(),before);
  assert(server.runtimeStats().pool.cold>old);
});

test('HTTP and socket operations share order and release reservations on rejection and generation changes',async()=>{
  const {roomMailbox}=await import('./room-delivery.mjs');
  let busy=0,done=0,closed=false,generation=0;
  const order=[];
  const queue=roomMailbox({maxCommandBytes:12*1024*1024,closed:()=>closed,generation:()=>generation,
    settled:()=>done++,reserve:(bytes,kind)=>{
      assert.equal(kind,'edits');
      if(bytes===77)return null;
      busy+=bytes;
      return ()=>{busy-=bytes};
    }});
  const a=queue.admit(async()=>{order.push(1);await Promise.resolve();order.push(2);throw Error('COMMAND')},3);
  const b=queue.admit(()=>{order.push(3);generation++;return 2},4);
  const c=queue.admit(()=>order.push(4),5);
  assert.equal(queue.inflight,3);
  assert.equal(busy,12);
  await Promise.all([assert.rejects(a,/COMMAND/),b.then(r=>assert.equal(r,2)),assert.rejects(c,/OFFLINE/)]);
  await queue.tail;
  assert.equal(done,3);assert.equal(busy,0);assert.deepEqual(order,[1,2,3]);
  assert.equal(queue.inflight,0);
  await assert.rejects(queue.admit(()=>0,77),/CAPACITY/);
  await assert.rejects(queue.admit(()=>0,13*1024*1024),/CAPACITY/);
  const heavy=queue.admit(()=>true,9*1024*1024);
  await assert.rejects(queue.admit(()=>0,1),/CAPACITY/);
  assert.equal(await heavy,true);
  const last=queue.admit(()=>order.push(5),6);
  closed=true;
  await assert.rejects(last,/OFFLINE/);
  await assert.rejects(queue.admit(()=>order.push(6),1),/CAPACITY/);
  assert.deepEqual(order,[1,2,3]);assert.equal(queue.inflight,0);assert.equal(busy,0);assert.equal(done,5);
});

test('a verified owner status with no grants also fits the control slot, without admitting an editor',async t=>{
  const {c,server,openRoom,call,before,create,status}=await quietHost(t);
  const first=await openRoom(6),second=await openRoom(7);
  const cold=server.runtimeStats().pool.cold;
  assert.equal(server.active,2);
  assert.equal((await call('status',{},'not-a-ticket')).status,403);
  assert.deepEqual(await status(),before);
  assert.equal(server.runtimeStats().pool.cold,cold);
  assert.equal(server.active,2);
  assert.equal((await create()).status,503);
  await commit(c,first.s,[first.s],write(first.s.actor,2,1,cell,'first'),2);
  await commit(c,second.s,[second.s],write(second.s.actor,2,1,cell,'second'),2);
});

test('a detached grant cannot make a changed ledger tip authoritative for status',async t=>{
  const {server,openRoom,c,park,path}=await persistentLab(t,1);
  const row=await openRoom(1);
  const before=JSON.parse(c.check(await row.call('status')).data);
  await park(row);
  await until(()=>!server.active&&!server.runtimeStats().pool.workers);
  const cold=server.runtimeStats().pool.cold;
  assert.deepEqual(JSON.parse(c.check(await row.call('status')).data),before);
  assert.equal(server.runtimeStats().pool.cold,cold);
  const db=new DatabaseSync(join(path,'changes.db'));
  try{db.prepare("UPDATE anchor SET digest='changed' WHERE room=?").run(row.r.id)}
  finally{db.close()}
  assert.notEqual((await row.call('status')).status,200);
});

import {residency} from './workspace-residency.mjs';
test('resident headroom has hysteresis and a hard ceiling, scan resistance ages out',()=>{
  const c=residency({target:3,limit:4,maxBytes:100});
  assert.equal(c.ceiling(20,20,20),3);
  assert.equal(c.ceiling(20,20,10),4);
  assert.equal(c.ceiling(20,20,34),4);
  assert.equal(c.ceiling(20,20,35),3);
  assert.equal(c.ceiling(20,20,34),3);
  assert.equal(residency({target:2,limit:2,maxBytes:100}).ceiling(0,0,0),2);
  const docs=new Map([['a',1],['b',1],['c',1],['d',1]]);
  c.loaded('d',true);
  assert.equal(c.victim(docs),'d');
  c.reused('d');assert.equal(c.victim(docs),'a');
  for(const next of ['e','f','g','h']){
    docs.set(next,1);c.loaded(next,true);
    assert.equal(c.victim(docs),next==='h'?'a':next);
    c.forget(next);docs.delete(next);
  }
});
test('extra residents shrink independently, preserve edits and reload from durable state',async t=>{
  const path=mkdtempSync(join(tmpdir(),'onedit-elastic-')),home=join(path,'rooms');
  mkdirSync(home);
  const identity='elastic',files=createRuntimeFiles(),idleMs=60000;
  workspaceLedger(home,identity,true).close();
  const pool=createPool({home,identity,storagePin:pin,files,idleMs,workers:1,maxDocs:4,residentTarget:2,maxBytes:240<<20,limit:6});
  t.after(async()=>{await pool.close();files.clear();rmSync(path,{recursive:true,force:true})});
  const rooms=[];
  for(let i=1;i<=4;i++){
    const credentials=freshCredentials(2),id=credentials.room,dir=join(home,id);
    mkdirSync(dir);
    createRecord(join(dir,'private.json'),{credentials,expires:Date.now()+3600000,pin});
    const start=await pool.run(id,{kind:'start',bytes:new Uint8Array(input),sha:source,name:'test.hwpx'});
    const {stamp}=await pool.run(id,{kind:'submit',actor:'A',joinedAt:0,expect:start.stamp,action:write('A',1,0,body,String(i))});
    rooms.push({id,stamp});
  }
  assert.equal(pool.stats().resident,4);
  const first=rooms[0],last=rooms[3];
  const pending=pool.run(first.id,{kind:'status',expect:first.stamp});
  pool.sweep(Date.now()+idleMs/2);
  assert.equal(pool.stats().resident,2);
  await pending;
  for(const [i,r] of [first,last,rooms[1],rooms[2]].entries()){
    const {result}=await pool.run(r.id,{kind:'save',actor:'A',expect:r.stamp});
    verified({status:200,data:result.bytes,h:{'x-sha':result.sha}},{[body]:[1,4,2,3][i]+expected.seed[body]});
  }
  assert.equal(pool.stats().peakResident,4);
  assert.equal(pool.stats().cold,6);
  assert.equal(pool.stats().failures,0);
});

test('competing link rooms share durable turns without sharing revisions, guest expiry or personal undo',async t=>{
  const path=mkdtempSync(join(tmpdir(),'onedit-link-turn-')),home=join(path,'rooms');
  mkdirSync(home);
  const identity='link-turns',files=createRuntimeFiles(),credentials=freshCredentials(3);
  const id=credentials.room,dir=join(home,id);
  mkdirSync(dir);
  createRecord(join(dir,'private.json'),{credentials,expires:Date.now()+3600000,pin});
  workspaceLedger(home,identity,true).close();
  const pool=createPool({home,identity,storagePin:pin,files,idleMs:60000,workers:1,maxDocs:2,maxBytes:64<<20,limit:4});
  t.after(async()=>{await pool.close();files.clear();rmSync(path,{recursive:true,force:true})});
  const start=pool.run(id,{kind:'start',bytes:new Uint8Array(input),sha:source,name:'test.hwpx'});
  assert.equal(pool.competing(id),false);
  assert.equal(pool.competing('another'),true);
  let {stamp}=await start;
  assert.equal(pool.competing('another'),false);
  const row=(action,until)=>({actor:action.actor,joinedAt:0,embedded:false,until,action});
  const owner=row(write('A',1,0,body,'전'),0),guest=row(write('B',1,0,cell,'나'),Date.now()+60000);
  const batch=items=>pool.run(id,{kind:'submit',expect:stamp,batch:items,until:batchDeadline(items)});
  for(const rows of [[owner,guest],[guest,owner]]){
    assert.equal(batchDeadline(rows),guest.until);
    const expired=rows.map(r=>r===guest?{...r,until:Date.now()-1}:r);
    await assert.rejects(batch(expired),/EXPIRED/);
    assert.deepEqual((await pool.run(id,{kind:'status',expect:stamp})).stamp,stamp);
  }
  const rejected=row(write('C',1,0,body,'거절'),guest.until);
  rejected.actor='A';
  const accepted=await batch([owner,rejected,guest]);
  assert.deepEqual(accepted.result.items.map(r=>r.error??r.entry.seq),[1,'ACCESS',2]);
  stamp=accepted.stamp;
  assert.equal(stamp.revision,2);
  const again=await batch([guest,owner]);
  assert.deepEqual(again.stamp,stamp);
  assert(again.result.items.every(r=>r.duplicate));
  pool.sweep(Date.now()+120000);
  const undone=await pool.run(id,{kind:'submit',expect:stamp,actor:'A',joinedAt:0,
    action:{type:'undo',actor:'A',target:body,base:2,group:'A.1',id:'A.2'}});
  const {result}=await pool.run(id,{kind:'save',actor:'A',expect:undone.stamp});
  verified({status:200,data:result.bytes,h:{'x-sha':result.sha}},{[cell]:'나'+expected.seed[cell]});
});
