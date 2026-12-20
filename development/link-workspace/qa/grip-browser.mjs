// Independent pointer movement and cross-client downloads. The native reader
// below only inspects the saved copies, not the browser editing state.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
const label=process.argv[2],name=label.replace(/^grip|[0-9]+$/g,'')||'nested';
process.env.ONEDIT_FILE=join(process.env.ONEDIT_TABLE_FIXTURES,name+'.hwpx');
const {lab,until,position}=await import('./ui-lab.mjs');
const {open,sha}=await import('./fixture.mjs');
const {tableCells}=await import('./'+readFileSync('runtime.path','utf8').trim()+'/src/live-flow.js');
const deep=name==='deep',inline=name==='inline';
const target=deep?'c0_5_0_0_0_0_2':inline?'b0_6':'c0_5_0_3';
await lab(label,2,async({clients:[a,b],room,step,sync})=>{
 const p=a.page;
 await p.bringToFront();
 p.setDefaultTimeout(3200);
 await a.click(inline?'c0_5_0_4':deep?'c0_5_0_0_0_0_0_0_0_0':'c0_5_0_0_0_0_0',1);
 const to=await position(p,target,0);
 const grip=p.locator('.object-grip[data-object-kind="'+(inline?'표':'중첩 표')+'"]').last();
 await grip.waitFor({state:'attached'});
 const r=await grip.boundingBox();
 assert(r);
 const from={x:r.x+r.width/2,y:r.y+r.height/2};
 await p.mouse.move(from.x,from.y);await p.mouse.down();
 await p.mouse.move(to.x+1,to.y+to.h*.48,{steps:15});
 const hint=await p.locator('.object-move-status').textContent();
 await p.mouse.up();
 step('drop',{from,to,hint});
 await until(()=>room.head>0||room.refused.length,'table drag',5500);
 const state=await sync('after drag',{},1);
 assert.equal(state[0].selection.kind,'table');
 const check=async(tag,moved)=>{
  const hashes=[];
  for(const peer of [a,b]){
   await peer.page.bringToFront();
   const file=await peer.download(tag);
   execFileSync('unzip',['-tq',file]);
   const bytes=readFileSync(file),d=open(bytes);
   try{
    hashes.push(sha(bytes));
    const rows=tableCells(d);
    assert.equal(rows.length,inline?15:deep?23:19);
    if(inline){
     const {p}=rows[0];
     assert.equal(p.para===5,!moved);
     assert(JSON.parse(d.getTableProperties(p.sec,p.para,p.control)).treatAsChar);
    }else{
     const inner=rows.filter(({p})=>p.ancestors?.length===(deep?2:1));
     assert.equal(inner.length,4);
     for(const {p} of inner)assert.equal(p.ancestors.at(-1).cellIndex,moved?(deep?2:3):0);
    }
   }finally{d.free()}
  }
  assert.equal(hashes[0],hashes[1]);
  step(tag,{sha:hashes[0]});
  await p.bringToFront();
  return hashes[0];
 };
 const after=await check('relocated',true);
 await a.press('Control+z');await sync('restore',{},2);
 await check('original',false);
 await a.press('Control+y');await sync('move again',{},3);
 assert.equal(await check('redone',true),after);
 assert.equal(room.refused.length,0);
});
