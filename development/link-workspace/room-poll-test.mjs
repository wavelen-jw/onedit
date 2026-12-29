import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { pollTransport } from './room-poll.mjs';
import { sendFrame } from './room-delivery.mjs';

const codec = await import(
  existsSync(new URL('./runtime.path', import.meta.url))
    ? './runtime/src/live-frames.js'
    : '../../src/live-frames.ts'
);
const room = '/r/' + '5'.repeat(36) + '/live';

// Real HTTP and sendFrame accounting, with the room mailbox replaced by a
// deterministic admission gate. Run in source or in the assembled kit.
async function fixture(t, options = {}) {
  const incoming = [];
  const charges = { upload: 0, frames: 0 };
  let socket,
    allowed = true;
  const reserve = (bytes, kind) => {
    charges[kind] += bytes;
    return () => (charges[kind] -= bytes);
  };
  const posts = pollTransport({
    codec,
    maxFrame: 8 << 20,
    reserve,
    ...options,
    attach(peer) {
      socket = peer;
      peer.reserve = reserve;
      peer.once('message', (data) => {
        if (data.toString() === 'full') return peer.close(4009);
        if (data.toString() !== 'enter') return peer.close(1008);
        peer.admitted(() => allowed);
        peer.on('message', (raw, binary) => incoming.push(binary ? [...raw] : raw.toString()));
      });
    },
  });
  const server = createServer((req, res) => posts.handle(req, res));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    posts.close();
    server.close();
    server.closeAllConnections();
    await once(server, 'close');
    assert.equal(posts.size, 0);
    assert.deepEqual(charges, { upload: 0, frames: 0 });
  });
  let key;
  async function post(
    action,
    seq,
    body,
    { path = room, batch = false, stream = false, raw = false, signal } = {},
  ) {
    const headers = { 'X-Galpi-Live': action };
    if (key) headers['X-Galpi-Channel'] = key;
    if (batch) headers['X-Galpi-Batch'] = '1';
    if (stream) headers['X-Galpi-Stream'] = '1';
    if (seq) headers['X-Galpi-Seq'] = seq;
    const r = await fetch('http://127.0.0.1:' + server.address().port + path, {
      method: 'POST',
      headers,
      body,
      signal,
    });
    if (raw) return r;
    return { status: r.status, headers: r.headers, bytes: Buffer.from(await r.arrayBuffer()) };
  }
  async function enter(batch = true, stream = false) {
    const r = await post('enter', 0, 'enter', { batch, stream });
    assert.equal(r.status, 201);
    key = r.headers.get('X-Galpi-Channel');
    assert.match(key, /^[0-9a-f]{64}$/);
    assert.equal(r.headers.get('X-Galpi-Batch'), batch ? '1' : null);
    assert.equal(r.headers.get('X-Galpi-Stream'), batch && stream ? '1' : null);
  }
  return {
    post,
    enter,
    posts,
    incoming,
    charges,
    get socket() {
      return socket;
    },
    stream(seq = 1) {
      return post('poll', seq, undefined, { stream: true, raw: true });
    },
    revoke() {
      allowed = false;
    },
    finishSharing() {
      socket.finishSharing('End of sharing');
    },
    park() {
      socket.close(4008);
    },
    send(data, next) {
      sendFrame(socket, data, 'commit', next);
    },
    async waiting() {
      for (let i = 0; !socket.reader && i < 200; i++) await delay(5);
      assert.ok(socket.reader);
      return socket.reader;
    },
  };
}

