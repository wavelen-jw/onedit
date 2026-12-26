// Only an explicitly archived, sealed Host room is eligible. Expiry alone
// never authorizes deletion. Run before accepting requests on same-pin resume.
import {existsSync,lstatSync,readdirSync,unlinkSync,rmdirSync,statfsSync} from 'node:fs';
import {join} from 'node:path';
import {readLink,ended} from './room-access.mjs';
import assert from 'node:assert/strict';
import {recoveryTables} from './room-recovery.mjs';

const grace=7*86400000;
export function eligible(info,link,now){
  return info.hostOnly===true&&link.closed===true&&['finished','recovered'].includes(link.reason)&&
    Number.isSafeInteger(link.at)&&link.at>0&&now>=link.at+grace&&
    Number.isSafeInteger(link.archive?.head)&&/^[a-f0-9]{64}$/.test(link.archive?.sha);
}
export function space(home){
  const fs=statfsSync(home);
  return fs.bavail*fs.bsize;
}
export function inventory(home,known){
  const counts={total:known.size,active:0,recoverable:0,expired:0,closed:0,eligible:0,uninitialized:0,unreadable:0};
  const now=Date.now();
  for(const [id,info] of known){
    const x=info.link;
    if(!x){counts.uninitialized++;continue}
    if(x.invalid){counts.unreadable++;continue}
    if(!ended(x))counts.active++;
    else if(x.closed&&x.reason!=='expired')counts.closed++;
    else if(now<x.expires+grace)counts.recoverable++;
    else counts.expired++;
    if(eligible(info,x,now))counts.eligible++;
  }
  return {...counts,freeBytes:space(home)};
}
export function collect(db,home,known,prune){
  // Persist the deletion decision and remove only the matching ledger
  // rows atomically. Interrupted file disposal can be completed on resume.
  db.exec('CREATE TABLE IF NOT EXISTS disposal(room TEXT PRIMARY KEY) WITHOUT ROWID');
  const files=['original.hwpx','document.json','link.json','private.json'];
  let removed=0;
  function dispose(id){
    assert(/^[0-9a-f]{36}$/.test(id));
    known.delete(id);
    const dir=join(home,id);
    if(existsSync(dir)){
      assert(lstatSync(dir).isDirectory());
      for(const n of files){
        const f=join(dir,n);
        if(existsSync(f)&&lstatSync(f).isFile())unlinkSync(f);
      }
      if(!readdirSync(dir).length)rmdirSync(dir);
    }
    db.prepare('DELETE FROM disposal WHERE room=?').run(id);
    removed++;
  }
  for(const row of db.prepare('SELECT room FROM disposal').all())dispose(row.room);
  for(const [id,info] of known){
    const dir=join(home,id);
    if(!existsSync(join(dir,'document.json')))continue;
    try{info.link=readLink(dir,info.credentials)}catch{info.link={invalid:true};continue}
    if(!prune||!eligible(info,info.link,Date.now())||readdirSync(dir).some(f=>!files.includes(f)))continue;
    db.exec('BEGIN IMMEDIATE');
    try{
      assert.equal(db.prepare('SELECT head FROM anchor WHERE room=?').get(id)?.head,info.link.archive.head,'ARCHIVE_HEAD');
      db.prepare('INSERT INTO disposal VALUES(?)').run(id);
      if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='replay_proofs'").get())
        db.prepare('DELETE FROM replay_proofs WHERE room=?').run(id);
      if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='room_bases'").get())
        for(const table of recoveryTables)db.prepare('DELETE FROM '+table+' WHERE room=?').run(id);
      for(const table of ['host_decisions','edits','clients','revoked','anchor'])
        db.prepare('DELETE FROM '+table+' WHERE room=?').run(id);
      db.exec('COMMIT');
    }catch(e){if(db.isTransaction)db.exec('ROLLBACK');throw e}
    dispose(id);
  }
  return removed;
}
