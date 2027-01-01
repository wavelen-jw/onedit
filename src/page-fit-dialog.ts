import type { PageFit } from './ai-host-v1/wire.js';
import type { Interaction } from './interaction.js';
import { previewPageFit, pageFitMinimum, openPageFitCopy } from './page-fit.js';
import { closeEditorDialog, showDocumentEditingDialog } from './editor-popup-focus.js';
import { captureDocumentVersion } from './document-version.js';

const reasons: Record<NonNullable<PageFit['reason']>, string> = {
  MIXED_SPACING: '문단마다 줄 간격이 달라 한 가지 값으로 조정할 수 없습니다.',
  NON_PERCENT: '모든 문단의 줄 간격이 ‘글자에 따라 (%)’인 문서에서 사용할 수 있습니다.',
  COMPLEX_STRUCTURE: '한 구역·한 단의 일반 본문과 별도 문단에 글자처럼 넣은 표만 지원합니다.',
  EXPLICIT_BREAK: '직접 지정한 쪽 나눔이나 단 나눔을 유지했습니다.',
  MINIMUM_REACHED: '최소 줄 간격으로도 한 쪽에 들어가지 않습니다.',
  LAYOUT_UNSAFE: '내용이 영역을 벗어나지 않는 한 쪽 배치를 찾을 수 없습니다.',
  REOPEN_MISMATCH: '저장 후 다시 열었을 때 같은 배치를 확인할 수 없습니다.',
  PRESERVATION_FAILED: '내용과 서식이 유지되는지 확인할 수 없습니다.',
};

export function mountPageFit(
  doc: Document,
  editor: Interaction,
  actions: {
    blocked: () => boolean;
    inFlight: () => boolean;
    changed: () => void;
    error: (error: unknown) => void;
  }
) {
  const dialog = doc.createElement('dialog');
  dialog.id = 'page-fit-dialog';
  dialog.setAttribute('aria-labelledby', 'page-fit-title');
  dialog.innerHTML = `<h2 id="page-fit-title">한 쪽 맞춤</h2>
    <p class="fit-scope">일반 본문의 줄 간격만 조정합니다. 표와 표가 있는 문단은 유지합니다. 최소 ${pageFitMinimum}%</p>
    <output role="status" aria-live="polite"></output>
    <div class="fit-sheets" hidden>
      <figure><figcaption></figcaption><canvas aria-label="현재 문서"></canvas>
        <div class="fit-nav"><button type="button" data-prev>이전 쪽</button><span></span><button type="button" data-next>다음 쪽</button></div>
      </figure>
      <figure><figcaption></figcaption><canvas aria-label="조정 미리보기"></canvas></figure>
    </div>
    <footer><button type="button" data-cancel data-dialog-initial>취소</button>
      <button type="button" data-apply class="primary">적용</button></footer>`;
  doc.body.append(dialog);
  const status = dialog.querySelector('output')!,
    sheets = dialog.querySelector<HTMLElement>('.fit-sheets')!;
  const [before, after] = dialog.querySelectorAll('figure');
  const prev = dialog.querySelector<HTMLButtonElement>('[data-prev]')!,
    next = dialog.querySelector<HTMLButtonElement>('[data-next]')!;
  const cancel = dialog.querySelector<HTMLButtonElement>('[data-cancel]')!,
    apply = dialog.querySelector<HTMLButtonElement>('[data-apply]')!;
  let run = 0;
  const clear = () => {
    run++;
    apply.disabled = true;
    apply.onclick = prev.onclick = next.onclick = null;
    sheets.hidden = true;
    for (const canvas of sheets.querySelectorAll('canvas')) canvas.width = canvas.height = 0;
  };
  dialog.addEventListener('close', () => {
    if (!dialog.open) clear();
  });
  cancel.onclick = () => closeEditorDialog(dialog);
  const paint = (figure: HTMLElement, a: Interaction['adapter'], page: number) => {
    const { width, height } = JSON.parse(a.doc.getPageInfo(page));
    a.doc.renderPageToCanvas(page, figure.querySelector('canvas')!, Math.min(1.5, 1400 / width, 1600 / height));
  };
  async function show() {
    if (actions.blocked() || dialog.open) return;
    clear();
    const ticket = run,
      a = editor.adapter,
      version = captureDocumentVersion(a);
    const active = () => dialog.open && ticket === run;
    const checkpoint = () => {
      if (
        !active() ||
        !version.current(editor.adapter) ||
        actions.inFlight() ||
        [...doc.querySelectorAll('dialog[open]')].some((other) => other !== dialog)
      )
        throw Error('문서 또는 작업 상태가 바뀌었습니다. 한 쪽 맞춤을 다시 실행하세요.');
    };
    const stop = (message: string) => {
      status.textContent = message;
      cancel.textContent = '닫기';
      apply.hidden = true;
      apply.disabled = true;
      sheets.hidden = true;
    };
    cancel.textContent = '취소';
    apply.hidden = false;
    status.textContent = '사본에서 줄 간격을 조정하고 있습니다…';
    showDocumentEditingDialog(dialog);
    try {
      if (a.scope !== 'edit' || a.documentLocked || a.viewerOnlyReason) {
        stop('읽기 전용 문서에는 적용할 수 없습니다.');
        return;
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      checkpoint();
      const preview = await previewPageFit(a, { checkpoint });
      const { originalPages, originalPercent, resultPercent, reason } = preview.report;
      checkpoint();
      const original = originalPages + '쪽' + (originalPercent === null ? '' : ' · ' + originalPercent + '%');
      if (!preview.bytes || !preview.apply) {
        stop(
          '현재 ' +
            original +
            '. ' +
            (reason
              ? reasons[reason] + ' 원본을 유지했습니다.'
              : '이미 한 쪽에 들어갑니다. 줄 간격을 유지했습니다.')
        );
        return;
      }
      const fitted = openPageFitCopy(a, preview.bytes);
      try {
        paint(after, fitted, 0);
      } finally {
        fitted.doc.free();
      }
      before.querySelector('figcaption')!.textContent = '현재 ' + original;
      after.querySelector('figcaption')!.textContent = '적용 후 1쪽 · ' + resultPercent + '%';
      let index = 0;
      const showOriginal = (page: number) => {
        checkpoint();
        index = page;
        paint(before, a, index);
        prev.disabled = !index;
        next.disabled = index + 1 >= originalPages;
        before.querySelector('span')!.textContent = index + 1 + ' / ' + originalPages;
      };
      showOriginal(0);
      const move = (step: number) => {
        try {
          showOriginal(index + step);
        } catch {
          stop('문서가 바뀌었습니다. 다시 실행하세요.');
        }
      };
      prev.onclick = () => move(-1);
      next.onclick = () => move(1);
      status.textContent =
        '적용하면 일반 본문의 줄 간격이 ' + resultPercent + '%로 바뀝니다. 한 번에 실행 취소할 수 있습니다.';
      sheets.hidden = false;
      apply.disabled = false;
      apply.onclick = () => {
        if (apply.disabled) return;
        apply.disabled = true;
        try {
          checkpoint();
          preview.apply!(editor);
        } catch {
          stop('미리보기와 현재 문서를 다시 확인해야 합니다. 변경을 적용하지 않았습니다.');
          return;
        }
        closeEditorDialog(dialog);
        try {
          actions.changed();
        } catch (error) {
          actions.error(error);
        }
      };
    } catch (error) {
      if (active())
        stop(error instanceof Error ? error.message : '미리보기를 만들 수 없습니다. 원본을 유지했습니다.');
    }
  }
  return {
    show,
    dispose() {
      clear();
      dialog.remove();
    },
  };
}
