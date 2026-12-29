// Opt-in Host retention. Checkpoints are native, independently reopened HWPX.
// A forward patch records the validated effect, never an Undo command which
// could have a dependency on an already retired group.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {statfsSync} from 'node:fs';
import {dirname} from 'node:path';

const digest=b=>createHash('sha256').update(b).digest('hex');
export function ensureRecovery(db){
  db.exec(`CREATE TABLE IF NOT EXISTS room_bases(
    room TEXT NOT NULL,kind TEXT NOT NULL,seq INTEGER NOT NULL,metadata TEXT NOT NULL,
    proof TEXT NOT NULL,bytes BLOB NOT NULL,PRIMARY KEY(room,kind)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS confirmed_saves(room TEXT PRIMARY KEY,
    marker TEXT NOT NULL) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS applied_receipts(room TEXT NOT NULL, receipt TEXT NOT NULL,
    revision INTEGER NOT NULL,PRIMARY KEY(room,receipt)) WITHOUT ROWID;`);
}
export const recoveryTables=['room_bases','confirmed_saves','applied_receipts'];
function frame(binding,seq,hash,serials,copy,edition){
  const metadata=JSON.stringify({hash,serials,sha:copy.sha,edition,revision:seq-edition,continued:copy.continued});
  return {seq,metadata,proof:digest(JSON.stringify([binding,seq,metadata])),bytes:copy.bytes};
}
function check(binding,row){
  const meta=JSON.parse(row.metadata);
  assert(row.proof===digest(JSON.stringify([binding,row.seq,row.metadata]))&&
    digest(row.bytes)===meta.sha&&meta.revision+meta.edition===row.seq,'LEDGER_BASE');
  return meta;
}
function put(db,room,kind,{seq,metadata,proof,bytes}){
  db.prepare('INSERT OR REPLACE INTO room_bases VALUES(?,?,?,?,?,?)')
    .run(room,kind,seq,metadata,proof,bytes);
}
export function install(db,room,base){
  // Same FULL SQLite transaction as the anchor change or save acknowledgement.
  // The writer checks the round-tripped bytes again across the worker boundary.
  const tip=db.prepare('SELECT binding,head,digest FROM anchor WHERE room=?').get(room);
  const meta=check(tip.binding,base);
  const hash=tip.head===base.seq?tip.digest:
    db.prepare('SELECT digest FROM edits WHERE room=? AND seq=?').get(room,base.seq)?.digest;
  assert(hash===meta.hash,'LEDGER_CHECKPOINT');
  put(db,room,'base',base);
  db.prepare('DELETE FROM edits WHERE room=? AND seq<=?').run(room,base.seq);
}
export class Recovery{
  floor=0;
  size=0;
  constructor(db,room,binding,reserveMiB=64){
    this.db=db;this.room=room;this.binding=binding;this.reserve=reserveMiB;
    this.read=db.prepare('SELECT * FROM room_bases WHERE room=? AND kind=?');
    this.start=this.read.get(room,'base');
    if(this.start){
      this.meta=check(binding,this.start);
      this.floor=this.start.seq;
    }
  }
  due(seq,cost){return seq-this.floor>=512||this.size+cost>=1048576}
  make(seq,hash,serials,copy,edition){
    return frame(this.binding,seq,hash,[...serials],copy,edition);
  }
  transaction(cost,fn){
    const {db,room}=this;
    const path=db.prepare('PRAGMA database_list').get().file;
    if(path){
      const disk=statfsSync(dirname(path));
      if(disk.bavail*disk.bsize<this.reserve*1048576+65536+cost*4)throw Error('LOW_STORAGE');
    }
    db.exec('BEGIN IMMEDIATE');
    try{
      const tip=db.prepare('SELECT head,digest FROM anchor WHERE room=? AND binding=?').get(room,this.binding);
      assert(tip,'LEDGER_ANCHOR');
      const result=fn(tip);
      db.exec('COMMIT');return result;
    }catch(e){if(db.isTransaction)db.exec('ROLLBACK');throw e}
  }
  save(j,serials,copy,kind){
    const base=this.make(j.head,j.hash,serials,copy,j.edition);
    if(kind==='pending'&&this.db.prepare("SELECT proof FROM room_bases WHERE room=? AND kind='pending'")
        .get(this.room)?.proof===base.proof)return;
    this.transaction(base.bytes.length,tip=>{
      assert(tip.head===j.head&&tip.digest===j.hash,'LEDGER_STALE');
      if(kind==='base')install(this.db,this.room,base);
      else put(this.db,this.room,'pending',base);
    });
    if(kind==='base'){this.floor=j.head;this.meta=JSON.parse(base.metadata);this.size=0}
  }
  confirm({head,revision,edition,sha}){
    const {db,room}=this;
    const marker=JSON.stringify([head,revision,edition,sha]);
    const prior=db.prepare('SELECT marker FROM confirmed_saves WHERE room=?').get(room)?.marker;
    if(prior===marker)return {confirmed:true,head,sha,base:this.floor};
    const row=this.read.get(room,'pending');
    if(!row||row.seq!==head||prior&&JSON.parse(prior)[0]>head)throw Error('STALE_SAVE');
    const meta=check(this.binding,row);
    if(meta.sha!==sha||meta.edition!==edition||meta.revision!==revision)throw Error('STALE_SAVE');
    this.transaction(row.bytes.length,()=>{
      if(head>this.floor)install(db,room,row);
      db.prepare('INSERT OR REPLACE INTO confirmed_saves VALUES(?,?)').run(room,marker);
      db.prepare("DELETE FROM room_bases WHERE room=? AND kind='pending'").run(room);
    });
    if(head>this.floor){this.floor=head;this.meta=meta}
    return {confirmed:true,head,sha,base:this.floor};
  }
}

// A durable Host save can finish after newer edits. The request must bind
// to this source and a consistent historical revision. Recovery.confirm
// separately verifies the exact exported HWPX and the durable ledger.
export function validSaveReceipt(x,room,links,view){
  return x.source===view.fileSha&&x.generation===links.generation&&x.room===room&&
    Number.isSafeInteger(x.head)&&x.head>=0&&x.head<=view.head&&
    Number.isSafeInteger(x.edition)&&x.edition>=0&&x.edition<=view.edition&&
    Number.isSafeInteger(x.revision)&&x.revision>=0&&x.revision===x.head-x.edition&&
    typeof x.sha==='string'&&/^[a-f0-9]{64}$/.test(x.sha);
}
