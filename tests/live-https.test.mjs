import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
const build = process.env.ONEDIT_BUILD ?? 'dist';
const { LiveSocket } = await import(resolve(build, 'src/live-socket.js'));
const { packWaiting, unpackFrames, MAX_BATCH, MAX_FRAMES } = await import(
  resolve(build, 'src/live-frames.js')
);

const key = 'b'.repeat(64);
const path = '/r/' + 'a'.repeat(36) + '/live';
const enter = JSON.stringify({ edition: 0, type: 'enter' });
const text = (v) => ({ kind: 'text', bytes: new TextEncoder().encode(v) });
const data = (...v) => ({ kind: 'binary', bytes: Uint8Array.of(...v) });
const ok = () => new Response(null, { status: 204 });
const packet = (kind, bytes) => new Response(bytes, { headers: { 'X-Galpi-Live': kind } });
const admitted = (batch, stream = false) =>
  new Response(null, {
    status: 201,
    headers: {
      'X-Galpi-Channel': key,
      ...(batch ? { 'X-Galpi-Batch': '1' } : {}),
      ...(stream ? { 'X-Galpi-Stream': '1' } : {}),
    },
  });

function setup(t, url = path) {
  const calls = [],
    messages = [],
    codes = [],
    sent = [];
  let native;
  const old = {
    WebSocket: globalThis.WebSocket,
    location: globalThis.location,
    fetch: globalThis.fetch,
  };
  globalThis.location = new URL('https://embed.invalid/ai/live/');
  class Socket {
    readyState = 0;
    constructor(address) {
      native = this;
      this.url = address;
    }
    open() {
      this.readyState = 1;
      this.onopen();
    }
    end(code) {
      this.readyState = 3;
      this.onclose({ code });
    }
    send(msg) {
      sent.push(msg);
    }
    close() {
      this.readyState = 3;
    }
  }
  globalThis.WebSocket = Socket;
  globalThis.fetch = (route, opts) => {
    const d = Promise.withResolvers(),
      h = opts.headers;
    const action = h['X-Galpi-Live'];
    calls.push({ ...d, route, opts, action, seq: h['X-Galpi-Seq'] });
    if (action === 'close') d.resolve(ok());
    return d.promise;
  };
  const socket = new LiveSocket(url);
  assert.equal(globalThis.WebSocket, Socket);
  socket.onclose = (e) => codes.push(e.code);
  socket.onmessage = (e) => messages.push(e.data);
  t.after(() => {
    socket.close();
    Object.assign(globalThis, old);
  });
  const actions = () => calls.map((c) => c.action);
  async function fallback(batch = true, stream = false) {
    native.end(1006);
    assert.equal(calls.length, 0);
    socket.send(enter);
    assert.equal(calls[0].opts.headers['X-Galpi-Batch'], '1');
    assert.equal(new TextDecoder().decode(calls[0].opts.body), enter);
    calls[0].resolve(admitted(batch, stream));
    await tick();
  }
  return { socket, native, actions, calls, codes, sent, messages, fallback };
}

test('native transport stays authoritative after open, including a lost reply', async (t) => {
  const { socket, native, calls, codes, sent } = setup(t);
  assert.equal(native.url, 'wss://embed.invalid' + path);
  native.open();
  socket.send(enter);
  socket.send('edit');
  native.end(1006);
  await tick();
  assert.deepEqual(codes, [1006]);
  assert.deepEqual(sent, [enter, 'edit']);
  assert.deepEqual(calls, []);
  assert.throws(() => new LiveSocket('//outside.invalid/live'));
  assert.throws(() => new LiveSocket('/live?ticket=bad'));
});

for (const code of [1008, 4003, 4009, 1000])
  test('no fallback after explicit close ' + code, (t) => {
    const { native, codes, calls } = setup(t);
    native.end(code);
    assert.deepEqual(codes, [code]);
    assert.deepEqual(calls, []);
  });

test('stalled upgrade is discarded once, remains silent before actual enter', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { native, socket, calls } = setup(t, '/live');
  const late = native.onopen;
  let n = 0;
  socket.onopen = () => n++;
  t.mock.timers.tick(2499);
  assert.equal(n, 0);
  t.mock.timers.tick(1);
  late();
  assert.equal(n, 1);
  assert.equal(native.readyState, 3);
  assert.equal(calls.length, 0);
  socket.close();
  socket.send(enter);
  assert.equal(calls.length, 0);
});

