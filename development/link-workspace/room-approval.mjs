// Host approval state belongs to a grant, never to the document journal.
// The gateway authenticates the route and live editor socket before handle.
// The room mailbox serializes every step with ordinary edits and revocations.
import {identity,verifyPreview} from './room-host.mjs';
import {matches,token} from './room-access.mjs';
import {sha} from './workspace-integrity.mjs';

// An idle room may not be parked while a proposal can still be approved.
export function hasPendingApproval(grant,now){
  if(grant.proposals)for(const [id,p] of grant.proposals){
    if(p.expiresAt>now)return true;
    grant.proposals.delete(id);
  }
  return false;
}

export function roomApprovals({room,recoveryBase,digest,execute,still,activity,publish}){
  const receipt=(user,edition,id)=>sha(JSON.stringify(['live-v1',room,user,edition,id]));
  const operation=id=>sha(JSON.stringify(['approval-v1',room,id]));
  const lookup=(user,edition,id)=>execute({kind:'lookup',edition,receipt:receipt(user,edition,id)});
  // The owner may resolve a lost decision even after its editor has left.
  function resolve(x,links,view){
    return execute({kind:'resolveApproval',operation:operation(x.operationId),generation:links.generation,
      edition:view.edition,receipt:receipt(x.userId,x.edition,x.operationId)});
  }
  async function handle(path,x,{owner,grant:g,socket,links,view,result,refuse}){
    const proposals=g.proposals??=new Map();
    for(const [id,p] of proposals)if(p.expiresAt<=Date.now())proposals.delete(id);
    if(path==='preview'){
      if(x.discard){
        proposals.delete(x.discard);return result({discarded:true});
      }
      const check=await verifyPreview(x,g,room,links,view,digest,proposals);
      if(check.status)return refuse(check.status,check.reason);
      proposals.set(check.proposal.proposalId,check.proposal);
      return result({ready:true});
    }
    if(!identity(x.operationId))return refuse(400,'BAD_REQUEST');
    if(path==='operation')return result(await lookup(g.userId,g.edition,x.operationId));
    // Some transports retry after a socket closes before response headers.
    // Only replay a receipt, never resubmit the command or accept a new proof.
    const completed=g.completed??=new Map();
    if(path==='apply'&&completed.has(x.operationId)){
      const prior=completed.get(x.operationId);
      if(prior.id!==x.proposalId||typeof x.proof!=='string'||!matches(prior.tokenHash,sha(x.proof)))return refuse(403,'DENIED');
      return result({status:'committed',revision:prior.revision});
    }
    const p=proposals.get(x.proposalId);
    if(!p)return refuse(409,'STALE');
    if(owner&&path==='approve'){
      if(x.previewDigest!==p.previewDigest)return refuse(403,'DENIED');
      if(p.approval)return refuse(409,'STALE');
      const prior=await lookup(g.userId,g.edition,x.operationId);
      if(prior.status!=='unknown')return refuse(409,'STALE');
      const decision=await execute({kind:'reserveApproval',operation:operation(x.operationId),
        receipt:receipt(g.userId,g.edition,x.operationId),generation:links.generation,edition:g.edition});
      if(!decision.reserved||!still(socket))return refuse(409,'STALE');
      p.operationId=x.operationId;
      p.approval={subjectId:p.proposalId,digest:p.previewDigest,binding:p.binding,sessionId:g.sessionId,kind:'edit',
        expiresAt:Math.min(Date.now()+60000,p.expiresAt,g.expiresAt),proof:token()};
      return result(p.approval);
    }
    if(path==='apply'&&p.approval&&p.operationId===x.operationId&&matches(p.approval.proof,x.proof)){
      if(!still(socket)||p.approval.expiresAt<=Date.now()||p.range.generation!==links.generation)return refuse(409,'STALE');
      activity(socket);
      proposals.delete(x.proposalId);
      try{
        const change=await execute({kind:'submit',actor:g.actor,id:g.id,joinedAt:socket.joinedAt,
          ...(recoveryBase?{undoFrom:g.undoFrom}:{}),
          hostEdit:{proposal:{range:p.range,before:p.before,after:p.after,layout:p.layout},receipt:receipt(g.userId,g.edition,x.operationId)},until:p.approval.expiresAt});
        publish(change);
        const {entry}=change;
        if(completed.size>=128)completed.delete(completed.keys().next().value);
        completed.set(x.operationId,{id:p.proposalId,tokenHash:sha(x.proof),revision:entry.seq});
        return result({status:'committed',revision:entry.seq});
      }catch(e){
        if(['STALE_TARGET','OP_CONFLICT','EXPIRED'].includes(e.message))return refuse(409,'STALE');
        if(['EDIT_REFUSED','CELL_FIT','GRAPHEME'].includes(e.message))return refuse(422,'EDIT_REFUSED');
        throw e;
      }
    }
    return refuse(403,'DENIED');
  }
  return {lookup,resolve,handle};
}
