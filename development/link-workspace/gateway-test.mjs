import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {roomMailbox} from './room-delivery.mjs';
import {History,configureLedger,ledgerWriter} from './room-history.mjs';
import {workspaceLedger} from './workspace-ledger.mjs';
import {createCommitter} from './workspace-commits.mjs';

function fixture(){
  let generation=0;
  const held=new Set(),history=[];
  const box=roomMailbox({maxCommandBytes:8*1024*1024,closed:()=>false,generation:()=>generation,
    settled(){},reserve(bytes,kind){
      assert.equal(kind,'edits');
      const charge={bytes};
      held.add(charge);
      return ()=>assert.equal(held.delete(charge),true);
    }});
  const work=items=>history.push(items.join(''));
  const add=(actor,bytes,fn=work)=>box.admit(fn,bytes,{item:actor,key:actor,limit:5});
  return {box,history,held,add,reset(){generation++}};
}

test('queued writers share only adjacent turns with distinct actors and individual reservations',async()=>{
  const {box,history,held,add}=fixture();
  const gate=Promise.withResolvers();
  const pending=[add('A',1,async()=>{history.push('A');await gate.promise})];
  await Promise.resolve();
  assert.deepEqual(history,['A']);
  pending.push(add('B',2),add('C',3),add('B',4),add('D',5),
    box.admit(()=>history.push('revoke')),add('E',6),add('F',7));
  assert.equal(box.inflight,8);
  assert.deepEqual([...held].map(h=>h.bytes),[1,2,3,4,5,6,7]);
  await assert.rejects(add('G',8*1024*1024),/CAPACITY/);
  gate.resolve();
  await Promise.all(pending);
  assert.deepEqual(history,['A','BC','BD','revoke','EF']);
  assert.equal(box.inflight,0);
  assert.equal(held.size,0);
  await add('G',8*1024*1024);
});

test('one poll collects only neighbours and cannot cross an intervening barrier or reset', async()=>{
  const {box,held,reset}=fixture(),seen=[];
  const run=items=>seen.push(items.join(''));
  const submit=key=>box.admit(run,8,{poll:true,item:key,key,limit:6});
  const a=submit('A');
  await new Promise(resolve=>setImmediate(resolve));
  const b=submit('B'),c=submit('B'),fence=box.admit(()=>seen.push('barrier')),d=submit('D');
  await Promise.all([a,b,c,fence,d]);
  assert.deepEqual(seen,['AB','B','barrier','D']);
  const pending=submit('E');
  reset();
  await assert.rejects(pending,/OFFLINE/);
  assert.equal(held.size,0);assert.equal(box.inflight,0);
  assert.deepEqual(seen,['AB','B','barrier','D']);
});

test('failed, expired and full groups release all charges before the following turn',async()=>{
  const {box,history,held,add,reset}=fixture();
  const old=[add('A',1),add('B',2)];
  reset();
  const reject=()=>{throw Error('EXPIRED')};
  const denied=[add('C',3,reject),add('D',4,reject)];
  const valid=[...'ABCDEFGHIJK'].map(a=>add(a,10));
  await Promise.all([...old.map(j=>assert.rejects(j,/OFFLINE/)),
    ...denied.map(j=>assert.rejects(j,/EXPIRED/)),...valid]);
  assert.deepEqual(history,['ABCDE','FGHIJ','K']);
  assert.equal(box.inflight,0);
  assert.equal(held.size,0);
});

function ledger(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  configureLedger(db);
  const open=stage=>new History(db,'binding',/^[BCD]$/,undefined,stage,{room:'room',recovery:true});
  const ids=h=>h.actions(h.head).map(a=>a.id);
  const receipts=()=>db.prepare('SELECT receipt,revision FROM applied_receipts ORDER BY revision')
    .all().map(r=>[r.receipt,r.revision]);
  return {db,open,ids,receipts};
}
function append(h,id,receipt,defer=false){
  h.append({actor:id[0],id,hostReceipt:receipt},h.head,{patch:{pos:h.head,put:id[0]},defer});
}
function copy(text){
  const bytes=Buffer.from(text);
  return {bytes,sha:createHash('sha256').update(bytes).digest('hex')};
}

