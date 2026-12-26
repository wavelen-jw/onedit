import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
const source = './' + readFileSync('runtime.path', 'utf8').trim() + '/src/';
const { collectReceipts } = await import(source + 'live-replay.js');
const { draftText, draftCount } = await import(source + 'live-drafts.js');
const { Model, operation } = await import(source + 'live-model.js');
const { Flow, differences } = await import(source + 'live-flow.js');
const { projectTextSelection } = await import(source + 'live-selection.js');
const text = { type: 'write', actor: 'A', id: 'A.1', target: 'b0_0', text: '한' };
const edit = { type: 'edit', actor: 'B', id: 'B.1', target: 'c0', command: { type: 'bold' } };
const a = { seq: 1, action: text },
  b = { seq: 2, action: edit };
test('a repeated receipt during composition is applied only once in either path', () => {
  const pending = [text, { ...text, id: 'A.2' }];
  const batch = collectReceipts([], [a, structuredClone(a), b, structuredClone(b), a], pending, 'A', 0);
  assert.deepEqual(batch.entries, [a, b]);
  assert.equal(batch.head, 2);
  assert.equal(batch.serial, 1);
  assert.deepEqual(batch.remaining, [pending[1]]);
  assert.deepEqual(collectReceipts([text], [a, b], [], 'A', 1).entries, [b]);
});
test('gaps, reused sequence and changed acknowledgements fail before replay', () => {
  const altered = { ...a, action: { ...text, text: '다른 글' } };
  assert.throws(() => collectReceipts([], [b], [], 'A', 0), /SEQUENCE_GAP/);
  assert.throws(() => collectReceipts([], [a, altered], [], 'B', 0), /OP_CONFLICT/);
  assert.throws(() => collectReceipts([text], [altered], [], 'B', 1), /OP_CONFLICT/);
  assert.throws(() => collectReceipts([], [altered], [text], 'A', 0), /OP_CONFLICT/);
  assert.throws(
    () => collectReceipts([], [a, b, { seq: 2, action: { ...edit, committed: { changed: 1 } } }], [], 'A', 0),
    /OP_CONFLICT/,
  );
});
test('a refusal waits for its frontier and must refer to the first outstanding operation', () => {
  const r = { head: 2, id: 'A.2', reason: 'STALE_TARGET' };
  const pending = [text, { ...text, id: 'A.2' }];
  assert.equal(collectReceipts([], [a], pending, 'A', 0, r), undefined);
  const b2 = collectReceipts([], [a, b], pending, 'A', 0, r);
  assert.equal(b2.remaining[0].id, r.id);
  assert.throws(() => collectReceipts([], [a, b], pending, 'A', 0, { ...r, id: 'A.1' }), /UNKNOWN_REFUSAL/);
});
test('parked text Undo can restore empty text and never becomes a structural placeholder', () => {
  const ops = [text, { ...text, id: 'A.2', type: 'undo' }, { ...text, id: 'A.3', type: 'redo' }];
  const drafts = {
    'A.1': { before: '', after: '한' },
    'A.2': { before: '한', after: '', textHistory: true },
    'A.3': { before: '', after: '' },
  };
  assert.equal(draftText(ops, drafts)[0].after, '');
  assert.equal(draftCount(ops, drafts), 1);
  assert.equal(draftCount(ops, drafts, { target: text.target }), 1);
  assert.equal(draftCount(ops, drafts, { target: 'c0' }), 2);
  assert.equal(
    draftCount([text], {
      'A.1': {
        get after() {
          throw Error('unnecessary expansion');
        },
      },
    }),
    1,
  );
});
test('inactive set comparison retains Undo deltas with shared field arrays', () => {
  const m = new Model({ p: '오전', other: '정상' });
  m.apply(operation(m, 'A', 'A.1', 0, 'p', 1, 1, '늘'));
  const next = m.copy();
  next.apply(next.travel('A', 'A.2', 1, false));
  assert.deepEqual(
    differences(m, next).map((x) => x.t),
    ['p'],
  );
  assert.deepEqual(differences(next, next.copy()), []);
});
for (const kind of ['body', 'cell'])
  for (const reverse of [false, true]) {
    test(kind + ' selection uses scalar identities for repeated text and emoji, reverse=' + reverse, () => {
      const seed = { k: '가😊가가' },
        keys = {
          k: {
            kind,
            sec: 0,
            para: 0,
            offset: 0,
            ...(kind === 'cell' ? { control: 0, cell: 2, cellPara: 0 } : {}),
          },
        };
      const m = new Model(seed),
        f = new Flow(keys, seed, m);
      const range = {
        kind: 'text',
        anchor: f.point('k', reverse ? 3 : 1),
        focus: f.point('k', reverse ? 1 : 3),
      };
      for (const [at, to, blocked] of [
        [1, 1, false],
        [3, 3, false],
        [2, 2, true],
        [1, 3, true],
      ]) {
        const n = m.copy();
        n.apply(operation(n, 'B', 'B.1', 0, 'k', at, to, '가'));
        const z = projectTextSelection(
          range,
          f,
          new Flow(keys, seed, n),
          () => assert.fail('scalar mapping'),
          () => ({ was: m.visible('k'), now: n.visible('k') }),
        );
        assert.equal(z.interrupted, blocked);
        if (!blocked) {
          const delta = Number(at === 1);
          assert.equal(z.selection.focus.offset, range.focus.offset + delta);
          assert.equal(z.selection.anchor.offset, range.anchor.offset + delta);
        }
      }
    });
  }

