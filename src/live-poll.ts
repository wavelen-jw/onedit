import {
  MAX_BATCH,
  MAX_SINGLE,
  packWaiting,
  decodePacket,
  type Payload,
  type Frame,
} from './live-frames.js';

import { closedMessage, readStream } from './live-stream.js';

const encoder = new TextEncoder();
const STREAM = 'X-Galpi-Stream';
const BATCH = 'X-Galpi-Batch';
const CHANNEL = 'X-Galpi-Channel';
const ACTION = 'X-Galpi-Live';
const options = {
  method: 'POST',
  mode: 'same-origin',
  credentials: 'same-origin',
  redirect: 'error',
  cache: 'no-store',
} as const;

// Bound the decoded body too, including responses without Content-Length.
async function receive(response: Response, limit: number) {
  if (!response.body || Number(response.headers.get('content-length')) > limit)
    throw Error('FRAME_SIZE');
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if ((size += value.length) > limit) throw Error('FRAME_SIZE');
    parts.push(value);
  }
  if (parts.length === 1) return parts[0];
  const bytes = new Uint8Array(size);
  let pos = 0;
  for (const part of parts) {
    bytes.set(part, pos);
    pos += part.length;
  }
  return bytes;
}

// One read and one write may be in flight independently. These queues belong
// to this connection only. The bridge is the sole owner of recovery and ACKs.
export class LivePoll {
  private readonly stop = new AbortController();
  private channel = '';
  private batch = false;
  private stream = false;
  private entering = false;
  private sending = false;
  private queue: Frame[] = [];
  private queued = 0;
  private written = 0;
  private read = 0;

  constructor(
    private readonly path: string,
    private readonly message: (data: string | ArrayBuffer) => void,
    private readonly fail: (code: number) => void,
    private readonly packet: (messages: Payload[]) => void,
  ) {}

  private get closed() {
    return this.stop.signal.aborted;
  }

  private headers(action: string, seq?: number) {
    const headers: Record<string, string> = {
      [ACTION]: action,
      'Content-Type': 'application/octet-stream',
    };
    if (action === 'enter') headers[BATCH] = '1';
    else headers[CHANNEL] = this.channel;
    if (action === 'enter' || (action === 'poll' && this.stream && seq !== 1))
      headers[STREAM] = '1';
    if (seq !== undefined) headers['X-Galpi-Seq'] = String(seq);
    return headers;
  }

  private async request(action: string, body?: Uint8Array, seq?: number) {
    const response = await fetch(this.path, {
      ...options,
      headers: this.headers(action, seq),
      body: body as BodyInit | undefined,
      signal: AbortSignal.any([this.stop.signal, AbortSignal.timeout(20000)]),
    });
    if (response.status === 401 || response.status === 403) {
      this.fail(4003);
      throw Error('DENIED');
    }
    const reason = response.headers.get('X-Galpi-Close');
    if (response.status === 409 && (reason === '4008' || reason === '4009')) {
      this.fail(Number(reason));
      throw Error('IDLE_OR_FULL');
    }
    return response;
  }

  private async start(bytes: Uint8Array) {
    const response = await this.request('enter', bytes);
    const channel = response.headers.get(CHANNEL);
    if (response.status !== 201 || !channel || !/^[a-f0-9]{64}$/.test(channel))
      throw Error('INVALID_CHANNEL');
    this.channel = channel;
    if (this.closed) return this.release();
    this.batch = response.headers.get(BATCH) === '1';
    this.stream = this.batch && response.headers.get(STREAM) === '1';
    this.flush();
    while (!this.closed) {
      const reply = await this.request('poll', undefined, ++this.read);
      if (this.closed) break;
      if (reply.status === 204) continue;
      if (reply.status !== 200) throw Error('POLL_FAILED');
      const kind = reply.headers.get(ACTION);
      if (kind === 'stream') {
        if (!this.stream || this.read === 1) throw Error('UNEXPECTED_STREAM');
        const result = await readStream(reply, this.deliver, this.stop.signal);
        if (this.closed) return;
        if ('code' in result) return this.fail(result.code);
        if ('closed' in result) return this.terminal(result.closed);
        if (result.buffered) this.stream = false;
        continue;
      }
      const bytes = await receive(reply, kind === 'batch' ? MAX_BATCH : MAX_SINGLE);
      const messages = decodePacket(kind, bytes, this.batch);
      // A final control message ends the channel. Never start another poll
      // while this message waits behind an asynchronous history restore.
      if (reply.headers.get('X-Galpi-Close') === '1000') {
        if (kind !== 'text' || bytes.length > 1024) throw Error('INVALID_CLOSE');
        return this.terminal(closedMessage(messages[0]));
      }
      this.deliver(messages);
    }
  }

  private terminal(value: string) {
    this.close();
    this.message(value);
  }

  private readonly deliver = (messages: Payload[]) => {
    if (this.closed) return;
    if (messages.length === 1) this.message(messages[0]);
    else this.packet(messages);
  };

  send(payload: string | Uint8Array<ArrayBuffer>) {
    if (this.closed) return;
    const text = typeof payload === 'string';
    const bytes = text ? encoder.encode(payload) : payload.slice();
    if (!this.entering) {
      if (!text || bytes.length > 8192 || JSON.parse(payload).type !== 'enter')
        return this.fail(1008);
      this.entering = true;
      void this.start(bytes).catch(() => {
        if (!this.closed) this.fail(1006);
      });
      return;
    }
    if (!bytes.length || this.queue.length >= 1024 || this.queued + bytes.length > MAX_SINGLE)
      return this.fail(1009);
    this.queued += bytes.length;
    this.queue.push({ kind: text ? 'text' : 'binary', bytes });
    this.flush();
  }

  private flush() {
    if (!this.channel || !this.queue.length || this.sending || this.closed) return;
    this.sending = true;
    // Send immediately, without a batching timer. Only drain frames that
    // accumulated while the previous request was already in flight.
    void this.write().catch(() => {
      if (!this.closed) this.fail(1006);
    });
  }

  private async write() {
    while (this.queue.length && !this.closed) {
      const packet = packWaiting(this.queue, this.batch);
      const response = await this.request(packet.kind, packet.bytes, ++this.written);
      if (this.closed) return;
      if (response.status !== 204) throw Error('SEND_FAILED');
      for (const frame of this.queue.splice(0, packet.count)) this.queued -= frame.bytes.length;
    }
    this.sending = false;
  }

  private release() {
    if (!this.channel) return;
    void fetch(this.path, {
      ...options,
      headers: this.headers('close'),
      keepalive: true,
    }).catch(() => {});
    this.channel = '';
  }

  close() {
    if (this.closed) return;
    this.stop.abort();
    this.queue.length = this.queued = 0;
    this.release();
  }
}