test('only admission issues a key, and the room path, session and independent sequences are checked', async (t) => {
  const f = await fixture(t, { pollMs: 40 });
  const denied = await f.post('enter', 0, 'denied');
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('X-Galpi-Channel'), null);
  assert.equal(f.posts.size, 0);
  await f.enter(false);
  assert.equal((await f.post('poll', 1, undefined, { path: '/live' })).status, 403);
  assert.equal((await f.post('batch', 1, 'unnegotiated', { batch: true })).status, 400);
  assert.equal((await f.post('text', 2, 'jump')).status, 409);
  assert.equal((await f.post('text', 1, '첫')).status, 204);
  assert.equal((await f.post('text', 1, 'repeated')).status, 409);
  assert.deepEqual(f.incoming, ['첫']);
  f.send('첫');
  f.send('둘');
  assert.equal((await f.post('poll', 1)).bytes.toString(), '첫');
  assert.equal((await f.post('poll', 2)).bytes.toString(), '둘');
  assert.equal((await f.post('poll', 3)).status, 204);
  assert.equal((await f.post('poll', 3)).status, 409);
  f.send('not delivered');
  f.revoke();
  assert.equal((await f.post('poll', 4)).status, 403);
  assert.equal((await f.post('poll', 5)).status, 410);
  assert.equal(f.charges.frames, 0);
});

test('negotiated text and binary in both directions, large singles, exactly one sequence per request', async (t) => {
  const f = await fixture(t);
  await f.enter();
  const sample = Buffer.from('0100000003eab080020000000200ff', 'hex');
  assert.equal((await f.post('batch', 1, sample)).status, 204);
  assert.equal((await f.post('text', 2, '다음')).status, 204);
  assert.deepEqual(f.incoming, ['가', [0, 255], '다음']);
  const first = f.post('poll', 1);
  await f.waiting();
  assert.equal((await f.post('poll', 2)).status, 409);
  f.send('가');
  f.send(Buffer.from([0, 255]));
  const r = await first;
  assert.equal(r.headers.get('X-Galpi-Live'), 'batch');
  assert.deepEqual(r.bytes, sample);
  const long = Buffer.alloc(codec.MAX_BATCH + 1, 120);
  f.send(long);
  f.send('last');
  const second = await f.post('poll', 2);
  assert.equal(second.headers.get('X-Galpi-Live'), 'binary');
  assert.deepEqual(second.bytes, long);
  assert.equal((await f.post('poll', 3)).bytes.toString(), 'last');
  assert.equal((await f.post('batch', 3, long)).status, 413);
  assert.equal((await f.post('text', 3, long)).status, 204);
  assert.equal(f.incoming[3].length, long.byteLength);
});

test('malformed envelopes and invalid UTF-8 dispatch no prefix and reclaim their channels', async (t) => {
  const f = await fixture(t);
  const frame = Buffer.from('010000000141', 'hex');
  for (const bad of [
    Buffer.concat([frame, Buffer.from('0200000002ff', 'hex')]),
    Buffer.concat([frame, Buffer.from('0100000001ff', 'hex')]),
    Buffer.concat(Array(33).fill(frame)),
  ]) {
    await f.enter();
    assert.equal((await f.post('batch', 1, bad)).status, 400);
    assert.deepEqual(f.incoming, []);
    assert.equal(f.posts.size, 0);
  }
});

test('close, revocation, idle and a cancelled poll release waiters and retained frames', async (t) => {
  const f = await fixture(t, { idleMs: 300 });
  await f.enter();
  const waiting = f.post('poll', 1);
  await f.waiting();
  assert.equal((await f.post('close')).status, 204);
  assert.equal((await waiting).status, 204);
  assert.equal((await f.post('close')).status, 204);
  await f.enter();
  const controller = new AbortController();
  const read = f.post('poll', 1, undefined, { signal: controller.signal });
  await f.waiting();
  controller.abort();
  await assert.rejects(read, { name: 'AbortError' });
  for (let i = 0; f.posts.size && i < 100; i++) await delay(5);
  assert.equal(f.posts.size, 0);
  assert.equal((await f.post('close')).status, 204);
  await f.enter();
  f.send('idle');
  await delay(350);
  assert.equal(f.posts.size, 0);
  assert.equal(f.charges.frames, 0);
  await f.enter();
  const pending = f.post('poll', 1);
  await f.waiting();
  f.send('must not be delivered');
  f.revoke();
  assert.equal((await pending).status, 403);
  assert.equal(f.charges.frames, 0);
});