test('incremental indexes match a full rebuild through body breaks, nested cells, Undo and Redo', () => {
  const body={kind:'body',sec:0,para:0,offset:0};
  const cell={...body,kind:'cell',para:2,control:0,cell:0,cellPara:0};
  const keys={b:body,end:{...body,para:3},c:cell,inner:{...cell,cell:1,
    ancestors:[{controlIndex:0,cellIndex:0,cellParaIndex:0}]}};
  const seed={b:'가😊\n나',end:'유지',c:'셀',inner:'안쪽'};
  const m=new Model(seed);
  let flow=new Flow(keys,seed), seq=0;
  for(const [k,from,to,input] of [['b',1,1,'가'],['inner',1,1,'\n한'],['c',1,1,'끝'],
    ['b',1,1,'\n'],['b',1,2,''],['inner',1,2,''],['c',0,1,'값']]){
    const old=flow;
    const before=structuredClone(old.byName);
    const original=structuredClone(old.byAddress);
    for(const redo of [null,false,true]){
      const id='A.'+(seq+1);
      m.apply(redo===null?operation(m,'A',id,seq,k,from,to,input):m.travel('A',id,seq,redo));
      seq++;
      const last=flow;
      flow=last.updated(m,[k]);
      const full=new Flow(keys,seed,m);
      assert.deepEqual(flow,full);
      assert.deepEqual(old.byName,before);
      assert.deepEqual(old.byAddress,original);
      if(k!=='b'||!input.includes('\n')&&from===to)assert.equal(flow.byName.get('end'),last.byName.get('end'));
      for(const key of Object.keys(keys)){
        for(let i=0;i<=m.visible(key).length;i++){
          assert.deepEqual(flow.point(key,i),full.point(key,i));
          assert.equal(flow.offset(key,flow.point(key,i)),i);
        }
      }
    }
  }
});

test('partial cell refresh retains protected fragment and overlap checks',()=>{
  const cell={kind:'cell',sec:0,para:2,control:0,cell:1,cellPara:0,offset:0};
  const seed={c:'가',next:'나'};
  const m=new Model(seed);
  const keys={c:cell,next:{...cell,cellPara:1}};
  const f=new Flow(keys,seed), fragment=new Flow({...keys,c:{...cell,fragment:true}},seed);
  m.apply(operation(m,'A','A.1',0,'c',1,1,'\n'));
  assert.throws(()=>f.updated(m,['c']),/OVERLAP/);
  assert.throws(()=>fragment.updated(m,['c']),/CELL_ANCHOR/);
  assert.deepEqual(f,new Flow(keys,seed));
});

