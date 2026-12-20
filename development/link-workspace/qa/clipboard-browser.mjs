// Use the system clipboard and trusted keys. Both browsers must obtain the
// rich result even though only the author has access to the selected source.
import {lab} from './ui-lab.mjs';
import {seed,sha,open} from './fixture.mjs';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
await lab(process.argv[2],2,async({clients:[a,b],sync,room,step})=>{
  const key='b0_0',at=seed[key].indexOf('지원대상'),cell='c0_5_0_4',p=a.page;
  const paste=async text=>{
    await p.evaluate(t=>navigator.clipboard.writeText(t),text);
    await a.press('Control+v');
  };
  await p.bringToFront();assert(at>0);await a.click(key,at);
  await paste('자료 **공개** 예정');
  await sync('markdown in body',{[key]:seed[key].replace('지원대상','자료 공개 예정지원대상')},1);
  await a.click(cell,0);await paste('표 **자료** ');
  const joined='표 자료 '+seed[cell];
  await sync('markdown in cell',{[cell]:joined},2);
  await a.shot('markdown');
  const verify=async(label,expected,emphasis)=>{
    const hashes=[];
    for(const c of [a,b]){
      await c.page.bringToFront();
      const file=await c.download(label);
      execFileSync('unzip',['-tq',file]);const bytes=readFileSync(file);
      const d=open(bytes);
      try{
        assert.equal(d.getTextInCell(0,5,0,4,0,0,d.getCellParagraphLength(0,5,0,4,0)),expected);
        for(const at of [1,3,4,6])assert.equal(JSON.parse(d.getCharPropertiesAt(0,2,at)).bold,at===3||at===4);
        if(expected)for(const at of [0,2,3])assert.equal(JSON.parse(d.getCellCharPropertiesAt(0,5,0,4,0,at)).bold,emphasis||at!==0);
      }finally{d.free()}
      hashes.push(sha(bytes));
    }
    assert.equal(hashes[0],hashes[1]);step(label,{hashes});
  };
  await verify('formatted',joined,false);
  await p.bringToFront();
  await a.click(key,at+4);await a.press('Alt+c');
  await p.locator('#format-copy-dialog button[type=submit]').click();
  await a.range(cell,0,1);await a.press('Alt+c');
  await sync('copy shape body to cell',{[cell]:joined},3);
  await verify('shape',joined,true);
  await p.bringToFront();
  await a.click(cell,1);await a.press('F5');await a.press('Control+x');
  await sync('cut block',{[cell]:''},4);
  await verify('cut','',false);
  await p.bringToFront();await a.press('Control+z');
  await sync('undo cut',{[cell]:joined},5);
  await verify('restored',joined,true);
  assert.equal(room.refused.length,0);
});
