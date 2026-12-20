import {test} from 'node:test'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
const src=resolve(process.env.KIT||'server','runtime/src')
const {styleSources}=await import(src+'/live-replacement.js')
const {Model,operation,patches}=await import(src+'/live-model.js')
const {locateRange}=await import(src+'/live-range.js')
const sample=text=>new Model({p:text},{p:{head:{shape:1},chars:Array.from(text,(_,i)=>i%2+1),lines:text.split('\n').slice(1).map((_,i)=>({shape:10+i,meta:'keep'+i}))}})
const edit=(m,text)=>({...operation(m,'B','B.1',0,'p',0,m.visible('p').length,text),hostReceipt:'b'.repeat(64)})
test('unchanged anchored islands and Unicode graphemes',()=>{
 assert.deepEqual(styleSources('ABC','AXBC'),[0,0,1,2])
 assert.deepEqual(styleSources('가나다','라나다마'),[0,1,2,2])
 assert.deepEqual(styleSources('가👩‍💻나','가👩‍💻라'),[0,1,2,3,4])
 assert.deepEqual(styleSources('문법','문법'),[0,3])
})
test('4,000 approved scalars, one personal undo, no increase for other writes',()=>{
 const text='가'.repeat(4000),newText='나'.repeat(4000)
 const m=sample(text),op=edit(m,newText)
 const unapproved={...op};delete unapproved.hostReceipt
 assert.throws(()=>sample(text).apply(unapproved),/INVALID_TEXT/)
 assert.throws(()=>sample(text).apply(edit(m,newText+'X')),/INVALID_TEXT/)
 m.apply(op)
 assert.equal(m.texts().p,newText)
 m.apply(m.travel('B','B.2',1,false))
 assert.equal(m.texts().p,text)
 m.apply(m.travel('B','B.3',2,true))
 assert.equal(m.texts().p,newText)
})
test('64 paragraphs retain native paragraph markers, even inside a full flow',()=>{
 const full=Array(256).fill('가').join('\n'),next=Array(64).fill('달').join('\n')
 const m=sample(full),before=m.visible('p')
 m.apply({...operation(m,'B','B.1',0,'p',0,127,next),hostReceipt:'e'.repeat(64)})
 const after=m.visible('p')
 assert.equal(patches(before,after).length,64)
 assert(patches(before,after).every(p=>p.put==='달'))
 assert.deepEqual(after.filter(x=>x.after).map(x=>x.after),before.filter(x=>x.after).map(x=>x.after))
})
test('unchanged paragraph witness survives an earlier insertion, fences identical rewrites',()=>{
 const flow=n=>({byName:new Map([['p',{position:{kind:'body',sec:0,para:0},starts:[0,n+1],lengths:[n,3]}]])})
 const m=sample('abc\nxyz'),a={target:'p',first:1,last:1,start:1,end:2}
 const original=locateRange(flow(3),m,a)
 m.apply(operation(m,'B','B.1',0,'p',1,1,'Q'))
 const moved=locateRange(flow(4),m,a)
 assert.equal(moved.proof,original.proof)
 assert.equal(moved.from,original.from+1)
 m.apply(operation(m,'B','B.2',1,'p',6,7,'y'))
 assert.notEqual(locateRange(flow(4),m,a).proof,original.proof)
 assert.throws(()=>locateRange(flow(4),m,{...a,last:2}),/STALE_TARGET/)
})

