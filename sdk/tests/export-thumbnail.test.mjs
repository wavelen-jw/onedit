import {test} from 'node:test';
import assert from 'node:assert/strict';
import {requests,replies,check} from '../dist/ai-host-v1/wire.js';
test('personal HWPX export opts into a bounded first-page thumbnail',()=>{
 const params=requests.exportDocument.properties.params;
 const raw={format:'hwpx'};
 check(params,raw);
 check(params,{...raw,thumbnail:'first-page-top'});
 assert.throws(()=>check(params,{...raw,thumbnail:'arbitrary'}));
 const schema=replies.exportDocument.anyOf.find(s=>s.properties.result).properties.result;
 assert(!schema.required.includes('thumbnail'));
 const t=schema.properties.thumbnail;
 const png={mime:'image/png',width:480,height:240,base64:'AA=='};
 check(t,png);
 for(const x of [{mime:'image/svg+xml'},{width:481},{height:241},{height:0},{base64:'x'.repeat(349529)}])
   assert.throws(()=>check(t,{...png,...x}));
});
