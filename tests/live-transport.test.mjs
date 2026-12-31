// A socket can retire while a history page or IndexedDB read is outstanding.
// Drive callbacks explicitly so this case never depends on timer races.
import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setImmediate as settled} from 'node:timers/promises';

const sockets=[];
class Socket {
  readyState=1;
  constructor(url){this.url=String(url);sockets.push(this)}
  close(){this.readyState=3}
  deliver(data){this.onmessage({data:JSON.stringify(data)})}
}
globalThis.location=new URL('https://editor.invalid/');
globalThis.window={setTimeout};
globalThis.WebSocket=Socket;
const {LiveTransport}=await import(pathToFileURL(resolve(process.env.ONEDIT_BUILD??'dist','src/live-transport.js')));
function setup(t, message){
  const events=[];
  const transport=new LiveTransport({
    starting(){events.push('starting')},
    authenticate(){events.push('enter');return {last:3,edition:1}},
    message,
    disconnected(code){events.push(code)},
    failure(error){events.push(error.message)},
  });
  t.after(()=>transport.close());
  return {transport,events};
}

test('warm transport sends nothing before admission, consumes once and disposes late events',async t=>{
  const gate=Promise.withResolvers(),applied=[];
  const {transport,events}=setup(t,async(msg,current)=>{
    await gate.promise;
    if(current())applied.push(msg.type);
  });
  transport.warm();
  const old=sockets.at(-1);
  assert.deepEqual(events,[]);
  transport.connect();transport.connect();
  assert.equal(sockets.at(-1),old);
  old.deliver({type:'ready',edition:1,head:3,logFrom:3});
  await settled();
  const oldDenied=old.onclose;
  old.deliver({type:'commit'});
  transport.interrupt();
  transport.connect();
  oldDenied({code:4003});
  gate.resolve();
  sockets.at(-1).deliver({type:'online'});
  await settled();
  assert.deepEqual(applied,['online']);
  assert.deepEqual(events,['starting','enter',1006,'starting','enter']);
  assert.equal(old.onmessage,null);
  assert.equal(old.readyState,3);
});

test('partial history is socket-local and a replacement edition starts at zero',async t=>{
  const received=[];
  const {transport,events}=setup(t,async msg=>received.push(msg));
  transport.connect();
  sockets.at(-1).deliver({type:'historyPart',edition:1,from:3,entries:[{seq:4,action:{id:'A.4'}}]});
  await settled();
  transport.interrupt();
  transport.connect();
  const socket=sockets.at(-1);
  socket.deliver({type:'ready',edition:2,logFrom:0,head:0});
  socket.deliver({type:'restored',edition:3,logFrom:1,head:1});
  await settled();
  assert.deepEqual(received.map(x=>x.type),['historyPart','ready']);
  assert.deepEqual(received[1].log,[]);
  assert.equal(events.at(-1),'SEQUENCE_GAP');
});

test('only adjacent text commits in a verified packet can share replay',async t=>{
  const results=[];
  const {transport}=setup(t,async(msg,_,more)=>results.push([msg.type,more]));
  transport.connect();
  const commit=(seq,edition=1,type='write')=>({type:'commit',edition,entry:{seq,action:{type}}});
  transport.socket.onpacket([
    commit(4), commit(5), {type:'cursor'}, commit(6), commit(7,2),
    commit(8,2,'undo'), commit(9,2), commit(11,2), {type:'blur'},
  ].map(x=>JSON.stringify(x)));
  await settled();
  assert.deepEqual(results,[
    ['commit',true],['commit',false],['cursor',false],['commit',false],['commit',false],
    ['commit',false],['commit',false],['commit',false],['blur',false],
  ]);
});

test('replaced connection drops even the remainder of a packet being processed',async t=>{
  const seen=[];
  const {transport}=setup(t,async msg=>{seen.push(msg.type);transport.close()});
  transport.connect();
  transport.socket.onpacket(['{"type":"online"}','{"type":"blur"}']);
  await settled();
  assert.deepEqual(seen,['online']);
});

const loadBuilt=name=>import(pathToFileURL(resolve(process.env.ONEDIT_BUILD??'dist','src/'+name+'.js')));
const {LiveCadence,peerInserts,regularWrite}=await loadBuilt('live-cadence');
const {receiptDelay}=await loadBuilt('live-replay');
const write={type:'write',actor:'A',target:'cell',base:3,group:'A.1',id:'A.1',cut:[],text:'가'};
function cycle(t) {
  let at=0;
  t.mock.method(performance,'now',()=>at);
  t.mock.timers.enable({apis:['setTimeout']});
  const sent=[];
  const cadence=new LiveCadence(()=>sent.push(at));
  return {cadence,sent,tick(ms){at+=ms;t.mock.timers.tick(ms)}};
}

test('the first insertion is immediate and typing cannot extend its successor deadline',t=>{
  const {cadence:c,sent,tick}=cycle(t);
  assert(!c.defer(write));
  c.sent(write);tick(39);
  const next={...write,id:'A.2',text:'나'};
  assert(c.defer(next));
  tick(20);
  assert(c.defer({...next,text:'나다'}));
  tick(40);assert.deepEqual(sent,[]);
  tick(1);assert.deepEqual(sent,[100]);
  tick(100);assert.deepEqual(sent,[100]);
  c.sent(next);tick(101);
  assert(!c.defer({...next,id:'A.3'}));
});

