// In the assembled workspace, use the same synthetic 5×3 input as transaction-test.
// Start with the ordinary command, including alias resolution and intent packing.
// Submitting prebuilt wire actions here would miss client-side refusals.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDocument} from './room-engine.mjs';
import {freshCredentials} from './room-access.mjs';
import {open,checkedExport,inspectFile,sha} from './source.mjs';
import {cover} from './command-coverage.mjs';

const src='./'+readFileSync('runtime.path','utf8').trim()+'/src/';
const {RhwpAdapter}=await import(src+'adapter.js');
const {Interaction}=await import(src+'interaction.js');
const {editAction,startFrame,executeEdit}=await import(src+'live-edit.js');
const {exportCheckedCoreHwpx}=await import(src+'adapter-save.js');
const {allowed}=await import(src+'live-command-policy.js');
const original=readFileSync(process.env.ONEDIT_FILE||'공동작성.hwpx');
const wire=v=>JSON.parse(JSON.stringify(v));
const body='b0_0',cell='c0_5_0_4';
const paragraphEnums=[['koreanBreakUnit',1,1],['englishBreakUnit',0,0],['verticalAlign',0,3]];
const range=(field,start,end)=>flow=>({
  kind:'text',anchor:flow.point(field,start),focus:flow.point(field,end),
});
const caret=(field,offset)=>flow=>({kind:'caret',focus:flow.point(field,offset)});
const block=flow=>({kind:'cells',anchor:flow.point(cell,0),focus:flow.point(cell,0),phase:1});
const bodyText=range(body,0,3),cellText=range(cell,0,2);

function single(t,bytes){
  const d=open(bytes),a=new RhwpAdapter(d),i=new Interaction(a);
  t.after(()=>{i.history.clear();d.free()});
  return {d,a,i};
}

function compare(t,bytes,select,command,verify){
  const source=inspectFile(bytes),frame=startFrame(source),s=select(frame.flow);
  const local=single(t,bytes),client=single(t,bytes);
  local.i.finishSelection(structuredClone(s));
  local.i.execute(structuredClone(command));
  local.a.completeLocalBodyFlow();
  assert(local.a.revision>0,'personal control must exercise an actual edit');
  const expected=sha(exportCheckedCoreHwpx.call(local.a).bytes);

  client.i.finishSelection(s);
  const op=wire(editAction(client.i,s,command,frame,'A','A.1'));
  const result=executeEdit(client.d,frame,op);
  assert(result.changed);
  assert.equal(sha(checkedExport(client.d)),expected,'local shared replay');
  const folder=mkdtempSync(join(tmpdir(),'command-parity-'));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const room=createDocument(folder,{credentials:freshCredentials(2),source,expires:Date.now()+180000});
  const submit=action=>room.run({kind:'submit',joinedAt:0,actor:'A',action:wire(action)});
  try{
    const initial=room.verify().sha;
    assert.notEqual(expected,initial,'the saved control must differ from the input');
    if(command.type==='paragraph'){
      for(const [key,,max] of paragraphEnums){
        if(!Object.hasOwn(command.props,key))continue;
        const altered=wire(op);
        altered.command.props[key]=max+1;
        assert.throws(()=>submit(altered),/EDIT_REFUSED|INVALID_STYLE/);
        assert.equal(room.log.length,0);
        assert.equal(room.verify().sha,initial,'invalid enum must not publish');
      }
    }
    submit(op);
    const saved=room.verify();
    assert.equal(saved.sha,expected,'room commit');
    const copy=single(t,saved.bytes);
    verify?.(copy);
    assert.equal(copy.d.pageCount(),local.d.pageCount());
    for(let p=0;p<copy.d.pageCount();p++)assert.equal(copy.d.getPageText(p),local.d.getPageText(p));
    submit({type:'undo',actor:'A',id:'A.2',base:1,group:op.group,target:op.target});
    assert.equal(room.verify().sha,initial,'undo');
    submit({type:'redo',actor:'A',id:'A.3',base:2,group:op.group,target:op.target});
    assert.equal(room.verify().sha,expected,'redo');
    room.restart();
    assert.equal(room.verify().sha,expected,'server restart');
    cover(command.type);
  }finally{room.dispose()}
}

for(const [key,initial,max] of paragraphEnums){
  test('paragraph enum bounds '+key,()=>{
    const accepts=value=>allowed({type:'paragraph',props:{[key]:value}});
    for(let n=0;n<=max;n++)assert(accepts(n));
    for(const n of [-1,max+1,0.5,true,null,'0'])assert(!accepts(n));
    assert(!allowed({type:'char',props:{[key]:1}}));
  });
  for(let n=0;n<=max;n++)if(n!==initial)
    for(const [scope,select] of [['body',caret(body,1)],['cell',cellText]])
      test('paragraph '+scope+' '+key+'='+n,t=>
        compare(t,original,select,{type:'paragraph',props:{[key]:n}}));
}

