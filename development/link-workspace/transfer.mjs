// Trusted host transaction. The caller freezes admissions, supplies server-only
// transports and persists versioned receipts keyed by the complete source stamp.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const fields=['room','source','generation','edition','revision','head'];
const same=(a,b)=>fields.every(k=>a[k]===b[k]);
async function checked(res){
  if(!res.ok)throw Error('TRANSFER_HTTP_'+res.status);
  return res;
}
async function status(post){
  return (await checked(await post('status',{}))).json();
}
async function read(post,snapshot,recover=false){
  const res=await checked(await post('export',{...snapshot,...(recover?{recover:true}:{})}));
  const b=Buffer.from(await res.arrayBuffer()),digest=createHash('sha256').update(b).digest('hex');
  assert(fields.every(k=>res.headers.get('x-'+k)===String(snapshot[k]))&&
    res.headers.get('x-original')==='1'&&digest===res.headers.get('x-sha')&&
    String(b.length)===res.headers.get('content-length'),'TRANSFER_INTEGRITY');
  return {bytes:b,digest};
}
export async function stageTransfer({source,expected,checkpoint,stage}){
  const s=await status(source);
  assert(same(s,expected),'STALE_SOURCE');
  const recover=s.closed;
  assert(!recover||s.reason==='expired'&&s.recoverable&&s.extensions?.includes('recover-final-v1'),'CLOSED_SOURCE');
  const {bytes,digest}=await read(source,expected,recover);
  // checkpoint must durably store and read back these bytes before staging.
  assert(await checkpoint(expected,bytes,digest)===digest,'CHECKPOINT_FAILED');
  const target=await stage(expected,bytes,digest);
  const next=await status(target);
  assert(next.hostOnly&&!next.closed&&next.room!==s.room&&next.source===digest&&
    !next.head&&!next.revision&&!next.edition&&!next.generation,'INVALID_TARGET');
  const verification=await read(target,next);
  // The target server has already verified the exported HWPX against its
  // independently opened document. Only the original source digest is pinned.
  assert(same(await status(source),s),'STALE_SOURCE');
  return {from:Object.fromEntries(fields.map(k=>[k,s[k]])),recover,digest,
    to:Object.fromEntries(fields.map(k=>[k,next[k]])),targetDigest:verification.digest};
}
export async function finishTransfer({source,target,receipt}){
  // Only call after persisting the receipt and target mapping. Do not admit
  // editors on the target until this conditional finish is confirmed.
  const {from,to,recover,digest}=receipt;
  const t=await status(target);
  assert(same(t,to)&&t.hostOnly&&!t.closed&&t.source===digest&&!t.head,'STALE_TARGET');
  const s=await status(source);
  assert(same(s,from),'STALE_SOURCE');
  if(s.reason===(recover?'recovered':'finished'))return {closed:true};
  assert(recover?s.reason==='expired'&&s.recoverable:!s.closed,'CLOSED_SOURCE');
  assert((await read(source,from,recover)).digest===digest,'SOURCE_CHANGED');
  const done=await (await checked(await source('finish',{...from,...(recover?{recover:true}:{})}))).json();
  assert(done.closed,'TRANSFER_UNCONFIRMED');
  return done;
}
