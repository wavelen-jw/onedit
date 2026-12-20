// Disjoint toolbar shortcuts sharing one style pool must both commit.
import {lab,until} from './ui-lab.mjs';
import {seed,open,sha} from './fixture.mjs';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
await lab(process.argv[2],2,async({clients:[a,b],sync,room,step})=>{
  const body='b0_6',cell='c0_5_0_7';
  const verify=async(label,first,second)=>{
    const hashes=[];
    for(const c of [a,b]){
      await c.page.bringToFront();
      const file=await c.download(label);
      execFileSync('unzip',['-tq',file]);const bytes=readFileSync(file);
      const d=open(bytes);
      try{
        const props=at=>JSON.parse(d.getCharPropertiesAt(0,6,at));
        const other=at=>JSON.parse(d.getCellCharPropertiesAt(0,5,0,7,0,at));
        for(const at of [0,1,2]){
          assert.equal(props(at).italic,first&&at<2);
          assert.equal(other(at).bold,second&&at<2);
        }
      }finally{d.free()}
      hashes.push(sha(bytes));
    }
    assert.equal(hashes[0],hashes[1]);step(label,{hashes});
  };
  await a.range(body,0,2);await b.range(cell,0,2);
  room.pause();
  await a.press('Control+i');
  await until(()=>room.pending===1,'body italic');
  await b.press('Control+b');
  await until(()=>room.pending===2,'cell bold');
  room.flush();
  await sync('both changes committed',seed,2);assert.equal(room.refused.length,0);
  assert.ok(room.log[1].action.committed);
  await verify('together',true,true);
  await a.press('Control+z');await sync('withdraw first author only',seed,3);
  await verify('peer-kept',false,true);
  await a.press('Control+y');await sync('restore first',seed,4);
  await b.press('Control+z');await sync('withdraw second author only',seed,5);
  await verify('first-kept',true,false);
  await b.press('Control+y');await sync('restore both',seed,6);
  await verify('both-again',true,true);
  await a.shot('final');await b.shot('final');
});