const {HistoryInbox}=await import(source+'live-replay.js');
const {historyPages,sendFrame,streamHistory}=await import('./room-delivery.mjs');

test('partial history cannot cross sockets, editions, gaps or an incorrect terminal head',()=>{
  const p={edition:9,from:0,entries:[{seq:1,action:text}]};
  const done={edition:9,logFrom:0,head:1};
  const inbox=new HistoryInbox();
  inbox.append(p);
  assert.throws(()=>inbox.append(p),/SEQUENCE_GAP/);
  assert.throws(()=>inbox.append({...p,edition:10,from:1}),/SEQUENCE_GAP/);
  assert.throws(()=>inbox.finish({...done,head:2},0),/SEQUENCE_GAP/);
  assert.throws(()=>inbox.finish(done,1),/SEQUENCE_GAP/);
  assert.throws(()=>new HistoryInbox().finish(done,0),/SEQUENCE_GAP/);
  assert.deepEqual(inbox.finish(done,0),p.entries);
  assert.deepEqual(inbox.finish({log:p.entries},0),p.entries);
});
test('bounded serialization cache reuses same edition and streams more than 64 MiB cumulatively',()=>{
  let reads=0;
  const blob='가'.repeat(80000);
  const log=Array.from({length:282},(_,i)=>({seq:i+1,get action(){reads++;return {text:blob}}}));
  const pages=historyPages();
  const first=pages.read(log,1,0),count=reads;
  assert.equal(pages.read(log,1,0).frame,first.frame);
  assert.equal(reads,count);
  let total=0;
  for(let i=0;i<log.length;){
    const {frame,end}=pages.read(log,1,i);
    assert(Buffer.byteLength(frame)<262144);
    total+=Buffer.byteLength(frame);
    assert.equal(JSON.parse(frame).entries[0].seq,i+1);
    assert(pages.weight<=1048576);
    i=end;
  }
  assert(total>64*1024*1024);
  const other=pages.read([{seq:1,action:text}],2,0);
  assert.deepEqual(JSON.parse(other.frame).entries[0].action,text);
});
test('slow readers do not own the room mailbox and catch up with a concurrent commit',async()=>{
  const {EventEmitter}=await import('node:events');
  const s=new EventEmitter();
  const frames=[],writes=[];
  let bytes=0,released=0,terminated=0,finished=false;
  Object.assign(s,{readyState:1,bufferedAmount:0,terminate(){terminated++},
    reserve(n){bytes+=n;return ()=>{bytes-=n;released++}},
    send(frame,cb){frames.push(frame);writes.push(cb)}});
  const log=['a'];
  const turn=()=>new Promise(resolve=>setImmediate(resolve));
  streamHistory(s,0,1,{admit:fn=>fn(),current:()=>true,read:(_,i)=>i<log.length?{page:{end:i+1,frame:log[i]}}:{serial:1},finish:()=>finished=true});
  await turn();assert.deepEqual(frames,['a']);assert.equal(bytes,1);
  log.push('b');writes[0]();writes[0]();await turn();
  assert.deepEqual(frames,['a','b']);assert(!finished);
  writes[1]();await turn();assert(finished);assert.equal(bytes,0);assert.equal(released,2);
  sendFrame(s,'abc','historyPart',()=>assert.fail('after close'));
  s.readyState=3;s.emit('close');writes[2]();
  assert.equal(bytes,0);assert.equal(released,3);assert.equal(terminated,0);
});

test('version seal includes exactly the concurrent commits since restoration',async()=>{
  const {validRestoreHead}=await import(source+'live-replay.js');
  const header={edition:8,historyHead:10,head:5,restoredAt:3,logFrom:0};
  assert(validRestoreHead(header));
  assert(!validRestoreHead({...header,restoredAt:4}));
  assert(!validRestoreHead({...header,historyHead:11}));
  assert(!validRestoreHead({...header,logFrom:1}));
  assert(validRestoreHead({edition:8,historyHead:8,head:2}));
});

