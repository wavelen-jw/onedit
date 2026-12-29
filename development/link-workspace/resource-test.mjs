import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {EventEmitter} from 'node:events';
import {History} from './room-history.mjs';
import {checkEnvelope} from './room-engine.mjs';
import {acceptSocket,sendFile,createSession,freshCredentials,pin} from './room.mjs';
import {memberToken} from './room-access.mjs';
test('bounded history replays charges and isolates rooms',()=>{
 const db=new DatabaseSync(':memory:');
 const load=room=>new History(db,room,/^A$/,null,null,{room,actorBytes:500});
 const a=load('one'),op={id:'A.1',actor:'A',type:'undo'};
 a.append(op);
 const restored=load('one');
 assert.throws(()=>restored.append({...op,id:'A.2'}),/HISTORY_LIMIT/);
 assert.equal(load('one').head,1);
 load('two').append(op);
 assert.equal(load('two').head,1);
 for(const type of ['write','undo','redo','edit']){
   checkEnvelope({...op,type});
   assert.throws(()=>checkEnvelope({...op,type,unused:'x'}));
 }
 db.close();
});
test('stalled download releases exactly once',()=>{
 const r=new EventEmitter();let released=0;
 Object.assign(r,{setTimeout(ms,f){if(ms)this.fire=f},writeHead(){},write(){return false},destroy(){this.emit('close')}});
 sendFile(r,{bytes:new Uint8Array(5)}, {},()=>()=>released++,'A');
 r.fire();r.emit('finish');assert.equal(released,1);
});

import {downloadBudget} from './workspace-server.mjs';
import {ledgerWriter} from './room-history.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
test('one maximum export per room leaves room for an unrelated download',()=>{
  let used=0;
  const take=downloadBudget(n=>{
    if(used+n>128<<20)return null;
    used+=n;return ()=>{used-=n};
  });
  const first=take('r','A',16<<20);
  assert.equal(take('r','A',1),null);
  const second=take('r','B',48<<20);
  assert.equal(take('r','C',1),null);
  const other=take('s','A',64<<20);
  assert.equal(take('t','C',1),null);
  first();first();second();other();assert.equal(used,0);
});
test('storage floor refuses before any mutation, then the same operation commits',t=>{
  const dir=mkdtempSync(join(tmpdir(),'onedit-ledger-'));
  const db=new DatabaseSync(join(dir,'ledger.db'));
  t.after(()=>{db.close();rmSync(dir,{recursive:true})});
  const h=new History(db,'one',/^A$/);
  h.write=ledgerWriter(db,Number.MAX_SAFE_INTEGER);
  const op={id:'A.1',actor:'A',type:'undo'};
  assert.throws(()=>h.append(op),/LOW_STORAGE/);
  assert.equal(h.head,0);assert.equal(new History(db,'one',/^A$/).head,0);
  h.write=ledgerWriter(db,0);h.append(op);
  assert.equal(new History(db,'one',/^A$/).head,1);
});

test('pending socket deadline and rejection grace are cancelled on close',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const socket=()=>{
    const s=new EventEmitter();
    s.close=code=>{s.code=code};
    s.terminate=()=>{s.ended=(s.ended??0)+1;s.emit('close')};
    acceptSocket(s,()=>assert.fail('not authenticated'));
    return s;
  };
  const early=socket(), silent=socket(), invalid=socket();
  early.emit('close');
  invalid.emit('message',Buffer.from('{}'));
  assert.equal(invalid.code,1008);
  t.mock.timers.tick(500);
  assert.equal(invalid.ended,1);
  assert.equal(silent.ended,undefined);
  t.mock.timers.tick(4500);
  assert.equal(silent.ended,1);
  assert.equal(invalid.ended,1);
  assert.equal(early.ended,undefined);
});

test('pressure is advisory on live plain commits only, once per durable turn even on an isolated link',async t=>{
  const credentials=freshCredentials(2),room=credentials.room;
  const log=[],turns=[];
  let now=0;
  t.mock.method(performance,'now',()=>now);
  const session=createSession(join(tmpdir(),room),{credentials,dispatch(job){
    const stamp=()=>({edition:0,head:log.length,revision:log.length});
    if(job.kind==='enter')return {stamp:stamp(),result:{lengths:{},log}};
    assert.equal(job.kind,'submit');
    const apply=({action})=>{
      const old=log.find(row=>row.action.id===action.id);
      if(old)return {entry:old,duplicate:true};
      const entry={action,seq:log.length+1};
      log.push(entry);
      return {entry,length:log.length};
    };
    if(!log.length)now+=140;
    turns.push(job.batch?.length??1);
    const result=job.batch?{items:job.batch.map(apply)}:apply(job);
    return {stamp:stamp(),result};
  }});
  t.after(()=>session.close());
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  function enter(ticket){
    const s=Object.assign(new EventEmitter(),{readyState:1,bufferedAmount:0,commits:[],
      send(raw,done){const m=JSON.parse(raw);if(m.type==='commit')this.commits.push(m);done()},
      terminate(){this.readyState=3;this.emit('close')}});
    session.connect(s,{type:'enter',ticket,app:pin.app,last:0});
    return s;
  }
  const a=enter(credentials.tickets[0]),b=enter(memberToken(credentials,{generation:0},1));
  await flush();
  assert.equal(session.online,2);
  const submit=(s,id,text='가')=>{
    const action={type:'write',actor:s.actor,id,group:id,target:'t',text,cut:[],base:log.length};
    s.emit('message',Buffer.from(JSON.stringify({type:'submit',room,action,pressure:2})));
  };
  submit(a,'A.1');await flush();
  submit(a,'A.2');submit(b,'B.1');await flush();
  submit(b,'B.1');await flush();
  submit(a,'A.3','\n');await flush();
  submit(a,'A.4');await flush();
  now+=2000;
  submit(a,'A.5');await flush();
  assert.deepEqual(turns,[1,2,1,1,1,1]);
  assert.deepEqual(a.commits.map(m=>m.pressure),[2,2,2,undefined,1,undefined]);
  assert.deepEqual(b.commits.map(m=>m.pressure),[2,2,2,undefined,undefined,1,undefined]);
  assert.deepEqual(a.commits.map(m=>m.entry),log);
  assert.equal(JSON.stringify(log).includes('pressure'),false);
});
