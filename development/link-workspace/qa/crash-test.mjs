// node --import ./qa/fault.mjs qa/crash-test.mjs
import {startWorkspace} from '../workspace-server.mjs';
import {workspaceClient,write} from '../pool-fixture.mjs';
import {sha,open,inspectFile} from '../source.mjs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {test} from 'node:test';
import assert from 'node:assert/strict';

const bytes=readFileSync(process.env.ONEDIT_FILE);
const e=inspectFile(bytes),body='b0_6';
for(const stage of ['before-commit','after-commit']){
  test(stage+' failure in shared lane, same ID retry, sibling catches up independently',async t=>{
    const dir=mkdtempSync(join(tmpdir(),'pool-crash-'));
    const srv=await startWorkspace(dir,{workers:1}),c=workspaceClient(srv.launcher);
    t.after(async()=>{c.close();await srv.close();rmSync(dir,{recursive:true,force:true})});
    const a=await c.create(bytes),b=await c.create(bytes);
    const sa=(await c.join(a)).s,sb=(await c.join(b)).s;
    const aa=write('A',1,0,body,'가'),bb=write('A',1,0,body,'나');
    writeFileSync(join(dir,'fault-only'),JSON.stringify({id:aa.id,text:aa.text,stage}));
    const disconnected=once(sa,'close');
    let confirmed=false;
    sa.on('data-message',m=>{if(m.type==='commit')confirmed=true});
    c.submit(sa,aa);
    await disconnected;
    assert.equal(confirmed,false);
    const ok=c.wait(sb,'commit');c.submit(sb,bb);
    assert.deepEqual((await ok).entry,{seq:1,action:bb});
    const {s,msg}=await c.join(a);
    const durable=stage==='after-commit'?1:0;
    assert.equal(msg.head,durable);
    assert.equal(msg.serial,durable);
    assert.equal(msg.log.length,durable);
    const ack=c.wait(s,'commit');c.submit(s,aa);
    assert.deepEqual((await ack).entry,{seq:1,action:aa});
    for(const [r,action] of [[a,aa],[b,bb]]){
      const res=c.check(await c.save(r,1));
      assert.equal(sha(res.data),res.h['x-sha']);
      const doc=open(res.data);
      try{assert.deepEqual(e.checkedContent(doc).texts,{...e.initial.texts,[body]:action.text+e.seed[body]})}finally{doc.free()}
      const db=new DatabaseSync(join(dir,'changes.db'),{readOnly:true});
      try{
        assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
        const rows=db.prepare('SELECT op,data FROM edits WHERE room=?').all(r.id);assert.equal(rows.length,1);
        assert.equal(rows[0].op,'A.1');assert.deepEqual(JSON.parse(rows[0].data),action);
      }finally{db.close()}
    }
    const stats=srv.runtimeStats().pool;
    assert.equal(stats.pending,0);assert.equal(stats.commits.pending,0);
    assert.equal(stats.commits.failures,1);assert.equal(stats.commits.starts,2);assert.equal(stats.starts,1);
  });
}

import {workspaceLedger} from '../workspace-ledger.mjs';
import {createCommitter} from '../workspace-commits.mjs';
import {History} from '../room-history.mjs';
import {mkdirSync} from 'node:fs';
for(const stage of ['before-commit','after-commit']){
  test(stage+' of a two-room group is all-or-none without a false ACK',async t=>{
    const dir=mkdtempSync(join(tmpdir(),'onedit-crash-journal-'));
    const root=join(dir,'rooms');mkdirSync(root);
    const db=workspaceLedger(root,'test-identity',true);
    const w=createCommitter(root,'test-identity');
    t.after(async()=>{await w.stop();db.close();rmSync(dir,{recursive:true,force:true})});
    const tasks=[];
    const history=(room,create=false)=>new History(db,room+'-identity',/^A$/,undefined,r=>tasks.push(r),{room,create});
    const rooms=['a','b'],actions=rooms.map((_,i)=>write('A',1,0,body,i?'마':'라'));
    rooms.forEach((room,i)=>history(room,true).append(actions[i]));
    writeFileSync(join(dir,'fault-only'),JSON.stringify({id:'A.1',text:'라',stage}));
    const result=await Promise.allSettled(tasks.map(r=>w.append(r,0)));
    assert(result.every(r=>r.status==='rejected'&&r.reason.message==='OFFLINE'));
    assert.equal(w.stats().pending,0);
    assert.equal(w.stats().maxBatch,2);
    const durable=stage==='after-commit'?1:0;
    tasks.length=0;
    rooms.forEach((room,i)=>{
      const h=history(room);
      assert.equal(h.head,durable);
      if(!durable)h.append(actions[i]);
    });
    if(tasks.length)await Promise.all(tasks.map(r=>w.append(r,0)));
    rooms.forEach((room,i)=>assert.deepEqual(history(room).actions(1),[actions[i]]));
    assert.equal(db.prepare('SELECT COUNT(*) n FROM edits').get().n,2);
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  });
}
