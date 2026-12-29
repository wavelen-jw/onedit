// Run from an assembled workspace with ONEDIT_FILE pointing at qa/team.hwpx.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';

const workspace=pathToFileURL(process.cwd()+'/');
const {freshCredentials}=await import(new URL('room-access.mjs',workspace));
const {createDocument}=await import(new URL('room-engine.mjs',workspace));
const {inspectFile}=await import(new URL('source.mjs',workspace));
const bytes=readFileSync(process.env.ONEDIT_FILE||'공동작성.hwpx');
const body='b0_6',cell='c0_5_0_4',peer='c0_5_0_7';

function lab(t,recovery=false){
  const folder=mkdtempSync(join(tmpdir(),'travel-')),trace=[];
  const source=inspectFile(bytes);
  const room=createDocument(folder,{source,credentials:freshCredentials(2),trace,expires:Date.now()+120000,
    ...(recovery?{hostOnly:true,lifetime:'explicit-close-v1',history:'recovery-base-v1'}:{})});
  t.after(()=>{room.dispose();rmSync(folder,{recursive:true,force:true})});
  const submit=(part,actor='A',undoFrom=0)=>{
    const base=room.log.length,id=actor+'.'+(room.stamp().head+1);
    const action={actor,id,base,group:id,...part};
    return room.run({kind:'submit',actor,joinedAt:0,undoFrom,action}).result.entry.action;
  };
  let right=body+'@0';
  for(let n=0;n<128;n++){
    const op=submit({type:'write',target:body,text:'가',cut:[],left:null,right},n%2?'A':'B');
    right=op.id+':0';
  }
  return {room,folder,trace,source,
    write:()=>submit({type:'write',target:body,text:'끝',cut:[],left:null,right},'B'),
    edit:()=>submit({type:'edit',target:cell,kind:'caret',offset:0,
      command:{type:'table-edit',operation:'row-add',fromTableKey:true}}),
    peerWrite:()=>submit({type:'write',target:peer,text:'정',cut:[],left:null,right:peer+'@0'},'B'),
    travel:(op,type='undo',actor=op.actor,undoFrom=0)=>submit({type,target:op.target,group:op.id},actor,undoFrom)};
}

test('verified travel matches full replay including the peer and both personal stacks',t=>{
  const {room,source,trace,write,edit,peerWrite,travel}=lab(t);
  room.checkpoint();
  const gap=write(),first=edit(),second=peerWrite();
  const after=room.verify().sha;
  const full=()=>room.run({kind:'version',version:room.stamp().head}).result.sha;
  const head=room.stamp();
  room.failStorageOnce();
  assert.throws(()=>travel(first),/DURABILITY_FAILED/);
  assert.deepEqual(room.stamp(),head);
  assert.equal(room.verify().sha,after);
  assert.throws(()=>travel(first,'undo','B'),/EDIT_REFUSED/);
  travel(first);
  assert.deepEqual(trace.at(-1),{event:'travel-verified',count:128});
  assert.equal(room.texts[peer],'정'+source.seed[peer]);
  assert.equal(room.verify().sha,full());
  travel(first,'redo');
  assert.equal(room.verify().sha,after);
  assert.equal(room.verify().sha,full());
  travel(second);
  assert.equal(room.texts[peer],source.seed[peer]);
  travel(gap);
  assert.equal(room.texts[body],'가'.repeat(128)+source.seed[body]);
  travel(gap,'redo');
  travel(second,'redo');
  assert.equal(room.verify().sha,after);
  room.restart();
  assert.equal(room.verify().sha,after);
  trace.length=0;
  travel(first);
  assert.equal(room.verify().sha,full());
  assert(!trace.some(e=>e.event==='travel-verified'));
});

for(const mode of ['missing','corrupt','earlier undo'])test('strict replay on '+mode,t=>{
  const {room,folder,trace,write,edit,travel}=lab(t);
  if(mode!=='missing')room.checkpoint();
  if(mode==='corrupt'){
    const db=new DatabaseSync(join(folder,'changes.db'));
    try{assert.equal(db.prepare("UPDATE replay_proofs SET proof='invalid'").run().changes,1)}
    finally{db.close()}
  }
  if(mode==='earlier undo')travel(write());
  const first=edit();
  travel(first);
  assert.equal(room.verify().sha,room.run({kind:'version',version:room.stamp().head}).result.sha);
  assert.equal(trace.some(e=>e.event==='travel-fallback'),mode==='corrupt');
  assert(!trace.some(e=>e.event==='travel-verified'));
});

test('a retired recovery prefix preserves personal Undo until the next epoch',t=>{
  const {room,trace,source,edit,peerWrite,travel}=lab(t,true);
  room.checkpoint();
  const first=edit();
  peerWrite();
  const after=room.verify().sha;
  assert.throws(()=>travel(first,'undo','A',first.base+1),/NOT_OWN_TOP/);
  travel(first);
  assert.deepEqual(trace.at(-1),{event:'travel-verified',count:128});
  assert.equal(room.texts[peer],'정'+source.seed[peer]);
  travel(first,'redo');
  assert.equal(room.verify().sha,after);
  const head=room.stamp().head;
  room.restart();
  assert.equal(room.verify().sha,after);
  assert.equal(room.stamp().edition,head);
  assert.equal(room.log.length,0);
});

test('restoring a previous branch drops its shortcut even with the same document bytes',t=>{
  const {room,trace,edit,peerWrite,travel}=lab(t);
  room.checkpoint();
  const first=edit();
  peerWrite();
  const version=room.stamp().head;
  travel(first);
  const withdrawn=room.verify().sha;
  assert.deepEqual(trace.at(-1),{event:'travel-verified',count:128});
  room.run({kind:'restore',version,actors:['A','B']});
  trace.length=0;
  travel(first);
  assert.equal(room.verify().sha,withdrawn);
  assert(!trace.some(e=>e.event==='travel-verified'));
});
