// One WAL per private workspace. The original documents and invitation
// state remain in their private room directories. A missing ledger is never
// treated as a new, empty session on --resume.
import {DatabaseSync} from 'node:sqlite';
import {existsSync,lstatSync,chmodSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {configureLedger,createLedgerTables} from './room-history.mjs';
import {ensureRecovery} from './room-recovery.mjs';
export const format='onedit-room-ledger-v1';

export function workspaceLedger(home,identity,create=false){
  const path=join(home,'..','changes.db');
  assert.equal(existsSync(path),!create,'LEDGER_STATE');
  if(!create)assert(lstatSync(path).isFile(),'LEDGER_STATE');
  const db=new DatabaseSync(path);
  try{
    if(create)chmodSync(path,0o600);
    configureLedger(db);
    // One shared WAL for every room. Checkpoint less frequently so repeated
    // updates to the same index and anchor pages can share one DB write.
    // At the default 4 KiB page size this is a ~1 MiB trigger, not a cap.
    // FULL synchronization and the durable commit acknowledgement stay intact.
    db.exec('PRAGMA wal_autocheckpoint=256');
    if(create){
      createLedgerTables(db);
      db.exec('CREATE TABLE workspace (id INTEGER PRIMARY KEY CHECK(id=1),format TEXT NOT NULL,identity TEXT NOT NULL)');
      db.prepare('INSERT INTO workspace VALUES(1,?,?)').run(format,identity);
    }
    const meta=db.prepare('SELECT format,identity FROM workspace WHERE id=1').get();
    assert(meta?.format===format&&meta.identity===identity,'LEDGER_WORKSPACE');
    if(!create&&!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='room_bases'").get())ensureRecovery(db);
    return db;
  }catch(e){db.close();throw e}
}
