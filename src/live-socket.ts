import type { Payload } from './live-frames.js';
import { LivePoll } from './live-poll.js';

// Only the editor's live endpoint is eligible. A warm socket may become
// writable, but no HTTP admission is made until the bridge actually enters.
export class LiveSocket {
  readyState = 0;
  onpacket: ((batch: Payload[]) => void) | null = null;
  onmessage: ((e: { data: string | ArrayBuffer }) => void) | null = null;
  onopen: (() => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  private native?: WebSocket;
  private poll?: LivePoll;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private readonly path: string) {
    if (!/^\/(?:r\/[a-f0-9]{36}\/)?live$/.test(path)) throw Error('BAD_PATH');
    const secure = location.protocol === 'https:';
    const eligible =
      secure ||
      (location.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname));
    let ws: WebSocket;
    try {
      ws = new WebSocket((secure ? 'wss://' : 'ws://') + location.host + path);
    } catch (error) {
      if (!eligible || (error instanceof DOMException && error.name === 'SecurityError'))
        throw error;
      queueMicrotask(() => this.fallback());
      return;
    }
    this.native = ws;
    ws.binaryType = 'arraybuffer';
    ws.onmessage = (event) => {
      if (this.native === ws && this.readyState === 1) this.onmessage?.(event);
    };
    ws.onopen = () => {
      if (this.native === ws) this.open();
    };
    ws.onclose = ({ code }) => {
      if (this.native !== ws) return;
      if (eligible && this.readyState === 0 && code === 1006) this.fallback();
      else this.finish(code);
    };
    if (ws.readyState === 1) this.open();
    else if (eligible)
      this.timer = setTimeout(() => {
        // The native socket may have transitioned before its event was delivered.
        if (ws.readyState === 0 && this.native === ws) this.fallback();
      }, 2500);
  }

  private open() {
    if (this.readyState !== 0) return;
    clearTimeout(this.timer);
    this.readyState = 1;
    this.onopen?.();
  }

  private releaseNative() {
    const ws = this.native;
    this.native = undefined;
    if (!ws) return;
    ws.onopen = ws.onclose = ws.onmessage = null;
    if (ws.readyState < 2) ws.close();
  }

  private fallback() {
    if (this.readyState !== 0) return;
    this.releaseNative();
    this.poll = new LivePoll(
      this.path,
      (data) => this.onmessage?.({ data }),
      (code) => this.finish(code),
      (batch) => {
        if (this.onpacket) return this.onpacket(batch);
        for (const data of batch) {
          if (this.readyState !== 1) break;
          this.onmessage?.({ data });
        }
      },
    );
    this.open();
  }

  send(payload: string | Uint8Array<ArrayBuffer>) {
    if (this.readyState !== 1) return;
    if (this.native) this.native.send(payload);
    else this.poll?.send(payload);
  }

  private finish(code: number) {
    if (this.readyState === 3) return;
    this.close();
    this.onclose?.({ code });
  }

  close() {
    this.readyState = 3;
    clearTimeout(this.timer);
    this.releaseNative();
    this.poll?.close();
    this.poll = undefined;
  }
}
