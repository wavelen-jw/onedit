import { LiveSocket } from './live-socket.js';
import { channel, memberPath } from './live-connection.js';
import { pendingUpgrade } from './live-host.js';
import { HistoryInbox, type Rejection } from './live-replay.js';
import { unpackBinary } from './command-payload.js';
import type { Keys } from './live-flow.js';
import type { Entry, Seed } from './live-model.js';
import type { Peer } from './live-presence.js';

type History = {
  room: string;
  edition: number;
  historyHead: number;
  head: number;
  serial: number;
  logFrom?: number;
  log: Entry[];
};
type Invitation = { invite: string; generation: number; expires: number };
export type RoomReady = History & {
  type: 'ready';
  probe?: boolean;
  actor: string;
  fileSha: string;
  ownerAttachment?: boolean;
  keys: Keys;
  seed: Seed;
  privateDraft?: string;
  idleV1?: boolean;
  serverNow: number;
  recoveryBase?: boolean;
  sourceSha?: string;
  undoFrom?: number;
  sealed?: boolean;
  expires: number;
  generation: number;
  invite?: string;
};
export type RoomMessage =
  | RoomReady
  | (History & { type: 'restored'; from: number; restoredAt?: number })
  | { type: 'idleWarning' | 'sealed' }
  | { type: 'historyPart'; edition: number; from: number; entries: Entry[] }
  | { type: 'closed'; reason: string }
  | { type: 'online'; actors: string[]; names?: Record<string, string>; away?: string[] }
  | ({ type: 'renewed' } & Invitation)
  | { type: 'commit'; entry: Entry; edition: number; pressure?: 1 | 2 }
  | { type: 'blur'; actor: string }
  | ({ type: 'cursor' } & Peer)
  | ({ type: 'reject' } & Rejection);

type Incoming = RoomMessage | { type: 'awake'; nonce: number };

// Look ahead only within an already validated HTTP packet. Never look
// across a cursor, document change, command or a discontinuity in the log.
function adjacentText(message: Incoming, next?: Incoming) {
  return (
    message.type === 'commit' &&
    next?.type === 'commit' &&
    message.edition === next.edition &&
    message.entry.seq + 1 === next.entry.seq &&
    message.entry.action.type === 'write' &&
    next.entry.action.type === 'write' &&
    !message.entry.action.members &&
    !next.entry.action.members
  );
}

type ConnectionEvents = {
  starting(): void;
  authenticate(retry: boolean): { last: number; edition: number } | undefined;
  message(message: RoomMessage, current: () => boolean, moreText: boolean): Promise<void>;
  disconnected(code: number): void;
  failure(error: unknown): void;
};

// A history buffer, authentication frontier and delivery queue live for exactly
// one socket. The bridge alone owns the document, admission policy and outbox.
export class LiveTransport {
  private socket?: LiveSocket;
  private warming?: LiveSocket;
  private upgrade?: ReturnType<typeof pendingUpgrade>;
  private retryTimer?: number;
  private attempts = 0;
  private probeSupported = false;
  private probeNonce = 0;
  private probeSince = 0;
  private nextProbe = 0;
  private joiningSince = 0;

