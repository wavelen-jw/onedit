// localStorage is synchronous and too small for even one encoded photograph.
// Keep just the unacknowledged binary command in IndexedDB and a scoped digest
// in the existing ordered outbox. An acknowledgement removes the reference
// first. No authoritative document or server-side attachment store is created.
import {unpackBinary} from './command-payload.js';
import {must,type Action,type EditorAction} from './live-model.js';

function connection(){
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('onedit.link.outbox',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('pending');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}
async function access<T>(mode:IDBTransactionMode,run:(store:IDBObjectStore)=>IDBRequest<T>){
  const db=await connection();
  try{
    return await new Promise<T>((resolve,reject)=>{
      const tx=db.transaction('pending',mode);
      const request=run(tx.objectStore('pending'));
      tx.oncomplete=()=>resolve(request.result);
      tx.onabort=()=>reject(tx.error);
    });
  }finally{db.close()}
}
async function digest(bytes:Uint8Array){
  const hash=await crypto.subtle.digest('SHA-256',bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
}
const key=(scope:string,id:string,hash:string)=>scope+'/'+id+'/'+hash;
export class BinaryOutbox {
  private readonly held=new Map<string,{name:string;hash:string}>();
  async stage(scope:string,op:EditorAction,bytes:Uint8Array){
    const hash=await digest(bytes),name=key(scope,op.id,hash);
    await access('readwrite',store=>store.put(bytes,name));
    this.held.set(op.id,{name,hash});
  }
  compact(pending:Action[]){
    return pending.map(op=>{
      const ref=this.held.get(op.id);
      if(!ref||op.type!=='edit')return op;
      return {...op,command:{attachment:ref.hash}};
    });
  }
  async expand(scope:string,pending:Action[]){
    for(const op of pending){
      if(op.type!=='edit'||!op.command||!('attachment' in op.command))continue;
      const hash=op.command.attachment;
      must(typeof hash==='string'&&/^[a-f0-9]{64}$/.test(hash),'RECOVERY_MISMATCH');
      const name=key(scope,op.id,hash);
      const frame=await access('readonly',store=>store.get(name));
      must(frame instanceof Uint8Array&&hash===await digest(frame),'RECOVERY_MISMATCH');
      const {action}=unpackBinary(frame,'submit');
      must(action.id===op.id&&action.actor===op.actor&&action.target===op.target,'RECOVERY_MISMATCH');
      op.command=action.command;
      this.held.set(op.id,{name,hash});
    }
  }
  prune(pending:Action[]){
    for(const [id,{name}] of this.held){
      if(pending.some(v=>v.id===id))continue;
      this.held.delete(id);
      void access('readwrite',store=>store.delete(name)).catch(()=>{});
    }
  }
}

// Standalone text receipts only. Embedded sessions use encrypted HostDrafts.
// Update the presence bit only after storage confirms the change.
export class LocalOutbox {
  private present = false;
  constructor(readonly key: string) {}
  read() {
    const value = localStorage.getItem(this.key);
    this.present = !!value;
    return value;
  }
  save(value: string) {
    localStorage.setItem(this.key, value);
    this.present = true;
  }
  clear() {
    if (!this.present) return;
    localStorage.removeItem(this.key);
    this.present = false;
  }
  // Check the compact receipt's budget under the rollback snapshot without
  // publishing an uncommitted edit, even if the actual receipt already exists.
  checkSize(required: number) {
    const prior = localStorage.getItem(this.key)?.length ?? 0;
    if (required <= prior) return;
    const probe = this.key + '/quota';
    localStorage.setItem(probe, ' '.repeat(required - prior));
    localStorage.removeItem(probe);
  }
}
