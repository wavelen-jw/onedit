// POST transport only. The room's normal socket admission, per-command checks,
// history flow control and byte reservations remain authoritative.
import { EventEmitter } from 'node:events';
import { createHash, randomBytes } from 'node:crypto';

const headers = {
  'Cache-Control': 'no-store',
  'Content-Type': 'application/octet-stream',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
};
function reply(res, status, extra, bytes) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(status, { ...headers, ...extra });
  res.end(bytes);
}

function closedMessage(ended) {
  return JSON.stringify({ type: 'closed', reason: ended ? 'ended' : 'End of sharing' });
}
function terminal(res, ended) {
  reply(res, 200, { 'X-Galpi-Live': 'text', 'X-Galpi-Close': '1000' }, closedMessage(ended));
}

const streamMs = 900;
const packetKinds = { text: 1, binary: 2, batch: 3 };

// A packet is indivisible. Only an explicit end (0), owner close (4) or
// refusal (5) completes a stream. A lost connection must never look like EOF.
function envelope(kind, bytes) {
  const length = bytes?.byteLength ?? 0;
  const result = Buffer.allocUnsafe(5 + length);
  result[0] = kind;
  result.writeUInt32BE(length, 1);
  if (length) result.set(bytes, 5);
  return result;
}

// A normal owner close can land between two polls. Keep only a one-shot
// control bit and next sequence, never a peer, document, URL or raw key.
function endNotices() {
  const records = new Map();
  const digest = (url, key) => createHash('sha256').update(url).update(key).digest('hex');
  function discard(id) {
    clearTimeout(records.get(id)?.timer);
    records.delete(id);
  }
  return {
    remember(url, key, seq, ended) {
      if (records.size >= 2048) discard(records.keys().next().value);
      const id = digest(url, key);
      const timer = setTimeout(discard, 4000, id);
      timer.unref();
      records.set(id, { seq, ended, timer });
    },
    take(url, key, seq) {
      if (!records.size) return;
      const id = digest(url, key);
      const row = records.get(id);
      if (!row || (seq !== undefined && seq !== String(row.seq))) return;
      discard(id);
      return row;
    },
    clear() {
      for (const id of records.keys()) discard(id);
    },
  };
}

class PollPeer extends EventEmitter {
  readyState = 1;
  bufferedAmount = 0;
  frames = [];
  sent = 0;
  received = 0;
  status = 503;

  constructor(req, res, pollMs, idleMs, codec, notices) {
    super();
    this.codec = codec;
    this.notices = notices;
    this.url = req.url;
    this.batch = req.headers['x-galpi-batch'] === '1';
    this.canStream = this.batch && req.headers['x-galpi-stream'] === '1';
    this.pollMs = pollMs;
    this.enter = res;
    this.key = randomBytes(32).toString('hex');
    this.idle = setTimeout(() => this.terminate(), idleMs);
    this.idle.unref();
    res.once('close', () => {
      if (!res.writableFinished) this.terminate();
    });
  }

  // Invoked only by createSession after the authoritative mailbox admission.
  admitted(check) {
    if (this.readyState !== 1) return;
    this.check = check;
    if (!this.valid()) return;
    this.idle.refresh();
    reply(this.enter, 201, {
      'X-Galpi-Channel': this.key,
      ...(this.batch ? { 'X-Galpi-Batch': '1' } : {}),
      ...(this.canStream ? { 'X-Galpi-Stream': '1' } : {}),
    });
    this.enter = undefined;
  }
  valid() {
    if (this.readyState !== 1) return false;
    if (this.check?.()) return true;
    this.close(4003);
    return false;
  }
  ended(res) {
    reply(res, this.status, this.closeHeaders);
  }
  // A normal end of sharing is the only post-close control message.
  // Discard every queued frame, even when the reader has just re-polled.
  finishSharing(reason) {
    if (this.readyState === 1 && this.check) {
      if (this.stream) this.endStream(4, closedMessage(reason === 'ended'));
      else if (this.reader) terminal(this.reader, reason === 'ended');
      else this.notices.remember(this.url, this.key, this.received + 1, reason === 'ended');
      this.reader = undefined;
    }
    this.close(4003);
  }
  terminate() {
    this.close();
  }
  close(code) {
    if (this.readyState !== 1) return;
    this.readyState = 3;
    if (code === 4008 || code === 4009) {
      this.status = 409;
      this.closeHeaders = { 'X-Galpi-Close': String(code) };
    } else if (code === 1008 || code === 4003) this.status = 403;
    else if (code === 1000) this.status = 204;
    clearTimeout(this.idle);
    clearTimeout(this.wait);
    clearImmediate(this.scheduled);
    if (this.enter) this.ended(this.enter);
    if (this.stream) {
      if (this.status === 403) this.endStream(5, '4003');
      else if (this.status === 409) this.endStream(5, String(code));
      else if (code === 1000) this.endStream(0);
      else this.reader.destroy();
    } else if (this.reader) this.ended(this.reader);
    this.emit('close');
    for (const frame of this.frames.splice(0)) frame.done(true);
    this.bufferedAmount = 0;
  }