test('capacity and idle closure report distinct codes without exposing a channel or queued frames', async (t) => {
  const f = await fixture(t);
  const full = await f.post('enter', 0, 'full');
  assert.equal(full.status, 409);
  assert.equal(full.headers.get('X-Galpi-Close'), '4009');
  assert.equal(full.headers.get('X-Galpi-Channel'), null);
  await f.enter();
  const pending = f.post('poll', 1);
  await f.waiting();
  f.park();
  const idle = await pending;
  assert.equal(idle.status, 409);
  assert.equal(idle.headers.get('X-Galpi-Close'), '4008');
  assert.equal(f.posts.size, 0);
});

test('normal owner close returns only a terminal control message to a waiting reader', async (t) => {
  const f = await fixture(t);
  await f.enter();
  const pending = f.post('poll', 1);
  await f.waiting();
  f.send('held frame');
  f.finishSharing();
  const r = await pending;
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('X-Galpi-Live'), 'text');
  assert.equal(r.headers.get('X-Galpi-Close'), '1000');
  assert.deepEqual(JSON.parse(r.bytes), { type: 'closed', reason: 'End of sharing' });
  assert.equal(f.charges.frames, 0);
  assert.equal(f.posts.size, 0);
  assert.equal((await f.post('close')).status, 204);
  assert.equal((await f.post('poll', 2)).status, 410);
});

test('owner close between polls is bound to the exact next read, once only, and forgotten on close', async (t) => {
  const f = await fixture(t);
  await f.enter();
  f.send('first');
  assert.equal((await f.post('poll', 1)).bytes.toString(), 'first');
  f.send('discard me');
  f.finishSharing();
  assert.equal(f.posts.size, 0);
  assert.equal(f.charges.frames, 0);
  assert.equal((await f.post('text', 1, 'late')).status, 410);
  assert.equal((await f.post('poll', 2, undefined, { path: '/live' })).status, 410);
  assert.equal((await f.post('poll', 1)).status, 410);
  assert.equal((await f.post('poll', 3)).status, 410);
  const end = await f.post('poll', 2);
  assert.equal(end.status, 200);
  assert.equal(end.headers.get('X-Galpi-Close'), '1000');
  assert.deepEqual(JSON.parse(end.bytes), { type: 'closed', reason: 'End of sharing' });
  assert.equal((await f.post('poll', 2)).status, 410);
  await f.enter();
  f.finishSharing();
  assert.equal((await f.post('close')).status, 204);
  assert.equal((await f.post('poll', 1)).status, 410);
  await f.enter();
  f.finishSharing();
  f.posts.close();
  assert.equal((await f.post('poll', 1)).status, 410);
});

// Independent wire assertions. A normal HTTP finish alone is not a marker.
async function packets(response) {
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('X-Galpi-Live'), 'stream');
  const bytes = Buffer.from(await response.arrayBuffer());
  const data = [];
  for (let pos = 0; pos < bytes.length; ) {
    const kind = bytes[pos];
    const size = bytes.readUInt32BE(pos + 1);
    pos += 5;
    assert.ok(pos + size <= bytes.length);
    const body = bytes.subarray(pos, pos + size);
    pos += size;
    if (kind === 0 || kind === 4 || kind === 5) {
      assert.equal(pos, bytes.length);
      if (!kind) assert.equal(size, 0);
      return { data, end: [kind, body.toString()] };
    }
    assert.ok(kind >= 1 && kind <= 3 && size);
    data.push([kind, body]);
  }
  assert.fail('missing terminal envelope');
}