// This is not an exposed dialog choice. Revisit the exclusion as soon as
// ordinary verified save supports it. Do not count refusals as ordinary edits.
for(const n of [1,2])for(const [name,select] of [['body',caret(body,1)],['cell',cellText]]){
  test('non-roundtripping English break mode '+name+'='+n,t=>{
    const source=inspectFile(original),frame=startFrame(source),s=select(frame.flow);
    const cmd={type:'paragraph',props:{englishBreakUnit:n}};
    const ordinary=single(t,original),shared=single(t,original);
    ordinary.i.finishSelection(s);
    ordinary.i.execute(cmd);
    assert.throws(()=>exportCheckedCoreHwpx.call(ordinary.a),/재열기 내용·서식 검사 실패/);
    shared.i.finishSelection(s);
    const before=sha(exportCheckedCoreHwpx.call(shared.a).bytes);
    assert.throws(()=>editAction(shared.i,s,cmd,frame,'A','A.1'),/공동편집에서 이 명령/);
    assert(!allowed(cmd));
    assert.equal(sha(exportCheckedCoreHwpx.call(shared.a).bytes),before);
    assert.equal(shared.a.revision,0);
  });
}

// The fixture is produced by ordinary editing so its section and paragraph
// identities are real, without XML surgery or a bundled user document.
function sections(t){
  const {i,a,d}=single(t,original);
  i.finishSelection({kind:'caret',focus:{kind:'body',sec:0,para:3,offset:3}});
  i.execute({type:'paper',change:{scope:'new-section',marginLeft:6400}});
  a.completeLocalBodyFlow();
  assert.equal(d.getSectionCount(),2);
  return checkedExport(d);
}
for(const reverse of [false,true]){
  const left={kind:'body',sec:0,para:3,offset:1},right={kind:'body',sec:1,para:0,offset:2};
  const select=()=>({kind:'text',anchor:reverse?right:left,focus:reverse?left:right});
  for(const cmd of [
    {type:'bold'},{type:'char',props:{italic:true}},{type:'paragraph',props:{alignment:'right'}},
    {type:'delete',backward:true},{type:'paste',text:'두 구역'},
  ])
    test('selection across two sections '+(reverse?'backwards ':'forwards ')+cmd.type,t=>
      compare(t,sections(t),select,cmd));
}

// N08 paragraph styles use the ordinary editor's transaction and permissions.
// Require durable positive evidence for both roots, not a successful refusal.
const createStyle = {type:'style-manage',request:{operation:'create',baseId:0,
  name:'현장 보고',englishName:'Field report',nextStyleId:0,char:{bold:true,fontSize:1350},paragraph:{alignment:'center'}}};
for(const cmd of [{type:'style',id:1},{type:'style',id:2,resetDirect:true},createStyle]){
  test('paragraph style parity '+cmd.type+' '+(cmd.id??'create'),t=>compare(t,original,bodyText,cmd));
}
for(const operation of ['update','delete']){
  test('paragraph style parity '+operation,t=>{
    const {i,a,d}=single(t,original);
    i.execute(createStyle);a.completeLocalBodyFlow();
    const id=a.call('getStyleList').length-1;
    assert.equal(a.call('getStyleList')[id].name,createStyle.request.name);
    const request=operation==='delete'?{operation,id}:{operation,id,name:'현장 기록',englishName:'',
      nextStyleId:0,char:{italic:true}};
    compare(t,checkedExport(d),caret(body,1),{type:'style-manage',request});
  });
}
test('cell paragraph style parity including saved shape reference',t=>{
  compare(t,original,cellText,{type:'style',id:1,resetDirect:true},({a})=>{
    assert.equal(a.call('getCellStyleAt',0,5,0,4,0).id,1);
    const p=cellText(startFrame(inspectFile(original)).flow).anchor;
    assert.equal(a.paraProps(p).paraShapeId,a.call('getStyleList')[1].paraShapeId);
  });
});
const characterStyle = {type:'style-manage',request:{operation:'create',baseId:0,character:true,
  name:'검토 강조',englishName:'Emphasis',nextStyleId:0,char:{bold:true,fontSize:1250}}};
test('character style creation parity',t=>compare(t,original,bodyText,characterStyle,
  ({a})=>assert.equal(a.call('getStyleList').at(-1).type,1)));
