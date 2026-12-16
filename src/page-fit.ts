import type { RhwpAdapter } from './adapter.js';
import type { PageFit } from './ai-host-v1/wire.js';
import { captureDocumentVersion } from './document-version.js';
import type { Interaction } from './interaction.js';
import { lineSpacingBounds } from './line-spacing.js';
import { assertMarkdownSafety } from './markdown-compose.js';
import { finishResponsiveWork, yieldToBrowser } from './responsive-work.js';
import { withSelectionRollback } from './selection-rollback.js';

// Automatic fitting has its own readability policy. Manual input is unchanged.
export const pageFitMinimum = 130;
type Refusal = Exclude<PageFit['reason'], null>;
type Candidate = { bytes: Uint8Array; percent: number; geometry: string; contents: string };
export type PageFitPreview = {
  report: PageFit;
  bytes?: Uint8Array;
  apply?: (editor: Interaction) => void;
};

function inspect(a: RhwpAdapter) {
  const d = a.doc,
    sections = d.getSectionCount();
  const controls = a.readModel('getControls');
  const plain =
    sections === 1 &&
    a.call('getColumnDef', 0).columnCount === 1 &&
    controls.every((c) => c.list === 0 && c.para === 0 && (c.ctrlId === 'secd' || c.ctrlId === 'cold'));
  let percent: number | undefined,
    mixed = false,
    fixed = false,
    explicit = false;
  for (let sec = 0; sec < sections; sec++) {
    const count = d.getParagraphCount(sec);
    for (let pi = 0; pi < count; pi++) {
      const p = a.call('getParaPropertiesAt', sec, pi);
      const n = p.lineSpacing;
      if (
        p.lineSpacingType !== 'Percent' ||
        typeof n !== 'number' ||
        !Number.isInteger(n) ||
        n < lineSpacingBounds.min ||
        n > lineSpacingBounds.max
      )
        fixed = true;
      else if (percent === undefined) percent = n;
      else if (percent !== n) mixed = true;
      if (p.pageBreakBefore || d.hasExplicitPageBreak(sec, pi) || d.hasExplicitColumnBreak(sec, pi))
        explicit = true;
    }
  }
  const reason: Refusal | null = explicit
    ? 'EXPLICIT_BREAK'
    : !plain
      ? 'COMPLEX_STRUCTURE'
      : fixed || percent === undefined
        ? 'NON_PERCENT'
        : mixed
          ? 'MIXED_SPACING'
          : null;
  return { percent: plain && !fixed && !mixed ? (percent ?? null) : null, reason };
}

// Match the editor's semantic save check. Only the percent value may change.
// Keep the type, all other paragraph properties, run styles, controls and paper.
function contents(a: RhwpAdapter) {
  const semantic = a.semantic();
  if (!('body' in semantic) || !semantic.body) throw Error('문서의 편집 가능한 본문을 확인할 수 없습니다.');
  const body = semantic.body.map((p) => {
    const { lineSpacing, lineSpacingUnits, ...properties } = p.properties;
    return { ...p, properties };
  });
  return JSON.stringify([
    { ...semantic, body },
    a.doc.getPageDef(0),
    a.doc.getColumnDef(0),
    a.doc.getControls(),
  ]);
}

// Screen-only marks change SVG clip widths and glyphs. Compare and paint
// detached copies with the current editor's display settings, never mutate it.
export function openPageFitCopy(source: RhwpAdapter, bytes: Uint8Array) {
  const copy = source.openVerificationSibling(bytes);
  try {
    copy.doc.setShowParagraphMarks(source.doc.getShowParagraphMarks());
    copy.doc.setShowControlCodes(source.doc.getShowControlCodes());
    copy.doc.setShowTransparentBorders(source.doc.getShowTransparentBorders());
    return copy;
  } catch (error) {
    copy.doc.free();
    throw error;
  }
}

function geometry(a: RhwpAdapter) {
  if (a.pageCount !== 1) throw Error('한 쪽 조판을 유지할 수 없습니다.');
  assertMarkdownSafety(a);
  return JSON.stringify([a.doc.getPageRenderTree(0, true), a.doc.getPageTextLayout(0), a.doc.renderPageSvg(0)]);
}

function* uniform(a: RhwpAdapter, percent: number) {
  const count = a.doc.getParagraphCount(0);
  const props = JSON.stringify({ lineSpacingType: 'Percent', lineSpacing: percent });
  a.call('beginBatch');
  try {
    for (let pi = 0; pi < count; pi++) {
      a.call('applyParaFormat', 0, pi, props);
      yield;
    }
  } finally {
    a.call('endBatch');
  }
  a.completeLocalBodyFlow();
}

function verify(a: RhwpAdapter, expected: Candidate) {
  const { percent, reason } = inspect(a);
  if (
    reason ||
    percent !== expected.percent ||
    contents(a) !== expected.contents ||
    geometry(a) !== expected.geometry
  )
    throw Error('미리보기와 조판 또는 문서 내용이 달라 원본을 유지했습니다.');
}