test('stream requires batch, stream admission and a separate request on this poll', async (t) => {
  const f = await fixture(t, { pollMs: 60 });
  for (const [batch, stream] of [
    [true, false],
    [false, true],
    [true, true],
  ]) {
    await f.enter(batch, stream);
    f.send('single');
    const plain = await f.post('poll', 1, undefined, { stream: !(batch && stream) });
    assert.equal(plain.headers.get('X-Galpi-Live'), 'text');
    assert.equal(plain.bytes.toString(), 'single');
    const idle = f.stream(2);
    assert.equal((await f.waiting()).headersSent, false);
    assert.equal((await idle).status, 204);
    const revoked = f.stream(3);
    await f.waiting();
    f.socket.close(4003);
    assert.equal((await revoked).status, 403);
  }
});

test('one poll delivers new text, binary and batch packets before the 900 ms end marker', async (t) => {
  const f = await fixture(t);
  await f.enter(true, true);
  const waiting = f.stream();
  await f.waiting();
  f.send('가');
  const r = await waiting;
  assert.equal(r.headers.get('Content-Type'), 'application/octet-stream');
  assert.equal(r.headers.get('Cache-Control'), 'no-store, no-transform');
  assert.equal(r.headers.get('X-Accel-Buffering'), 'no');
  assert.equal(r.headers.get('X-Galpi-Live'), 'stream');
  assert.equal((await f.post('poll', 2)).status, 409);
  assert.equal((await f.post('text', 1, 'upload')).status, 204);
  assert.deepEqual(f.incoming, ['upload']);
  // Read each packet before producing the next, independent of HTTP chunking.
  const reader = r.body.getReader();
  async function expectHex(hex) {
    const chunks = [];
    let size = 0;
    while (size < hex.length / 2) {
      const { done, value } = await reader.read();
      assert.equal(done, false);
      chunks.push(value);
      size += value.byteLength;
    }
    assert.equal(Buffer.concat(chunks).toString('hex'), hex);
  }
  await expectHex('0100000003eab080');
  f.send(Buffer.from([0, 255]));
  await expectHex('020000000200ff');
  f.send('가');
  f.send(Buffer.from([0, 255]));
  await expectHex('030000000f0100000003eab080020000000200ff');
  assert.equal(f.charges.frames, 0);
  await expectHex('0000000000');
  assert.equal((await reader.read()).done, true);
  f.send('next');
  assert.equal((await f.post('poll', 2)).bytes.toString(), 'next');
});

test('stream discards queued data on owner close, parking, capacity and loss of permission', async (t) => {
  const f = await fixture(t);
  for (const [close, end] of [
    [f.finishSharing, [4, '{"type":"closed","reason":"End of sharing"}']],
    [f.park, [5, '4008']],
    [() => f.socket.close(4009), [5, '4009']],
    [f.revoke, [5, '4003']],
  ]) {
    await f.enter(true, true);
    f.send('first');
    const r = await f.stream();
    f.send('discard me');
    close();
    assert.deepEqual(await packets(r), { data: [[1, Buffer.from('first')]], end });
    assert.equal(f.charges.frames, 0);
    assert.equal(f.posts.size, 0);
    assert.equal((await f.stream(2)).status, 410);
  }
});

test('a stream stops before crossing 1 MiB and sends an oversized first packet as a regular single', async (t) => {
  const f = await fixture(t);
  await f.enter(true, true);
  const limit = 1 << 20;
  const first = Buffer.alloc(limit - 1, 1);
  const second = Buffer.alloc(limit / 2 + 1, 2);
  const third = Buffer.alloc(limit - second.length, 3);
  f.send(first);
  f.send(second);
  const a = await packets(await f.stream());
  assert.deepEqual(a, { data: [[2, first]], end: [0, ''] });
  assert.equal(f.charges.frames, second.length);
  f.send(third);
  const b = await packets(await f.stream(2));
  assert.deepEqual(b, {
    data: [
      [2, second],
      [2, third],
    ],
    end: [0, ''],
  });
  assert.equal(f.charges.frames, 0);
  const large = Buffer.alloc(limit + 1, 4);
  f.send(large);
  f.send('after');
  const c = await f.stream(3);
  assert.equal(c.headers.get('X-Galpi-Live'), 'binary');
  assert.deepEqual(Buffer.from(await c.arrayBuffer()), large);
  assert.equal((await f.post('poll', 4)).bytes.toString(), 'after');
});

