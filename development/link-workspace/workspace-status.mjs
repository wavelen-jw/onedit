// Bounded hints for owner-only status after the last admission expires.
// A hint is never installed as a worker stamp and cannot open or edit a file.
import {DatabaseSync} from 'node:sqlite';
import {lstatSync} from 'node:fs';
import {join} from 'node:path';

function files(folder){
  try{
    return ['original.hwpx','document.json','private.json'].map(name=>{
      const s=lstatSync(join(folder,name),{bigint:true});
      if(!s.isFile())throw Error('Not a file');
      return [s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join('/');
    }).join('|');
  }catch{return null}
}

export function statusIndex(home,identity,limit=4096){
  const hints=new Map(),path=join(home,'..','changes.db');
  // Read one committed tip without acquiring a document worker, replaying
  // history or leaving a transaction open. Never wait on a busy writer.
  function current(id,stamp){
    let db;
    try{
      if(!lstatSync(path).isFile())return false;
      db=new DatabaseSync(path,{readOnly:true,timeout:0});
      return !!db.prepare(`SELECT 1 FROM anchor WHERE room=? AND head=? AND digest=?
        AND EXISTS (SELECT 1 FROM workspace WHERE id=1 AND identity=?)
        AND NOT EXISTS (SELECT 1 FROM disposal WHERE room=?)`).get(id,stamp.head,stamp.digest,identity,id);
    }finally{db?.close()}
  }
  return {
    has:id=>hints.has(id),
    session(id){
      const folder=join(home,id);
      let checked;
      return {
        read(generation){
          const saved=hints.get(id);
          if(!saved)return;
          try{
            if(saved.generation===generation&&saved.files===files(folder)&&current(id,saved.stamp))
              return saved.stamp;
          }catch{/* A miss always uses the checked command path. */}
          hints.delete(id);
        },
        // Only a confirmed worker result can establish the original file
        // identity. Reclaim must not bless a later change to those files.
        confirmed(){
          if(checked!==undefined)return;
          hints.delete(id);checked=files(folder);
        },
        invalidate(){hints.delete(id);checked=undefined},
        retire(generation,stamp){
          if(!checked||!stamp||!limit)return;
          if(hints.size>=limit)hints.delete(hints.keys().next().value);
          const {fileSha,edition,revision,head,digest}=stamp;
          hints.set(id,{generation,files:checked,stamp:{fileSha,edition,revision,head,digest}});
        }
      };
    },
    clear(){hints.clear()}
  };
}
