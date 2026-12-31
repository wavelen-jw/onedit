// A single gateway serves published runtime files. No document, link,
// authentication response, or shared download enters the static cache.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {open,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {setImmediate as yieldIO} from 'node:timers/promises';
import {join,extname} from 'node:path';
import {sha,wasmSha} from './workspace-integrity.mjs';

// Standalone link kits do not depend on the personal editor server.
// Apply to the whole request, including early exits and release fallback.
export function setWorkspaceDefaults(res){
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
}

function workspacePolicy(origin){
  // The server supplies its configured origin. The host header is not a policy source.
  const socket=origin.replace(/^http/,'ws');
  return "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; "+
    "img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' "+socket+
    "; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
}

export const runtime=process.env.ONEDIT_BASELINE==='1'?'app/baseline':readFileSync('runtime.path','utf8').trim();
const inventory=JSON.parse(readFileSync(join(runtime,'runtime-files.json'),'utf8'));
const manifestBytes=readFileSync(join(runtime,'asset-manifest.json'));
assert.equal(sha(manifestBytes),inventory['asset-manifest.json'],'RUNTIME_MANIFEST');
export const manifest=JSON.parse(manifestBytes);
const ui=Object.keys(manifest.files).filter(f=>f.includes('-ui-')&&f.endsWith('.js'));
assert.equal(ui.length,1,'RUNTIME_UI');
const wasmKey='assets/'+wasmSha+'-rhwp_bg.wasm';
assert.equal(manifest.files[wasmKey],wasmSha,'RUNTIME_WASM');
for(const [key,digest] of Object.entries(manifest.files))
  assert.equal(inventory[key],digest,'RUNTIME_FILE');
export const pin=Object.freeze({app:manifest.app,ui:manifest.files[ui[0]],wasm:wasmSha});
const mime={'.js':'text/javascript','.wasm':'application/wasm','.css':'text/css','.json':'application/json',
  '.html':'text/html','.woff2':'font/woff2','.woff':'font/woff','.png':'image/png','.svg':'image/svg+xml',
  '.ttf':'font/ttf','.otf':'font/otf'};
const blockSize=64*1024;
const cacheLimit=48*1024*1024;

// Verify the second, independent copy without reading the entire binding
// synchronously on the listener. Never publish a module before BOTH hashes
// match. One bounded scratch allocation is shared across all reads here.
async function verifyBinding(){
  const fd=await open(new URL('./app/development/core/rhwp_bg.wasm',import.meta.url),'r');
  try{
    const scratch=Buffer.allocUnsafe(4*blockSize),hash=createHash('sha256');
    for(;;){
      const {bytesRead}=await fd.read(scratch,0,scratch.length,null);
      if(!bytesRead)break;
      hash.update(scratch.subarray(0,bytesRead));
    }
    assert.equal(hash.digest('hex'),wasmSha,'CORE_WASM');
  }finally{await fd.close()}
}

// Let pending HTTP and socket events progress during validation. Keep a
// single backing buffer for concurrent static readers and compilation.
async function runtimeDigest(data){
  const stride=1024*1024;
  if(data.length<=stride)return sha(data);
  const hash=createHash('sha256');
  for(let pos=0;pos<data.length;pos+=stride){
    if(pos)await yieldIO();
    hash.update(data.subarray(pos,pos+stride));
  }
  return hash.digest('hex');
}

// The view passed to write() shares the original bytes; a slow TLS socket only
// queues up to the next backpressure signal. No copy per recipient.
export function sendBytes(res,data){
  let offset=0;
  const cancel=()=>res.off('drain',send);
  function send(){
    while(!res.destroyed&&offset<data.length){
      const next=Math.min(offset+blockSize,data.length);
      const part=data.subarray(offset,next);
      offset=next;
      if(!res.write(part)){res.once('drain',send);return}
    }
    res.off('close',cancel);
    if(!res.destroyed)res.end();
  }
  res.once('close',cancel);
  send();
}

export function createRuntimeFiles(){
  const cache=new Map(),reading=new Map();
  let size=0,compiled,compileCount=0,reads=0,readBytes=0;
  const read=async key=>{
    const hash=inventory[key];
    const data=await readFile(join(runtime,key));
    reads++;readBytes+=data.length;
    assert.equal(await runtimeDigest(data),hash,'RUNTIME_HASH');
    return data;
  };
  function asset(key,retain=true){
    // Only exact inventory entries are eligible. Check before filesystem I/O.
    if(!/^(?:index\.html|asset-manifest\.json|(?:assets|public)\/[\w.\/ -]+)$/.test(key)
        ||key.includes('..')||!Object.hasOwn(inventory,key))throw Error('UNKNOWN_ASSET');
    if(cache.has(key))return cache.get(key);
    // Compiling the worker module needs one verified read, not a second
    // permanent copy of its bytes. Only an actual HTTP reader requests
    // retention, including an HTTP request joining an in-flight compile.
    const current=reading.get(key);
    if(current){
      if(retain)current.retain=true;
      return current.promise;
    }
    const pending={retain};
    pending.promise=read(key).then(data=>{
      if(pending.retain&&reading.get(key)===pending&&data.length>blockSize&&size+data.length<=cacheLimit){
        cache.set(key,data);
        size+=data.length;
      }
      return data;
    }).finally(()=>{if(reading.get(key)===pending)reading.delete(key)});
    reading.set(key,pending);
    return pending.promise;
  }
  async function serveStatic(request,response,origin){
    const fail=code=>{if(!response.destroyed){response.writeHead(code);response.end()}};
    if(request.method!=='GET')return fail(403);
    try{
      const path=decodeURIComponent(new URL(request.url,origin).pathname);
      const key=path==='/'?'index.html':path.substring(1);
      const data=await asset(key);
      if(response.destroyed)return;
      response.writeHead(200,{'Content-Length':data.length,'Cache-Control':key.endsWith('.html')?'no-store, no-transform':'no-store',
        'Content-Type':mime[extname(key)]||'application/octet-stream','Referrer-Policy':'no-referrer',
        'Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff',
        'Content-Security-Policy':workspacePolicy(origin)});
      sendBytes(response,data);
    }catch{if(response.headersSent)response.destroy();else fail(404)}
  }
  function core(){
    if(!compiled){
      // The server binding and browser asset must both match the pinned
      // build. Only code is shared. Workers create independent instances.
      const pending=(async()=>{
        const [bytes]=await Promise.all([asset(wasmKey,false),verifyBinding()]);
        const module=await WebAssembly.compile(bytes);
        compileCount++;
        return {module,sha:wasmSha};
      })();
      compiled=pending;
      pending.catch(()=>{if(compiled===pending)compiled=undefined});
    }
    return compiled;
  }
  return {serveStatic,core,
    stats:()=>({files:cache.size,bytes:size,limit:cacheLimit,reading:reading.size,reads,readBytes,compileCount,hasCore:!!compiled}),
    clear({keepCore=false}={}){cache.clear();reading.clear();size=0;if(!keepCore)compiled=undefined}
  };
}
