import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
export async function run({a,b,enter,until,title,text,status,post,owner,room,host,req,keys,ok,ev,sha,focus,shot}){
 const cs=[a,b],all=fn=>Promise.all(cs.map(fn))
 async function converge(n){
   await until(async()=> (await all(c=>c.live())).every(l=>l?.status==='online'&&!l.pending&&l.revision===n&&l.peers.length===cs.length),'revision '+n,30000)
   const values=await all(text)
   assert.equal(new Set(values).size,1)
   return JSON.parse(values[0])
 }
 const grow=async n=>{
   while(cs.length<n) cs.push(await enter('editor'+cs.length,'시험'+cs.length))
   await converge((await status()).revision)
 }
 async function cell(c){
   await c.p.bringToFront()
   const page=c.f.locator('#pages .page').first()
   const xy=await page.evaluate(el=>{
     const p=el.getBoundingClientRect(),t=[...el.querySelectorAll('svg text')].find(x=>x.textContent.includes('장비')||x.textContent==='장')
     const r=t.getBoundingClientRect()
     return {x:r.x-p.x+2,y:r.y-p.y+2}
   })
   await page.click({position:xy})
   await keys(c,'Home')
   assert.equal((await c.info()).selection.focus.kind,'cell')
 }
 const rounds=async(n,inCell,start)=>{
   await grow(n)
   for(const c of cs)await (inCell?cell(c):title(c))
   const tokens=cs.map((_,i)=>String.fromCodePoint(start+i))
   let v=(await status()).revision
   const target=s=>JSON.stringify(inCell?s.cells:s.body)
   for(let i=1;i<=6;i++){
     await all((c,j)=>c.p.keyboard.insertText(tokens[j]))
     const val=target(await converge(v+=n))
     for(const t of tokens)assert.equal(val.split(t).length-1,i,t)
   }
   const current=await text(a)
   await keys(b,'Control+z')
   const changed=target(await converge(++v))
   assert(changed.split(tokens[1]).length-1<6)
   for(const t of tokens.filter(t=>t!==tokens[1]))assert.equal(changed.split(t).length-1,6)
   await keys(b,'Control+y');await converge(++v);assert.equal(await text(a),current)
   ok('convergence and personal undo/redo',{n,inCell,writes:n*6,v})
 }
 await rounds(5,false,0xac50)
 await rounds(10,true,0xb010)
 const sessionId=randomUUID(),{source,generation,edition}=await status()
 const x=await req('admit',{sessionId,userId:'extra',documentId:'report',alias:'초과',role:'editor',expiresAt:Date.now()+60000,origin:host,source,generation,edition})
 const attempt=await post('/r/'+room+'/shared/redeem',x.sessionProof.split('.')[1],{sessionId,origin:host})
 assert.equal(attempt.status,409)
 ok('11th refused')
 await keys(a,'Home')
 for(const c of [a,b])assert.equal((await c.info()).selection.focus.cell,7)
 const before=JSON.parse(await text(a))
 const session=await a.p.context().newCDPSession(a.p)
 const start=(await status()).revision
 for(const text of ['ㅎ','하','한'])await session.send('Input.imeSetComposition',{text,selectionStart:1,selectionEnd:1})
 assert.equal((await status()).revision,start)
 await b.p.keyboard.insertText('끝')
 await session.send('Input.insertText',{text:'한'})
 const result=await converge(start+2)
 assert.deepEqual(result.body,before.body)
 assert.equal(JSON.stringify(result.cells).split('한').length,JSON.stringify(before.cells).split('한').length+1)
 assert(JSON.stringify(result.cells).includes('끝'))
 ok('Korean composition with peer input',{revision:start+2})
 await shot(a,'ten')
 const file=await post('/r/'+room+'/shared/export',owner,await status())
 assert.equal(file.status,200)
 const bytes=Buffer.from(await file.arrayBuffer())
 assert.equal(sha(bytes),file.headers.get('x-sha'))
 writeFileSync(ev+'/ten.hwpx',bytes)
 writeFileSync(ev+'/semantic.json',JSON.stringify(result))
 ok('ten exported',sha(bytes))
}
