import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';

const { PeerOverlay } = await import(resolve(process.env.ONEDIT_BUILD ?? 'dist', 'src/live-presence.js'));

for (const tracked of [true,false]) test('idle peer overlay and view invalidation, native counter '+tracked, t => {
  let reads = 0, measured = 0, generation = 0, revision = 0, disconnected = 0, changed;
  const viewport = new EventTarget(), pages = {}, target = {}, notice = {}, children = new Map();
  const paper = {style:{width:'500px'}, getBoundingClientRect() {
    measured++;
    return {x:10, y:20, left:10, top:20, width:500};
  }};
  viewport.getBoundingClientRect = () => {measured++; return {left:0, top:0, right:600, bottom:800};};
  viewport.clientLeft = viewport.clientTop = 0;
  pages.querySelector = () => paper;
  target.append = item => children.set(item.id,item);
  target.replaceChildren = () => children.clear();
  target.querySelectorAll = tag => [...children.values()].filter(item=>item.tag===tag);
  const nodes = {pages, viewport, 'co-near':notice, 'co-peers':target};
  const doc = new EventTarget();
  doc.fonts = new EventTarget();
  doc.getElementById = id => nodes[id] ?? children.get(id);
  doc.createElement = tag => ({tag, dataset:{}, style:{setProperty(){}}, getAnimations:()=>[],
    remove(){children.delete(this.id);}});
  class Observer {observe(){} disconnect(){disconnected++;}}
  const globals = {document:doc, window:new EventTarget(), ResizeObserver:Observer,
    MutationObserver:class extends Observer {constructor(fn){super();changed=fn;}}};
  for (const [name, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis,name);
    t.after(()=>old ? Object.defineProperty(globalThis,name,old) : delete globalThis[name]);
    globalThis[name] = value;
  }
  const editor = {selection:{focus:{kind:'body',para:0}}, adapter:{
    doc:{}, get revision(){return revision;}, nativeMutationGeneration:()=>tracked?generation:undefined,
    observedLocalBodyEnvironment:()=>'96/1', rect({offset}){
      reads++;generation++;return {pageIndex:0, x:offset, y:50, height:18};
    }},
    rectangles(){return [{pageIndex:0,x:0,y:50,width:20,height:18}];}};
  const flow = {point:(_,offset)=>({para:0,offset})}, overlay = new PeerOverlay();
  const online = ['A','B','C','D','E'], aliases = {B:'별명'};
  const peers = new Map(online.slice(1).map(actor=>[actor,{actor,target:'b',base:1,offset:20,anchor:0}]));
  const tick = ()=>overlay.update(editor,flow,0,1,peers,online,aliases,'b');
  for(let i=0;i<100;i++)tick();
  assert.deepEqual([reads,measured,children.size],[4,2,8]);
  assert.match(notice.textContent,/별명/);
  editor.selection.focus.para=1;tick();
  assert.equal(notice.hidden,true);
  assert.equal(reads,4);
  viewport.dispatchEvent(new Event('scroll'));tick();
  assert.deepEqual([reads,measured],[tracked?4:8,4]);
  paper.style.width='250px';changed([{target:pages,type:'attributes'}]);tick();
  assert.equal(children.get('co-B').style.left,'50px');
  const before=reads;
  revision++;tick();
  assert.equal(reads,before+4);
  peers.set('B',{...peers.get('B'),offset:25,anchor:25});tick();
  assert.equal(children.get('co-B').style.left,'60px');
  assert.equal(children.size,7);
  peers.delete('B');tick();
  assert.equal(children.has('co-B'),false);
  peers.clear();tick();tick();
  assert.equal(children.size,0);
  assert.equal(disconnected,2);
});
