// Detached, process-local resumption records for explicit-close Host rooms.
// No document, native handle, editor, connection, approval or input is retained.
// A full store refuses the transfer; the gateway must keep the live grant.
export function resumeStore({maxRooms=4096,maxGrants=40960,maxBytes=16*1024*1024}={}){
  const rooms=new Map();
  let bytes=0,count=0,refusals=0;
  function forget(id){
    const r=rooms.get(id);
    if(!r)return;
    rooms.delete(id);bytes-=r.size;count-=r.grants.size;
  }
  function sweep(now){
    for(const [id,r] of rooms){
      if(now<r.next)continue;
      r.next=Infinity;
      for(const [key,g] of r.grants){
        if(g.expiresAt>now){r.next=Math.min(r.next,g.expiresAt);continue}
        r.grants.delete(key);
        count--;r.size-=g.size;bytes-=g.size;
      }
      if(!r.grants.size)forget(id);
    }
  }
  return {
    save(id,view,lastExport,grants){
      if(rooms.has(id)||rooms.size>=maxRooms){refusals++;return false}
      // Serialize just the allowlisted fields. This also detaches strings,
      // timer closures, and receipts from the live proposal and message graphs.
      const {fileSha,memberSha,attachment,revision,edition,head,digest}=view;
      const stamp={fileSha,memberSha,attachment,revision,edition,head,digest};
      const receipt=lastExport&&{head:lastExport.head,edition:lastExport.edition,sha:lastExport.sha};
      const r={view:stamp,lastExport:receipt,grants:new Map(),next:Infinity,
        size:Buffer.byteLength(JSON.stringify([id,stamp,receipt]))};
      if(count+(grants.size??grants.length)>maxGrants){refusals++;return false}
      for(const g of grants.values()){
        const {key,mirror,draftVersion,userId,documentId,sessionId,alias,role,origin,
          expiresAt,joinUntil,generation,source,edition,actor,id:actorId,draftEpoch}=g;
        const data=Buffer.from(JSON.stringify({mirror,draftVersion,userId,documentId,sessionId,
          alias,role,origin,expiresAt,joinUntil,generation,source,edition,actor,id:actorId,
          draftEpoch,windowProof:g.windowProof,undoFrom:g.undoFrom,
          completed:g.completed&&Array.from(g.completed,([op,{id,tokenHash,revision}])=>[op,{id,tokenHash,revision}])}));
        const size=Buffer.byteLength(key)+data.length;
        r.size+=size;
        if(r.size+bytes>maxBytes){refusals++;return false}
        r.grants.set(key,{expiresAt,data,size});
        r.next=Math.min(r.next,expiresAt);
      }
      rooms.set(id,r);bytes+=r.size;count+=r.grants.size;
      return true;
    },
    has:id=>rooms.has(id),
    permits(id,key){return rooms.get(id)?.grants.get(key)?.expiresAt>Date.now()},
    peek(id){
      const r=rooms.get(id);
      if(!r)return;
      const grants=[];
      for(const [key,g] of r.grants){
        if(g.expiresAt<=Date.now())continue;
        const grant=JSON.parse(g.data.toString());
        if(grant.completed)grant.completed=new Map(grant.completed);
        grants.push({...grant,key});
      }
      if(grants.length)return {view:r.view,lastExport:r.lastExport,grants};
    },
    sweep,forget,
    stats:()=>({rooms:rooms.size,grants:count,bytes,refusals}),
    clear(){rooms.clear();bytes=count=0}
  };
}
