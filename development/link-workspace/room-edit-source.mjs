// Server-side evidence for the *sender's* visible source, shared by live
// submissions, cold replay and verified-prefix recovery. No journal writes,
// mutations to the working document, grants or transaction publication here.
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual as same} from 'node:util';
import {open} from './source.mjs';

const src='./'+readFileSync('runtime.path','utf8').trim()+'/src/';
const {advance,affected,projectJournal,structural}=await import(src+'live-edit.js');
const {Model,must,boundary,submission}=await import(src+'live-model.js');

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

// Near-simultaneous commits need only the original visible atoms of the
// requested flow. Never trust a client's reconstructed base interval.
// This is a fast path only. validateSource replays from the log for
// older bases. Do not retain 128 full arrays from large text fields.
const recentLimit=128*1024;
export class RecentIntervals {
  #rows=[];
  get weight(){return this.#rows.reduce((n,r)=>n+(r.atoms?.length??0)*8,0)}
  remember(t,atoms,seq,actor){
    const buffer=this.#rows;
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
  #priorAtoms(touched){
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
  source(op,{model,log,revision}){
    if(op.base<revision-this.#rows.length)return;
    const touched=this.#rows.filter(it=>it.t===op.target&&it.seq>op.base);
    if(touched.some(it=>it.actor===op.actor))return insertionSource(op,model,log);
    return touched.length?this.#priorAtoms(touched):model.visible(op.target);
  }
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

// All entries through the base, then only this author's outstanding FIFO.
// A text reconstruction needs the server's recorded actions. A command
// witness needs the uncommitted form of the sender's own later actions.
function senderBranch(log,op,asSubmitted){
  return log.filter(e=>e.seq<=op.base||e.action.actor===op.actor)
    .map(e=>asSubmitted&&e.seq>op.base?submission(e.action):e.action);
}
function peerAfterBase(log,op){
  for(let i=op.base;i<log.length;i++)if(log[i].action.actor!==op.actor)return true;
  return false;
}

function replayTextSource(op,{model,log},getOriginal){
  const {bytes,origin}=getOriginal();
  if(model.commands.size){
    // A missing table generation cannot be reconstructed from the text seed.
    const actions=senderBranch(log,op,false), prior=open(bytes);
    try{return projectJournal(prior,origin,actions).model.visible(op.target)}
    finally{prior.free()}
  }
  const atSource=new Model(origin.seed);
  for(const e of log)if(e.seq<=op.base||e.action.actor===op.actor)atSource.apply(e.action);
  return atSource.visible(op.target);
}

function validateTextSource(op,snapshot,getOriginal){
  const {model,log,revision,recent}=snapshot;
  must(typeof op.target==='string'&&model.fields.has(op.target),'STALE_TARGET');
  const local=op.base===revision||!peerAfterBase(log,op);
  const v=local?model.visible(op.target)
    :recent.source(op,snapshot)??replayTextSource(op,snapshot,getOriginal);
  const from=op.left===null?0:v.findIndex(a=>a.id===op.left)+1;
  const to=op.right===null?v.length:v.findIndex(a=>a.id===op.right);
  must((op.left===null||from>0)&&from<=to&&same(v.slice(from,to).map(a=>a.id),op.cut),'SOURCE_MISMATCH');
  must(boundary(v,from,to),'GRAPHEME');
}

function validateCommandSource(op,{model,log,revision,index,doc},getOriginal){
  // advance performs the identical endpoint/permission check under
  // rollback. Only stale submissions need an earlier conflict scan.
  if(op.base===revision)return;
  const stale=peerAfterBase(log,op);
  if(op.command?.type==='move-grip')must(!stale,'STALE_TARGET');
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
  if(!stale)return;
  // Only open a scratch document if advance actually requests the witness.
  return submitted=>{
    const {bytes,origin}=getOriginal();
    const branch=senderBranch(log,submitted,true);
    const original=open(bytes);
    try{
      const frame=projectJournal(original,origin,branch);
      advance(original,frame,submitted);
    }finally{original.free()}
  };
}

export function validateSource(op,snapshot,getOriginal){
  const {revision}=snapshot;
  // A client has seen all commits through base, plus its own local outstanding changes.
  // Check the actual original interval again. Coordinates alone are never sufficient.
  must(op.base<=revision&&op.base>=0&&Number.isSafeInteger(op.base),'BAD_BASE');
  if(op.reviewAt!==undefined)must(op.type==='write'&&op.base===revision&&op.reviewAt===revision,'STALE_REVIEW');
  if(op.type==='edit')return validateCommandSource(op,snapshot,getOriginal);
  if(op.type==='write')validateTextSource(op,snapshot,getOriginal);
}