test('outbox and server reject foreign actors, invalid serials and server-only fields', async () => {
  const {clientSubmission} = await import(source + 'live-model.js');
  for (const op of [text, {...text, type:'undo'}, {...edit, record:{v:1}}])
    assert.equal(clientSubmission(op, op.actor), true);
  for (const op of [edit, {...text, id:'A.01'}, {...text, id:'A.1#1'}, {...text, id:'B.1'}, {...text, actor:'B'},
    ...['batch','fitColumn','members','hostReceipt','committed'].map(k=>({...text, [k]:false}))])
    assert.equal(clientSubmission(op, 'A'), false);
  assert.equal(clientSubmission(edit, 'B'), false);
});

test('embedded and standalone recovery check backup identity before replay', async () => {
  const {readBackup} = await import(source + 'live-drafts.js');
  const binding={room:'room',actor:'A',file:'file',edition:2};
  const state={...binding,v:1,seq:4,serial:1,pending:[text],drafts:{'A.1':{before:'',after:'한'}}};
  for (const embedded of [false,true]){
    const read=patch=>readBackup(JSON.stringify({...state,...patch}),{...binding,embedded,head:4,fields:{b0_0:{}}});
    assert.deepEqual(read({}),state);
    for(const patch of [{file:'other'},{actor:'B'},{room:'other'},{serial:0},{seq:5},{pending:[text,text]},
      {pending:[{...text,target:'c99'}]},{pending:[{...text,committed:true}]}])
      assert.throws(()=>read(patch), /RECOVERY_MISMATCH/);
    if(embedded) assert.throws(()=>read({edition:1}), /RECOVERY_MISMATCH/);
    else assert.equal(read({edition:1}).edition,1); // parked by standalone, never auto-submitted
  }
});

test('replay accepts exact style property names only', async () => {
  const {propsOk}=await import(source+'live-command-policy.js');
  assert.ok(propsOk({bold:true,'charBorderLeft.color':'#000000'}));
  assert.ok(propsOk({'borderTop.color':'#000000'},true));
  assert.ok(!propsOk({'borderTopXcolor':'#000000'},true));
  assert.ok(!propsOk({'charBorderLeftXcolor':'#000000'}));
});

test('workspace controls follow the live state, including unconfirmed work and ended links', async () => {
  const {statusView}=await import(source+'live-status.js');
  const view=patch=>statusView({actor:'A',active:true,wanted:true,saved:'saved',...patch});
  assert.ok(view().share&&view().history);
  assert.equal(view({actor:'B'}).history,false);
  for(const v of [{composing:true},{receiving:true},{queued:1},{staging:true},{review:'CELL_FIT'},{active:false}])
    assert.equal(view(v).history,false);
  // Composing and outstanding receipts must not erase connected peers.
  for(const v of [{queued:1},{composing:true},{receiving:true}])
    assert.equal(view(v).showPeers,true);
  for(const v of [{active:false},{issue:'ACCESS'}])
    assert.equal(view(v).showPeers,false);
  assert.equal(view({sealed:true}).share,false);
  assert.equal(view({sealed:true}).resumeLink,true);
  assert.equal(view({issue:'ACCESS'}).mode,'stop');
});

test('receipt batching protects self ACK and the first edit after an idle interval',async()=>{
  const {receiptDelay}=await import(source+'live-replay.js');
  assert.equal(receiptDelay(true,true,true,0,1000),0);
  assert.equal(receiptDelay(false,false,false,Infinity,0),0);
  assert.equal(receiptDelay(false,false,false,60,200),0);
  assert.equal(receiptDelay(false,true,false,100,200),18);
  assert.equal(receiptDelay(false,false,false,17,7),18);
  assert.equal(receiptDelay(false,false,false,12,35.1),36);
  assert.equal(receiptDelay(false,false,false,5,400),54);
});
