import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const {analyzeMarkdown}=await import(pathToFileURL(resolve(process.env.ONEDIT_BUILD??'dist','src/markdown-import.js')));
const report=source=>analyzeMarkdown({mode:'report',source},true,true).blocks;
test('preserve task state and explicit square without treating dates as ordinals',()=>{
  const [title,date,explicit,todo,done]=report('## 계획\n\n### 5월 일정\n\n### □ 1. 안내\n\n- [ ] 확인\n- [x] 완료');
  assert.equal(title.reportRole,'title');
  assert.equal(date.prefix,'□ ');
  assert.equal(explicit.prefix,'□ ');
  assert.equal(explicit.runs[0].text,'1. 안내');
  assert.deepEqual([todo.prefix,done.prefix],['- [ ] ','- [x] ']);
});
test('table soft line breaks do not enable arbitrary HTML',()=>{
  const table=br=>'| 제목 |\n|---|\n| 시작'+br+'끝 |';
  for(const br of ['<br>','<BR/>','<br />'])assert.ok(JSON.stringify(report(table(br))).includes('\\n'));
  assert.ok(!JSON.stringify(report(table('<br id="x">'))).includes('시작\\n끝'));
});
