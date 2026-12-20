// Real Ctrl+V and another user's disjoint keystroke in the same native line.
import assert from 'node:assert/strict';
import {lab,until} from './ui-lab.mjs';
import {seed,open,sha} from './fixture.mjs';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
await lab(process.argv[2],2,async({clients:[a,b],room,sync,step})=>{
  const multiple=process.argv[2].startsWith('lines');
  const body=multiple?'b0_6':'b0_0';
  let head=0;
  const expected={};
  for(const target of [body,'c0_5_0_4']){
    const start=seed[target],text=multiple?'가\n나':'붙인말',peer='별';
    await a.page.bringToFront();
    await a.click(target,0);
    await b.click(target,2);
    await a.page.bringToFront();
    room.pause();
    await a.page.evaluate(t=>navigator.clipboard.writeText(t),text.replace(/\n/g,'\r\n'));
    await a.press('Control+v');
    await until(()=>room.pending===1,'literal paste');
    await b.page.bringToFront();
    await b.insert(peer);
    await until(()=>room.pending===2,'other author');
    room.flush();
    const theirs=start.slice(0,2)+peer+start.slice(2);
    expected[target]=text+theirs;
    await sync('merge '+target,expected,head+=2);
    await a.page.bringToFront();
    await a.press('Control+z');
    await sync('remove only paste',{...expected,[target]:theirs},++head);
    await a.press('Control+y');await sync('restore '+target,expected,++head);
  }
  const hashes=[];
  for(const peer of [a,b]){
    await peer.page.bringToFront();
    const file=await peer.download('merge-paste');
    execFileSync('unzip',['-tq',file]);
    const bytes=readFileSync(file),doc=open(bytes);
    try{
      hashes.push(sha(bytes));
      for(const [i,line] of expected.c0_5_0_4.split('\n').entries()){
        assert.equal(doc.getTextInCell(0,5,0,4,i,0,doc.getCellParagraphLength(0,5,0,4,i)),line);
      }
      for(const [i,line] of expected[body].split('\n').entries()){
        const p=(multiple?6:0)+i;
        assert.equal(doc.getTextRange(0,p,0,doc.getParagraphLength(0,p)),line);
      }
    }finally{doc.free()}
  }
  assert.equal(hashes[0],hashes[1]);
  assert.equal(room.refused.length,0);
  step('independent saved copies',{hashes});
});