test('separate writers and local server pressure adjust windows, stale samples expire',t=>{
  const {cadence:c,sent,tick}=cycle(t);
  assert.equal(c.cursorMs(),350);
  c.observe('A',undefined);
  c.observe('B',0);assert.equal(c.paintMs(),200);
  assert.equal(c.cursorMs(),500);
  c.observe('B',2);assert.equal(c.paintMs(),300);
  assert.equal(c.cursorMs(),750);
  c.sent(write);tick(60);
  assert(c.defer({...write,id:'A.2'}));
  tick(299);assert.deepEqual(sent,[]);
  tick(1);assert.deepEqual(sent,[360]);
  c.observe('B',2,550);assert.equal(c.paintMs(),50);
  c.observe('B',2,1500);assert.equal(c.paintMs(),0);
  tick(2001);assert.equal(c.paintMs(),100);assert.equal(c.cursorMs(),350);
  c.observe('C',1);assert.equal(c.paintMs(),200);
  c.observe('C',9000);assert.equal(c.paintMs(),100);
});

test('save, selection and composition boundaries flush exactly once, disconnect cancels',t=>{
  const {cadence:c,sent,tick}=cycle(t);
  const next={...write,id:'A.2'};
  c.sent(write);tick(4);assert(c.defer(next));
  c.flush();c.flush();tick(1000);
  assert.deepEqual(sent,[4]);
  c.observe('A',2);
  c.sent(write);assert(c.defer(next));
  c.reset();tick(400);assert.deepEqual(sent,[4]);
  assert(!c.defer(next));assert.equal(c.cursorMs(),350);
});

test('format, target, author group, complex and oversized actions do not enter the timer',t=>{
  const {cadence:c,sent,tick}=cycle(t);
  c.sent(write);
  for(const change of [{format:{bold:true}},{group:'A.2'},{target:'body'},{text:'가'.repeat(12)},
      {inputAt:1},{reviewAt:0},{members:[write]},{paste:true},{hostReceipt:'receipt'},
      {text:'\n'},{text:''},{cut:['x']},{type:'undo'},{type:'edit'},{type:'redo'}]){
    assert.equal(c.defer({...write,id:'A.2',...change}),false,JSON.stringify(change));
  }
  assert(!regularWrite({...write,text:'가\n나'}));
  tick(1000);assert.deepEqual(sent,[]);
});

test('peer presentation follows previous paint, not a sliding debounce, without delaying ACKs',()=>{
  assert.equal(receiptDelay(false,false,false,Infinity,0,200),0);
  assert.equal(receiptDelay(false,false,false,43,10,200),157);
  assert.equal(receiptDelay(false,false,true,137,10,200),63);
  assert.equal(receiptDelay(false,false,false,202,10,200),0);
  assert.equal(receiptDelay(true,true,true,1,10,300),0);
});

test('only ordinary peer inserts can share the outstanding send deadline',t=>{
  const {cadence:c,sent,tick}=cycle(t);
  const other={action:{...write,actor:'B'}};
  assert(peerInserts([other],'A'));
  for(const action of [write,{...other.action,paste:true},{...other.action,cut:['x']},
      {...other.action,type:'undo'},{...other.action,type:'edit'}]){
    assert(!peerInserts([other,{action}],'A'));
  }
  assert(!peerInserts(Array(33).fill(other),'A'));
  c.observe('A',0);c.observe('B',0);
  c.sent(write);tick(180);
  const next={...write,id:'A.2'};
  assert(c.defer(next));assert.equal(c.pendingMs(),200);
  tick(80);c.observe('C',2);
  assert(c.defer({...next,text:'가나'}));assert.equal(c.pendingMs(),120);
  tick(120);assert.deepEqual(sent,[380]);assert.equal(c.pendingMs(),0);
});

test('close a group early when the next key would miss the fixed deadline',t=>{
  const {cadence:c,sent,tick}=cycle(t);
  c.observe('A',0);c.observe('B',0);c.sent(write);
  const second={...write,id:'A.2'};
  tick(120);assert(c.defer(second));
  tick(120);const pair={...second,text:'나무'};
  assert(!c.defer(pair));c.sent(pair);
  tick(120);assert.deepEqual(sent,[]);
  assert(c.defer({...write,id:'A.3'}));
  tick(200);assert.deepEqual(sent,[560]);
});

test('only the HTTP loopback lab may use a cleartext link socket', t=>{
  const original=globalThis.location;
  t.after(()=>{globalThis.location=original});
  for(const url of ['http://editor.invalid/', 'file:///editor/index.html']){
    globalThis.location=new URL(url);
    const {transport,events}=setup(t,()=>{});
    const before=sockets.length;
    transport.warm();
    assert.equal(sockets.length,before);
    assert.throws(()=>transport.connect(),/DENIED/);
    assert.deepEqual(events,[]);
    assert.equal(sockets.length,before);
  }
  for(const [origin,expected] of [
    ['https://editor.invalid:8443','wss://editor.invalid:8443/live'],
    ['https://127.0.0.1:8201','wss://127.0.0.1:8201/live'],
    ['http://127.0.0.1:8202','ws://127.0.0.1:8202/live'],
  ]){
    globalThis.location=new URL(origin+'/?unrelated=1#fragment');
    const {transport}=setup(t,()=>{});
    transport.warm();
    assert.equal(sockets.at(-1).url,expected);
    transport.close();
  }
});
