// In the assembled workspace: ONEDIT_FILE=<synthetic 공동작성.hwpx> node editor-test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {tmpdir} from 'node:os';
import {freshCredentials} from './room-access.mjs';
import {createDocument} from './room-engine.mjs';
import {open,inspectFile} from './source.mjs';
const bytes=readFileSync(process.env.ONEDIT_FILE||'공동작성.hwpx');
const body='b0_6',cell='c0_5_0_4',next='c0_5_0_5';
const data=JSON.parse;
function lab(t,trace,wrap){
  const folder=mkdtempSync(join(tmpdir(),'editing-'));
  const source=inspectFile(bytes);
  wrap?.(source);
  const room=createDocument(folder,{credentials:freshCredentials(2),source,trace,expires:Date.now()+60000});
  t.after(()=>{room.dispose();rmSync(folder,{recursive:true,force:true})});
  const seq=()=>room.log.length;
  function submit(part,actor='A'){
    const id=actor+'.'+(seq()+1);
    const action={actor,id,base:seq(),group:id,...part};
    const {result}=room.run({kind:'submit',joinedAt:0,actor,action});
    return result.entry.action;
  }
  const edit=(command,target=cell,extra={},actor)=>submit({type:'edit',target,kind:'caret',offset:0,command,...extra},actor);
  const travel=(op,type='undo',actor=op.actor)=>submit({type,target:op.target,group:op.id},actor);
  const verify=(check=()=>{})=>{
    const copy=room.verify(),d=open(copy.bytes);
    try{check(d)}finally{d.free()}
    const before=room.texts;
    room.restart();
    assert.deepEqual(room.texts,before);
    assert.equal(room.verify().sha,copy.sha);
  };
  return {room,edit,submit,travel,verify,seed:source.seed,folder};
}
test('cold scalar checkpoint keeps both writers, suffix, undo and full fallback on damaged proof',t=>{
  const trace=[];
  const {room,submit,travel,seed,folder}=lab(t,trace);
  const heads=new Map();
  const insert=(target,actor)=>{
    const op=submit({type:'write',target,text:'가',cut:[],left:null,
      right:heads.get(target)??(seed[target]?target+'@0':null)},actor);
    heads.set(target,op.id+':0');return op;
  };
  for(let i=0;i<128;i++)insert('b0_0',i%2?'A':'B');
  room.checkpoint();
  const copy=room.verify();
  room.restart();
  assert.equal(trace.at(-1).event,'replay-verified');
  assert.equal(room.verify().sha,copy.sha);
  const own=insert(body,'A');
  insert(body,'B');
  room.restart();
  assert.equal(trace.at(-1).count,128);
  assert.equal(room.texts[body],'가가'+seed[body]);
  travel(own);assert.equal(room.texts[body],'가'+seed[body]);
  room.restart();assert.equal(room.texts[body],'가'+seed[body]);
  travel(own,'redo');
  const saved=room.verify();
  assert.equal(inspectFile(saved.bytes).seed[body],'가가'+seed[body]);
  const db=new DatabaseSync(join(folder,'changes.db'));
  try{assert.equal(db.prepare("UPDATE replay_proofs SET proof='corrupt'").run().changes,1)}
  finally{db.close()}
  room.restart();
  assert.equal(trace.at(-1).event,'replay-fallback');
  assert.equal(room.verify().sha,saved.sha);
  assert.equal(room.log.length,132);
});
const range=target=>({kind:'text',anchor:{target,offset:0},offset:2});
const bold={type:'char',props:{bold:true}};
const merge={type:'table-edit',operation:'merge'};
const block={kind:'cells',anchor:{target:cell,offset:0},phase:2};
const dim=d=>data(d.getTableDimensions(0,5,0));
test('different authors, format spans, line spacing, selective undo, redo and cold replay',t=>{
  const {edit,room,travel,verify,seed}=lab(t);
  const a=edit({type:'char',props:{fontSize:1500,bold:false,textColor:'#336699'}},body,range(body));
  const b=edit({type:'paragraph',props:{alignment:'right',lineSpacingType:'Percent',lineSpacing:145}},cell,{},'B');
  const check=d=>{
    const p=data(d.getCellParaPropertiesAt(0,5,0,4,0));
    assert.equal(p.alignment,'right');assert.equal(p.lineSpacing,145);
  };
  travel(a);
  verify(d=>{check(d);assert(data(d.getCharPropertiesAt(0,6,0)).bold)});
  travel(a,'redo');
  verify(d=>{check(d);const c=data(d.getCharPropertiesAt(0,6,0));assert.equal(c.fontSize,1500);assert.equal(c.bold,false)});
  assert.deepEqual(room.texts,seed);
  assert.throws(()=>travel(b,'undo','A'));
});
for(const [operation,rows,cols] of [['row-add',6,3],['row-delete',4,3],['col-add',5,4],['col-delete',5,2]]){
  test(operation+' changes the full grid, invalidates stale cell addresses and reverses',t=>{
    const {edit,room,travel,verify,seed}=lab(t);
    const op=edit({type:'table-edit',operation,count:1,...(operation.endsWith('add')?{after:true}:{})});
    assert.throws(()=>edit(bold,next,range(next),'B'),/STALE_TARGET/);
    assert.equal(room.log.length,1);
    verify(d=>{const g=dim(d);assert.equal(g.rowCount,rows);assert.equal(g.colCount,cols)});
    travel(op);assert.deepEqual(room.texts,seed);verify();
    travel(op,'redo');verify(d=>assert.equal(dim(d).cellCount,rows*cols));
  });
}
test('merge and unmerge, dependencies and protected undo',t=>{
  const {edit,room,travel,verify,seed,submit}=lab(t);
  const op=edit(merge,next,block);
  const key='c~A.1~4';
  assert.equal(room.texts[key],seed[cell]+'\n'+seed[next]);
  const added=submit({type:'write',target:key,left:null,right:key+'@0',text:'한',cut:[]},'B');
  assert.throws(()=>travel(op),/EDIT_REFUSED/);
  assert.equal(room.texts[key][0],'한');verify();
  travel(added);travel(op);assert.deepEqual(room.texts,seed);verify();
  travel(op,'redo');
  edit({type:'table-edit',operation:'split'},key);
  verify(d=>assert.equal(dim(d).cellCount,15));
});
test('split an ordinary cell into columns',t=>{
  const {edit,verify,travel}=lab(t);
  const op=edit({type:'table-split',rows:1,cols:2,equalHeight:false});
  verify(d=>assert.equal(dim(d).cellCount,16));
  travel(op);verify(d=>assert.equal(dim(d).cellCount,15));
});
test('insert a table, edit a fresh cell and preserve original flow after undo',t=>{
  const {edit,room,travel,verify,seed,submit}=lab(t);
  const op=edit({type:'insert-table',rows:2,cols:3,inline:true},body,{offset:3});
  const key='c~A.1~2';
  const add=submit({type:'write',target:key,left:null,right:null,text:'작성',cut:[]},'B');
  assert.equal(room.texts[key],'작성');verify();
  travel(add);travel(op);assert.deepEqual(room.texts,seed);verify();
});
test('invalid native ID, stale range, forged undo and storage failure leave no partial changes',t=>{
  const {edit,room,submit,verify,seed}=lab(t);
  const first=room.verify().sha;
  assert.throws(()=>edit({type:'char',props:{charShapeId:4}},body,range(body)));
  assert.throws(()=>edit({type:'insert-table',rows:1000,cols:1000,inline:true},body));
  assert.throws(()=>submit({type:'undo',target:cell,group:'B.1'}));
  room.failStorageOnce();assert.throws(()=>edit(merge,next,block),/DURABILITY_FAILED/);
  assert.deepEqual(room.texts,seed);assert.equal(room.log.length,0);
  verify();assert.equal(room.verify().sha,first);
  submit({type:'write',target:cell,left:null,right:cell+'@0',text:'가',cut:[]},'B');
  assert.throws(()=>edit(bold,cell,{...range(cell),base:0}),/STALE_TARGET/);
  assert.throws(()=>edit(merge,next,{...block,base:0}),/STALE_TARGET/);
  assert.equal(room.log.length,1);verify();
});

