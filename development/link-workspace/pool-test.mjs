// In the assembled directory: ONEDIT_FILE=<synthetic 공동작성.hwpx> node pool-test.mjs
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {workspaceLedger} from './workspace-ledger.mjs';
import {createCommitter} from './workspace-commits.mjs';
import {History} from './room-history.mjs';
import {once} from 'node:events';
import {readFileSync,mkdirSync,mkdtempSync,rmSync,statSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {startWorkspace} from './workspace-server.mjs';
import {workspaceClient,write} from './pool-fixture.mjs';
import {open,inspectFile,sha} from './source.mjs';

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

test('nine existing reservations can join together after the worker goes cold',async t=>{
  const {c,stats}=await lab(t,{workers:2,n:10,idleMs:120});
  const r=await c.create(input),a=(await c.join(r)).s;
  const accepted=await Promise.all(Array.from({length:9},()=>c.ticket(r)));
  assert.equal(new Set(accepted.map(x=>x.ticket)).size,9);
  const denied=await c.shared(r,'document',r.invite,{'x-member':'f'.repeat(48)});
  assert.equal(denied.status,409);
  await until(()=>stats().workers===0);
  const members=await Promise.all(accepted.map(t=>c.join(r,t)));
  assert.equal(new Set(members.map(x=>x.msg.actor)).size,9);
  const peers=[a,...members.map(m=>m.s)];
  await commit(c,a,peers,write('A',1,0,body,'열'),1);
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
