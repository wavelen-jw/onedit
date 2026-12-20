// Faults only in this preloaded test process. Exercise the actual SQLite COMMIT.
import {isMainThread,workerData} from 'node:worker_threads';
import {readFileSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
if(!isMainThread&&workerData?.writer){
  const {prepare,exec}=DatabaseSync.prototype;
  const faults=new WeakMap(),file=join(workerData.home,'..','fault-only');
  DatabaseSync.prototype.prepare=function(sql,...args){
    const st=prepare.call(this,sql,...args);
    if(sql.startsWith('INSERT INTO edits(')){
      const original=st.run;
      st.run=(...values)=>{
        let rule;try{rule=JSON.parse(readFileSync(file,'utf8'))}catch{}
        if(rule&&rule.id===values[2]&&rule.text===JSON.parse(values[3])?.text){
          unlinkSync(file);faults.set(this,rule.stage);
        }
        return original.call(st,...values);
      };
    }
    return st;
  };
  DatabaseSync.prototype.exec=function(sql,...args){
    if(sql==='COMMIT'&&faults.get(this)==='before-commit')process.exit(74);
    const res=exec.call(this,sql,...args);
    if(sql==='COMMIT'&&faults.get(this)==='after-commit')process.exit(74);
    return res;
  };
}
