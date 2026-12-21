// A version is an immutable receipt. A restore appends a new receipt whose
// parent is the selected version. Sequence numbers in the active editing
// model stay contiguous. Journal numbers and actor serials never rewind.
import assert from 'node:assert/strict';
import {statfsSync} from 'node:fs';
import {dirname} from 'node:path';
import {createHash} from 'node:crypto';

const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const digest=(prev,{seq,op,data,at,parent})=>hash([prev,seq,op,data,at,parent]);
const parse=row=>JSON.parse(row.data);

// All connections, including the sole pooled edit writer, retain FULL sync.
// Readers never hold a SQLite transaction across a network or WASM call.
export function configureLedger(db){
  db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA wal_autocheckpoint=64;');
}
export function createLedgerTables(db){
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
export function ledgerWriter(db,reserveMiB=64){
  const file=db.prepare('PRAGMA database_list').get().file;
  const insert=db.prepare('INSERT INTO edits(room,seq,op,data,digest,at,parent) VALUES(?,?,?,?,?,?,?)');
  const advance=db.prepare('UPDATE anchor SET head=?,digest=? WHERE room=? AND head=? AND digest=?');
  return (records,hook)=>{
    assert(records.length&&new Set(records.map(r=>r.room)).size===records.length,'MULTIPLE_WRITERS');
    if(file){
      const disk=statfsSync(dirname(file));
      const needed=records.reduce((n,r)=>n+65536+4*Buffer.byteLength(r.row.data),0);
      if(disk.bavail*disk.bsize<reserveMiB*1048576+needed)throw Error('LOW_STORAGE');
    }
    db.exec('BEGIN IMMEDIATE');
    try{
      for(const {room,row,previous,next} of records){
        const {seq,op,data,at,parent}=row;
        assert(next===digest(previous,row),'LEDGER_DIGEST');
        assert(advance.run(seq,next,room,seq-1,previous).changes===1,'STALE_HISTORY');
        insert.run(room,seq,op,data,next,at,parent);
      }
      hook?.('before-commit',records[0].row.seq);
      const now=Date.now();
      if(records.some(r=>r.until&&now>=r.until))throw Error('EXPIRED');
      db.exec('COMMIT');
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
  #serials=new Map();
  #total=0;#actors=new Map();
  #charge(row,actor,check){
    const cost=Buffer.byteLength(row.data)+Buffer.byteLength(row.op)+256;
    const used=this.#actors.get(actor)??0;
    if(check&&(used+cost>this.actorBytes||this.#total+cost>this.roomBytes))throw Error('HISTORY_LIMIT');
    if(!check){this.#total+=cost;this.#actors.set(actor,used+cost)}
  }
  constructor(db,binding,actorPattern,crashHook,stage,{room='',create,actorBytes=256*1048576,roomBytes=1024*1048576}={}){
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
    // Also check superseded (still restorable) branches without loading
    // every historical document or retaining inactive edits in memory.
    for(const row of db.prepare('SELECT * FROM edits WHERE room=? ORDER BY seq').iterate(room)){
      assert(row.seq===this.head+1&&digest(this.hash,row)===row.digest,'LEDGER_CORRUPT');
      assert(row.parent>=0&&row.parent<row.seq,'LEDGER_PARENT');
      if(row.op==='@'+row.seq){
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
  append(action,parent=this.head){
    const seq=this.head+1;
    assert(Number.isSafeInteger(parent)&&parent>=0&&(action?parent===this.head:parent<this.head),'STALE_HISTORY');
    if(action)this.#serial(action); // Never discover invalid input after COMMIT.
    const row={seq,op:action?action.id:'@'+seq,data:JSON.stringify(action),at:Date.now(),parent};
    this.#charge(row,action?.actor??'A',true);
    const next=digest(this.hash,row);
    const receipt={room:this.room,row,previous:this.hash,next};
    // A staged head belongs exclusively to this room's outstanding request.
    // The gateway discards its entire resident document on a failed write.
    if(action&&this.stage)this.stage(receipt);
    else this.write([receipt],this.crashHook);
    this.#charge(row,action?.actor??'A',false);this.head=seq;this.hash=next;
    if(action)this.note(action);else this.edition=seq;
  }
  #row(at){
    const row=this.get.get(this.room,at);
    assert(row&&row.parent>=0&&row.parent<at,'HISTORY_TARGET');
    const previous=at===1?this.binding:row.prior;
    assert(previous&&digest(previous,row)===row.digest,'LEDGER_CORRUPT');
    return row;
  }
  actions(at){
    const result=[];
    while(at>0){
      const row=this.#row(at);
      if(row.op!=='@'+at)result.push(parse(row));
      at=row.parent;
    }
    return result.reverse();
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
