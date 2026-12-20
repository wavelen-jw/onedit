// Two hard breaks and a Shift+Enter must never share an address.
import {lab} from './ui-lab.mjs';
import {seed,sha,open} from './fixture.mjs';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
await lab(process.argv[2],2,async({clients:[a,b],sync,room,step})=>{
  const body='b0_6',cell='c0_5_0_4';
  let n=0;
  const expected={};
  for(const k of [body,cell]){
    const start=seed[k][0],tail=seed[k].slice(1);
    await a.page.bringToFront();await a.click(k,1);await a.press('Shift+Enter');
    await sync('soft break '+k,{[k]:start+'\u2028'+tail},++n);
    await a.insert('가');
    await sync('author continues '+k,{[k]:start+'\u2028가'+tail},++n);
    await b.page.bringToFront();await b.click(k,3);await b.insert('나');
    expected[k]=start+'\u2028가나'+tail;
    await sync('peer continues '+k,expected,++n);
    await a.page.bringToFront();await a.press('Control+z');
    await sync('undo only author text '+k,{[k]:start+'\u2028나'+tail},++n);
    await a.press('Control+y');await sync('redo '+k,expected,++n);
    await a.click(k,2);await a.press('Backspace');
    await sync('remove soft break '+k,{[k]:start+'가나'+tail},++n);
    await a.press('Control+z');await sync('restore soft break '+k,expected,++n);
  }
  await a.shot('soft');
  const hashes=[];
  for(const c of [a,b]){
    await c.page.bringToFront();const path=await c.download('continued');
    execFileSync('unzip',['-tq',path]);const bytes=readFileSync(path);
    const d=open(bytes);
    try{
      assert.equal(d.getParagraphCount(0),7);
      assert.equal(d.getTextRange(0,6,0,d.getParagraphLength(0,6)),expected[body].replace('\u2028','\n'));
      assert.equal(d.getTextInCell(0,5,0,4,0,0,d.getCellParagraphLength(0,5,0,4,0)),expected[cell].replace('\u2028','\n'));
    }finally{d.free()}
    hashes.push(sha(bytes));
  }
  assert.equal(hashes[0],hashes[1]);step('continued',{hashes});
  assert.equal(room.refused.length,0);
});
