// The two clients type and use the real table shortcut in independent Chrome
// profiles. The queue controls order, never editing state or native document data.
import {lab,until} from './ui-lab.mjs';
import {seed,open,sha} from './fixture.mjs';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
await lab(process.argv[2],2,async({clients:[a,b],sync,room,step})=>{
  const first='c0_5_0_4',survivor='c0_5_0_7';
  await a.click(first,1);await b.click(survivor,0);
  room.pause();
  await a.press('Control+Enter');
  await until(()=>room.pending===1,'row add');
  await b.insert('앞');
  await until(()=>room.pending===2,'concurrent write');
  room.flush();
  const state=await sync('same logical cell moves down',{[survivor]:'앞'+seed[survivor]},2);
  assert.equal(room.refused.length,0);
  const check=(s,i)=>{assert.equal(s.selection.focus.cell,i);assert.equal(s.selection.focus.kind,'cell')};
  check(state[1],10);
  await b.insert('뒤');
  await sync('type again without reselecting',{[survivor]:'앞뒤'+seed[survivor]},3);
  const verify=async(label,rows,cell,expected)=>{
    const hashes=[];
    for(const c of [a,b]){
      await c.page.bringToFront();
      const file=await c.download(label);
      execFileSync('unzip',['-tq',file]);const bytes=readFileSync(file);
      const d=open(bytes);
      try{
        assert.equal(JSON.parse(d.getTableDimensions(0,5,0)).rowCount,rows);
        assert.equal(d.getTextInCell(0,5,0,cell,0,0,[...expected].length),expected);
        if(rows===6)assert.equal(d.getCellParagraphLength(0,5,0,7,0),0);
      }finally{d.free()}
      hashes.push(sha(bytes));
    }
    assert.equal(hashes[0],hashes[1]);step(label,{hashes,rows,cell});
  };
  await verify('shifted',6,10,'앞뒤'+seed[survivor]);
  await a.press('Control+z');
  const reverted=await sync('undo only the row',{[survivor]:'앞뒤'+seed[survivor]},4);
  check(reverted[1],7);
  await verify('restored',5,7,'앞뒤'+seed[survivor]);
  await a.press('Control+y');
  const again=await sync('redo row retains input',{[survivor]:'앞뒤'+seed[survivor]},5);
  check(again[1],10);
  await b.press('Control+z');
  const text=(await sync('peer undo input',{},6))[1].texts[survivor];
  if(text!==seed[survivor]){assert.equal(text,'앞'+seed[survivor]);await b.press('Control+z');await sync('peer undo first',{[survivor]:seed[survivor]},7)}
  await verify('peer-undo',6,10,seed[survivor]);
  await a.shot('final');await b.shot('final');
});
