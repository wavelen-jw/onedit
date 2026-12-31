// node tests/embed-workspace-browser.mjs <candidate runtime> [previous runtime]
import {chromium} from 'playwright';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
const [candidate,previous]=process.argv.slice(2);
const browser=await chromium.launch({channel:'chrome'});
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.wasm':'application/wasm','.json':'application/json'};
async function checkArrowPicker(frame){
 const dialog=frame.locator('#remaining-character-map');
 await frame.locator('#insert-menu > summary').click();
 await frame.locator('#insert-menu [data-studio-command="insert:symbols"]:visible').click();
 const categories=dialog.getByLabel('문자 분류');
 const grid=dialog.locator('.unicode-grid [data-character]');
 const all=Array.from({length:112},(_,i)=>String.fromCodePoint(0x2190+i)).join('');
 for(const [label,expected] of [['화살표',all],['자주 쓰는 화살표','←↑→↓↔↕↖↗↘↙⇒⇐⇔⇧➜'],['Unicode · 화살표 영역',all]]){
   await categories.selectOption({label});
   assert.equal(await categories.evaluate(el=>el.selectedOptions[0].text),label);
   assert.equal(await grid.evaluateAll(cells=>cells.map(c=>c.textContent).join('')),expected);
   assert.equal(await grid.evaluateAll(cells=>cells.map(c=>c.dataset.character).join('')),expected);
 }
 await categories.selectOption({label:'화살표'});
 await frame.page().keyboard.press('ArrowRight');
 assert.equal(await dialog.locator('.unicode-grid :focus').getAttribute('data-character'),'↑');
 await frame.page().keyboard.press('Escape');
 await dialog.waitFor({state:'hidden'});
}
async function check(runtime,path,marker,legacy=false,standalone=false){
 const page=await browser.newPage({viewport:{width:910,height:709}});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.hostname==='parent.test')return route.fulfill({contentType:'text/html',body:'<iframe style="position:fixed;inset:0;width:100%;height:100%;border:none" src="https://editor.test'+path+'"></iframe>'});
   if(url.hostname!=='editor.test')return route.abort();
   const name=url.pathname.slice(url.pathname.startsWith(path)?path.length:1)||'index.html';
   if(name.includes('..'))return route.abort();
   let body;
   try{body=await readFile(resolve(runtime,name))}catch{return route.fulfill({status:404})}
   if(marker&&name==='index.html')body=body.toString().replace('<head>','<head><meta name="onedit-embed-chrome" content="modern-v1">');
   return route.fulfill({body,contentType:types[extname(name)]||'application/octet-stream'});
 });
 await page.goto(standalone?'https://editor.test/':'https://parent.test/');
 const f=standalone?page.mainFrame():page.frames()[1];
 await f.waitForFunction(()=>!document.documentElement.hasAttribute('data-workspace-startup')||document.documentElement.dataset.workspaceStartup==='failed',null,{timeout:18000});
 const state=await f.evaluate(()=>({
   modern:!!document.querySelector('.workspace-modern #workspace-document-identity'),
   guide:document.body.innerText.includes('시험 문서를 사용하세요'),
   openDisabled:document.querySelector('#open').disabled,
   toolbar:!!document.querySelector('#toolbar').getClientRects().length,
   page:!!document.querySelector('#pages .page'),
   status:document.querySelector('#status').textContent
 }));
 console.log({path,marker,legacy,standalone,state,errors});
 assert.deepEqual(errors,[]);
 assert.equal(state.modern,!legacy);assert.equal(state.guide,legacy);assert.equal(state.toolbar,legacy);
 assert.equal(state.openDisabled,!standalone);assert(state.page);
 if(!legacy){
   assert(await f.locator('#main-menu').isVisible());
   const {version}=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));
   const {app}=JSON.parse(await readFile(resolve(runtime,'asset-manifest.json'),'utf8'));
   assert.equal(await f.locator('#status-build-version').count(),0);
   assert.equal(await f.locator('#reporting-open,#reporting-control,#reporting-status').count(),0);
   const product=await f.locator('#product-info .product-build').textContent();
   assert(product.includes('온편집 버전 '+version));
   assert(product.includes('이 탭의 빌드 '+app.slice(0,12)));
   assert.equal(await f.locator('aside#selection-properties').isVisible(),false);
   if(!standalone)assert(await f.locator('#save-as').isDisabled());
   if(marker || standalone) for(const width of [320,390,1180]){
     await page.setViewportSize({width,height:780});
     await f.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true)))));
     assert.equal(await f.getByRole('button',{name:'문제 제보'}).count(),0);
     assert(await f.locator('#status-zoom').isVisible());
     if(width!==320)await checkArrowPicker(f);
     const tabs=await f.locator('#main-menu > details > summary').evaluateAll(items=>items.map(el=>{
       const r=el.getBoundingClientRect();
       return {x:r.left,y:r.top,right:r.right,hit:el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))};
     }).filter(r=>r.right>r.x));
     assert(tabs.length>1 && tabs.every(r=>r.hit && r.y===tabs[0].y && r.right<=width));
     assert(tabs.slice(1).every((r,i)=>r.x-tabs[i].right>=4));
   }
 }
 await page.close();
}
try{
 if(previous)await check(previous,'/',false,true);
 await check(candidate,'/',false);
 await check(candidate,'/custom/',false);
 await check(candidate,'/ai/editor/',true);
 await check(candidate,'/',false,false,true);
}finally{await browser.close()}
