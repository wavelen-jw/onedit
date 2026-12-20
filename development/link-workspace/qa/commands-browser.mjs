// Actual UI actions on two independent clients, including the closed replay
// path on the server and independent native opens of both downloaded files.
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const {tableCells}=await import('./'+readFileSync('runtime.path','utf8').trim()+'/src/live-flow.js');
const name=process.argv[2],key='b0_0',cell='c0_5_0_1',other='c0_5_0_7';
if(/^(guard|fit)/.test(name))
  process.env.ONEDIT_FILE=resolve(process.env.ONEDIT_TABLE_FIXTURES,name.startsWith('guard')?'protect.hwpx':'fit.hwpx');
const {lab,position,delay,until}=await import('./ui-lab.mjs');
const {seed,inspectFile,open,sha}=await import('./fixture.mjs');
const text=seed[key],first=text.split('\n')[0],tail='b0_6';
await lab(name,2,async({clients:[a,b],room,folder,step,sync})=>{
  const p=a.page;
  let seq=0;
  const check=async(label,expected={})=>{
    const result=await sync(label,expected,++seq);
    assert.equal(room.head,seq,label+' must publish once');return result;
  };
  const undo=async(label,expected=seed)=>{
    await p.bringToFront();await a.press('Control+z');await check(label,expected);
  };
  const save=async(label,verify)=>{
    const hashes=[];
    for(const c of [a,b]){
      await c.page.bringToFront();const path=await c.download(label);
      execFileSync('unzip',['-tq',path]);const bytes=readFileSync(path),d=open(bytes);
      try{verify(d,bytes)}finally{d.free()}
      hashes.push(sha(bytes));
    }
    assert.equal(hashes[0],hashes[1]);step(label,{hashes});
    await p.bringToFront();
  };
  await p.bringToFront();
  if(name.startsWith('find')){
    for(const mode of ['all','body','single']){
      await a.click(key,0);await a.press('Control+f');
      const box=p.locator('#search-dialog');
      await box.locator('[name=query]').fill('업무');
      await box.locator('[data-action=mode]').click();
      await box.locator('[name=replacement]').fill('사업');
      if(mode==='body'){
        const options=box.locator('details.find-options');
        if(await options.getAttribute('open')===null)await options.locator('summary').click();
        await box.locator('[name=scope]').selectOption('body');
      }
      if(mode==='single')await box.locator('[data-action=next]').click();
      await box.locator('[data-action='+(mode==='single'?'replace':'all')+']').click();
      const fields={[key]:text.replace('업무','사업'),[cell]:mode==='all'?'주요 사업':seed[cell]};
      await a.press('Escape');await check('find '+mode,fields);
      if(mode==='all'){
        await save('changed',(d)=>{
          assert.equal(d.getTextRange(0,0,0,first.length),first.replace('업무','사업'));
          assert.equal(d.getTextInCell(0,5,0,1,0,0,5),'주요 사업');
          const shape=JSON.parse(d.getCharPropertiesAt(0,0,6));assert(shape.bold);assert.equal(shape.fontSize,2000);
        });
        await b.page.bringToFront();await b.click(other,0);await b.insert('팀');
        const peerEdit={[other]:'팀'+seed[other]};
        await check('peer write',{...fields,...peerEdit});
        await undo('undo batch preserves peer',{...seed,...peerEdit});
        await a.press('Control+y');await check('redo batch preserves peer',{...fields,...peerEdit});
        await undo('restore batch',{...seed,...peerEdit});
        await b.page.bringToFront();await b.press('Control+z');await check('peer undo',seed);
        await p.bringToFront();
      }else await undo('undo '+mode);
    }
  }else if(name.startsWith('input')){
    await a.click(key,0);await a.press('Tab');await check('tab',{[key]:'\t'+text});
    await b.page.bringToFront();await b.click(key,1);await b.insert('갑');
    await check('peer typing after a tab',{[key]:'\t갑'+text});
    await save('tabs',(d,bytes)=>{
      assert.equal(d.getTextRange(0,0,0,2),'\t갑');
      assert.equal(inspectFile(bytes).seed[key],'\t갑'+text);
    });
    await b.page.bringToFront();await b.press('Control+z');await check('peer undo',{[key]:'\t'+text});
    await undo('remove tab');
    await a.click(key,0);
    for(const k of ['Shift+End','Shift+ArrowRight','Shift+ArrowRight'])await a.press(k);
    const sel=(await a.state()).selection;assert.equal(sel.kind,'text');assert.equal(sel.focus.para,1);
    const cdp=await a.context.newCDPSession(p);
    await cdp.send('Input.imeSetComposition',{text:'ㅎ',selectionStart:1,selectionEnd:1});
    await cdp.send('Input.imeSetComposition',{text:'',selectionStart:0,selectionEnd:0});
    await sync('cancel composition',seed,seq);
    await a.click(key,0);
    for(const k of ['Shift+End','Shift+ArrowRight','Shift+ArrowRight'])await a.press(k);
    for(const t of ['ㅎ','하','한']){
      await cdp.send('Input.imeSetComposition',{text:t,selectionStart:1,selectionEnd:1});
      assert.equal(room.head,seq);assert.equal((await b.state()).texts[key],text);
    }
    await cdp.send('Input.insertText',{text:'한'});
    await check('IME spanning paragraphs',{[key]:'한'+text.slice(first.length+2)});
    await undo('undo the entire composition');
    await a.click(key,0);await a.press('Enter');await check('blank',{[key]:'\n'+text});
    await a.press('ArrowUp');await a.press('Home');await a.press('/');
    await p.locator('[data-slash-command="literal-0"]').click({timeout:3200});
    await check('slash preset',{[key]:'□ \n'+text});
    await a.insert('일정');await check('type in preset',{[key]:'□ 일정\n'+text});
    await save('preset',(d)=>{
      assert.equal(d.getTextRange(0,0,0,4),'□ 일정');
      assert(JSON.parse(d.getCharPropertiesAt(0,0,2)).bold);
    });
  }else if(name.startsWith('edges')){
    await a.click(key,0);await a.press('End');await a.press('Control+Enter');
    await check('explicit break');
    await save('split',d=>assert.equal(d.pageCount(),2));
    await a.press('Backspace');await check('remove explicit break');
    await save('joined',d=>assert.equal(d.pageCount(),1));
    await undo('restore explicit break',{});
    await undo('restore body');
    await a.click(key,0);await a.press('Control+a');await a.insert('다시 작성');
    await check('replace whole section including table');
    await save('replaced',d=>{
      assert.equal(d.getParagraphCount(0),1);assert.equal(d.getTextRange(0,0,0,d.getParagraphLength(0,0)),'다시 작성');
      assert.equal(tableCells(d).length,0);
    });
    await undo('undo whole replacement');
    await a.click(key,0);await a.press('Control+a');await a.press('Delete');
    await check('delete whole section including table');
    await save('empty',d=>{assert.equal(d.getParagraphCount(0),1);assert.equal(d.getParagraphLength(0,0),0)});
    await undo('undo whole section');
    await save('restored',d=>{assert.equal(d.getParagraphCount(0),7);assert.equal(d.getTextInCell(0,5,0,1,0,0,5),seed[cell])});
  }else if(name.startsWith('guard')){
    await a.click(key,0);await a.press('Control+a');await a.press('Delete');
    await until(async()=>!!(await a.info()).err,'protected table warning',3200);
    const warning=(await a.info()).err;
    assert.equal(room.head,0);await sync('whole delete rejected',seed);
    assert.equal((await a.state()).undo,0);step('protected document intact',{warning});
    await a.click(key,0);await a.press('Control+a');await a.insert('대체');
    await until(async()=>!!(await a.info()).err,'protected replacement warning',3200);
    await sync('whole replacement rejected',seed);assert.equal(room.head,0);
    assert.equal((await a.state()).undo,0);
    await b.page.bringToFront();await b.click(other,0);await b.insert('확인');
    await check('peer still edits',{[other]:'확인'+seed[other]});
    await save('protected',d=>{
      assert(JSON.parse(d.getCellProperties(0,5,0,0)).cellProtect);
      assert.equal(d.getTextInCell(0,5,0,0,0,0,5),'담당 부서');
    });
  }else if(name.startsWith('merged')){
    await a.click('c0_5_0_4',0);
    for(const k of ['F5','F5','ArrowDown','ArrowDown','m'])await a.press(k);
    await check('select and merge three rows');await a.press('Escape');
    for(const together of [false,true]){
      await p.locator('#table-menu > summary').click();
      await p.locator('[data-studio-command="table:cell-props"]:visible').click({timeout:3200});
      const box=p.locator('#format[open]'),btn=box.locator('[data-cell-align="2"]');
      const to=await btn.getAttribute('aria-pressed')==='true'?0:2;
      await box.locator('[data-cell-align="'+to+'"]').click();
      if(together)await box.locator('[data-table-pagination="inline"]').check();
      await box.locator('button[type=submit]').click();await delay(240);
      if(await box.count())throw Error('merged dialog open '+(await box.innerText()).slice(0,290)+' '+(await a.info()).err);
      await check('merged alignment '+together);
      const verify=(d,applied)=>{
        assert.equal(JSON.parse(d.getTableProperties(0,5,0)).treatAsChar,together&&applied);
        assert.equal(JSON.parse(d.getCellProperties(0,5,0,4)).verticalAlign===to,applied);
      };
      await save('merged-'+together,d=>verify(d,true));
      await undo('undo alignment '+together,{});
      await save('reset-'+together,d=>verify(d,false));
    }
    await undo('undo merge');
  }else if(name.startsWith('combo')){
    await a.click(other,0);
    await p.locator('#table-menu > summary').click();
    await p.locator('[data-studio-command="table:cell-props"]:visible').click({timeout:3200});
    const box=p.locator('#format[open]');
    const inline=box.locator('[data-table-pagination="inline"]');
    assert(!await inline.isChecked());await inline.check();
    const btn=box.locator('[data-cell-align="2"]');
    const to=(await btn.getAttribute('aria-pressed'))==='true'?0:2;
    await box.locator('[data-cell-align="'+to+'"]').click();
    await box.locator('button[type=submit]').click();await delay(250);
    if(await box.count())throw Error('dialog open '+(await box.innerText()).slice(-210)+' '+(await a.info()).err);
    await check('cell style and table placement',seed);
    await save('both',d=>{
      assert(JSON.parse(d.getTableProperties(0,5,0)).treatAsChar);
      assert.equal(JSON.parse(d.getCellProperties(0,5,0,7)).verticalAlign,to);
    });
    await undo('one undo for both changes');
    await save('unchanged',d=>{
      assert(!JSON.parse(d.getTableProperties(0,5,0)).treatAsChar);
      assert.notEqual(JSON.parse(d.getCellProperties(0,5,0,7)).verticalAlign,to);
    });
  }else if(name.startsWith('drop')){
    const file=resolve(folder,'drag.png');
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOQDOoGAAF+APeonsVQAAAAAElFTkSuQmCC','base64');
    writeFileSync(file,png);
    await a.click(key,0);
    const cdp=await a.context.newCDPSession(p),r=await position(p,tail,2);
    const data={items:[],files:[file],dragOperationsMask:1};
    for(const type of ['dragEnter','dragOver','drop'])
      await cdp.send('Input.dispatchDragEvent',{type,x:r.x+.4,y:r.y+r.h*.55,data});
    await until(async()=>room.head>0||!!(await a.info()).err,'drop result');
    assert(!(await a.info()).err,(await a.info()).err);
    await check('file drag at last paragraph');
    await save('inserted',(d,bytes)=>{
      const images=JSON.parse(d.getObjects()).filter(o=>o.kind==='picture');
      assert.equal(images.length,1);assert.equal(images[0].para,6);
    });
    if(name.startsWith('dropdel')){
      const beside=async()=>{
        await a.press('Escape');await a.press('Control+End');await a.press('Home');
        for(let i=0;i<3;i++)await a.press('ArrowRight');
        const {focus}= (await a.state()).selection;assert.equal(focus.para,6);assert.equal(focus.offset,3);
      };
      await beside();
      await a.insert('후속');
      await until(async()=>room.head>seq||!!(await a.info()).err,'adjacent insertion',3500);
      assert(!(await a.info()).err,(await a.info()).err);
      await check('type after picture');
      await save('textAndPicture',d=>{
        assert.equal(d.getTextRange(0,6,0,d.getParagraphLength(0,6)),seed[tail].slice(0,2)+'후속'+seed[tail].slice(2));
        assert.equal(JSON.parse(d.getObjects()).filter(o=>o.kind==='picture').length,1);
      });
      await undo('restore text only',{});
      await beside();
      await a.press('Backspace');
      const dialog=p.locator('#inline-picture-delete[open]');
      await dialog.locator('button[type=submit]').click({timeout:3200});
      await check('confirm picture removal');
      await save('deleted',d=>{
        assert(!JSON.parse(d.getObjects()).some(o=>o.kind==='picture'));
        assert.equal(d.getTextRange(0,6,0,d.getParagraphLength(0,6)),seed[tail]);
      });
      await undo('restore picture',{});
      await save('returned',d=>assert.equal(JSON.parse(d.getObjects()).filter(o=>o.kind==='picture').length,1));
    }
    await undo('undo file drop',seed);
    await save('removed',d=>assert(!JSON.parse(d.getObjects()).some(o=>o.kind==='picture')));
  }else if(name.startsWith('create')){
    for(const where of ['inside','before']){
      await a.click(other,0);
      if(where==='inside'){
        await a.press('F5');
        assert.equal((await a.state()).selection.kind,'cells');
      }else{
        await p.locator('.object-grip[data-object-kind="표"]').last().click({timeout:3200});
        assert.equal((await a.state()).selection.kind,'table');
      }
      await a.press('Alt+n');await a.press('t');
      const box=p.locator('#table-insert-dialog[open]');
      await box.waitFor({timeout:3200});await box.locator('button[type=submit]').click({timeout:3200});
      await delay(240);
      if(await box.count())throw Error('dialog open '+(await box.innerText()).slice(-187)+' '+(await a.info()).err);
      await check('insert table '+where);
      await save(where,d=>{
        const rows=tableCells(d);assert.equal(rows.length,19);
        const inside=rows.filter(({p})=>p.ancestors?.length);
        assert.equal(inside.length,where==='inside'?4:0);
        if(where==='inside')assert(inside.every(({p})=>p.ancestors[0].cellIndex===7));
        else assert(rows[0].p.para<rows.at(-1).p.para);
        const outer=rows.filter(({p})=>!p.ancestors?.length).at(-8).p;assert.equal(d.getTextInCell(0,outer.para,outer.control,7,inside.length?1:0,0,5),seed[other]);
      });
      await undo('undo table '+where);
    }
  }else if(name.startsWith('fit')){
    const dialog=p.locator('#page-fit-dialog[open]');
    const preview=async()=>{
      await p.bringToFront();await a.click(key,0);
      await p.locator('#page-menu > summary').click();await p.locator('[data-studio-command="page:fit"]:visible').click();
      await dialog.locator('[data-apply]:enabled').waitFor({timeout:7500});
      const body=await dialog.locator('output').innerText();
      assert.match(body,/157%/);step('review 160 to 157');
    };
    await preview();await dialog.locator('[data-cancel]').click();
    await sync('preview cancelled',seed);assert.equal(room.head,0);
    await preview();await dialog.locator('[data-apply]').click();
    if(await dialog.count())throw Error('fit rejected '+await dialog.locator('output').innerText());
    await check('fit all',seed);
    const examine=(d,n,spacing)=>{
      assert.equal(d.pageCount(),n);assert.equal(d.getParagraphCount(0),21);
      for(let i=0;i<21;i++)assert.equal(JSON.parse(d.getParaPropertiesAt(0,i)).lineSpacing,spacing);
    };
    await save('fitted',d=>examine(d,1,157));
    await undo('undo fit');
    await save('unfitted',d=>examine(d,2,160));
    await a.press('Control+y');await check('redo fit',seed);
    await save('fittedAgain',d=>examine(d,1,157));
  }else if(name.startsWith('outer')||name.startsWith('adjacent')){
    await a.click(other,0);await a.press('F5');await a.press('Alt+n');await a.press('t');
    const box=p.locator('#table-insert-dialog[open]');
    await box.waitFor({timeout:3200});await box.locator('button[type=submit]').click();
    await check('insert inside original cell');
    const matching=v=>Object.keys(room.texts).find(k=>room.texts[k]===v);
    const host=matching(seed[other]),child=Object.keys(room.texts).find(k=>k.endsWith('~0'));
    assert(host&&child);
    if(name.startsWith('adjacent')){
      const dialog=p.locator('#inline-picture-delete[open]');
      const last=Object.keys(room.texts).find(k=>k.endsWith('~3'));assert(last);
      for(const [k,arrow,del] of [[child,'ArrowLeft','Delete'],[last,'ArrowRight','Backspace']]){
        await a.click(k,0);await a.press(arrow);
        assert.equal((await a.state()).selection.afterCellTable,del==='Delete'?undefined:0);
        await a.press(del);await dialog.locator('button[type=button]').click({timeout:3200});
        await sync('cancel '+del,{[host]:seed[other]},seq);assert.equal(room.head,seq);
        await a.press(del);await dialog.locator('button[type=submit]').click({timeout:3200});
        await check('confirm '+del);
        await save('removed'+del,d=>{
          assert.equal(tableCells(d).length,15);
          assert.equal(d.getTextInCell(0,5,0,7,1,0,5),seed[other]);
        });
        await undo('undo '+del,{[host]:seed[other]});
        await save('restored'+del,d=>assert.equal(tableCells(d).length,19));
      }
      return;
    }
    // A fragment created by the preceding operation has no original file
    // key. Reload a guest with a durable, unacknowledged write to it.
    await b.page.bringToFront();await b.click(host,0);
    room.pause();
    await b.insert('검');
    await until(()=>room.pending===1,'pause pending outer write',12000);
    await b.page.reload({waitUntil:'domcontentloaded'});
    await until(()=>room.pending===2,'resume pending outer write',18000);
    assert.equal((await b.state()).restored,1);room.flush();
    await check('resume only once',{[host]:'검'+seed[other]});
    await b.press('Control+z');await check('undo recovered write',{[host]:seed[other]});
    await p.bringToFront();await a.click(host,0);await b.click(child,0);
    await Promise.all([a.insert('외부'),b.insert('내부')]);
    seq++;
    await check('outer and inner typing',{[host]:'외부장비 점검',[child]:'내부'});
    await undo('outer author undo retains inner edit',{[host]:seed[other],[child]:'내부'});
    await a.press('Control+y');await check('redo outer',{[host]:'외부장비 점검',[child]:'내부'});
    await a.click(host,2);await a.press('Enter');
    await check('split ordinary paragraph following object');
    const after=matching('외부\n장비 점검');assert(after);
    await save('outerEdited',(d,bytes)=>{
      assert.equal(tableCells(d).length,19);
      const reopened=inspectFile(bytes);
      assert(Object.values(reopened.seed).includes('내부'));
      assert.equal(reopened.seed.c0_5_0_7_p1,'외부\n장비 점검');
      assert.equal(d.getTextInCell(0,5,0,7,1,0,2),'외부');
      assert.equal(d.getTextInCell(0,5,0,7,2,0,5),'장비 점검');
    });
    await a.click(after,3);await a.press('Backspace');
    await check('join plain paragraphs following object');
    await save('outerJoined',(d,bytes)=>{
      assert.equal(tableCells(d).length,19);
      const reopened=inspectFile(bytes);
      assert(Object.values(reopened.seed).includes('내부'));
      assert.equal(reopened.seed.c0_5_0_7_p1,'외부장비 점검');
    });
  }else throw Error('unknown case');
  assert.equal(room.refused.length,0);
});
