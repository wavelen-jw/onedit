// The same archive must be recoverable on desktop but too large for clipboard.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const zip=await import(pathToFileURL(join(resolve(process.argv[2]),'src/clipboard-section-zip.js')));
const fixture=(count,payload)=>new Uint8Array(execFileSync('python3',['-c',`
import io,zipfile,sys
out=io.BytesIO()
with zipfile.ZipFile(out,'w') as z:
 z.writestr('Contents/section0.xml','<p/>')
 z.writestr('Preview/PrvImage.png','broken')
 for i in range(${count}):z.writestr('BinData/한글%d.png'%i,b'a'*${payload})
sys.stdout.buffer.write(out.getvalue())`],{maxBuffer:32<<20}));
for(const bytes of [fixture(105,8),fixture(2,9<<20)]){
 const before=bytes.slice();
 await assert.rejects(zip.readHwpxXmlMember(bytes,'Contents/section0.xml'),/HWPX/);
 const copy=await zip.withoutInvalidThumbnail(bytes);
 assert.deepEqual(bytes,before);
 execFileSync('python3',['-c',`
import io,zipfile,sys
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as z:
 assert 'Preview/PrvImage.png' not in z.namelist()
 assert z.testzip() is None and z.read('BinData/한글0.png').strip(b'a')==b''
`],{input:copy});
}
await assert.rejects(zip.withoutInvalidThumbnail(fixture(4095,1)));
console.log('recovery boundary PASS');