// A failing roundtrip vetoes the proposal. Never use a smaller percent to hide
// serialization drift. Each trial starts from the same unchanged HWPX snapshot.
async function trial(
  source: RhwpAdapter,
  bytes: Uint8Array,
  percent: number,
  original: () => string,
  current: () => void,
  checkMinimum = false
): Promise<Candidate | Refusal | 'POSSIBLE' | null> {
  const probe = openPageFitCopy(source, bytes);
  try {
    const work = uniform(probe, percent);
    try {
      await finishResponsiveWork(work, () => {
        current();
        return true;
      });
    } finally {
      work.return();
    }
    current();
    if (probe.pageCount !== 1) return null;
    if (checkMinimum) return 'POSSIBLE';
    let layout: string;
    try {
      layout = geometry(probe);
    } catch {
      return 'LAYOUT_UNSAFE';
    }
    const stable = original();
    if (contents(probe) !== stable) return 'PRESERVATION_FAILED';
    try {
      const candidate = { bytes: probe.exportChecked().bytes, percent, geometry: layout, contents: stable };
      const cold = openPageFitCopy(probe, candidate.bytes);
      try {
        verify(cold, candidate);
      } finally {
        cold.doc.free();
      }
      return candidate;
    } catch {
      return 'REOPEN_MISMATCH';
    }
  } finally {
    probe.doc.free();
  }
}

function applyReviewed(editor: Interaction, candidate: Candidate, current: () => void) {
  current();
  const a = editor.adapter;
  for (let pi = 0; pi < a.doc.getParagraphCount(0); pi++)
    a.assertEditable({ kind: 'body', sec: 0, para: pi, offset: 0 });
  withSelectionRollback(editor, ({ selection }) => {
    editor.retarget(
      editor.history.atomic('fit-one-page', selection, () => {
        // Live history owns a single synchronous transaction, including validation.
        for (const _ of uniform(a, candidate.percent)) {
          /* no yield to the UI */
        }
        verify(a, candidate);
        const reopened = openPageFitCopy(a, a.exportChecked().bytes);
        try {
          verify(reopened, candidate);
        } finally {
          reopened.doc.free();
        }
        return selection;
      })
    );
  });
}

export async function previewPageFit(
  source: RhwpAdapter,
  options: {
    bytes?: Uint8Array;
    checkpoint?: () => void;
  } = {}
): Promise<PageFitPreview> {
  const version = captureDocumentVersion(source);
  const current = () => {
    options.checkpoint?.();
    if (!version.current() || source.transientEdit || source.viewerOnlyReason)
      throw Error('문서가 바뀌었습니다. 한 쪽 맞춤을 다시 실행하세요.');
  };
  current();
  source.completeLocalBodyFlow();
  const originalPages = source.pageCount;
  const { percent: originalPercent, reason } = inspect(source);
  function result(status: PageFit['status'], why: PageFit['reason'], candidate?: Candidate): PageFitPreview {
    current();
    const report: PageFit = {
      status,
      reason: why,
      adjusted: !!candidate,
      originalPages,
      originalPercent,
      resultPages: candidate ? 1 : originalPages,
      resultPercent: candidate?.percent ?? originalPercent,
      minPercent: pageFitMinimum,
    };
    if (!candidate) return { report };
    return {
      report,
      bytes: candidate.bytes,
      apply(editor) {
        if (editor.adapter !== source) throw Error('다른 문서에 적용할 수 없습니다.');
        applyReviewed(editor, candidate, current);
      },
    };
  }
  if (originalPages === 1) {
    try {
      assertMarkdownSafety(source);
    } catch {
      return result('unsupported', 'LAYOUT_UNSAFE');
    }
    return result('unchanged', null);
  }
  if (reason || originalPercent === null) return result('unsupported', reason ?? 'NON_PERCENT');
  if (originalPercent <= pageFitMinimum) return result('unfit', 'MINIMUM_REACHED');
  let bytes: Uint8Array;
  try {
    bytes = options.bytes ?? source.exportChecked().bytes;
  } catch {
    return result('unstable', 'REOPEN_MISMATCH');
  }
  let stable: string | undefined;
  const original = () => (stable ??= contents(source));
  // The stated policy keeps the original if even the minimum spans several
  // pages. This also bounds work for long documents. Do not validate or
  // publish the minimum as the winner without checking larger values.
  if (originalPercent > pageFitMinimum + 1) {
    try {
      if ((await trial(source, bytes, pageFitMinimum, original, current, true)) === null)
        return result('unfit', 'MINIMUM_REACHED');
    } catch {
      return result('unstable', 'PRESERVATION_FAILED');
    }
  }
  let unsafe = false,
    until = performance.now() + 24;
  // Use real native layout for every larger percent. A page count estimate
  // or a binary search cannot certify the largest safe, stable result.
  for (let percent = originalPercent - 1; percent >= pageFitMinimum; percent--) {
    if (performance.now() >= until) {
      await yieldToBrowser();
      until = performance.now() + 24;
    }
    current();
    let outcome;
    try {
      outcome = await trial(source, bytes, percent, original, current);
    } catch {
      return result('unstable', 'PRESERVATION_FAILED');
    }
    if (outcome === null || outcome === 'POSSIBLE') continue;
    if (outcome === 'LAYOUT_UNSAFE') {
      unsafe = true;
      continue;
    }
    if (typeof outcome === 'string') return result('unstable', outcome);
    return result('fitted', null, outcome);
  }
  return result('unfit', unsafe ? 'LAYOUT_UNSAFE' : 'MINIMUM_REACHED');
}