test('one history entry handles an empty field and a peer write outside the batch',()=>{
 const m=new Model({a:'old',b:'',peer:'one'})
 const hostReceipt='c'.repeat(64)
 const second={...operation(m,'B','B.1#0',0,'b',0,0,'two'),hostReceipt}
 const op={...operation(m,'B','B.1',0,'a',0,3,'new'),hostReceipt,members:[second]}
 m.apply(op)
 assert.equal(m.seen.size,1)
 assert.equal(m.stack('B').length,1)
 m.apply(operation(m,'C','C.1',1,'peer',0,3,'ONE'))
 m.apply(m.travel('B','B.2',2,false))
 assert.deepEqual(m.texts(),{a:'old',b:'',peer:'ONE'})
 m.apply(m.travel('B','B.3',3,true))
 assert.deepEqual(m.texts(),{a:'new',b:'two',peer:'ONE'})
})
test('block members cannot come from a raw scalar action or hit the same cell twice',()=>{
 const m=new Model({a:'x',b:'y'})
 const main=operation(m,'B','B.1',0,'a',0,1,'X')
 const child=operation(m,'B','B.1#0',0,'b',0,1,'Y')
 assert.throws(()=>m.apply({...main,members:[child]}),/INVALID_BLOCK/)
 assert.throws(()=>m.apply({...main,hostReceipt:'0'.repeat(64),members:[{...child,target:'a'}]}),/INVALID_BLOCK/)
 assert.deepEqual(m.texts(),{a:'x',b:'y'})
})
test('paragraph creation, joining and undo retain original breaks and non-selected marks',()=>{
 const m=sample('abc\ndef\nghi'),orig=m.visible('p')
 const before=orig.map(a=>[a.value,a.shape,a.after])
 m.apply({...operation(m,'B','B.1',0,'p',1,6,'B\nC\nD'),hostReceipt:'1'.repeat(64)})
 assert.equal(m.texts().p,'aB\nC\nDf\nghi')
 assert.deepEqual(m.visible('p').slice(-5),orig.slice(-5))
 m.apply(m.travel('B','B.2',1,false))
 assert.deepEqual(m.visible('p').map(a=>[a.value,a.shape,a.after]),before)
 m.apply({...operation(m,'C','C.1',2,'p',1,6,'B'),hostReceipt:'2'.repeat(64)})
 assert.equal(m.texts().p,'aBf\nghi')
})
const grid=(n,len)=>{
 const targets=Array.from({length:n},(_,i)=>'cell'+i)
 const model=new Model(Object.fromEntries(targets.map(t=>[t,'가'.repeat(len)])))
 const byName=new Map(targets.map((t,i)=>[t,{position:{kind:'cell',cellPara:0,cell:i,sec:0,para:1,control:0},starts:[0],lengths:[len]}]))
 const block=targets.map((target,i)=>({target,row:i+1,column:1,rowSpan:1,columnSpan:1}))
 return extended=>locateRange({byName},model,{block,target:targets[0],extended})
}
test('large block is optional and bounded, including array encoding',()=>{
 const big=grid(128,60)
 assert.throws(()=>big(false),/STALE_TARGET/)
 assert.equal(big(true).parts.length,128)
 assert.throws(()=>grid(129,1)(true),/STALE_TARGET/)
 assert.equal(grid(2,4000)(true).text.length,8007)
 assert.throws(()=>grid(2,4001)(true),/STALE_TARGET/)
 assert.throws(()=>grid(128,61)(true),/STALE_TARGET/)
})
test('approval witness distinguishes text, structure, and group boundaries',()=>{
 const model=new Model({a:'x'}),flow={byName:new Map([['a',{position:{kind:'cell',cellPara:0,cell:0},starts:[0],lengths:[1]}]])}
 const box={target:'a',row:1,column:1,rowSpan:1,columnSpan:1}
 const witness=p=>locateRange(flow,model,{target:'a',block:[box],...p}).proof
 assert.equal(new Set([witness({}),witness({tableEdit:'row-add'}),witness({tableEdit:'col-add'}),witness({block:[{...box,group:1}]})]).size,4)
 assert.throws(()=>witness({block:[box,box]}),/STALE_TARGET/)
})
test('long cell keeps complete emoji and preserves surrounding runs',async()=>{
 const {cellSplice}=await import(src+'/live-range.js')
 const prefix='한'.repeat(5000),suffix='글'.repeat(5000)
 const original=prefix+'👩‍💻'+suffix,dst=prefix+'👩‍🎓'+suffix
 const {from,to,next}=cellSplice(original,dst)
 assert.deepEqual([from,to,next],[5000,5003,'👩‍🎓'])
 const m=sample(original)
 const op={...operation(m,'B','B.1',0,'p',from,to,next),hostReceipt:'0'.repeat(64)}
 m.apply(op)
 assert.equal(m.texts().p,dst)
 m.apply(m.travel('B','B.2',1,false))
 assert.equal(m.texts().p,original)
 assert.throws(()=>cellSplice(prefix,suffix),/EDIT_REFUSED/)
})
test('combined selection extends the read budget without weakening source proof',()=>{
 const block=[{target:'q',row:1,column:1,rowSpan:1,columnSpan:1,group:1}]
 const flow={byName:new Map([['q',{position:{kind:'cell',cellPara:0,cell:0},starts:[0],lengths:[5000]}]])}
 const stamp=(text,operations)=>locateRange(flow,new Model({q:text}),{target:'q',block,operations}).proof
 const s='가'.repeat(5000)
 assert.throws(()=>stamp(s,undefined),/STALE_TARGET/)
 assert.notEqual(stamp(s,[null]),stamp(s,['merge']))
 assert.notEqual(stamp(s,[null]),stamp('나'+s.slice(1),[null]))
})