test('64 packets per stream, preserving the callback-driven history frontier for the next poll', async (t) => {
  const f = await fixture(t);
  await f.enter(true, true);
  let n = 0;
  function more() {
    if (n < 65) f.send(String(++n), more);
  }
  more();
  const { data, end } = await packets(await f.stream());
  assert.equal(data.length, 64);
  assert.deepEqual(end, [0, '']);
  data.forEach(([kind, bytes], i) => {
    assert.equal(kind, 1);
    assert.equal(bytes.toString(), String(i + 1));
  });
  assert.equal(f.charges.frames, 2);
  assert.equal((await f.post('poll', 2)).bytes.toString(), '65');
  assert.equal(f.charges.frames, 0);
});

// Intercept just the first write on a real HTTP response. A slow socket's
// callback and 'drain' can arrive separately, or after the response closed.
async function blocked(f) {
  await f.enter(true, true);
  const pending = f.stream();
  const res = await f.waiting();
  const write = res.write;
  let done;
  res.write = (bytes, cb) => {
    done = cb;
    res.write = write;
    res.write(bytes);
    return false;
  };
  f.send('A');
  const response = await pending;
  return { response, done, drain: () => res.emit('drain') };
}

test('a blocked write keeps the byte reservation and exclusive poll until callback and drain', async (t) => {
  const f = await fixture(t);
  const { response, done, drain } = await blocked(f);
  const delivered = new Promise((resolve) => f.send('B', resolve));
  done();
  assert.equal((await f.post('poll', 2)).status, 409);
  assert.equal(f.charges.frames, 2);
  assert.equal(f.socket.bufferedAmount, 2);
  drain();
  await delivered;
  assert.equal(f.charges.frames, 0);
  f.park();
  assert.deepEqual(await packets(response), {
    data: [
      [1, Buffer.from('A')],
      [1, Buffer.from('B')],
    ],
    end: [5, '4008'],
  });
});

test('cancelling a blocked stream releases outstanding bytes once even with late callbacks', async (t) => {
  const f = await fixture(t);
  const { response, done, drain } = await blocked(f);
  f.send('B');
  drain();
  assert.equal(f.charges.frames, 2);
  await response.body.cancel();
  for (let i = 0; f.posts.size && i < 100; i++) await delay(5);
  assert.equal(f.posts.size, 0);
  done();
  assert.equal(f.charges.frames, 0);
  assert.equal(f.socket.bufferedAmount, 0);
});

test('when the timer ends a blocked stream only the written packet advances', async (t) => {
  const f = await fixture(t);
  const { response, done, drain } = await blocked(f);
  f.send('B');
  assert.deepEqual(await packets(response), { data: [[1, Buffer.from('A')]], end: [0, ''] });
  assert.equal(f.charges.frames, 1);
  const next = f.stream(2);
  done();
  drain();
  const r = await next;
  f.finishSharing();
  assert.deepEqual((await packets(r)).data, [[1, Buffer.from('B')]]);
  assert.equal(f.charges.frames, 0);
});

test('a socket write failure drops the peer and releases both blocked and queued bytes', async (t) => {
  const f = await fixture(t);
  const { response, done } = await blocked(f);
  f.send('B');
  done(Error('EPIPE'));
  await assert.rejects(response.arrayBuffer(), TypeError);
  assert.equal(f.posts.size, 0);
  assert.equal(f.charges.frames, 0);
});

test('failure after headers aborts the HTTP body instead of acknowledging an incomplete stream', async (t) => {
  const f = await fixture(t);
  await f.enter(true, true);
  f.send('ok');
  const r = await f.stream();
  f.send(''); // A queued invalid frame makes packWaiting reject the next packet.
  f.send('after');
  await assert.rejects(r.arrayBuffer(), TypeError);
  assert.equal(f.posts.size, 0);
  assert.equal(f.charges.frames, 0);
});
