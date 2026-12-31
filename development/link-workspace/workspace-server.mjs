// A single origin for several workspaces. Listen locally. HTTPS may terminate
// here for tests, or on a trusted TLS proxy which preserves Host and Origin.
import http from 'node:http';
import {collect,inventory,space} from './workspace-retention.mjs';
import {createRecord as save,freshCredentials,token,readLink,explicitClose,ended,matches,memberIndex} from './room-access.mjs';
import {parseRoomRoute,admissionStatus,libraryScope,listedIn,recoveryHistory} from './workspace-routes.mjs';
import https from 'node:https';
import {workspaceLedger,format} from './workspace-ledger.mjs';
import {sha} from './workspace-integrity.mjs';
import {createPool} from './workspace-pool.mjs';
import {durations} from './workspace-commits.mjs';
import {createSession,acceptSocket,liveSockets,livePosts,ping} from './room.mjs';
import {once} from 'node:events';
import {resumeStore} from './room-resume.mjs';
import {statusIndex} from './workspace-status.mjs';
import {isIP} from 'node:net';
import {availableParallelism} from 'node:os';
import {X509Certificate,createPrivateKey} from 'node:crypto';
import {readFileSync,mkdirSync,existsSync,readdirSync,lstatSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pin,createRuntimeFiles,setWorkspaceDefaults} from './workspace-assets.mjs';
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
    slots,maxDocs=slots??512,residentTarget=maxDocs,workers=Math.min(4,availableParallelism(),maxDocs),roomLimit,connectionLimit,cacheMiB=Math.ceil(1024/workers),
    idleMs=90_000,reserveMiB=64,pruneArchived=false,resume=false,
    warmIdleMs=0,warmReserveMiB=256,warmRssMiB=768}={}){
  // 'slots' remains an optional bound on resident documents. A socket
  // no longer holds a worker or consumes a resident document slot.
  assert(Number.isInteger(workers)&&workers>=1&&workers<=8);
  assert(Number.isInteger(maxDocs)&&maxDocs>=workers&&maxDocs<=4096);
  assert(Number.isInteger(residentTarget)&&residentTarget>=workers&&residentTarget<=maxDocs);
  assert(Number.isInteger(cacheMiB)&&cacheMiB>=8&&cacheMiB<=2048);
  // Only explicit legacy configurations opt into a live-room ceiling.
  if(roomLimit!==undefined)assert(Number.isInteger(roomLimit)&&roomLimit>=1&&roomLimit<=4096);
  if(connectionLimit!==undefined)assert(Number.isSafeInteger(connectionLimit)&&connectionLimit>=1);
  assert(Number.isSafeInteger(idleMs)&&idleMs>0);
  assert(Number.isInteger(warmIdleMs)&&warmIdleMs>=0&&warmIdleMs<=1800000,'WARM_IDLE_MS');
  assert(Number.isInteger(warmReserveMiB)&&warmReserveMiB>=128&&warmReserveMiB<=16384,'WARM_RESERVE_MIB');
  assert(Number.isInteger(warmRssMiB)&&warmRssMiB>=128&&warmRssMiB<=65536,'WARM_RSS_MIB');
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
  // Successful admissions only. Never use a request URL, grant, room or user
  // as a label. finish is local HTTP handoff, not client receipt.
  const entryStages=durations();
  function observeEntry(res,stage){
    const begin=performance.now();
    res.once('finish',()=>{
      if(res.statusCode>=200&&res.statusCode<300)
        entryStages.add(stage,performance.now()-begin);
    });
  }
  const live=new Map(),known=new Map(),handshakes=new Map(),ws=liveSockets();
  const parked=resumeStore(),summaries=statusIndex(home,identity);
  // One bounded control slot lets the owner revoke dormant access even
  // when every edit slot is busy. It cannot admit a socket or a new grant.
  let controlId;
  // Preserve the previous transport budget, independently of how many
  // rooms have been created or how many documents fit in the native cache.
  const maxConnections=connectionLimit??(roomLimit??600)*(state.n+1);
  // Each room has a serial mailbox. Allow one pending job per connected
  // writer even when all connections belong to different rooms.
  const pool=createPool({home,identity,storagePin,reserveMiB,files,workers,maxDocs,residentTarget,
    warmIdleMs,warmReserveMiB,warmRssMiB,maxBytes:cacheMiB*1024*1024,idleMs,limit:roomLimit??maxConnections});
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
    assert(info.history===undefined||info.history===recoveryHistory&&info.hostOnly===true&&info.lifetime===explicitClose,'INVALID_ROOM_HISTORY');
    known.set(id,info);
  }
  function reclaim(id,session){
    failures+=session.exportFailures;live.delete(id);pool.forget(id,parked.has(id));void session.close();
    if(id===controlId)controlId=undefined;
  }
  function makeSpace(){
    if(roomLimit===undefined||live.size-Number(!!controlId)<roomLimit)return true;
    const now=Date.now();
    for(const [id,entry] of live)if(id!==controlId&&entry.idle(now,0,parked)){
      reclaim(id,entry);return true;
    }
    return false;
  }
  function session(id,control=false,summaryOnly=false){
    if(stopping)throw Error('OFFLINE');
    let entry=live.get(id);
    if(entry){
      if(id===controlId&&!control)throw Error('CAPACITY');
      return entry;
    }
    const spare=!makeSpace();
    if(spare&&(!control||controlId||(!parked.has(id)&&!summaryOnly)))throw Error('CAPACITY');
    const info=known.get(id);
    entry=createSession(join(home,id),{...info,acceptsApp,ttlMs:state.ttlMs,resumption:parked.peek(id),summaries,
      reserve,download:(bytes,actor)=>reserveDownload(id,actor,bytes),onLink:x=>{info.link=x},dispatch:job=>pool.run(id,job),competing:()=>pool.competing(id)});
    parked.forget(id);
    if(spare)controlId=id;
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
    parked.sweep(now);
    for(const [id,entry] of live){
      try{entry.expire()}catch{entry.reset()}
      if(entry.idle(now,idleMs,parked))reclaim(id,entry);
    }
    pool.sweep(now,id=>live.has(id)||parked.has(id));
    // A connected room can release every mutable document and worker. Retain
    // the one immutable compiled module and static assets until the last
    // authenticated participant leaves, avoiding a compile on each wakeup.
    if(pool.idle&&!live.size&&(files.stats().hasCore||lastStatic&&lastStatic+idleMs<=now)){
      files.clear();lastStatic=0;
    }else if(!live.size&&pool.standby&&lastStatic&&lastStatic+idleMs<=now){
      files.clear({keepCore:true});lastStatic=0;
    }
  },Math.max(25,Math.min(idleMs,15000,warmIdleMs||Infinity)));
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
    setWorkspaceDefaults(res);
    if(stopping||req.headers.host!==host)return reply(res,403,'DENIED');
    if(release&&(req.method==='GET'||req.method==='HEAD')){
      lastStatic=Date.now();
      return release.serve(req,res,files,origin);
    }
    if(req.method==='GET'){lastStatic=Date.now();return files.serveStatic(req,res,origin)}
    if(req.method!=='POST'||!same(req))return reply(res,403,'DENIED');
    if(req.url==='/api/feature-usage')return reply(res,204,'');
    const match=parseRoomRoute(req.url);
    if(match?.path==='live'){
      if(!known.has(match.id))return reply(res,403,'DENIED');
      if(req.headers['x-galpi-live']==='enter'){
        if(browserLibraries&&!admit(req,'ws',300,60000))return reply(res,429,'CAPACITY');
        if(connections()-pending.size>=maxConnections){
          res.setHeader('X-Galpi-Close','4009');
          return reply(res,409,'CAPACITY');
        }
      }
      return posts.handle(req,res,match.id);
    }
    if(req.headers['x-onedit-room']!=='1')return reply(res,403,'DENIED');
    const len=Number(req.headers['content-length']||0);
    if(req.headers['transfer-encoding']||!Number.isSafeInteger(len)||len<0||len>64*1024*1024)
      return reply(res,413,'OPEN_RESOURCE_LIMIT');
    const history=req.headers['x-onedit-history'];
    if(history!==undefined&&req.url!=='/workspace/new')return reply(res,400,'BAD_REQUEST');
    if(req.url==='/workspace/metrics'){
      if(browserLibraries)return reply(res,403,'DENIED');
      if(len||!matches(req.headers.authorization,'Bearer '+state.token))return reply(res,403,'DENIED');
      const entries=[...live.values()];
      return reply(res,200,{rooms:inventory(home,known),reclaimed,storageRefusals,parked:parked.stats(),
        participants:entries.reduce((n,e)=>n+e.online,0),inflight:entries.reduce((n,e)=>n+e.queued,0),
        exportFailures:failures+entries.reduce((n,e)=>n+e.exportFailures,0),
        rss:process.memoryUsage.rss(),buffers:{...buffers},entryStages:entryStages.read(),pool:pool.stats()});
    }
    if(req.url==='/workspace/new'||req.url==='/workspace/rooms'){
      const scope=libraryScope(req.headers,browserLibraries,state.token);
      if(len||!scope)return reply(res,403,'DENIED');
      const lifetime=req.headers['x-onedit-lifetime'];
      if(lifetime!==undefined){
        if(!scope.hostOnly)return reply(res,403,'DENIED');
        if(req.url!=='/workspace/new'||lifetime!==explicitClose)return reply(res,400,'BAD_REQUEST');
        scope.lifetime=lifetime;
      }
      if(history!==undefined){
        if(!scope.hostOnly)return reply(res,403,'DENIED');
        if(history!==recoveryHistory||lifetime!==explicitClose)return reply(res,400,'BAD_REQUEST');
        scope.history=history;
      }
      if(browserLibraries){
        if(!admit(req,'library',120,60000))return reply(res,429,'CAPACITY');
        if(req.url==='/workspace/new'&&!admit(req,'new',30,60000))
          return reply(res,429,'CAPACITY');
      }
      if(req.url==='/workspace/rooms'){
        if(!browserLibraries){
          res.setHeader('X-Onedit-Lifetime',explicitClose);
          res.setHeader('X-Onedit-History',recoveryHistory);
        }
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
      observeEntry(res,'create');
      if(space(home)<reserveMiB*1048576){storageRefusals++;return reply(res,507,'LOW_STORAGE')}
      if(!makeSpace())return reply(res,503,'CAPACITY');
      const credentials=freshCredentials(state.n),id=credentials.room,dir=join(home,id);
      const created=Date.now(),info={credentials,created,...scope,expires:created+state.ttlMs,pin:storagePin};
      mkdirSync(dir,{mode:0o700});save(join(dir,'private.json'),info);
      known.set(id,info);
      return reply(res,201,{id,owner:credentials.tickets[0],...(info.hostOnly?{hostOnly:true}:{}),...(lifetime?{lifetime}:{}),
        ...(history?{history}:{})});
    }
    if(!match)return reply(res,404,'DENIED');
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
    if(!res.destroyed){
      switch(path){
        case 'shared/start': observeEntry(res,'register');break;
        case 'shared/status': observeEntry(res,'status');break;
        case 'shared/admit': observeEntry(res,'admit');break;
        case 'shared/redeem': observeEntry(res,'redeem');break;
      }
      const control=path==='shared/revoke'||path==='shared/finish'||path==='shared/status';
      const summaryOnly=path==='shared/status'&&!live.has(id)&&summaries.has(id);
      const dormant=control&&(parked.has(id)||summaryOnly);
      const entry=session(id,control,summaryOnly);
      try{await entry.share(path,req,res)}
      finally{
        if((dormant||controlId===id)&&live.get(id)===entry&&entry.idle(Date.now(),0,parked))reclaim(id,entry);
      }
    }
  }
  // Pending upgrades are a separate, replaceable queue. A quiet socket
  // never displaces an authenticated peer or reserves a document worker.
  const pending=new Set();
  const maxPending=roomLimit===undefined?256:Math.min(256,Math.max(16,roomLimit*2));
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
    if(stopping||connections()-pending.size>=maxConnections)return bad();
    ws.handleUpgrade(req,sock,head,s=>{
      s.transport=sock;
      handshake(s,match.id);
    });
  });
  // Both transports compete for the same bounded pending and authenticated
  // slots. Neither transport can create a room before ticket validation.
  const posts=livePosts(handshake,reserve);
  const connections=()=>ws.clients.size+posts.size;
  function handshake(s,id){
    const info=known.get(id);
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
      // Other sockets can finish their handshake after this upgrade.
      if(connections()-pending.size>=maxConnections){socket.close(4009,'Full');return}
      // Reject guesses before creating a room, compiling Core or opening a file.
      if(!matches(msg.ticket,info.credentials.tickets[0])){
        const link=readLink(join(home,id),info.credentials);
        if(!live.get(id)?.hasGrant(msg.ticket)&&!parked.permits(id,msg.ticket)&&!memberIndex(info.credentials,link,msg.ticket))throw Error('DENIED');
      }
      try{session(id).connect(socket,msg)}
      catch(e){
        if(e.message!=='CAPACITY'||!(parked.permits(id,msg.ticket)||live.get(id)?.hasGrant(msg.ticket)))throw e;
        socket.close(4009,'Full');return;
      }
      if(socket.readyState===1)release();
    },acceptsApp);
  }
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
  // Start only after successful binding and ledger checks. No document,
  // credential, or room registration participates in speculative warmup.
  pool.prime();
  return {origin,get launcher(){return origin+'/#workspace='+state.token},get active(){return live.size-Number(!!controlId)},
    runtimeStats:()=>({...files.stats(),entryStages:entryStages.read(),pool:pool.stats(),parked:parked.stats(),connections:connections(),uploading:buffers.upload,buffers:{...buffers}}),
    // Local supervisor only. Kill the actual lane, not a per-room mock.
    async stopWorker(id){
      await pool.stopWorker(id);
      live.get(id)?.reset();
    },
    async close(){
      stopping=true;clearInterval(sweep);clearInterval(heartbeat);
      posts.close();for(const s of ws.clients)s.terminate();
      ws.close();
      const complete=once(httpd,'close');
      httpd.close();httpd.closeAllConnections();
      await Promise.all([complete,...[...live.values()].map(room=>room.close())]);
      await pool.close();live.clear();parked.clear();summaries.clear();files.clear();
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
