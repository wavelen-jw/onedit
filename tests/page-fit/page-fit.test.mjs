import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { harness } from './vm-harness.mjs';

const fitPage = 'uniform-line-spacing',
  reportMode = 'public-report-v1';
const text = (count) =>
  [
    '## 주간 업무보고',
    ...Array.from({ length: count }, (_, i) => '○ **항목 ' + (i + 1) + '** 작성된 내용을 보존합니다.'),
  ].join('\n\n');
const json = (v) => JSON.parse(JSON.stringify(v));
const canonical = (x) =>
  Array.isArray(x)
    ? '[' + x.map(canonical).join(',') + ']'
    : x && typeof x === 'object'
      ? '{' +
        Object.keys(x)
          .sort()
          .map((k) => JSON.stringify(k) + ':' + canonical(x[k]))
          .join(',') +
        '}'
      : JSON.stringify(x);
const sha = (x) => createHash('sha256').update(x).digest('hex');
const props = (a, pi) => JSON.parse(a.doc.getParaPropertiesAt(0, pi));
const spacing = (a) => Array.from({ length: a.doc.getParagraphCount(0) }, (_, pi) => props(a, pi).lineSpacing);
const geometry = (a) =>
  Array.from({ length: a.pageCount }, (_, i) => sha(a.doc.renderPageSvg(i) + a.doc.getPageRenderTree(i, true)));
