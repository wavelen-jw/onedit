import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';

const { PeerOverlay } = await import(resolve(process.env.ONEDIT_BUILD ?? 'dist', 'src/live-presence.js'));
const { paintStatus, statusView } = await import(resolve(process.env.ONEDIT_BUILD ?? 'dist', 'src/live-status.js'));

test('pending status avoids redundant DOM mutations and follows room changes', t => {
  const nodes = new Map(), old = Object.getOwnPropertyDescriptor(globalThis, 'document');
  let writes = 0;
  const counted = obj => new Proxy(obj, {
    set(target, key, value) {
      if (key !== 'onclick') writes++;
      return Reflect.set(target, key, value);
    },
  });
  const get = id => {
    if (!nodes.has(id)) nodes.set(id, counted({
      dataset: counted({}), classList: {toggle(){}}, replaceChildren(){ writes++; },
    }));
    return nodes.get(id);
  };
  t.after(() => old ? Object.defineProperty(globalThis, 'document', old) : delete globalThis.document);
  globalThis.document = {getElementById:get, createElement:()=>({style:{}})};
  const state = {actor:'A', aliases:{}, others:['A','B'], active:true, queued:1, lag:false, vault:'none',
    count:0, host:true, version:7, ever:true, wanted:true, online:true, backup:'보관 중', saved:'반영됨'};
  const paint = () => paintStatus(state,statusView(state),()=>{});
  paint();
  writes = 0;
  for (let i=0;i<100;i++) paint();
  assert.equal(writes,0);
  assert.equal(get('co-peers').hidden,false);
  assert.equal(get('co-history').disabled,true);
  assert.equal(get('co-revision').textContent,'');
  get('co-status').textContent='changed externally';
  paint();
  assert.match(get('co-status').textContent,/반영 대기/);
  state.queued=0; state.version=8; paint();
  assert.equal(get('co-status').textContent,'반영됨');
  assert.equal(get('co-sync-number').textContent,'공동 작업본 동기화 번호 8');
  assert.equal(get('co-history').disabled,false);
  state.active=false; paint();
  assert.equal(get('co-peers').hidden,true);
  assert.equal(get('co-history').disabled,true);
});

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
  const prior=reads;
  for(const [id,peer] of peers)peers.set(id,{...peer,anchor:peer.offset});
  tick();
  assert.equal(reads,prior+1);
  assert.equal(children.size,3);
  peers.set('C',{...peers.get('C'),offset:30,anchor:30});tick();
  assert.equal(children.get('co-C').style.left,'70px');
  assert.equal(children.get('co-D').style.left,'50px');
  assert.equal(overlay.needsPaint,false);
  const rect=editor.adapter.rect;
  let attempts=0;
  editor.adapter.rect=()=>{attempts++;throw Error('temporary page gap')};
  peers.clear();
  peers.set('C',{actor:'C',target:'b',base:1,offset:35,anchor:35});
  tick();
  for(let i=0;i<100;i++)if(overlay.needsPaint)tick();
  assert.equal(attempts,4);
  assert.equal(overlay.needsPaint,false);
  editor.adapter.rect=rect;
  doc.dispatchEvent(new Event('rhwp:font-layout'));
  assert.equal(overlay.needsPaint,true);
  tick();
  assert.equal(overlay.needsPaint,false);
  assert.equal(children.get('co-C').style.left,'80px');
  peers.clear();tick();tick();
  assert.equal(overlay.needsPaint,false);
  assert.equal(children.size,0);
  assert.equal(disconnected,2);
});

test('one Host selection serialization per notification, fresh query after a new document or permission',async()=>{
  const {AIService}=await import(resolve(process.env.ONEDIT_BUILD??'dist','src/ai-integration/service.js'));
  let reads=0,revision=1,tick=0;
  const selection={kind:'caret',focus:{para:1,offset:3},toJSON(){
    reads++;return {kind:this.kind,focus:this.focus};
  }};
  const adapter={revision:4,savedRevision:4,documentId:'first',scope:'edit',documentLocked:false};
  const engine={a:adapter,editor:{selection},host:{}};
  const service=new AIService(engine,'local','https://host.invalid',[],null,null,null,null,Date.now,true);
  const source=new Event('rhwp:editor-state');
  const live={revision:1};
  service.live={hostRole:'editor',canTravel:()=>false,hostState(){tick++;return {revision}},
    publication:event=>event===source?{live,stamp:JSON.stringify(live)}:undefined};
  const first=service.notification(source);
  assert.equal(reads,1);
  assert.equal(tick,0);
  assert.equal(first.lastLive,JSON.stringify(first.last.live));
  assert.equal(first.last.selectionRevision,1);
  revision=2;
  assert.equal(service.state().live.revision,2);
  assert.equal(tick,1);
  assert.equal(service.notification().last.selectionRevision,1);
  assert.equal(reads,3);
  adapter.documentId='second';
  assert.equal(service.notification().last.selectionRevision,2);
  selection.focus.offset++;
  adapter.revision++;
  service.live.hostRole='viewer';
  revision++;
  const next=service.notification(new Event('rhwp:editor-state'));
  assert.equal(reads,5);
  assert.equal(next.last.selectionRevision,3);
  assert.equal(next.last.live.revision,3);
  assert.equal(next.last.readonly,true);
  assert.equal(next.last.dirty,true);
  assert.equal(first.last.readonly,false);
});

test('event state is reusable only during the matching dispatch, even with nested changes',async t=>{
  const {HostPublication}=await import(resolve(process.env.ONEDIT_BUILD??'dist','src/live-status.js'));
  const doc=globalThis.document;
  t.after(()=>doc ? globalThis.document=doc : delete globalThis.document);
  let rev=3,calls=0;
  const pub=new HostPublication(()=>{calls++;return {revision:rev}});
  const seen=[];
  globalThis.document={dispatchEvent(event){
    const row=pub.forEvent(event);
    assert.equal(row.live.revision,rev);
    assert.equal(pub.forEvent(new Event(event.type)),undefined);
    seen.push(event);
    if(rev===3){
      rev++;
      pub.notify();
      assert.equal(pub.forEvent(event),undefined);
    }
  }};
  for(let i=0;i<8;i++)pub.notify();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls,2);assert.equal(seen.length,2);
  for(const event of seen)assert.equal(pub.forEvent(event),undefined);
  pub.notify();await Promise.resolve();
  assert.equal(seen.length,2);
});

test('a local receipt survives quota failure, and peer-only updates never clear local storage twice',async t=>{
  const {LocalOutbox}=await import(resolve(process.env.ONEDIT_BUILD??'dist','src/live-outbox.js'));
  const old=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  t.after(()=>old?Object.defineProperty(globalThis,'localStorage',old):delete globalThis.localStorage);
  let removals=0;
  const data=new Map([['owner','held'],['peer','other']]);
  const storage={getItem:k=>data.get(k),setItem(k,v){
    if (v.length>15)throw Error('quota');
    data.set(k,v);
  },removeItem(k){data.delete(k);removals++}};
  Object.defineProperty(globalThis,'localStorage',{value:storage,configurable:true});
  const box=new LocalOutbox('owner');
  assert.equal(box.read(),'held');
  assert.throws(()=>box.checkSize(26),/quota/);
  assert.equal(box.read(),'held');
  box.checkSize(5);
  assert.equal(box.read(),'held');assert(!data.has('owner/quota'));
  box.save('queued');
  for(let i=0;i<50;i++)box.clear();
  assert.equal(removals,2);assert.equal(data.size,1);assert.equal(data.get('peer'),'other');
  box.save('again');assert.equal(box.read(),'again');
});
