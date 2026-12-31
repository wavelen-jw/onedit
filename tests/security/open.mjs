// ONEDIT_FILE is the same synthetic HWPX used by the workspace tests.
// Exercise the pinned Core, including actual decompression, not only ZIP metadata.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {initSync,HwpDocument} from '../../development/core/rhwp.js';
import {OpenWork} from '../../src/open-work.ts';
const clock = globalThis.performance;
try {
  let elapsed = 0;
  globalThis.performance = {now: () => elapsed};
  const bounded = new OpenWork(()=>true);
  elapsed = 120000;
  bounded.charge(0);
  elapsed++;
  assert.throws(()=>bounded.charge(0),/검사 시간/);
  new OpenWork(()=>true).charge(0);
} finally { globalThis.performance = clock; }
let current=true;
const work=new OpenWork(()=>current);
for(let i=0;i<3000;i++)work.charge(8192);
assert.throws(()=>work.charge(256*1024*1024),/처리 한도/);
const other=new OpenWork(()=>current);
other.charge(8192);
current=false;
assert.throws(()=>other.charge(0),/변경/);
initSync({module:readFileSync(new URL('../../development/core/rhwp_bg.wasm',import.meta.url))});
const fixture=n=>execFileSync('python3',['-c',`
import io,os,sys,zipfile as z
out=io.BytesIO()
with z.ZipFile(os.environ['ONEDIT_FILE']) as src,z.ZipFile(out,'w') as dest:
 assert 'Contents/section0.xml' in src.namelist()
 for item in src.infolist():
  data=src.read(item)
  if item.filename=='Contents/section0.xml':data+=b' '* (${n} << 20)
  dest.writestr(item.filename,data,compress_type=z.ZIP_DEFLATED if item.filename.endswith('.xml') else item.compress_type)
sys.stdout.buffer.write(out.getvalue())
`],{maxBuffer:64<<20});
const local=b=>HwpDocument.openWorkspaceOwnerHwpx(b);
const small=fixture(5);
assert.throws(()=>HwpDocument.openExternalDocument(small,'hwpx'),/OPEN_RESOURCE_LIMIT/);
const doc=local(small);
try{assert.ok(doc.pageCount())}finally{doc.free()}
assert.throws(()=>local(fixture(25)),/OPEN_RESOURCE_LIMIT/);
console.log('local and Host limits, cancellation and aggregate work PASS');