function preserve(a) {
  const s = json(a.semantic());
  for (const { properties: p } of s.body) {
    delete p.lineSpacing;
    delete p.lineSpacingUnits;
  }
  return sha(JSON.stringify([s, a.doc.getPageDef(0), a.doc.getColumnDef(0), a.doc.getControls()]));
}
async function session(t, authorize) {
  const h = await harness(authorize, { targets: true, release: true });
  t.after(() => h.close());
  const before = await h.state(),
    binding = before.binding;
  const destination = {
    documentId: crypto.randomUUID(),
    workingCopyId: crypto.randomUUID(),
    hostVersion: 'v1',
  };
  const prepare = (markdown, opts = { fitPage }) =>
    h.client.request(
      'prepareDocument',
      { markdown, destination, reportMode, replaceDirty: false, ...opts },
      { binding }
    );
  const commit = (d, patch = {}) =>
    h.client.request(
      'commitPreparedDocument',
      {
        candidateId: d.candidateId,
        approval: {
          subjectId: d.candidateId,
          digest: d.previewDigest,
          kind: 'create',
          sessionId: h.client.sessionId,
          binding,
          expiresAt: d.expiresAt,
          proof: 'unit-test-only',
          ...patch,
        },
      },
      { binding, operationId: crypto.randomUUID() }
    );
  const save = async () =>
    h.client.request('exportDocument', { format: 'hwpx' }, { binding: (await h.state()).binding });
  const { previewPageFit } = await h.load('/editor/src/page-fit.js');
  return { h, before, destination, binding, prepare, commit, save, previewPageFit };
}
test('One-page fitting is an explicit public-report option, no new scopes or operations', async (t) => {
  const { h, prepare, destination, binding, before } = await session(t);
  const cap = await h.client.request('getCapabilities', {});
  assert.equal(cap.methods.length, 23);
  assert(cap.notes.includes('fit-one-page-v1'));
  for (const input of [
    { markdown: text(3), fitPage },
    { spec: { blocks: [] }, fitPage },
    { markdown: text(1), reportMode, fitPage: 'shrink' },
  ]) {
    await assert.rejects(h.client.request('prepareDocument', { ...input, destination }, { binding }), {
      code: 'INVALID_REQUEST',
    });
  }
  const legacy = await prepare(text(4), {});
  const result = await prepare(text(4));
  assert(!Object.hasOwn(legacy.layout, 'pageFit'));
  assert.deepEqual(json(result.layout.pageFit), {
    status: 'unchanged',
    reason: null,
    adjusted: false,
    originalPages: 1,
    resultPages: 1,
    originalPercent: 160,
    resultPercent: 160,
    minPercent: 130,
  });
  assert.deepEqual(result.blocks, legacy.blocks);
  assert.deepEqual(result.layout.blockLines, legacy.layout.blockLines);
  assert.equal(result.bytesHash, legacy.bytesHash);
  assert.deepEqual(await h.state(), before);
});
test('Fitted preview, digest, consent, independent saved copy and real next-percent boundary agree', async (t) => {
  const { h, prepare, commit, binding, save, before } = await session(t);
  const raw = await prepare(text(20), {}),
    d = await prepare(text(20));
  assert.equal(raw.layout.pageCount, 2);
  const { pageFit: f, blockLines } = d.layout;
  assert.equal(f.status, 'fitted');
  assert.equal(f.adjusted, true);
  assert.equal(f.originalPages, 2);
  assert.equal(f.resultPages, 1);
  assert.equal(d.layout.pageCount, 1);
  assert.equal(d.layout.overflow, false);
  assert(f.resultPercent >= f.minPercent && f.resultPercent < f.originalPercent);
  assert.deepEqual(raw.blocks, d.blocks);
  assert.equal(blockLines.length, d.blocks.length);
  assert(
    blockLines.every((l, i) => l.index === i && l.firstPage === 1 && l.lastPage === 1 && l.lineCount === 1)
  );
  assert.equal(
    d.previewDigest,
    sha(
      canonical([d.candidateId, binding, d.bytesHash, d.destination, false, d.expiresAt, d.layout, d.warnings])
    )
  );
  await assert.rejects(commit(d, { digest: raw.previewDigest }), { code: 'INVALID_APPROVAL' });
  await assert.rejects(commit(d, { expiresAt: 1 }), { code: 'INVALID_APPROVAL' });
  assert.deepEqual(await h.state(), before);
  await commit(d);
  const saved = await save();
  assert.equal(saved.sha256, sha(Buffer.from(saved.bytes)));
  const cold = await harness();
  t.after(() => cold.close());
  await cold.open(Buffer.from(saved.bytes));
  assert.equal(cold.a.pageCount, 1);
  assert.deepEqual(geometry(cold.a), geometry(h.a));
  assert.deepEqual(json(cold.a.semantic()), json(h.a.semantic()));
  assert(spacing(cold.a).every((n) => n === f.resultPercent));
  assert.equal(spacing(cold.a).length, d.blocks.length);
  const control = await session(t);
  await control.commit(await control.prepare(text(20), {}));
  assert.equal(preserve(control.h.a), preserve(cold.a));
  const a = control.h.a;
  a.call('beginBatch');
  try {
    for (let i = 0; i < d.blocks.length; i++)
      a.call(
        'applyParaFormat',
        0,
        i,
        JSON.stringify({ lineSpacing: f.resultPercent + 1, lineSpacingType: 'Percent' })
      );
  } finally {
    a.call('endBatch');
  }
  assert.equal(a.pageCount, 2);
});
test('Minimum and unsupported structures retain the complete unadjusted prepared bytes and layout', async (t) => {
  for (const [body, reason] of [
    [text(25), 'MINIMUM_REACHED'],
    [text(21) + '\n\n| 구분 | 값 |\n| --- | --- |\n| **항목** | 유지 |', 'COMPLEX_STRUCTURE'],
  ]) {
    const { prepare, h, before } = await session(t);
    const raw = await prepare(body, {}),
      d = await prepare(body);
    assert.equal(d.layout.pageFit.reason, reason);
    assert.equal(d.layout.pageFit.adjusted, false);
    assert.equal(d.layout.pageFit.originalPages, d.layout.pageFit.resultPages);
    assert.equal(d.layout.pageFit.resultPages, d.layout.pageCount);
    assert.equal(d.layout.pageFit.originalPercent, d.layout.pageFit.resultPercent);
    assert.equal(raw.bytesHash, d.bytesHash);
    assert.deepEqual(raw.blocks, d.blocks);
    assert.deepEqual(raw.layout.blockLines, d.layout.blockLines);
    assert.deepEqual(await h.state(), before);
  }
});
test('Superseding a fit invalidates the old handle, prior approval and stale binding', async (t) => {
  const { prepare, commit, h, before } = await session(t);
  let d = await prepare(text(20));
  for (let count = 1; count <= 4; count++) {
    const previous = d;
    d = await prepare(text(count), { fitPage, supersedesPreparedId: previous.candidateId });
    await assert.rejects(commit(previous), { code: 'PREVIEW_EXPIRED' });
    await assert.rejects(commit(d, { digest: previous.previewDigest }), { code: 'INVALID_APPROVAL' });
  }
  assert.deepEqual(await h.state(), before);
  h.editor.execute({ type: 'insert', text: '작업 중' });
  await assert.rejects(commit(d), { code: 'STALE_DOCUMENT' });
  assert((await h.state()).dirty);
});
test('Existing copy refuses mixed percent, fixed spacing and manual breaks with no write', async (t) => {
  const { prepare, commit, previewPageFit, h } = await session(t);
  await commit(await prepare(text(20), {}));
  const a = h.a;
  const { toCoreParagraph } = await h.load('/editor/src/formatting.js');
  for (const [patch, reason] of [
    [{ lineSpacing: 145 }, 'MIXED_SPACING'],
    [toCoreParagraph({ lineSpacingType: 'Fixed', lineSpacing: 30 }), 'NON_PERCENT'],
    [null, 'EXPLICIT_BREAK'],
  ]) {
    const id = a.doc.saveSnapshot();
    try {
      if (patch) a.call('applyParaFormat', 0, 3, JSON.stringify(patch));
      else a.doc.markExplicitPageBreak(0, 2);
      assert(a.pageCount > 1);
      const before = geometry(a),
        semantic = sha(JSON.stringify(a.semantic())),
        state = await h.state();
      const fit = await previewPageFit(a);
      assert.equal(fit.report.reason, reason);
      assert.equal(fit.apply, undefined);
      assert.deepEqual(geometry(a), before);
      assert.equal(semantic, sha(JSON.stringify(a.semantic())));
      assert.deepEqual(await h.state(), state);
    } finally {
      a.call('restoreSnapshot', id);
      a.doc.discardSnapshot(id);
    }
  }
});
test('Existing working copy fit belongs to one version, changes one history entry and roundtrips', async (t) => {
  const { prepare, commit, previewPageFit, h } = await session(t);
  await commit(await prepare(text(20), {}));
  const a = h.a;
  a.doc.setShowParagraphMarks(true);
  const orig = geometry(a),
    semantic = preserve(a),
    state = await h.state();
  const check = await previewPageFit(a);
  assert.equal(check.report.status, 'fitted');
  assert.deepEqual(await h.state(), state);
  assert.deepEqual(geometry(a), orig);
  check.apply(h.editor);
  const adjusted = geometry(a);
  assert.equal(a.pageCount, 1);
  assert.equal(preserve(a), semantic);
  assert.throws(() => check.apply(h.editor));
  const travel = async (method) => h.client.request(method, {}, { binding: (await h.state()).binding });
  await travel('undo');
  assert.deepEqual(geometry(a), orig);
  assert(spacing(a).every((n) => n === 160));
  assert.throws(() => check.apply(h.editor));
  await travel('redo');
  assert.deepEqual(geometry(a), adjusted);
  assert.equal(preserve(a), semantic);
});
test('No write on failed reopen proof, stale revision or post-approval mismatch', async (t) => {
  const { prepare, commit, previewPageFit, h } = await session(t);
  await commit(await prepare(text(20), {}));
  const a = h.a,
    original = geometry(a),
    before = await h.state(),
    semantics = preserve(a);
  // Simulate a single bad cold SVG. The working model and the native save
  // checks stay real. The independent layout proof must veto the entire fit.
  const open = a.openVerificationSibling.bind(a);
  a.openVerificationSibling = (bytes) => {
    const copy = open(bytes),
      coldOpen = copy.openVerificationSibling.bind(copy);
    copy.openVerificationSibling = (serialized) => {
      const cold = coldOpen(serialized);
      const svg = cold.doc.renderPageSvg.bind(cold.doc);
      cold.doc.renderPageSvg = (i) => svg(i) + '<!-- changed projection -->';
      return cold;
    };
    return copy;
  };
  const bad = await previewPageFit(a);
  assert.equal(bad.report.reason, 'REOPEN_MISMATCH');
  assert.equal(bad.report.adjusted, false);
  assert.equal(bad.report.resultPages, 2);
  assert.equal(bad.apply, undefined);
  assert.equal(bad.bytes, undefined);
  assert.deepEqual(before, await h.state());
  assert.deepEqual(original, geometry(a));
  a.openVerificationSibling = open;
  const good = await previewPageFit(a);
  // Fault at live verification, after all individual paragraph writes.
  const svg = a.doc.renderPageSvg.bind(a.doc);
  a.doc.renderPageSvg = (i) => svg(i) + '<!-- changed projection -->';
  assert.throws(() => good.apply(h.editor));
  a.doc.renderPageSvg = svg;
  assert.deepEqual(original, geometry(a));
  assert.equal(preserve(a), semantics);
  assert(spacing(a).every((v) => v === 160));
  assert.deepEqual(before, await h.state());
  h.editor.execute({ type: 'insert', text: '새 문단 내용' });
  const changed = geometry(a);
  assert.throws(() => good.apply(h.editor));
  assert.deepEqual(geometry(a), changed);
});
test('Keep checked open and existing approval authority for one-page requests', async (t) => {
  const { prepare, commit, h, before } = await session(t, (r) => r.method !== 'commitPreparedDocument');
  const d = await prepare(text(20));
  assert(d.layout.pageFit.adjusted);
  await assert.rejects(commit(d), { code: 'INVALID_APPROVAL' });
  assert.deepEqual(await h.state(), before);
});
test('Explicit break in a concatenation does not lend its line position to following unanchored HWPX paragraphs', async (t) => {
  const make = async (markdown) => {
    const { prepare, commit, save } = await session(t);
    await commit(await prepare(markdown, {}));
    return (await save()).bytes;
  };
  const sheets = [await make(text(20)), await make(text(20).replace('○ **항목 20', '  - **항목 20'))];
  const { h, previewPageFit } = await session(t);
  const open = (bytes) => h.runtime.checkedExternalSibling(h.a.doc, new Uint8Array(bytes), 'hwpx');
  const pages = (doc) =>
    Array.from({ length: doc.pageCount() }, (_, i) => [sha(doc.getPageText(i)), sha(doc.renderPageSvg(i))]);
  for (const [first, second] of [sheets, sheets.slice().reverse()]) {
    const dest = open(first),
      src = open(second);
    try {
      const expected = [...pages(dest), ...pages(src)];
      assert.equal(expected.length, 4);
      const start = dest.getParagraphCount(0),
        count = src.getParagraphCount(0);
      src.splitParagraph(0, 0, 0);
      dest.importParagraphBlock(
        src,
        JSON.stringify({
          request: {
            sourceSection: 0,
            sourceStart: 1,
            sourceEnd: count + 1,
            targetSection: 0,
            insertBefore: start,
            count: 1,
          },
        })
      );
      dest.markExplicitPageBreak(0, start);
      assert.deepEqual(pages(dest), expected);
      const saved = dest.exportHwpx(),
        cold = open(saved);
      try {
        assert.deepEqual(pages(cold), expected);
      } finally {
        cold.free();
      }
      const merged = h.a.openVerificationSibling(saved);
      try {
        const noFit = await previewPageFit(merged);
        assert.equal(noFit.report.reason, 'EXPLICIT_BREAK');
        assert.equal(noFit.apply, undefined);
        assert.deepEqual(pages(merged.doc), expected);
      } finally {
        merged.doc.free();
      }
    } finally {
      dest.free();
      src.free();
    }
  }
});