for (const batch of [true, false])
  test('ordered duplex and per-request sequences, batch=' + batch, async (t) => {
    const { socket, calls, messages, actions, fallback } = setup(t);
    await fallback(batch);
    assert.deepEqual(actions(), ['enter', 'poll']);
    socket.send('edit');
    const binary = Uint8Array.of(0, 255, 128);
    socket.send('커서');
    socket.send(binary);
    binary.fill(1);
    assert.deepEqual(actions(), ['enter', 'poll', 'text']);
    calls[1].resolve(packet('text', '수신'));
    await tick();
    assert.deepEqual(messages, ['수신']);
    assert.equal(calls[3].seq, '2');
    calls[2].resolve(ok());
    await tick();
    const next = calls[4];
    assert.equal(next.seq, '2');
    if (batch) {
      assert.equal(next.action, 'batch');
      assert.deepEqual(unpackFrames(next.action, next.opts.body, true), [
        text('커서'),
        data(0, 255, 128),
      ]);
      calls[3].resolve(packet('batch', next.opts.body));
      await tick();
      assert.equal(messages[1], '커서');
      assert.deepEqual(new Uint8Array(messages[2]), Uint8Array.of(0, 255, 128));
    } else {
      assert.equal(next.action, 'text');
      next.resolve(ok());
      await tick();
      assert.equal(calls[5].seq, '3');
      assert.equal(calls[5].action, 'binary');
    }
    socket.close();
    socket.close();
    assert.equal(actions().filter((a) => a === 'close').length, 1);
    assert.equal(calls.at(-1).seq, undefined);
    assert.equal(calls[3].opts.signal.aborted, true);
    for (const { route, opts, action } of calls) {
      assert.equal(route, path);
      assert.equal(opts.mode, 'same-origin');
      assert.equal(opts.credentials, 'same-origin');
      assert.equal(opts.redirect, 'error');
      assert.equal(opts.headers['X-Galpi-Channel'], action === 'enter' ? undefined : key);
    }
  });

test('packet boundaries use bytes including headers, with large singles and exact 32 frames', () => {
  const items = Array.from({ length: 33 }, () => text('가'));
  assert.equal(packWaiting(items, true).count, MAX_FRAMES);
  const large = { kind: 'binary', bytes: new Uint8Array(MAX_BATCH - 13) };
  const exact = packWaiting([large, ...items], true);
  assert.equal(exact.count, 2);
  assert.equal(exact.bytes.length, MAX_BATCH);
  assert.deepEqual([...exact.bytes.slice(-8, -3)], [1, 0, 0, 0, 3]);
  assert.equal(
    packWaiting([{ kind: 'binary', bytes: new Uint8Array(MAX_BATCH + 1) }, ...items], true).kind,
    'binary',
  );
  for (const bytes of [
    new Uint8Array(),
    new Uint8Array(MAX_BATCH + 1),
    exact.bytes.slice(1),
    exact.bytes.slice(0, -1),
    Uint8Array.of(1, 0, 0, 0, 0),
    Uint8Array.of(3, 0, 0, 0, 1, 10),
    Uint8Array.from(items.flatMap(() => [1, 0, 0, 0, 1, 32])),
  ])
    assert.throws(() => unpackFrames('batch', bytes, true));
});

test('malformed trailing UTF-8 rejects the complete packet', async (t) => {
  const { calls, messages, codes, fallback } = setup(t);
  await fallback();
  calls[1].resolve(packet('batch', Uint8Array.of(1, 0, 0, 0, 1, 65, 1, 0, 0, 0, 1, 255)));
  await tick();
  assert.deepEqual(messages, []);
  assert.deepEqual(codes, [1006]);
});

test('unnegotiated inbound batch is refused', async (t) => {
  const { calls, messages, codes, fallback } = setup(t);
  await fallback(false);
  calls[1].resolve(packet('batch', packWaiting([text('A'), text('B')], true).bytes));
  await tick();
  assert.deepEqual(messages, []);
  assert.deepEqual(codes, [1006]);
});

test('unknown write outcome drops only the transport queue, no resend or late delivery', async (t) => {
  const { calls, messages, codes, socket, actions, fallback } = setup(t);
  await fallback();
  socket.send('edit');
  socket.send('next');
  calls[2].reject(Error('network'));
  await tick();
  calls[1].resolve(packet('text', 'late'));
  await tick();
  assert.deepEqual(actions(), ['enter', 'poll', 'text', 'close']);
  assert.deepEqual(messages, []);
  assert.deepEqual(codes, [1006]);
});

