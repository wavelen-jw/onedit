import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {EventEmitter} from 'node:events';
import {History} from './room-history.mjs';
import {checkEnvelope} from './room-engine.mjs';
import {sendFile} from './room.mjs';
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
