// Unconfirmed input only. No ticket, approval, account ID or key goes to disk.
// A newly admitted editor claims the slot atomically. An older, disconnected
// iframe cannot replace a newer window's recovery data with a late write.
type Slot={owner:string;until:number;iv?:Uint8Array<ArrayBuffer>;bytes?:ArrayBuffer};
const dbName='onedit.live.private.v1',ttl=24*60*60*1000,limit=2*1024*1024;
const utf8=new TextEncoder();
function database(){
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const r=indexedDB.open(dbName,1);
    r.onupgradeneeded=()=>r.result.createObjectStore('drafts').createIndex('until','until');
    r.onsuccess=()=>{const db=r.result;db.onversionchange=()=>db.close();resolve(db)};
    r.onblocked=r.onerror=()=>reject(Error('STORAGE'));
  });
}
export class HostDrafts {
  private readonly owner=crypto.randomUUID();
  private writing=false;
  private queued?:string;
  private occupied=false;
  private oversize=false;
  state:'empty'|'saving'|'saved'|'unavailable'='empty';
  private constructor(private db:IDBDatabase,private slot:string,private key:CryptoKey,private changed:()=>void){}
  // Open just the connection. Access to slots still requires the admitted
  // actor secret, and the ownership transaction remains on the ordered path.
  static warm(){return database().catch(()=>undefined)}
  static async connect(secret:string,changed:()=>void,warm?:Promise<IDBDatabase|undefined>){
    if(!/^[a-f0-9]{64}$/.test(secret))throw Error('KEY');
    const raw=new Uint8Array(secret.match(/../g)!.map(x=>parseInt(x,16)));
    const cryptoReady=Promise.all([crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']),
      crypto.subtle.digest('SHA-256',raw)]).finally(()=>raw.fill(0));
    const [[key,digest],db]=await Promise.all([cryptoReady,warm ? warm.then(db=>db??database()) : database()]);
    const slot=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
    const vault=new HostDrafts(db,slot,key,changed);
    const old=await vault.update();
    let saved='';
    if(old?.bytes&&old.iv){
      const plain=await crypto.subtle.decrypt(vault.params(old.iv,old.until),key,old.bytes);
      if(plain.byteLength>limit)throw Error('SIZE');
      saved=new TextDecoder().decode(plain);
      vault.occupied=true;vault.state='saved';
    }
    return {vault,saved};
  }
  private params(iv:Uint8Array<ArrayBuffer>,until:number){
    return {name:'AES-GCM',iv,additionalData:utf8.encode(this.slot+'/'+until)};
  }
  private update(next?:Slot){
    return new Promise<Slot|undefined>((resolve,reject)=>{
      const tx=this.db.transaction('drafts','readwrite',{durability:'strict'});
      const store=tx.objectStore('drafts'),now=Date.now();
      let previous:Slot|undefined;
      tx.oncomplete=()=>resolve(previous);
      tx.onabort=()=>reject(Error('STORAGE'));
      if(!next){
        // Expiry is checked on read even when cleanup hasn't run yet.
        const expired=store.index('until').openKeyCursor(IDBKeyRange.upperBound(now));
        expired.onsuccess=()=>{
          const cursor=expired.result;
          if(cursor){store.delete(cursor.primaryKey);cursor.continue()}
        };
      }
      const r=store.get(this.slot);
      r.onsuccess=()=>{
        const old=r.result as Slot|undefined;
        if(next&&old?.owner!==this.owner){tx.abort();return}
        if(old&&old.until>now)previous=old;
        try{store.put(next??{...previous,owner:this.owner,until:previous?.until??now+ttl},this.slot)}catch{tx.abort()}
      };
    });
  }
  // Keep only the newest snapshot waiting behind one in-progress transaction.
  // An ACK queues a tombstone, never a second authoritative history.
  // Only called while an offer owns the input lock. The UI must not
  // release it until the owner-checked deletion transaction commits.
  async discard(){
    if(this.writing||this.queued!==undefined)throw Error('BUSY');
    try{
      await this.update({owner:this.owner,until:Date.now()+ttl});
      this.occupied=this.oversize=false;this.state='empty';
    }catch(e){this.state='unavailable';throw e}
  }
  unavailable(){
    this.oversize=true;this.queued=undefined;
    this.state='unavailable';this.occupied=true;
  }
  save(snapshot:string){
    this.oversize=false;
    if(!snapshot&&!this.occupied&&!this.writing)return;
    this.queued=snapshot;
    this.state='saving';
    if(!this.writing)void this.flush();
  }
  private settled=new Set<()=>void>();
  async checkpoint(){
    if(this.writing)await new Promise<void>(resolve=>this.settled.add(resolve));
    return this.state;
  }
  private async flush(){
    this.writing=true;
    try{
      while(this.queued!==undefined){
        const s=this.queued;this.queued=undefined;
        const next:Slot={owner:this.owner,until:Date.now()+ttl};
        if(s){
          if(s.length>limit)throw Error('SIZE');
          const plain=utf8.encode(s);
          if(plain.length>limit)throw Error('SIZE');
          const iv=crypto.getRandomValues(new Uint8Array(12));
          next.iv=iv;
          next.bytes=await crypto.subtle.encrypt(this.params(iv,next.until),this.key,plain);
        }
        await this.update(next);
        this.occupied=!!s;
      }
      this.state=this.oversize?'unavailable':this.occupied?'saved':'empty';
    }catch{
      this.state='unavailable';
      // Keep the last committed prefix and retry cleanup on ACK.
      this.occupied=true;
    }finally{this.writing=false;for(const done of this.settled)done();this.settled.clear();this.changed();if(this.queued!==undefined)void this.flush()}
  }
}