for (const [status, code] of [
  [403, 4003],
  [401, 4003],
  [409, 4008],
  [409, 4009],
])
  test('permission and seat response ' + status + ' / ' + code, async (t) => {
    const { calls, codes, socket, fallback, actions } = setup(t);
    await fallback();
    calls[1].resolve(new Response(null, { status, headers: { 'X-Galpi-Close': String(code) } }));
    await tick();
    socket.send('ignored');
    assert.deepEqual(codes, [code]);
    assert.deepEqual(actions(), ['enter', 'poll', 'close']);
  });

test('cancel racing admission retires a late channel without starting a poll', async (t) => {
  const { socket, native, calls, actions, codes } = setup(t);
  native.end(1006);
  socket.send(enter);
  socket.close();
  assert.equal(calls[0].opts.signal.aborted, true);
  calls[0].resolve(admitted(true));
  await tick();
  assert.deepEqual(actions(), ['enter', 'close']);
  assert.deepEqual(codes, []);
});

test('normal end of sharing retires the poll and preserves actual pending warnings', async (t) => {
  const { calls, actions, messages, fallback } = setup(t);
  await fallback();
  const terminal = JSON.stringify({ type: 'closed', reason: 'ended' });
  calls[1].resolve(
    new Response(terminal, {
      headers: { 'X-Galpi-Live': 'text', 'X-Galpi-Close': '1000' },
    }),
  );
  await tick();
  assert.deepEqual(messages, [terminal]);
  assert.deepEqual(actions(), ['enter', 'poll', 'close']);
  const { statusView } = await import(resolve(build, 'src/live-status.js'));
  const ended = { issue: '공유 종료' };
  assert.equal(statusView(ended).warnUnconfirmed, false);
  for (const key of ['count', 'queued', 'composing', 'staging', 'review', 'resume'])
    assert.equal(statusView({ ...ended, [key]: 1 }).warnUnconfirmed, true);
});

const { readStream } = await import(resolve(build, 'src/live-stream.js'));
function record(kind, payload = '') {
  if (typeof payload === 'string') payload = text(payload).bytes;
  const buf = new Uint8Array(payload.length + 5);
  buf[0] = kind;
  new DataView(buf.buffer).setUint32(1, payload.length);
  buf.set(payload, 5);
  return buf;
}
const streamPacket = (...records) => packet('stream', Buffer.concat(records));
async function negotiated(t) {
  const state = setup(t);
  await state.fallback(true, true);
  const { calls } = state;
  assert.equal(calls[0].opts.headers['X-Galpi-Stream'], '1');
  assert.equal(calls[1].opts.headers['X-Galpi-Stream'], undefined);
  calls[1].resolve(packet('text', 'ready'));
  await tick();
  assert.equal(calls[2].opts.headers['X-Galpi-Stream'], '1');
  return state;
}

test('only the negotiated stream delivers before end, with split UTF-8 and binary records', async (t) => {
  const { calls, messages, codes, actions } = await negotiated(t);
  let input;
  calls[2].resolve(
    packet(
      'stream',
      new ReadableStream({
        start(c) {
          input = c;
        },
      }),
    ),
  );
  const a = record(1, '메모');
  for (const b of a.slice(0, -1)) input.enqueue(Uint8Array.of(b));
  await tick();
  assert.deepEqual(messages, ['ready']);
  input.enqueue(a.slice(-1));
  await tick();
  assert.deepEqual(messages, ['ready', '메모']);
  const group = packWaiting([text('글'), data(1, 255)], true);
  input.enqueue(new Uint8Array([...record(2, Uint8Array.of(4)), ...record(3, group.bytes)]));
  await tick();
  assert.equal(calls.length, 3);
  assert.deepEqual([...new Uint8Array(messages[2])], [4]);
  assert.equal(messages[3], '글');
  assert.deepEqual([...new Uint8Array(messages[4])], [1, 255]);
  input.enqueue(record(0));
  input.close();
  await tick();
  assert.equal(calls[3].seq, '3');
  assert.equal(calls[3].opts.headers['X-Galpi-Stream'], '1');
  calls[3].resolve(streamPacket(record(4, JSON.stringify({ type: 'closed', reason: 'ended' }))));
  await tick();
  assert.equal(JSON.parse(messages.at(-1)).type, 'closed');
  assert.deepEqual(actions(), ['enter', 'poll', 'poll', 'poll', 'close']);
  assert.deepEqual(codes, []);
});

