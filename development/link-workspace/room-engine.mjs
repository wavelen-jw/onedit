import {historyPages,maxPeerWrites} from './room-delivery.mjs';
// One checked document and its durable lineage. Only a worker (or the in-process
// single-room test controller) imports this file. Never transfer a native handle.
import {readFileSync,existsSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {inflateRawSync} from 'node:zlib';
import {isDeepStrictEqual as same} from 'node:util';
import assert from 'node:assert/strict';
import {History,configureLedger,createLedgerTables} from './room-history.mjs';
import {actorFor,initialLink,readLink,storeLink,createFile,createRecord} from './room-access.mjs';
import {fileDigest} from './workspace-integrity.mjs';
import {pin} from './workspace-assets.mjs';
import {open,inspectFile,discover,sha,checkedExport,validateCopy,keyOf} from './source.mjs';
const {advance,affected,enhanced,projectJournal,structural,withTextOrigin}=await import('./'+readFileSync('runtime.path','utf8').trim()+'/src/live-edit.js');
const {Flow,rich:readStyles,change,fieldText}=await import('./'+readFileSync('runtime.path','utf8').trim()+'/src/live-flow.js');
const {locateRange,unchangedHistory,affectedByRange,checkedWrite}=await import('./'+readFileSync('runtime.path','utf8').trim()+'/src/live-range.js');
const {redoGuard,Model,operation,patches,must,value,boundary,actorPattern,submission,anchoredEdit}=await import('./'+readFileSync('runtime.path','utf8').trim()+'/src/live-model.js');

const baseKeys='type actor id base target group reviewAt';
const keys=extra=>new Set((baseKeys+' '+extra).split(' '));
const envelopes=new Map([
  ['write',keys('inputAt left right cut text format paste hostReceipt members')],
  ['edit',keys('hostReceipt fitColumn batch command cut kind drawing offset anchor phase typing record pin edge')],
  ['undo',keys('')],['redo',keys('')]
]);
export function checkEnvelope(op){
  const schema=envelopes.get(op?.type);
  must(schema&&Object.keys(op).every(k=>schema.has(k)),'INVALID_OPERATION');
  if(op.type==='write'&&op.members){
    must(Array.isArray(op.members),'INVALID_OPERATION');
    for(const m of op.members){must(m?.type==='write'&&!m.members,'INVALID_OPERATION');checkEnvelope(m)}
  }
}
export function createDocument(folder,{storagePin=pin,credentials:access,expires,hostOnly,lifetime,history,session,source,crashHook,trace,stage,connection,reserveMiB,checked=inspectFile}){
  const recovery=history==='recovery-base-v1';
  assert(!recovery||hostOnly&&lifetime==='explicit-close-v1','LEDGER_POLICY');
  const room=access.room,tickets=access.tickets.map((t,i)=>[t,String.fromCharCode(65+i)]);
  const dbfile=join(folder,'changes.db');
  const documentFile=join(folder,'document.json'),originFile=join(folder,'original.hwpx');
  const resume=existsSync(source&&!connection?dbfile:documentFile);
  if(resume&&!connection)assert(existsSync(dbfile),'LEDGER_STATE');
  const events=trace??{push(){}};
  const writers=new Map();
  let failNext=false,serialized,lastFit,inherited;
  // A strict post-check proves the weaker precondition of the very next
  // plain insertion. Never carry a proof across a rollback, Undo or export.
  const plain=op=>op.type==='write'&&!op.hostReceipt&&!op.format&&!op.members&&
    !op.cut.length&&!op.text.includes('\n');
  let identity,keys,seed,styles,index,fileSha,bytes,edit,texts,checkedContent,initial,filename;
  let contentChecks;
  let memberBytes,memberSha,attachment,retained=0,historyWeight=0;
  const editWeight=action=>768+Buffer.byteLength(JSON.stringify(action))+
    (action.text?.length??0)*240+(action.cut?.length??0)*16;
  let journal,epochFields;
  const pages=historyPages();
  let model,log,revision,db,doc;
  const origin=()=>({seed,styles,keys});
  const baselines=new WeakMap(),grids=new WeakMap();
  function guard(d,f,m){
    return compareGuard(checkedContent(d,true,f,m),f,m);
  }
  function compareGuard(state,f,m){
    assert.deepEqual(state.texts,m.texts());
    if(!baselines.has(f.keys)){
      const {grid,remaining,sec,para}=state;
      baselines.set(f.keys,{grid,remaining,sec,para});
    }
    // A checked edge move can split a logical column without changing the
    // physical owners. Only that grid gets a new baseline. All other guards
    // continue to compare against the same original document and fields.
    for(const k of ['remaining','sec','para'])assert.deepEqual(state[k],baselines.get(f.keys)[k]);
    if(f.gridKey===f.keys)assert.deepEqual(state.grid,baselines.get(f.keys).grid);
    else if(!grids.has(f.gridKey))grids.set(f.gridKey,state.grid);
    else assert.deepEqual(state.grid,grids.get(f.gridKey));
    return state;
  }
  // Near-simultaneous commits need only the original visible atoms of the
  // requested flow. Never trust a client's reconstructed base interval.
  // This is a fast path only. validateSource replays from the log for
  // older bases. Do not retain 128 full arrays from large text fields.
  const recentLimit=128*1024;
  let recent=[];
  function rememberBefore(t,atoms,seq,actor,buffer=recent){
    // A run of pure insertions need not retain a full array per key. Prove
    // the inverse splice against the *actual* adjacent snapshots, by object
    // identity (including cut and style metadata), never by the wire edit.
    // The newest snapshot stays materialized for the common one-step race.
    const prev=buffer.at(-1);
    if(prev?.t===t&&prev.atoms&&atoms.length>prev.length){
      const added=atoms.length-prev.length;
      let at=0;
      while(at<prev.length&&prev.atoms[at]===atoms[at])at++;
      let end=prev.length;
      while(end>at&&prev.atoms[end-1]===atoms[end-1+added])end--;
      if(end===at){
        prev.at=at;prev.added=added;prev.atoms=undefined;
      }
    }
    buffer.push({t,atoms,seq,actor,length:atoms.length});
    let references=0;
    for(let i=buffer.length-1;i>=0;i--){
      // Bound reconstruction work by the original uncompressed lengths.
      references+=buffer[i].length;
      if(references>recentLimit||buffer.length-i>128){buffer.splice(0,i+1);break}
    }
  }
  function priorAtoms(touched){
    if(touched[0].atoms)return touched[0].atoms;
    const end=touched.findIndex(r=>r.atoms);
    if(end<0)return; // fall back to full replay
    const result=touched[end].atoms.slice();
    for(let i=end-1;i>=0;i--){
      const r=touched[i];
      if(r.seq+1!==touched[i+1].seq||result.length!==r.length+r.added)return;
      result.splice(r.at,r.added);
    }
    return result;
  }
  let byId=new Map();
  const receipts=new Map();
  function indexCommitted(entry){
    log.push(entry);
    byId.set(entry.action.id,entry);
    if(entry.action.hostReceipt)receipts.set(entry.action.hostReceipt,entry);
  }
  // document.json is published last. A retry may complete the prefix left
  // by a stopped worker, but must never replace an original or reset access.
  function prepareUpload(){
    const original=lstatSync(originFile,{throwIfNoEntry:false});
    const link=lstatSync(join(folder,'link.json'),{throwIfNoEntry:false});
    const state=initialLink({hostOnly,lifetime,expires});
    const previous=db.prepare('SELECT head FROM anchor WHERE room=?').get(room);
    if(original)must(original.isFile()&&original.size===bytes.length&&
      fileDigest(originFile,Buffer.alloc(65536))===fileSha,'ALREADY_OPEN');
    if(link)must(original&&link.isFile()&&same(readLink(folder,access),state),'ALREADY_OPEN');
    if(previous)must(link&&previous.head===0,'ALREADY_OPEN');
    for(const table of ['edits','clients','revoked','host_decisions'])
      must(!db.prepare('SELECT 1 FROM '+table+' WHERE room=? LIMIT 1').get(room),'ALREADY_OPEN');
    if(!original)createFile(originFile,bytes);
    if(!link)storeLink(folder,access,state,false);
    // History checks an existing anchor's full document, filename and ACL binding.
    return !previous;
  }
  function boot(create=false,fromBase=false){
    db=connection??new DatabaseSync(dbfile);
    if(!connection){configureLedger(db);createLedgerTables(db)}
    if(create&&!source)create=prepareUpload();
    journal=new History(db,identity,actorPattern,crashHook,stage,{room,create,recovery,reserveMiB});
    if(fromBase)assert(journal.recovery?.floor>0&&journal.recovery.start?.bytes,'LEDGER_BASE');
    for(const row of db.prepare('SELECT actor FROM revoked WHERE room=?').all(room))writers.set(row.actor,false);
    if(!recovery)useVersion(replay(journal.head));
    else if(session){
      // A live grant survived a worker cache eviction. Keep its exact atom
      // identities, even if the durable recovery prefix has moved meanwhile.
      assert(session.head===journal.head,'SESSION_STALE');
      journal.edition=session.edition;
      if(session.bytes)setSeed(session.bytes,new Set(session.continued));
      const actions=session.blocks.flatMap(b=>JSON.parse(inflateRawSync(b).toString())).concat(session.tail);
      assert(actions.length+session.edition===journal.head,'SESSION_STALE');
      const proof=journal.recovery.meta,count=journal.recovery.floor-session.edition;
      let resumed;
      if(proof?.edition===session.edition&&count>=proofMinimum&&actions.every(scalar)){
        try{resumed=rebuild(actions,count,{matches:h=>h===proof.sha})}
        catch(e){if(e instanceof WebAssembly.RuntimeError)throw e}
      }
      useVersion(resumed??rebuild(actions));
      session=undefined;
    }else if(journal.head){
      const input=journal.recovery.start?.bytes??bytes;
      const tail=journal.actions(journal.head);
      let result=input;
      if(tail.length){
        const d=open(input);
        try{
          for(const action of tail)applyForward(d,action.patch);
          result=checkedExport(d);
          validateCopy(d,open(result));
        }finally{d.free()}
      }
      journal.recovery.start=undefined;
      const continued=new Set(journal.recovery.meta?.continued);
      for(const action of tail)continued.add(keyOf(action.patch.pos));
      setSeed(result,continued);
      // A fresh epoch has no inherited personal Undo or peer continuations.
      // head never rewinds. The Host already binds requests to edition+revision.
      journal.edition=journal.head;
      useVersion(rebuild([]));
      serialized={seq:0,bytes,sha:sha(bytes),continued:epochFields};
      if(tail.length)journal.snapshot(serialized,'base');
    }else useVersion(rebuild([]));
    if(recovery)journal.recovery.start=undefined;
  }
  function continuedFields(flow){
    const result=[];
    for(const {position:p,lengths} of flow.byName.values()){
      if(p.kind==='body'){
        for(let i=0;i<lengths.length;i++)if(lengths[i]>2048)result.push(keyOf({...p,para:p.para+i}));
      }else if(lengths.reduce((s,n)=>s+n+1,-1)>8192)result.push(keyOf(p));
    }
    return result.length?result:undefined;
  }
  function setSeed(data,continued){
    // A previously editable field may now exceed the fresh admission size.
    // Do not share this discovery result with the upload cache.
    const input=inspectFile(data,continued);
    assert.equal(input.attachment,attachment,'LEDGER_ATTACHMENT');
    ({keys,seed,styles,bytes,edit,texts,checkedContent,contentChecks,initial,memberBytes}=input);
    memberSha=memberBytes?sha(memberBytes):input.fileSha;
    epochFields=continuedFields(new Flow(keys,seed));
    baselines.set(keys,initial);
    retained=128*1024+bytes.length*3+(memberBytes?.length??0)+
      Object.values(seed).reduce((n,s)=>n+s.length*240,0)+input.counts.pages*48*1024;
  }
  // Persist only the physical, validated effect of a scalar edit. Replaying
  // "undo group G" would require retaining every group back to the beginning.
  // Splits, rich changes and non-contiguous effects take the checked native
  // snapshot path instead of approximating a splice across boundaries.
  function forward(t,diff,before,after){
    if(diff.length!==1)return;
    const [{from,to,put}]=diff;
    if(/[\r\n\u2028\u2029]/u.test(put))return;
    const pos=index.point(t,from),end=index.point(t,to);
    if(end.offset-pos.offset!==to-from||end.para!==pos.para||end.cellPara!==pos.cellPara)return;
    const start=from-pos.offset;
    let stop=to;
    while(stop<before.length&&before[stop].value!=='\n')stop++;
    const putShapes=after.slice(from,from+[...put].length).map(a=>a.shape);
    if(!putShapes.every(Number.isSafeInteger))return;
    return {pos,end:end.offset,put,putShapes,before:sha(value(before.slice(start,stop)))};
  }
  function applyForward(d,patch){
    const {pos,end,put,putShapes,before}=patch;
    const current=fieldText(d,pos);
    assert(typeof current==='string'&&sha(current)===before,'LEDGER_POSITION');
    const positions={row:{...pos,offset:0}},values={row:current};
    const old=new Model(values,readStyles(d,positions,values)).visible('row');
    const from=pos.offset;
    assert(from>=0&&from<=end&&end<=old.length&&[...put].length===putShapes.length,'LEDGER_RANGE');
    const added=[...put].map((v,i)=>({value:v,id:'add'+i,shape:putShapes[i],owner:'',cuts:[]}));
    const next=old.slice(0,from).concat(added,old.slice(end));
    change(d,new Flow(positions,values),'row',old,next,[{from,to:end,put}]);
  }
  // Only durable, scalar prefixes are candidates. Rebuild a detached
  // native handle from the last verified base, folding splices by physical
  // paragraph. A projection is accepted only for a byte-identical export
  // and the full round-trip checks against the captured copy-on-write model.
  // Never mutate or restore a snapshot on the live document between calls.
  function prepareBase(){
    const r=journal.recovery;
    if(!r?.due(journal.head,0)||journal.prepared)return;
    const prefix=journal.freeze(),flow=index,frozen=model;
    const witness=sha(checkedExport(doc));
    function* detached(){
      const stored=r.read.get(room,'base');
      assert(stored?stored.seq===r.floor&&sha(stored.bytes)===r.meta.sha:r.floor===0,'LEDGER_BASE');
      const d=open(stored?.bytes??bytes);
      try{
        yield;
        const groups=new Map();
        for(const action of journal.actions(prefix.seq)){
          const patch=action.patch,k=JSON.stringify({...patch.pos,offset:0});
          let group=groups.get(k);
          if(!group)groups.set(k,group=[]);
          group.push(patch);
        }
        yield;
        for(const group of groups.values()){
          const pos={...group[0].pos,offset:0},positions={row:pos},values={row:fieldText(d,pos)};
          const old=new Model(values,readStyles(d,positions,values)).visible('row');
          const next=old.slice();
          for(const [i,p] of group.entries()){
            const from=p.pos.offset;
            assert(sha(value(next))===p.before&&from>=0&&from<=p.end&&p.end<=next.length,'LEDGER_POSITION');
            const added=[...p.put].map((v,j)=>({value:v,id:'add'+i+':'+j,shape:p.putShapes[j],owner:'',cuts:[]}));
            assert(added.length===p.putShapes.length,'LEDGER_RANGE');
            next.splice(from,p.end-from,...added);
            if(i%32===31)yield;
          }
          change(d,new Flow(positions,values),'row',old,next);
          yield;
        }
        const expected=compareGuard(yield* contentChecks(d,true,flow,frozen),flow,frozen);
        yield;
        const b=checkedExport(d);
        assert(witness===sha(b),'PROJECTION_CHANGED');
        yield;
        const fresh=open(b);
        let owned=true;
        try{
          yield;
          assert.equal(fresh.workspaceAttachmentProof(),attachment,'ROUNDTRIP_DRIFT');
          assert.deepEqual(yield* contentChecks(fresh,true,flow,frozen),expected);
          yield;
          owned=false;
          validateCopy(d,fresh);
        }finally{if(owned)fresh.free()}
        yield;
        const copy={bytes:b,sha:witness,continued:continuedFields(flow)};
        prefix.install(copy);
      }finally{d.free()}
    }
    return {current:prefix.current,steps:detached()};
  }
  const proofMinimum=128;
  const scalar=op=>op.type==='undo'||op.type==='redo'||(op.type==='write'&&
    !op.format&&!op.members&&!op.hostReceipt&&!/[\r\n\u2028\u2029]/u.test(op.text));
  // Reconstruct every atom, tombstone, actor group and original interval.
  // Project the net difference only for a previously verified scalar prefix.
  // It is usable solely if the actual checked export matches byte for byte.
  function recoverPrefix(candidate,actions,count,proof){
    const {doc,model,log,byId,recent}=candidate;
    const touched=new Map();
    for(let i=0;i<count;i++){
      const action=actions[i],t=action.target,prev=model.visible(t);
      if(!touched.has(t))touched.set(t,prev);
      validateSource(action,candidate);
      model.apply(action);
      const seq=++candidate.revision;
      rememberBefore(t,prev,seq,action.actor,recent);
      const entry={action,seq};byId.set(action.id,entry);log.push(entry);
    }
    for(const [t,prev] of touched){
      const now=model.visible(t);
      const ps=patches(prev,now);
      // A deletion crossing a paragraph boundary can move later anchors.
      for(const p of ps)assert(!prev.slice(p.from,p.to).some(a=>a.value==='\n'),'MOVED_ANCHOR');
      edit(doc,t,ps,candidate.index,prev,now);
    }
    candidate.index=candidate.index.updated(model,touched.keys());
    const copy=verified(candidate);
    assert(proof.matches(copy.sha),'PROJECTION_CHANGED');
    if(count===actions.length)candidate.copy=copy;
  }
  function replay(at){
    const actions=journal.actions(at);
    if(at===journal.head&&actions.length>=proofMinimum&&actions.every(scalar)){
      const proof=journal.checkpoint(pin);
      const count=proof?actions.length-proof.tail:0;
      if(count>=proofMinimum){
        try{
          const result=rebuild(actions,count,proof);
          events.push({event:'replay-verified',count});
          return result;
        }catch(error){
          if(error instanceof WebAssembly.RuntimeError)throw error;
          events.push({event:'replay-fallback'});
        }
      }
    }
    return rebuild(actions);
  }
  function rebuild(actions,count=0,proof){
    const candidate={model:new Model(seed,styles),doc:open(bytes),index:new Flow(keys,seed),
      log:[],byId:new Map(),revision:0,recent:[]};
    const {doc,model,log,byId,recent}=candidate;
    try{
      if(actions.some(op=>op.type==='edit'||op.format||op.members)){
        const frame=projectJournal(doc,origin(),actions);
        candidate.model=frame.model;candidate.index=frame.flow;
        for(const action of actions){
          const entry={action,seq:++candidate.revision};byId.set(action.id,entry);log.push(entry);
        }
        candidate.inherited=guard(doc,frame.flow,frame.model).inherited;
        return candidate;
      }
      withTextOrigin(doc,actions,after=>{
        if(count)recoverPrefix(candidate,actions,count,proof);
        let prior;
        for(let i=candidate.revision;i<actions.length;i++){
          const action=actions[i];
          const t=action.target,prev=model.visible(t);
          validateSource(action,candidate);
          model.apply(action);
          const now=model.visible(t);
          const reuse=plain(action);
          const checked=edit(doc,t,patches(prev,now),candidate.index,prev,now,reuse?prior:undefined);
          prior=reuse?checked:undefined;
          after(action,model);
          candidate.index=candidate.index.updated(model,[t]);
          const seq=++candidate.revision;
          rememberBefore(t,prev,seq,action.actor,recent);
          const entry={action,seq};byId.set(action.id,entry);log.push(entry);
        }
      });
      assert.deepEqual(texts(doc,candidate.index),model.texts());
      return candidate;
    }catch(error){doc.free();throw error}
  }
  function useVersion(next){
    lastFit=undefined;
    pages.clear();
    const prior=doc;
    ({model,index,doc,log,byId,revision,recent,inherited}=next);
    serialized=next.copy;
    prior?.free();
    receipts.clear();
    for(const e of log)if(e.action.hostReceipt)receipts.set(e.action.hostReceipt,e);
    historyWeight=log.reduce((size,e)=>size+editWeight(e.action),0);
  }
  function attach(checked,name){
    ({keys,seed,styles,fileSha,bytes,edit,texts,checkedContent,contentChecks,initial}=checked);
    baselines.set(keys,initial);
    ({memberBytes,attachment}=checked);
    assert.equal(!!memberBytes,!!attachment,'MISSING_PRESENTATION');
    memberSha=memberBytes?sha(memberBytes):fileSha;
    filename=name;
    // A cache weight, not an RSS measurement. Charge input, projection, scalar
    // records, native document pages and the separate checked revision buffer.
    retained=128*1024+bytes.length*3+(memberBytes?.length??0)+
      Object.values(seed).reduce((n,s)=>n+s.length*240,0)+checked.counts.pages*48*1024;
    bind();
    if(!resume&&source)storeLink(folder,access,initialLink({hostOnly,lifetime,expires}),false);
    boot(!resume);
  }
  function bind(){
    identity=sha(JSON.stringify({pin:storagePin,fileSha,...(recovery?{history}:{}),...(attachment?{attachment,memberSha}:{}),filename,room,keys,invite:sha(access.invite),acl:tickets.map(([t,a])=>[sha(t),a])}));
  }
  // With a verified replacement base the original is never served as the
  // working document. Recompute its binding from checked bytes and physical
  // targets, but don't export and re-open that unused snapshot a second time.
  // History verifies the binding, base and tail before setSeed re-admits
  // the actual working document with its full round-trip checks.
  function recoverBase(original,state){
    if(!recovery||session||!connection||
        !connection.prepare("SELECT 1 FROM room_bases WHERE room=? AND kind='base' AND seq>0").get(room))return false;
    const originalDoc=open(original);
    try{
      if(originalDoc.workspaceAttachmentProof()||originalDoc.macroPreservationProof())return false;
      keys=discover(originalDoc).keys;
      attachment='';fileSha=state.sha;filename=state.filename;
      bind();
    }finally{originalDoc.free()}
    boot(false,true);
    return true;
  }
  // A stale sender has seen its base plus its own queued edits. In an
  // insertion-only suffix, erasing peer insertions preserves the order of
  // every other atom iff the sender did not use them as anchors. Grouped
  // inserts attach to the left and new groups to the right in either view.
  // Never infer the original range for a cut, history action or structural edit.
  function insertionSource(op,model,log){
    if(model.commands.size||model.reordered.has(op.target)||!Array.isArray(op.cut)||op.cut.length)return;
    const peers=new Set();
    for(let i=op.base;i<log.length;i++){
      const a=log[i].action;
      if(a.type!=='write'||a.cut.length||a.members||a.hostReceipt||a.format||
          a.inputAt!==undefined||model.replacements.has(a.group))return;
      if(a.actor===op.actor){
        if(a.base>op.base||peers.has(a.left)||peers.has(a.right))return;
      }else if(a.target===op.target){
        let index=0;
        for(const _ of a.text)peers.add(a.id+':'+index++);
      }
    }
    const current=model.visible(op.target);
    return peers.size?current.filter(a=>!peers.has(a.id)):current;
  }
  function validateSource(op,snapshot){
    const {model,log,revision,recent}=snapshot;
    // A client has seen all commits through base, plus its own local outstanding changes.
    // Check the actual original interval again. Coordinates alone are never sufficient.
    must(op.base<=revision&&op.base>=0&&Number.isSafeInteger(op.base),'BAD_BASE');
    if(op.reviewAt!==undefined)must(op.type==='write'&&op.base===revision&&op.reviewAt===revision,'STALE_REVIEW');
    if(op.type==='edit'){
      if(op.command?.type==='move-grip')must(op.base===revision||log.slice(op.base).every(x=>x.action.actor===op.actor),'STALE_TARGET');
      // advance performs the identical endpoint/permission check under
      // rollback. Only stale submissions need an earlier conflict scan.
      if(op.base===revision)return;
      let targets;
      try{({targets}=affected({model,flow:index},op,doc))}
      catch(e){if(e.message==='STALE_TARGET')throw e;throw Error('EDIT_REFUSED',{cause:e})}
      // Other flows can commit while a command is en route. Never redirect
      // an old row/column or a shifted text selection onto its successor.
      for(let i=op.base;i<revision;i++){
        const a=log[i].action;
        if(a.actor===op.actor||!targets.has(a.target)&&!model.batches.get(a.group)?.some(m=>targets.has(m.target)))continue;
        const c=model.commands.get(a.group);
        must(c&&!structural(c.record)&&!structural(op.record),'STALE_TARGET');
      }
      return;
    }
    if(op.type!=='write')return;
    must(typeof op.target==='string'&&model.fields.has(op.target),'STALE_TARGET');
    let v;
    if(op.base===revision||log.slice(op.base).every(e=>e.action.actor===op.actor)){
      v=model.visible(op.target);
    }else if(op.base>=revision-recent.length){
      const touched=recent.filter(it=>it.t===op.target&&it.seq>op.base);
      v=touched.some(it=>it.actor===op.actor)?insertionSource(op,model,log)
        :touched.length?priorAtoms(touched):model.visible(op.target);
    }
    if(!v){
      // Reconstruct an in-flight chain of local keys. Only text is needed.
      if(model.commands.size){
        // Recover the exact source interval for queued keystrokes. A missing
        // table generation cannot be reconstructed from the original seed.
        const actions=log.filter(e=>e.seq<=op.base||e.action.actor===op.actor).map(e=>e.action);
        const prior=open(bytes);
        try{v=projectJournal(prior,origin(),actions).model.visible(op.target)}finally{prior.free()}
      }else{
        const atSource=new Model(seed);
        for(const e of log)if(e.seq<=op.base||e.action.actor===op.actor)atSource.apply(e.action);
        v=atSource.visible(op.target);
      }
    }
    const from=op.left===null?0:v.findIndex(a=>a.id===op.left)+1;
    const to=op.right===null?v.length:v.findIndex(a=>a.id===op.right);
    must((op.left===null||from>0)&&from<=to&&same(v.slice(from,to).map(a=>a.id),op.cut),'SOURCE_MISMATCH');
    must(boundary(v,from,to),'GRAPHEME');
  }
  // Rebuild a single ordinary scalar replacement from the current authoritative
  // flow. No action, native coordinates or character style IDs from the host.
  function approvedWrite(job){
    const {proposal:p,receipt}=job.hostEdit;
    const decision=db.prepare('SELECT generation,cancelled FROM host_decisions WHERE room=? AND receipt=?').get(room,receipt);
    must(decision&&!decision.cancelled&&decision.generation===p.range.generation,'STALE_TARGET');
    const {target,edition,revision:base}=p.range;
    must(Number.isSafeInteger(base)&&base>=0&&base<=revision&&
      affectedByRange(p.range).every(k=>log.slice(base).every(e=>unchangedHistory(e.action,model,k))),'STALE_TARGET');
    must(doc.pageCount()===p.layout?.beforePages,'STALE_TARGET');
    const {from,to,proof}=locateRange(index,model,p.range,doc);
    must(sha(JSON.stringify(proof))===p.range.stamp,'STALE_TARGET');
    must(edition===journal.edition,'STALE_TARGET');
    must(p.range.memoId!==undefined?base===revision&&target==='@memo':model.fields.has(target)&&index.byName.has(target),'STALE_TARGET');
    must(!receipts.has(receipt),'OP_CONFLICT');
    const id=job.actor+'.'+(journal.serial(job.actor)+1);
    return checkedWrite(doc,index,model,p.range,p.before,p.after,job.actor,id,revision,receipt);
  }
  function handle(op,actor,joinedAt,until,approvedLayout,previous,embedded,undoFrom) {
    must(writers.get(actor)!==false&&op.actor===actor,'ACCESS');
    // Validate the client envelope before duplicate comparison and journalling.
    must(!Object.hasOwn(op,'committed'),'INVALID_RECEIPT');
    checkEnvelope(op);
    if(byId.has(op.id)){
      const seen=byId.get(op.id);must(same(submission(seen.action),op),'OP_CONFLICT');
      events.push({event:'duplicate',seq:seen.seq,actor});return {entry:seen,duplicate:true};
    }
    if(op.inputAt!==undefined)must(op.type==='write'&&Number.isSafeInteger(op.inputAt)&&op.inputAt>0&&op.inputAt<=Date.now()+1000,'STALE_TARGET');
    if(recovery){
      must(Number(op.id.split('.')[1])>journal.serial(actor),'OP_CONFLICT');
      if(op.group!==op.id||op.type==='undo'||op.type==='redo')
        must(byId.get(op.group)?.seq>undoFrom,'NOT_OWN_TOP');
    }
    if(op.type==='redo'&&embedded)must(!redoGuard(log,op.group,recovery?undoFrom:joinedAt,model),'STALE_TARGET');
    const rich=enhanced(op,model);
    if(!model.fields.has(op.target)&&!anchoredEdit(op)&&!(rich&&['undo','redo'].includes(op.type)))throw Error('STALE_TARGET');
    validateSource(op,{model,log,revision,recent});
    if(rich){
      const stale=op.type==='edit'&&op.base<revision&&log.slice(op.base).some(e=>e.action.actor!==actor);
      if(stale)op={...op};
      const verifyOrigin=stale?()=>{
        // Only allocate a temporary copy for a real witness conflict. The
        // base includes the author's own still-pending FIFO, in original form.
        const branch=log.filter(e=>e.seq<=op.base||e.action.actor===actor)
          .map(e=>e.seq<=op.base?e.action:submission(e.action));
        const original=open(bytes);
        try{
          const frame=projectJournal(original,origin(),branch);
          advance(original,frame,op);
        }finally{original.free()}
      }:undefined;
      const entry={action:op,seq:revision+1},travel=op.type==='undo'||op.type==='redo';
      const current={model,flow:index},original=doc;
      const snap=travel?null:doc.saveSnapshot();
      let f,candidate=doc,nextFit;
      try{
        if(travel)candidate=open(bytes);
        f=travel?projectJournal(candidate,origin(),[...log.map(e=>e.action),op]):
          advance(doc,current,op,op.base>=joinedAt,false,false,verifyOrigin);
        nextFit=guard(candidate,f.flow,f.model).inherited;
        // Once a resize fixes a previously clipped cell, the next edit may
        // not reintroduce that defect. Explicit history travel restores
        // already verified versions. Publish only after the journal commits.
        if(!travel&&nextFit)for(const k of nextFit)
          if(model.restyled.has(k)&&!inherited?.has(k))throw Error('CELL_FIT');
        if(op.hostReceipt){
          must(candidate.pageCount()===approvedLayout?.afterPages,'STALE_TARGET');
          verified({doc:candidate,index:f.flow,model:f.model,revision:revision+1});
        }
        // Validate resource references, the checked-open budget and the
        // independent document graph before making a new object durable.
        const effect=travel?model.commands.get(op.group):op;
        if(effect?.type==='edit'&&(effect.drawing||effect.record?.checkCopy)){
          const fresh=open(checkedExport(candidate));
          try{assert.deepEqual(guard(fresh,f.flow,f.model).inherited,nextFit,'CELL_FIT')}catch(e){fresh.free();throw e}
          validateCopy(candidate,fresh);
        }
        if(failNext){failNext=false;throw Error('DURABILITY_FAILED')}
        checkExpiry(until);journal.append(op,journal.head,recovery?{
          capture:()=>verified({doc:candidate,index:f.flow,model:f.model,revision:revision+1})
        }:undefined);
      }catch(error){
        if(candidate!==original)candidate.free();
        if(snap!==null)original.restoreSnapshot(snap,true);
        assert.deepEqual(texts(original,index),model.texts());
        if(['DURABILITY_FAILED','EXPIRED','OVERLAPPING_REPLACE','CELL_FIT','STALE_TARGET'].includes(error?.message))throw error;
        throw Error('EDIT_REFUSED',{cause:error});
      }finally{if(snap!==null)original.discardSnapshot(snap)}
      if(original!==candidate){doc=candidate;original.free()}
      revision++;serialized=undefined;historyWeight+=editWeight(op);indexCommitted(entry);
      recent=[];index=f.flow;model=f.model;inherited=nextFit;
      return {entry,duplicate:false};
    }
    const {next:m,adopt}=model.prepareScalar(op,op.base>=joinedAt),t=op.target;
    const before=model.visible(t),after=m.visible(t),diff=patches(before,after);
    const advanced=index.updated(m,[t]);
    const entry={action:op,seq:revision+1};
    const snap=doc.saveSnapshot();
    let rewound,checked;
    try{
      const reuse=plain(op);
      const result=edit(doc,t,diff,index,before,after,
        reuse&&previous?.revision===revision?previous.fit:undefined);
      if(reuse)checked=result;
      if(op.hostReceipt){
        must(doc.pageCount()===approvedLayout?.afterPages,'STALE_TARGET');
        verified({doc,index:advanced,model:m,revision:revision+1});
      }
      must(value(after)===advanced.text(doc,t),'CORE_DIVERGED');
      // Reuse the checked in-memory seed only on the last scalar Undo.
      // Never retain a second native document or write one per keystroke.
      if(op.type==='undo'&&m.backAtTextOrigin()){
        rewound=open(bytes);
        guard(rewound,advanced,m);
      }
      if(failNext){failNext=false;throw Error('DURABILITY_FAILED')}
      checkExpiry(until);
      journal.append(op,journal.head,recovery?{
        defer:!!stage,
        patch:!rewound&&!op.hostReceipt?forward(t,diff,before,after):undefined,
        capture:()=>verified({doc:rewound??doc,index:advanced,model:m,revision:revision+1})
      }:undefined);
    }catch(err){
      rewound?.free();
      doc.restoreSnapshot(snap,true);assert.deepEqual(texts(doc,index),model.texts());throw err;
    }finally{doc.discardSnapshot(snap)}
    if(rewound){doc.free();doc=rewound}
    revision++;serialized=undefined;historyWeight+=editWeight(op);indexCommitted(entry);model=adopt();
    index=advanced;rememberBefore(t,before,revision,actor);
    events.push({event:'commit',actor,id:op.id,seq:revision,base:op.base,type:op.type,t,changed:diff});
    if(checked)lastFit={revision,fit:checked};
    return {entry,duplicate:false,length:after.length};
  }
  function verify(){
    lastFit=undefined;
    if(serialized?.seq===revision&&sha(serialized.bytes)===serialized.sha)return serialized;
    serialized=verified({doc,index,model,revision});
    if(!recovery&&revision>=proofMinimum&&log.every(e=>scalar(e.action)))journal.remember(pin,serialized.sha,reserveMiB);
    return serialized;
  }
  function verified({doc,index,model,revision}){
    const result=guard(doc,index,model);
    const b=checkedExport(doc);const verifyDoc=open(b);
    try{
      assert.equal(verifyDoc.workspaceAttachmentProof(),attachment,'ROUNDTRIP_DRIFT');
      assert.deepEqual(checkedContent(verifyDoc,true,index,model),result)
    }catch(e){verifyDoc.free();throw e}
    validateCopy(doc,verifyDoc);
    // The HTTP path only reuses this verified revision's compressed bytes.
    // Keeping the detached semantic graph would retain another copy of text.
    return {seq:revision,bytes:b,sha:sha(b),...(recovery?{continued:continuedFields(index)}:{}),...(trace?{content:result}:{})};
  }
  function dispose(){
    lastFit=undefined;
    try{doc?.free()}finally{doc=undefined;if(!connection)db?.close();db=undefined;serialized=undefined}
  }
  try{
    if(source)attach(source,'공동 문서.hwpx');
    else if(resume){
      const state=JSON.parse(readFileSync(documentFile));
      const original=readFileSync(originFile);
      assert.equal(sha(original),state.sha,'ORIGINAL_CHANGED');
      if(!recoverBase(original,state))attach(checked(original,state.sha),state.filename);
    }
  }catch(e){dispose();throw e}

  function checkExpiry(until){
    must(!until||Date.now()<until,'EXPIRED');
  }
  function stamp(){
    return db?{fileSha,memberSha,attachment:!!attachment,revision,edition:journal.edition,
      head:journal.head,digest:journal.hash}:null;
  }
  function lengths(){
    return Object.fromEntries([...model.fields.keys()].map(k=>[k,model.visible(k).length]));
  }
  // The gateway has already checked the invitation MAC and id. Require
  // that the actor was actually admitted in this document's own ledger.
  function grant(key,occupied,available){
    const prev=db.prepare('SELECT id,actor,draft_epoch FROM clients WHERE room=? AND client=?').get(room,key);
    const id=prev?.id??db.prepare('SELECT COALESCE(MAX(id),0)+1 AS id FROM clients WHERE room=?').get(room).id;
    must(id<=0xffffff,'LIMIT');
    const actor=actorFor(id);
    must(!occupied.includes(actor),'DUPLICATE_WINDOW');
    must((available===true||available.includes(actor))&&writers.get(actor)!==false,'LIMIT');
    if(!prev)db.prepare('INSERT INTO clients(room,id,client,actor) VALUES (?,?,?,?)').run(room,id,key,actor);
    else must(prev.actor===actor,'IDENTITY');
    return {actor,id,draftEpoch:prev?.draft_epoch??0};
  }
  function committedReceipt(receipt){
    return receipts.get(receipt)||(recovery&&db.prepare('SELECT revision AS seq FROM applied_receipts WHERE room=? AND receipt=?').get(room,receipt));
  }
  function execute(job){
    // Consume even for failed or non-edit jobs. No client-supplied field can
    // request reuse. This room cannot have two unacknowledged writers.
    if(job.batch){
      must(stage&&recovery&&job.kind==='submit'&&job.batch.length>=2&&job.batch.length<=maxPeerWrites,'ACCESS');
      if(!same(job.expect,stamp()))throw Error('SESSION_STALE');
      const items=[];
      for(const row of job.batch){
        const prior=journal.head;
        must(row.embedded&&row.action?.type==='write'&&!row.batch&&!row.hostEdit,'ACCESS');
        try{items.push(execute({...row,kind:'submit'}))}
        catch(e){
          // Only a normal command refusal can be isolated. A trap,
          // expiry or an uncertain journal must fence this entire turn.
          const reason=e?.message;
          if(journal.head!==prior||e instanceof WebAssembly.RuntimeError||
             !/^[A-Z][A-Z_0-9]{1,59}$/.test(reason)||reason.startsWith('LEDGER_')||
             ['EXPIRED','SESSION_STALE','OFFLINE','CORE_DIVERGED','DURABILITY_FAILED'].includes(reason))throw e;
          items.push({error:reason});
        }
      }
      return {items};
    }
    const previous=lastFit;lastFit=undefined;
    checkExpiry(job.until);
    if(job.expect&&!same(job.expect,stamp()))throw Error('SESSION_STALE');
    if(job.kind==='start'){
      must(!db&&!lstatSync(documentFile,{throwIfNoEntry:false}),'ALREADY_OPEN');
      const data=job.bytes;
      must(data.length>0&&data.length<=64*1024*1024,'OPEN_RESOURCE_LIMIT');
      must(sha(data)===job.sha,'HASH');
      const original=checked(data,job.sha);
      try{
        attach(original,job.name);
        createRecord(documentFile,{filename:job.name,sha:original.fileSha});
      }catch(e){dispose();throw e}
      return {};
    }
    must(db,'EMPTY');
    if(job.actor){
      must(writers.get(job.actor)!==false,'ACCESS');
      if(job.id)must(db.prepare('SELECT actor FROM clients WHERE room=? AND id=?').get(room,job.id)?.actor===job.actor,'TICKET');
    }
    switch(job.kind){
      case 'reserveApproval':{
        must(job.edition===journal.edition,'SESSION_STALE');
        const r=db.prepare('INSERT OR IGNORE INTO host_decisions(room,operation,receipt,generation) VALUES(?,?,?,?)')
          .run(room,job.operation,job.receipt,job.generation);
        return {reserved:r.changes===1};
      }
      case 'resolveApproval':{
        // Serialized by the room mailbox. No WAL edit may pass between
        // checking the committed receipt and durably fencing a late submit.
        must(job.edition===journal.edition,'SESSION_STALE');
        db.exec('BEGIN IMMEDIATE');
        try{
          const row=db.prepare('SELECT receipt,generation FROM host_decisions WHERE room=? AND operation=?').get(room,job.operation);
          let result={status:'unknown'};
          if(row){
            if(row.receipt!==job.receipt||row.generation!==job.generation)result={status:'denied'};
            else{
              const entry=committedReceipt(row.receipt);
              if(entry)result={status:'committed',revision:entry.seq};
              else{
                db.prepare('UPDATE host_decisions SET cancelled=1 WHERE room=? AND operation=?').run(room,job.operation);
                result={status:'cancelled'};
              }
            }
          }
          db.exec('COMMIT');
          return result;
        }catch(e){if(db.isTransaction)db.exec('ROLLBACK');throw e}
      }
      case 'lookup':{
        const e=(recovery||job.edition===journal.edition)&&committedReceipt(job.receipt);
        return e?{status:'committed',revision:e.seq}:{status:'unknown'};
      }
      case 'status':return {};
      case 'invalidateDraft':
        db.prepare('UPDATE clients SET draft_epoch=draft_epoch+1 WHERE room=? AND client=?').run(room,job.key);
        return {};
      case 'document':{
        const audience=!job.owner&&!!attachment;
        must(!audience||memberBytes,'ACCESS');
        const copy={name:filename,sha:audience||recovery&&!job.owner?memberSha:fileSha,bytes:audience?memberBytes:bytes};
        if(job.owner)return copy;
        if(!job.keys)return {...grant(job.key,job.occupied,job.available),...copy};
        // Anonymous invitations do not reserve seats. Persist their
        // independent identities together, with one immutable member copy
        // and one durable commit. Socket admission is checked again on enter.
        must(!hostOnly&&job.keys.length>1&&job.keys.length<=tickets.length,'ACCESS');
        db.exec('BEGIN IMMEDIATE');
        try{
          const members=job.keys.map(key=>{
            try{return grant(key,job.occupied,job.available)}
            catch(e){
              if(e.message==='LIMIT'||e.message==='DUPLICATE_WINDOW')return {reason:e.message};
              throw e;
            }
          });
          checkExpiry(job.until);
          db.exec('COMMIT');
          return {...copy,members};
        }catch(e){if(db.isTransaction)db.exec('ROLLBACK');throw e}
      }
      case 'enter':{
        const reset=job.edition!==journal.edition;
        must(job.fileSha===(job.actor==='A'?fileSha:memberSha),'SEED');
        must(reset||job.last<=revision,'TICKET');
        const from=reset?0:job.last;
        return {keys,seed,...(job.paged?{from}:{log:log.slice(from)}),serial:journal.serial(job.actor),lengths:lengths()};
      }
      case 'historyPage':{
        must(job.edition===journal.edition&&job.from<=revision,'STALE_TARGET');
        return job.from===revision?{serial:journal.serial(job.actor)}:{page:pages.read(log,journal.edition,job.from)};
      }
      case 'submit':{
        if(job.hostEdit)job.action=approvedWrite(job);
        const result=handle(job.action,job.actor,job.joinedAt,job.until,job.hostEdit?.proposal.layout,previous,job.embedded,job.undoFrom);
        return enhanced(job.action,model)?{...result,lengths:lengths()}:{...result,length:result.length??model.visible(job.action.target).length};
      }
      case 'confirmSave':
        must(recovery,'ACCESS');
        return journal.confirmSave(job);
      case 'save':{
        must(job.actor==='A'||!attachment,'OWNER_ATTACHMENT_ONLY');
        const copy=verify();
        if(job.registerExport&&recovery)journal.snapshot(copy,'pending');
        return copy;
      }
      case 'history':return journal.page(job.version||journal.head+1);
      case 'version':
      case 'restore':{
        const next=replay(job.version);
        let adopted=false;
        try{
          const copy=verified(next);
          if(job.kind==='version')return copy;
          if(failNext){failNext=false;throw Error('DURABILITY_FAILED')}
          journal.append(null,job.version);
          useVersion(next);adopted=true;serialized=copy;
          return {...(job.paged?{}:{log}),lengths:lengths(),serials:Object.fromEntries(job.actors.map(a=>[a,journal.serial(a)]))};
        }finally{if(!adopted)next.doc.free()}
      }
      default:throw Error('UNKNOWN_JOB');
    }
  }
  return {
    get epoch(){return recovery&&journal?.edition?bytes:undefined},
    get continued(){return epochFields},
    run(job){const result=execute(job);return {result,stamp:stamp()}},
    stamp,dispose,prepareBase,
    get prepared(){return journal?.prepared},
    retirePrefix(proof){journal?.retirePrefix(proof)},
    // Idle retirement only, never on a refusal, uncertain commit or trap.
    checkpoint(){
      if(recovery&&journal?.head>journal?.recovery.floor){
        try{journal.snapshot(verify(),'base')}
        catch(error){if(error instanceof WebAssembly.RuntimeError)throw error}
      }
      if(!recovery&&!serialized&&revision>=proofMinimum&&log.every(e=>scalar(e.action))){
        try{verify()}catch(error){if(error instanceof WebAssembly.RuntimeError)throw error}
      }
    },
    get weight(){return retained+(journal?.prepared?.bytes.length??0)+pages.weight+(serialized?.bytes.length??0)+historyWeight+recent.reduce((n,r)=>n+(r.atoms?.length??0)*8,0)},
    // Local controller only. None of these hooks are dispatched from the network.
    get log(){return log},get index(){return index},get texts(){return model.texts()},
    verify,failStorageOnce(){failNext=true},
    revoke(actor){db.prepare('INSERT OR IGNORE INTO revoked (room,actor) VALUES (?,?)').run(room,actor);writers.set(actor,false)},
    restart(){serialized=undefined;db.close();boot()}
  };
}
