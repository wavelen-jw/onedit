import {History} from './room-history.mjs';
import {DatabaseSync} from 'node:sqlite';
import {test} from 'node:test';
import assert from 'node:assert/strict';
const entry=i=>({id:'A.'+i,type:'write',target:'b0_1',text:'예시'+i,actor:'A',cut:[]});
const create=(db=new DatabaseSync(':memory:'),hook)=>new History(db,'bound',/^[AB]$/,hook);
test('restore appends an immutable version, even across branch and server restarts',()=>{
 let h=create();
 h.append(entry(1));h.append(entry(2));h.append(null,0);h.append(entry(3));
 assert.deepEqual(h.actions(4),[entry(3)]);
 h.append(null,2);h.append(entry(4));h=create(h.db);
 assert.deepEqual(h.actions(6),[entry(1),entry(2),entry(4)]);
 assert.deepEqual(h.actions(4),[entry(3)]);
 assert.deepEqual([h.serial('A'),h.head,h.edition],[4,6,5]);
 assert.throws(()=>h.append(null,6));assert.throws(()=>h.append(null,7));
 h.append(null,3);assert.deepEqual(h.actions(7),[]);
 h.db.close();
});
test('history pages do not send text and page backwards without omissions',()=>{
 const h=create();
 for(let i=1;i<=63;i++)h.append(entry(i));
 const a=h.page(64),b=h.page(a.before),c=h.page(b.before);
 assert.equal(c.before,0);
 assert.deepEqual([a,b,c].flatMap(r=>r.items.map(i=>i.version)),Array.from({length:63},(_,i)=>63-i));
 assert(!JSON.stringify(a).includes('예시'));h.db.close();
});
test('failed journal or restore transaction leaves prior durable head',()=>{
 const db=new DatabaseSync(':memory:');let h=create(db);
 h.append(entry(1));h=create(db,phase=>{if(phase==='before-commit')throw Error('STORAGE')});
 assert.throws(()=>h.append(entry(2)),/STORAGE/);
 assert.throws(()=>h.append(null,0),/STORAGE/);
 assert.deepEqual(create(db).actions(1),[entry(1)]);assert.equal(create(db).head,1);
 db.close();
});
for(const [kind,sql] of [['missing end','DELETE FROM edits WHERE seq=3'],['damaged discarded branch',"UPDATE edits SET data='{}' WHERE seq=2"],['wrong restore parent','UPDATE edits SET parent=1 WHERE seq=3']]){
 test('reject damaged history · '+kind,()=>{
  const h=create();h.append(entry(1));h.append(entry(2));h.append(null,0);
  h.db.exec(sql);assert.throws(()=>create(h.db),/LEDGER/);h.db.close();
 });
}
test('invalid serial never reaches disk or a staged writer',()=>{
 const h=create();h.append(entry(1));
 for(const id of ['A.0','A.10000000','A.NaN']){
   assert.throws(()=>h.append({...entry(2),id}),/LEDGER_SERIAL/);
   assert.equal(create(h.db).head,1);
 }
 h.append(entry(2));assert.deepEqual(create(h.db).actions(2),[entry(1),entry(2)]);
 h.db.close();
});
test('history reads validate previous digest across restore branches',()=>{
 const h=create(); h.append(entry(1));h.append(entry(2));h.append(null,1);
 h.db.exec("UPDATE edits SET digest='bad' WHERE seq=2");
 assert.throws(()=>h.actions(3),/LEDGER_CORRUPT/);h.db.close();
});
test('replay witness is optional, build/lineage bound and never ahead of a durable head',()=>{
 const h=create(),db=h.db,pin={app:'test',ui:'render',wasm:'layout'};
 h.append(entry(1));
 db.exec('DROP TABLE replay_proofs'); // old workspace
 assert.equal(h.checkpoint(pin),undefined);
 h.remember(pin,'first');
 assert(h.checkpoint(pin).matches('first'));
 assert(!h.checkpoint({...pin,wasm:'other'}).matches('first'));
 h.append(entry(2));
 assert.equal(h.checkpoint(pin).tail,1);
 h.append(null,1);
 assert.equal(h.checkpoint(pin),undefined);
 h.append(entry(3));h.remember(pin,'newest');
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM replay_proofs').get().n,1);
 assert(h.checkpoint(pin).matches('newest'));
 h.stage=()=>{};h.append(entry(4));h.remember(pin,'uncommitted');
 const stable=create(db);
 assert.equal(stable.head,4);
 assert(stable.checkpoint(pin).matches('newest'));
 assert.deepEqual(stable.actions(4),[entry(1),entry(3)]);
 db.close();
});
