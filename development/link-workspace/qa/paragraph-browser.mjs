// In separate Chrome contexts let a paragraph move race an ordinary keystroke.
// The editor receives real key events. The lab controls only delivery order.
import {lab,until} from './ui-lab.mjs';
import {seed,open,sha} from './fixture.mjs';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
await lab(process.argv[2],2,async({clients:[a,b],sync,room,step})=>{
  const key='b0_0', lines=seed[key].split('\n');
  assert(lines.length>=4);
  const start=lines[0].length+1;
  const text=(swap,add='')=>{
    const now=lines.slice();
    now[1]+=add;
    if(swap)[now[1],now[2]]=[now[2],now[1]];
    return now.join('\n');
  };
  const verify=async(label,expected)=>{
    const hashes=[];
    for(const c of [a,b]){
      await c.page.bringToFront();
      const file=await c.download(label);
      execFileSync('unzip',['-tq',file]);const bytes=readFileSync(file);
      const d=open(bytes);
      try{
        const actual=lines.map((_,i)=>d.getTextRange(0,i,0,d.getParagraphLength(0,i))).join('\n');
        assert.equal(actual,expected);
      }finally{d.free()}
      hashes.push(sha(bytes));
    }
    assert.equal(hashes[0],hashes[1]);step(label,{hashes});
  };
  await a.click(key,start+1);await b.click(key,start+lines[1].length);
  room.pause();
  await a.press('Alt+Shift+ArrowDown');
  await until(()=>room.pending===1,'paragraph move');
  await b.insert('끝');
  await until(()=>room.pending===2,'concurrent input');
  room.flush();
  const state=await sync('paragraph moved with last character',{[key]:text(true,'끝')},2);
  assert.equal(room.refused.length,0);
  assert.equal(state[1].selection.focus.para,2);
  await b.insert('글');
  await sync('continue without reselecting',{[key]:text(true,'끝글')},3);
  await verify('moved',text(true,'끝글'));
  await a.press('Control+z');
  const restored=await sync('undo only paragraph move',{[key]:text(false,'끝글')},4);
  assert.equal(restored[1].selection.focus.para,1);
  await verify('undo',text(false,'끝글'));
  await a.press('Control+y');
  await sync('redo paragraph move',{[key]:text(true,'끝글')},5);
  await b.press('Control+z');
  const prev=(await sync('undo only peer input',{},6))[1].texts[key];
  if(prev!==text(true)){
    assert.equal(prev,text(true,'끝'));await b.press('Control+z');
    await sync('undo peer first input',{[key]:text(true)},7);
  }
  await verify('redo',text(true));
  await a.shot('final');await b.shot('final');
});
