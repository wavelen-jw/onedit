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
console.log('input guards PASS');
