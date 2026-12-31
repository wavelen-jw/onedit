// node tests/product-notices-browser.mjs <built runtime> [screenshot directory]
import {chromium} from 'playwright';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
import {noticeInputs} from '../scripts/build-inputs.mjs';
const [runtime,output]=process.argv.slice(2);
const {version}=JSON.parse(await readFile('package.json'));
const {app}=JSON.parse(await readFile(resolve(runtime,'asset-manifest.json')));
const types={'.html':'text/html;charset=utf-8','.js':'text/javascript','.css':'text/css','.wasm':'application/wasm','.json':'application/json'};
const browser=await chromium.launch({channel:'chrome',chromiumSandbox:true});
try{
 for(const mode of ['standalone','embed'])for(const width of [1363,390]){
  const page=await browser.newPage({viewport:{width,height:810}});
  page.setDefaultTimeout(6000);
  const errors=[],external=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.host==='host.test')return route.fulfill({contentType:'text/html',body:'<iframe sandbox="allow-scripts allow-same-origin" style="position:fixed;inset:0;width:100%;height:100%;border:0" src="https://editor.test/ai/editor/"></iframe>'});
   if(url.host!=='editor.test'){external.push(url.host);return route.abort()}
   const name=url.pathname.replace(/^\/(ai\/editor\/)?/,'')||'index.html';
   if(name.includes('..')||name.startsWith('/')||name.endsWith('asset-manifest.json'))return route.abort();
   let body;
   try{body=await readFile(resolve(runtime,name))}catch{return route.fulfill({status:404})}
   if(mode==='embed'&&name==='index.html')body=body.toString().replace('<head>','<head><meta name="onedit-embed-chrome" content="modern-v1">');
   return route.fulfill({body,contentType:types[extname(name)]||'application/octet-stream'});
  });
  await page.goto(mode==='embed'?'https://host.test/':'https://editor.test/');
  const f=mode==='embed'?page.frames()[1]:page.mainFrame();
  await f.waitForSelector('#pages .page',{timeout:18000});
  await f.locator('#file-menu > summary').click();
  await f.getByRole('menuitem',{name:'제품 정보'}).click();
  const d=f.locator('#product-info');
  await d.waitFor();
  assert((await d.innerText()).includes('온편집 버전 '+version));
  assert((await d.innerText()).includes(app.slice(0,12)));
  assert.doesNotMatch(await d.textContent(),/wavelen-jw|Onedit Source Available License|온편집 이용허락서|갈피 이용허락/);
  const info=await d.innerText();
  assert.match(info,/Edward Kim 님과 RHWP 기여자 여러분께 감사드립니다/);
  assert.match(info,/RHWP [0-9.]+\s*MIT/);
  assert.match(info,/Marked [0-9.]+\s*MIT/);
  assert.match(info,/한컴 별도 조건/);
  if(output)await page.screenshot({path:resolve(output,mode+'-'+width+'.png')});
  assert.equal(await d.locator('section a').count(),0);
  const seen=[];
  for(const summary of await d.locator('section summary').all()){
   await summary.click();
   for(const pre of await summary.locator('..').locator('pre').all()){
    assert(await pre.isVisible());
    const file=await pre.getAttribute('data-notice');
    seen.push(file);
    let expected=await readFile(file,'utf8');
    if(file.endsWith('.json'))expected=JSON.parse(expected).map(d=>d.name+' '+d.version+' · '+d.declaredLicense).join('\n');
    assert.equal(await pre.textContent(),expected);
    if(file==='licenses/CORE-MIT.txt'&&output)await page.screenshot({path:resolve(output,mode+'-rhwp-'+width+'.png')});
   }
   assert(await d.locator('.product-content').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   assert(await d.locator('button').last().evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
   await summary.click();
  }
  assert.deepEqual(seen.sort(),[...noticeInputs].sort());
  await page.keyboard.press('Escape');
  await d.waitFor({state:'hidden'});
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('PASS',browser.version(),version,app.slice(0,12),mode,width,seen.length);
  await page.close();
 }
}finally{await browser.close()}
