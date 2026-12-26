import type { LiveBridge } from './live-bridge.js';
import { directWorkspace } from './live-connection.js';
const byId = (id: string) => document.getElementById(id)!;

// Install once. Event handlers resolve the current bridge after a room switch.
export function mountWorkspacePanel(current: () => LiveBridge) {
  const css = document.createElement('style');
  css.textContent =
    '#co-bar{position:fixed;z-index:50;right:10px;top:6px;background:#f1f6ff;color:#224986;border:1px solid #c6d7ef;display:flex;align-items:center;gap:12px;border-radius:7px;padding:4px 10px;font:13px/21px sans-serif}#co-bar [hidden]{display:none}#co-status{color:#006349}#co-user{font-weight:bold}#co-bar[data-mode="stop"] #co-status{color:#a2241a}#co-bar button{font-size:13px;background:#1a4d99;color:white;border:none;border-radius:4px;padding:0 10px;cursor:pointer}#co-peers span{position:fixed;z-index:31;pointer-events:none;border-left:2px solid var(--color);font-size:0;width:0}#co-peers span:before{content:"";display:block;background:var(--color);border-radius:50%;height:6px;position:absolute;top:-3px;left:-4px;width:6px}#co-list{display:flex;gap:3px}#co-list span{display:inline-grid;box-shadow:0 0 0 1px white;place-items:center;color:#fff;width:21px;height:21px;border-radius:50%;font-weight:bold;font-size:12px}#co-help{position:fixed;right:10px;top:40px;z-index:51;font:13px/24px sans-serif;background:#fff0e5;color:#793519;padding:4px 10px;max-width:460px;border:1px solid #debfaa;border-radius:5px}';
  document.head.appendChild(css);
  const panel = document.createElement('div');
  panel.id = 'co-bar';
  panel.setAttribute('aria-label', '공동편집');
  panel.innerHTML =
    '<strong>공동편집</strong><button type="button" id="co-user" title="공동편집 표시 이름 변경" disabled></button><button id="co-resume-draft" hidden>복구 다시 열기</button><button type="button" id="co-people" hidden popovertarget="co-directory">참여자</button><button type="button" id="co-stop-follow" hidden>따라가기 해제</button><span id="co-list"></span><span id="co-near" hidden></span><button id="co-unsent" hidden title="아직 서버에 반영되지 않은 입력을 이 기기에서 텍스트로 저장합니다.">미반영 입력 저장</button><span id="co-status" role="status">파일 열기</span><span id="co-revision"></span><button id="co-join" disabled>참여</button><button id="co-enter" hidden>이어서 열기</button><button id="co-copy" hidden>공유 링크</button><button id="co-private" hidden>일반 편집으로</button><button id="co-resume-link" hidden>다시 공유</button><button id="co-history" hidden>버전 기록</button><button id="co-rooms" hidden>내 공동 문서</button><button id="co-new" hidden>새 공동 문서</button><button id="co-retry" hidden>다시 연결</button>';
  const notice = document.createElement('span');
  notice.id = 'co-attachment';
  notice.hidden = true;
  notice.title = '참여자에게는 내장 PDF의 그림만 표시됩니다. 원본을 포함한 파일은 소유자가 저장합니다.';
  panel.querySelector('#co-status')!.after(notice);
  const help = document.createElement('aside');
  help.id = 'co-help';
  help.hidden = true;
  help.setAttribute('role', 'alert');
  const directory = document.createElement('aside');
  directory.id = 'co-directory';
  directory.setAttribute('popover', 'auto');
  directory.innerHTML = '<strong>이름을 눌러 위치로 이동</strong><section></section><output></output><div id="co-sync-number" hidden></div>';
  document.body.append(panel, help, directory);
  byId('co-stop-follow').onclick = () => current().stopFollowing();
  for (const name of ['pointerdown', 'wheel', 'keydown', 'compositionstart', 'beforeinput']) {
    document.addEventListener(
      name,
      (e) => {
        if (!(e.target instanceof Element && e.target.closest('#co-directory,#co-people')))
          current().stopFollowing();
      },
      { capture: true, passive: true },
    );
  }
  directory.addEventListener('toggle', () => {
    current().requestPresence();
    if (!directory.matches(':popover-open')) return;
    const r = byId('co-people').getBoundingClientRect();
    directory.style.top = r.top < innerHeight / 2 ? r.bottom + 6 + 'px' : 'auto';
    directory.style.bottom = r.top >= innerHeight / 2 ? innerHeight - r.top + 6 + 'px' : 'auto';
  });
  current().mountHistory(css);
  byId('co-unsent').onclick = () => current().downloadUnsent();
  css.textContent +=
    '#co-bar{max-width:calc(100vw - 36px);flex-wrap:wrap;gap:4px 10px}#co-near{background:#fff3da;color:#633800;border-radius:4px;padding:0 6px}#co-bar #co-unsent{background:#7a4018}#co-peers span:after{content:attr(data-peer);position:absolute;left:-2px;bottom:100%;padding:0 4px;font:600 11px/14px sans-serif;background:var(--color);color:white;border-radius:4px 4px 4px 0}';
  const peers = document.createElement('div');
  peers.id = 'co-peers';
  peers.setAttribute('aria-hidden', 'true');
  document.body.append(peers);
  const join = byId('co-join') as HTMLButtonElement;
  const resume = byId('co-enter');
  const pane = document.createElement('aside');
  pane.id = 'co-review';
  pane.hidden = true;
  pane.setAttribute('aria-labelledby', 'co-heading');
  pane.innerHTML = `<div class="co-cap"><strong id="co-heading">동시 수정 확인</strong><span id="co-scope"></span></div>
    <p id="co-warning" role="status"></p>
    <dl><dt>수정 전</dt><dd id="co-origin"></dd><dt>현재 내용</dt><dd id="co-current"></dd><dt>내 입력</dt><dd id="co-own"></dd></dl>
    <small id="co-candidate"></small>
    <div class="choices"><button id="co-keep">현재 내용 유지</button><button id="co-mine">내 수정 반영</button><button id="co-refresh" hidden>최신 내용 확인</button></div>
    <label for="co-manual">두 내용을 직접 조정</label>
    <textarea id="co-manual" rows="3" spellcheck="false"></textarea>
    <button id="co-merge">조정한 내용 반영</button>`;
  css.textContent += `#co-review[hidden],#co-review [hidden]{display:none}
    #co-review{box-sizing:border-box;position:fixed;right:18px;top:100px;z-index:52;width:min(405px,94vw);max-height:calc(100vh - 115px);overflow:auto;box-shadow:0 14px 45px #10264e26;border:1px solid #bbcbe0;border-radius:12px;background:#fff;padding:20px;color:#172845;font:14px/1.5 sans-serif}
    #co-review .co-cap,#co-review .choices{display:flex;align-items:center;gap:8px;flex-wrap:wrap}#co-review .co-cap{justify-content:space-between}#co-heading{font-size:19px}#co-scope{font-size:12px;color:#56677f}
    #co-warning{padding:9px 12px;border-radius:6px;background:#eff5ff;color:#23467c;margin:15px 0 12px}#co-warning[data-state="stale"]{background:#fff2dc;color:#814200}
    #co-review dl{margin:0 0 12px;display:grid;grid-template-columns:80px minmax(0,1fr);align-items:baseline}#co-review dt{font-weight:bold;font-size:13px;color:#4d6077}#co-review dd{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;padding:6px 0}
    #co-review #co-current{color:#146751}#co-review #co-own{color:#224ca2}#co-review small{display:block;overflow-wrap:anywhere}
    #co-review button{border:1px solid #b3c5dc;background:#fff;font:600 13px/22px sans-serif;color:#1a4786;padding:5px 11px;border-radius:6px;cursor:pointer}#co-review button:disabled{opacity:.5;cursor:default}
    #co-review .choices{margin:12px 0 18px}#co-review label{font-weight:bold;border-top:1px solid #d9e2ee;display:block;padding-top:16px}
    #co-review textarea{box-sizing:border-box;display:block;width:100%;margin:6px 0 10px;resize:vertical;font:15px/1.5 sans-serif;border:1px solid #b3c5dc;color:#162441;border-radius:6px;padding:8px}
    #co-review #co-merge,#co-review #co-refresh{background:#164fa8;color:#fff;border-color:#164fa8}`;
  document.body.append(pane);
  const manual = byId('co-manual') as HTMLTextAreaElement;
  manual.addEventListener('input', () => current().manual(manual.value));
  for (const e of ['keydown', 'keyup', 'paste', 'cut', 'copy', 'pointerdown'])
    pane.addEventListener(e, (v) => v.stopPropagation());
  for (const name of ['keep', 'mine', 'merge', 'refresh'])
    byId('co-' + name).onclick = () => current().choose(name);
  const share = document.createElement('section');
  share.id = 'co-link';
  share.hidden = true;
  share.innerHTML = `<strong>편집 링크</strong>
  <p>이 링크를 가진 사람은 누구나 이 공동 문서와 변경 이력을 확인하고 편집할 수 있습니다. 함께 작업할 사람에게만 보내세요.</p>
  <input aria-label="공동편집 주소" readonly>
  <p id="co-expiry"></p><button id="co-recopy">링크 복사</button><button id="co-rotate">새 링크 발급</button><button id="co-close" hidden>공유 종료</button><button id="co-hide">닫기</button><span role="status"></span>`;
  document.body.append(share);
  const draft = document.createElement('dialog');
  draft.id = 'co-start';
  draft.setAttribute('aria-labelledby', 'co-title');
  draft.innerHTML = `<h2 id="co-title">링크로 공동편집 시작</h2>
  <p>저장하지 않은 변경을 포함한 현재 편집본을 공동 작업 공간에 복사합니다. 컴퓨터의 원본 파일은 그대로 유지됩니다.</p>
  <p>링크를 받으면 로그인 없이 문서와 변경 이력을 보고 편집할 수 있습니다. 신뢰하는 사람에게만 공유하세요.</p>
  <p>본문과 표 셀에서 글을 쓰고 문단을 나눌 수 있습니다. 그림·글상자와 중첩 표도 편집할 수 있습니다. 필드와 보호된 영역은 유지합니다. 실행 취소는 참여 후 내가 입력한 내용에 적용됩니다.</p>
  <form method="dialog"><button value="back" autofocus>취소</button><button value="yes" id="co-confirm">사본으로 시작</button></form>`;
  if (directWorkspace) {
    const text = document.createElement('p');
    text.textContent =
      '사본과 이력은 온편집 서버에 보관됩니다. 공유 종료 후에도 이 브라우저의 내 공동 문서에서 열 수 있습니다. 공용 PC에서는 주의하세요. 사이트 데이터를 지우면 관리 권한을 잃습니다.';
    draft.querySelector('form')!.before(text);
  }
  document.body.append(draft);
  css.textContent += `#co-bar{box-sizing:border-box;max-width:94vw;border-radius:8px;background:#fff;gap:8px;padding:4px 8px;box-shadow:0 1px 3px #0e365012}
   #co-bar button{height:26px;border-radius:5px;font-weight:600;font-size:12px;background:#184ba9}
   #co-bar button:disabled{opacity:.65;cursor:default}
   #co-link,#co-start[open]{box-sizing:border-box;background:#fff;color:#192e4d;box-shadow:0 12px 38px #12365926;border:1px solid #c9d6ed;padding:20px 22px;border-radius:12px;font:14px/1.65 sans-serif;width:min(420px,95vw)}
   #co-link{position:fixed;right:12px;top:50px;z-index:62}#co-link[hidden]{display:none}#co-link strong{font-size:18px}
   #co-link input{box-sizing:border-box;width:100%;border:1px solid #c6d6ef;background:#f7faff;padding:9px;border-radius:6px;font-size:13px;margin-bottom:14px}
   #co-replacement{padding:14px;background:white;width:min(380px,80vw);border:1px solid #bbcde2;border-radius:10px;color:#1c3550;overflow-wrap:anywhere}
   #co-replacement textarea{display:block;box-sizing:border-box;width:100%;margin:5px 0 10px}
   #co-replacement output{display:block}#co-replacement button{margin:4px;padding:6px}
   #co-bar #co-replaced{background:#fff1ce;color:#693900}
   #co-link button,#co-start button{font:600 13px/24px sans-serif;cursor:pointer;padding:5px 14px;border-radius:6px;background:#fff;color:#254272;border:1px solid #bdcce5;margin-right:8px}
   #co-link #co-recopy,#co-start #co-confirm{background:#194fa6;color:#fff;border-color:#194fa6}#co-link span{color:#135a43}
   #co-start h2{font-size:20px;letter-spacing:-.3px}#co-start form{display:flex;justify-content:flex-end;padding-top:8px}#co-start::backdrop{background:#132d5340}
   @media(max-width:970px){#co-bar strong,#co-revision,#co-user{display:none}#co-bar{font-size:12px;gap:5px}#co-list span{width:17px;height:17px}}
   @media(max-width:670px){#co-list,#co-status{display:none}}`;
  css.textContent += `#co-link{width:min(472px,95vw);max-height:calc(100dvh - 76px);overflow:auto}
    #co-link button{padding:5px 12px;margin:0 6px 6px 0}
    #co-link span{display:block}#co-link #co-close{color:#a32a20}`;
  return { css, panel, help, join, resume, share, draft };
}
