// Run in an assembled server with two local, checked release roots. No public service.
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFileSync,mkdtempSync,cpSync,appendFileSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,extname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
const load=path=>import(pathToFileURL(resolve(path)).href);
const {startWorkspace}=await load('workspace-server.mjs');
const {releases}=await load('workspace-releases.mjs');
const {sha}=await load('workspace-integrity.mjs');
const {startChrome}=await load('ui-lab.mjs');
const dir=mkdtempSync(join(tmpdir(),'onedit-two-releases-'));
const [before,after,legacy,newOwner]=process.argv.slice(2);
const here=process.cwd();
const opts={workers:1,browserLibraries:true};
async function origin(root){
  const pins=readFileSync(join(root,'stage/PINS.json'));
  const {webFiles,app,ui,wasm}=JSON.parse(pins);
  const fault={offline:false,wrong:false};
  const h=createServer((req,res)=>{
    const name=decodeURIComponent(req.url.slice(1))||'index.html';
    if(fault.offline||!Object.hasOwn(webFiles,name)){res.writeHead(503).end();return}
    const type={'.js':'text/javascript','.wasm':'application/wasm','.css':'text/css','.json':'application/json','.html':'text/html'};
    res.setHeader('Content-Type',type[extname(name)]||'application/octet-stream');
    res.end(fault.wrong&&name===wasm.path?'bad':readFileSync(join(root,'stage/web',name)));
  });
  h.listen(0,'127.0.0.1');await once(h,'listening');
  const spec={root,pins:sha(pins),port:h.address().port};
  if(legacy)spec.legacySha=sha(readFileSync(join(root,'server/storage-release.mjs')));
  return {spec,fault,app,ui,close(){h.close();h.closeAllConnections()}};
}
const old=await origin(before),next=await origin(after);
const browser=await startChrome();
let w,r,closures=0;
const watch=p=>p.on('websocket',socket=>socket.on('close',()=>closures++));
async function launch(url,app){
  const p=await browser.newPage({viewport:{width:1640,height:980}});
  p.setDefaultTimeout(18000);
  p.on('dialog',d=>d.accept());
  await p.addInitScript(()=>{
    const o=new MutationObserver(()=>{
      if(!document.head)return;
      o.disconnect();
      const m=document.createElement('meta');m.name='onedit-browser-workspace';document.head.append(m);
    });
    o.observe(document,{childList:true,subtree:true});
  });
  watch(p);
  await p.goto(url);
  await p.waitForFunction(()=>window.studioNext&&document.querySelector('#pages .page')&&!document.documentElement.dataset.workspaceStartup);
  assert.equal(await p.locator('meta[name=onedit-report-build]').getAttribute('data-product'),app);
  return p;
}
const click=(p,id)=>p.locator('#co-'+id).click();
async function insert(p,text){
  await p.bringToFront();await p.locator('#input').focus();await p.keyboard.press('Control+Home');await p.keyboard.insertText(text);
}
const has=(p,text)=>p.waitForFunction(t=>studioNext.inspect().semantic.body[0].text.includes(t),text);
const live=p=>p.waitForFunction(()=>document.querySelector('#co-bar')?.dataset.mode==='live'&&document.querySelector('#co-status').textContent!=='일반 편집');
const back=async p=>{await p.bringToFront();await p.reload();await live(p)};
try{
  if(legacy){
    process.chdir(legacy);
    const prior=await load('workspace-server.mjs');
    w=await prior.startWorkspace(dir,opts);
  }else w=await startWorkspace(dir,opts);
  const a=await launch(w.origin+'/',old.app);
  await insert(a,'첫입력');await has(a,'첫입력');
  await click(a,'join');await click(a,'confirm');await live(a);await click(a,'copy');
  const url=await a.locator('#co-link input').inputValue();
  const b=await launch(url,old.app);await click(b,'join');await live(b);
  await insert(b,'이전동료');await has(a,'이전동료');
  await w.close();w=undefined;
  process.chdir(here);
  const initial=sha(readFileSync(join(dir,'private.json')));
  if(legacy)await assert.rejects(startWorkspace(dir,{...opts,resume:true}),/same checked build/);
  if(legacy)await assert.rejects(releases(dir,{...old.spec,legacySha:'0'.repeat(64)}),/STORAGE_RECEIPT/);
  r=await releases(dir,old.spec,{probation:450});
  assert(!r.acceptsApp(next.app)&&!r.acceptsApp('0'.repeat(64)));
  await assert.rejects(startWorkspace(dir,{...opts,resume:true,browserLibraries:false,release:r}),/RELEASE_SCOPE/);
  w=await startWorkspace(dir,{...opts,resume:true,release:r});
  await back(a);await back(b);await has(a,'이전동료');await has(b,'첫입력');
  console.log('PASS legacy resume, scope, storage identity');
  const initialCloses=closures;
  await assert.rejects(r.promote({...next.spec,pins:'0'.repeat(64)}),/RELEASE_PINS/);
  const changed=join(dir,'different');
  mkdirSync(join(changed,'stage'),{recursive:true});
  cpSync(join(after,'stage/PINS.json'),join(changed,'stage/PINS.json'));
  cpSync(join(after,'server/runtime'),join(changed,'server/runtime'),{recursive:true});
  appendFileSync(join(changed,'server/runtime/src/live-model.js'),'\nexport const changed = true;\n');
  await assert.rejects(r.promote({...next.spec,root:changed}),/INCOMPATIBLE_PROTOCOL/);
  console.log('PASS changed live-model denied');
  next.fault.wrong=true;
  await assert.rejects(r.promote(next.spec),/WEB_HASH/);
  next.fault.wrong=false;
  assert.equal(r.active,old.app);
  assert(!r.acceptsApp(next.app));
  console.log('PASS broken pins and corrupt WASM refused before promotion');
  const switching=r.promote(next.spec);
  await insert(a,'전환중');await has(b,'전환중');await switching;
  assert.equal(r.active,next.app);
  const c=await launch(url,next.app);await click(c,'join');await live(c);await has(c,'전환중');
  await insert(c,'새버전');await has(a,'새버전');await has(b,'새버전');
  assert.equal(w.runtimeStats().connections,3);
  console.log('PASS mixed Chrome clients, promoted without reconnect');
  next.fault.offline=true;
  const entry=await fetch(w.origin+'/');
  assert.equal(entry.status,200);assert((await entry.text()).includes(old.app));
  for(let i=0;i<500&&r.active!==old.app;i++)await wait(10);
  const late=await fetch(w.origin+'/'+next.ui.path);
  assert.equal(sha(new Uint8Array(await late.arrayBuffer())),next.ui.sha256);
  assert.equal((await fetch(w.origin+'/private.json')).status,404);
  assert.equal(r.active,old.app);
  await insert(b,'복구후');await has(c,'복구후');await has(a,'복구후');
  assert.equal(closures,initialCloses);
  const expected=await a.evaluate(()=>studioNext.inspect().semantic.body[0].text);
  for(const t of ['첫입력','이전동료','전환중','새버전','복구후'])assert(expected.includes(t));
  console.log('PASS outage rollback, no socket closed and all edits present');
  next.fault.offline=false;
  const failing=assert.rejects(r.promote(next.spec));
  for(let i=0;i<400&&r.active!==next.app;i++)await wait(10);
  assert.equal(r.active,next.app);next.fault.offline=true;
  await failing;assert.equal(r.active,old.app);
  await w.close();w=undefined;r.close();
  next.fault.offline=false;
  r=await releases(dir,old.spec);
  assert.equal(r.active,old.app);
  w=await startWorkspace(dir,{...opts,resume:true,release:r});
  await back(a);await back(c);await has(c,expected);await has(a,expected);
  assert.equal(sha(readFileSync(join(dir,'private.json'))),initial);
  console.log('PASS failed probation, durable rollback and replay');
  if(newOwner){
    await r.promote(next.spec);
    await w.close();w=undefined;r.close();
    process.chdir(newOwner);
    const upgraded=await load('workspace-server.mjs');
    const modern=await load('workspace-releases.mjs');
    const {legacySha,...clean}=next.spec;
    r=await modern.releases(dir,clean);
    w=await upgraded.startWorkspace(dir,{...opts,resume:true,release:r});
    await back(a);await back(b);
    await has(a,expected);await has(b,expected);
    await insert(b,'새서버');await has(a,'새서버');
    assert.equal(sha(readFileSync(join(dir,'private.json'))),initial);
    console.log('PASS new owner restart, no manual storage alias, all edits replayed');
  }
}finally{
  await browser.close();r?.close();if(w)await w.close();old.close();next.close();
}