const {tableContinuations}=await import(src+'/live-range.js')
const branch=(from,cell,operation='replace')=>({from,cell,operation})
test('table steps can follow the original and both outputs without absolute addresses',()=>{
 const refs=[branch(0,1,'row-add'),branch(1,1),branch(2,1)]
 assert.deepEqual(tableContinuations(refs,['A','B'],['row-add'],1),
   [{ref:refs[0]},{ref:refs[1],value:'A'},{ref:refs[2],value:'B'}])
})
test('table steps reject future or raw addresses, unapproved operations and extra values',()=>{
 const fail=(refs,values=[])=>assert.throws(()=>tableContinuations(refs,values,['split-row'],1),/EDIT_REFUSED/)
 fail([branch(2,1)],['x'])
 fail([branch(0,0)],['x'])
 fail([{...branch(1,1),target:'c1'}],['x'])
 fail([branch(0,1,'row-delete')])
 fail([{...branch(1,2,'merge'),through:1}])
 fail([branch(1,1)],['x','extra'])
 fail([branch(1,1)],['x\t'])
})
test('table steps share the original structural and replacement budgets',()=>{
 const refs=Array(15).fill(branch(0,1,'row-add'))
 assert.equal(tableContinuations(refs,[],['row-add'],1).length,15)
 assert.throws(()=>tableContinuations(refs,[],['merge','row-add'],3),/EDIT_REFUSED/)
 assert.throws(()=>tableContinuations([branch(1,1)],['x'],['row-add'],256),/EDIT_REFUSED/)
 assert.throws(()=>tableContinuations([branch(1,1)],['x'.repeat(4001)],['row-add'],1),/EDIT_REFUSED/)
})
test('delete steps require an explicit inclusive interval and carry no new text',()=>{
 for(const op of ['row-delete','col-delete']){
   const del={from:0,cell:1,through:3,operation:op}
   assert.deepEqual(tableContinuations([del],[],['row-add'],3),[{ref:del}])
   for(const bad of [{through:257},{through:0},{cell:4},{count:1},{through:1.1}]){
     assert.throws(()=>tableContinuations([{...del,...bad}],[],['row-add'],3),/EDIT_REFUSED/)
   }
   assert.throws(()=>tableContinuations([del],['x'],['row-add'],3),/EDIT_REFUSED/)
 }
})
test('only a matching fragment proof can address paragraphs next to a nested table',()=>{
 const m=sample('가나다')
 const field={fragment:true,position:{kind:'cell',sec:0,para:1,control:0,cell:1,cellPara:2},starts:[0],lengths:[3]}
 const flow={byName:new Map([['p',field]])}
 const c={target:'p',row:1,column:2,rowSpan:1,columnSpan:1,paragraphStart:3,paragraphCount:1}
 const r={target:'p',block:[c],operations:[null]}
 assert.equal(locateRange(flow,m,r).text,'["가나다"]')
 for(const change of [{paragraphStart:1},{paragraphCount:2},{paragraphStart:undefined}]){
   assert.throws(()=>locateRange(flow,m,{...r,block:[{...c,...change}]}),/STALE_TARGET/)
 }
 assert.throws(()=>locateRange(flow,m,{...r,operations:['merge']}),/STALE_TARGET/)
})
