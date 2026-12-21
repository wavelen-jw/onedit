// A single origin for several workspaces. Listen locally. HTTPS may terminate
// here for tests, or on a trusted TLS proxy which preserves Host and Origin.
import http from 'node:http';
import {collect,inventory,space} from './workspace-retention.mjs';
import {createRecord as save,freshCredentials,token,readLink,ended,matches,memberIndex} from './room-access.mjs';
import {parseRoomRoute,admissionStatus,libraryScope,listedIn,libraryFull} from './workspace-routes.mjs';
import https from 'node:https';
import {workspaceLedger,format} from './workspace-ledger.mjs';
import {sha} from './workspace-integrity.mjs';
import {createPool} from './workspace-pool.mjs';
import {createSession,acceptSocket,liveSockets,ping} from './room.mjs';
import {once} from 'node:events';
import {isIP} from 'node:net';
import {availableParallelism} from 'node:os';
import {X509Certificate,createPrivateKey} from 'node:crypto';
import {readFileSync,mkdirSync,existsSync,readdirSync,lstatSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pin,createRuntimeFiles} from './workspace-assets.mjs';
import assert from 'node:assert/strict';

const idPattern=/^[0-9a-f]{36}$/;
const read=f=>JSON.parse(readFileSync(f,'utf8'));