  send(data, done) {
    // sendFrame charges global bytes and limits bufferedAmount. Also bound
    // the number of tiny messages a disconnected peer could retain.
    if (this.frames.length >= 2048 || this.readyState !== 1) {
      this.terminate();
      return done(true);
    }
    const text = typeof data === 'string';
    const bytes = text ? Buffer.from(data) : data;
    this.frames.push({ kind: text ? 'text' : 'binary', bytes, done });
    this.bufferedAmount += bytes.byteLength;
    this.schedule();
  }
  schedule() {
    if (!this.reader || this.draining || !this.frames.length || this.scheduled) return;
    // Collect neighbours in the same turn without a batching interval.
    this.scheduled = setImmediate(() => {
      this.scheduled = undefined;
      this.flush();
    });
  }
  poll(res, stream) {
    this.reader = res;
    this.wantsStream = this.canStream && stream;
    this.received++;
    this.idle.refresh();
    res.once('close', () => {
      if (!res.writableFinished) this.terminate();
    });
    this.wait = setTimeout(() => {
      this.reader = undefined;
      if (!this.valid()) return this.ended(res);
      reply(res, 204);
    }, this.pollMs);
    this.schedule();
  }
  startStream(res) {
    const stream = (this.stream = {
      until: performance.now() + streamMs,
      packets: 0,
      bytes: 0,
      pending: 0,
    });
    res.writeHead(200, {
      ...headers,
      'X-Galpi-Live': 'stream',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    });
    this.wait = setTimeout(() => {
      if (this.valid()) this.endStream(0);
    }, streamMs);
    // A full socket can outlive the short stream window. Keep the poll
    // exclusive and its last packet charged through the final HTTP flush.
    const timeout = setTimeout(() => res.destroy(), 15000);
    res.once('close', () => clearTimeout(timeout));
    res.once('finish', () => {
      clearTimeout(timeout);
      if (this.readyState === 1) this.releasePacket(stream);
    });
  }
  endStream(kind, message) {
    const res = this.reader;
    this.reader = this.stream = undefined;
    this.draining = true;
    clearTimeout(this.wait);
    res.end(envelope(kind, message && Buffer.from(message)));
  }
  releasePacket(stream) {
    this.draining = false;
    const sent = this.frames.splice(0, stream.pending);
    stream.pending = 0;
    for (const frame of sent) {
      if (this.readyState === 1) this.bufferedAmount -= frame.bytes.byteLength;
      frame.done(this.readyState !== 1);
    }
    this.schedule();
  }
  streamPacket(res, packet) {
    const stream = this.stream;
    const size = packet.bytes.byteLength;
    // Leave the entire next packet queued when it would cross a boundary.
    if (performance.now() >= stream.until || stream.bytes + size > this.codec.STREAM_BYTES)
      return this.endStream(0);
    stream.bytes += size;
    stream.packets++;
    stream.pending = packet.count;
    this.draining = true;
    // Wait for both write completion and backpressure relief, in either
    // order. A terminal response takes over completion via 'finish'.
    let written = false;
    let drained = false;
    const resume = () => {
      if (written && drained && this.stream === stream && this.readyState === 1) this.releasePacket(stream);
    };
    drained = res.write(envelope(packetKinds[packet.kind], packet.bytes), (error) => {
      if (error) return res.destroy();
      written = true;
      resume();
    });
    if (!drained)
      res.once('drain', () => {
        drained = true;
        resume();
      });
    if (stream.packets === this.codec.STREAM_PACKETS || stream.bytes === this.codec.STREAM_BYTES)
      this.endStream(0);
  }
  flush() {
    const res = this.reader;
    if (!res || !this.valid()) return;
    let packet;
    try {
      packet = this.codec.packWaiting(this.frames, this.batch);
      if (this.stream) return this.streamPacket(res, packet);
      clearTimeout(this.wait);
      if (this.wantsStream && packet.bytes.byteLength <= this.codec.STREAM_BYTES) {
        this.startStream(res);
        return this.streamPacket(res, packet);
      }
    } catch {
      return this.terminate();
    }
    this.reader = undefined;
    const frames = this.frames.splice(0, packet.count);
    this.draining = true;
    const finish = () => {
      res.off('finish', finish);
      res.off('close', finish);
      clearTimeout(timeout);
      this.draining = false;
      if (!res.writableFinished) this.terminate();
      for (const frame of frames) {
        if (this.readyState === 1) this.bufferedAmount -= frame.bytes.byteLength;
        frame.done(!res.writableFinished || this.readyState !== 1);
      }
    };
    res.once('finish', finish);
    res.once('close', finish);
    const timeout = setTimeout(() => res.destroy(), 15000);
    reply(res, 200, { 'X-Galpi-Live': packet.kind }, packet.bytes);
  }
}

