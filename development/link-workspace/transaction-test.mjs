import {cover} from './command-coverage.mjs';
// Test the protocol with three independent native documents. In an assembled
// workspace, ONEDIT_FILE points to the synthetic 5x3 shared-edit fixture.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDocument} from './room-engine.mjs';
import {freshCredentials} from './room-access.mjs';
import {open,checkedExport,inspectFile,sha} from './source.mjs';
const src='./'+readFileSync('runtime.path','utf8').trim()+'/src/';
const {RhwpAdapter}=await import(src+'adapter.js');
const {Interaction}=await import(src+'interaction.js');
const {editAction,startFrame,executeEdit,advance,projectJournal}=await import(src+'live-edit.js');
const {operation,value}=await import(src+'live-model.js');
const {inspectEntities}=await import(src+'edit-entities.js');
const {bodyClipboardObjects}=await import(src+'object-clipboard.js');
const {transferable}=await import(src+'command-transfer.js');
const {commandRoots}=await import(src+'command-contract.generated.js');
const bytes=readFileSync(process.env.ONEDIT_FILE||'공동작성.hwpx');
const body='b0_0',cell='c0_5_0_4',peer='c0_5_0_7';
const add={type:'table-edit',operation:'row-add',fromTableKey:true};
const move={type:'paragraph-move',direction:1};
const bold={type:'char',props:{bold:true}};
const wire=v=>JSON.parse(JSON.stringify(v));
function lab(t,input=bytes){
  const bytes=input;
  const source=inspectFile(bytes),folder=mkdtempSync(join(tmpdir(),'witness-'));
  const room=createDocument(folder,{credentials:freshCredentials(2),source,expires:Date.now()+180000});
  const d=open(bytes),ordinary=open(bytes),a=new RhwpAdapter(ordinary),i=new Interaction(a);
  t.after(()=>{i.history.clear();d.free();ordinary.free();room.dispose();rmSync(folder,{recursive:true,force:true})});
  let frame=startFrame(source);
  const graph=()=>inspectEntities(d,frame);
  const point=(key,n=0)=>frame.flow.point(key,n);
  const caret=(key,n)=>({kind:'caret',focus:point(key,n)});
  const interval=(k,l,h)=>({kind:'text',anchor:point(k,l),focus:point(k,h)});
  const prepared=new WeakMap();
  const proc=(cmd,s,actor='A')=>{
    i.finishSelection(s);
    const op=wire(editAction(i,s,cmd,frame,actor,actor+'.'+(frame.model.seen.size+1)));
    if(cmd.type==='move-grip'){
      const drop=cmd.inline==='cell'?{
        position:{...graph().ids.get(cmd.to.id).position,offset:cmd.to.offset},dx:cmd.dx,dy:cmd.dy}:
        cmd.inline?point(cmd.to.target,cmd.to.offset):cmd;
      applyGripMove(i,s,cmd.sourcePage,drop);
    }else i.execute(cmd,cmd.type==='delete'&&cmd.confirmedCellTable!==undefined?i.capture():undefined);
    a.completeLocalBodyFlow();
    const r=executeEdit(d,frame,op);
    assert(r.changed);
    frame=r.frame;
    assert.equal(sha(checkedExport(d)),sha(checkedExport(ordinary)));
    const envelope=wire(op);
    prepared.set(envelope,cmd.type);
    return envelope;
  };
  const post=op=>{
    const committed=room.run({kind:'submit',joinedAt:0,actor:op.actor,action:wire(op)}).result.entry.action;
    if(op.type==='edit'&&prepared.has(op))cover(prepared.get(op));
    return committed;
  };
  const travel=(op,type='undo')=>post({actor:op.actor,id:op.actor+'.'+(room.log.length+1),
    group:op.group,type,target:op.target,base:room.log.length});
  const verify=(sameAsLocal=false)=>{
    const v=room.verify(),copy=open(v.bytes);
    try{
      if(sameAsLocal){
        assert.equal(v.sha,sha(checkedExport(d)));
        assert.equal(copy.pageCount(),ordinary.pageCount());
        for(let j=0;j<copy.pageCount();j++)assert.equal(copy.getPageText(j),ordinary.getPageText(j));
      }
    }finally{copy.free()}
    const before=room.texts;
    room.restart();
    assert.deepEqual(room.texts,before);
    assert.equal(room.verify().sha,v.sha);
    return v.sha;
  };
  return {get frame(){return frame},source,graph,proc,post,point,caret,interval,room,d,a,i,travel,verify};
}
function paragraph(g,n){return g.paragraph({kind:'body',sec:0,para:n,offset:0})}
test('only the ordinary command type determines the closed transfer grammar',()=>{
  assert(Object.keys(commandRoots).length>40);
  for(const cmd of [move,add,bold,{type:'delete-word',backward:true},{type:'paragraph-list',list:{mode:'Bullet'}}]){
    assert(transferable(cmd));assert(!transferable({...cmd,extra:true}));
  }
  for(const v of [null,{type:'unknown'},{type:'constructor'},Object.create(move),
    {type:'paragraph-move',direction:2},{type:'table-edit',operation:'replace-everything'},
    {type:'char',props:{bold:NaN}},JSON.parse('{"type":"char","props":{"__proto__":true}}'),
    {type:'insert',text:'\ud800'},{type:'insert',text:'가'.repeat(100001)}])assert(!transferable(v));
});
for(const [cmd,where] of [
  [add,cell],[{type:'table-edit',operation:'col-add'},cell],
  [{type:'table-edit',operation:'row-delete'},cell],[{type:'table-edit',operation:'col-delete'},cell],
  [{type:'page-break'},body],[{type:'paragraph-list',list:{mode:'Bullet'}},body],
  [{type:'delete-word',backward:false},body],[{type:'delete-line-end'},body]
])test('ordinary / local / server / reopened / recovered: '+(cmd.operation||cmd.type),t=>{
  const q=lab(t),offset=where===body?q.frame.flow.byName.get(body).starts[1]+1:0;
  const prev=q.graph(),ref=paragraph(prev,4);
  const op=q.proc(cmd,q.caret(where,offset));
  assert.equal(op.record.v,1);
  assert.equal(op.record.focus,prev.paragraph(where===body?{kind:'body',sec:0,para:1,offset:0}:q.source.keys[where]).id);
  assert.equal(q.graph().ids.get(ref.id).handle,ref.handle);
  if(cmd.type.startsWith('delete-'))assert(q.frame.model.fields.has(body));
  q.post(op);const saved=q.verify(true);q.travel(op);assert.deepEqual(q.room.texts,q.source.seed);
  q.travel(op,'redo');assert.equal(q.verify(),saved);
});
test('a stale write follows the same cell through row insertion, user undo and redo',t=>{
  const q=lab(t),prev=q.graph(),v=q.frame.model.visible(peer),id=prev.paragraph(q.point(peer)).parent.id;
  const second=operation(q.frame.model,'B','B.1',0,peer,0,0,'정');
  const first=q.proc(add,q.caret(cell));
  const after=q.graph(),c=after.paragraph(q.point(peer)).parent;
  assert.equal(c.id,id);assert.equal(c.slot,10);
  assert.equal(after.ids.size,after.nodes.length);assert.equal(new Set(c.parent.children.map(e=>e.id)).size,18);
  assert(!prev.ids.has(c.parent.children[7].id));
  assert.deepEqual(q.frame.model.visible(peer).map(a=>a.id),v.map(a=>a.id));
  q.post(first);q.post(second);const sha=q.verify();
  q.travel(first);assert.equal(q.room.texts[peer],'정'+q.source.seed[peer]);q.verify();
  q.travel(first,'redo');assert.equal(q.verify(),sha);
  q.travel(second);assert.equal(q.room.texts[peer],q.source.seed[peer]);q.verify();
});
test('a rich edit at a rebased cell survives selective undo without using its old ordinal',t=>{
  const q=lab(t),first=q.proc(add,q.caret(cell));q.post(first);
  const next=q.proc(bold,q.interval(peer,0,2),'B');assert.equal(next.pin.focus,next.record.focus);
  q.post(next);const h=q.verify(true);q.travel(first);q.verify();
  const reopened=open(q.room.verify().bytes);
  try{assert(JSON.parse(reopened.getCellCharPropertiesAt(0,5,0,7,0,0)).bold)}finally{reopened.free()}
  q.travel(first,'redo');assert.equal(q.verify(),h);
});
test('identical empty cells are distinct, removed owners and dependencies never retarget',t=>{
  const q=lab(t);
  const first=q.proc(add,q.caret(cell));q.post(first);
  const inserted=[...q.frame.flow.byName].filter(([k])=>k.startsWith('c~'));
  assert.equal(inserted.length,3);
  const writes=inserted.map(([k],i)=>operation(q.frame.model,'B','B.'+(i+1),1,k,0,0,String(i)));
  q.post(writes[1]);
  const h=q.verify();assert.throws(()=>q.travel(first),/EDIT_REFUSED/);
  assert.equal(q.verify(),h);q.travel(writes[1]);q.travel(first);
  assert.throws(()=>q.post(writes[0]),/STALE_TARGET/);q.verify();
});
test('paragraph permutation preserves marks, endpoints and concurrent input at the trailing edge',t=>{
  const q=lab(t),lines=q.source.seed[body].split('\n'),prev=q.graph(),start=q.frame.flow.byName.get(body).starts[1];
  const offset=start+[...lines[1]].length;
  const second=operation(q.frame.model,'B','B.1',0,body,offset,offset,'끝');
  const first=q.proc(move,q.caret(body,start+1));q.post(first);
  assert.equal(first.record.moved,2);assert.equal(first.record.added+first.record.retired,0);
  assert.equal(paragraph(q.graph(),2).id,paragraph(prev,1).id);
  q.post(second);assert.equal(q.room.texts[body].split('\n')[2],lines[1]+'끝');
  const h=q.verify();q.travel(first);assert.equal(q.room.texts[body].split('\n')[1],lines[1]+'끝');
  q.verify();q.travel(first,'redo');assert.equal(q.verify(),h);
});
test('paragraph command after a peer move remains linked to its paragraph on personal undo',t=>{
  const q=lab(t),start=q.frame.flow.byName.get(body).starts[1],prior=paragraph(q.graph(),1);
  const first=q.proc(move,q.caret(body,start+1));q.post(first);
  const newStart=q.frame.flow.byName.get(body).starts[2];
  const second=q.proc({type:'char',props:{bold:false}},q.interval(body,newStart,newStart+2),'B');q.post(second);
  assert.equal(second.record.focus,prior.id);
  const h=q.verify(true);q.travel(first);
  const d=open(q.room.verify().bytes);
  try{assert.equal(JSON.parse(d.getCharPropertiesAt(0,1,0)).bold,false)}finally{d.free()}
  q.travel(first,'redo');assert.equal(q.verify(),h);
});
test('scalar newline identity is anchored to its atom and untouched table IDs follow the host',t=>{
  const q=lab(t),before=q.graph(),c=before.paragraph(q.point(cell));
  const ins=operation(q.frame.model,'A','A.1',0,body,2,2,'\n');
  const r=advance(q.d,q.frame,ins),g=inspectEntities(q.d,r);
  assert.equal(paragraph(g,1).id,'f/b0_0/A.1:0');
  assert.equal(paragraph(g,2).id,paragraph(before,1).id);
  assert.equal(g.ids.get(c.id).position.para,6);
  const restore=advance(q.d,r,r.model.travel('A','A.2',1,false));
  assert.deepEqual(inspectEntities(q.d,restore).nodes.map(e=>e.id),before.nodes.map(e=>e.id));
});
const pic={type:'picture',change:{action:'insert',placement:'inline',width:2400,height:2400,file:{
    naturalWidth:1,naturalHeight:1,extension:'png',
    bytes:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOQDOoGAAF+APeonsVQAAAAAElFTkSuQmCC','base64')}}};
test('object reference survives an earlier clone in the catalogue, duplicate IDs never enter the file',t=>{
  const q=lab(t),choose=n=>{
    const {sec,para,anchor,control}=bodyClipboardObjects(q.a)[n];
    return {kind:'object',control,focus:{kind:'body',sec,para,offset:anchor}};
  };
  const op=q.proc(pic,q.caret('b0_6',2));q.post(op);
  const old=choose(0),id=q.graph().object(old.focus.sec,old.focus.para,old.control).id;
  const clip=q.i.copyClipboard(old);
  q.post(q.proc({type:'paste',text:clip.text,structured:clip.structured},q.caret(body,1),'B'));
  const next=choose(1),g=q.graph();
  assert.equal(g.object(next.focus.sec,next.focus.para,next.control).id,id);
  const r=q.proc({type:'picture',change:{action:'properties',width:3400,height:3400}},next);
  assert.equal(r.drawing.items[0].id,id);q.post(r);q.verify(true);
});
test('forged destination, update or transaction summary never publishes; cold replay also verifies effects',t=>{
  const q=lab(t),zero=q.room.verify().sha,op=q.proc(add,q.caret(cell));
  for(const override of [{scope:'a'.repeat(64)},{effect:'f'.repeat(64)},{owners:'b'.repeat(64)},
    {added:0},{focus:'not-the-owner'},{within:2},{checkCopy:false},{extra:true}]){
    const forged={...op,record:{...op.record,...override}};
    assert.throws(()=>q.post(forged),/STALE_TARGET|EDIT_REFUSED/);
    assert.equal(q.room.log.length,0);
    assert.equal(q.room.verify().sha,zero);
  }
  const copy=open(bytes);
  try{assert.throws(()=>projectJournal(copy,q.source,[{...op,record:{...op.record,effect:'0'.repeat(64)}}]),/TRANSACTION_MISMATCH/)}
  finally{copy.free()}
  q.post(op);q.verify(true);
});
test('disjoint concurrent formatting, strict origin proof, idempotence and restored effective result',t=>{
  const q=lab(t),other=open(bytes);
  t.after(()=>other.free());
  const italic={type:'char',props:{italic:true}},blue={type:'char',props:{textColor:'#003366'}};
  const second=wire(editAction(q.i,q.interval(peer,0,2),blue,q.frame,'B','B.1'));
  executeEdit(other,q.frame,second);
  const first=q.proc(italic,q.interval('b0_6',0,2));q.post(first);
  const previous=q.verify();
  assert.throws(()=>q.post({...second,committed:second.record}),/INVALID_RECEIPT/);
  for(const k of ['scope','inputs','effect','owners']){
    assert.throws(()=>q.post({...second,record:{...second.record,[k]:'8'.repeat(64)}}),/EDIT_REFUSED/);
    assert.equal(q.room.verify().sha,previous);
  }
  const accepted=q.post(second);
  assert.ok(accepted.committed);
  assert.deepEqual(accepted.record,second.record);
  assert.notEqual(accepted.committed.effect,second.record.effect);
  assert.deepEqual(q.post(second),accepted);assert.equal(q.room.log.length,2);
  q.i.finishSelection(q.interval(peer,0,2));q.i.execute(blue);q.a.completeLocalBodyFlow();
  const saved=q.verify();assert.equal(sha(checkedExport(q.a.doc)),saved);
  q.travel(first);q.verify();
  const copy=open(q.room.verify().bytes);
  try{
    assert(!JSON.parse(copy.getCharPropertiesAt(0,6,0)).italic);
    assert.equal(JSON.parse(copy.getCellCharPropertiesAt(0,5,0,7,0,0)).textColor,'#003366');
  }finally{copy.free()}
  q.travel(first,'redo');assert.equal(q.verify(),saved);
  q.travel(second);assert.equal(q.verify(),previous);
});
test('concurrent native changes on the same paragraph cannot claim independent effects',t=>{
  const q=lab(t),other=open(bytes);
  t.after(()=>other.free());
  const second=wire(editAction(q.i,q.interval(peer,0,2),bold,q.frame,'B','B.1'));
  executeEdit(other,q.frame,second);
  const first=q.proc({type:'char',props:{italic:true}},q.interval(peer,0,2));q.post(first);
  const before=q.verify();assert.throws(()=>q.post(second),/EDIT_REFUSED|STALE_TARGET/);
  assert.equal(q.verify(),before);assert.equal(q.room.log.length,1);
});

const {captureFormatCopy}=await import(src+'format-copy.js');
const {clipboardMarkdown}=await import(src+'clipboard-markdown.js');
const {applyGripMove,handleObjects}=await import(src+'object-handles.js');
const {packBinary,unpackBinary,maxFrame}=await import(src+'command-payload.js');
const {MAX_CLIPBOARD_BYTES,clipboardEnvelope}=await import(src+'clipboard-envelope.js');
function complete(q,op){
  q.post(op);
  const result=q.verify(true);
  q.travel(op);q.verify();
  q.travel(op,'redo');assert.equal(q.verify(true),result);
}
for(const [label,text,where] of [
  ['body','제목 **공개** 일정',body],['cell','표 **내용**',cell],
  ['outline','## 보고서\n\n□ **구분**\n\n - 예시','b0_6'],
  ['GFM table','| 주요 | 실적 |\n| --- | --- |\n| 지역 | 14 |','b0_6']
])test('ordinary and shared markdown: '+label,t=>{
  const q=lab(t);
  const cmd={type:'paste',text,markdown:clipboardMarkdown(text)};
  assert(cmd.markdown);
  const op=q.proc(cmd,q.caret(where,where==='b0_6'?0:1));
  assert.deepEqual(op.command,{type:'paste',text,markdown:true,...(where==='b0_6'?{stablePages:true}:{})});
  complete(q,op);
});
test('HTML paste sends only the selected fragment and runs the same converter',t=>{
  const q=lab(t),fragment='<p><strong>예시</strong></p>';
  const html='<html><body>이전<!--StartFragment-->'+fragment+'<!--EndFragment-->다음</body></html>';
  const op=q.proc({type:'paste',text:'예시',html},q.caret(body,1));
  assert.equal(op.command.html,fragment);
  complete(q,op);
});
test('clipboard input refuses executable markup and forged plans before publication',t=>{
  const q=lab(t),s=q.caret(body,1);
  for(const payload of [{html:'<script>1</script>'},{html:'<style>a{}</style>'},
    {markdown:{blocks:[]}},{structured:'{"payload":"unrecognized"}'}]){
    assert.throws(()=>editAction(q.i,s,{type:'paste',text:'시험',...payload},q.frame,'A','A.1'));
  }
  assert(!transferable({type:'paste',text:'시험',markdown:{blocks:[]}}));
  assert.equal(q.room.log.length,0);q.verify(true);
});
for(const mode of ['char','paragraph','both'])test('bind format source locally: '+mode,t=>{
  const q=lab(t);
  if(mode!=='char')q.post(q.proc({type:'paragraph',props:{alignment:'center'}},q.caret(body,1)));
  q.i.finishSelection(q.caret(body,1));
  const sample=captureFormatCopy(q.i,mode);
  const k=q.frame.flow.byName.get(body).starts[2];
  const op=q.proc({type:'format-copy',sample},q.interval(body,k,k+3));
  assert(!Object.hasOwn(op.command.sample,'documentId'));
  assert(!Object.hasOwn(op.command.sample,'character'));
  const invalid=wire(op);invalid.command.sample.signature='0'.repeat(64);
  const before=q.verify();assert.throws(()=>q.post(invalid));assert.equal(q.verify(),before);
  complete(q,op);
});
test('new section in front of an existing trailing section keeps its identity',t=>{
  const q=lab(t),cmd={type:'paper',change:{scope:'new-section',marginLeft:6400}};
  q.post(q.proc(cmd,q.caret(body,q.frame.flow.byName.get(body).starts[3]+1)));
  const last=q.graph().nodes.find(n=>n.kind==='sec'&&n.slot===1).id;
  const op=q.proc(cmd,{kind:'caret',focus:{kind:'body',sec:0,para:1,offset:1}});
  assert.equal(q.graph().nodes.find(n=>n.kind==='sec'&&n.slot===2).id,last);
  complete(q,op);
});
for(const where of [body,cell])test('soft line break is distinct from paragraph split: '+where,t=>{
  const q=lab(t),s=q.caret(where,1);
  const op=q.proc({type:'break',soft:true},s);
  assert.equal(q.frame.flow.byName.get(where).starts.length,q.source.seed[where].split('\n').length);
  assert.equal(q.frame.flow.text(q.d,where)[1],'\u2028');
  complete(q,op);
});
test('text delete over the table block is not an atom deletion',t=>{
  const q=lab(t),s={kind:'cells',anchor:q.point(cell),focus:q.point(peer),phase:2};
  complete(q,q.proc({type:'delete',backward:false},s));
});
test('equal height after a real resize',t=>{
  const q=lab(t),s={kind:'cells',anchor:q.point(cell),focus:q.point(peer),phase:2};
  q.post(q.proc({type:'resize',nativeTrackKeys:true,trackBoundary:true,nativeTrackStepKey:true,
    width:0,height:300},{...s,anchor:q.point(peer)}));
  complete(q,q.proc({type:'cell-equal',axis:'height'},s));
});
for(const cmd of [{type:'table-object',action:'transpose'},
  {type:'table-object',action:'pagination',props:{treatAsChar:true}}])
  test('checked shared table operation: '+cmd.action,t=>{
    const q=lab(t);
    complete(q,q.proc(cmd,{kind:'table',focus:q.point(cell)}));
  });
test('binary submit/receipt boundaries, companion body and malformed frames',()=>{
  const send=command=>({type:'submit',action:{type:'edit',id:'A.1',actor:'A',command}});
  const photo=n=>send({type:'picture',change:{action:'insert',file:{bytes:Buffer.alloc(n,63).toString('base64')}}});
  const big=photo(MAX_CLIPBOARD_BYTES);
  const frame=packBinary(big);assert(frame.length<=maxFrame);
  assert.deepEqual(unpackBinary(frame,'submit'),big);
  assert.throws(()=>packBinary(photo(MAX_CLIPBOARD_BYTES+1)));
  assert.throws(()=>unpackBinary(frame,'commit'));
  assert.throws(()=>unpackBinary(frame.subarray(0,-1),'submit'));
  const excess=photo(400000);
  excess.action.pad='a'.repeat(128*1024);
  assert.throws(()=>packBinary(excess));
  const fields={...clipboardEnvelope(Buffer.alloc(430000,22),{scope:'nested'}),cellBlockContent:'MTIz'};
  const c=send({type:'paste',text:'셀',structured:JSON.stringify(fields)});
  const msg={type:'commit',entry:{seq:1,action:c.action}};
  const encoded=packBinary(msg);
  assert.deepEqual(unpackBinary(encoded,'commit'),msg);
  assert.throws(()=>unpackBinary(encoded.subarray(0,-3),'commit'));
  const tampered=encoded.slice();new DataView(tampered.buffer).setUint32(4,0xffffffff);
  assert.throws(()=>unpackBinary(tampered,'commit'));
  assert(!packBinary(photo(48)));
});
for(const [file,index,same] of [
  ['inline',0],['nested',0],['nested',1],['float',1,true],['float',1],['deep',1],['deep',2]
])test('grip preserves the complete table across replay: '+file+' level '+(index+1)+(same?' same owner':''),t=>{
  const input=readFileSync(join(process.env.ONEDIT_TABLE_FIXTURES,file+'.hwpx'));
  const q=lab(t,input),item=handleObjects(q.i)[index],s=item.selection;
  const sourcePage=item.boxes[0].page;
  const cmd={type:'move-grip',sourcePage},inside=q.graph().paragraph(s.focus);
  if(index){
    const origin=q.graph().paragraph(s.focus);
    const dest=same?origin.parent.parent.parent:q.graph().paragraph(q.point(index===2?'c0_5_0_0_0_0_2':'c0_5_0_3'));
    Object.assign(cmd,{inline:'cell',to:{id:dest.id,stamp:dest.stamp,offset:0},dx:10,dy:10});
  }else Object.assign(cmd,item.inline?{inline:true,to:{target:'b0_6',offset:0}}:
    {inline:false,page:0,x:92,y:item.boxes[0].y+12});
  const op=q.proc(cmd,s);
  if(index){
    const invalid=wire(op);invalid.command.to.stamp='changed';
    const before=q.verify();assert.throws(()=>q.post(invalid));assert.equal(before,q.verify());
    invalid.command.to={id:inside.id,stamp:inside.stamp,offset:0};
    assert.throws(()=>q.post(invalid));assert.equal(q.verify(),before);
  }
  complete(q,op);
});
test('bounded literal paste shares scalar IDs and preserves the rich/large paste route',async()=>{
  const {usesAtomStream,inputText}=await import(src+'command-transaction.js');
  const s={kind:'caret',focus:{kind:'body',sec:0,para:1,offset:0}};
  const simple=(text,opts={})=>usesAtomStream({type:'paste',text,...opts},s);
  assert.equal(inputText('가\r\n나\r다\n'),'가\n나\n다\n');
  assert(simple('가\r\n나')&&simple('가\r나')&&simple('가\n나'));
  assert(simple('🦊'.repeat(1024))&&simple('\r\n'.repeat(64)));
  for(const text of ['\r\n'.repeat(65),'🦊'.repeat(1025),'\t','\x00','\u2028','\u2029','\ud800'])assert(!simple(text));
  for(const opts of [{html:'<p>가</p>'},{structured:'{}'},{markdown:{}},{responseSpacing:{}},{mixedPicture:{}}])
    assert(!simple('가\n나',opts));
});
for(const key of ['b0_6',cell])test('literal CRLF paste matches ordinary save and survives replay: '+key,async t=>{
  const {inputText}=await import(src+'command-transaction.js');
  const q=lab(t),text='가\r\n나',before=q.source.seed[key];
  q.i.finishSelection(q.caret(key,1));q.i.execute({type:'paste',text});q.a.completeLocalBodyFlow();
  const op=operation(q.frame.model,'A','A.1',0,key,1,1,inputText(text));
  q.post(op);
  assert.equal(q.room.texts[key],before.slice(0,1)+'가\n나'+before.slice(1));
  const after=q.verify();
  assert.equal(after,sha(checkedExport(q.a.doc)));
  q.travel(op);
  assert.deepEqual(q.room.texts,q.source.seed);
  q.travel(op,'redo');
  assert.equal(q.verify(),after);
});

const {searchMatches}=await import(src+'search-edit.js');
function replacements(q,mode='document',text='사업'){
  const query='업무',sensitive=true,includeCells=true;
  const {matches}=searchMatches(q.a,query,sensitive,includeCells);
  assert(matches.some(m=>m.start.kind==='cell')&&matches.some(m=>m.start.kind==='body'));
  return {type:'replace-matches',query,sensitive,includeCells,mode,text,matches};
}
function cycle(q,op){
  q.post(op);const saved=q.verify(true);
  q.travel(op);assert.deepEqual(q.room.texts,q.source.seed);
  q.travel(op,'redo');assert.equal(q.verify(),saved);
}
for(const mode of ['one','ranges','document'])test('find / '+mode+' is one reversible operation across all replicas',t=>{
  const q=lab(t),cmd=replacements(q,mode,mode==='one'?'':'사업');
  if(mode!=='document')cmd.matches=cmd.matches.filter(m=>m.start.kind==='cell').slice(0,1);
  const {start,end}=cmd.matches[0],s=mode==='one'?{kind:'text',anchor:end,focus:start}:q.caret(body,0);
  cycle(q,q.proc(cmd,s));
  const h='c0_5_0_1';
  assert.equal(q.room.texts[h],q.source.seed[h].replace('업무',cmd.text));
  assert.equal(q.room.texts[body],mode==='document'?q.source.seed[body].replaceAll('업무',cmd.text):q.source.seed[body]);
});
test('a changed search hit cannot silently redirect a reviewed bulk replacement',t=>{
  const q=lab(t),h='c0_5_0_1';
  const b=operation(q.frame.model,'B','B.1',0,h,0,0,'추가');
  const a=q.proc(replacements(q),q.caret(body,0));
  q.post(b);const saved=q.verify();
  assert.throws(()=>q.post(a));assert.equal(q.verify(),saved);
  assert.equal(q.room.texts[h],'추가'+q.source.seed[h]);
  assert.equal(q.room.texts[body],q.source.seed[body]);
});
test('reject repeated, unbound, misaligned and oversized search spans without partial edits',t=>{
  const q=lab(t),a=q.proc(replacements(q),q.caret(body,0)),before=q.verify();
  for(const mutate of [
    c=>c.matches.push(c.matches[0]), c=>c.matches[0].owner='missing',
    c=>c.matches.at(-1).offsets.pop(), c=>c.matches[0].offsets[0]++,
    c=>c.text='가'.repeat(70000)
  ]){
    const bad=wire(a);mutate(bad.command);
    assert.throws(()=>q.post(bad));assert.equal(q.verify(),before);
  }
  q.post(a);q.verify(true);
});
test('one properties dialog changes cell and table together or neither',t=>{
  const q=lab(t),s=q.caret(peer,0),before=sha(checkedExport(q.a.doc));
  const cmd={type:'cell',props:{verticalAlign:2},placement:{treatAsChar:true}};
  q.i.finishSelection(s);
  assert.throws(()=>q.i.execute({...cmd,placement:{treatAsChar:false,pageBreak:9}}));
  assert.equal(sha(checkedExport(q.a.doc)),before);assert.equal(q.i.history.undoDepth,0);
  cycle(q,q.proc(cmd,s));
});
test('new nested hosts expose only the adjacent text and keep it across a new room',t=>{
  const q=lab(t),p=q.point(peer);
  const op=q.proc({type:'insert-table',rows:2,cols:2},{kind:'cells',phase:1,anchor:p,focus:p});
  cycle(q,op);
  const fresh=lab(t,checkedExport(q.d)),key=Object.keys(fresh.source.seed).find(k=>fresh.source.seed[k]===q.source.seed[peer]);
  assert(key&&fresh.source.keys[key].fragment);assert.equal(fresh.point(key).cellPara,1);
  const saved=fresh.verify();
  const unsafe=operation(fresh.frame.model,'B','B.1',0,key,0,0,'\n');
  assert.throws(()=>fresh.post(unsafe));assert.equal(fresh.verify(),saved);
  const b=operation(fresh.frame.model,'B','B.1',0,key,0,0,'재');
  fresh.post(b);assert.equal(fresh.room.texts[key],'재장비 점검');
  fresh.verify();fresh.travel(b);assert.equal(fresh.verify(),saved);
});
test('one-page fit binds both the reviewed source and layout, without accepting a newer peer revision',async t=>{
  const q=lab(t,readFileSync(join(process.env.ONEDIT_TABLE_FIXTURES,'fit.hwpx')));
  const {previewPageFit}=await import(src+'page-fit.js');
  const candidate=await previewPageFit(q.a);
  assert.equal(candidate.report.adjusted,true);
  let cmd;
  candidate.apply({adapter:q.a,capture:()=>({}),execute:c=>{cmd=c}});
  assert.equal(cmd.type,'fit-one-page');
  const concurrent=operation(q.frame.model,'B','B.1',0,body,0,0,'새');
  const op=q.proc(cmd,q.caret(body,0)),baseline=q.verify();
  for(const name of ['source','layout']){
    const invalid=wire(op);invalid.command[name]='0'.repeat(64);
    assert.throws(()=>q.post(invalid));assert.equal(q.verify(),baseline);
  }
  const peerRoom=lab(t,readFileSync(join(process.env.ONEDIT_TABLE_FIXTURES,'fit.hwpx')));
  peerRoom.post(concurrent);const saved=peerRoom.verify();
  assert.throws(()=>peerRoom.post(op));assert.equal(peerRoom.verify(),saved);
  cycle(q,op);
});

test('text beside a picture is bound to its host, unapproved changes are detected on export',t=>{
  const q=lab(t);
  q.post(q.proc(pic,q.caret('b0_6',2)));
  const before=q.verify(true);
  const fresh=lab(t,checkedExport(q.d));
  const s={kind:'caret',focus:{kind:'body',sec:0,para:6,offset:3}};
  const op=fresh.proc({type:'insert',text:'후속'},s);
  assert.equal(op.target,'@body');
  const bad=wire(op);bad.pin.focus=paragraph(fresh.graph(),1).id;
  assert.throws(()=>fresh.post(bad));assert.equal(fresh.verify(),before);
  fresh.post(op);const after=fresh.verify(true);
  const {flow,model}=fresh.frame;
  fresh.source.checkedContent(fresh.d,true,flow,model);
  const copy=open(checkedExport(fresh.d));
  try{
    copy.insertText(0,6,0,'변조');
    assert.throws(()=>fresh.source.checkedContent(copy,true,flow,model),/ROUNDTRIP_DRIFT/);
  }finally{copy.free()}
  fresh.travel(op);assert.equal(fresh.verify(),before);
  fresh.travel(op,'redo');assert.equal(fresh.verify(),after);
});
test('confirmed adjacent deletion requires the same control and a current confirmation',t=>{
  const q=lab(t),p=q.point(peer);
  q.post(q.proc({type:'insert-table',rows:2,cols:2},{kind:'cells',phase:1,anchor:p,focus:p}));
  const before=q.verify(true);
  const s={kind:'caret',focus:{...p,cellPara:0,offset:0},afterCellTable:0};
  const cmd={type:'delete',backward:true,confirmedCellTable:0};
  q.i.finishSelection(s);
  assert.throws(()=>q.i.execute(cmd));
  const op=q.proc(cmd,s);
  const bad=wire(op);bad.command.confirmedCellTable=1;
  assert.throws(()=>q.post(bad));assert.equal(q.verify(),before);
  q.post(op);const removed=q.verify(true);
  q.travel(op);assert.equal(q.verify(),before);
  q.travel(op,'redo');assert.equal(q.verify(),removed);
});
test('merged alignment is never a substitute for an ordinary or protected cell command',t=>{
  for(const fixture of [bytes,readFileSync(join(process.env.ONEDIT_TABLE_FIXTURES,'protect.hwpx'))]){
    const q=lab(t,fixture),before=q.verify(),s=q.caret(peer);
    if(fixture!==bytes)s.focus={...s.focus,cell:0};
    const cmd={type:'cell',props:{verticalAlign:2},mergedVertical:true};
    q.i.finishSelection(s);
    assert.throws(()=>q.i.execute(cmd,q.i.capture()));
    assert.throws(()=>q.post(editAction(q.i,s,cmd,q.frame,'A','A.1')));
    assert.equal(q.verify(),before);assert.equal(q.i.history.undoDepth,0);
  }
});

for(const target of ['b0_0','b0_6','c0_5_0_4'])test('insertion style matches ordinary typing and paste at run edges in '+target,t=>{
  const seed=open(bytes),host=inspectFile(bytes),p=host.keys[target];
  const n=[...host.seed[target].split('\n')[0]].length;
  let input;
  try{
    // The first paragraph also starts after a real section/column run.
    if(p.kind==='body')seed.setCharShapeId(p.sec,p.para,1,n,5);
    else seed.setCharShapeIdInCell(p.sec,p.para,p.control,p.cell,0,1,n,5);
    input=checkedExport(seed);
  }finally{seed.free()}
  for(const source of ['insert','paste']){
    for(const [from,to] of [[0,0],[0,1],[1,2],[1,n],[0,n]]){
      const q=lab(t,input);
      const text=from===to?'\t':'한';
      const s=from===to?q.caret(target,from):q.interval(target,from,to);
      const op=operation(q.frame.model,'A','A.1',0,target,from,to,text,undefined,source);
      q.i.finishSelection(s);q.i.execute({type:source,text});q.a.completeLocalBodyFlow();
      const expected=sha(checkedExport(q.a.doc));
      q.post(op);
      const actual=q.room.verify();
      assert.equal(actual.sha,expected,[source,target,from,to].join(' '));
      if(from===0&&to===n){
        q.travel(op);
        const restored=open(q.room.verify().bytes);
        try{
          assert.equal(inspectFile(checkedExport(restored)).seed[target],host.seed[target]);
        }finally{restored.free()}
        q.travel(op,'redo');
        assert.equal(q.verify(),expected);
      }
    }
  }
});

test('last plain undo restores original line data and preserves peer history on replay and failure',t=>{
  const initial=open(bytes);
  let mixed;
  try{
    // A shape change without typing leaves the first paragraph with no
    // cached line array. An inverse splice alone used to regenerate it.
    initial.setCharShapeId(0,0,1,initial.getParagraphLength(0,0),5);
    mixed=checkedExport(initial);
  }finally{initial.free()}
  const q=lab(t,mixed),baseline=q.verify();
  assert.equal(baseline,sha(mixed));
  const checkReplay=()=>{
    const d=open(mixed);
    try{
      const frame=projectJournal(d,q.source,q.room.log.map(e=>e.action));
      assert.deepEqual(frame.model.texts(),q.room.texts);
      assert.equal(sha(checkedExport(d)),q.verify());
      return frame;
    }finally{d.free()}
  };
  const first=operation(q.frame.model,'A','A.1',0,body,0,q.source.seed[body].split('\n')[0].length,'글');
  const other=operation(q.frame.model,'B','B.1',0,cell,0,0,'동료');
  q.post(first);const edited=q.verify();
  q.post(other);q.travel(first);
  assert.equal(q.room.texts[cell],'동료'+q.source.seed[cell]);
  assert.equal(q.room.texts[body],q.source.seed[body]);
  const peerOnly=q.room.verify().sha;
  assert.notEqual(peerOnly,baseline);
  q.room.failStorageOnce();
  assert.throws(()=>q.travel(other),/DURABILITY_FAILED/);
  assert.equal(q.verify(),peerOnly);
  q.travel(other);
  assert.equal(checkReplay().model.backAtTextOrigin(),true);
  assert.equal(q.verify(),baseline);
  q.travel(first,'redo');
  assert.equal(q.verify(),edited);
  q.travel(first);
  const restored=checkReplay();
  assert.equal(q.verify(),baseline);
  const next=operation(restored.model,'B','B.7',q.room.log.length,peer,0,0,'후속');
  q.post(next);checkReplay();
  assert.equal(q.room.texts[peer],'후속'+q.source.seed[peer]);
  q.travel(next);
  assert.equal(q.verify(),baseline);
});

test('queued insertions use the author range, never a concurrent peer anchor',t=>{
  const q=lab(t),base=q.frame.model,local=base.copy();
  const first=operation(base,'A','A.1',0,body,0,0,'가');
  const peerWrite=operation(base,'B','B.1',0,body,0,0,'나');
  local.apply(first);
  q.post(first);q.post(peerWrite);
  const next=operation(local,'A','A.2',0,body,1,1,'다',first.id);
  // The actual document contains a peer between the local run and the
  // original right anchor. That peer was absent from the writer's base.
  assert.throws(()=>q.post({...next,right:'B.1:0'}),/SOURCE_MISMATCH/);
  assert.equal(q.room.log.length,2);
  q.post(next);
  assert.equal(q.room.texts[body],'가다나'+q.source.seed[body]);
  q.travel(next);assert.equal(q.room.texts[body],'나'+q.source.seed[body]);
  q.travel(next,'redo');assert.equal(q.room.texts[body],'가다나'+q.source.seed[body]);
  q.verify();
});
test('stale insert after a peer deletion validates the full pre-deletion gap',t=>{
  const q=lab(t),base=q.frame.model,local=base.copy();
  const first=operation(base,'A','A.1',0,body,0,0,'가');
  local.apply(first);q.post(first);
  q.post(operation(base,'B','B.1',0,body,0,1,''));
  const next=operation(local,'A','A.2',0,body,1,1,'다',first.id);
  assert.throws(()=>q.post({...next,right:base.visible(body)[1].id}),/SOURCE_MISMATCH/);
  q.post(next);
  assert.equal(q.room.texts[body],'가다'+q.source.seed[body].slice(1));
  q.verify();
});

test('old gaps survive compacted insertions, intervening targets, undo and restart', t=>{
  const q=lab(t),origin=q.frame.model;
  const first=operation(origin,'A','A.1',0,body,0,0,'첫');
  const model=origin.copy();model.apply(first);q.post(first);
  const left=operation(model,'B','B.1',1,body,1,1,'🙂');
  const stale=operation(model,'B','B.1',1,body,1,2,'끝');
  for(let i=2;i<=16;i++){
    const k=i===10?cell:body,offset=i%2;
    const op=operation(model,'A','A.'+i,i-1,k,offset,offset,i%2?'가':'나🙂');
    model.apply(op);q.post(op);
  }
  const size=q.room.weight;
  q.room.restart();
  assert.equal(q.room.weight,size);
  assert.throws(()=>q.post({...left,right:'A.2:0'}),/SOURCE_MISMATCH/);
  q.post(left);
  assert(q.room.texts[body].includes('🙂'));
  q.travel(left);q.travel(left,'redo');
  q.verify();
  const other=lab(t);
  for(const {action} of q.room.log.slice(0,16))other.post(action);
  assert.throws(()=>other.post({...stale,cut:['A.2:0']}),/SOURCE_MISMATCH/);
  other.post(stale);
  assert(other.room.texts[body].includes('끝'));
  other.verify();
});

test('body edges require exact geometry, matching text and offsets, and the edited row always gets caret checks',t=>{
  const source=inspectFile(bytes),folder=mkdtempSync(join(tmpdir(),'fit-edges-'));
  const edit=source.edit,queries=[];
  let fault,failRow,measurements=0;
  source.edit=(d,...args)=>{
    const cursor=d.getCursorRect,render=d.getPageRenderTree;
    d.getCursorRect=function(sec,para,offset){
      queries.push([para,offset]);
      if(para===failRow)throw Error('missing geometry');
      return cursor.call(this,sec,para,offset);
    };
    d.getPageRenderTree=function(page,exact){
      assert.equal(exact,true);measurements++;
      const raw=render.call(this,page,exact);
      if(!fault)return raw;
      const tree=JSON.parse(raw);
      const lines=tree.children.find(v=>v.type==='Body').children[0].children;
      const line=lines.find(v=>v.type==='TextLine'&&v.pi===2);
      fault(line.children[0],line,lines);
      return JSON.stringify(tree);
    };
    try{return edit(d,...args)}
    finally{d.getCursorRect=cursor;d.getPageRenderTree=render}
  };
  const room=createDocument(folder,{credentials:freshCredentials(2),source,expires:Date.now()+60000});
  t.after(()=>{room.dispose();rmSync(folder,{recursive:true,force:true})});
  const state=startFrame(source).model;
  function insert(row){
    const i=room.log.length;
    const offset=[...room.texts[body].split('\n').slice(0,row).join('\n')].length+(row?1:0);
    const action=operation(state,'A','A.'+(i+1),i,body,offset,offset,'검');
    room.run({kind:'submit',joinedAt:0,actor:'A',action});state.apply(action);
  }
  const length=[...room.texts[body].split('\n')[0]].length;
  insert(0);
  assert.equal(measurements,2);
  assert.deepEqual(queries.filter(([row])=>row===0),[[0,0],[0,length],[0,0],[0,length+1]]);
  assert(!queries.some(([row])=>row===2));
  const before=room.texts;
  failRow=2;
  assert.throws(()=>insert(2),/CELL_FIT/);
  for(fault of [run=>run.charStart++,run=>run.text+='x',run=>run.secIdx++,
      run=>run.bbox.x=-0.001,run=>run.bbox.w=0,(_run,line,lines)=>lines.push(line)]){
    assert.throws(()=>insert(0),/CELL_FIT/);
    assert.deepEqual(room.texts,before);
  }
  fault=failRow=undefined;
  queries.length=0;insert(2);
  assert.equal(queries.filter(([row])=>row===2).length,4);
  const hash=room.verify().sha;room.restart();assert.equal(room.verify().sha,hash);
});

test('consecutive insert checks are per revision and never skip the post-fit',t=>{
  const source=inspectFile(bytes),folder=mkdtempSync(join(tmpdir(),'fit-proof-'));
  const edit=source.edit,proofs=[];
  let breakFit=false;
  source.edit=(d,...args)=>{
    const fn=d.getCursorRect;
    let queries=0;
    d.getCursorRect=function(...params){
      queries++;
      if(breakFit)throw Error('fit failure');
      return fn.apply(this,params);
    };
    try{return edit(d,...args)}
    finally{d.getCursorRect=fn;proofs.push(queries)}
  };
  const room=createDocument(folder,{credentials:freshCredentials(2),source,expires:Date.now()+180000});
  t.after(()=>{room.dispose();rmSync(folder,{recursive:true,force:true})});
  const state=startFrame(source).model;
  function add(str){
    const i=room.log.length;
    const action=operation(state,'A','A.'+(i+1),i,body,0,0,str);
    const {result}=room.run({kind:'submit',joinedAt:0,actor:'A',action});
    state.apply(action);
    assert.equal(result.length,[...room.texts[body]].length);
  }
  add('첫');add('🙂');
  const [full,post]=proofs;
  assert(post>0&&full===post*2);
  const before=room.texts;
  breakFit=true;
  assert.throws(()=>add('거절'),/CELL_FIT/);
  breakFit=false;
  assert.deepEqual(room.texts,before);
  add('다');assert.equal(proofs.at(-1),full);
  room.verify();add('라');assert.equal(proofs.at(-1),full);
  room.failStorageOnce();
  assert.throws(()=>add('거절'),/DURABILITY_FAILED/);
  add('마');assert.equal(proofs.at(-1),full);
  const saved=room.verify().sha;
  room.restart();assert.equal(room.verify().sha,saved);
});

const {extendConfirmed}=await import(src+'live-journal.js');
test('a confirmed run with formatting and a table edit matches strict full replay and retains private undo groups',t=>{
  const q=lab(t),first=q.proc({type:'paragraph',props:{alignment:'center'}},q.caret('b0_6'));
  const second=q.proc(add,q.caret(cell),'B');
  const last=q.proc(bold,q.interval(peer,0,2));
  const acts=[first,second,last].map(action=>q.post(action));
  const file=q.verify(true);
  const receiver=open(bytes),baseline=open(bytes);
  t.after(()=>{receiver.free();baseline.free()});
  const initial=startFrame(q.source),original=initial.model.texts();
  const entries=acts.map((action,i)=>({seq:i+1,action}));
  let slow=0;
  const next=extendConfirmed(receiver,initial,0,entries,advance,()=>{slow++;assert.fail('unexpected cold replay')});
  const projected=projectJournal(baseline,q.source,acts);
  assert.equal(slow,0);assert.equal(initial.model.seen.size,0);assert.deepEqual(initial.model.texts(),original);
  assert.deepEqual(next.model.texts(),projected.model.texts());
  assert.deepEqual(next.model.undo,projected.model.undo);
  assert.deepEqual(next.model.redo,projected.model.redo);
  assert.equal(sha(checkedExport(receiver)),file);
  assert.equal(sha(checkedExport(baseline)),file);
  q.travel(last);q.verify();q.travel(last,'redo');assert.equal(q.verify(),file);
});

test('confirmation batches reject gaps, base movement and withdrawn or unverified edits before touching Core',t=>{
  const q=lab(t);
  const a=q.proc({type:'paragraph',props:{alignment:'center'}},q.caret('b0_6'));
  const b=q.proc(bold,q.interval(peer,0,2),'B');
  const initial=startFrame(q.source);
  for(const bad of [
    {seq:3,action:b}, {seq:2,action:{...b,base:0}}, {seq:2,action:{...b,type:'undo'}},
    {seq:2,action:{...b,committed:b.record}}, {seq:2,action:{...b,record:undefined}},
    {seq:2,action:{...b,hostReceipt:'e'.repeat(64)}}, {seq:2,action:{...b,batch:{}}},
  ]){
    let fallback=0;
    const result=extendConfirmed(q.d,initial,0,[{seq:1,action:a},bad],
      ()=>assert.fail('unsafe fast path'),()=>{fallback++;return initial});
    assert.equal(result,initial);assert.equal(fallback,1);
  }
});

test('failure on a later command restores the source before strict replay, with no visible partial change',t=>{
  const q=lab(t),first=q.proc({type:'paragraph',props:{alignment:'center'}},q.caret('b0_6'));
  const second=q.proc(bold,q.interval(peer,0,2),'B');
  const receiver=open(bytes);t.after(()=>receiver.free());
  const initial=startFrame(q.source),entries=[first,second].map((action,i)=>({action,seq:i+1}));
  const saved=receiver.saveSnapshot(),origin=sha(checkedExport(receiver));
  const rollback=()=>assert(JSON.parse(receiver.restoreSnapshot(saved,true)).ok);
  let fallback=0,calls=0;
  const result=extendConfirmed(receiver,initial,0,entries,(...args)=>{
    if(++calls===2)throw Error('interrupted');
    return advance(...args);
  },()=>{fallback++;rollback();return projectJournal(receiver,q.source,[first,second])});
  assert.equal(calls,2);assert.equal(fallback,1);assert.equal(result.model.seen.size,2);
  assert.equal(initial.model.seen.size,0);assert.equal(sha(checkedExport(receiver)),sha(checkedExport(q.d)));
  rollback();
  const altered=wire(entries);altered[1].action.record.effect='0'.repeat(64);
  assert.throws(()=>extendConfirmed(receiver,initial,0,altered,advance,()=>{
    rollback();
    try{return projectJournal(receiver,q.source,altered.map(e=>e.action))}
    finally{rollback()}
  }),/TRANSACTION_MISMATCH/);
  assert.equal(sha(checkedExport(receiver)),origin);
  receiver.discardSnapshot(saved);
});

test('five identical exports share exactly the verified object until a new revision, undo, redo or restart',t=>{
  const q=lab(t);
  const five=previous=>{
    const first=q.room.verify();
    if(previous)assert.notStrictEqual(first,previous);
    for(let j=1;j<5;j++)assert.strictEqual(q.room.verify(),first);
    assert.equal(sha(first.bytes),first.sha);
    const copy=open(first.bytes);
    try{assert(copy.pageCount()>0)}finally{copy.free()}
    return first;
  };
  const initial=five();
  const op=q.post(q.proc(add,q.caret(cell)));
  const saved=five(initial);
  assert.notEqual(saved.sha,initial.sha);
  q.travel(op);
  const undone=five(saved);
  assert.equal(undone.sha,initial.sha);
  q.travel(op,'redo');
  const redone=five(undone);
  assert.equal(redone.sha,saved.sha);
  q.room.restart();
  assert.equal(five(redone).sha,saved.sha);
});
const {localBoundaryCommand,localResizeCommand}=await import(src+'cell-local-resize.js');
for(const [file,depth] of [['nested',1],['deep',2]])test('cell seam regrids only the selected table, depth '+(depth+1),t=>{
  const q=lab(t,readFileSync(join(process.env.ONEDIT_TABLE_FIXTURES,file+'.hwpx')));
  const target=Object.keys(q.source.keys).find(k=>q.source.keys[k].ancestors?.length===depth);
  const p=q.point(target),s={kind:'cells',focus:p,anchor:p,phase:1};
  const command=localBoundaryCommand(q.i,localResizeCommand('left'),s);
  assert.equal(command.nativeEdge.intent,'cellRowBoundary');
  const {keys,gridKey}=q.frame.flow,initial=q.room.verify().sha;
  const op=q.proc(command,s);
  assert(op.record.checkCopy);
  assert.equal(q.frame.flow.keys,keys);
  assert.notEqual(q.frame.flow.gridKey,gridKey);
  assert(q.frame.model.rebased.has(target));
  assert(!q.frame.model.rebased.has(peer));
  assert.throws(()=>q.post({...op,record:{...op.record,checkCopy:false}}),/TRANSACTION_MISMATCH|EDIT_REFUSED/);
  assert.equal(q.room.verify().sha,initial);
  q.post(op);
  const narrow=q.verify(true);
  assert.notEqual(narrow,initial);
  const stale={...op,actor:'B',id:'B.2',group:'B.2',base:1};
  delete stale.record;delete stale.pin;
  assert.throws(()=>q.post(stale),/STALE_TARGET|EDIT_REFUSED/);
  assert.equal(q.room.verify().sha,narrow);
  const current=q.frame.flow.gridKey;
  const edit=q.proc(bold,q.interval(peer,0,2),'B');
  q.post(edit);
  assert.equal(q.frame.flow.gridKey,current);
  const edited=q.verify(true),expected=q.room.texts[peer];
  q.travel(op);
  assert.equal(q.room.texts[peer],expected);
  q.verify();
  q.travel(op,'redo');
  assert.equal(q.verify(true),edited);
});
test('a horizontal seam may reorder cells without replacing their owners',t=>{
  const q=lab(t,readFileSync(join(process.env.ONEDIT_TABLE_FIXTURES,'nested.hwpx')));
  const target=Object.keys(q.source.keys).find(k=>q.source.keys[k].ancestors?.length===1);
  const p=q.point(target),s={kind:'cells',focus:p,anchor:p,phase:1};
  const command=localBoundaryCommand(q.i,localResizeCommand('down'),s);
  assert.equal(command.nativeEdge.intent,'localRowBoundary');
  const op=q.proc(command,s);
  assert(op.record.moved>0);
  assert.equal(op.record.added,0);
  assert.equal(op.record.retired,0);
  complete(q,op);
});
const {previewSharedTrackBoundary}=await import(src+'table-track-resize.js');
test('shared drag replays the bounded motion and rejects a stale preview',t=>{
  const q=lab(t,readFileSync(join(process.env.ONEDIT_TABLE_FIXTURES,'nested.hwpx')));
  const target=Object.keys(q.source.keys).find(k=>q.source.keys[k].ancestors?.length===1);
  const p=q.point(target),s={kind:'cells',focus:p,anchor:p,phase:1};
  const edge={...localBoundaryCommand(q.i,localResizeCommand('down'),s).nativeEdge,sharedTrackPreview:true};
  const height=283*10;
  const preview=previewSharedTrackBoundary(q.a,edge,height);
  assert(preview.delta>0&&preview.delta<height);
  const cmd={type:'resize',nativeEdge:edge,width:0,height,nativeEdgePlan:preview.plan};
  assert.throws(()=>editAction(q.i,s,{...cmd,nativeEdgePlan:undefined},q.frame,'A','A.1'));
  const op=q.proc(cmd,s);
  complete(q,op);
  // Re-resolve the seam after a logical track was added.
  const current={...localBoundaryCommand(q.i,localResizeCommand('down'),s).nativeEdge,sharedTrackPreview:true};
  assert.notEqual(current.boundary,edge.boundary);
  const end=previewSharedTrackBoundary(q.a,current,height);
  assert.equal(end.delta,0);
  assert.throws(()=>editAction(q.i,s,cmd,q.frame,'A','A.2'));
  assert.throws(()=>editAction(q.i,s,{...cmd,nativeEdge:current},q.frame,'A','A.2'));
  const stop=editAction(q.i,s,{...cmd,nativeEdge:current,nativeEdgePlan:undefined},q.frame,'A','A.2');
  const next=executeEdit(q.d,q.frame,stop);
  assert(!next.changed);
  assert.equal(next.frame,q.frame);
  q.verify(true);
});

const {headerFooterView}=await import(src+'header-footer.js');
const {columnView}=await import(src+'columns.js');
const {makeMemo}=await import(src+'review-memo.js');
for(const type of ['column-definition-break','columns','page-number','header-footer','remaining-edit','memo','bold']){
  test('paper and review parity / '+type,t=>{
    const q=lab(t,type==='columns'?readFileSync(join(process.env.ONEDIT_TABLE_FIXTURES,'fit.hwpx')):bytes), target={section:0,isHeader:true,applyTo:0};
    const s=['bold','memo'].includes(type)?q.interval(body,0,2):q.caret(body,1);
    q.i.finishSelection(s);
    const command={type};
    if(type==='columns') command.change={expected:columnView(q.a,0),count:2,spacing:500};
    if(type==='page-number') command.change={position:5};
    if(type==='header-footer')
      command.change={target,expected:headerFooterView(q.a,target),action:'save',text:'검토'};
    if(type==='remaining-edit') command.change={kind:'page-hide',flags:[true,false,false,false,false,false]};
    if(type==='memo') command.change=makeMemo(q.i,'확인','검토자');
    complete(q,q.proc(command,s));
  });
}

for (const [version, expected] of [[true,"×"],[false,"$\\times$"]]) {
  test("ordinary and shared markdown: inline symbols, replay " + (version ? "new" : "legacy"), t=>{
    const q=lab(t), text="배율 **$\\times$** 120";
    const markdown=clipboardMarkdown(text,undefined,version);
    assert.equal(markdown.preview,"배율 "+expected+" 120");
    const op=q.proc({type:"paste",text,markdown},q.caret(body,1));
    assert.deepEqual(op.command,{type:"paste",text,markdown:true,...(version?{latex:true}:{})});
    complete(q,op);
  });
}

test('a peer using a new paragraph style prevents dropping its definition by undo',t=>{
  const q=lab(t);
  const first=q.proc({type:'style-manage',request:{operation:'create',baseId:0,
    name:'공유 문단',englishName:'',nextStyleId:0,char:{bold:true}}},q.caret(body,1));
  q.post(first);
  const id=q.a.call('getStyleList').length-1;
  const second=q.proc({type:'style',id,resetDirect:true},q.caret(body,1),'B');
  q.post(second);
  const authored=q.verify(true);
  assert.throws(()=>q.travel(first),/STALE_TARGET/);
  assert.equal(q.verify(),authored);
  q.travel(second);
  q.travel(first);
  assert.equal(q.verify(),q.source.fileSha);
});
