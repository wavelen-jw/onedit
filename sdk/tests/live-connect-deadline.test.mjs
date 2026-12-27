import assert from 'node:assert/strict';
import {once} from 'node:events';
import test from 'node:test';
import {setImmediate} from 'node:timers/promises';
import {OneditHostClient, version} from '../dist/index.js';

const origin='https://editor.invalid';
function trial(t){
  t.mock.timers.enable({apis:['setTimeout','Date'],now:100});
  t.mock.method(performance,'now',()=>Date.now());
  globalThis.location=new URL('https://host.invalid/');
  t.after(()=>{delete globalThis.location});
  let host;
  t.mock.method(globalThis,'MessageChannel',class extends MessageChannel {
    constructor(){super();host=this.port1}
  });
  return (path='/ai/live/')=>{
    let hello,port;
    const frame={src:origin+path,contentWindow:{postMessage(data,target,[peer]){
      assert.equal(target,origin);
      hello=data;port=peer;
    }}};
    const connection=OneditHostClient.connect(frame,origin,{
      sessionProof:'test-only',sessionId:'same-session',permissions:['read'],
    });
    const receiver=host;
    t.after(()=>{receiver.close();port.close()});
    const {sessionId,requestId}=hello;
    const notice={...version,sessionId,type:'live-load-v1',connectId:requestId};
    const reply={...version,sessionId,type:'connected',requestId};
    async function send(message){
      // Wait for delivery on this port before advancing the fake clock.
      const delivered=once(receiver,'message');
      port.postMessage(message);
      await delivered;
    }
    return {connection,notice,reply,send,port};
  };
}

async function expectTimeout(t,remaining,...promises){
  const results=promises.map(()=>'pending');
  promises.forEach((p,i)=>p.then(()=>{results[i]='resolved'},error=>{results[i]=error.code}));
  if(remaining){
    t.mock.timers.tick(remaining-1);
    await setImmediate();
    assert.deepEqual(results,promises.map(()=>'pending'));
  }
  t.mock.timers.tick(remaining?1:0);
  await setImmediate();
  assert.deepEqual(results,promises.map(()=>'TIMEOUT'));
}

test('live connect expires 32 seconds after the first notice, even on replay',async t=>{
  const h=trial(t)();
  const acks=[];
  h.port.on('message',m=>acks.push(m));
  t.mock.timers.tick(9000);
  await h.send(h.notice);
  t.mock.timers.tick(500);
  await h.send(h.notice);
  await expectTimeout(t,31500,h.connection);
  assert.deepEqual(acks,[{...h.notice,type:'live-load-ack-v1'}]);
});

test('live connect without a notice keeps its 10 second limit',async t=>{
  await expectTimeout(t,10000,trial(t)().connection);
});

test('a delayed timer cannot revive an already expired connect',async t=>{
  const h=trial(t)();
  t.mock.timers.setTime(Date.now()+10000);
  await h.send(h.notice);
  await expectTimeout(t,0,h.connection);
});

for(const path of ['/ai/','/ai/live','/ai/live/other/']){
  test(path+' cannot extend connect',async t=>{
    const h=trial(t)(path);
    await h.send(h.notice);
    await expectTimeout(t,10000,h.connection);
  });
}

test('invalid notices cannot extend or settle the pending connect',async t=>{
  const h=trial(t)();
  for(const change of [{transportVersion:1},{sessionId:'other'},{connectId:'wrong'},
    {type:'other'},{requestId:h.reply.requestId}]){
    await h.send({...h.notice,...change});
  }
  await expectTimeout(t,10000,h.connection);
});

test('another port in the same session cannot extend either connect',async t=>{
  const open=trial(t),a=open(),b=open();
  await b.send(a.notice);
  await expectTimeout(t,10000,a.connection,b.connection);
});

test('late connected errors retain their original code after a notice',async t=>{
  const h=trial(t)();
  const denied=assert.rejects(h.connection,{code:'PERMISSION_DENIED'});
  await h.send(h.notice);
  t.mock.timers.tick(11000);
  await h.send({...h.reply,ok:false,error:{code:'PERMISSION_DENIED',message:'denied',retryable:false,recovery:'none'}});
  await denied;
});

for(const path of ['/ai/','/ai/live/']){
  test(path+' getState keeps its 10 second limit even with a matching notice',async t=>{
    const h=trial(t)(path);
    if(path==='/ai/live/'){
      await h.send(h.notice);
      t.mock.timers.tick(11000);
    }
    await h.send({...h.reply,ok:true,result:{permissions:['read']}});
    const {client}=await h.connection;
    const sent=once(h.port,'message');
    const request=client.request('getState',{});
    const [message]=await sent;
    await h.send({...h.notice,connectId:message.requestId});
    await expectTimeout(t,10000,request);
    client.close();
  });
}
