// Run from an assembled workspace with ONEDIT_FILE set to a synthetic HWPX
// seed. Optional ONEDIT_BODY_PICTURE is an isolated, single-image control.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const {createDocument}=await import(resolve('room-engine.mjs'));
const {freshCredentials}=await import(resolve('room-access.mjs'));
const {open,checkedExport,inspectFile,sha}=await import(resolve('source.mjs'));
const src=resolve(readFileSync('runtime.path','utf8').trim())+'/src/';
const {RhwpAdapter}=await import(src+'adapter.js');
const {Interaction}=await import(src+'interaction.js');
const {editAction,startFrame,executeEdit}=await import(src+'live-edit.js');
const {exportCheckedCoreHwpx}=await import(src+'adapter-save.js');
const wire=v=>JSON.parse(JSON.stringify(v));
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAAeCAIAAADRv8uKAAAAOElEQVR4nO3NQREAEABFQXQQVgINxFJECRHMfNd99zdb5z4lbawevy0+PwODwWAwGAwGg8Fg8LsLgzEDoN+hjEsAAAAASUVORK5CYII=','base64');

function generated(text=''){
  const seed=open(readFileSync(process.env.ONEDIT_FILE));
  const d=seed.constructor.createEmpty();seed.free();
  try{
    d.createBlankDocument();
    if(text)d.insertText(0,0,0,text);
    const {controlIdx}=JSON.parse(d.insertPicture(0,0,0,'[]',png,3000,2250,40,30,'png',''));
    d.setPictureProperties(0,0,controlIdx,JSON.stringify({treatAsChar:true,textWrap:'TopAndBottom'}));
    return checkedExport(d);
  }finally{d.free()}
}

test('a protected or missing picture and an over-budget host grant no target',()=>{
  for(const variant of ['lock','protect','damaged']){
    const bytes=execFileSync('python3',['-c',`
import io,sys,zipfile
out=io.BytesIO()
mode=sys.argv[1]
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as source, zipfile.ZipFile(out,'w') as target:
 for entry in source.infolist():
  data=source.read(entry)
  if entry.filename=='Contents/section0.xml' and mode!='damaged':
   before,pic=data.split(b'<hp:pic ',1)
   prop=mode.encode()+b'="'
   assert prop+b'0"' in pic
   data=before+b'<hp:pic '+pic.replace(prop+b'0"',prop+b'1"',1)
  if mode=='damaged' and entry.filename.startswith('BinData/'): data=data[:20]
  target.writestr(entry,data)
sys.stdout.buffer.write(out.getvalue())
`,variant],{input:generated(),timeout:5000});
    assert.throws(()=>inspectFile(bytes),/NO_SAFE_TARGET|OPEN_INVALID_IMAGE/,variant);
  }
  assert.throws(()=>inspectFile(generated('a'.repeat(2049))),/NO_SAFE_TARGET/);
});

function client(bytes){
  const d=open(bytes),a=new RhwpAdapter(d),i=new Interaction(a);
  return {d,a,i,close(){i.history.clear();d.free()}};
}
function compare(bytes){
  const source=inspectFile(bytes),frame=startFrame(source);
  assert.deepEqual(source.keys,{});
  const personal=client(bytes),peer=client(bytes);
  const folder=mkdtempSync(join(tmpdir(),'picture-only-'));
  let room;
  try{
    const control=JSON.parse(personal.d.getControls()).find(c=>c.ctrlId==='gso').controlIndex;
    const s={kind:'object',focus:{kind:'body',sec:0,para:0,offset:0},control};
    const props=d=>JSON.parse(d.getPictureProperties(0,0,control));
    const p=props(personal.d);
    const command={type:'picture',change:{action:'properties',width:p.width+283,height:p.height+283}};
    personal.i.finishSelection(structuredClone(s));
    personal.i.execute(structuredClone(command));
    personal.a.completeLocalBodyFlow();
    assert.equal(props(personal.d).width,p.width+283);
    const expected=sha(exportCheckedCoreHwpx.call(personal.a).bytes);
    peer.i.finishSelection(s);
    const op=wire(editAction(peer.i,s,command,frame,'A','A.1'));
    assert.equal(op.target,'@drawing');
    assert(executeEdit(peer.d,frame,op).changed);
    assert.equal(sha(checkedExport(peer.d)),expected);
    room=createDocument(folder,{credentials:freshCredentials(2),source,expires:Date.now()+180000});
    const submit=action=>room.run({kind:'submit',joinedAt:0,actor:'A',action:wire(action)});
    const initial=room.verify().sha;
    const stale=wire(op);stale.drawing.items[0].stamp='bad';
    assert.throws(()=>submit(stale));
    assert.throws(()=>submit({...op,target:'b0_0'}));
    assert.equal(room.verify().sha,initial);
    submit(op);
    const saved=room.verify();
    assert.equal(saved.sha,expected);
    const copy=open(saved.bytes);
    try{assert.deepEqual(props(copy),props(personal.d))}finally{copy.free()}
    submit({type:'undo',actor:'A',id:'A.2',base:1,group:op.group,target:op.target});
    assert.equal(room.verify().sha,initial);
    submit({type:'redo',actor:'A',id:'A.3',base:2,group:op.group,target:op.target});
    assert.equal(room.verify().sha,expected);
    room.restart();
    assert.equal(room.verify().sha,expected);
  }finally{
    room?.dispose();personal.close();peer.close();rmSync(folder,{recursive:true,force:true});
  }
}
test('inline picture without any text flow matches personal resize, undo, redo and restart',()=>compare(generated()));
if(process.env.ONEDIT_BODY_PICTURE)
  test('existing picture-only control',()=>compare(readFileSync(process.env.ONEDIT_BODY_PICTURE)));
