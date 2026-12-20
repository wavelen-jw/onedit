// Only generated test documents. No workspace, network or user files needed.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {HwpDocument, initSync} from '../core/rhwp.js';

initSync({module:readFileSync(new URL('../core/rhwp_bg.wasm',import.meta.url))});
const source=HwpDocument.createEmpty();
let cases;
try {
  source.createBlankDocument();
  source.insertText(0,0,0,'공동편집 열기 확인');
  cases=execFileSync('python3',[fileURLToPath(new URL('admission-fixtures.py',import.meta.url))],
    {input:source.exportHwpx(),encoding:'utf8',timeout:10000}).trim().split('\n');
} finally {source.free()}

function result(load){
  let doc;
  try { doc=load(); return 'PASS'; }
  catch(error){ if(!/^OPEN_[A-Z_]+$/.test(String(error)))throw error;return String(error); }
  finally{doc?.free()}
}
const refusals={
  'blank-bullet':'OPEN_INVALID_XML','empty-pic':'OPEN_INVALID_XML',
  'absent-image':'OPEN_CORRUPT_CONTAINER',dangling:'OPEN_CORRUPT_CONTAINER',
  'bad-emf':'OPEN_INVALID_IMAGE','fake-ole':'OPEN_CORRUPT_CONTAINER',
  'bad-pdf':'OPEN_CORRUPT_CONTAINER',path:'OPEN_UNSAFE_ENTRY',
};
const ok=new Set(['clean','bullet','scaffold']);
assert.equal(cases.length,17);
for (const line of cases) {
  const [name,encoded]=line.split(' ');
  const bytes=Buffer.from(encoded,'base64');
  const expected=ok.has(name)?'PASS':(refusals[name]??'OPEN_UNSUPPORTED_CONTENT');
  assert.equal(result(()=>HwpDocument.openWorkspaceOwnerHwpx(bytes)),expected,name);
  assert.equal(result(()=>HwpDocument.openWorkspaceHwpx(bytes,true)),expected,name);
  const host=result(()=>HwpDocument.openExternalDocument(bytes,'hwpx'));
  assert.equal(host==='PASS',name==='clean','Host policy changed for '+name);
}
console.log('PASS',cases.length,'HWPX packages checked separately as owner, guest and Host');
