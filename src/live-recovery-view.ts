import type { BackupText, Review } from './live-drafts.js';

const byId = (id: string) => document.getElementById(id)!;

type RecoveryView = {
  copies: readonly BackupText[];
  choices: { target: string; blocked: boolean; label: string }[];
  count: number;
  canApply: boolean;
  allowSubset: boolean;
};
type RecoveryEvents = {
  later(): void;
  backup(): void;
  discard(): Promise<void>;
  apply(selected: ReadonlySet<string>): boolean;
};

// This view owns only ephemeral UI state. It cannot change the pending queue,
// clear storage or authorize a replay. Retired controls cannot invoke a decision.
export function showDraftRecovery(
  { copies, choices, count, canApply, allowSubset }: RecoveryView,
  events: RecoveryEvents,
) {
  const box = document.createElement('dialog');
  box.id = 'co-recover';
  box.setAttribute('aria-labelledby', 'co-recover-title');
  box.innerHTML =
    '<h2 id="co-recover-title">미반영 입력 복구</h2><p role="status"></p><section></section><pre></pre><footer><button id="co-later">나중에 복구</button><button id="co-salvage">텍스트 백업</button><button id="co-discard-draft">입력 버리기</button><button id="co-restore">복구하고 반영</button></footer>';
  const preview = box.querySelector('pre')!;
  preview.textContent = copies.map((x) => x.kind + ' · ' + (x.after || '(빈 내용)')).join('\n\n');
  preview.hidden = !copies.length;
  const message = box.querySelector('p')!,
    apply = box.querySelector<HTMLButtonElement>('#co-restore')!;
  const download = box.querySelector<HTMLButtonElement>('#co-salvage')!;
  download.hidden = !copies.length;
  download.onclick = () => events.backup();
  const discard = box.querySelector<HTMLButtonElement>('#co-discard-draft')!;

  let disposed = false,
    paused = false,
    busy = false;
  const selected = new Set(choices.filter((c) => !c.blocked).map((c) => c.target));
  const sync = () => {
    apply.disabled = paused || busy || !selected.size;
  };
  const pause = () => {
    paused = true;
    sync();
    message.textContent =
      '문서 변경 또는 연결 상태 때문에 바로 반영할 수 없습니다. ' +
      (copies.length ? '텍스트를 백업한 뒤 현재 문서를 확인하세요.' : '현재 문서는 그대로 유지됩니다.');
  };
  const defer = () => {
    if (!disposed && !busy) events.later();
  };
  box.querySelector<HTMLButtonElement>('#co-later')!.onclick = defer;
  discard.onclick = async () => {
    if (disposed || busy) return;
    if (discard.dataset.step !== 'confirm') {
      discard.dataset.step = 'confirm';
      discard.textContent = '삭제 확인';
      return;
    }
    busy = true;
    discard.disabled = true;
    sync();
    try {
      await events.discard();
    } catch {
      if (disposed) return;
      discard.disabled = false;
      discard.textContent = '삭제 재시도';
      message.textContent = '삭제 실패 · 임시본을 유지했습니다. 백업하거나 다시 시도하세요.';
    } finally {
      busy = false;
    }
  };
  if (!canApply || !selected.size) pause();
  else if (allowSubset && choices.length > 1) {
    message.textContent =
      '복구할 영역을 선택하세요. 충돌하거나 선택하지 않은 영역은 입력 백업에 텍스트로 남습니다.';
    for (const choice of choices) {
      const label = document.createElement('label'),
        check = document.createElement('input');
      check.type = 'checkbox';
      check.disabled = choice.blocked;
      check.checked = selected.has(choice.target);
      check.onchange = () => {
        if (check.checked) selected.add(choice.target);
        else selected.delete(choice.target);
        sync();
      };
      label.append(check, choice.label);
      box.querySelector('section')!.append(label);
    }
  } else
    message.textContent =
      '이 브라우저에 보관된 변경 ' + count + '건이 있습니다. 복구하면 공동 문서에 반영됩니다.';
  apply.onclick = () => {
    if (!disposed && !apply.disabled && !events.apply(selected)) pause();
  };
  box.oncancel = (e) => {
    e.preventDefault();
    defer();
  };
  document.body.appendChild(box);
  box.showModal();
  return {
    pause,
    dispose() {
      disposed = true;
      download.onclick = null;
      box.close();
      box.remove();
    },
  };
}

