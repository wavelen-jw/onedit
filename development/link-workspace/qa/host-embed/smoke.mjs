import {directory} from './directory.mjs';
import http from 'node:http'
import {once} from 'node:events'
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync} from 'node:fs'
import {createHash,randomUUID} from 'node:crypto'
import {createRequire} from 'node:module'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
const pageErrors=[]
const root=process.cwd(),work=process.env.KIT||'collab',ev=resolve(process.env.EV||'evidence')
mkdirSync(ev,{recursive:true});process.chdir(work)
const {startWorkspace}=await import(resolve('workspace-server.mjs'))
const {chromium}=createRequire(import.meta.url)(resolve('app/node_modules/playwright-core'))
const base=mkdtempSync(tmpdir()+'/onedit-embed-')
let workspace=await startWorkspace(base,{workers:1})
const url=workspace.origin,auth=workspace.launcher.split('=')[1]
const fixture=readFileSync(process.env.ONEDIT_FILE||root+'/fixtures/team-v1.hwpx')
const sha=b=>createHash('sha256').update(b).digest('hex')
assert.equal(sha(fixture),process.env.PARTS?'ad701b2e6f19edad4c29bcb8ff868842ea4107c9bc67cc6df2f29606b4d709dc':process.env.LONGCELL?'021f13ec201d73833d1be31726f05249b7278a798ba90033b6eb4904aae66b48':process.env.BULK?'1bddea01026134d0ca7cad45eccbe6f638e2942921b6f2b9f7fa5b65b4521817':process.env.COMBO?'19040ab3030c18e1befe13f2d8eed7a5e2fd0a328b6187bdeb28f4be137a6484':process.env.LARGE?'d36c84914b446bb145856425c0b7baa4f7e962795b2e18a4a3775654440c0987':process.env.WIDE?'f42659450b07075a9790c2dadc6505d681f5ff5be2fd939143eea4d8923a5e09':(process.env.LOCKED||process.env.SAFE)?'8e9c6f434a51b82964eb42f95c2e532cfefcaeb5640be50a300a15e998d0fa60':process.env.DEEP?'33de3c13418b5ced03e3afb9b78ce511632dceda7d323a910f01e89a7b298d70':'20c60c2b7fb844fa779d168a7658a443a4625b517a82e8067fbd66bbdabb15f8')
async function post(path,token,body,headers={}){
 return fetch(url+path,{method:'POST',headers:{Origin:url,'X-Onedit-Room':'1',Authorization:'Bearer '+token,'Content-Type':'application/json',...headers},body:Buffer.isBuffer(body)?body:JSON.stringify(body)})
}
const log=[],ok=(label,data=true)=>{log.push({label,data});console.log(label,JSON.stringify(data).slice(0,330));writeFileSync(ev+'/results.json',JSON.stringify(log,null,2))}
const wait=ms=>new Promise(r=>setTimeout(r,ms))
async function until(fn,message,ms=6000){const end=Date.now()+ms;do{if(await fn())return;await wait(60)}while(Date.now()<end);throw Error(message)}
let server,editor,browser,host,ed,room,owner
const serve=async s=>{s.listen(0,'127.0.0.1');await once(s,'listening');return 'http://127.0.0.1:'+s.address().port}
const sdk=process.env.SDK||process.env.R+'/sdk/dist'
const call=async(op,body={})=>{
 const r=await post('/r/'+room+'/shared/'+op,owner,body),txt=await r.text()
 if(!r.ok)throw Error(op+' '+r.status+' '+txt)
 return JSON.parse(txt)
}
const status=()=>call('status')
async function create(){
 const rr=await (await post('/workspace/new',auth)).json()
 room=rr.id;owner=rr.owner
 const res=await post('/r/'+room+'/shared/start',owner,fixture,{'X-Name':'team.hwpx','X-Sha':sha(fixture)})
 if(!res.ok)throw Error('start '+await res.text())
}
let dropLookup=false,dropNext=false;const clients=[],sockets=new Set(),tickets=new Map()
async function enter(userId,alias,role='editor'){
 const p=await browser.newPage({viewport:{width:1340,height:960}})
 p.on('pageerror',e=>{pageErrors.push(e.message);console.log('pageerror',e.stack?.slice(0,960))})
 p.on('console',m=>{if(m.type()==='error'&&!m.text().includes('autofocusing'))console.log('console',m.text().slice(0,160))})
 p.on('response',x=>{if(x.status()>=400)console.log('http',x.status(),x.url().split('?')[0].slice(-60))})
 const sessionId=randomUUID(),{source,generation,edition}=await status()
 const t=await call('admit',{source,generation,edition,origin:host,userId,documentId:'report',alias,role,sessionId,expiresAt:Date.now()+3600000})
 await p.goto(host)
 const f=p.frames().find(x=>x.url().includes('/ai/live/'))
 await f.waitForSelector('#pages .page',{state:'attached',timeout:12000})
 await p.evaluate(async args=>{
   const {OneditHostClient}=await import('/sdk/index.js')
   const {client,connected}=await OneditHostClient.connect(document.querySelector('iframe'),args.ed,args.opts)
   window.client=client;window.states=[];client.subscribe(e=>{if(e.state?.live)states.push(e.state.live)})
 },{ed,opts:{...(process.env.REPLACEMENT?{liveSync:true}:{}),sessionId,sessionProof:t.sessionProof,permissions:role==='editor'?['read','edit']:['read']}})
 const req=(m,a={},o={})=>p.evaluate(([m,a,o])=>client.request(m,a,o).catch(e=>({error:e.code,msg:e.message})),[m,a,o])
 const info=()=>f.evaluate(()=>window.studioNext.inspect())
 const state=()=>req('getState'),live=async()=>(await state()).live
 const caps=await req('getCapabilities')
 ok(userId+' connected',caps.notes||caps.error)
 const c={p,f,req,state,live,info,sessionId,userId,t}
 clients.push(c);return c
}
const focus=async c=>{await c.p.bringToFront();await c.f.locator('#input').focus()}
const title=async c=>{await focus(c);await c.p.keyboard.press('Control+Home');await c.p.keyboard.press('Home')}
const write=async(c,text)=>{await c.p.keyboard.type(text,{delay:20})}
const sync=async(...cs)=>until(async()=>{
 const rev=(await status()).revision
 for(const c of cs){const l=await c.live();if(!l||l.pending||l.status!=='online'||l.revision!==rev)return false}
 return true
},'sync')
const keys=async(c,...ks)=>{await focus(c);for(const k of ks)await c.p.keyboard.press(k)}
const text=async c=>JSON.stringify((await c.info()).semantic)
const shot=(c,name)=>c.p.screenshot({path:ev+'/'+name+'.png'})
try{
 await create()
 server=http.createServer((q,r)=>{
  if(q.url==='/'){r.setHeader('Content-Type','text/html;charset=utf-8');return r.end('<body style="display:flex;margin:0;height:100vh"><aside style="width:25%;font:18px system-ui;padding:20px">시험 채팅<br><textarea id="chat" placeholder="선택 수정"></textarea></aside><iframe sandbox="allow-scripts allow-same-origin allow-downloads" style="width:75%;border:none" src="'+ed+'/ai/live/"></iframe>')}
  if(/^\/sdk\/[a-zA-Z0-9_/-]+\.js$/.test(q.url)){r.setHeader('Content-Type','text/javascript');return r.end(readFileSync(sdk+q.url.slice(4)))}
  r.writeHead(404);r.end()
 })
 host=await serve(server)
 editor=http.createServer(async(q,r)=>{
  if(q.url.startsWith('/ai/live/')){
    const path=q.url.split('?')[0].slice(9)||'index.html'
    if(path.includes('..'))return r.end()
    try{
      let data=readFileSync('runtime/'+path)
      if(path==='index.html')data=Buffer.from(data.toString().replace('</head>','<meta name="onedit-host-origins" content="'+host+'"><meta name="onedit-embed-chrome" content="modern-v1"></head>'))
      r.writeHead(200,{'Content-Type':({html:'text/html;charset=utf-8',js:'text/javascript',css:'text/css',wasm:'application/wasm',woff2:'font/woff2'})[path.split('.').pop()]||'application/octet-stream','Content-Security-Policy':"frame-ancestors "+host+"; object-src 'none'; connect-src 'self' "+ed.replace('http','ws')})
      return r.end(data)
    }catch{}
  }
  if(q.method==='POST'&&/^\/r\/[0-9a-f]{36}\/shared\/(redeem|preview|apply|operation)$/.test(q.url)&&q.headers.origin===ed){
    const b=[];for await(const part of q)b.push(part)
    const body=Buffer.concat(b),x=await post(q.url,q.headers.authorization.slice(7),body)
    if(x.headers.has('x-ticket'))tickets.set(JSON.parse(body).sessionId,x.headers.get('x-ticket'))
    const bytes=Buffer.from(await x.arrayBuffer())
    if(dropLookup&&q.url.endsWith('/operation')){dropLookup=false;r.writeHead(502);r.end();return}
    if(dropNext&&q.url.endsWith('/apply')&&x.ok){dropNext=false;dropLookup=!!process.env.LOST_BOTH;ok("lost upstream acknowledgement");if(process.env.DROP502||dropLookup){r.writeHead(502);r.end()}else r.destroy();return}
    r.writeHead(x.status,Object.fromEntries([...x.headers].filter(([k])=>k.startsWith('x-')||k==='content-type')))
    return r.end(bytes)
  }
  r.writeHead(404);r.end()
 })
 editor.on('upgrade',(q,s,h)=>{
  if(q.headers.origin!==ed||!/^\/r\/[0-9a-f]{36}\/live$/.test(q.url))return s.destroy()
  const up=http.request(url+q.url,{headers:{...q.headers,host:new URL(url).host,origin:url}})
  up.on('upgrade',(reply,t,first)=>{
    s.write('HTTP/1.1 101 Switching Protocols\r\n'+Object.entries(reply.headers).map(([k,v])=>k+': '+v).join('\r\n')+'\r\n\r\n')
    if(first.length)s.write(first);if(h.length)t.write(h)
    sockets.add(s);s.on('close',()=>{sockets.delete(s);t.destroy()});t.on('close',()=>s.destroy())
    s.on('error',()=>t.destroy());t.on('error',()=>s.destroy());s.pipe(t).pipe(s)
  });up.on('error',()=>s.destroy());up.end()
 })
 ed=await serve(editor)
 browser=await chromium.launch({channel:'chrome',chromiumSandbox:true})
 ok('Chrome',browser.version())
 const a=await enter('alice','가람'),b=await enter('bob','나리')
 await until(async()=>(await a.live()).peers.length===2,'peer')
 if(process.env.FORMAT_SANDBOX){
   for(const [how,pt] of [['click','17'],['enter','18']]){
     await title(a);await a.p.keyboard.press('Shift+End');await a.p.keyboard.press('Alt+l')
     const dialog=a.f.locator('#format[open]'),size=dialog.locator('[name=fontSize]')
     await size.fill(pt)
     if(how==='click')await dialog.locator('button[type=submit]').click()
     else await size.press('Enter')
     await dialog.waitFor({state:'hidden',timeout:5000})
     await sync(a,b)
     await title(b);await b.p.keyboard.press('Shift+End');await b.p.keyboard.press('Alt+l')
     assert.equal(await b.f.locator('#format[open] [name=fontSize]').inputValue(),pt)
     await b.p.keyboard.press('Escape')
     ok('sandbox-format-'+how,pt)
   }
 }else{
 if(!process.env.DEEP&&!process.env.REPLACEMENT){
 await title(a);await write(a,'Alpha')
 await until(async()=>(await text(b)).includes('Alpha'),'Alice to Bob')
 await title(b);await keys(b,'End');await write(b,'Beta')
 await until(async()=>(await text(a)).includes('Beta'),'Bob to Alice')
 await sync(a,b);assert.equal(await text(a),await text(b))
 ok('two editors',(await a.live()))
 await shot(a,'two');await shot(b,'second')
 for(const width of [1340,1001,1000,900,390])await directory(b,width);
 }
 await (await import(process.env.REPLACEMENT?'./replacement.mjs':process.env.TEN?'./ten.mjs':'./full.mjs')).run({a,b,drop:()=>{dropNext=true},url,req:call,post,room,owner,status,enter,host,ed,clients,sockets,tickets,ok,wait,until,focus,title,write,sync,keys,text,shot,ev,sha,fixture,workspace,restart:async()=>{await workspace.close();workspace=await startWorkspace(base,{workers:1,resume:true})}})
 }
 assert.deepEqual(pageErrors,[])
}catch(e){
 console.error(e.stack)
 for(const c of clients)try{console.log(await c.live(),(await c.info()).selection,(await text(c)).slice(0,150));await shot(c,'debug'+c.userId)}catch{}
 process.exitCode=1
}finally{
 await browser?.close();for(const s of sockets)s.destroy();editor?.close();server?.close();await workspace.close()
}