test('one room prefix commits in order or rolls back every row, receipt and head',t=>{
  const {db,open,ids,receipts}=ledger(t);
  const first=open();
  append(first,'B.1','prior');
  const staged=[],hot=open(row=>staged.push(row));
  append(hot,'C.1','first');
  append(hot,'B.2','middle');
  append(hot,'D.1','last');
  const last={...staged[2],prefix:staged.slice(0,2)},write=ledgerWriter(db);
  function unchanged(){
    assert.equal(db.isTransaction,false);
    const cold=open();
    assert.equal(cold.head,1);assert.equal(cold.hash,first.hash);
    assert.deepEqual(ids(cold),['B.1']);
    assert.deepEqual(receipts(),[['prior',1]]);
  }
  db.exec("CREATE TRIGGER fail_mid BEFORE INSERT ON edits WHEN NEW.seq=3 BEGIN SELECT RAISE(ABORT,'FAIL_MID'); END");
  assert.throws(()=>write([last]),/FAIL_MID/);
  unchanged();
  db.exec('DROP TRIGGER fail_mid');
  let before=0;
  assert.throws(()=>write([{...last,until:1}],(phase,seq)=>{
    assert.equal(phase,'before-commit');assert.equal(seq,4);before++;
    assert.equal(receipts().length,4);
  }),/EXPIRED/);
  assert.equal(before,1);
  unchanged();
  assert.throws(()=>write([{...last,prefix:[...last.prefix].reverse()}]),/STALE_HISTORY/);
  assert.throws(()=>write([{...last,prefix:[{...staged[0],room:'other'}]}]),/MULTIPLE_WRITERS/);
  unchanged();
  const hooks=[];
  write([last],(phase,seq)=>hooks.push([phase,seq]));
  assert.deepEqual(hooks,[['before-commit',4],['after-commit',4]]);
  const cold=open();
  assert.equal(cold.head,4);assert.equal(cold.hash,hot.hash);
  assert.deepEqual(ids(cold),['B.1','C.1','B.2','D.1']);
  assert.deepEqual(receipts(),[['prior',1],['first',2],['middle',3],['last',4]]);
  assert.equal(cold.serial('B'),2);
  assert.throws(()=>write([last]),/STALE_HISTORY/);
  assert.equal(open().hash,hot.hash);
});

test('frozen prefix leaves later edits live and an older save cannot rewind it',t=>{
  const {open,ids}=ledger(t),h=open(),v1=copy('B'),v2=copy('BC');
  append(h,'B.1');h.snapshot(v1,'pending');
  append(h,'C.1');const prefix=h.freeze();
  append(h,'B.2');
  assert.throws(()=>prefix.install({...v2,bytes:v1.bytes}),/LEDGER_BASE/);
  assert.deepEqual(ids(open()),['B.1','C.1','B.2']);
  assert.equal(prefix.install(v2),true);
  assert.equal(prefix.current(),false);
  assert.equal(h.confirmSave({head:1,revision:1,edition:0,sha:v1.sha}).base,2);
  const cold=open();
  assert.equal(cold.recovery.meta.sha,v2.sha);
  assert.deepEqual(cold.recovery.meta.serials,[['B',1],['C',1]]);
  assert.equal(cold.serial('B'),2);
  assert.deepEqual(ids(h),['B.2']);assert.deepEqual(ids(cold),ids(h));
  assert.equal(h.recovery.size,cold.recovery.size);
});

test('a newer confirmed save supersedes unfinished preparation and keeps its own tail',t=>{
  const {open,ids}=ledger(t),h=open(),v1=copy('B'),v2=copy('BC');
  append(h,'B.1');const prefix=h.freeze();
  append(h,'C.1');h.snapshot(v2,'pending');
  append(h,'B.2');
  const marker={head:2,revision:2,edition:0,sha:v2.sha};
  assert.equal(h.confirmSave(marker).base,2);
  assert.equal(prefix.current(),false);
  assert.equal(prefix.install(v1),false);
  const cold=open();
  assert.equal(cold.recovery.meta.sha,v2.sha);
  assert.equal(cold.confirmSave(marker).base,2);
  assert.equal(cold.hash,h.hash);
  assert.deepEqual(ids(h),['B.2']);assert.deepEqual(ids(cold),ids(h));
  assert.equal(h.recovery.size,cold.recovery.size);
});