export function paintReview(r: Readonly<Review> | undefined, seq: number, connected: boolean) {
  const d = byId('co-review');
  if (d.hidden !== !r) d.hidden = !r;
  if (!r) return;
  const stale = r.at !== seq || !!r.stale,
    paused = !connected || !!r.submitting;
  const fit = r.reason === 'CELL_FIT';
  byId('co-heading').textContent = fit ? '셀에 들어갈 내용 확인' : '동시 수정 확인';
  byId('co-origin').textContent = r.original || '(빈칸)';
  byId('co-current').textContent = r.current || '(빈칸)';
  byId('co-own').textContent = r.mine || '(빈칸)';
  byId('co-scope').textContent = (r.target.startsWith('c') ? '표 셀' : '본문 문단') + ' · 변경 ' + r.at;
  byId('co-warning').textContent = r.submitting
    ? '선택한 내용을 확인하고 있습니다.'
    : stale
      ? '검토 중에 문서가 변경됐습니다. 최신 내용을 다시 확인하세요.'
      : fit
        ? '셀 경계에서 글자가 잘릴 수 있어 반영하지 않았습니다. 입력한 내용을 복사하거나 직접 조정해 주세요.'
        : r.proposed === undefined
          ? '주변 내용도 바뀌었습니다. 직접 조정하거나 현재 내용을 유지하세요.'
          : '같은 부분이 바뀌었습니다. 적용할 내용을 확인하세요.';
  byId('co-warning').dataset.state = stale ? 'stale' : 'compare';
  const manual = byId('co-manual') as HTMLTextAreaElement;
  if (manual.value !== r.manual) manual.value = r.manual;
  manual.disabled = paused;
  for (const id of ['co-keep', 'co-mine', 'co-merge'])
    (byId(id) as HTMLButtonElement).disabled = paused || stale;
  byId('co-mine').hidden = fit || r.proposed === undefined;
  byId('co-refresh').hidden = !stale;
  (byId('co-refresh') as HTMLButtonElement).disabled = paused;
  byId('co-candidate').textContent =
    !fit && r.proposed !== undefined && r.proposed !== r.mine
      ? '내 수정 반영 결과　' + (r.proposed || '(빈칸)')
      : '';
}

export function showLockedBackup() {
  // Only a modal escapes inherited inert. Keep the document and all
  // earlier dialogs locked even while the download control has focus.
  for (const el of document.querySelectorAll<HTMLElement>('dialog:modal')) el.inert = true;
  const box = document.createElement('dialog'),
    button = byId('co-unsent');
  box.id = 'co-local-backup';
  box.setAttribute('aria-label', '내 입력 백업');
  box.style.maxWidth = 'min(26rem, 85vw)';
  const message = document.createElement('p');
  message.textContent =
    '편집이 중지되었습니다. 반영 여부가 확인되지 않은 내 입력만 이 기기에 저장할 수 있습니다.';
  box.append(message, button);
  document.body.append(box);
  box.oncancel = (e) => e.preventDefault();
  box.showModal();
}

export function downloadText(copies: readonly BackupText[]) {
  const content = copies
    .map(({ time, kind, after }) => new Date(time).toLocaleString('ko-KR') + ' · ' + kind + '\n' + after)
    .join('\n\n');
  const url = URL.createObjectURL(new Blob(['\ufeff' + content], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = '공동편집-미반영-입력.txt';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
