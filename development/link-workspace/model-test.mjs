import {readFileSync as read} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
const {Model,operation,patches,value}=await import(process.env.TRIAL_MODEL==='source'?'./work/live-model.ts':'./'+read('runtime.path','utf8').trim()+'/src/live-model.js');
const initial={body:'가나다라',cell:'회계보고'};
const act=(m,who,word,from=1,to=3,n=1,k='body')=>operation(m,who,who+'.'+n,m.seen.size,k,from,to,word);
const undo=(m,actor,n=2,redo=false)=>m.apply(m.travel(actor,actor+'.'+n,m.seen.size,redo));
const show=(m,text)=>assert.deepEqual(m.texts(),{...initial,body:text});
test('same revision, all 3-writer orders, different lengths, independent undo and redo',()=>{
 for(const order of ['ABC','ACB','CAB','CBA','BCA','BAC']){
  const m=new Model(initial),t={A:'하',B:'계획',C:'세부추진계획'};
  const [a,b,c]=order,ops=[...order].map(v=>act(m,v,t[v]));
  const expected=v=>'가'+t[v]+'라';
  for(const op of ops){
   const before=m.visible('body');m.apply(op);const after=m.visible('body');
   show(m,expected(op.actor));const list=Array.from(value(before));
   for(const p of patches(before,after))list.splice(p.from,p.to-p.from,...p.put);
   assert.equal(list.join(''),expected(op.actor));
  }
  const next=m.copy();undo(next,b);show(next,expected(c));undo(next,b,3,true);show(next,expected(c));
  undo(next,c);show(next,expected(b));undo(next,b,4);show(next,expected(a));undo(next,a);show(next,initial.body);
  undo(next,c,3,true);show(next,expected(c));undo(next,a,3,true);show(next,expected(c));
  const later=act(next,b,'수정',1,1+t[c].length,5);next.apply(later);show(next,'가수정라');
  undo(next,c,4);show(next,'가수정라');undo(next,b,6);show(next,expected(a));
  show(m,expected(c));
 }
});
test('two appends at the same point are both retained, outside edits persist',()=>{
 const m=new Model(initial);
 const writes=[act(m,'B','추가',1,1),act(m,'A','설명',1,1),act(m,'C','일정'),act(m,'D','확정')];
 writes.forEach(op=>m.apply(op));show(m,'가추가설명확정라');
 undo(m,'D');show(m,'가추가설명일정라');undo(m,'C');show(m,'가추가설명나다라');
});
test('older offline replacements or overlapping fragments never overwrite live text',()=>{
 const m=new Model(initial);
 const a=act(m,'A','가람'),b=act(m,'B','도서관'),part=act(m,'C','조정',2,4),safe=act(m,'D','단',0,1);
 m.apply(a);assert.throws(()=>m.apply(b,false),/OVERLAPPING/);assert.throws(()=>m.apply(part),/OVERLAPPING/);
 m.apply(safe,false);show(m,'단가람라');
 const inner=act(m,'E','상',2,2);m.apply(inner);
 assert.throws(()=>m.apply(b),/OVERLAPPING/);show(m,'단가상람라');
});
test('replacement cannot overwrite a peer edit inside the original cut',()=>{
 const m=new Model(initial),b=act(m,'B','계획');m.apply(act(m,'A',' ',2,2));
 assert.throws(()=>m.apply(b),/OVERLAPPING/);show(m,'가나 다라');
});
test('intentional full deletion supersedes replace, undo restores the previous team version',()=>{
 for(const words of [['','회계'],['진행',''],['','']]){
  const m=new Model(initial),ops=words.map((w,i)=>act(m,'AB'[i],w));ops.forEach(o=>m.apply(o));
  show(m,'가'+words[1]+'라');undo(m,'B');show(m,'가'+words[0]+'라');undo(m,'A');show(m,initial.body);
 }
});
test('an unrelated following edit stays consistent when older versions are undone',()=>{
 const m=new Model(initial),v=act(m,'A','발표'),w=act(m,'B','열람');m.apply(v);m.apply(w);
 const later=act(m,'C','연기');m.apply(later);undo(m,'B');show(m,'가연기라');undo(m,'A');show(m,'가연기라');
 undo(m,'C');show(m,initial.body);undo(m,'A',3,true);show(m,'가발표라');
});
test('a third writer on the new version never creates spurious offsets across fields',()=>{
 const m=new Model(initial),old=act(m,'A','영어'),now=act(m,'B','가운데'),cell=act(m,'C','무관',1,3,1,'cell');
 [cell,old,now].forEach(o=>m.apply(o));
 const last=act(m,'A','제목',1,4,2);m.apply(last);undo(m,'A',3);undo(m,'C');
 show(m,'가가운데라');
})
test('a right-edge exclamation survives a concurrent replacement on the intended side',()=>{
 const m=new Model(initial),first=act(m,'A','가족'),last=act(m,'C','결정');
 m.apply(first);m.apply(act(m,'B','!',3,3));show(m,'가가족!라');
 m.apply(last);show(m,'가결정!라');
 undo(m,'C');show(m,'가가족!라');
 undo(m,'A');show(m,'가나다!라');
});
test('an insertion at the same starting boundary remains before the winning replacement',()=>{
 const m=new Model(initial),first=act(m,'A','가족'),last=act(m,'C','결정');
 m.apply(first);m.apply(act(m,'B','!',1,1));show(m,'가!가족라');
 m.apply(last);show(m,'가!결정라');
 undo(m,'C');show(m,'가!가족라');
 undo(m,'A');show(m,'가!나다라');
});