test('Auto-height split preserves text and a centered table grows at the margin',t=>{
  const {edit,room,travel,verify,seed}=lab(t);
  const split={type:'table-split',rows:2,cols:1,equalHeight:true};
  const divided=edit(split);verify(d=>assert.equal(dim(d).cellCount,16));travel(divided);
  assert.equal(room.log.length,2);assert.deepEqual(room.texts,seed);edit({type:'paragraph',props:{alignment:'center'}},body);
  const table=edit({type:'insert-table',rows:2,cols:2,inline:true},body,{offset:3});
  const target='c~'+table.id+'~1',at={kind:'cells',phase:1,anchor:{target,offset:0}};
  const size=d=>data(d.getCellProperties(0,7,0,1)).width;
  let before;verify(d=>{before=size(d)});
  const width=edit({type:'resize',nativeTrackKeys:true,trackBoundary:true,nativeTrackStepKey:true,width:300,height:0},target,at,'B');
  verify(d=>assert.equal(size(d),before+283));travel(width);
  const vertical=edit(split,target,at,'B');
  verify(d=>assert.equal(data(d.getTableDimensions(0,7,0)).cellCount,5));
  travel(vertical);travel(table);verify();assert.deepEqual(room.texts,seed);
});
test('single-page cell edits reuse only equivalent native bounds, restore view state and still reject overflow',t=>{
  const seen=[],marks=[];
  let mode='compare',fallback=0;
  const {room,submit,verify,seed}=lab(t,undefined,source=>{
    const edit=source.edit;
    source.edit=(d,...args)=>{
      const on=d.setShowParagraphMarks.bind(d),rect=d.getCursorRectInCell.bind(d),warm=[];
      d.getCursorRectInCell=(...pos)=>{
        const value=rect(...pos);
        if(d.getShowParagraphMarks()){
          if(mode==='overflow')return JSON.stringify({...JSON.parse(value),cellOverflowed:true});
          warm.push([pos,value]);
        }
        return value;
      };
      d.setShowParagraphMarks=flag=>{
        on(flag);
        if(!flag)for(const [pos,hot] of warm.splice(0))seen.push([pos.at(-1),hot,rect(...pos)]);
      };
      if(mode==='fallback')d.getPageSourceImageKeys=()=>{fallback++;throw Error('NO_CACHE')};
      try{return edit(d,...args)}
      finally{
        delete d.getCursorRectInCell;delete d.setShowParagraphMarks;delete d.getPageSourceImageKeys;
        marks.push(d.getShowParagraphMarks());
      }
    };
  });
  const insert=target=>submit({type:'write',target,text:'한',cut:[],left:null,right:seed[target]?target+'@0':null});
  insert(cell);insert(next);
  assert(seen.length>=4);assert(seen.some(([pos])=>pos===0));assert(seen.some(([pos])=>pos>0));
  for(const [,hot,cold] of seen)assert.equal(hot,cold);
  mode='overflow';
  const before=room.texts;
  assert.throws(()=>insert('c0_5_0_6'),/CELL_FIT/);
  assert.deepEqual(room.texts,before);
  mode='fallback';insert('c0_5_0_6');assert(fallback>0);
  assert(marks.every(v=>v===false));
  verify();
});

