import {strict as assert} from 'node:assert';
import {checkPasteWork} from '../../src/paste-work.ts';
import {documentFilename} from '../../src/document-filename.ts';
for(const eol of ['\r','\n','\r\n']){
 checkPasteWork({text:('본문😀'+eol).repeat(1999)});
 for(const extra of [{},{html:'<p>text</p>'},{structured:'{}'}])assert.throws(()=>checkPasteWork({text:eol.repeat(2000),...extra}));
 assert.throws(()=>checkPasteWork({text:'',markdown:eol.repeat(2000)}));
}
assert.throws(()=>checkPasteWork({text:'',html:'<br>'.repeat(4001)}));
assert.equal(documentFilename('عربي\u200f한글\u202eabc\u2066文\u2069.hwpx'),'عربي한글abc文.hwpx');
checkPasteWork({text:'가'.repeat(1_000_000)});
checkPasteWork({text:'😀'.repeat(1_000_000)});
assert.throws(()=>checkPasteWork({text:'가'.repeat(1_000_001)}));
assert.throws(()=>checkPasteWork({text:'😀'.repeat(1_000_001)}));
checkPasteWork({text:'',html:'<div><p>본문</p></div>'.repeat(2000)});
checkPasteWork({text:'',html:'<p-label>예시</p-label>'.repeat(4001)});
assert.throws(()=>checkPasteWork({text:'',html:'<BR/>'.repeat(4001)}));
checkPasteWork({text:'셀1\t셀2\n'.repeat(1999),html:'<table>'+'<tr><td>셀1</td><td>셀2</td></tr>'.repeat(1999)+'</table>'});
console.log('input guards PASS');
