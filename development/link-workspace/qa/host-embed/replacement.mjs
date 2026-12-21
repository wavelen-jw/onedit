import assert from 'node:assert/strict';

// Delay outbound submissions only. No packet is rewritten.
export async function run({a,b,until,title,keys,write,sync,text,shot,ok,enter,wait,req}){
  const end=async c=>JSON.parse(await text(c)).body[0].text;
  for(const c of [a,b])await c.f.evaluate(()=>{
    const send=WebSocket.prototype.send;
    window.queue=[];
    WebSocket.prototype.send=function(value){
      if(window.hold&&typeof value==='string'&&JSON.parse(value).type==='submit')
        return void queue.push(()=>send.call(this,value));
      send.call(this,value);
    };
  });
  const start=await end(a);
  async function overlap(){
    await title(a);await keys(a,'End');await write(a,'Q');
    await until(async()=>(await end(b)).endsWith('Q'),'remote Q');await sync(a,b);
    for(const [c,k] of [[a,'A'],[b,'B']]){
      await title(c);await keys(c,'End','Shift+ArrowLeft');
      await c.f.evaluate(()=>window.hold=true);await write(c,k);
      await until(()=>c.f.evaluate(()=>queue.length===1),'held');
      assert.equal((await c.live()).sync.awaitingAck,1);
      assert((await end(c)).endsWith(k));
    }
    for(const c of [a,b]){
      await c.f.evaluate(()=>{window.hold=false;queue.shift()()});await sync(c);
    }
    await sync(a,b);
    assert.equal(await end(a),await end(b));assert((await end(a)).endsWith('B'));
    assert.equal(await b.f.locator('#co-replaced').count(),0);
    await a.p.bringToFront();await a.f.locator('#co-replaced').click({timeout:3000});
    const dialog=a.f.locator('#co-replacement');
    assert.deepEqual(await dialog.locator('textarea').evaluateAll(es=>es.map(e=>e.value)),['A','B']);
    return dialog;
  }
  const first=await overlap();
  assert.equal(await end(a),start+'B');
  assert(await a.p.evaluate(()=>states.some(s=>s.sync?.awaitingAck===1)));
  await shot(a,'notice');await first.getByText('다시 적용').click();
  await until(async()=>await end(b)===start+'A','reapply');
  await sync(a,b);await keys(a,'Control+z');
  await until(async()=>await end(b)===start+'B','personal undo');await sync(a,b);
  ok('confirmed replacement, reapply, undo and ACK state');
  const second=await overlap();
  await title(b);await keys(b,'End');await write(b,'D');await sync(a,b);
  await a.p.bringToFront();await second.getByText('다시 적용').click({timeout:2500});
  assert((await second.locator('output').innerText()).includes('달라졌습니다'));
  assert.equal(await end(a),start+'BBD');
  await second.getByText('확인',{exact:true}).click();
  ok('stale replacement blocked');
  const v=await enter('view','다솜','viewer');
  await sync(a,b,v);
  for(const width of [1340,390]){
    await v.p.setViewportSize({width,height:900});await wait(150);
    assert.equal(await v.f.locator('#toolbar [data-edit-tool="paste"]:enabled,#text-color-apply:enabled,#bold:enabled,#undo:enabled,#redo:enabled').count(),0);
    await shot(v,'viewer-'+width);
  }
  await title(v);await write(v,'X');await wait(150);assert.equal(await text(v),await text(a));
  await req('revoke',{userId:v.userId});
  await until(async()=>['revoked','ended'].includes((await v.live()).status),'viewer revoke');
  ok('viewer toolbar and revoke');
}
