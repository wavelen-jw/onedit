import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { base, body, layout } from '../scripts/flow-contract.mjs';

const build=resolve(process.env.ONEDIT_BUILD ?? 'dist');
const load=path=>import(pathToFileURL(resolve(build,path)));
const { HwpDocument, default:init }=await load('development/core/rhwp.js');
const { Flow, change, changeReceived, rich }=await load('src/live-flow.js');
await init({ module_or_path: readFileSync(resolve(build,'development/core/rhwp_bg.wasm')) });

function setup(t) {
  const doc = base(HwpDocument, 6), ref = base(HwpDocument, 6);
  t.after(() => { doc.free(); ref.free(); });
  const pos = para => ({kind:'body', sec:0, para, offset:0});
  const keys = {a:pos(1), b:pos(4)};
  const lines = body(doc), seed = {a:lines.slice(1,3).join('\n'), b:lines[4]};
  const flow = new Flow(keys, seed), styles = rich(doc, keys, seed);
  const edit = key => {
    const was = [...seed[key]].map((value,i) => ({
      id:key+i, owner:'', cuts:[], value, shape:styles[key].chars[i]
    }));
    const now = was.slice();
    for (const offset of key === 'a' ? [seed.a.indexOf('\n')+1, 0] : [2]) {
      now.splice(offset,0,{...was[offset], id:'new'+offset, value:'글'});
    }
    return {t:key,was,now};
  };
  const sets = [edit('b'), edit('a')], events=[];
  for(const key of ['beginBatch','endBatch']){
    const actual=doc[key].bind(doc);
    doc[key]=()=>{events.push(key);return actual()};
  }
  const adapter={doc,assertEditable(p){events.push(p.para)},invalidateUpdateReads(){}};
  return {adapter,doc,ref,flow,sets,events};
}

test('received disjoint insertions paginate once and preserve the native layout and saved text',t=>{
  const {adapter,doc,ref,flow,sets,events}=setup(t);
  for(const {t:k,was,now} of sets)change(ref,flow,k,was,now);
  changeReceived(adapter,flow,sets);
  assert.deepEqual(events,['beginBatch',4,1,'endBatch']);
  assert.deepEqual(body(doc),body(ref));
  assert.deepEqual(layout(doc),layout(ref));
  assert.equal(doc.renderPageSvg(0),ref.renderPageSvg(0));
  const reopened=new HwpDocument(doc.exportHwpx()), expected=new HwpDocument(ref.exportHwpx());
  t.after(()=>{reopened.free();expected.free()});
  assert.deepEqual(body(reopened),body(doc));
  assert.deepEqual(layout(reopened),layout(expected));
});

test('a single flow can contain multiple insertions and native deferral closes on any failed check',t=>{
  const {adapter,flow,sets,events}=setup(t);
  sets[1].was[0]={...sets[1].was[0],value:'!'};
  assert.throws(()=>changeReceived(adapter,flow,sets.slice(1)),/LOCAL_DRIFT/);
  assert.deepEqual(events,['beginBatch',1,'endBatch']);
});

test('one insertion and a replacement keep the ordinary pagination path',t=>{
  const {adapter,flow,sets,events}=setup(t);
  changeReceived(adapter,flow,sets.slice(0,1));
  sets[1].now.splice(1,1);
  changeReceived(adapter,flow,sets.slice(1));
  assert.deepEqual(events,[4,1]);
});

const { ReceiptTimer, receiptDelay }=await load('src/live-replay.js');

function timerCase(t) {
  const timers=new Map(), frames=[], fired=[];
  let now=0, id=0;
  const previous=Object.getOwnPropertyDescriptor(globalThis,'requestAnimationFrame');
  t.after(()=>previous ? Object.defineProperty(globalThis,'requestAnimationFrame',previous) :
    delete globalThis.requestAnimationFrame);
  globalThis.requestAnimationFrame=fn=>frames.push(fn);
  t.mock.method(performance,'now',()=>now);
  t.mock.method(globalThis,'setTimeout',(fn,delay)=>{
    timers.set(++id,{fn,at:now+delay});
    return id;
  });
  t.mock.method(globalThis,'clearTimeout',i=>timers.delete(i));
  function at(time) {
    now=time;
    for (const [i,{fn,at}] of [...timers]) if (at<=time) {
      timers.delete(i);
      fn();
    }
  }
  const timer=new ReceiptTimer(()=>fired.push(now));
  return {timer,at,fired,frame:()=>frames.shift()()};
}

test('a pending writer frame runs before a remote timer that was already armed',t=>{
  const {timer,at,fired,frame}=timerCase(t);
  timer.later(18,true);
  at(16);timer.inserted();timer.inserted();
  at(18);
  assert.deepEqual(fired,[]);
  at(22);frame();
  assert.equal(timer.awaitingPaint,false);
  assert.deepEqual(fired,[]);
  at(23);
  assert.deepEqual(fired,[23]);
  at(80);assert.deepEqual(fired,[23]);
});

test('an absent frame and repeated remote receipts never renew the original deadline',t=>{
  const {timer,at,fired,frame}=timerCase(t);
  timer.inserted();timer.later(18,true);
  at(18);
  at(30);timer.later(54,true);
  at(54);assert.deepEqual(fired,[54]);
  frame();at(80);assert.deepEqual(fired,[54]);
});

test('a self receipt cancels the peer timer and ordinary retries do not wait for paint',t=>{
  const {timer,at,fired,frame}=timerCase(t);
  timer.inserted();timer.later(18,true);
  at(18);
  assert.equal(receiptDelay(true,true,timer.scheduled,10,40),0);
  timer.cancel();
  timer.later(18);
  at(36);frame();at(80);
  assert.deepEqual(fired,[36]);
});

const { boundary, graphemeStops, operation, Model }=await load('src/live-model.js');
test('both scalar endpoints use the same grapheme rules for long text, Hangul, emoji, flags and accents',()=>{
  const cluster='감가a\u0301👩‍👧🇰🇷🚀Z';
  for(const prefix of ['', '가'.repeat(8000)]){
    const model=new Model({a:prefix+cluster}), atoms=model.visible('a');
    const stops=graphemeStops(atoms);
    for(let i=prefix.length;i<=atoms.length;i++){
      assert.equal(boundary(atoms,i),stops.has(i));
      for(let j=i;j<=atoms.length;j++){
        assert.equal(boundary(atoms,i,j),stops.has(i)&&stops.has(j));
      }
    }
    assert.throws(()=>operation(model,'A','A.1',0,'a',prefix.length+1,prefix.length+1,'X'),/GRAPHEME/);
    assert.equal(operation(model,'A','A.1',0,'a',prefix.length,prefix.length+3,'X').cut.length,3);
    for(const [from,to] of [[2,1],[0,-1],[1.5,3],[0,atoms.length+1]])assert.equal(boundary(atoms,from,to),false);
  }
});
