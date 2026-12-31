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
// Both valid script pairs are stored as inert data. A modified source must
// have an opaque proof, not be confused with the empty starter template.
const ok=new Set(['clean','bullet','scaffold','changed-code']);
const standardFormatRefusals=new Set(['bad-emf','fake-ole','bad-pdf']);
function verifyPair(open, name, original){
  const doc=open(original);
  try {
    assert.match(doc.getPageText(0),/공동편집 열기 확인/);
    const proof=doc.macroPreservationProof();
    assert.match(proof,name==='scaffold'?/^starter:[a-f0-9]{64}$/:/^opaque:[a-f0-9]{64}$/);
    const saved=doc.exportHwpx();
    // Compare both raw script members, independently of the Core proof.
    const parts=bytes=>execFileSync('python3',['-I','-B','-c',`
import sys, io, zipfile, json, base64
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as archive:
    names = archive.namelist()
    scripts = [name for name in names if name.startswith('Scripts/')]
    if archive.testzip() is not None or len(names) != len(set(names)) or len(scripts) != 2:
        raise ValueError('invalid package or script pair')
    print(json.dumps({name: base64.b64encode(archive.read(name)).decode() for name in scripts}, sort_keys=True))
`],{input:bytes,encoding:'utf8',timeout:10000});
    assert.equal(parts(saved),parts(original));
    const again=open(saved);
    try {
      assert.equal(again.macroPreservationProof(),proof);
      assert.equal(again.getPageText(0),doc.getPageText(0));
    } finally {again.free()}
  } finally {doc.free()}
}
assert.equal(cases.length,17);
assert.deepEqual(cases.map(line=>line.split(' ')[0]).sort(),[
  ...ok, ...Object.keys(refusals), 'foreign-ole','single-script','extra-script','missing-metadata','wrong-encoding'
].sort());
for (const line of cases) {
  const [name,encoded]=line.split(' ');
  const bytes=Buffer.from(encoded,'base64');
  const expected=ok.has(name)?'PASS':(refusals[name]??'OPEN_UNSUPPORTED_CONTENT');
  assert.equal(result(()=>HwpDocument.openWorkspaceOwnerHwpx(bytes)),expected,name);
  assert.equal(result(()=>HwpDocument.openWorkspaceHwpx(bytes,true)),expected,name);
  const host=result(()=>HwpDocument.openExternalDocument(bytes,'hwpx'));
  // Standard and Host modes reject desktop-only formats before decoding.
  const standard=standardFormatRefusals.has(name)?'OPEN_UNSUPPORTED_CONTENT':expected;
  assert.equal(host,standard,'Host policy changed for '+name);
  assert.equal(result(()=>HwpDocument.openWorkspaceHwpx(bytes,false)),standard,'Standard policy changed for '+name);
  if (name==='scaffold'||name==='changed-code') {
    verifyPair(b=>HwpDocument.openWorkspaceOwnerHwpx(b),name,bytes);
    verifyPair(b=>HwpDocument.openWorkspaceHwpx(b,true),name,bytes);
    verifyPair(b=>HwpDocument.openWorkspaceHwpx(b,false),name,bytes);
    verifyPair(b=>HwpDocument.openExternalDocument(b,'hwpx'),name,bytes);
  }
}
console.log('PASS',cases.length,'HWPX packages checked separately as owner, guest, standard and Host');
