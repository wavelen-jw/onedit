// Run inside the assembled workspace alongside model-test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const { smallDraft, packDrafts, unpackDrafts, draftText, readBackup } = await import(
  './' + readFileSync('runtime.path', 'utf8').trim() + '/src/live-drafts.js'
);
test('a changed checkpoint allows text salvage only under the original author and document',()=>{
  const scope={embedded:true,checkpoint:true,actor:'B',file:'file',room:'room',head:0,edition:7,fields:{}};
  const saved=JSON.stringify({v:1,file:'file',room:'room',actor:'B',serial:2,edition:0,seq:4,
    pending:[{type:'write',actor:'B',id:'B.2',target:'b0_1',text:'나'}],
    drafts:{'B.2':{before:'가',after:'가나'}}});
  const backup=readBackup(saved,scope);
  assert.deepEqual(backup.pending,[]);
  assert.equal(backup.unsent[0].after,'가나');
  for(const changed of [{actor:'C'},{file:'other'},{room:'other'},{checkpoint:false},{edition:0}])
    assert.throws(()=>readBackup(saved,{...scope,...changed}),/RECOVERY_MISMATCH/);
});

function roundTrip(pending, drafts) {
  const data = JSON.stringify({ pending, drafts: packDrafts(pending, drafts) });
  const copy = JSON.parse(data);
  unpackDrafts(copy);
  for (const { id } of pending) {
    for (const key of ['before', 'after', 'start']) assert.equal(copy.drafts[id][key], drafts[id][key]);
  }
  return data.length;
}
test('Korean IME text, emoji, deletion, newlines and partial acknowledgements', () => {
  const ops = [],
    drafts = {},
    plain = {};
  let before = '😀' + '가'.repeat(8190),
    previous;
  for (let i = 0; i < 100; i++) {
    const id = 'A.' + (i + 1),
      text = ['', '한', '😊', '\n'][i % 4],
      start = 1;
    const op = { type: 'write', id, target: 'b0_0', text, cut: ['removed'] };
    const after = '😀' + text + Array.from(before).slice(2).join('');
    ops.push(op);
    plain[id] = { start, before, after };
    previous = drafts[id] = smallDraft(op, plain[id], previous);
    before = after;
  }
  const size = roundTrip(ops, drafts),
    old = JSON.stringify({ pending: ops, drafts: plain }).length;
  console.log('100 pending inputs, UTF-16 code units', old, '->', size);
  assert(size < old / 20);
  roundTrip(ops.slice(50), drafts);
  roundTrip(ops.slice(-1), drafts);
});
test('old full-text drafts, interleaved cells, Undo, Redo and structural placeholders', () => {
  const pending = [],
    drafts = {};
  const add = (type, target, before, after) => {
    const id = 'B.' + (pending.length + 1);
    pending.push({ id, target, type });
    drafts[id] = { before, after };
  };
  add('write', 'c0', '원', '원고');
  add('write', 'c1', '', '다른 셀');
  add('undo', 'c0', '원고', '원');
  add('undo', 'c1', '', '');
  unpackDrafts({ pending, drafts });
  const backup = () => draftText(pending, drafts).map((d) => d.after);
  assert.deepEqual(backup(), ['원', '다른 셀']);
  add('redo', 'c0', '원', '원고');
  assert.deepEqual(backup(), ['원고', '다른 셀']);
  roundTrip(pending, drafts);
});
test('missing or invalid draft bases are never resolved from a different cell', () => {
  const pending = ['c0', 'c1'].map((target, i) => ({
    type: 'write',
    text: '문',
    target,
    id: 'A.' + (i + 1),
    cut: [],
  }));
  for (const d of [
    { splice: [0, 0, 0] },
    { base: '김', splice: [0, 1, 5] },
    { before: '한' },
    { splice: [] },
    { base: {}, splice: [0, 0, 0] },
    { base: '김', splice: [2, 0, 0] },
  ])
    assert.throws(
      () => unpackDrafts({ pending, drafts: { 'A.1': { before: '', after: '가' }, 'A.2': d } }),
      /DRAFT/,
    );
});