for(const [scope,select] of [['body',range(body,1,3)],['cell',range(cell,1,2)]])
  test('character style parity '+scope,t=>{
    const {a,d,i}=single(t,original);
    const s=select(startFrame(inspectFile(original)).flow);
    i.finishSelection(s);
    const untouched={...s.anchor,offset:0};
    const prior=a.charProps(untouched).charShapeId;
    i.execute(characterStyle);
    const row=a.call('getStyleList').at(-1);
    assert.notEqual(row.charShapeId,prior);
    compare(t,checkedExport(d),select,{type:'style',id:row.id},copy=>{
      assert.equal(copy.a.charProps(s.anchor).charShapeId,row.charShapeId);
      assert.equal(copy.a.charProps(untouched).charShapeId,prior);
    });
  });
test('unused middle style reindexes live cells and next style references',t=>{
  const {a,d,i}=single(t,original);
  const s=cellText(startFrame(inspectFile(original)).flow);
  i.finishSelection(s);
  i.execute({type:'style',id:2,resetDirect:true});
  const rows=a.call('getStyleList');
  compare(t,checkedExport(d),bodyText,{type:'style-manage',request:{operation:'delete',id:1}},copy=>{
    const current=copy.a.call('getCellStyleAt',0,5,0,4,0);
    assert.equal(current.id,1);
    assert.equal(current.name,rows[2].name);
    assert.equal(copy.a.call('getStyleList')[1].nextStyleId,1);
    assert.equal(copy.a.paraProps(s.anchor).paraShapeId,a.paraProps(s.anchor).paraShapeId);
  });
});
test('live styles require semantic references and exact current definitions',t=>{
  const frame=startFrame(inspectFile(original)),s=caret(body,3)(frame.flow);
  for(const cmd of [{type:'style',id:1},createStyle]){
    const {i,d}=single(t,original);
    i.finishSelection(s);
    const before=sha(checkedExport(d));
    assert(!allowed(cmd),'native style identifiers must not cross the wire');
    const op=wire(editAction(i,s,cmd,frame,'A','A.1'));
    assert(!Object.hasOwn(op.command,'id'));
    if(cmd.type==='style-manage'){
      assert(!Object.hasOwn(op.command.request,'baseId')&&!Object.hasOwn(op.command.request,'nextStyleId'));
      const altered=wire(op.command);altered.request.char.fontSize=100000;
      assert(!allowed(altered));
    }
    op.command.source.stamp='0'.repeat(64);
    assert.throws(()=>executeEdit(d,frame,op),/STALE_TARGET/);
    assert.equal(sha(checkedExport(d)),before);
  }
});
for(const [description,select,cmd,referenced] of [
  ['unknown style',bodyText,{type:'style',id:257}],
  ['referenced definition',caret(body,3),{type:'style-manage',request:{operation:'delete',id:1}},true],
  ['base definition',caret(body,3),{type:'style-manage',request:{operation:'delete',id:0}}],
  ['character style on collapsed range',caret(body,3),{type:'style',id:12}],
  ['duplicate name',bodyText,{type:'style-manage',request:{...createStyle.request,name:'바탕글'}}],
]){
  test('personal and shared both reject '+description,t=>{
    let bytes=original;
    if(referenced){
      // The fixture only uses style 0. Apply #1 to a real cell so the
      // rejection is about a reference, not the deleted row's position.
      const {i,d}=single(t,original);
      i.finishSelection(cellText(startFrame(inspectFile(original)).flow));
      i.execute({type:'style',id:1,resetDirect:true});
      bytes=checkedExport(d);
      assert.equal(JSON.parse(d.getCellStyleAt(0,5,0,4,0)).id,1);
    }
    const frame=startFrame(inspectFile(bytes)),s=select(frame.flow);
    for(const shared of [false,true]){
      const {i,a,d}=single(t,bytes);
      i.finishSelection(s);
      const before=sha(checkedExport(d));
      if(shared)assert.throws(()=>{
        const op=wire(editAction(i,s,cmd,frame,'A','A.1'));
        executeEdit(d,frame,op);
      },/스타일|INVALID_STYLE/);
      else assert.throws(()=>i.execute(cmd),/스타일/);
      assert.equal(a.revision,0);
      assert.equal(sha(checkedExport(d)),before);
    }
  });
}

for(const cmd of [{type:'list-level',direction:1},{type:'numbering-restart',change:{mode:2,start:4}}]){
  test('numbered paragraph '+cmd.type,t=>{
    const {i,a,d}=single(t,original);
    i.finishSelection({kind:'caret',focus:{kind:'body',sec:0,para:0,offset:3}});
    i.execute({type:'paragraph-list',list:{mode:'Number'}});
    a.completeLocalBodyFlow();
    compare(t,checkedExport(d),caret(body,3),cmd);
  });
}