test('a prepared base travels with the next edit and rolls back with the entire group',t=>{
  const {db,open,ids,receipts}=ledger(t);
  append(open(),'B.1','first');
  const rows=[],h=open(row=>rows.push(row)),prefix=h.freeze(),v1=copy('B'),write=ledgerWriter(db);
  append(h,'C.1','between');
  write(rows.splice(0));
  assert.equal(prefix.install(v1),false);
  const base=h.prepared;
  assert.equal(base.seq,1);
  assert.equal(h.recovery.floor,0);
  function unchanged(){
    const cold=open();
    assert.equal(cold.recovery.floor,0);
    assert.equal(cold.head,2);
    assert.deepEqual(ids(cold),['B.1','C.1']);
    assert.deepEqual(receipts(),[['first',1],['between',2]]);
  }
  unchanged();
  append(h,'B.2','carrier',true);
  append(h,'D.1','last',true);
  assert.equal(rows[0].base,base);
  assert.equal(rows[1].base,undefined);
  assert.equal(h.prepared,undefined);
  const group={...rows[1],prefix:[rows[0]]};
  assert.throws(()=>write([{...group,until:1}],phase=>{
    assert.equal(phase,'before-commit');
    assert.equal(db.prepare("SELECT seq FROM room_bases WHERE kind='base'").get().seq,1);
    assert.deepEqual(receipts().slice(-2),[['carrier',3],['last',4]]);
  }),/EXPIRED/);
  unchanged();
  db.exec("CREATE TRIGGER fail_last BEFORE INSERT ON edits WHEN NEW.seq=4 BEGIN SELECT RAISE(ABORT,'FAIL_LAST'); END");
  assert.throws(()=>write([group]),/FAIL_LAST/);
  unchanged();
  db.exec('DROP TRIGGER fail_last');
  write([group]);
  const cold=open();
  assert.equal(cold.head,4);assert.equal(cold.hash,h.hash);
  assert.equal(cold.recovery.meta.sha,v1.sha);
  assert.deepEqual(cold.recovery.meta.serials,[['B',1]]);
  assert.deepEqual(ids(cold),['C.1','B.2','D.1']);
  assert.equal(cold.recovery.size,h.recovery.size);
  assert.deepEqual(receipts(),[['first',1],['between',2],['carrier',3],['last',4]]);
});

test('a confirmed save discards a ready prefix before the next edit',t=>{
  const {db,open,ids}=ledger(t),rows=[];
  append(open(),'B.1');
  const h=open(row=>rows.push(row)),prefix=h.freeze(),v2=copy('BC'),write=ledgerWriter(db);
  append(h,'C.1');write(rows.splice(0));
  prefix.install(copy('B'));
  const proof=h.prepared.proof;
  h.snapshot(v2,'pending');
  assert.equal(h.confirmSave({head:2,revision:2,edition:0,sha:v2.sha}).base,2);
  assert.equal(h.prepared,undefined);
  h.retirePrefix(proof);
  append(h,'D.1',undefined,true);
  assert.equal(rows[0].base,undefined);
  write(rows);
  const cold=open();
  assert.equal(cold.recovery.meta.sha,v2.sha);
  assert.equal(cold.recovery.size,h.recovery.size);
  assert.deepEqual(ids(cold),['D.1']);
});

test('idle maintenance on a file-backed writer retires only its proven prefix after FULL commit',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'onedit-maintenance-')),home=join(dir,'rooms');
  mkdirSync(home);
  const db=workspaceLedger(home,'gateway',true),commits=createCommitter(home,'gateway');
  t.after(async()=>{await commits.stop();db.close();rmSync(dir,{recursive:true,force:true})});
  const rows=[],open=(create=false)=>new History(db,'binding',/^[BC]$/,undefined,row=>rows.push(row),
    {room:'room',recovery:true,create});
  const h=open(true);
  append(h,'B.1');await commits.append(rows.shift(),0,true);
  const prefix=h.freeze();
  append(h,'C.1');await commits.append(rows.shift(),0,true);
  prefix.install(copy('B'));
  const base=h.prepared,record={room:'room',maintenance:true,base,row:{seq:base.seq},next:base.proof};
  function unchanged(){
    const cold=open();
    assert.equal(cold.recovery.floor,0);
    assert.equal(cold.hash,h.hash);
    assert.deepEqual(cold.actions(cold.head).map(a=>a.id),['B.1','C.1']);
  }
  await assert.rejects(commits.append(record,1,true),/EXPIRED/);
  unchanged();
  db.exec("CREATE TRIGGER fail_retire AFTER DELETE ON edits BEGIN SELECT RAISE(ABORT,'FAIL_RETIRE'); END");
  await assert.rejects(commits.append(record,0,true),/OFFLINE/);
  unchanged();
  db.exec('DROP TRIGGER fail_retire');
  await commits.append(record,0,true);
  h.retirePrefix('wrong-proof');
  assert.equal(h.recovery.floor,0);
  assert.equal(h.prepared,base);
  h.retirePrefix(base.proof);
  assert.equal(h.prepared,undefined);
  assert.equal(h.recovery.floor,1);
  const cold=open();
  assert.equal(cold.head,2);assert.equal(cold.hash,h.hash);
  assert.equal(cold.recovery.start.proof,base.proof);
  assert.deepEqual(cold.actions(cold.head).map(a=>a.id),['C.1']);
  assert.equal(cold.recovery.size,h.recovery.size);
  assert.equal(commits.stats().written,2);
  assert.equal(commits.stats().refused,2);
  assert.equal(commits.stats().transactions,3);
});
