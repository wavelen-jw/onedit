import type {Action, Write} from './live-model.js';

// Hints are transient and per connection. They never become part of an
// operation, the history, a saved document or a recovery receipt.
const intervals = [100, 200, 300];
const cursors = [350, 500, 750];
const holdMs = 2000;
const overlapMs = 450;
export function regularWrite(op: Action): op is Write {
  return op.type === 'write' && !op.cut.length && !op.members && !op.inputAt &&
    !op.paste && !op.hostReceipt && op.reviewAt === undefined &&
    !!op.text && op.text.length <= 24 && !/[\r\n]/u.test(op.text);
}

// Only a small batch of ordinary inserts from other authors can wait for
// the currently staged key. Its baseline must not change mid-composition.
export function peerInserts(entries: readonly {action: Action}[], self: string) {
  return entries.length <= 32 && entries.every(({action})=>action.actor!==self && regularWrite(action));
}

type Sent = Pick<Write, 'group'|'target'> & {format: string | undefined; at: number};

export class LiveCadence {
  private level = 0;
  private expires = 0;
  private lastActor = '';
  private lastAt = -Infinity;
  private overlapUntil = 0;
  private lastAckAt = -Infinity;
  private rtt = 0;
  private last?: Sent;
  private timer?: ReturnType<typeof setTimeout>;
  private queued = '';
  private due = 0;
  private opened = 0;

  pendingMs() {
    return this.timer === undefined ? 0 : Math.max(0,Math.ceil(this.due - performance.now()));
  }

  constructor(private readonly send: () => void) {}

  // A signal is scoped to the room's own committed edits. Unknown, absent
  // and old peers never get to dictate a timer length.
  observe(actor: string, pressure: unknown, ackMs?: number) {
    const now = performance.now();
    this.level = pressure === 2 ? 2 : pressure === 1 ? 1 : 0;
    this.expires = now + holdMs;
    if (this.lastActor !== actor && now - this.lastAt < overlapMs)
      this.overlapUntil = now + 2 * overlapMs;
    this.lastAt = now;
    this.lastActor = actor;
    if (ackMs !== undefined && Number.isFinite(ackMs)) {
      this.lastAckAt = now;
      this.rtt = Math.max(0,ackMs);
    }
  }

  private tier(now: number) {
    if (now < this.expires && this.level === 2) return 2;
    return (now < this.expires && this.level === 1) || now < this.overlapUntil ? 1 : 0;
  }

  cursorMs() { return cursors[this.tier(performance.now())]; }

  // Do not stack a full receive window on top of a slow confirmed send.
  // The last paint, not the arrival of the newest edit, sets the deadline.
  paintMs() {
    const now = performance.now();
    const level = this.tier(now);
    const interval = intervals[level];
    const recent = now - this.lastAckAt < holdMs ? this.rtt : 0;
    return Math.max(0,Math.min(interval, 900 - interval - Math.ceil(recent)));
  }

  sent(op?: Write) {
    this.cancel();
    this.last = op && {group:op.group,target:op.target,format:JSON.stringify(op.format),at:performance.now()};
  }

  // Only the sole unsent continuation may wait. A new group starts
  // immediately. Extending its tail never restarts the timer.
  defer(op: Write) {
    const last = this.last;
    if (!last || !regularWrite(op) || last.group !== op.group || last.target !== op.target ||
        last.format !== JSON.stringify(op.format) || [...op.text].length >= 12) return false;
    const now = performance.now();
    if (this.timer !== undefined) {
      if (this.queued !== op.id || now >= this.due) return false;
      // Avoid a late send followed immediately by a key waiting for its
      // ACK. When another key at the observed pace would miss this
      // deadline, finish the group now. Never move the deadline later.
      const gaps = [...op.text].length - 1;
      return !gaps || (now - this.opened) / gaps < this.due - now;
    }
    const interval = intervals[this.tier(now)];
    const elapsed = now - last.at;
    if (elapsed >= interval) return false;
    // A lone writer uses the previous send. When writers compete, start
    // one fixed window at the first unsent key, independent of ACK jitter.
    const remaining = interval === intervals[0] ? interval - elapsed : interval;
    this.opened = now;
    this.due = now + remaining;
    this.queued = op.id;
    this.timer = setTimeout(() => this.flush(), Math.ceil(remaining));
    return true;
  }

  flush() {
    if (this.timer === undefined) return;
    this.cancel();
    this.send();
  }

  cancel() {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    this.queued = '';
    this.last = undefined;
  }

  reset() {
    this.cancel();
    this.lastActor = '';
    this.lastAt = this.lastAckAt = -Infinity;
    this.expires = this.overlapUntil = 0;
  }
}