// Exactly one in-flight write per peer. A 204 accepts frames for dispatch;
// only the normal room commit can acknowledge an edit. No implicit retries.
async function receive(peer, req, res, kind, length, reserve) {
  const release = reserve(length, 'upload');
  if (!release) {
    reply(res, 503);
    peer.terminate();
    return;
  }
  peer.writing = true;
  const timeout = setTimeout(() => {
    reply(res, 408);
    peer.terminate();
  }, 10000);
  const cancel = () => {
    if (!req.complete) req.destroy();
  };
  peer.once('close', cancel);
  try {
    const data = Buffer.allocUnsafe(length);
    let used = 0;
    for await (const chunk of req) {
      if (used + chunk.length > length) throw Error('LENGTH');
      data.set(chunk, used);
      used += chunk.length;
    }
    if (peer.readyState !== 1 || (kind !== 'enter' && !peer.valid())) return peer.ended(res);
    if (used !== length) throw Error('LENGTH');
    const frames = peer.codec.unpackFrames(kind === 'enter' ? 'text' : kind, data, peer.batch);
    if (kind !== 'enter') peer.sent++;
    for (const frame of frames) {
      const { buffer, byteOffset, byteLength } = frame.bytes;
      peer.emit('message', Buffer.from(buffer, byteOffset, byteLength), frame.kind === 'binary');
      if (peer.readyState !== 1) break;
    }
    if (kind !== 'enter') {
      if (peer.readyState === 1) reply(res, 204);
      else peer.ended(res);
    }
  } catch {
    reply(res, peer.readyState === 1 ? 400 : peer.status);
    peer.terminate();
  } finally {
    peer.off('close', cancel);
    clearTimeout(timeout);
    peer.writing = false;
    release();
  }
}

// Caller enforces the exact same Host, Origin and room route as WS upgrade.
// Keys refer only to live sockets, never to a session stored for later reuse.
export function pollTransport({
  attach,
  maxFrame,
  codec,
  reserve = () => () => {},
  pollMs = 10000,
  idleMs = 30000,
}) {
  const peers = new Map();
  const notices = endNotices();
  return {
    get size() {
      return peers.size;
    },
    close() {
      for (const peer of peers.values()) peer.terminate();
      notices.clear();
    },
    handle(req, res, id) {
      const h = req.headers,
        kind = h['x-galpi-live'];
      const length = Number(h['content-length'] || 0);
      if (h['transfer-encoding'] || !Number.isSafeInteger(length) || length < 0) return reply(res, 413);
      if (kind === 'enter') {
        if (!length || length > 8192) return reply(res, 413);
        const peer = new PollPeer(req, res, pollMs, idleMs, codec, notices);
        peers.set(peer.key, peer);
        peer.once('close', () => peers.delete(peer.key));
        attach(peer, id);
        if (peer.readyState === 1) return receive(peer, req, res, kind, length, reserve);
        return;
      }
      const key = h['x-galpi-channel'];
      const peer = peers.get(key);
      if (!peer && !length && /^[a-f0-9]{64}$/.test(key)) {
        // Cancelling a poll can release the socket before keepalive close.
        if (kind === 'close') {
          notices.take(req.url, key);
          return reply(res, 204);
        }
        if (kind === 'poll' && h['x-galpi-seq']) {
          const notice = notices.take(req.url, key, h['x-galpi-seq']);
          if (notice) return terminal(res, notice.ended);
        }
      }
      if (!peer || !peer.check) return reply(res, 410);
      if (peer.url !== req.url) return reply(res, 403);
      if (kind === 'close') {
        if (length) return reply(res, 400);
        peer.close(1000);
        return reply(res, 204);
      }
      if (!peer.valid()) return peer.ended(res);
      const seq = h['x-galpi-seq'];
      if (kind === 'poll') {
        if (length) return reply(res, 400);
        if (peer.reader || peer.draining || seq !== String(peer.received + 1)) return reply(res, 409);
        return peer.poll(res, h['x-galpi-stream'] === '1');
      }
      if (!['text', 'binary'].includes(kind) && !(kind === 'batch' && peer.batch)) return reply(res, 400);
      if (!length || length > (kind === 'batch' ? codec.MAX_BATCH : maxFrame)) return reply(res, 413);
      if (peer.writing || seq !== String(peer.sent + 1)) return reply(res, 409);
      return receive(peer, req, res, kind, length, reserve);
    },
  };
}
