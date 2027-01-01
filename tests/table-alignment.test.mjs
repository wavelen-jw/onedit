import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const {compileDocumentSpec}=await import(pathToFileURL(resolve(process.env.ONEDIT_BUILD??'dist','src/ai-integration/document-spec.js')));
const grid={rowCount:2,colCount:2,cells:[[0,0,2,'구분'],[0,1,1,'가'],[1,1,1,'나']].map(([row,col,rowSpan,text])=>({row,col,rowSpan,colSpan:1,text}))};
for(const shape of [{grid},{rows:[['구분','가'],['','나']]}]){
 test('table alignment and legacy omission '+Object.keys(shape)[0],()=>{
  const spec=extra=>({templateId:'public-report',templateVersion:'1',blocks:[{kind:'table',styleId:'table',...shape,...extra}]});
  assert.equal(compileDocumentSpec(spec({}),true).blocks[0].alignment,undefined);
  for(const alignment of ['center','right','left']){
   const block=compileDocumentSpec(spec({alignment}),true).blocks[0];
   assert.equal(block.alignment,alignment);
   if(shape.grid)assert(Object.isFrozen(block));
  }
  for(const alignment of ['justify',null,1,{}])assert.throws(()=>compileDocumentSpec(spec({alignment}),true));
 });
}
