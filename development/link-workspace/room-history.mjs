// A version is an immutable receipt. A restore appends a new receipt whose
// parent is the selected version. Sequence numbers in the active editing
// model stay contiguous. Journal numbers and actor serials never rewind.
import assert from 'node:assert/strict';
import {statfsSync} from 'node:fs';
import {dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {maxPeerWrites} from './room-delivery.mjs';
import {Recovery,ensureRecovery,install} from './room-recovery.mjs';

const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const digest=(prev,{seq,op,data,at,parent})=>hash([prev,seq,op,data,at,parent]);
const parse=row=>JSON.parse(row.data);

// All connections, including the sole pooled edit writer, retain FULL sync.
// Readers never hold a SQLite transaction across a network or WASM call.
export function configureLedger(db){
  db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA wal_autocheckpoint=64;');
}
// Optional acceleration only. One fixed-size witness per room, never a
// document or user-supplied operation. Old ledgers have no such table.
function ensureReplayTable(db){
  db.exec(`CREATE TABLE IF NOT EXISTS replay_proofs(
    room TEXT PRIMARY KEY, seq INTEGER NOT NULL, proof TEXT NOT NULL) WITHOUT ROWID`);
}
export function createLedgerTables(db){
  ensureReplayTable(db);
  ensureRecovery(db);
  db.exec(`CREATE TABLE IF NOT EXISTS host_decisions(
    room TEXT NOT NULL, operation TEXT NOT NULL, receipt TEXT NOT NULL, generation INTEGER NOT NULL,
    cancelled INTEGER NOT NULL DEFAULT 0 CHECK(cancelled IN (0,1)),
    PRIMARY KEY(room,operation), UNIQUE(room,receipt)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS edits(
    room TEXT NOT NULL, seq INTEGER NOT NULL, op TEXT NOT NULL, data TEXT NOT NULL,
    digest TEXT NOT NULL, at INTEGER NOT NULL, parent INTEGER NOT NULL,
    PRIMARY KEY(room,seq), UNIQUE(room,op)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS anchor(room TEXT PRIMARY KEY, binding TEXT NOT NULL,
      head INTEGER NOT NULL, digest TEXT NOT NULL, created INTEGER NOT NULL) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS clients(room TEXT NOT NULL, id INTEGER NOT NULL,
      client TEXT NOT NULL,actor TEXT NOT NULL,draft_epoch INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(room,id),
      UNIQUE(room,client), UNIQUE(room,actor)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS revoked(room TEXT NOT NULL,actor TEXT NOT NULL,
      PRIMARY KEY(room,actor)) WITHOUT ROWID;`);
}

// Same transaction for local edits, restores and batches of distinct rooms.
// The previous digest is rooted in a room-specific document and ACL binding.
export function ledgerWriter(db,reserveMiB=64,timing){
  const file=db.prepare('PRAGMA database_list').get().file;
  const insert=db.prepare('INSERT INTO edits(room,seq,op,data,digest,at,parent) VALUES(?,?,?,?,?,?,?)');
  const advance=db.prepare('UPDATE anchor SET head=?,digest=? WHERE room=? AND head=? AND digest=?');
  return (records,hook)=>{
    assert(records.length&&new Set(records.map(r=>r.room)).size===records.length,'MULTIPLE_WRITERS');
    // Each room contributes one ordered chain. Its final row is the
    // acknowledgement, and no prefix can commit independently of it.
    const rows=records.some(r=>r.prefix)?records.flatMap(r=>{
      if(!r.prefix)return [r];
      assert(r.prefix.length>0&&r.prefix.length<maxPeerWrites&&r.prefix.every(p=>p.room===r.room&&!p.prefix),'MULTIPLE_WRITERS');
      return [...r.prefix,r];
    }):records;
    if(file){
      const disk=statfsSync(dirname(file));
      const needed=rows.reduce((n,r)=>n+65536+4*((r.maintenance?0:Buffer.byteLength(r.row.data))+(r.base?.bytes.length??0)),0);
      if(disk.bavail*disk.bsize<reserveMiB*1048576+needed)throw Error('LOW_STORAGE');
    }
    // Hash the supplied records before acquiring the shared writer lock.
    for(const {row,previous,next,maintenance,base} of rows){
      if(maintenance)assert(base?.seq===row.seq&&base.proof===next,'LEDGER_DIGEST');
      else assert(next===digest(previous,row),'LEDGER_DIGEST');
    }
    const locking=timing?performance.now():0;
    db.exec('BEGIN IMMEDIATE');
    try{
      if(timing)timing.lockMs+=performance.now()-locking;
      for(const {room,row,previous,next,base,applied,maintenance} of rows){
        if(maintenance){
          // No sequence, actor serial or head advance. install verifies
          // the binding, exported bytes and committed prefix digest.
          install(db,room,base);
          continue;
        }
        const {seq,op,data,at,parent}=row;
        assert(advance.run(seq,next,room,seq-1,previous).changes===1,'STALE_HISTORY');
        // A checked recovery prefix may stop BEFORE this edit. Always
        // retain the new row in that case. A same-head full snapshot is
        // itself the durable effect of a non-scalar edit.
        if(base){
          assert(Number.isSafeInteger(base.seq)&&base.seq>0&&base.seq<=seq,'LEDGER_CHECKPOINT');
          install(db,room,base);
        }
        if(!base||base.seq<seq)insert.run(room,seq,op,data,next,at,parent);
        if(applied)db.prepare('INSERT INTO applied_receipts VALUES(?,?,?)').run(room,applied.receipt,applied.revision);
      }
      hook?.('before-commit',records[0].row.seq);
      const now=Date.now();
      if(records.some(r=>r.until&&now>=r.until))throw Error('EXPIRED');
      const start=timing?performance.now():0;
      db.exec('COMMIT');
      if(timing){
        const elapsed=performance.now()-start;
        timing.commitMs+=elapsed;
        timing.maxCommitMs=Math.max(timing.maxCommitMs,elapsed);
        if(elapsed>=100)timing.commitOver100Ms++;
      }
    }catch(e){
      // A failed rollback (including unknown COMMIT status) is never retried
      // automatically. Clients will rejoin and verify the durable journal.
      if(db.isTransaction)db.exec('ROLLBACK');
      throw e;
    }
    hook?.('after-commit',records[0].row.seq);
  };
}

export class History {
  head=0;
  edition=0;
  #ready;
  get prepared(){return this.#ready?.current()?this.#ready.base:undefined}
  retirePrefix(proof){
    if(proof!==undefined&&this.prepared?.proof===proof){
      this.#ready.retire(this.#ready.base);
      this.#ready=undefined;
    }
  }
  #serials=new Map();
  #total=0;#actors=new Map();
  #charge(row,actor,check){
    const cost=Buffer.byteLength(row.data)+Buffer.byteLength(row.op)+256;
    const used=this.#actors.get(actor)??0;
    if(check&&(used+cost>this.actorBytes||this.#total+cost>this.roomBytes))throw Error('HISTORY_LIMIT');
    if(!check){this.#total+=cost;this.#actors.set(actor,used+cost)}
  }
  constructor(db,binding,actorPattern,crashHook,stage,{room='',create,recovery,reserveMiB,actorBytes=256*1048576,roomBytes=1024*1048576}={}){
    this.actorBytes=actorBytes;this.roomBytes=roomBytes;
    this.room=room;this.stage=stage;
    this.db=db;this.crashHook=crashHook;this.binding=binding;
    if(create===undefined)createLedgerTables(db);
    let tip=db.prepare('SELECT * FROM anchor WHERE room=?').get(room);
    if(create!==undefined)assert(create===!tip,'LEDGER_STATE');
    if(!tip){
      assert(!db.prepare('SELECT 1 FROM edits WHERE room=? LIMIT 1').get(room),'LEDGER_ANCHOR');
      tip={created:Date.now(),head:0,digest:binding,binding};
      db.prepare('INSERT INTO anchor VALUES (?,?,0,?,?)').run(room,binding,binding,tip.created);
    }
    assert.equal(tip.binding,binding,'LEDGER_BINDING');
    this.created=tip.created;this.hash=binding;
    if(recovery){
      const r=this.recovery=new Recovery(db,room,binding,reserveMiB);
      if(r.start){
        this.head=r.floor;this.hash=r.meta.hash;
        this.#serials=new Map(r.meta.serials);
      }
    }
    // Also check superseded (still restorable) branches without loading
    // every historical document or retaining inactive edits in memory.
    for(const row of db.prepare('SELECT * FROM edits WHERE room=? ORDER BY seq').iterate(room)){
      assert(row.seq===this.head+1&&digest(this.hash,row)===row.digest,'LEDGER_CORRUPT');
      assert(row.parent>=0&&row.parent<row.seq,'LEDGER_PARENT');
      if(row.op==='@'+row.seq){
        assert(!recovery,'LEDGER_RESTORE');
        assert(row.data==='null'&&row.parent<this.head,'LEDGER_RESTORE');
        this.#charge(row,'A',false);this.edition=row.seq;
      }else{
        const action=parse(row);
        assert(row.parent===this.head&&action.id===row.op&&actorPattern.test(action.actor),'LEDGER_EDIT');
        this.#charge(row,action.actor,false);this.note(action);
      }
      this.head=row.seq;this.hash=row.digest;
    }
    assert(tip.head===this.head&&this.hash===tip.digest,'LEDGER_TRUNCATED');
    if(recovery)this.recovery.size=this.#total;
    // Fetch only the previous digest. A previous edit can contain a large
    // attachment and need not be materialized again to verify this receipt.
    this.get=db.prepare(`SELECT e.*, p.digest AS prior FROM edits e
      LEFT JOIN edits p ON p.room=e.room AND p.seq=e.seq-1
      WHERE e.room=? AND e.seq=?`);
    this.write=ledgerWriter(db);
  }
  serial(actor){return this.#serials.get(actor)??0}
  #serial(action){
    const n=Number(action.id.split('.')[1]);
    assert(Number.isSafeInteger(n)&&n>0&&n<=9999999,'LEDGER_SERIAL');
    return n;
  }
  note(action){
    const n=this.#serial(action);
    this.#serials.set(action.actor,Math.max(this.serial(action.actor),n));
  }
  // The worker holds one immutable, *already committed* prefix while
  // new writes keep their ordinary durable rows. Never bill their bytes
  // to the prefix or include their actor serials in its recovery proof.
  freeze(){
    const r=this.recovery,floor=r.floor,seq=this.head,hash=this.hash,edition=this.edition;
    const serials=new Map(this.#serials),actors=new Map(this.#actors),cost=this.#total;
    const current=()=>r.floor===floor&&this.edition===edition;
    const retire=base=>{
      r.floor=seq;r.meta=JSON.parse(base.metadata);
      this.#total-=cost;r.size=this.#total;
      for(const [k,n] of actors){
        const left=this.#actors.get(k)-n;
        if(left)this.#actors.set(k,left);else this.#actors.delete(k);
      }
    };
    return {seq,current,install:copy=>{
      if(!current())return false;
      const base=r.make(seq,hash,serials,copy,edition);
      // The pooled editor does not open a write transaction here. Its
      // verified prefix rides the next durable edit. A crash or eviction
      // before that handoff leaves the entire old journal authoritative.
      if(this.stage){
        this.#ready={base,current,retire,cost};
        return false;
      }
      r.transaction(base.bytes.length,tip=>{
        assert(tip.head>=seq,'LEDGER_STALE');
        install(this.db,this.room,base);
      });
      retire(base);
      return true;
    }};
  }
  snapshot(copy,kind){
    this.recovery.save(this,this.#serials,copy,kind);
    if(kind==='base'){this.#ready=undefined;this.#total=0;this.#actors.clear()}
  }
  confirmSave(job){
    const previous=this.recovery.floor;
    const receipt=this.recovery.confirm(job);
    if(this.recovery.floor!==previous){
      this.#ready=undefined;
      this.#total=0;this.#actors.clear();
      for(const row of this.db.prepare('SELECT data,op FROM edits WHERE room=?').iterate(this.room))
        this.#charge(row,parse(row).actor,false);
      this.recovery.size=this.#total;
    }
    return receipt;
  }
  append(action,parent=this.head,effect){
    const seq=this.head+1;
    assert(Number.isSafeInteger(parent)&&parent>=0&&(action?parent===this.head:parent<this.head),'STALE_HISTORY');
    if(action)this.#serial(action); // Never discover invalid input after COMMIT.
    const durable=effect?{id:action.id,actor:action.actor,patch:effect.patch}:action;
    assert(!this.recovery||effect,'LEDGER_EFFECT');
    const row={seq,op:action?action.id:'@'+seq,data:JSON.stringify(durable),at:Date.now(),parent};
    this.#charge(row,action?.actor??'A',true);
    const next=digest(this.hash,row);
    const receipt={room:this.room,row,previous:this.hash,next};
    if(effect){
      const cost=Buffer.byteLength(row.data)+Buffer.byteLength(row.op)+256;
      if(effect.patch&&effect.defer&&this.#ready?.current()&&
         seq-this.#ready.base.seq<1024&&this.#total-this.#ready.cost+cost<2*1048576){
        receipt.base=this.#ready.base;
      }else if(effect.patch&&effect.defer&&this.recovery.due(seq,cost)&&
         seq-this.recovery.floor<1024&&this.recovery.size+cost<2*1048576){
        receipt.prepareBase=true;
      }else if(!effect.patch||this.recovery.due(seq,cost)){
        const copy=effect.capture();
        const serials=new Map(this.#serials);
        serials.set(action.actor,Math.max(this.serial(action.actor),this.#serial(action)));
        receipt.base=this.recovery.make(seq,next,serials,copy,this.edition);
      }
      if(action.hostReceipt)receipt.applied={receipt:action.hostReceipt,revision:seq-this.edition};
    }
    // A staged head belongs exclusively to this room's outstanding request.
    // The gateway discards its entire resident document on a failed write.
    if(action&&this.stage)this.stage(receipt);
    else this.write([receipt],this.crashHook);
    this.#charge(row,action?.actor??'A',false);this.head=seq;this.hash=next;
    if(action)this.note(action);else this.edition=seq;
    if(effect){
      if(receipt.base&&receipt.base.seq<seq){
        // As with inline snapshots this state is tentative until the
        // gateway validates the FULL commit. Any failure evicts this handle.
        this.retirePrefix(receipt.base.proof);
      }else if(receipt.base){
        this.#ready=undefined;
        this.recovery.floor=seq;this.recovery.meta=JSON.parse(receipt.base.metadata);this.recovery.size=0;
        this.#total=0;this.#actors.clear();
      }else this.recovery.size=this.#total;
    }
  }
  #row(at){
    const row=this.get.get(this.room,at);
    assert(row&&row.parent>=0&&row.parent<at,'HISTORY_TARGET');
    const previous=at===1?this.binding:at===this.recovery?.floor+1?this.recovery.meta.hash:row.prior;
    assert(previous&&digest(previous,row)===row.digest,'LEDGER_CORRUPT');
    return row;
  }
  actions(at){
    const result=[];
    while(at>(this.recovery?.floor??0)){
      const row=this.#row(at);
      if(row.op!=='@'+at)result.push(parse(row));
      at=row.parent;
    }
    return result.reverse();
  }
  // The active branch after the most recent restore is linear. A witness
  // before that restore must never be used for its new descendants.
  checkpoint(pin){
    try{
      const row=this.db.prepare('SELECT seq, proof FROM replay_proofs WHERE room=?').get(this.room);
      if(!row||row.seq<=this.edition||row.seq>this.head)return;
      const digest=this.#row(row.seq).digest;
      return {tail:this.head-row.seq,
        matches:sha=>hash([pin,this.binding,this.edition,row.seq,digest,sha])===row.proof};
    }catch{return} // Missing/unavailable proof always means strict replay.
  }
  remember(pin,sha,reserveMiB=64){
    const proof=hash([pin,this.binding,this.edition,this.head,this.hash,sha]);
    // No speculative worker state can publish a witness before FULL commit.
    // If storage is unavailable this optional write must not fail an export.
    try{
      const file=this.db.prepare('PRAGMA database_list').get().file;
      if(file){
        const s=statfsSync(dirname(file));
        if(s.bavail*s.bsize<(reserveMiB+1)*1048576)return;
      }
      ensureReplayTable(this.db);
      this.db.prepare(`INSERT OR REPLACE INTO replay_proofs(room,seq,proof)
        SELECT room,head,? FROM anchor WHERE room=? AND binding=? AND head=? AND digest=?`)
        .run(proof,this.room,this.binding,this.head,this.hash);
    }catch{}
  }
  page(before){
    // The owner gets metadata only. No guest ticket, arbitrary display name,
    // plain text, native addresses, credential or server path is returned.
    const items=[];
    const end=Math.max(1,before-25);
    for(let i=before-1;i>=end;i--){
      const row=this.#row(i),op=parse(row);
      items.push(op?{version:i,time:row.at,actor:op.actor,kind:op.type,
        area:op.target.startsWith('c')?'cell':'body',change:op.type==='write'?
          op.cut.length?(op.text?'replace':'delete'):'insert':undefined}:
        {version:i,time:row.at,actor:'A',kind:'restore',from:row.parent});
    }
    return {head:this.head,items,original:{version:0,kind:'original',actor:'A',time:this.created},before:end>1?end:0};
  }
}
