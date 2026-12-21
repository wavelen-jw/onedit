import { inks } from './live-presence.js';

type Display = {
  actor: string;
  aliases: Record<string, string>;
  others: string[];
  active: boolean;
  issue: string;
  queued: number;
  receiving: boolean;
  online: boolean;
  offline: boolean;
  composing: boolean;
  replacing: boolean;
  staging: boolean;
  review?: string;
  lag: boolean;
  host: boolean;
  saved: string;
  backup: string;
  vault: string;
  warning: string;
  ownerAttachment: boolean;
  count: number;
  resume: boolean;
  wanted: boolean;
  socket: boolean;
  joining: boolean;
  sealed: boolean;
  version: number;
  ever: boolean;
};

function label(s: Display) {
  if (s.issue) {
    const reasons: Record<string, string> = {
      OVERLAPPING_REPLACE: '교체 충돌',
      ACCESS: '편집 권한 회수',
      DURABILITY_FAILED: '기록 실패',
    };
    return (reasons[s.issue] || s.issue) + ' · 동기화 중단';
  }
  const connection = s.online ? '다시 연결 중' : '오프라인';
  if (!s.actor) return s.offline ? connection : '공동 문서 연결 중';
  if (!s.active) {
    const waiting = s.queued ? '미반영 ' + s.queued + '건 · ' + s.backup : s.composing ? '한글 조합 중' : '';
    return [s.receiving ? '동기화 중' : connection, waiting].filter(Boolean).join(' · ');
  }
  if (s.composing) return '한글 조합 중';
  if (s.replacing) return '복원 대기 중';
  if (s.staging) return '그림 전송 준비 중';
  if (s.review) return s.review === 'CELL_FIT' ? '셀 경계 확인' : '수정 충돌 확인';
  if (s.queued)
    return (s.lag ? '연결 지연 · ' : '') + '반영 대기 ' + s.queued + '건' + (s.host ? ' · ' + s.backup : '');
  return s.receiving ? '동기화 중' : s.saved;
}

export function statusView(s: Display) {
  const owner = s.actor === 'A',
    connected = s.active && !s.issue;
  return {
    stage: label(s),
    owner,
    connected,
    share: owner && connected && !s.sealed,
    resumeLink: owner && connected && s.sealed,
    history:
      owner &&
      connected &&
      !s.staging &&
      !s.replacing &&
      !s.review &&
      !s.queued &&
      !s.receiving &&
      !s.composing,
    showPeers: connected && !s.composing && !s.queued,
    attention: s.wanted && (s.lag || !connected || !!s.queued || !!s.review || !!s.count),
    mode: s.issue ? 'stop' : connected ? 'live' : 'wait',
  };
}

export function paintStatus(s: Display, view: ReturnType<typeof statusView>, resume: () => void) {
  const byId = (id: string) => document.getElementById(id)!;
  const bar = byId('co-bar'),
    user = byId('co-user') as HTMLButtonElement;
  bar.dataset.lag = String(s.lag);
  bar.dataset.draft = s.vault;
  bar.dataset.mode = view.mode;
  bar.classList.toggle('co-attention', view.attention);
  user.hidden = false;
  user.textContent = !s.actor
    ? '참여 대기'
    : (s.aliases[s.actor] || s.actor) + ' · ' + s.others.length + '명';
  user.disabled = !view.connected;
  const resumeButton = byId('co-resume-draft');
  resumeButton.hidden = !s.resume;
  resumeButton.onclick = resume;
  const backup = byId('co-unsent');
  backup.hidden = !s.count;
  if (s.count) {
    backup.textContent = '입력 백업';
    backup.title = '서버 미반영 본문·셀 ' + s.count + '곳의 마지막 입력을 텍스트 파일로 저장합니다.';
  }
  const status = byId('co-status');
  if (status.textContent !== view.stage) status.textContent = view.stage;
  status.title = view.stage;
  const attachment = byId('co-attachment');
  attachment.hidden = !s.ownerAttachment;
  attachment.textContent = view.owner ? '내장 PDF는 나만 저장' : '내장 PDF 미리보기 · 소유자만 저장';
  const list = byId('co-list');
  const key = JSON.stringify([s.actor, s.others, s.aliases]);
  if (list.dataset.actors !== key) {
    list.dataset.actors = key;
    list.replaceChildren(
      ...[...s.others].sort().map((actor) => {
        const icon = document.createElement('span');
        icon.textContent = actor;
        icon.title = (actor === s.actor ? '나 · ' : '참여자 ' + actor + ' · ') + (s.aliases[actor] || actor);
        icon.style.backgroundColor = inks[actor.charCodeAt(0) - 65];
        return icon;
      }),
    );
  }
  byId('co-peers').hidden = !view.showPeers;
  const help = byId('co-help');
  help.hidden = !s.ever || (!s.issue && !s.warning);
  if (!help.hidden)
    help.textContent = s.issue
      ? '이 창의 미확정 입력은 공유되지 않았습니다. 다른 참여자와 내용을 확인하세요.'
      : s.warning;
  // The collaborative head counts operations, independently of Host saves.
  const revision = byId('co-revision');
  revision.hidden = s.host;
  revision.textContent = !s.host && s.actor ? '버전 ' + s.version : '';
  const sync = byId('co-sync-number');
  sync.hidden = !s.host || !s.actor;
  const label = sync.hidden ? '' : '공동 작업본 동기화 번호 ' + s.version;
  if (sync.textContent !== label) sync.textContent = label;
  const history = byId('co-history') as HTMLButtonElement;
  history.hidden = !view.owner;
  history.disabled = !view.history;
  byId('co-join').hidden = s.wanted || s.socket;
  if (s.joining) byId('co-enter').hidden = true;
  byId('co-retry').hidden = !s.offline || !!s.issue;
  for (const id of ['co-copy', 'co-close']) byId(id).hidden = !view.share;
  for (const id of ['co-private', 'co-resume-link']) byId(id).hidden = !view.resumeLink;
}