  constructor(private readonly events: ConnectionEvents) {}
  get attached() {
    return !!this.socket;
  }
  get writable() {
    return this.socket?.readyState === 1;
  }
  get joining() {
    return !!this.joiningSince;
  }
  lagging(now: number) {
    return !!this.probeSince && now - this.probeSince >= 1500;
  }
  private create() {
    return new LiveSocket(channel('/live'));
  }
  // Transport-only overlap. No ticket is read or sent before authenticate.
  preconnect(cancel: () => void) {
    if (memberPath && !this.attached && !this.upgrade && !this.warming)
      this.upgrade = pendingUpgrade(memberPath, () => this.create(), cancel);
  }
  cancelUpgrade() {
    this.upgrade?.close();
    this.upgrade = undefined;
  }
  warm() {
    if (this.attached || this.upgrade || this.warming) return;
    try {
      const warm = (this.warming = this.create());
      warm.onclose = ({ code }) => {
        if (warm !== this.warming) return;
        this.warming = undefined;
        if (code === 4003 || code === 1008) this.events.disconnected(code);
      };
    } catch {
      /* connect retries normally */
    }
  }
  cancelRetry() {
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
  }
  retry(admitted: boolean, start: () => void) {
    if (this.attached || this.retryTimer !== undefined || !navigator.onLine) return;
    if (!admitted && this.attempts >= 3) return;
    const delay = Math.min(8000, 500 * 2 ** Math.min(this.attempts++, 5)) + Math.random() * 200;
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = undefined;
      start();
    }, delay);
  }
  private detach() {
    const socket = this.socket;
    this.socket = undefined;
    this.probeSince = this.joiningSince = 0;
    if (socket) socket.onpacket = socket.onmessage = socket.onopen = socket.onclose = null;
    return socket;
  }
  close() {
    this.cancelUpgrade();
    this.warming?.close();
    this.warming = undefined;
    this.cancelRetry();
    this.detach()?.close();
  }
  interrupt(code = 1006) {
    const socket = this.detach();
    if (!socket) return;
    try {
      this.events.disconnected(code);
    } finally {
      socket.close();
    }
  }
  send(payload: string | Uint8Array<ArrayBuffer>) {
    if (this.socket?.readyState === 1) this.socket.send(payload);
  }
  pauseProbe() {
    this.probeSince = 0;
  }
  resumeProbe() {
    this.nextProbe = 0;
  }
  watch(active: boolean, probe: (nonce: number) => void) {
    const now = Date.now();
    if (this.joiningSince && now - this.joiningSince > 20000) return 'admission-timeout';
    if (!active || !this.probeSupported) return;
    if (this.probeSince) {
      if (now - this.probeSince > 6000) return 'probe-timeout';
    } else if (now >= this.nextProbe) {
      this.probeSince = now;
      probe(++this.probeNonce);
    }
  }
  connect() {
    if (this.attached) return;
    this.cancelRetry();
    const warm = this.upgrade?.take(memberPath) ?? this.warming;
    this.upgrade = undefined;
    this.warming = undefined;
    const socket = (this.socket = warm && warm.readyState <= 1 ? warm : this.create());
    this.joiningSince = Date.now();
    const current = () => socket === this.socket;
    const inbox = new HistoryInbox();
    let frontier = { last: 0, edition: 0 };
    const fail = (e: unknown) => {
      if (current()) this.events.failure(e);
    };
    const authenticate = () => {
      if (!current()) return;
      try {
        const sent = this.events.authenticate(this.attempts > 0);
        if (sent) frontier = sent;
      } catch (e) {
        fail(e);
      }
    };
    const decode = (data: string | ArrayBuffer): Incoming =>
      data instanceof ArrayBuffer ? unpackBinary(new Uint8Array(data), 'commit') : JSON.parse(data);
    const receive = (msg: Incoming, moreText = false) => {
      if (!current()) return;
      if (msg.type === 'awake') {
        if (this.probeSince && this.probeNonce === msg.nonce) {
          this.probeSince = 0;
          this.nextProbe = Date.now() + 15000;
        }
        return;
      }
      if (msg.type === 'historyPart') {
        inbox.append(msg);
        this.pauseProbe();
        this.joiningSince = Date.now();
      } else if (msg.type === 'ready' || msg.type === 'restored') {
        const from = msg.type === 'ready' && msg.edition === frontier.edition ? frontier.last : 0;
        msg.log = inbox.finish(msg, from);
        this.joiningSince = 0;
        if (msg.type === 'ready') {
          this.probeSupported = msg.probe === true;
          this.probeSince = this.attempts = 0;
          this.nextProbe = Date.now() + 15000;
        }
      }
      return this.events.message(msg, current, moreText);
    };
    // Preserve message order across asynchronous first-draft restoration.
    let order = Promise.resolve();
    socket.onmessage = (e) => {
      order = order.then(() => (current() ? receive(decode(e.data)) : undefined)).catch(fail);
    };
    socket.onpacket = (packet) => {
      order = order
        .then(async () => {
          if (!current()) return;
          const messages = packet.map(decode);
          for (let i = 0; i < messages.length && current(); i++) {
            await receive(messages[i], adjacentText(messages[i], messages[i + 1]));
          }
        })
        .catch(fail);
    };
    socket.onclose = (e) => {
      if (!current()) return;
      this.detach();
      this.events.disconnected(e.code);
    };
    this.events.starting();
    if (!current()) return;
    if (socket.readyState === 1) authenticate();
    else socket.onopen = authenticate;
  }
}
