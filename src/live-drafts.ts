import { clientSubmission, must, type Action, type Model } from './live-model.js';
export type Review = {
  target: string;
  original: string;
  mine: string;
  current: string;
  proposed?: string;
  manual: string;
  at: number;
  start?: number;
  scope: Action;
  submitting?: string;
  stale?: boolean;
  reason: string;
};
export type Draft = { before: string; after: string; start?: number; textHistory?: true };
// A pending typing chain stores its source once. Each verified splice
// references the immutable operation text, not another paragraph copy.
class DraftStep implements Draft {
  constructor(
    public source: string | Draft,
    readonly start: number,
    readonly lo: number,
    readonly hi: number,
    readonly text: string,
  ) {}
  get before(): string {
    return typeof this.source === 'string' ? this.source : this.source.after;
  }
  get after(): string {
    const b = this.before;
    return b.slice(0, this.lo) + this.text + b.slice(this.hi);
  }
}
export function smallDraft(op: Action, d: Draft, prev?: Draft): Draft {
  if (op.type !== 'write' || op.members || d.start === undefined) return d;
  const chars = Array.from(d.before);
  const lo = chars.slice(0, d.start).join('').length,
    hi = lo + chars.slice(d.start, d.start + op.cut.length).join('').length;
  if (d.before.slice(0, lo) + op.text + d.before.slice(hi) !== d.after) return d;
  return new DraftStep(prev ?? d.before, d.start, lo, hi, op.text);
}
export function packDrafts(ops: Action[], drafts: Record<string, Draft>) {
  const seen = new Map<string, Draft>();
  return Object.fromEntries(
    ops.map((op) => {
      const d = drafts[op.id],
        prev = seen.get(op.target);
      seen.set(op.target, d);
      if (!(d instanceof DraftStep)) return [op.id, d];
      if (d.source !== prev && typeof d.source !== 'string') d.source = d.before;
      return [
        op.id,
        { splice: [d.start, d.lo, d.hi], base: typeof d.source === 'string' ? d.source : undefined },
      ];
    }),
  );
}
export function unpackDrafts(r: PendingBackup) {
  // Track lengths without reconstructing every previous version of a long paragraph.
  const last = new Map<string, { draft: Draft; length: number }>();
  for (const op of r.pending) {
    const d = r.drafts[op.id] as Draft & { splice?: number[]; base?: string };
    if (d?.splice !== undefined) {
      if (
        !Array.isArray(d.splice) ||
        d.splice.length !== 3 ||
        (d.base !== undefined && typeof d.base !== 'string')
      )
        throw Error('DRAFT');
      const [start, lo, hi] = d.splice,
        prev = last.get(op.target);
      const base = d.base ?? prev?.draft,
        length = d.base?.length ?? prev?.length;
      if (
        op.type !== 'write' ||
        op.members ||
        base === undefined ||
        length === undefined ||
        ![start, lo, hi].every((x) => Number.isSafeInteger(x) && x >= 0) ||
        start > lo ||
        hi < lo ||
        hi > length ||
        typeof op.text !== 'string'
      )
        throw Error('DRAFT');
      const draft = new DraftStep(base, start, lo, hi, op.text);
      r.drafts[op.id] = draft;
      last.set(op.target, { draft, length: length - (hi - lo) + op.text.length });
    } else {
      if (!d || typeof d.before !== 'string' || typeof d.after !== 'string') throw Error('DRAFT');
      last.set(op.target, { draft: d, length: d.after.length });
    }
  }
}
export type BackupText = { time: number; kind: string; after: string };
export type PendingBackup = {
  v: number;
  room: string;
  file: string;
  actor: string;
  edition: number;
  seq: number;
  serial: number;
  pending: Action[];
  drafts: Record<string, Draft>;
  review?: Review;
  unsent?: BackupText[];
};

function latestTextDrafts(pending: Action[], drafts: Record<string, Draft>) {
  const latest = new Map<string, Draft>();
  for (const op of pending) {
    const draft = drafts[op.id];
    // Structural history carries an empty placeholder, not replacement text.
    // Before textHistory existed the two endpoints distinguished text Undo.
    if (!draft) continue;
    if (
      op.type === 'write' ||
      ((op.type === 'undo' || op.type === 'redo') && (draft.textHistory || draft.before !== draft.after))
    )
      latest.set(op.target, draft);
  }
  return latest;
}