test('a buffering proxy returns to negotiated ordinary poll without a second enter or replay', async (t) => {
  const { calls, messages, actions } = await negotiated(t);
  calls[2].resolve(streamPacket(record(1, 'edit'), record(1, 'peer'), record(0)));
  await tick();
  assert.deepEqual(messages, ['ready', 'edit', 'peer']);
  assert.equal(calls[3].opts.headers['X-Galpi-Stream'], undefined);
  calls[3].resolve(packet('batch', packWaiting([text('A'), text('B')], true).bytes));
  await tick();
  assert.deepEqual(messages, ['ready', 'edit', 'peer', 'A', 'B']);
  assert.deepEqual(actions(), ['enter', 'poll', 'poll', 'poll', 'poll']);
});

test('neither old poll nor a stream-only offer may switch the receive protocol', async (t) => {
  const { calls, codes, messages, fallback } = setup(t);
  await fallback(false, true);
  calls[1].resolve(ok());
  await tick();
  assert.equal(calls[2].opts.headers['X-Galpi-Stream'], undefined);
  calls[2].resolve(streamPacket(record(1, 'bad'), record(0)));
  await tick();
  assert.deepEqual(codes, [1006]);
  assert.deepEqual(messages, []);
});

test('only a complete stream ends a read, with bounded batch and body lengths', async () => {
  const parse = (...chunks) =>
    readStream(streamPacket(...chunks), () => {}, new AbortController().signal);
  const block = new Uint8Array(1024 * 1024);
  await parse(record(2, block), record(0));
  await parse(...Array(64).fill(record(1, 'x')), record(0));
  for (const chunks of [
    [record(1, 'text')],
    [record(0).slice(1)],
    [record(0), record(1, 'after')],
    [record(1, 'a').slice(0, -1)],
    [record(2, block), record(1, 'x'), record(0)],
    [...Array(65).fill(record(1, 'x')), record(0)],
    [record(3, block), record(0)],
    [record(4, '{}')],
    [record(5, '4012')],
    [record(6, 'unsupported'), record(0)],
    [record(1, Uint8Array.of(255)), record(0)],
    [Uint8Array.of(2, 255, 255, 255, 255)],
  ])
    await assert.rejects(parse(...chunks));
});

test('a corrupt second member does not release a partial batch, lost stream never replays its write', async (t) => {
  const { calls, codes, actions, socket, messages } = await negotiated(t);
  socket.send('first');
  socket.send('pending');
  calls[2].resolve(
    streamPacket(record(3, Uint8Array.of(1, 0, 0, 0, 1, 65, 1, 0, 0, 0, 1, 255)), record(0)),
  );
  await tick();
  calls[3].resolve(ok());
  await tick();
  assert.deepEqual(messages, ['ready']);
  assert.deepEqual(codes, [1006]);
  assert.deepEqual(actions(), ['enter', 'poll', 'poll', 'text', 'close']);
});

for (const code of [4003, 4008, 4009])
  test('stream terminal stops writes ' + code, async (t) => {
    const { calls, codes, socket, actions } = await negotiated(t);
    calls[2].resolve(streamPacket(record(5, String(code))));
    await tick();
    socket.send('late');
    assert.deepEqual(codes, [code]);
    assert.deepEqual(actions(), ['enter', 'poll', 'poll', 'close']);
  });

test('cancellation discards later chunks without new requests', async (t) => {
  const { calls, socket, codes, messages, actions } = await negotiated(t);
  let input;
  calls[2].resolve(
    packet(
      'stream',
      new ReadableStream({
        start(c) {
          input = c;
        },
      }),
    ),
  );
  await tick();
  socket.close();
  input.enqueue(record(1, 'ignored'));
  input.close();
  await tick();
  assert.equal(calls[2].opts.signal.aborted, true);
  assert.deepEqual(codes, []);
  assert.deepEqual(messages, ['ready']);
  assert.deepEqual(actions(), ['enter', 'poll', 'poll', 'close']);
});

test('revocation stops an active writer before the proxy finishes its HTTP response', async (t) => {
  const { calls, socket, codes, actions } = await negotiated(t);
  let input;
  calls[2].resolve(
    packet(
      'stream',
      new ReadableStream({
        start(c) {
          input = c;
        },
      }),
    ),
  );
  socket.send('in-flight');
  socket.send('never-sent');
  input.enqueue(record(5, '4003'));
  await tick();
  assert.deepEqual(codes, [4003]);
  assert.equal(calls[3].opts.signal.aborted, true);
  calls[3].resolve(ok());
  input.close();
  await tick();
  assert.deepEqual(actions(), ['enter', 'poll', 'poll', 'text', 'close']);
});
