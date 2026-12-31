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

// Stop a pending deflate read, including the optional caret restoration path.
// Deliberately leave cancel() pending so waiting for it would hang the test.
const load=name=>import(pathToFileURL(join(resolve(process.argv[2]),'src',name+'.js')));
const {OpenWork}=await load('open-work');
const {readTextboxCaret}=await load('textbox-caret');
const archive=new Uint8Array(execFileSync('python3',['-c',`
import io,zipfile,sys
out=io.BytesIO()
with zipfile.ZipFile(out,'w',compression=zipfile.ZIP_DEFLATED) as z:
 z.writestr('settings.xml','<settings/>')
 z.writestr('Contents/section0.xml','<p/>')
sys.stdout.buffer.write(out.getvalue())`]));
const original=archive.slice(), stream=Blob.prototype.stream;
try {
  for(const mode of ['abort','deadline','changed','budget']){
    const controller=new AbortController();
    let current=true, calls=0, stopped=0;
    const work=new OpenWork(()=>current,controller.signal,mode==='deadline'?20:2000);
    if(mode==='budget')work.charge(256*1024*1024-1);
    Blob.prototype.stream=()=>({pipeThrough:()=>({getReader:()=>({
      read(){
        calls++;
        if(mode==='abort')queueMicrotask(()=>controller.abort());
        if(mode==='changed'){current=false;return Promise.resolve({done:true});}
        return new Promise(()=>{});
      },
      cancel(){stopped++;return new Promise(()=>{});}
    })})});
    const read=mode==='abort'||mode==='deadline'
      ? readTextboxCaret({scope:'edit'},archive,work)
      : zip.readHwpxXmlMember(archive,'Contents/section0.xml',work);
    await assert.rejects(read,mode==='deadline'?/시간/:mode==='budget'?/한도/:/변경/);
    assert.equal(calls,mode==='budget'?0:1);
    assert.equal(stopped,calls);
    assert.deepEqual(archive,original);
  }
} finally {Blob.prototype.stream=stream;}
console.log('deflate cancellation, caret expiry, changed target and aggregate budget PASS');