// Status rendering needs a count only. Avoid expanding chained offline edits.
export function draftCount(pending: Action[], drafts: Record<string, Draft>, review?: Review) {
  const latest = latestTextDrafts(pending, drafts);
  return latest.size + (review && !latest.has(review.target) ? 1 : 0);
}

export function draftText(pending: Action[], drafts: Record<string, Draft>, review?: Review) {
  const latest = latestTextDrafts(pending, drafts);
  const texts = new Map(Array.from(latest, ([t, d]) => [t, d.after] as const));
  if (review) texts.set(review.target, review.manual);
  return Array.from(texts, ([target, after]) => ({
    time: Date.now(),
    kind: target.startsWith('c') ? '표 셀' : '본문 문단',
    after,
  }));
}

type RecoveryScope = {
  actor: string;
  room: string;
  file: string;
  edition: number;
  head: number;
  fields: object;
  embedded: boolean;
  checkpoint?: boolean;
};

// Both storage backends bind drafts to their original author and document.
// Standalone can salvage a previous edition as text only. Embedded drafts
// require an exact edition too. In a checkpoint room only, old atom IDs
// cannot be replayed. Convert them to a text-only offer before returning.
export function readBackup(serialized: string, scope: RecoveryScope): PendingBackup {
  const r: PendingBackup = JSON.parse(serialized);
  const natural = (v: number) => Number.isSafeInteger(v) && v >= 0;
  const edition = r?.edition ?? 0;
  const salvage = scope.embedded && scope.checkpoint && typeof r?.edition === 'number' && natural(r.edition) && edition < scope.edition;
  must(
    r?.v === 1 &&
      r.room === scope.room &&
      r.actor === scope.actor &&
      r.file === scope.file &&
      natural(edition) &&
      (!scope.embedded || r.edition === scope.edition || salvage) &&
      natural(r.seq) &&
      (edition !== scope.edition || r.seq <= scope.head) &&
      natural(r.serial) &&
      Array.isArray(r.pending) &&
      r.pending.length <= 128 &&
      r.drafts &&
      typeof r.drafts === 'object' &&
      !Array.isArray(r.drafts),
    'RECOVERY_MISMATCH',
  );
  const ids = new Set<string>();
  for (const op of r.pending) {
    must(
      clientSubmission(op, scope.actor) &&
        !ids.has(op.id) &&
        Number(op.id.split('.')[1]) <= r.serial &&
        typeof op.target === 'string' &&
        (Object.hasOwn(scope.fields, op.target) || (salvage && /^[cb]\d+(?:_p?\d+)*$/.test(op.target)) ||
          ['@memo', '@drawing', '@carrier', '@body'].includes(op.target) ||
          /^[cb]~[A-J][0-9]*\.[0-9]+(?:#[0-9]+)?~[cb]?\d+(?:_\d+)*$/.test(op.target)),
      'RECOVERY_MISMATCH',
    );
    ids.add(op.id);
  }
  unpackDrafts(r);
  if (salvage) {
    const unsent = [...r.unsent ?? [], ...draftText(r.pending, r.drafts, r.review)];
    // Never erase an opaque non-text draft just because no text can be extracted.
    must(unsent.length > 0, 'RECOVERY_MISMATCH');
    return {...r, pending: [], drafts: {}, review: undefined, unsent};
  }
  return r;
}

// Permission loss only allows the current author's still-visible input.
export function ownPendingText(model:Model, pending:readonly Action[], actor:string, fragment:string){
    // draft.after contains the entire document paragraph. Only take visible
    // atoms created by this author's pending writes, never a whole undo group.
    const targets=new Map<string,Set<string>>();
    for(const op of pending){
      if(op.type!=='write'||op.actor!==actor||op.hostReceipt)continue;
      const ids=targets.get(op.target)??new Set<string>();
      ids.add(op.id);targets.set(op.target,ids);
    }
    const copies:BackupText[]=[];
    for(const [target,ids] of targets){
      if(!model.fields.has(target))continue;
      let after='';
      for(const atom of model.visible(target)){
        if(ids.has(atom.id.split(':',1)[0]))after+=atom.value;
        else if(after){copies.push({time:Date.now(),kind:'내 미확정 입력',after});after=''}
      }
      if(after)copies.push({time:Date.now(),kind:'내 미확정 입력',after});
    }
    if(fragment)copies.push({time:Date.now(),kind:'조합 중',after:fragment});
    return copies;
}
