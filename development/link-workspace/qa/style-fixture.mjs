import {join} from 'node:path';
import {open,checkedExport,inspectFile,sha} from './source.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
const base=readFileSync(process.env.ONEDIT_FILE),d=open(base);
try{
 const source=inspectFile(base);
 for(const k of ['b0_0','b0_6','c0_5_0_4']){
  const p=source.keys[k],n=[...source.seed[k].split('\n')[0]].length;
  if(p.kind==='cell')d.setCharShapeIdInCell(0,5,0,4,0,1,n,5);
  else d.setCharShapeId(p.sec,p.para,1,n,5);
 }
 const result=checkedExport(d);inspectFile(result);writeFileSync(join(process.env.ONEDIT_TABLE_FIXTURES,'styled.hwpx'),result,{flag:'wx'})
 console.log('synthetic',sha(result));
}finally{d.free()}