for(const [name,select,cmd] of [
  ['align to caret',caret(body,3),{type:'paragraph-current-position'}],
  ['all sections',caret(body,3),{type:'section-outline',style:'1',start:1,all:true}],
  ['current section',caret(body,3),{type:'section-outline',style:'1',start:5,all:false}],
  ['blank cell',caret('c0_5_0_13',0),{type:'report-block',role:'body1'}],
  ['existing subtitle',caret(body,11),{type:'report-block',role:'body2'}],
  ['reverse body',range(body,18,10),{type:'underline'}],
  ['two paragraphs',range(body,2,14),{type:'toggle-char',property:'italic'}],
  ['superscript',cellText,{type:'script',mode:'superscript'}],
  ['tracking',cellText,{type:'char-relative',change:{metric:'spacings',direction:-1}}],
  ['indent',bodyText,{type:'paragraph-relative',change:{metric:'indent',direction:1}}],
  ['spacing',bodyText,{type:'line-spacing-step',direction:1}],
  ['bullets',bodyText,{type:'paragraph-list',list:{mode:'Bullet'}}],
  ['fixed spacing',cellText,{type:'paragraph',props:{lineSpacingType:'Fixed',lineSpacing:2250}}],
  ['percent upper bound',bodyText,{type:'paragraph',props:{lineSpacingType:'Percent',lineSpacing:1000}}],
  ['explicit tab',bodyText,{type:'paragraph',props:{tabStops:[{position:1200,type:0,fill:1}]}}],
  ['soft line wrap',range(cell,3,0),{type:'break',soft:true}],
  ['whole line',bodyText,{type:'delete-current-line'}],
  ['word',cellText,{type:'delete-word',backward:false}],
  ['tabular text',cellText,{type:'paste',text:'메모\t내용'}],
  ['HTML',bodyText,{type:'paste',text:'가나다',html:'<b>가나다</b>'}],
  ['cell padding',block,{type:'cell',props:{paddingLeft:300,applyInnerMargin:true}}],
  ['clear',block,{type:'clear-cells'}],
  ['four cells',block,{type:'table-split',rows:2,cols:2,equalHeight:true}],
  ['text conversion',range(body,1,7),{type:'convert-body-selection-to-table',options:{separator:'spaces',keepSeparator:false}}],
  ['column break',range(body,1,7),{type:'column-break'}],
  ['selected body',range(body,1,7),{type:'insert-table',rows:2,cols:2}],
])test('ordinary command through all replicas '+cmd.type+' / '+name,t=>compare(t,original,select,cmd));

for(const reverse of [false,true]){
  test('merge only selected sections with unchanged following section '+reverse,t=>{
    const {i,a,d}=single(t,sections(t));
    i.finishSelection({kind:'caret',focus:{kind:'body',sec:1,para:1,offset:1}});
    i.execute({type:'paper',change:{scope:'new-section',marginLeft:6000}});
    a.completeLocalBodyFlow();
    assert.equal(d.getSectionCount(),3);
    const left={kind:'body',sec:0,para:3,offset:1},right={kind:'body',sec:1,para:0,offset:2};
    compare(t,checkedExport(d),()=>({kind:'text',anchor:reverse?right:left,focus:reverse?left:right}),
      {type:'paste',text:'구역\n검토'});
  });
}
test('selected cell text insertion follows ordinary target',t=>
  compare(t,original,cellText,{type:'insert-table',rows:2,cols:2}));

test('a sole reviewed paragraph can reopen and update its exact memo without a plain text field',async t=>{
  const {memoSelection,memos}=await import(src+'review-memo.js');
  const template=open(original),d=template.constructor.createEmpty();
  template.free();
  let bytes;
  try{
    d.createBlankDocument();
    d.insertText(0,0,0,'LocalPeer');
    const id=d.editEditorMemo(JSON.stringify({
      target:{section:0,para:0,cellPath:[]},start:0,end:5,quote:'Local',
      text:'검토 요청',author:'테스트',created:'2026-12-30T08:00:00Z',
    }));
    assert.ok(id>0);
    bytes=checkedExport(d);
  }finally{d.free()}
  const source=inspectFile(bytes);
  assert.deepEqual(source.keys,{});
  assert.deepEqual(source.seed,{});
  const doc=single(t,bytes);
  const [note]=memos(doc.a),selected=memoSelection(doc.a,note);
  assert.equal(note.quote,'Local');
  const frame=startFrame(source);
  assert.throws(()=>{
    const op=editAction(doc.i,selected,{type:'insert',text:'X'},frame,'A','A.1');
    executeEdit(doc.d,frame,op);
  },/공동편집 중 읽기 전용|STALE_TARGET/);
  assert.equal(memos(doc.a)[0].quote,'Local');
  compare(t,bytes,()=>selected,{type:'memo',change:{
    action:'update',id:note.id,quote:note.quote,previous:note.text,text:'의견 수정',
  }});
});