function reply(res,status,body){
  if(res.headersSent){res.destroy();return}
  const json=typeof body!=='string';
  res.writeHead(status,{'Content-Type':json?'application/json':'text/plain;charset=utf-8',
    'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
    'Cross-Origin-Resource-Policy':'same-origin'});
  res.end(json?JSON.stringify(body):body);
}
export async function startWorkspace(folder,{port=0,publicOrigin='',browserLibraries=false,release,tls,listenHost='127.0.0.1',n=10,ttlMs=24*3600_000,
    slots,maxDocs=slots??512,workers=Math.min(4,availableParallelism(),maxDocs),roomLimit=600,cacheMiB=Math.ceil(1024/workers),
    idleMs=90_000,reserveMiB=64,pruneArchived=false,resume=false}={}){
  // 'slots' remains an optional bound on resident documents. A socket
  // no longer holds a worker or consumes a resident document slot.
  assert(Number.isInteger(workers)&&workers>=1&&workers<=8);
  assert(Number.isInteger(maxDocs)&&maxDocs>=workers&&maxDocs<=4096);
  assert(Number.isInteger(cacheMiB)&&cacheMiB>=8&&cacheMiB<=2048);
  assert(Number.isInteger(roomLimit)&&roomLimit>=1&&roomLimit<=4096);
  assert(Number.isSafeInteger(idleMs)&&idleMs>0);
  assert(Number.isSafeInteger(ttlMs)&&ttlMs>0);
  assert(Number.isInteger(n)&&n>=2&&n<=10);
  if(publicOrigin){
    const u=new URL(publicOrigin);
    assert(u.protocol==='https:'&&u.origin===publicOrigin,'HTTPS origin required');
    if(tls){
      assert((Number(u.port)||443)===port,'The HTTPS origin port must match the local TLS listener');
      const cert=new X509Certificate(tls.cert);
      const name=u.hostname.replace(/^\[|\]$/g,'');
      assert(cert.checkPrivateKey(createPrivateKey(tls.key)),'TLS key mismatch');
      assert(isIP(name)?cert.checkIP(name):cert.checkHost(name),'TLS hostname mismatch');
      assert(Date.parse(cert.validFrom)<=Date.now()&&Date.now()<Date.parse(cert.validTo),'TLS certificate expired or not yet valid');
    }
  }
  // Proxy mode is loopback only. An explicit non-loopback address must
  // terminate TLS in this process, and match a dedicated HTTPS origin.
  assert(isIP(listenHost)&&!['0.0.0.0','::'].includes(listenHost),'Choose a specific local IP');
  assert(listenHost==='127.0.0.1'||(publicOrigin&&tls),'Dedicated HTTPS required');
  assert(Number.isSafeInteger(reserveMiB)&&reserveMiB>=0&&reserveMiB<=1048576);
  assert(typeof pruneArchived==='boolean');
  const root=resolve(folder),config=join(root,'private.json'),home=join(root,'rooms');
  mkdirSync(home,{recursive:true,mode:0o700});
  for(const p of [root,home])assert(lstatSync(p).isDirectory()&&(lstatSync(p).mode&0o077)===0,'Private directory required');
  assert.equal(existsSync(config),resume,'Existing workspace requires --resume');
  // Only the dedicated direct-editor supervisor supplies a checked release.
  // A workspace record or browser message cannot declare its own compatibility.
  if(release)assert(browserLibraries&&release.owner===pin,'RELEASE_SCOPE');
  const storagePin=release?.storagePin??pin;
  const acceptsApp=release?.acceptsApp;
  const state=resume?read(config):{token:token(),format,publicOrigin,tls:!!tls,n,pin:storagePin,ttlMs};
  assert.deepEqual(state.pin,storagePin,'Use the same checked build for resume');
  assert.equal(state.publicOrigin,publicOrigin);
  assert.equal(state.tls,!!tls);
  if(resume) {
    assert.equal(state.listenHost,listenHost,'Use the original workspace address');
    port=state.port;
  } else state.listenHost=listenHost;
  assert.equal(state.format,format,'Use the original workspace storage format');
  // A public instance must never resume a single-owner or Host workspace.
  if(resume)assert.equal(!!state.browserLibraries,browserLibraries);
  if(browserLibraries)state.browserLibraries=true;
  const identity=sha(JSON.stringify([format,state.token,storagePin]));
  const files=createRuntimeFiles();
  const live=new Map(),known=new Map(),handshakes=new Map(),ws=liveSockets();
  const pool=createPool({home,identity,storagePin,reserveMiB,files,workers,maxDocs,maxBytes:cacheMiB*1024*1024,idleMs,limit:roomLimit});
  // Global bounds complement the per-room mailbox and per-socket limits.
  // Count buffers through transfer completion, including slow HTTP readers.
  const limits={upload:128<<20,download:128<<20,edits:64<<20,frames:64<<20};
  const buffers={upload:0,download:0,edits:0,frames:0};
  const reserveDownload=downloadBudget(reserve);
  function reserve(bytes,kind='upload'){
    if(buffers[kind]+bytes>limits[kind])return null;
    buffers[kind]+=bytes;
    return ()=>{buffers[kind]-=bytes};
  }
  let reclaimed=0,failures=0,storageRefusals=0;
  let stopping=false,host,origin,lastStatic=0;
  for(const id of readdirSync(home)){
    if(!idPattern.test(id)||!lstatSync(join(home,id)).isDirectory())continue;
    const path=join(home,id,'private.json');
    if(!existsSync(path))continue;
    const info=read(path);
    assert.equal(info.credentials.room,id);assert.deepEqual(info.pin,storagePin);
    known.set(id,info);
  }
  function reclaim(id,session){
    failures+=session.exportFailures;live.delete(id);pool.forget(id);void session.close();
  }
  function makeSpace(){
    if(live.size<roomLimit)return true;
    for(const [id,entry] of live)if(!entry.busy){reclaim(id,entry);return true}
    return false;
  }
  function session(id){
    if(stopping)throw Error('OFFLINE');
    let entry=live.get(id);
    if(entry)return entry;
    if(!makeSpace())throw Error('CAPACITY');
    const info=known.get(id);
    entry=createSession(join(home,id),{...info,acceptsApp,ttlMs:state.ttlMs,
      reserve,download:(bytes,actor)=>reserveDownload(id,actor,bytes),onLink:x=>{info.link=x},dispatch:job=>pool.run(id,job)});
    live.set(id,entry);
    return entry;
  }
  const ledger=workspaceLedger(home,identity,!resume);
  try{
    if(!resume)collect(ledger,home,known,false);
    const anchored=ledger.prepare('SELECT 1 FROM anchor WHERE room=?');
    const disposing=ledger.prepare('SELECT 1 FROM disposal WHERE room=?');
    for(const id of known.keys())if(!disposing.get(id)&&existsSync(join(home,id,'document.json')))
      assert(anchored.get(id),'LEDGER_ANCHOR');
  }finally{ledger.close()}
  const heartbeat=setInterval(()=>ping(ws),15000);heartbeat.unref();
  const sweep=setInterval(()=>{
    const now=Date.now();
    for(const [id,entry] of live){
      try{entry.expire()}catch{entry.reset()}
      if(entry.idle(now,idleMs))reclaim(id,entry);
    }
    pool.sweep(now);
    // A connected room can release every mutable document and worker. Retain
    // the one immutable compiled module and static assets until the last
    // authenticated participant leaves, avoiding a compile on each wakeup.
    if(pool.idle&&!live.size&&(files.stats().hasCore||lastStatic&&lastStatic+idleMs<=now)){
      files.clear();lastStatic=0;
    }
  },Math.max(25,Math.min(idleMs,15000)));
  sweep.unref();
  // Bound anonymous creation and handshake bursts independently from active edits.
  const buckets=new Map();
  function admit(req,kind,max,ms){
    const now=Date.now();
    const ip=req.headers['cf-connecting-ip'];
    const key=kind+':'+(typeof ip==='string'&&isIP(ip)?ip:req.socket.remoteAddress);
    let row=buckets.get(key);
    if(!row||row.until<=now){
      if(buckets.size>=4096){
        for(const [k,v] of buckets)if(v.until<=now)buckets.delete(k);
        if(buckets.size>=4096)return false;
      }
      row={count:0,until:now+ms};buckets.set(key,row);
    }
    return ++row.count<=max;
  }
  const same=req=>req.headers.host===host&&req.headers.origin===origin;
  async function request(req,res){
    if(stopping||req.headers.host!==host)return reply(res,403,'DENIED');
    if(release&&(req.method==='GET'||req.method==='HEAD')){
      lastStatic=Date.now();
      return release.serve(req,res,files,origin);
    }
    if(req.method==='GET'){lastStatic=Date.now();return files.serveStatic(req,res,origin)}
    if(req.method!=='POST'||!same(req))return reply(res,403,'DENIED');
    if(req.url==='/api/feature-usage')return reply(res,204,'');
    if(req.headers['x-onedit-room']!=='1')return reply(res,403,'DENIED');
    const len=Number(req.headers['content-length']||0);
    if(req.headers['transfer-encoding']||!Number.isSafeInteger(len)||len<0||len>64*1024*1024)
      return reply(res,413,'OPEN_RESOURCE_LIMIT');
    if(req.url==='/workspace/metrics'){
      if(browserLibraries)return reply(res,403,'DENIED');
      if(len||!matches(req.headers.authorization,'Bearer '+state.token))return reply(res,403,'DENIED');
      const entries=[...live.values()];
      return reply(res,200,{rooms:inventory(home,known),reclaimed,storageRefusals,
        participants:entries.reduce((n,e)=>n+e.online,0),inflight:entries.reduce((n,e)=>n+e.queued,0),
        exportFailures:failures+entries.reduce((n,e)=>n+e.exportFailures,0),
        rss:process.memoryUsage.rss(),buffers:{...buffers},pool:pool.stats()});
    }
    if(req.url==='/workspace/new'||req.url==='/workspace/rooms'){
      const scope=libraryScope(req.headers,browserLibraries,state.token);
      if(len||!scope)return reply(res,403,'DENIED');
      if(browserLibraries){
        if(!admit(req,'library',120,60000))return reply(res,429,'CAPACITY');
        if(req.url==='/workspace/new'&&(!admit(req,'new',30,60000)||libraryFull(known,scope.library)))
          return reply(res,429,'CAPACITY');
      }
      if(req.url==='/workspace/rooms'){
        const rows=[];
        for(const [id,info] of known){
          if(!listedIn(info,scope))continue;
          const d=join(home,id);
          if(!existsSync(join(d,'document.json')))continue;
          rows.push({id,owner:info.credentials.tickets[0],created:info.created,
            name:read(join(d,'document.json')).filename,closed:ended(readLink(d,info.credentials))});
        }
        return reply(res,200,rows.sort((a,b)=>b.created-a.created));
      }
      if(space(home)<reserveMiB*1048576){storageRefusals++;return reply(res,507,'LOW_STORAGE')}
      if(!makeSpace())return reply(res,503,'CAPACITY');
      const credentials=freshCredentials(state.n),id=credentials.room,dir=join(home,id);
      const created=Date.now(),info={credentials,created,...scope,expires:created+state.ttlMs,pin:storagePin};
      mkdirSync(dir,{mode:0o700});save(join(dir,'private.json'),info);
      known.set(id,info);
      return reply(res,201,{id,owner:credentials.tickets[0],...(info.hostOnly?{hostOnly:true}:{})});
    }
    const match=parseRoomRoute(req.url);
    if(!match||match.path==='live')return reply(res,404,'DENIED');
    const {id,path}=match,info=known.get(id);
    if(browserLibraries&&path==='shared/start'&&!admit(req,'upload',40,60000))return reply(res,429,'CAPACITY');
    const status=admissionStatus(path,{
      browserLibraries,auth:req.headers.authorization,info,len,session:live.get(id),
      loadLink:()=>readLink(join(home,id),info.credentials)
    });
    if(status!==200)return reply(res,status,status===410?'EXPIRED':'DENIED');
    if(browserLibraries&&path==='shared/document'&&req.headers['x-member']&&
       !admit(req,'member',120,60000))return reply(res,429,'CAPACITY');
    if(path==='shared/start'&&space(home)<reserveMiB*1048576+buffers.upload+len){
      storageRefusals++;return reply(res,507,'LOW_STORAGE');
    }
    if(!res.destroyed)await session(id).share(path,req,res);
  }
  // Pending upgrades are a separate, replaceable queue. A quiet socket
  // never displaces an authenticated peer or reserves a document worker.
  const pending=new Set();
  const maxPending=Math.min(256,Math.max(16,roomLimit*2));
  const httpd=tls?https.createServer({...tls,minVersion:'TLSv1.2'}):http.createServer();
  httpd.requestTimeout=120000;httpd.headersTimeout=10000;
  httpd.on('request',(req,res)=>request(req,res).catch(e=>reply(res,503,e.message==='CAPACITY'?'CAPACITY':'OFFLINE')));
  httpd.on('upgrade',(req,sock,head)=>{
    sock.on('error',()=>sock.destroy());
    const match=parseRoomRoute(req.url),bad=()=>sock.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    if(req.method!=='GET'||!same(req)||!match||match.path!=='live'||!known.has(match.id)||
       req.headers.upgrade?.toLowerCase()!=='websocket'||!req.headers['sec-websocket-key']||
       req.headers['sec-websocket-version']!=='13')return bad();
    if(browserLibraries&&!admit(req,'ws',300,60000))return bad();
    if(stopping||ws.clients.size-pending.size>=roomLimit*(state.n+1))return bad();
    const id=match.id,info=known.get(id);
    ws.handleUpgrade(req,sock,head,s=>{
      const line=handshakes.get(id)??new Set();
      const oldest=set=>set.values().next().value;
      if(line.size>=state.n+1)oldest(line).evict();
      if(pending.size>=maxPending)oldest(pending).evict();
      const entry={evict(){release();s.terminate()}};
      function release(){
        if(!pending.delete(entry))return;
        s.off('close',release);
        line.delete(entry);
        if(!line.size)handshakes.delete(id);
      }
      line.add(entry);pending.add(entry);handshakes.set(id,line);
      s.once('close',release);
      acceptSocket(s,(socket,msg)=>{
        // Reject guesses before creating a room, compiling Core or opening a file.
        if(!matches(msg.ticket,info.credentials.tickets[0])){
          const link=readLink(join(home,id),info.credentials);
          if(!live.get(id)?.hasGrant(msg.ticket)&&!memberIndex(info.credentials,link,msg.ticket))throw Error('DENIED');
        }
        session(id).connect(socket,msg);
        if(socket.readyState===1)release();
      },acceptsApp);
    });
  });
  try{httpd.listen(port,listenHost);await once(httpd,'listening')}
  catch(error){clearInterval(heartbeat);clearInterval(sweep);ws.close();throw error}
  // Binding the original port fences a second instance before maintenance.
  if(resume){
    try{
      const db=workspaceLedger(home,identity);
      try{reclaimed=collect(db,home,known,pruneArchived)}finally{db.close()}
    }catch(e){stopping=true;clearInterval(heartbeat);clearInterval(sweep);httpd.close();throw e}
  }
  state.port=httpd.address().port;
  origin=publicOrigin||(tls?'https://':'http://')+'127.0.0.1:'+state.port;
  host=new URL(origin).host;
  if(!resume)save(config,state);
  return {origin,get launcher(){return origin+'/#workspace='+state.token},get active(){return live.size},
    runtimeStats:()=>({...files.stats(),pool:pool.stats(),connections:ws.clients.size,uploading:buffers.upload,buffers:{...buffers}}),
    // Local supervisor only. Kill the actual lane, not a per-room mock.
    async stopWorker(id){
      await pool.stopWorker(id);
      live.get(id)?.reset();
    },
    async close(){
      stopping=true;clearInterval(sweep);clearInterval(heartbeat);
      for(const s of ws.clients)s.terminate();
      ws.close();
      const complete=once(httpd,'close');
      httpd.close();httpd.closeAllConnections();
      await Promise.all([complete,...[...live.values()].map(room=>room.close())]);
      await pool.close();live.clear();files.clear();
    }};
}

// A document and its verified export are each limited to 64 MiB by source.mjs.
export function downloadBudget(reserve){
  const downloads=new Map();
  return function reserveDownload(id,actor,bytes){
    const bucket=downloads.get(id)??{bytes:0,actors:new Set()};
    if(bucket.actors.has(actor)||bucket.actors.size>=10||bucket.bytes+bytes>(64<<20))return null;
    const release=reserve(bytes,'download');
    if(!release)return null;
    downloads.set(id,bucket);bucket.actors.add(actor);bucket.bytes+=bytes;
    return ()=>{
      if(!bucket.actors.delete(actor))return;
      bucket.bytes-=bytes;release();
      if(!bucket.actors.size)downloads.delete(id);
    };
  }
}
