// node tests/collection-open-browser.mjs <built runtime>
import {chromium} from 'playwright';
import {resolve} from 'node:path';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

const root=resolve(process.argv[2]);
const browser=await chromium.launch({channel:'chrome',chromiumSandbox:true});
const errors=[], downloads=[];
try {
  const page=await browser.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  page.on('download',d=>downloads.push(d.suggestedFilename()));
  await page.route('**/*',async r=>{
    const url=new URL(r.request().url());
    if(url.origin!=='https://editor.test') return r.abort();
    const file=resolve(root,url.pathname.slice(1)||'index.html');
    if(!file.startsWith(root+'/'))return r.abort();
    return r.fulfill({path:file}).catch(()=>r.abort());
  });
  await page.goto('https://editor.test/');
  await page.locator('.page').first().waitFor();
  const choose=async files=>{
    await page.locator('#file-menu > summary').click();
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),
      page.getByRole('menuitem',{name:'파일 합치기…'}).click()]);
    assert(picker.isMultiple());
    await picker.setFiles(files);
  };
  const buffer=await readFile('sdk/fixtures/table.hwpx');
  const first={name:'갑.hwpx',mimeType:'application/hwp+zip',buffer};
  const second={...first,name:'을.hwpx'};
  await choose([first,second]);
  await page.waitForFunction(()=>document.title.includes('취합본.hwpx')&&document.querySelectorAll('.page').length===2);
  assert.match(await page.locator('body').innerText(),/저장 필요/);
  await page.locator('#input').focus();
  await page.keyboard.type('ConfirmEdit');
  await page.waitForFunction(()=>document.querySelector('#pages').textContent.replace(/\s/g,'').includes('ConfirmEdit'));
  await choose([first,{...second,buffer:buffer.slice(0,20)}]);
  await page.locator('#error').filter({hasText:'을.hwpx'}).waitFor();
  await choose([first,second]);
  await page.locator('[data-transition-choice=cancel]').click();
  assert.match((await page.locator('#pages').textContent()).replace(/\s/g,''),/ConfirmEdit/);
  assert.deepEqual(downloads,[]);
  assert.deepEqual(errors,[]);
  console.log('PASS automatic open, dirty, editable, named refusal, cancel preserves edits, no download');
}finally{await browser.close()}