test('paste affinity is a replacement flag, never a client-selected shape',()=>{
 const model=new Model(initial);
 for(const op of [
   {...act(model,'A','예'),paste:7},
   {...act(model,'A','예'),paste:'true'},
   {...act(model,'A','예',0,0),paste:true},
   {...act(model,'A','',0,1),paste:true},
 ]) {
   assert.throws(()=>model.copy().apply(op),/INVALID_TEXT/);
 }
 show(model,initial.body);
});

test('embedded redo needs the same connection and intact original scalar IDs',async()=>{
 const {redoGuard}=await import('./'+read('runtime.path','utf8').trim()+'/src/live-model.js');
 for(const key of ['body','cell']){
  const m=new Model(initial),log=[];
  const put=a=>{m.apply(a);log.push(a)};
  const first=act(m,'B','내것',1,3,1,key);
  put(first);put(m.travel('B','B.2',1,false));
  assert.equal(redoGuard(log,first.group,0,m),undefined);
  assert.equal(redoGuard(log,first.group,2,m),'stale');
  put(act(m,'C','외부',0,0,1,key));
  assert.equal(redoGuard(log,first.group,0,m),undefined);
  put(act(m,'C','변경',3,5,2,key));
  assert.equal(redoGuard(log.map(action=>({action})),first.group,0,m),first);
 }
});

test('forks keep independent replacement winners, actor stacks and scalar IDs in both directions',()=>{
 const base=new Model(initial);
 const a=act(base,'A','첫'),b=act(base,'B','둘'),c=act(base,'C','셋');
 base.apply(a);
 const left=base.copy(),right=base.copy();
 left.apply(b);
 const child=left.copy();
 base.apply(c);
 assert.equal(base.previousOwner(c.id),a.id);
 assert.equal(child.previousOwner(b.id),a.id);
 undo(left,'B');show(left,'가첫라');
 show(base,'가셋라');show(right,'가첫라');show(child,'가둘라');
 assert.deepEqual([...child.inactive],[]);
 assert.deepEqual([...right.replacements],[a.id]);
 assert.deepEqual([...right.seen],[a.id]);
 right.apply(b);show(right,'가둘라');
 assert.throws(()=>right.apply(b),/OP_ID/);
 undo(base,'C');undo(base,'A');show(base,initial.body);
 undo(left,'B',3,true);show(left,'가둘라');
 undo(child,'A');show(child,'가둘라');undo(child,'B');show(child,initial.body);
 show(right,'가둘라');
 assert.deepEqual([...right.inactive],[]);
 assert.deepEqual([...left.seen],[a.id,b.id,'B.2','B.3']);
});

test('continued typing advances the offline conflict clock only on its own fork',()=>{
 const original=new Model(initial);
 const first={...act(original,'A','첫'),inputAt:10};
 const offline={...act(original,'B','둘'),inputAt:15};
 original.apply(first);
 const branch=original.copy();
 const more=operation(branch,'A','A.2',1,'body',2,2,'째',first.id);
 branch.apply({...more,inputAt:20});
 show(branch,'가첫째라');
 assert.throws(()=>branch.apply(offline,false),/OVERLAPPING/);
 original.apply(offline,false);show(original,'가둘라');show(branch,'가첫째라');
 undo(branch,'A',3);show(branch,initial.body);
});

test('invalid or discarded server drafts do not leak edits and Undo into a retried journal',()=>{
 let m=new Model(initial);
 const original={...act(m,'A','첫'),inputAt:10};
 const retry={...act(m,'B','둘'),inputAt:20};
 const journal=[];
 const commit=op=>{
  const staged=m.prepareScalar(op,true);
  m=staged.adopt();
  journal.push(op);
 };
 commit(original);
 const snapshot=m.copy();
 assert.throws(()=>m.prepareScalar({...retry,inputAt:0},true),/INVALID_TEXT/);
 const rejected=m.prepareScalar(retry,true);
 show(rejected.next,'가둘라');
 show(m,'가첫라');
 assert.deepEqual([...m.replacements],[original.id]);
 assert.deepEqual([...m.seen],[original.id]);
 assert.deepEqual(m.stack('B'),[]);
 commit(retry);show(m,'가둘라');
 const back=m.travel('B','B.2',2,false);
 show(m.prepareScalar(back,true).next,'가첫라');
 show(m,'가둘라');assert.equal(m.inactive.size,0);
 commit(back);show(m,'가첫라');
 const restart=new Model(initial);
 for(const op of JSON.parse(JSON.stringify(journal)))restart.apply(op);
 assert.deepEqual(restart.texts(),m.texts());
 assert.deepEqual(restart.undo,m.undo);
 assert.deepEqual(restart.redo,m.redo);
 assert.deepEqual(restart.seen,m.seen);
 for(const state of [restart,m]){
  undo(state,'B',3,true);show(state,'가둘라');
  assert.equal(state.previousOwner(retry.id),original.id);
  undo(state,'A');show(state,'가둘라');
  undo(state,'B',4);show(state,initial.body);
 }
 show(snapshot,'가첫라');
 assert.deepEqual([...snapshot.seen],[original.id]);
});