test('source interval replay uses only the original writer branch across the recent window',async()=>{
  const {RecentIntervals,validateSource}=await import('./room-edit-source.mjs');
  const {Model}=await import('./'+readFileSync('runtime.path','utf8').trim()+'/src/live-model.js');
  const seed={t:'가나'},model=new Model(seed),recent=new RecentIntervals(),log=[];
  let opener=0;
  const original=()=>{opener++;return {origin:{seed}}};
  const snapshot=()=>({model,log,recent,revision:log.length});
  const submitted={actor:'B',type:'write',target:'t',base:0,left:null,cut:['t@0'],right:'t@1'};
  for(let i=0;i<129;i++){
    const before=model.visible('t'),seq=i+1,id='A.'+seq;
    const action={actor:'A',type:'write',target:'t',base:i,id,group:id,text:'가',
      left:null,cut:[],right:before[0].id};
    model.apply(action);
    log.push({action,seq});
    recent.remember('t',before,seq,action.actor);
    if(seq===128){
      assert.equal(recent.weight,before.length*8);
      validateSource(submitted,snapshot(),original);
      assert.throws(()=>validateSource({...submitted,cut:['A.1:0']},snapshot(),original),/SOURCE_MISMATCH/);
      assert.equal(opener,0);
    }
  }
  validateSource(submitted,snapshot(),original);
  assert.equal(opener,1);
  assert.throws(()=>validateSource({...submitted,cut:['A.1:0']},snapshot(),original),/SOURCE_MISMATCH/);
  assert.equal(opener,2);
});
