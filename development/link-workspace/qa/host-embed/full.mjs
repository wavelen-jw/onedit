import {writeFileSync,readFileSync} from 'node:fs'
import {once} from 'node:events'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
const {ws:WS}=createRequire(import.meta.url)(resolve('app/node_modules/playwright-core/lib/utilsBundle.js'))
import assert from 'node:assert/strict'
export async function run({a,b,drop,url,req,post,room,owner,status,enter,host,ed,clients,sockets,tickets,ok,wait,until,focus,title,write,sync,keys,text,shot,ev,sha,fixture,workspace,restart}){
 const raw=(kind,t,p)=>post('/r/'+room+'/shared/'+kind,t,p)
 const check=async(kind,t,p,code)=>assert.equal((await raw(kind,t,p)).status,code,kind)
 await check('redeem',a.t.sessionProof.split('.')[1],{origin:host,sessionId:a.sessionId},403)
 await check('admit','invalid',{},403)
 await check('redeem','invalid',{},403)
 const grant={...await status(),origin:host,documentId:'report',userId:'temporary',role:'viewer',alias:'임시',sessionId:crypto.randomUUID(),expiresAt:Date.now()+600}
 const testKey=(await req('admit',grant)).sessionProof.split('.')[1]
 await check('redeem',testKey,{origin:ed,sessionId:grant.sessionId},403)
 await wait(720)
 await check('redeem',testKey,{origin:host,sessionId:grant.sessionId},403)
 ok('one-use, wrong origin, expiry and unauthorized')
 if(!process.env.DEEP){
 const titleCopy=await raw('export',owner,await status())
 assert.equal(titleCopy.status,200)
 writeFileSync(ev+'/title.hwpx',Buffer.from(await titleCopy.arrayBuffer()))
 const notified=await a.p.evaluate(()=>states.some(x=>x.pending>0))
 assert(notified)
 ok('pending event delivered')
 const v=await enter('viewer','다솜','viewer')
 await until(async()=>(await a.live()).peers.length===3,'viewer')
 assert((await v.state()).readonly)
 const pre=await status()
 const vm=(await v.req('getCapabilities',{})).methods
 assert.deepEqual([...vm].sort(),['getCapabilities','getState'])
 const em=(await a.req('getCapabilities',{})).methods
 assert(!em.includes('listTargets')&&!em.includes('openDocument')&&em.includes('captureSelection')&&em.includes('applyProposal'))
 ok('scoped capabilities',{viewer:vm,editor:em})
 await title(v);await write(v,'X');await wait(230)
 assert.deepEqual(await status(),pre);assert.equal(await text(v),await text(a))
 await shot(v,'viewer')
 ok('reader cannot write')
 await title(a);await write(a,'Z');await sync(a,b,v);assert.equal(await text(a),await text(v))
 await keys(a,'Control+z');await sync(a,b,v);assert.equal((await status()).revision,pre.revision+2)
 ok('reader receives peer writes')
 await req('revoke',{userId:v.userId})
 await until(async()=>['revoked','ended'].includes((await v.live()).status),'revoke')
 ok('reader revoked')
 }

 const reject=async(c,m,p,o,code)=>assert.equal((await c.req(m,p,o)).error,code,m)
 const select=async(c,n,options={})=>{
   if(n)await keys(c,'Home',...Array(n).fill('Shift+ArrowRight'))
   await c.p.locator('#chat').click()
   const {binding,hasSelection}=await c.state()
   assert(hasSelection,'focus')
   const o={binding}
   const cap=await c.req('captureSelection',{includeCellInfo:true,...options},o)
   if(cap.error)throw Error('capture '+JSON.stringify(cap))
   const read=await c.req('readSelection',{snapshotId:cap.snapshotId,context:{before:5,after:12}},o)
   assert(read.context?.readOnly,JSON.stringify(read))
   return {o,cap,read}
 }
 const propose=async(c,n,replacement,options={})=>{
   const {cap,read,o}=await select(c,n,options)
   const {snapshotId,targetId}=cap
   const preview=await c.req('previewEdits',{snapshotId,targetId,replacement},o)
   assert.equal(preview.before,read.text,JSON.stringify(preview))
   assert.equal(preview.after,replacement)
   assert.equal(preview.sourceSha256,cap.sourceSha256);assert.equal(preview.formatDigest,cap.formatDigest)
   const {proposalId,previewDigest}=preview
   ok('preview '+read.text,{replacement,cell:cap.cellLocation??null,format:read.format})
   return {snapshotId,proposalId,previewDigest,preview,o,cap}
 }
 const approve=async(c,x)=>{
   const {proposalId,previewDigest,o}=x,operationId=crypto.randomUUID()
   const params={userId:c.userId,sessionId:c.sessionId,operationId,proposalId,previewDigest}
   await check('approve',owner,{...params,previewDigest:'0'.repeat(64)},403)
   await c.p.evaluate(x=>{
     const el=document.createElement('button');el.id='approve';el.innerText=x.before+' → '+x.after+' 적용'
     el.onclick=()=>{el.remove()};document.querySelector('aside').append(el)
   },x.preview)
   await c.p.locator('#approve').click()
   const approval=await req('approve',params)
   return {args:{approval,proposalId},options:{...o,operationId}}
 }
 const submit=async(c,u)=>c.req('applyProposal',u.args,u.options)
 const saveStage=async n=>{
   const file=await raw('export',owner,await status())
   assert(file.ok,String(file.status))
   const bytes=Buffer.from(await file.arrayBuffer())
   assert.equal(sha(bytes),file.headers.get('x-sha'))
   writeFileSync(ev+'/'+n+'.hwpx',bytes)
 }
 if(process.env.ROWCHAIN||process.env.COLCHAIN||process.env.SAFE||process.env.PARTS||process.env.COLUMNS||process.env.STEPS||process.env.DIVIDE||process.env.TRACKS||process.env.SAME||process.env.LONGCELL||process.env.FIT||process.env.COMBO||process.env.BULK||process.env.LARGE||process.env.STRUCT||process.env.CROSS||process.env.LOCKED){
   const point=async(label,index=0)=>{
     await a.p.bringToFront()
     const page=a.f.locator('#pages .page').first()
     const pos=await page.evaluate((el,[str,i])=>{
       const r=el.getBoundingClientRect()
       const node=[...el.querySelectorAll('svg text')].filter(t=>t.textContent.includes(str))[i]
       if(!node)throw Error([...el.querySelectorAll('svg text')].map(x=>x.textContent).join('|'))
       const b=node.getBoundingClientRect()
       return {x:b.x-r.x+b.width/2,y:b.y-r.y+b.height/2}
     },[label,index])
     await page.click({position:pos})
     await keys(a,'F5')
   }
   const initial=await text(b)
   const checkEdit=async(options,replacement,stage,count)=>{
     const x=await propose(a,0,replacement,options)
     console.log(stage,x.preview.before,x.cap.cellBlock,x.cap.excludedCells)
     assert.equal(await text(a),initial)
     const approval=await approve(a,x)
     const prior=await status()
     if(process.env.LOST_BOTH)drop()
     const r=await submit(a,approval)
     if(r.error==='OUTCOME_UNKNOWN'){
       const {operationId}=approval.options
       await until(async()=>{
         const op=await a.req('getOperation',{operationId})
         return op.operationId===operationId&&op.status==='committed'&&op.receipt?.ok&&op.receipt.result.applied
       },'confirmed receipt',15000)
       ok('recovered by receipt without resubmission')
     }else{
       assert(!process.env.LOST_BOTH)
       assert(r.applied,JSON.stringify(r))
     }
     await sync(a,b)
     assert.equal((await status()).head,prior.head+1)
     const changed=await text(b)
     assert.equal(await text(a),changed)
     assert.notEqual(initial,changed)
     assert.equal((await b.info()).semantic.cells.length,count,stage)
     await saveStage(stage)
     await keys(a,'Control+z');await sync(a,b)
     assert.equal(await text(b),initial)
     await keys(a,'Control+y');await sync(a,b)
     assert.equal(await text(b),changed)
     await saveStage(stage+'-redo')
     await keys(a,'Control+z');await sync(a,b)
     assert.equal(await text(b),initial)
     ok(stage+' atomic approval, peer, undo, redo')
     return {x,changed}
   }
   await saveStage('initial')
   if(process.env.ROWCHAIN||process.env.COLCHAIN){
     const row=!!process.env.ROWCHAIN
     assert((await a.req('getCapabilities',{})).notes.includes('live-table-step-delete-v1'))
     const tableEdit=row?'row-add':'col-add-fit',operation=row?'row-delete':'col-delete'
     const values=row?['민원팀','안내문','12월 17일']:['주요 업무','안내문','장비 점검','누리집 공지','']
     const pick=async()=>{
       if(row){await point('민');await keys(a,'F5','ArrowRight','ArrowRight')}
       else{await point('무',1);await keys(a,'F5',...Array(4).fill('ArrowDown'))}
     }
     const del={from:0,cell:1,operation,through:values.length}
     const fill={from:1,cell:2,operation:'replace'}
     const plan=tableSteps=>JSON.stringify({operations:[tableEdit],values,tableSteps,stepValues:['인계']})
     const options=tableSteps=>({combined:true,tableEdit,tableSteps})
     for(const bad of [[fill,{...del,through:values.length-1}],[del,{...fill,from:0}],[del,{...fill,from:2}]]){
       await pick()
       const {cap,o,read}=await select(a,0,options(bad))
       assert.deepEqual(JSON.parse(read.text),values)
       const prior=await status()
       await reject(a,'previewEdits',{snapshotId:cap.snapshotId,targetId:cap.targetId,replacement:plan(bad)},o,'UNSUPPORTED_SELECTION')
       assert.deepEqual(await status(),prior);assert.equal(await text(b),initial)
     }
     if(row){
       // Delete the first new row after a second insertion moves it.
       await point('민')
       const tableSteps=[{from:0,cell:1,operation:'row-add'},{...del,from:1},{...fill,from:2}]
       const {changed}=await checkEdit(options(tableSteps),JSON.stringify({operations:[tableEdit],
         values:['민원팀'],tableSteps,stepValues:['남은 행']}),'born',18)
       assert(changed.includes('남은 행')&&changed.includes('민원팀'))
     }
     await pick()
     const {changed}=await checkEdit(options([del,fill]),plan([del,fill]),row?'rowchain':'colchain',15)
     assert(JSON.stringify(JSON.parse(changed).cells).includes('인계')&&!JSON.stringify(JSON.parse(changed).cells).includes('안내문'))
     assert.deepEqual(JSON.parse(changed).body,JSON.parse(initial).body)
     await keys(a,'Control+y');await sync(a,b)
     await a.p.close();await b.p.close();await restart()
     const back=await enter('alice','가람')
     await sync(back);assert.equal(await text(back),changed)
     await saveStage('restarted')
     ok('full track only, deleted owners retired, restart verified')
   }else if(process.env.PARTS){
     await point('장')
     const options={combined:true,includeCellTextParts:true}
     const {cap,read,o}=await select(a,0,options)
     assert.equal(read.text,'["장비 점검"]')
     assert.equal(cap.cellBlock[0].paragraphStart,2)
     assert.equal(cap.cellBlock[0].paragraphCount,1)
     await reject(a,'previewEdits',{snapshotId:cap.snapshotId,targetId:cap.targetId,
       replacement:JSON.stringify({operations:[null],values:['임의\n문단']})},o,'UNSUPPORTED_SELECTION')
     assert.equal(await text(b),initial)
     await point('안',1)
     const tableSteps=[{from:1,cell:2,operation:'replace'}]
     const {changed}=await checkEdit({combined:true,appendSnapshotId:cap.snapshotId,tableEdit:'split-col',tableSteps},
       JSON.stringify({operations:[null,'split-col'],values:['장비 확인','안내문'],tableSteps,stepValues:['검토']}),'parts',16)
     assert(changed.includes('장비 확인')&&changed.includes('검토'))
   }else if(process.env.SAFE){
     await point('무',1);await keys(a,'F5','ArrowLeft')
     const tableSteps=[{from:1,cell:2,operation:'replace'}]
     const options={combined:true,skipUnavailable:true,tableEdit:'row-add',tableSteps}
     const bad=[{from:1,cell:1,operation:'replace'}]
     const {cap,o}=await select(a,0,{...options,tableSteps:bad})
     const prior=await status()
     await reject(a,'previewEdits',{snapshotId:cap.snapshotId,targetId:cap.targetId,
       replacement:JSON.stringify({operations:['row-add'],values:['주요 업무'],tableSteps:bad,stepValues:['금지']})},o,'UNSUPPORTED_SELECTION')
     assert.deepEqual(await status(),prior);assert.equal(await text(b),initial)
     await point('무',1);await keys(a,'F5','ArrowLeft')
     const {x,changed}=await checkEdit(options,JSON.stringify({operations:['row-add'],values:['주요 업무'],tableSteps,stepValues:['추가 업무']}),'safe',18)
     assert.equal(x.cap.excludedCells[0].column,1)
     assert.equal(x.preview.before,'["주요 업무"]')
     assert(changed.includes('추가 업무')&&changed.includes('담당 부서'))
   }else if(process.env.COLUMNS){
     const tableSteps=[{from:1,cell:2,operation:'split-row'},
       {from:2,cell:2,operation:'replace'},
       {from:1,cell:5,operation:'replace'},
       {from:3,cell:1,operation:'replace'}]
     const options={combined:true,tableEdit:'col-add-fit',tableSteps}
     const plan={operations:['col-add-fit'],values:['안내문'],tableSteps,stepValues:['변경 전','새 기한','변경 후']}
     await point('안',1)
     const {changed}=await checkEdit(options,JSON.stringify(plan),'columns',21)
     assert(changed.includes('변경 후')&&changed.includes('새 기한')&&!changed.includes('변경 전'))
     await point('안',1)
     const intent=await propose(a,0,JSON.stringify(plan),options)
     const approval=await approve(a,intent)
     await title(b);await write(b,'P');await sync(a,b)
     const stamp=await status(),original=await text(a)
     assert.equal((await submit(a,approval)).error,'STALE_DOCUMENT')
     assert.deepEqual(await status(),stamp)
     assert.equal(await text(b),original)
     ok('peer edit after approval fences every linked step')
   }else if(process.env.STEPS||process.env.DIVIDE){
     assert((await a.req('getCapabilities',{})).notes.includes('live-table-steps-v1'))
     const divide=!!process.env.DIVIDE
     const tableEdit=divide?'split-row':'row-add'
     const step=(from,cell,operation='replace')=>({from,cell,operation})
     const tableSteps=divide?[
       step(1,1,'split-col'),step(1,2,'split-col'),
       step(2,2),step(3,1),step(3,2)
     ]:[
       step(0,1,'row-add'),{...step(1,1,'merge'),through:2},step(3,1),step(1,3),
       step(2,1),step(2,2),step(2,3)
     ]
     const stepValues=divide?['접수','검토','완료']:['첫 행 통합','첫 기한','둘째 부서','둘째 업무','둘째 기한']
     const options={combined:true,tableEdit,tableSteps}
     const replacement=JSON.stringify({operations:[tableEdit],values:['안내문'],tableSteps,stepValues})
     await point('안',1)
     const bad=await select(a,0,{...options,tableSteps:[...tableSteps,step(1,9)]})
     const prior=await status()
     const {snapshotId,targetId}=bad.cap
     for(const proposal of [replacement,JSON.stringify({...JSON.parse(replacement),tableSteps:bad.cap.tableSteps,stepValues:[...stepValues,'오류']})]){
       await reject(a,'previewEdits',{snapshotId,targetId,replacement:proposal},bad.o,'UNSUPPORTED_SELECTION')
       assert.deepEqual(await status(),prior)
       assert.equal(await text(a),initial)
       assert.equal(await text(b),initial)
     }
     ok('modified plan and missing last output rejected without writes')
     await point('안',1)
     const {x,changed}=await checkEdit(options,replacement,divide?'divide':'steps',divide?18:20)
     assert.deepEqual(x.cap.tableSteps,tableSteps)
     for(const t of stepValues)assert(changed.includes(t))
     await keys(a,'Control+y');await sync(a,b)
     await title(b);await write(b,'P');await sync(a,b)
     const final=await text(b),peer=JSON.parse(final)
     assert.equal(peer.body[0].text,'P'+JSON.parse(initial).body[0].text)
     assert.deepEqual(peer.cells,JSON.parse(changed).cells)
     await keys(a,'Control+z');await sync(a,b)
     assert.deepEqual(JSON.parse(await text(b)),{...JSON.parse(initial),body:peer.body})
     await keys(a,'Control+y');await sync(a,b)
     assert.equal(await text(b),final)
     await a.p.close();await b.p.close();await restart()
     const back=await enter('alice','가람')
     await sync(back)
     assert.equal(await text(back),final)
     await saveStage('restarted')
     ok('ordered table steps preserve peer input and replay on restart')
   }else if(process.env.TRACKS){
     const append=(prior,tableEdit)=>({combined:true,tableEdit,...(prior?{appendSnapshotId:prior.cap.snapshotId}:{})})
     const row=async(label,prior)=>{
       await point(label);await keys(a,'F5','ArrowRight','ArrowRight')
       return select(a,0,append(prior,'row-delete'))
     }
     await point('기',0)
     const add=await select(a,0,append(null,'col-add-fit'))
     const bad=await row('민',add)
     const prior=await status()
     await reject(a,'previewEdits',{snapshotId:bad.cap.snapshotId,targetId:bad.cap.targetId,replacement:JSON.stringify({
       operations:bad.cap.operations,values:JSON.parse(bad.read.text)})},bad.o,'UNSUPPORTED_SELECTION')
     assert.deepEqual(await status(),prior)
     assert.equal(await text(b),initial)
     ok('new column outside selected row endpoints blocks full-row deletion')
     const first=await row('민')
     const next=await row('홍',first)
     await point('장')
     const operations=['row-delete','row-delete','col-add-fit']
     const values=[...JSON.parse(next.read.text),'장비 확인']
     const {x}=await checkEdit(append(next,'col-add-fit'),JSON.stringify({operations,values}),'tracks',12)
     assert.deepEqual(x.cap.operations,operations)
     assert.deepEqual(JSON.parse(x.preview.before),['민원팀','안내문','12월 17일','홍보팀','누리집 공지','12월 18일','장비 점검'])
   }else if(process.env.SAME){
     assert((await a.req('getCapabilities',{})).notes.includes('live-same-table-v1'))
     const append=(prior,tableEdit)=>({combined:true,tableEdit,...(prior?{appendSnapshotId:prior.cap.snapshotId}:{})})
     const first=async()=>{
       await point('민')
       return select(a,0,append(null,'row-add'))
     }
     const source=await first()
     const stamp=await status()
     // A new row would lie inside the second block. Never expand its approval.
     await point('안',1);await keys(a,'F5','ArrowDown')
     const bad=await select(a,0,append(source,'merge'))
     const {snapshotId,targetId}=bad.cap
     await reject(a,'previewEdits',{snapshotId,targetId,replacement:JSON.stringify({
       operations:bad.cap.operations,values:JSON.parse(bad.read.text)})},bad.o,'UNSUPPORTED_SELECTION')
     assert.deepEqual(await status(),stamp)
     assert.equal(await text(a),initial)
     ok('unapproved intervening row rejected before commit')
     await point('장');await keys(a,'F5','ArrowDown')
     const next=await select(a,0,append(source,'merge'))
     await point('행')
     const operations=['row-add','merge','split-row'],values=['민원실','장비 확인','누리집 알림','행정팀']
     const {x,changed}=await checkEdit(append(next,'split-row'),JSON.stringify({operations,values}),'same-grid',18)
     assert.deepEqual(x.cap.operations,operations)
     assert.equal(x.preview.before,'["민원팀","장비 점검","누리집 공지","행정팀"]')
     for(const t of values)assert(changed.includes(t))
     await keys(a,'Control+y');await sync(a,b)
     await title(b);await write(b,'P');await sync(a,b)
     const withPeer=await text(b)
     const peer=JSON.parse(withPeer)
     assert.equal(peer.body[0].text,'P'+JSON.parse(initial).body[0].text)
     assert.deepEqual(peer.cells,JSON.parse(changed).cells)
     await keys(a,'Control+z');await sync(a,b)
     assert.deepEqual(JSON.parse(await text(b)),{...JSON.parse(initial),body:peer.body})
     await keys(a,'Control+y');await sync(a,b)
     const final=await text(b)
     assert.equal(final,withPeer)
     await a.p.close();await b.p.close();await restart()
     const back=await enter('alice','가람')
     await sync(back)
     assert.equal(await text(back),final)
     await saveStage('restarted')
     ok('same table preserves peer and survives server restart')
   }else if(process.env.LONGCELL){
     await point('값')
     const src='값'+'시설 안내 '.repeat(700)+'끝'
     const dst=src.slice(0,2101)+'운영 안내 '+src.slice(2107)
     const result=await checkEdit({combined:true},JSON.stringify({operations:[null],values:[dst]}),'long',1)
     assert.equal(result.x.preview.before,JSON.stringify([src]))
     assert(result.changed.includes(dst))
   }else if(process.env.FIT){
     await point('안',1)
     await checkEdit({tableEdit:'col-add-fit'},JSON.stringify({operation:'col-add-fit'}),'fitted',20)
   }else if(process.env.BULK){
     await point('라')
     await keys(a,'F5','F5')
     await reject(a,'captureSelection',{extendedBlock:true},{binding:(await a.state()).binding},'UNSUPPORTED_SELECTION')
     const values=Array(256).fill('마')
     const {x}=await checkEdit({combined:true},JSON.stringify({operations:[null],values}),'bulk',256)
     assert.equal(x.cap.cellBlock.length,256)
     assert.equal(x.preview.before,JSON.stringify(Array(256).fill('라')))
   }else if(process.env.COMBO){
     const begin=async()=>{
       await point('안',1);await keys(a,'F5','ArrowDown')
       return select(a,0,{combined:true,tableEdit:'merge'})
     }
     const first=await begin()
     const stamp=await status()
     await point('신')
     const bad=await select(a,0,{appendSnapshotId:first.cap.snapshotId,tableEdit:'col-add'})
     const rejectBatch=async(operations,values)=>{
       const {snapshotId,targetId}=bad.cap
       await reject(a,'previewEdits',{snapshotId,targetId,replacement:JSON.stringify({operations,values})},bad.o,'UNSUPPORTED_SELECTION')
       assert.equal(await text(a),initial)
       assert.deepEqual(await status(),stamp)
     }
     await rejectBatch(['merge','row-add'],['안내서','장비 확인','신청문'])
     await rejectBatch(['merge','col-add'],['안내서','장비 확인','신청문'])
     ok('changed intent and unsafe last edit rejected atomically')
     await point('신')
     const operations=['merge','row-add'],values=['안내서','장비 확인','신청문']
     const options={appendSnapshotId:first.cap.snapshotId,tableEdit:'row-add'}
     const {x,changed}=await checkEdit(options,JSON.stringify({operations,values}),'combined',32)
     assert.deepEqual(x.cap.operations,operations)
     assert.equal(x.preview.before,'["안내문","장비 점검","신청서"]')
     for(const t of values)assert(changed.includes(t))
     await keys(a,'Control+y');await sync(a,b)
     await title(b);await write(b,'P');await sync(a,b)
     await keys(a,'Control+z');await sync(a,b)
     assert((await text(b)).includes('PAlpha'))
     assert.equal((await b.info()).semantic.cells.length,30)
     await keys(a,'Control+y');await sync(a,b)
     const final=await text(b)
     assert(final.includes('PAlpha')&&values.every(t=>final.includes(t)))
     await a.p.close();await b.p.close();await restart()
     const back=await enter('alice','가람')
     await sync(back)
     assert.equal(await text(back),final)
     await saveStage('restarted')
     ok('combined operations survive peer input and server restart')
   }else if(process.env.LARGE){
     await point('1',3)
     await keys(a,'F5','F5')
     await reject(a,'captureSelection',{}, {binding:(await a.state()).binding},'UNSUPPORTED_SELECTION')
     const items=Array.from({length:128},(_,i)=>String(128-i))
     const {x}=await checkEdit({extendedBlock:true},JSON.stringify(items),'large',128)
     assert.equal(x.cap.cellBlock.length,128)
     assert.deepEqual(JSON.parse(x.preview.before),items.reverse())
   }else if(process.env.CROSS){
     await point('무',1)
     await keys(a,'F5','ArrowLeft')
     const skip=await select(a,0,{skipUnavailable:true})
     assert.equal(skip.cap.excludedCells[0].column,1)
     assert.equal(skip.read.text,'["주요 업무"]')
     ok('anchor holding nested controls excluded')
     await point('가')
     const first=await select(a,0)
     assert.equal(first.read.text,'["가"]')
     const options={appendSnapshotId:first.cap.snapshotId,extendedBlock:true}
     await point('가')
     await reject(a,'captureSelection',options,first.o,'UNSUPPORTED_SELECTION')
     await point('가',4)
     const middle=await select(a,0,options)
     await point('안',1)
     const {x,changed}=await checkEdit({...options,appendSnapshotId:middle.cap.snapshotId},'["나","다","안내서"]','cross',15)
     assert.deepEqual(x.cap.cellBlock.map(c=>c.group),[1,2,3])
     assert.equal(x.preview.before,'["가","가","안내문"]')
     for(const t of ['안내서'])assert(changed.includes(t))
   }else if(process.env.LOCKED){
     await point('무',1)
     await keys(a,'F5','ArrowLeft')
     const o={binding:(await a.state()).binding}
     await reject(a,'captureSelection',{},o,'UNSUPPORTED_SELECTION')
     const {x,changed}=await checkEdit({skipUnavailable:true},'["업무 내용"]','partial',15)
     assert.equal(x.cap.excludedCells[0].column,1)
     assert.equal(x.preview.before,'["주요 업무"]')
     assert(changed.includes('담당 부서')&&changed.includes('업무 내용'))
   }else{
     await point('안',1)
     const single=await select(a,0,{tableEdit:'row-delete'})
     for(const operation of ['row-delete','row-add']){
       await reject(a,'previewEdits',{snapshotId:single.cap.snapshotId,targetId:single.cap.targetId,
         replacement:JSON.stringify({operation})},single.o,'UNSUPPORTED_SELECTION')
     }
     assert.equal(await text(a),initial)
     ok('partial deletion and different operation refused')
     for(const [tableEdit,count] of [['merge',14],['row-add',18],['split-row',16],['split-col',16],['row-delete',12],['col-delete',10],['col-add',20]]){
       if(process.env.WIDE&&tableEdit!=='col-add')continue
       await point('안',1)
       if(tableEdit==='merge')await keys(a,'F5','ArrowDown')
       if(tableEdit==='row-delete'){await point('민');await keys(a,'F5','ArrowRight','ArrowRight')}
       if(tableEdit==='col-delete'){await point('무',1);await keys(a,'F5','ArrowDown','ArrowDown','ArrowDown','ArrowDown')}
       if(tableEdit==='col-add'&&!process.env.WIDE){
         const {cap,o}=await select(a,0,{tableEdit})
         const {snapshotId,targetId}=cap
         await reject(a,'previewEdits',{snapshotId,targetId,replacement:JSON.stringify({operation:tableEdit})},o,'UNSUPPORTED_SELECTION')
         assert.equal(await text(a),initial)
         ok('out of bounds column rejected')
         continue
       }
       await checkEdit({tableEdit},JSON.stringify({operation:tableEdit}),tableEdit,count)
     }
     if(!process.env.WIDE){
       await point('안',1)
       const intent=await propose(a,0,'{"operation":"row-add"}',{tableEdit:'row-add'})
       const signed=await approve(a,intent)
       await title(b);await write(b,'N');await sync(a,b)
       const current=await status()
       assert.equal((await submit(a,signed)).error,'STALE_DOCUMENT')
       await check('apply',tickets.get(a.sessionId),{proof:signed.args.approval.proof,proposalId:signed.args.proposalId,operationId:signed.options.operationId},409)
       assert.deepEqual(await status(),current)
       ok('structure revision fence at SDK and server')
     }
   }
   return
 }
 if(process.env.MORE){
   const click=async(c,x,y)=>{await c.p.bringToFront();await c.f.locator('#pages .page').first().click({position:{x,y}})}
   const block=async()=>{await click(a,340,345);await keys(a,'F5','F5','ArrowDown','ArrowDown','ArrowDown')}
   await block()
   const values=['안내서','장비 확인','공지','배포']
   const draft=await propose(a,0,JSON.stringify(values))
   assert.deepEqual(JSON.parse(draft.preview.before),['안내문','장비 점검','누리집 공지',''])
   const u=await approve(a,draft)
   await click(b,340,345);await keys(b,'Home','ArrowDown','Home')
   await write(b,'T');await sync(a,b)
   const updated=await status()
   assert.equal((await submit(a,u)).error,'STALE_DOCUMENT')
   await check('apply',tickets.get(a.sessionId),{proof:u.args.approval.proof,proposalId:u.args.proposalId,operationId:u.options.operationId},409)
   assert.deepEqual(await status(),updated)
   assert(!(await text(b)).includes('안내서'))
   ok('stale block cancelled in full')
   await keys(b,'Control+z');await sync(a,b)
   await block()
   const x=await propose(a,0,JSON.stringify(values))
   const result=await submit(a,await approve(a,x))
   assert(result.applied,JSON.stringify(result));await sync(a,b)
   const texts=async c=>[4,7,10,13].map(i=>c.cells[i].paragraphs[0].text)
   assert.deepEqual(await texts((await b.info()).semantic),values)
   await saveStage('four')
   await click(b,160,217);await keys(b,'End');await write(b,'P');await sync(a,b)
   await keys(a,'Control+z');await sync(a,b)
   assert((await text(a)).includes('지원대상P'))
   assert.deepEqual(await texts((await b.info()).semantic),JSON.parse(draft.preview.before))
   await keys(a,'Control+y');await sync(a,b)
   assert.deepEqual(await texts((await b.info()).semantic),values)
   ok('empty cell and four updates with peer preserved')
   const final=await text(a)
   await a.p.close();await b.p.close();await restart()
   const back=await enter('alice','가람')
   await sync(back)
   assert.equal(await text(back),final)
   await saveStage('four-restart')
   ok('four changes survive restart')
   return
 }
 if(process.env.MERGE){
   await a.p.bringToFront()
   const click=()=>a.f.locator('#pages .page').first().click({position:{x:340,y:345}})
   await click()
   await keys(a,'F5','F5','ArrowDown','m')
   await sync(a,b)
   const old=(await b.info()).semantic
   assert.equal(old.cells.length,14)
   await click();await keys(a,'F5','F5','ArrowRight')
   const {read,cap}=await select(a,0)
   console.log('merged',JSON.stringify(cap.cellBlock),read.text)
   assert.equal(cap.cellBlock[0].rowSpan,2)
   assert.equal(cap.cellBlock.length,3)
   const values=JSON.parse(read.text).map(t=>t.replace('안내문','안내서').replace('17','16').replace('18','19'))
   await click();await keys(a,'F5','F5','ArrowRight')
   const x=await propose(a,0,JSON.stringify(values))
   const result=await submit(a,await approve(a,x))
   assert(result.applied,JSON.stringify(result));await sync(a,b)
   await saveStage('merged')
   const updated=(await b.info()).semantic
   assert.equal(updated.cells.length,14)
   assert.deepEqual(updated.tables,old.tables)
   assert((await text(b)).includes('안내서'))
   await keys(a,'Control+z');await sync(a,b)
   assert.deepEqual((await b.info()).semantic,old)
   await keys(a,'Control+y');await sync(a,b)
   assert.deepEqual((await b.info()).semantic,updated)
   ok('merged multi-paragraph plus neighbours verified')
   return
 }
 if(process.env.DEEP||process.env.GRID||process.env.SPLIT){
   const mode=process.env.DEEP?'deep':process.env.GRID?'grid':'split'
   const page=a.f.locator('#pages .page').first()
   await a.p.bringToFront()
   const click=async(x,y)=>page.click({position:{x,y}})
   const block=async()=>{await click(340,345);await keys(a,'F5','F5','ArrowDown')}
   if(mode==='deep'){
     await shot(a,'table')
     const pts=await page.evaluate(el=>{
       const r=el.getBoundingClientRect()
       return [...el.querySelectorAll('svg text')].filter(t=>t.textContent==='가').map(t=>{const b=t.getBoundingClientRect();return [b.x-r.x+b.width/2,b.y-r.y+b.height/2]})
     })
     console.log('points',JSON.stringify(pts))
     await click(...pts[0])
     const focus=(await a.info()).selection.focus
     console.log('nested',JSON.stringify(focus))
     assert.equal(focus.ancestors?.length,2)
   }else if(mode==='grid')await block()
   else await click(160,217)
   const old=(await a.info()).semantic
   await saveStage(mode+'-before')
   const n=mode==='grid'?0:mode==='deep'?1:4
   const next=mode==='grid'?'["안내서","장비 확인"]':mode==='deep'?'나':'신청\n대상'
   if(mode==='grid'){
     const {o,cap,read}=await select(a,0)
     assert.deepEqual(JSON.parse(read.text),['안내문','장비 점검'])
     assert.deepEqual(cap.cellBlock.map(x=>[x.row,x.column]),[[2,2],[3,2]])
     for(const bad of ['["누락"]','["값",null]','["값","값","값"]'])
       await reject(a,'previewEdits',{snapshotId:cap.snapshotId,targetId:cap.targetId,replacement:bad},o,'UNSUPPORTED_SELECTION')
     assert.deepEqual(old,(await a.info()).semantic)
     await block()
   }
   const x=await propose(a,n,next)
   const decision=await approve(a,x),prior=await status()
   const result=await submit(a,decision)
   assert(result.applied,JSON.stringify(result))
   await sync(a,b)
   assert.equal((await status()).head,prior.head+1)
   assert.equal(await text(a),await text(b))
   const applied=(await b.info()).semantic
   if(mode==='grid')assert.deepEqual([4,7].map(i=>applied.cells[i].paragraphs[0].text),['안내서','장비 확인'])
   if(mode==='split')assert.equal(applied.body.length,old.body.length+1)
   if(mode==='deep')assert(await b.f.locator('#pages svg text').filter({hasText:'나'}).count())
   await saveStage(mode+'-after')
   await shot(b,mode)
   await keys(a,'Control+z');await sync(a,b)
   assert.deepEqual((await b.info()).semantic,old)
   await keys(a,'Control+y');await sync(a,b)
   assert.deepEqual((await b.info()).semantic,applied)
   await saveStage(mode+'-redo')
   ok(mode+' approved and undone and redone')
   if(mode==='split'){
     await click(160,217)
     const joined=await propose(a,5,'지원대상')
     assert.equal(joined.preview.before,'신청\n대상')
     const resp=await submit(a,await approve(a,joined))
     assert(resp.applied,JSON.stringify(resp));await sync(a,b)
     assert.deepEqual((await b.info()).semantic,old)
     await saveStage('joined')
     ok('join verified')
   }
   return
 }
 await title(a)
 const initial=await status()
 const cancel=await propose(a,5,'Cancel')
 assert.equal((await a.req('discardProposal',{proposalId:cancel.proposalId},cancel.o)).discarded,true)
 assert.equal((await a.req('releaseSnapshot',{snapshotId:cancel.snapshotId},cancel.o)).released,true)
 assert.deepEqual(await status(),initial)
 ok('discarded & released')
 if(process.env.CELL){
   const save=async name=>{
     const file=await raw('export',owner,await status())
     assert(file.ok,String(file.status))
     const bytes=Buffer.from(await file.arrayBuffer())
     assert.equal(sha(bytes),file.headers.get('x-sha'))
     writeFileSync(ev+'/'+name+'.hwpx',bytes)
   }
   await a.p.bringToFront()
   await a.f.locator('#pages .page').first().click({position:{x:340,y:345}})
   await keys(a,'End','Enter');await sync(a,b)
   await write(a,'ABC');await sync(a,b)
   await save('cell-before')
   const original=(await b.info()).semantic
   await keys(a,'Home','ArrowUp')
   const change=await propose(a,7,'안내서\nABCD')
   assert(change.cap.cellLocation)
   assert.equal(change.preview.before,'안내문\nABC')
   const result=await submit(a,await approve(a,change))
   assert(result.applied,JSON.stringify(result))
   await sync(a,b)
   assert.equal(await text(a),await text(b))
   assert((await text(b)).includes('ABCD'))
   const changed=(await b.info()).semantic
   await save('cell-after')
   await shot(b,'multi-cell-paragraph')
   await keys(a,'Control+z');await sync(a,b)
   assert.deepEqual((await b.info()).semantic,original)
   await keys(a,'Control+y');await sync(a,b)
   assert.deepEqual((await b.info()).semantic,changed)
   await save('cell-redo')
   ok('cell multiple paragraphs undo redo')
   return
 }
 if(process.env.RICH){
   const getInfo=async(c,i)=>(await c.info()).semantic.body[i]
   const readTitle=async()=> (await getInfo(a,0)).text
   const save=async n=>{
     const file=await raw('export',owner,await status())
     assert(file.ok,String(file.status))
     const bytes=Buffer.from(await file.arrayBuffer())
     assert.equal(sha(bytes),file.headers.get('x-sha'))
     writeFileSync(ev+'/'+n+'.hwpx',bytes)
   }
   const point=async(c,y)=>{
     await c.p.bringToFront()
     await c.f.locator('#pages .page').first().click({position:{x:160,y}})
   }
   // Peer changes the length of an earlier paragraph inside the same flow
   // while the author is in chat, first during drafting, then after approval.
   await point(a,217)
   const part=await select(a,4)
   assert.equal(part.read.text,'지원대상')
   await title(b);await write(b,'Q');await sync(a,b)
   const snap={snapshotId:part.cap.snapshotId}
   assert.equal((await a.req('readSelection',snap,part.o)).text,'지원대상')
   const draft=await a.req('previewEdits',{...snap,targetId:part.cap.targetId,replacement:'신청대상'},part.o)
   assert.equal(draft.before,part.read.text,JSON.stringify(draft))
   const decision=await approve(a,{...draft,preview:draft,o:part.o})
   await title(b);await write(b,'Y');await sync(a,b)
   const result=await submit(a,decision)
   assert(result.applied,JSON.stringify(result));await sync(a,b)
   assert((await readTitle()).startsWith('YQAlpha'))
   assert.equal((await getInfo(b,2)).text,'신청대상')
   await keys(a,'Control+z');await sync(a,b)
   assert.equal((await getInfo(b,2)).text,'지원대상')
   assert((await readTitle()).startsWith('YQAlpha'))
   ok('same flow earlier paragraph moved twice')
   await title(a)
   await sync(a,b)
   const initial=await getInfo(a,0),second=await getInfo(a,1)
   assert.notEqual(initial.chars[0].bold,initial.chars[7].bold)
   const count=[...initial.text].length+1+[...second.text].length
   await save('rich-before')
   await title(a)
   const {cap,read,o}=await select(a,count)
   assert.equal(read.text,initial.text+'\n'+second.text)
   ok('mixed two paragraphs',read.text)
   await reject(a,'previewEdits',{snapshotId:cap.snapshotId,targetId:cap.targetId,replacement:'한\n'.repeat(65)},o,'UNSUPPORTED_SELECTION')
   const replacement=initial.text.replace('Alpha','Gamma').replace('Beta','beta')+'\n□ 주요 운영 사항'
   const preview=await a.req('previewEdits',{snapshotId:cap.snapshotId,targetId:cap.targetId,replacement},o)
   assert.equal(preview.before,read.text,JSON.stringify(preview))
   const u=await approve(a,{...preview,preview,o})
   const st=await status(),applied=await submit(a,u)
   assert(applied.applied,JSON.stringify(applied));await sync(a,b)
   assert.equal((await status()).head,st.head+1)
   assert.equal((await readTitle())+'\n'+(await getInfo(b,1)).text,replacement)
   assert.deepEqual((await getInfo(b,0)).chars,initial.chars)
   assert.deepEqual((await getInfo(a,1)).properties,second.properties)
   await save('rich-after')
   await shot(a,'rich')
   await keys(a,'Control+z');await sync(a,b)
   assert.deepEqual(await getInfo(b,0),initial)
   assert.deepEqual(await getInfo(b,1),second)
   await keys(a,'Control+y');await sync(a,b)
   assert.equal((await readTitle())+'\n'+(await getInfo(b,1)).text,replacement)
   assert.deepEqual((await getInfo(a,0)).chars,initial.chars)
   await save('rich-redo')
   assert.equal(await text(a),await text(b))
   ok('mixed range undo redo')
   return
 }
 const body=await propose(a,5,'Gamma')
 assert(!(await text(b)).includes('Gamma'))
 const u=await approve(a,body)
 await reject(a,'applyProposal',{...u.args,approval:{...u.args.approval,proof:'bad'}},{...u.options,operationId:crypto.randomUUID()},'INVALID_APPROVAL')
 assert.deepEqual(await status(),initial)
 await check('apply',tickets.get(b.sessionId),{proof:u.args.approval.proof,proposalId:u.args.proposalId,operationId:u.options.operationId},409)
 await check('apply',tickets.get(a.sessionId),{proof:'bad',proposalId:u.args.proposalId,operationId:u.options.operationId},403)
 assert.deepEqual(await status(),initial)
 ok('wrong session and forged approval refused by room')
 const [one,two]=await Promise.all([submit(a,u),submit(a,u)])
 assert.equal(one.applied,true,JSON.stringify(one));assert.equal(two.applied,true,JSON.stringify(two))
 await sync(a,b)
 assert.equal((await status()).revision,initial.revision+1)
 assert((await text(b)).includes('Gamma'));assert.equal(await text(a),await text(b))
 assert.equal((await a.req('getOperation',{operationId:u.options.operationId})).status,'committed')
 ok('approved once & duplicate receipt',one.state.live)
 await keys(a,'Control+z');await sync(a,b);assert((await text(b)).includes('Alpha')&&(await text(b)).includes('Beta'))
 await keys(a,'Control+y');await sync(a,b);assert((await text(b)).includes('Gamma')&&(await text(b)).includes('Beta'))
 ok('undo redo preserves peer')
 const click=async(c,x,y)=>{await c.p.bringToFront();await c.f.locator('#pages .page').first().click({position:{x,y}})}
 await click(a,340,345)
 const cell=await propose(a,3,'안내서')
 assert(cell.cap.cellLocation,'cell info')
 const cApply=await approve(a,cell)
 assert.equal(cell.preview.before,'안내문')
 const cellResult=await submit(a,cApply)
 assert(cellResult.applied,JSON.stringify(cellResult));await sync(a,b)
 assert((await text(b)).includes('안내서'));assert.equal(await text(a),await text(b))
 await shot(b,'cell')
 ok('cell after chat focus',cellResult.state.live)
 await keys(a,'Control+z');await sync(a,b);assert(!(await text(b)).includes('안내서'))
 await keys(a,'Control+y');await sync(a,b);assert((await text(b)).includes('안내서'))
 ok('cell undo redo')
 for(const other of [false,true]){
   await click(a,340,345)
   const x=await propose(a,3,'VOID')
   assert.equal(x.preview.before,'안내서')
   const edit=await approve(a,x)
   if(other){await click(b,160,217);await keys(b,'End')}else {await click(b,340,345);await keys(b,'Home')}
   await write(b,other?'P':'T');await sync(a,b)
   const revision=await status()
   if(other){
     const rebased=await submit(a,edit)
     assert(rebased.applied,JSON.stringify(rebased));await sync(a,b)
     assert((await text(b)).includes('VOID')&&(await text(a)).includes('지원대상P'))
     await keys(a,'Control+z');await sync(a,b)
     assert((await text(a)).includes('안내서')&&(await text(b)).includes('지원대상P'))
     ok('other paragraph accepted, personal undo retains peer text')
     continue
   }
   const refused=await submit(a,edit)
   assert.equal(refused.error,'STALE_DOCUMENT',JSON.stringify(refused))
   await check('apply',tickets.get(a.sessionId),{proof:edit.args.approval.proof,proposalId:edit.args.proposalId,operationId:edit.options.operationId},409)
   assert.deepEqual(await status(),revision)
   assert(!(await text(a)).includes('VOID'))
   if(!other){
    assert((await text(a)).includes('T안내서'))
    await keys(b,'Control+z');await sync(a,b)
   }else assert((await text(a)).includes('안내서')&&(await text(a)).includes('P'))
   ok(other?'unrelated peer edit recapture':'same target stale',refused.error)
 }

 const save=async(st,name)=>{
   const beforePeers=(await a.live()).peers.length,resp=await raw('export',owner,st)
   if(!resp.ok)throw Error('export '+resp.status+' '+await resp.text())
   const data=Buffer.from(await resp.arrayBuffer())
   for(const h of ['room','source','generation','edition','head','revision'])assert.equal(resp.headers.get('x-'+h),String(st[h]))
   assert.equal(resp.headers.get('x-original'),'1');assert.equal(+resp.headers.get('content-length'),data.length)
   assert.equal(resp.headers.get('x-sha'),sha(data));assert.equal((await a.live()).peers.length,beforePeers)
   writeFileSync(ev+'/'+name+'.hwpx',data);ok(name,{bytes:data.length,sha:sha(data),head:st.head,peers:beforePeers})
   return data
 }
 const seed=await status()
 await check('export',tickets.get(a.sessionId),seed,403)
 const previous=await save(seed,'before')
 // A host persistence failure must not be interpreted as closing the room.
 await assert.rejects(async()=>writeFileSync(ev+'/before.hwpx/invalid-child',previous),{code:'ENOTDIR'})
 assert.deepEqual(await status(),seed)
 const retry=await raw('export',owner,seed)
 assert(retry.ok);assert.equal(sha(Buffer.from(await retry.arrayBuffer())),sha(previous))
 ok('host persistence cancelled before finish, re-export identical')

 // Lost HTTP response. Client can only query, never resubmit.
 await click(a,340,345)
 const x=await propose(a,3,'자료집')
 const y=await approve(a,x)
 drop()
 const accepted=await submit(a,y)
 assert(accepted.applied,JSON.stringify(accepted))
 await sync(a,b)
 const op={operationId:y.options.operationId}
 assert.equal((await a.req('getOperation',op)).status,'committed')
 await check('apply',tickets.get(a.sessionId),{proof:y.args.approval.proof,proposalId:y.args.proposalId,...op},200)
 const query={...op,edition:seed.edition,userId:a.userId}
 const next=await status()
 assert.equal(next.head,seed.head+1)
 assert.equal((await req('lookup',query)).status,'committed')
 assert.equal((await req('lookup',{...query,userId:b.userId})).status,'unknown')
 assert((await text(b)).includes('자료집'))
 ok('lost apply response resolved by query',op)
 await save(next,'after')
 const snap=await status()
 await a.p.setViewportSize({width:600,height:880})
 await a.p.locator('iframe').evaluate(e=>{e.hidden=true})
 await wait(120);await a.p.locator('iframe').evaluate(e=>{e.hidden=false})
 await wait(260);assert.equal((await a.live()).peers.length,2);assert.deepEqual(await status(),snap)
 await shot(a,'narrow');await a.p.setViewportSize({width:1340,height:960})
 ok('hide show resize no rejoin')
 const oldSocket=[...sockets][0]
 const old=await a.p.evaluate(()=>states.length)
 oldSocket.destroy()
 await until(async()=>await a.p.evaluate(old=>states.slice(old).some(x=>x.status==='reconnecting'),old),'disconnect')
 await until(async()=>(await a.live()).peers.length===2,'back')
 await sync(a,b);assert.equal((await a.req('getOperation',op)).status,'committed')
 ok('socket reconnect and exact receipt')
 await click(b,155,216);await keys(b,'End')
 const race=raw('export',owner,snap)
 await write(b,'K');await sync(a,b)
 const exported=await race
 if(exported.ok){
   const n=Buffer.from(await exported.arrayBuffer())
   assert.equal(+exported.headers.get('x-head'),snap.head);assert.equal(sha(n),exported.headers.get('x-sha'))
   writeFileSync(ev+'/race.hwpx',n)
 }else assert.equal(exported.status,409)
 await check('finish',owner,snap,409);await check('export',owner,snap,409)
 assert(!(await status()).closed)
 ok('N save vs N+1 edit, stale finish refused',{status:exported.status,head:(await status()).head})
 const final=await status();await save(final,'latest')
 const focusB=await text(b)
 await title(a)
 const pending=await propose(a,3,'OLD')
 const obsolete=await approve(a,pending)
 const ticket=tickets.get(a.sessionId)
 await req('revoke',{userId:a.userId})
 await until(async()=>(await a.live()).status==='revoked','editor revoke')
 await check('apply',ticket,{proof:obsolete.args.approval.proof,proposalId:pending.proposalId,operationId:obsolete.options.operationId},403)
 const rejected=await submit(a,obsolete);assert(rejected.error)
 await check('operation',ticket,op,403)
 await a.p.close()
 const reader=await enter(a.userId,'가람','viewer')
 await title(reader);await write(reader,'FAIL')
 assert.equal((await reader.state()).readonly,true);assert.deepEqual(await status(),final)
 assert.equal(await text(reader),focusB)
 ok('editor revoked and demoted',rejected.error)
 const wire=async(ticket,seed,check=true)=>{
   const pin=JSON.parse(readFileSync('runtime/asset-manifest.json')).app
   const s=new WS(url.replace('http','ws')+'/r/'+room+'/live',{origin:url})
   await once(s,'open')
   const reply=Promise.race([once(s,'message').then(([raw])=>JSON.parse(raw.toString())),once(s,'close').then(()=>null)])
   s.send(JSON.stringify({type:'enter',ticket,app:pin,fileSha:seed,last:0}))
   const m=await reply
   if(check)assert.equal(m.type,'ready');else assert.equal(m,null)
   return {s,m}
 }
 await wire(ticket,final.source,false)
 await reader.p.close()
 await until(async()=>(await b.live()).peers.length===1,'reader exit')
 const {s,m}=await wire(tickets.get(reader.sessionId),final.source)
 const denied=once(s,'close')
 s.send(JSON.stringify({type:'submit',room,edition:final.edition,action:{...m.log[0].action,id:m.actor+'.500',actor:m.actor,base:final.revision}}))
 const [closeCode]=await denied;assert.equal(closeCode,1008);assert.deepEqual(await status(),final)
 ok('revoked socket re-entry and direct reader submit denied',closeCode)
 await b.p.close();await restart()
 assert.deepEqual(await status(),final);assert.equal((await req('lookup',query)).status,'committed')
 await wire(tickets.get(b.sessionId),final.source,false)
 const back=await enter('alice','가람')
 await sync(back)
 assert.equal(await text(back),focusB)
 assert.equal((await back.req('getOperation',op)).status,'committed')
 ok('workspace restart, new session, durable history')
 await title(back)
 const fresh=await propose(back,3,'NOTNOW'),decision=await approve(back,fresh)
 const author=await wire(owner,final.source)
 const restore=await post('/r/'+room+'/shared/restore',owner,undefined,{'X-Session':room,'X-Source':final.source,'X-Edition':String(final.edition),'X-Revision':String(final.revision),'X-Link-Generation':String(final.generation),'X-Version':String(next.head),'X-Head':String(final.head)})
 assert.equal(restore.status,200,await restore.text())
 await until(async()=>(await back.live()).status==='restored','restored')
 author.s.close()
 const restored=await status()
 assert.notEqual(restored.edition,final.edition);assert.equal(restored.revision,next.revision)
 const invalid=await submit(back,decision);assert(invalid.error)
 await check('finish',owner,final,409)
 await check('apply',tickets.get(back.sessionId),{...decision.args},403)
 ok('restore fences earlier grant & approval',restored)
 const after=await enter('alice','가람')
 await sync(after)
 assert((await text(after)).includes('자료집')&&!(await text(after)).includes('NOTNOW'))
 await shot(after,'restored')
 await check('finish',owner,restored,200)
 await until(async()=>(await after.live()).status==='ended','ended')
 assert((await status()).closed)
 await check('admit',owner,{},410)
 ok('conditional finish, terminated grants')
}
