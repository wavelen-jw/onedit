// Generate the two-page source with the ordinary Markdown importer.
import {open} from './source.mjs';
import {writeFileSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const src='./'+readFileSync('runtime.path','utf8').trim()+'/src/';
const {RhwpAdapter}=await import(src+'adapter.js'),{Interaction}=await import(src+'interaction.js');
const {analyzeMarkdown}=await import(src+'markdown-import.js');
const {composeDocumentPlan}=await import(src+'markdown-compose.js');
const d=open(readFileSync(process.env.ONEDIT_FILE)),i=new Interaction(new RhwpAdapter(d));
try{
  const source=['## 주간 업무보고',...Array.from({length:20},(_,i)=>'○ **항목 '+(i+1)+'** 작성된 내용을 보존합니다.')].join('\n\n');
  const plan=analyzeMarkdown({source,mode:'report'},true,true);
  const acceptedDiagnostics=plan.diagnostics.filter(x=>x.severity==='confirm').map(x=>x.id);
  const {bytes}=composeDocumentPlan(i,analyzeMarkdown({source,mode:'report',acceptedDiagnostics},true,true),undefined,true);
  const fresh=open(bytes);
  try{assert.equal(fresh.pageCount(),2)}finally{fresh.free()}
  writeFileSync(join(process.env.ONEDIT_TABLE_FIXTURES,'fit.hwpx'),bytes,{flag:'wx'});
}finally{i.history.clear();d.free()}
