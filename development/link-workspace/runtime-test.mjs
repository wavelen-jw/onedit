// Run inside the assembled development workspace, without any user document.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {EventEmitter} from 'node:events';
import {copyFileSync,writeFileSync,readFileSync,mkdtempSync,mkdirSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {configureLedger,History} from './room-history.mjs';
import {runtime,pin,manifest,createRuntimeFiles,sendBytes} from './workspace-assets.mjs';
import {fileDigest} from './workspace-integrity.mjs';

const wasm=Object.keys(manifest.files).find(k=>manifest.files[k]===pin.wasm);
function temporary(t){
 const root=mkdtempSync(join(tmpdir(),'onedit-static-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));return root;
}
class Socket extends EventEmitter {
 hash=createHash('sha256');size=0;ended=false;
 writeHead(code,headers){this.code=code;this.headers=headers;this.headersSent=true}
 write(part){
  assert(part.length<=65536);this.size+=part.length;this.hash.update(part);
  return !this.slow;
 }
 end(){this.ended=true}
 destroy(){this.destroyed=true;this.emit('close')}
}
async function ask(files,key,method='GET'){
 const socket=new Socket();
 await files.serveStatic({method,url:'/'+key},socket,'https://localhost');
 return socket;
}
test('HTML disallows edge injection without changing the asset or CSP policy',async()=>{
 const files=createRuntimeFiles();
 for(const key of ['', 'index.html']){
  const page=await ask(files,key);
  assert.equal(page.code,200);
  assert.equal(page.headers['Cache-Control'],'no-store, no-transform');
  assert.doesNotMatch(page.headers['Content-Security-Policy'],/cloudflareinsights/);
 }
 const manifest=await ask(files,'asset-manifest.json');
 assert.equal(manifest.headers['Cache-Control'],'no-store');
 files.clear();
});
test('link pages allow only the local editor, WASM and the configured socket',async()=>{
 const files=createRuntimeFiles();
 for(const path of ['', 'index.html']){
  const page=await ask(files,path);
  const policy=page.headers['Content-Security-Policy'].split(';').map(item=>item.trim());
  for(const directive of [
   "default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'",
   "font-src 'self' data:", "img-src 'self' data: blob:", "connect-src 'self' wss://localhost",
   "frame-ancestors 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'self'",
  ])assert(policy.includes(directive),directive);
 }
 files.clear();
});

test('workspace pages, absent assets and denied requests share privacy defaults',async t=>{
 const {startWorkspace}=await import('./workspace-server.mjs');
 const server=await startWorkspace(temporary(t),{workers:1});
 try{
  for(const [method,path,status] of [['GET','/',200],['GET','/missing.html',404],['POST','/',403]]){
   const res=await fetch(server.origin+path,{method});
   await res.arrayBuffer();
   assert.equal(res.status,status);
   assert.match(res.headers.get('cache-control'),/^no-store(?:, no-transform)?$/);
   assert.equal(res.headers.get('referrer-policy'),'no-referrer');
   assert.equal(res.headers.get('x-content-type-options'),'nosniff');
   assert.equal(res.headers.get('cross-origin-resource-policy'),'same-origin');
   assert.equal(res.headers.get('permissions-policy'),'camera=(), microphone=(), geolocation=()');
   if(status===200)assert(res.headers.get('content-security-policy').includes(
    "connect-src 'self' "+server.origin.replace(/^http/,'ws')+";"));
  }
  assert.equal(server.active,0);
 }finally{await server.close()}
});

test('one verified read and one compilation for concurrent requests, clear on retirement',async()=>{
 const files=createRuntimeFiles();
 assert.equal(files.stats().hasCore,false);
 const [group,a,b]=await Promise.all([
   Promise.all(Array.from({length:6},()=>ask(files,wasm))),files.core(),files.core()]);
 assert.equal(a.module,b.module);assert(a.module instanceof WebAssembly.Module);
 for(const client of group){
  assert.equal(client.code,200);assert(client.ended);
  assert.equal(client.hash.digest('hex'),pin.wasm);
  assert.equal(client.size,client.headers['Content-Length']);
  assert.equal(client.headers['Cache-Control'],'no-store');
 }
 assert.equal(files.stats().reads,1);assert.equal(files.stats().compileCount,1);
 assert.equal(files.stats().bytes,group[0].size);assert(files.stats().bytes<=files.stats().limit);
 files.clear();assert.equal(files.stats().bytes,0);assert(!files.stats().hasCore);
});
test('a mismatched binding blocks compilation and an intact binding can be retried',async t=>{
 const dir=temporary(t),core=join(dir,'app/development/core');
 mkdirSync(core,{recursive:true});
 for(const name of ['workspace-assets.mjs','workspace-integrity.mjs'])
   copyFileSync(new URL('./'+name,import.meta.url),join(dir,name));
 const file=join(core,'rhwp_bg.wasm');
 writeFileSync(file,'corrupted');
 const {createRuntimeFiles:isolated}=await import(pathToFileURL(join(dir,'workspace-assets.mjs')).href);
 const files=isolated();
 await assert.rejects(files.core(),/CORE_WASM/);
 assert.equal(files.stats().hasCore,false);
 assert.equal(files.stats().compileCount,0);
 copyFileSync(join(runtime,wasm),file);
 assert.equal((await files.core()).sha,pin.wasm);
 assert.equal(files.stats().compileCount,1);
});
test('no reads for private files, traversal, invalid URL, or non-GET operations',async()=>{
 const files=createRuntimeFiles();
 for(const key of ['private.json','shared/document','shared/save','assets/%2e%2e%2fprivate.json','%zz','public/x.hwpx','runtime-files.json']){
  assert.equal((await ask(files,key)).code,404);
 }
 assert.equal((await ask(files,wasm,'POST')).code,403);assert.equal(files.stats().reads,0);
 const pending=ask(files,wasm);files.clear();
 assert.equal((await pending).code,200);assert.equal(files.stats().bytes,0);
});
test('slow socket pauses on drain and does not retain a cancelled send',()=>{
 const bytes=Buffer.alloc(2*65536+91,33);
 for(const cancel of [false,true]){
  const socket=new Socket();socket.slow=true;sendBytes(socket,bytes);
  assert(!socket.ended);assert.equal(socket.size,65536);
  if(cancel){
   socket.destroy();assert.equal(socket.listenerCount('drain'),0);
   socket.emit('drain');assert.equal(socket.size,65536);continue;
  }
  socket.emit('drain');assert.equal(socket.size,131072);
  socket.emit('drain');assert.equal(socket.size,bytes.length);
  socket.emit('drain');assert(socket.ended);assert.equal(socket.listenerCount('close'),0);
  assert.equal(socket.hash.digest('hex'),createHash('sha256').update(bytes).digest('hex'));
 }
});
test('corrupt runtime bytes never reach the cache, a subsequent intact read succeeds',t=>{
 const dir=temporary(t),copy=join(dir,'rt');mkdirSync(copy);
 writeFileSync(join(dir,'runtime.path'),'rt');
 for(const k of ['asset-manifest.json','runtime-files.json'])copyFileSync(join(runtime,k),join(copy,k));
 const original=join(runtime,'index.html');
 const hash=JSON.parse(readFileSync(join(runtime,'runtime-files.json')))['index.html'];
 assert.equal(fileDigest(original,Buffer.alloc(4096)),hash);
 writeFileSync(join(copy,'index.html'),'corrupted');
 execFileSync(process.execPath,['--input-type=module','-e',`
   import {createRuntimeFiles} from ${JSON.stringify(new URL('./workspace-assets.mjs',import.meta.url).href)};
   import {copyFileSync} from 'node:fs';import {EventEmitter} from 'node:events';
   import assert from 'node:assert/strict';
   const files=createRuntimeFiles(),res=Object.assign(new EventEmitter(),{
     writeHead(code){this.code=code},end(){},write(){return true}});
   const read=()=>files.serveStatic({method:'GET',url:'/'},res,'https://localhost');
   await read();assert.equal(res.code,404);assert.equal(files.stats().files,0);assert.equal(files.stats().reading,0);
   copyFileSync(process.argv[1],'rt/index.html');await read();assert.equal(res.code,200);
 `,resolve(original)],{cwd:dir,env:{...process.env,ONEDIT_BASELINE:'0'}});
});
test('a reused journal keeps full sync, every version and a valid restart chain',t=>{
 const dbpath=join(temporary(t),'changes.db');
 const db=new DatabaseSync(dbpath);
 try{
  configureLedger(db);assert.equal(db.prepare('PRAGMA synchronous').get().synchronous,2);
  assert.equal(db.prepare('PRAGMA wal_autocheckpoint').get().wal_autocheckpoint,64);
  const h=new History(db,'fixture',/^A$/);
  const ino=statSync(dbpath+'-wal').ino;
  for(let i=1;i<=256;i++)h.append({actor:'A',id:'A.'+i,type:'write',target:'b0_1',text:'가',cut:[]});
  assert.equal(statSync(dbpath+'-wal').ino,ino);
  assert.equal(h.head,256);assert.equal(h.page(257).items.length,25);
 }finally{db.close()}
 const after=new DatabaseSync(dbpath);
 try{
  configureLedger(after);
  const h=new History(after,'fixture',/^A$/);
  assert.equal(h.head,256);assert.deepEqual(h.actions(256).map(a=>a.id),Array.from({length:256},(_,i)=>'A.'+(i+1)));
 }finally{after.close()}
});

test('a static-only visit releases the cache without starting a worker',async t=>{
 const {startWorkspace}=await import('./workspace-server.mjs');
 const server=await startWorkspace(temporary(t),{idleMs:250});
 try{
  const res=await fetch(server.origin+'/'+wasm);assert.equal(res.status,200);
  assert.equal(createHash('sha256').update(new Uint8Array(await res.arrayBuffer())).digest('hex'),pin.wasm);
  assert.equal(server.active,0);assert.equal(server.runtimeStats().compileCount,0);
  for(let i=0;i<40&&server.runtimeStats().bytes;i++)await new Promise(r=>setTimeout(r,25));
  assert.equal(server.runtimeStats().bytes,0);
 }finally{await server.close()}
});

test('pooled WAL coalesces checkpoints but still syncs every durable batch',async t=>{
 const {workspaceLedger}=await import('./workspace-ledger.mjs');
 const root=temporary(t),home=join(root,'rooms');
 mkdirSync(home);
 for(const create of [true,false]){
  const db=workspaceLedger(home,'pooled-ledger',create);
  try{
   assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode,'wal');
   assert.equal(db.prepare('PRAGMA synchronous').get().synchronous,2);
   assert.equal(db.prepare('PRAGMA wal_autocheckpoint').get().wal_autocheckpoint,256);
  }finally{db.close()}
 }
});
test('worker-only compilation releases the source buffer, later HTTP readers still get the pinned module',async()=>{
 const files=createRuntimeFiles();
 const first=await files.core();
 assert.equal(files.stats().bytes,0);
 assert.equal(files.stats().files,0);
 assert.equal(files.stats().reads,1);
 const sent=await ask(files,wasm);
 assert.equal(sent.hash.digest('hex'),pin.wasm);
 assert.equal(files.stats().bytes,sent.size);
 assert.equal((await files.core()).module,first.module);
 files.clear();
 const pending=files.core();
 await ask(files,wasm);await pending;
 assert.equal(files.stats().bytes,sent.size);
 files.clear();
});
