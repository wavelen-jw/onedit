import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {lab,tab,delay,position} from './ui-lab.mjs';
import {open,sha,seed,fileSha} from './fixture.mjs';
await lab(process.argv[2],2,async({clients:[a,b],room,folder,step,sync,browser})=>{
 const solo=await tab(browser,room.ownerUrl.split('#')[0],folder,'solo',undefined,undefined,{deferJoin:true});
 try{
  let seq=0;
  const compare=async(label,action,verify,n=1)=>{
   for(const c of [solo,a]){
    await c.page.bringToFront();await action(c,c.page);
    await delay(190);
    const i=await c.info();
    assert(!i.err&&!i.dialog,[label,c.label,i.err,i.dialog].join(' '));
   }
   seq+=n;
   await sync(label,{},seq);assert.equal(room.head,seq);
   const hashes=[],display=[];
   for(const c of [solo,a,b]){
    await c.page.bringToFront();
    const file=await c.download(label);
    execFileSync('unzip',['-tq',file]);
    const data=readFileSync(file),d=open(data);
    try{
     verify(d);
     const pages=Array.from({length:d.pageCount()},(_,n)=>
       [d.getPageText(n),d.getPageTextLayout(n),d.renderPageSvg(n)]);
     display.push(sha(Buffer.from(JSON.stringify(pages))));
    }finally{d.free()}
    hashes.push(sha(data));
   }
   step('three copies '+label,{hashes,display});
   assert.equal(new Set(display).size,1,label);
   assert.equal(new Set(hashes).size,1,label);
   return hashes[0];
  };
  if(process.argv[2].startsWith('paragraphstyle')){
   // Use only the visible format menu and the real manager. The receiving
   // client never receives a local style number. Downloads reopen in Core.
   const show=async(c,p)=>{
     await p.locator('#pages .page').first().click({position:{x:134,y:130}});
     await c.press('Home');
     assert.equal((await c.info()).selection.focus.para,0);
     await p.locator('#format-menu > summary').click();
     await p.locator('#format-menu [data-studio-command="format:paragraph-style"]').click();
     return p.locator('#style-manager[open]');
   };
   const submit=async box=>{
     await box.locator('button[type=submit]').click();
     await box.waitFor({state:'hidden',timeout:2500});
   };
   const names=d=>JSON.parse(d.getStyleList()).map(r=>r.name);
   const current=d=>JSON.parse(d.getStyleAt(0,0)).id;
   const verify=d=>assert.equal(current(d),names(d).indexOf('현장 보고'));
   await compare('style-create',async(c,p)=>{
     const box=await show(c,p);
     await box.locator('[name=operation]').selectOption('create');
     await box.locator('[name=styleName]').fill('현장 보고');
     await box.locator('[name=bold]').selectOption('yes');
     await box.locator('[name=alignment]').selectOption('center');
     await submit(box);
   },d=>assert.equal(names(d).at(-1),'현장 보고'));
   const applied=await compare('style-apply',async(c,p)=>{
     const box=await show(c,p);
     await box.locator('[name=source]').selectOption({label:'현장 보고'});
     await box.locator('[name=resetDirect]').check();
     await submit(box);
   },verify);
   await compare('style-undo',c=>c.press('Control+z'),d=>assert.equal(current(d),0));
   assert.equal(await compare('style-redo',c=>c.press('Control+y'),verify),applied);
   await compare('style-rename',async(c,p)=>{
     const box=await show(c,p);
     await box.locator('[name=operation]').selectOption('update');
     await box.locator('[name=styleName]').fill('검토 보고');
     await submit(box);
   },d=>assert.equal(names(d)[current(d)],'검토 보고'));
  }else if(process.argv[2].startsWith('mixedstyle')){
   const field=(d,k)=>{
     const n=k==='b0_0'?0:6;
     if(k.startsWith('c')){
       const s=d.getTextInCell(0,5,0,4,0,0,d.getCellParagraphLength(0,5,0,4,0));
       return [s,JSON.parse(d.getCellCharPropertiesAt(0,5,0,4,0,0)).charShapeId];
     }
     const s=d.getTextRange(0,n,0,d.getParagraphLength(0,n));
     return [s,JSON.parse(d.getCharPropertiesAt(0,n,0)).charShapeId];
   };
   for(const k of ['b0_0','c0_5_0_4','b0_6']){
     const n=seed[k].split('\n')[0].length;
     const typeResults={};
     for(const source of ['typing','clipboard']){
       const action=async(c,p)=>{
         const r=await position(a.page,k,0),anchor=await a.page.locator('#pages .page').first().boundingBox();
         await p.locator('#pages .page').first().click({position:{x:r.x-anchor.x+.4,y:r.y-anchor.y+r.h*.55}});
         await c.press('Home');
         const start=(await c.info()).selection.focus;
         assert.equal(start.para,r.logical.para);assert.equal(start.offset,0);
         assert.equal(start.cell,r.logical.cell);
         await p.keyboard.down('Shift');for(let j=0;j<n;j++)await c.press('ArrowRight');await p.keyboard.up('Shift');
         const sel=(await c.info()).selection;
         assert.equal(sel.kind,'text');assert.equal(sel.focus.offset,n);assert.equal(sel.anchor.offset,0);
         if(source==='typing')await c.insert('글');else{
           await p.evaluate(()=>navigator.clipboard.writeText('글'));await c.press('Control+v');
         }
       };
       await compare(source+'-'+k,action,d=>{
         const [s,shape]=field(d,k);assert.equal(s,'글');typeResults[source]=shape;
       });
       const restored=await compare('undo-'+source+'-'+k,c=>c.press('Control+z'),d=>assert.equal(field(d,k)[0],seed[k].split('\n')[0]));
       assert.equal(restored,fileSha);
     }
     step('inherited '+k,typeResults);
     assert.equal(typeResults.typing,5);
     assert.notEqual(typeResults.typing,typeResults.clipboard);
   }
   // Let the owner's Undo, the replacement write and its Undo enter the
   // sequencer without an intervening synchronization or save.
   await compare('queued-undo',async(c,p)=>{
     await p.locator('#pages .page').first().click({position:{x:134,y:130}});
     await c.press('Home');
     await c.insert('첫');
     await c.press('Control+z');
     await c.press('Home');
     await c.insert('후');
   },d=>assert.equal(d.getTextRange(0,0,0,1),'후'),3);
   const restored=await compare('undo-queued',c=>c.press('Control+z'),
     d=>assert.equal(d.getTextRange(0,0,0,1),'1'));
   assert.equal(restored,fileSha);
  }else{
   const start=async c=>{
    await c.page.locator('#pages .page').first().click({position:{x:134,y:130}});
    await c.press('Home');
    const p=(await c.info()).selection.focus;
    assert.equal(p.para,0);assert.equal(p.offset,0);
   };
   await compare('find-all',async(c,p)=>{
     await start(c);await c.press('Control+f');
     const box=p.locator('#search-dialog');
     await box.locator('[name=query]').fill('업무');await box.locator('[data-action=mode]').click();
     await box.locator('[name=replacement]').fill('사업');await box.locator('[data-action=all]').click();
     await c.press('Escape');
   },d=>assert.equal(d.getTextInCell(0,5,0,1,0,0,5),'주요 사업'));
   await compare('leading',async c=>{await start(c);await c.insert('가')},d=>assert.equal(d.getTextRange(0,0,0,1),'가'));
   await compare('undo-leading',async c=>{await c.press('Control+z')},d=>assert.equal(d.getTextRange(0,0,0,1),'1'));
   await compare('tab',async c=>{await start(c);await c.press('Tab')},d=>assert.equal(d.getTextRange(0,0,0,1),'\t'));
   await compare('break',async c=>{await start(c);await c.press('End');await c.press('Control+Enter')},d=>assert.equal(d.pageCount(),2));
   await compare('joined',async c=>{await c.press('Backspace')},d=>assert.equal(d.pageCount(),1));
   await compare('slash',async(c,p)=>{
     await start(c);await c.press('Enter');await c.press('ArrowUp');await c.press('Home');
     await c.press('/');await p.locator('[data-slash-command="literal-0"]').click({timeout:3200});
     await c.insert('일정');
   },d=>assert.equal(d.getTextRange(0,0,0,4),'□ 일정'),3);
   await compare('replace-section',async c=>{await start(c);await c.press('Control+a');await c.insert('교체')},
     d=>{assert.equal(d.getParagraphCount(0),1);assert.equal(d.getTextRange(0,0,0,2),'교체')});
   await compare('undo-section',async c=>{await c.press('Control+z')},
     d=>assert.equal(d.getTextRange(0,0,0,4),'□ 일정'));
  }
  assert.deepEqual(solo.errors,[]);assert.deepEqual(solo.denied,[]);
 }finally{await solo.context.close()}
});
