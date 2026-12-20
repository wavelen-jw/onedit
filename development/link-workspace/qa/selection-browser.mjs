// A passive block and an inserted picture must follow their original owners.
import {lab} from './ui-lab.mjs';
import {seed,open,sha} from './fixture.mjs';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOQDOoGAAF+APeonsVQAAAAAElFTkSuQmCC','base64');
await lab(process.argv[2],2,async({clients:[a,b],sync,step})=>{
  const cell='c0_5_0_4',body='b0_0';
  await a.click(cell,0);for(const key of ['F5','F5','ArrowRight'])await a.press(key);
  const selected=(await a.state()).selection;
  assert.equal(selected.kind,'cells');
  await b.click(body,2);await b.press('Enter');
  const shifted=await sync('paragraph inserted before selected block',{},1);
  for(const side of ['focus','anchor'])assert.deepEqual(shifted[0].selection[side],
    {...selected[side],para:selected[side].para+1});
  await b.press('Control+z');
  const back=await sync('block follows original owner on undo',seed,2);
  assert.deepEqual(back[0].selection,selected);
  await a.press('Escape');await a.page.bringToFront();await a.click('b0_6',2);
  const p=a.page;
  await p.locator('#insert-menu > summary').click();
  await p.getByRole('menuitem',{name:/^그림/}).filter({visible:true}).first().click();
  await p.locator('#picture-form input[type=file]').setInputFiles({name:'test.png',mimeType:'image/png',buffer:png});
  await p.locator('#picture-form input[type=number]').first().fill('36');
  await p.locator('#picture-form [type=submit]').click();
  const pic=(await sync('insert and select picture',{},3))[0].selection;
  assert.equal(pic.kind,'object');
  await b.click(body,2);await b.press('Enter');
  const after=(await sync('picture follows host through scalar insert',{},4))[0].selection;
  assert.equal(after.kind,'object');assert.equal(after.focus.para,pic.focus.para+1);
  await b.range(cell,0,2);await b.press('Control+i');
  const refreshed=(await sync('object still selected after remote format',{},5))[0].selection;
  assert.deepEqual(refreshed,after);
  await a.press('Delete');await sync('delete selected picture',{},6);
  const sums=[];
  for(const c of [a,b]){
    await c.page.bringToFront();
    const f=await c.download('final');execFileSync('unzip',['-tq',f]);
    const bytes=readFileSync(f),d=open(bytes);
    try{
      assert(!JSON.parse(d.getObjects()).some(o=>o.kind==='picture'));
      assert(JSON.parse(d.getCellCharPropertiesAt(0,6,0,4,0,0)).italic);
    }finally{d.free()}
    sums.push(sha(bytes));
  }
  assert.equal(sums[0],sums[1]);step('both copies reopened',{hashes:sums});
});
