// Seeded PNG data is deliberately incompressible. Exercise both image import
// and the editor's own HWPX fragment without looking at non-test documents.
import {lab,until} from './ui-lab.mjs';
import {sha,open} from './fixture.mjs';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {crc32,deflateSync} from 'node:zlib';

function image(w,h){
  const u=n=>{const v=Buffer.alloc(4);v.writeUInt32BE(n);return v};
  const chunk=(name,d)=>{const bytes=Buffer.concat([Buffer.from(name),d]);return Buffer.concat([u(d.length),bytes,u(crc32(bytes))])};
  const raw=Buffer.alloc((1+3*w)*h);
  let state=0xc008;
  for(let n=0;n<raw.length;n++)if(n%(1+3*w)){
    state^=state<<13;state^=state>>>17;state^=state<<5;raw[n]=state;
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.concat([u(w),u(h),Buffer.from([8,2,0,0,0])])),
    chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
const reload=process.argv[2].startsWith('reload');
const full=process.argv[2].startsWith('quota');
const png=image(1500,reload?950:1150);
assert(png.length>(reload?3.75:4.5)*1024**2);
async function queued(p){
  return p.evaluate(async()=>{
    const db=await new Promise((ok,no)=>{
      const q=indexedDB.open('onedit.link.outbox');
      q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);
    });
    try{
      return await new Promise((ok,no)=>{
        const q=db.transaction('pending').objectStore('pending').count();
        q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);
      });
    }finally{db.close()}
  });
}
await lab(process.argv[2],2,async({clients,room,step,sync})=>{
  const [a,b]=reload?[...clients].reverse():clients;
  const p=a.page;
  const before=await a.observe();
  await p.bringToFront();
  await a.click('b0_6',2);await p.locator('#insert-menu > summary').click();
  await p.getByRole('menuitem',{name:/^그림/}).filter({visible:true}).first().click();
  await p.locator('#picture-form input[type=file]').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:png});
  await p.waitForTimeout(480);
  await p.locator('#picture-form input[type=number]').first().fill('36');
  if(full){
    // Isolated, temporary Chrome profile. Fill only this test origin.
    await p.evaluate(()=>{
      let i=0;
      for(const n of [1024*1024,16384,512,32]){
        try{while(i<500)localStorage.setItem('test.quota.'+i++,'x'.repeat(n))}
        catch(e){if(e.name!=='QuotaExceededError')throw e}
      }
    });
  }
  if(reload)room.pause();
  await p.locator('#picture-form [type=submit]').click();
  if(full){
    await until(async()=>(await p.locator('#co-status').textContent()).includes('저장 공간'),'quota feedback',25000);
    await until(async()=>await queued(p)===0,'quota rollback');
    assert.deepEqual((await a.observe()).semantic,before.semantic);
    assert.equal(room.head,0);assert.equal(room.pending,0);
    const local=await a.state();assert.equal(local.undo,0);assert.equal(local.error,'');
    await p.evaluate(()=>{for(const k of Object.keys(localStorage))if(k.startsWith('test.quota.'))localStorage.removeItem(k)});
    await a.click('b0_0',1);await a.insert('후');
    await sync('after quota rollback',{},1);
    assert.equal(room.refused.length,0);
    return;
  }
  if(reload){
    await until(()=>room.pending===1,'journal paused',20000);
    assert.equal(await queued(p),1);
    const outbox=await p.evaluate(()=>Object.entries(localStorage).filter(([k])=>k.startsWith('onedit.link.v3/')).reduce((n,[k,v])=>n+v.length,0));
    assert(outbox>0&&outbox<16000);
    await p.reload({waitUntil:'domcontentloaded'});
    await until(()=>room.pending===2,'recover staged asset',30000);
    assert.equal((await a.state()).restored,1);
    step('recovered pending',{outbox,head:room.head});
    room.flush();
  }
  await until(async()=>room.head||room.refused.length||await p.locator('dialog[open]').count()||(await a.state()).error||await p.locator('#error:visible').count(),'first receipt',26000);
  if(!room.head){
    const error=(await a.state()).error||await p.locator('#error:visible').textContent({timeout:1000}).catch(()=>room.refused[0]?.reason);
    throw Error('Receipt missing '+error);
  }
  await sync('insert original',{},1);
  assert.equal(room.head,1);
  await until(async()=>await queued(p)===0,'release confirmed temporary data');
  step('source',{sha:sha(png),size:png.length});
  if(!reload){
  await a.press('Control+c');await p.waitForTimeout(1100);await a.press('Escape');
  await a.click('b0_0',1);await a.press('Control+v');await sync('structured paste',{},2);
  await until(async()=>await queued(p)===0,'release confirmed clipboard');
  }
  const hashes=[];
  for (const c of [a,b]){
    await c.page.bringToFront();
    const file=await c.download('images');
    execFileSync('unzip',['-tq',file]);
    const bytes=readFileSync(file),d=open(bytes);
    try{assert.equal(JSON.parse(d.getObjects()).filter(o=>o.kind==='picture').length,reload?1:2)}finally{d.free()}
    const entries=execFileSync('unzip',['-Z1',file],{encoding:'utf8'}).split('\n').filter(n=>/^BinData\//.test(n));
    assert(entries.length>0);
    for(const name of entries)assert.equal(sha(execFileSync('unzip',['-p',file,name],{maxBuffer:9*1024**2})),sha(png));
    hashes.push(sha(bytes));
  }
  assert.equal(hashes[0],hashes[1]);
  step('images',{hashes});
  assert.equal(room.refused.length,0);
});
