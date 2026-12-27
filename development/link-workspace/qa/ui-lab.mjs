// Browser harness. No internal command invocation. Inputs are physical hit tests,
// Playwright keys, user-facing file inputs and browser events. Inspection is read only.
import assert from 'node:assert/strict';
import {writeFileSync,existsSync} from 'node:fs';
import {join,basename,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {selection,sha,keys as positions,file,seed} from './fixture.mjs';
import {pin,startRoom} from './room.mjs';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('./app/node_modules/playwright-core');
export const startChrome=(headless=true)=>chromium.launch({...(process.env.ONEDIT_CHROMIUM_EXECUTABLE?{executablePath:process.env.ONEDIT_CHROMIUM_EXECUTABLE}:{channel:'chrome'}),headless,chromiumSandbox:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--disable-breakpad','--no-first-run','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',...(headless?[]:['--ozone-platform=x11','--window-size=1360,920','--enable-features=UseOzonePlatform'])]});
export {delay};
export const fingerprint=d=>sha(JSON.stringify(Object.entries(d).sort()));
export async function position(page,t,i){
 return page.evaluate(async([k,offset])=>{
   const frame=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
   const viewport=document.getElementById('viewport');
   for(let run=0;run<8;run++){
      const r=liveCheck.rect(k,offset);
      const delta=r.y-(r.top+r.bottom-r.h)/2;
      if(r.y>r.top+34&&r.y+r.h<r.bottom-14&&r.x>=0&&r.x<innerWidth)return r;
      viewport.scrollBy({top:delta,left:r.x>innerWidth?r.x-innerWidth/2:0,behavior:'instant'});
      await frame();
   }
   throw Error('Offscreen '+k+' '+JSON.stringify(liveCheck.rect(k,offset)));
 },[t,i]);
}
export const paths=name=>'output/playwright/'+name;
export const record=(name,data)=>writeFileSync(name,JSON.stringify(data,null,2));
export async function until(f,cause,limit=10000){
 const start=performance.now();
 for(;;){if(await f())return;if(performance.now()-start>limit)throw Error('timeout '+cause);await delay(40)}
}
export async function tab(browser,url,folder,label,source=file,expected=pin,{context:existing,auto=false,deferJoin=false,resumeOwner=false,empty=false}={}){
 const owner=url.includes('#start=')||url.includes('#workspace='),guest=url.includes('#share=');
 const context=existing??await browser.newContext({locale:'ko-KR',viewport:{width:1280,height:880},serviceWorkers:'block',acceptDownloads:true,deviceScaleFactor:1});
 const page=await context.newPage();page.setDefaultTimeout(12500);
 const denied=[],errors=[],loaded={},requests=[];
 const monitor=await context.newCDPSession(page);
 await monitor.send('Network.enable',{maxTotalBufferSize:60000000,maxResourceBufferSize:30000000});
 const identifiers=new Map();
 monitor.on("Network.responseReceived",({requestId,response})=>{
  const p=new URL(response.url).pathname;
  if(p.endsWith('.wasm')||p.match(/-ui-[^/]+\.js$/))identifiers.set(requestId,p.endsWith('.wasm')?'wasm':'ui');
 });
 monitor.on("Network.loadingFinished",({requestId})=>{
  const key=identifiers.get(requestId);
  if(key)requests.push(monitor.send("Network.getResponseBody",{requestId}).then(({body,base64Encoded})=>{
   loaded[key]=sha(Buffer.from(body,base64Encoded?'base64':'utf8'))
  }).catch(e=>errors.push(e.message)))
 });
 const origin=new URL(url).origin;
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',ev=>{if(ev.type()==='error')errors.push(ev.text().slice(0,200))});
 page.on('dialog',async dialog=>{if(dialog.type()==='beforeunload')return dialog.accept();errors.push('Dialog '+dialog.type()+' '+dialog.message().slice(0,160));await dialog.dismiss()});
 await page.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.origin===origin&&u.pathname==='/api/feature-usage')return r.fulfill({status:204});
   if(u.origin===origin||u.protocol==='blob:'||u.protocol==='data:')return r.continue();
   denied.push(u.hostname);return r.abort()
 });
 page.on('response',res=>{
   const path=new URL(res.url()).pathname;
   if(res.status()===400)res.text().then(t=>console.log('HTTP400',t.slice(0,60))).catch(()=>{});if(res.status()>=400)errors.push('HTTP '+res.status()+' '+path);

 });
 await page.addInitScript(()=>{
  window.actualInputs=[];
  // A persistent profile may load the integrity-checked WASM bytes from the asset cache.
  // Observe the actual ArrayBuffer compiled on both network and cache paths.
  const compile=WebAssembly.compile;
  WebAssembly.compile=function(bytes,...args){
   window.compiledSha=crypto.subtle.digest('SHA-256',bytes).then(arr=>Array.from(new Uint8Array(arr),b=>b.toString(16).padStart(2,'0')).join(''));
   return compile.call(this,bytes,...args);
  };
  for(const k of ['pointerdown','keydown','keyup','compositionstart','compositionupdate','compositionend','paste','blur','focus','beforeinput','input','click'])window.addEventListener(k,e=>{
    if(!['pointerdown','click'].includes(k)&&e.target.id!=='input')return;
    if(window.actualInputs.length<1600)window.actualInputs.push({type:e.type,at:performance.now(),stamp:e.timeStamp,repeat:e.repeat,id:e.target.id,data:e.data,key:e.key,code:e.code,inputType:e.inputType,ctrl:e.ctrlKey,keyCode:e.keyCode,composing:e.isComposing,trusted:e.isTrusted});
  },true);
  window.keyTrips=[];
  document.addEventListener('keydown',e=>{if(!e.ctrlKey)return;
   setTimeout(()=>keyTrips.push({code:e.code,ctrl:e.ctrlKey,prevented:e.defaultPrevented,active:document.activeElement?.id,
    disabled:document.getElementById('undo')?.disabled,err:document.getElementById('error')?.textContent?.slice(0,170),
    notice:window.studioNext?.files().notice,modals:document.querySelectorAll('dialog[open]').length}),50)},true);
 });
 const state=()=>page.evaluate(()=>window.liveCheck?.state());
 const info=()=>page.evaluate(()=>({file:window.studioNext?.files(),err:document.querySelector('#error:not([hidden])')?.textContent,
    tag:document.activeElement?.id,lab:document.getElementById('co-bar')?.innerText,dialog:document.querySelector('dialog[open]')?.textContent.slice(0,50),
    selection:window.studioNext?.inspect().selection}));
 const shot=async(name)=>{await page.screenshot({path:join(folder,name+'-'+label+'.png'),animations:'disabled'})};
 const capture=async(name)=>{
   const log={label,loaded,denied,errors};
   try{log.info=await info();log.state=await state();log.inputs=await page.evaluate(()=>window.actualInputs);log.trips=await page.evaluate(()=>window.keyTrips);if(name==='error')await shot(name)}catch(err){log.failure=err.message}
   record(join(folder,name+'-'+label+'.json'),log);
 };
 try{
   await page.goto(url,{waitUntil:'domcontentloaded',timeout:24000});
   await page.waitForFunction(()=>window.studioNext&&document.querySelector('#pages .page')&&!document.documentElement.dataset.workspaceStartup,undefined,{timeout:32000});
   if(!empty&&!guest&&!auto&&!resumeOwner){
     await page.locator('#open').setInputFiles(source);
     await page.waitForFunction(name=>studioNext.files().filename===name&&!studioNext.files().busy,basename(source),{timeout:Number(process.env.QA_OPEN_MS??22000)});
   }
   await page.evaluate(()=>document.fonts.ready.then(()=>true));await delay(70);
   const compiled=await page.evaluate(()=>window.compiledSha);
   assert.equal(compiled,expected.wasm);
   if(existing&&!loaded.wasm){loaded.wasm=compiled;loaded.compiledAfterCache=true}
   await until(async()=>loaded.ui&&loaded.wasm,'matching CDP responses',12000);
   await Promise.all(requests);assert.equal(loaded.ui,expected.ui);assert.equal(loaded.wasm,expected.wasm);await monitor.detach();
   if(!deferJoin&&(url.includes('#lab=')||guest||owner||auto)){
    if(resumeOwner)await page.locator('#co-enter').click();
    else if(!auto){
     await page.locator('#co-join').click();
     if(owner){
       await page.locator('#co-start button[value=back]').click();
       assert(await page.locator('#co-copy').isHidden());
       await page.locator('#co-join').click();
       await page.locator('#co-confirm').click();
     }
    }
    await page.waitForFunction(()=>liveCheck.state().active||liveCheck.state().error||!document.querySelector('#co-help').hidden,undefined,{timeout:46000});
    const st=await state();assert.equal(st.error,'');assert.equal(st.actor,label);assert(st.active);
   }
 }catch(e){await capture('error');console.error('OPEN',label,errors,(await info().catch(()=>({}))));throw e}
 const click=async(target,offset)=>{
   const r=await position(page,target,offset);
   await page.mouse.click(r.x+.4,r.y+r.h*.55);
   const s=await state(),want=r.logical??positions[target];const got=s.selection?.focus;
   if(s.selection.kind!=='caret'||got.kind!==want.kind||got.sec!==want.sec||got.para!==want.para||got.control!==want.control||got.cell!==want.cell||got.cellPara!==want.cellPara||got.offset!==(r.logical?.offset??offset)){
     throw Error('Wrong hit '+JSON.stringify({label,target,offset,r,got:s.selection,info:await info()}))
   }
 };
 const range=async(target,x,y)=>{
   await click(target,x);
   if(x!==y){await page.keyboard.down('Shift');
    for(let i=0;i<Math.abs(y-x);i++)await page.keyboard.press(x>y?'ArrowLeft':'ArrowRight');
    await page.keyboard.up('Shift');
    const sel=(await state()).selection;
    assert.equal(sel.kind,'text');assert.equal(sel.anchor.offset,(await position(page,target,x)).logical.offset);assert.equal(sel.focus.offset,(await position(page,target,y)).logical.offset)}
 };
 const press=key=>page.keyboard.press(key);
 const insert=text=>page.keyboard.insertText(text);
 const observe=()=>page.evaluate(()=>studioNext.inspect());
 const download=async name=>{
   const pull=page.waitForEvent('download',{timeout:Math.max(25000,Number(process.env.QA_OPEN_MS||0))});
   await press('Control+s');
   const result=await pull;
   const path=resolve(folder,name+'-'+label+'.hwpx');
   await result.saveAs(path);assert.equal(await result.failure(),null);
   return path;
 };
 const copyLink=async()=>{
   await page.bringToFront();
   await context.grantPermissions(['clipboard-read','clipboard-write'],{origin});
   await page.locator('#co-copy').click();
   await page.locator('#co-link span').getByText('복사했습니다.',{exact:true}).or(page.locator('#co-link span:text-is("복사했습니다.")')).first().waitFor();
   const value=await page.evaluate(()=>navigator.clipboard.readText());
   assert.equal(value,await page.locator('#co-link input').inputValue());assert(new URL(value).origin===origin&&/^#share=[a-f0-9]{36}$/.test(new URL(value).hash));
   await page.locator('#co-hide').click();return value;
 };
 return {page,context,label,errors,denied,loaded,state,click,range,observe,press,insert,shot,capture,info,download,copyLink};
}
export async function lab(name,n,fn,{native=false,separate=false,linkMs=0,useLink=true}={}){
 const folder=paths(name);if(existsSync(folder))throw Error('Use new run label: '+name);
 const room=await startRoom(folder,n,{linkMs,source:useLink?undefined:selection}),clients=[],browsers=[],steps=[];
 const started=performance.now();
 const report={name,n,native,separate,linkMs,pin:{...pin,fixture:selection.fileSha},steps,status:'RUNNING'};
 function step(label,data={}){steps.push({label,elapsed:Math.round(performance.now()-started),...data});console.log(name,label,JSON.stringify(data).slice(0,230))}
 async function sync(where,want={},min=0){
   let states=[];
   try{await until(async()=>{
     states=await Promise.all(clients.map(x=>x.state()));
     for(const st of states)if(st.error)throw Error('client '+st.actor+' '+st.error);
     return room.head>=min&&states.every(x=>!x.review&&x.active&&x.seq===room.head&&!x.pending&&!x.waiting&&!x.ime&&!x.busy);
   },where,n>=7?45000:25000)}catch(e){console.error('sync',{where,head:room.head,refused:room.refused,seen:states.map(x=>[x.actor,x.seq,x.ime,x.waiting,x.pending,x.error])});throw e}
   const actual=room.texts;
   for(const st of states)assert.equal(fingerprint(st.texts),fingerprint(actual),where+' '+st.actor);
   for(const [k,w] of Object.entries(want))assert.equal(actual[k],w,where+':'+k);
   const view=await Promise.all(clients.map(c=>c.observe()));
   for(const doc of view)assert.equal(sha(JSON.stringify(doc.semantic)),sha(JSON.stringify(view[0].semantic)),'semantic '+where);
   step(where,{seq:room.head,textSha:fingerprint(actual),history:states.map(st=>[st.undo,st.redo])});
   return states;
 }
 try{
   const browser=await startChrome(!native);browsers.push(browser);
   if(separate)for(let i=1;i<n;i++)browsers.push(await startChrome(true));
   report.browser=browsers.map(b=>b.version());
   if(useLink){
     const a=await tab(browser,room.ownerUrl,folder,'A');clients.push(a);
     const shared=await a.copyLink();assert.equal(shared===room.link,true,'Clipboard address mismatch');
     assert.equal(room.fileSha,selection.fileSha);
     step('owner-upload-and-link-copy',{source:room.fileSha});
     for(let i=1;i<n;i++)clients.push(await tab(browsers[i]||browser,shared,folder,String.fromCharCode(65+i)));
     step('link-guests',{count:n-1,guestFilesSelected:0});
   }else for(let i=0;i<n;i+=3){
     const group=await Promise.all(room.urls.slice(i,i+3).map((url,j)=>tab(browsers[i+j]||browser,url,folder,String.fromCharCode(65+i+j))));
     clients.push(...group);
   }
   await until(()=>room.online===n,'join');
   await sync('join',seed);
   await fn({folder,room,clients,step,sync,browser});
   for(const c of clients){await c.capture('last');assert.deepEqual(c.errors,[]);assert.deepEqual(c.denied,[])}
   report.status='PASS';
 }catch(e){
   report.status='FAIL';report.failure=String(e.stack||e).slice(0,3200);
   await Promise.allSettled(clients.map(x=>x.capture('error')));throw e;
 }finally{
   report.head=room.head;report.ms=Math.round(performance.now()-started);
   record(join(folder,'result.json'),report);
   await room.close();
   await Promise.allSettled(clients.map(c=>c.context.close()));
   await Promise.allSettled(browsers.map(b=>b.close()));
 }
}
