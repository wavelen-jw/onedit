// Direct-editor releases only. The ledger, pooled workers and WebSockets stay
// on one owner. Only a local operator can nominate a checked web package.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile,readdir,open,rename} from 'node:fs/promises';
import {resolve,join,isAbsolute,dirname,relative} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {pin,runtime,manifest,sendBytes} from './workspace-assets.mjs';
import {sha} from './workspace-integrity.mjs';
import {format} from './workspace-ledger.mjs';

const hex=/^[a-f0-9]{64}$/;
const safe=key=>/^[a-zA-Z0-9_. /-]+$/.test(key)&&key.split('/').every(s=>s&&s!=='.'&&s!=='..');
const json=async path=>JSON.parse(await readFile(path,'utf8'));

// Bind the checked pair to the actual editing/replication code and binding,
// not just the product version. Bundler filenames contain the app revision.
export async function protocol(root){
  const entries=(await readdir(join(root,'src'))).filter(f=>/^live-.*\.js$/.test(f)).sort();
  for(const key of ['live-bridge.js','live-model.js','live-edit.js','live-replay.js'])
    assert(entries.includes(key),'MISSING_PROTOCOL');
  const h=createHash('sha256').update(format);
  const ids=new Map(),queue=[];
  function index(key){
    assert(safe(key)&&/^(src|assets|development)\//.test(key),'PROTOCOL_IMPORT');
    if(!ids.has(key)){ids.set(key,queue.length);queue.push(key)}
    return ids.get(key);
  }
  for(const f of entries)index('src/'+f);
  const manifest=await json(join(root,'asset-manifest.json'));
  // Include the actual transitive code under the generated filenames.
  // Preserve each import edge and every other byte, including constants.
  for(const key of queue){
    const text=await readFile(join(root,key),'utf8');
    if(key.startsWith('assets/'))assert.equal(sha(text),manifest.files[key],'PROTOCOL_ASSET');
    const normalized=text.replace(/((?:from\s*|import\s*\(?\s*)['"])(\.{1,2}\/[^'"]+\.js)(['"])/g,
      (_,start,name,end)=>start+'@'+index(relative(root,resolve(root,dirname(key),name)))+end);
    h.update(key.startsWith('assets/')?'bundle':key).update(sha(normalized));
  }
  return h.update(sha(await readFile(join(root,'development/core/rhwp.js')))).digest('hex');
}

async function checked(spec,expected){
  assert(isAbsolute(spec.root)&&Number.isInteger(spec.port)&&spec.port>1023&&spec.port<=65535,'RELEASE_ADDRESS');
  spec={root:spec.root,port:spec.port,pins:spec.pins,legacySha:spec.legacySha};
  const bytes=await readFile(join(spec.root,'stage/PINS.json'));
  assert(hex.test(spec.pins)&&sha(bytes)===spec.pins,'RELEASE_PINS');
  const {app,manifest,ui,wasm,webFiles}=JSON.parse(bytes);
  assert(hex.test(app)&&hex.test(ui.sha256)&&wasm.sha256===pin.wasm,'RELEASE_CORE');
  const rt=join(spec.root,'server/runtime');
  const raw=await readFile(join(rt,'asset-manifest.json'));
  assert(sha(raw)===manifest&&webFiles['asset-manifest.json']===manifest,'RELEASE_MANIFEST');
  const m=JSON.parse(raw);
  assert(m.app===app&&m.files[ui.path]===ui.sha256&&m.files[wasm.path]===pin.wasm,'RELEASE_PAIR');
  for(const [key,sum] of Object.entries(m.files))
    assert(safe(key)&&hex.test(sum)&&sum===webFiles[key],'RELEASE_FILE');
  const entry=await readFile(join(rt,'index.html'),'utf8');
  assert(sha(entry)===webFiles['index.html']&&entry.includes('data-product="'+app+'"')&&entry.includes(ui.path),'RELEASE_INDEX');
  assert.equal(await protocol(rt),expected,'INCOMPATIBLE_PROTOCOL');
  return {spec,app,webFiles,ui:ui.path,wasm:wasm.path,files:m.files,
    identity:{app,ui:ui.sha256,wasm:pin.wasm},origin:'http://127.0.0.1:'+spec.port};
}

// Read, never execute, the original 2.0.x deployment's dual-pin receipt.
// Its SHA is supplied independently by the local supervisor, never a client.
async function legacyIdentity(base){
  if(!base.spec.legacySha)return base.identity;
  const text=await readFile(join(base.spec.root,'server/storage-release.mjs'),'utf8');
  assert.equal(sha(text),base.spec.legacySha,'STORAGE_RECEIPT');
  const old=JSON.parse(text.match(/^export const pin=Object.freeze\((\{.*\})\);$/m)?.[1]??'null');
  const current=JSON.parse(text.match(/^assert.deepEqual\(runtime,(\{.*\})\);$/m)?.[1]??'null');
  assert.deepEqual(current,base.identity,'STORAGE_RELEASE');
  assert(hex.test(old?.app)&&hex.test(old.ui)&&old.wasm===pin.wasm,'STORAGE_CORE');
  return {app:old.app,ui:old.ui,wasm:old.wasm};
}

async function probe(target,full=false){
  const keys=full?['index.html','asset-manifest.json',...Object.keys(target.files)]:['index.html','asset-manifest.json'];
  const signal=AbortSignal.timeout(full?30000:3500);
  for(const key of keys){
    const r=await fetch(target.origin+'/'+(key==='index.html'?'':key),{signal,redirect:'error'});
    assert(r.status===200,'NOT_READY');
    const hash=createHash('sha256');
    for await(const chunk of r.body)hash.update(chunk);
    assert.equal(hash.digest('hex'),target.webFiles[key],'WEB_HASH '+key);
  }
}

async function persist(file,value){
  const tmp=file+'.'+randomUUID()+'.next';
  const out=await open(tmp,'wx',0o600);
  try{await out.writeFile(JSON.stringify(value)+'\n');await out.sync()}finally{await out.close()}
  await rename(tmp,file);
  const parent=await open(dirname(file),'r');
  try{await parent.sync()}finally{await parent.close()}
}

// The old origin is retained until the next promotion. Its immutable assets
// remain accessible even to tabs that loaded just before a switch or rollback.
export async function releases(folder,baseline,{interval=10000,probation=5000,log=console.info}={}){
  const expected=await protocol(resolve(runtime));
  const file=join(folder,'web-release.json');
  const engine=createHash('sha256');
  for(const module of ['room','room-host','room-engine','room-history','room-access','room-delivery',
    'room-recovery','workspace-pool','workspace-commits','workspace-writer','workspace-ledger','workspace-room','source'])
    engine.update(sha(await readFile(new URL('./'+module+'.mjs',import.meta.url))));
  const ownerCode=engine.digest('hex');
  let receipt;
  try{receipt=await json(file)}catch(e){if(e.code!=='ENOENT')throw e}
  const base=await checked(baseline,expected);
  assert.deepEqual(base.identity,pin,'OWNER_RELEASE');
  // When the promoted package later becomes the owner, recover the ledger
  // lineage from the local promotion receipt. startWorkspace independently
  // checks private.json, every room and the ledger's token-bound identity.
  const promoted=receipt&&[receipt.current,receipt.previous].some(s=>s?.pins===base.spec.pins);
  const storagePin=Object.freeze(promoted&&!baseline.legacySha?receipt.storagePin:await legacyIdentity(base));
  assert(hex.test(storagePin?.app)&&hex.test(storagePin.ui)&&storagePin.wasm===pin.wasm,'STORAGE_CORE');
  let current=base,previous,trial,busy=false,timer,checking=false,closed=false;
  if(receipt){
    assert.equal(receipt.protocol,expected,'CHANGED_PROTOCOL');
    assert.equal(receipt.ownerCode,ownerCode,'CHANGED_OWNER');
    assert.deepEqual(receipt.storagePin,storagePin,'STORAGE_LINEAGE');
    current=await checked(receipt.current,expected);
    if(receipt.previous)previous=await checked(receipt.previous,expected);
  }
  const record=(a,b)=>persist(file,{protocol:expected,ownerCode,storagePin,current:a.spec,previous:b?.spec});
  async function rollback(failed){
    if(current!==failed||!previous||closed)return false;
    const good=previous;
    await probe(good,true);
    if(current!==failed||previous!==good||closed)return false;
    await record(good,failed);
    current=good;previous=failed;
    log('ROLLED_BACK',current.app);
    return true;
  }
  try{await probe(current,true)}catch(e){if(!await rollback(current))throw e}
  async function monitor(full=false){
    if(checking||busy||closed)return;
    checking=true;
    const target=current;
    try{await probe(target,full)}
    catch{try{if(!await rollback(target))log('NO_HEALTHY_FALLBACK',target.app)}
      catch{log('NO_HEALTHY_FALLBACK',target.app)}}
    finally{checking=false}
  }
  async function promote(spec){
    assert(!busy&&!checking&&!closed,'RELEASE_BUSY');
    busy=true;
    const old=current;
    try{
      const candidate=await checked(spec,expected);
      assert(candidate.app!==old.app&&candidate.spec.port!==old.spec.port,'SEPARATE_RELEASE_REQUIRED');
      await probe(candidate,true);
      await probe(old);
      if(closed)throw Error('STOPPED');
      trial=candidate;
      // No durable change during probation. A crash boots the last good pair.
      await wait(probation);
      await probe(candidate,true);
      if(closed||trial!==candidate)throw Error('NOT_READY');
      await record(candidate,old);
      previous=old;current=candidate;
      log('PROMOTED',current.app);
    }catch(e){
      if(trial)previous=trial;
      log('PROMOTION_ABORTED',old.app);
      throw e;
    }finally{trial=undefined;busy=false}
  }
  async function serve(req,res,files,origin){
    const fail=code=>{res.writeHead(code,{'Cache-Control':'no-store'});res.end()};
    if(!['GET','HEAD'].includes(req.method))return fail(405);
    if(req.headers['cf-visitor']&&origin.startsWith('https://')){
      try{
        if(JSON.parse(req.headers['cf-visitor']).scheme==='http'){
          res.writeHead(301,{Location:origin+'/'+req.url.replace(/^\/+/,''),'Cache-Control':'no-store'});res.end();return;
        }
      }catch{return fail(400)}
    }
    let key;
    try{key=decodeURIComponent(req.url.split('?')[0].slice(1))||'index.html'}catch{return fail(400)}
    if(!safe(key))return fail(404);
    const main=trial??current;
    const choices=[main,trial?current:previous].filter(t=>t&&Object.hasOwn(t.webFiles,key));
    if(!choices.length)return fail(404);
    // Large common files (notably WASM) already have a bounded, coalescing
    // verified reader. Reuse it instead of fetching a copy per participant.
    if(req.method==='GET'&&key.startsWith('assets/')&&manifest.files[key]===choices[0].webFiles[key])
      return files.serveStatic(req,res,origin);
    // Versioned assets may be read from either origin. Never substitute
    // another build's bytes under a hashed URL.
    for(const target of choices){
      if(key.startsWith('assets/')&&target.webFiles[key]!==choices[0].webFiles[key])continue;
      try{
        const url=target.origin+'/'+(key==='index.html'?'':key);
        const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(6000)});
        if(!response.ok){await response.body?.cancel();throw Error('UPSTREAM')}
        const data=new Uint8Array(await response.arrayBuffer());
        assert.equal(sha(data),target.webFiles[key],'WEB_HASH');
        const headers={'content-length':data.length};
        for(const name of ['content-type','cache-control','content-security-policy','permissions-policy',
          'referrer-policy','cross-origin-resource-policy','x-content-type-options']){
          const v=response.headers.get(name);if(v)headers[name]=v;
        }
        if(key.endsWith('.html'))headers['cache-control']='no-store, no-transform';
        if(key==='index.html')headers['set-cookie']=response.headers.getSetCookie();
        res.writeHead(200,headers);
        if(req.method==='HEAD')res.end();else sendBytes(res,data);
        return;
      }catch{
        if(res.headersSent){res.destroy();return}
        if(target===trial){previous=trial;trial=undefined}
        if(target===current&&!busy)void monitor(key.startsWith('assets/'));
      }
    }
    // A tab may still be loading a just-retired build when its origin dies.
    // Only serve exact manifest assets verified against the checked package.
    if(key.startsWith('assets/')&&choices[0].files[key]&&/\.(?:js|css|wasm)$/.test(key)){
      try{
        const bytes=await readFile(join(choices[0].spec.root,'server/runtime',key));
        assert.equal(sha(bytes),choices[0].files[key]);
        const mime=key.endsWith('.js')?'text/javascript':key.endsWith('.css')?'text/css':'application/wasm';
        res.writeHead(200,{'content-type':mime,'content-length':bytes.length,'cache-control':'no-store',
          'x-content-type-options':'nosniff','cross-origin-resource-policy':'same-origin'});
        if(req.method==='HEAD')res.end();else sendBytes(res,bytes);
        return;
      }catch{if(res.headersSent){res.destroy();return}}
    }
    fail(503);
  }
  return {owner:pin,storagePin,serve,promote,monitor,
    get active(){return (trial??current).app},
    acceptsApp:app=>typeof app==='string'&&(current.app===app||previous?.app===app||trial?.app===app),
    start(){assert(!closed&&!timer);timer=setInterval(monitor,interval);timer.unref()},
    close(){closed=true;clearInterval(timer)}};
}
