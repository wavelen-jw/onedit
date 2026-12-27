import {mountHostView} from './live-host-view.js';
import {mountWorkspacePanel} from './live-panel.js';
// One installation per editor. The same event listeners follow the current
// bridge as an owner moves between private editing and successive rooms.
import type { Interaction } from './interaction.js';
import { hwpxName, type FileLifecycle } from './file-lifecycle.js';
import { largeDesktopHwpx, localHwp } from './core-runtime.js';
import { captureDocumentVersion } from './document-version.js';
import { exportDocumentHwpx } from './adapter-save.js';
import { AIError } from './ai-integration/contract.js';
import { hostRoom, mountAdmission } from './live-host.js';
import { LiveBridge } from './live-bridge.js';
import {
  baseKey,
  memberPath,
  sessionKey,
  pageUrl,
  directWorkspace,
  workspaceSession,
  setRoom,
  workspacePost,
  roomPost,
  memberKey,
  hash,
} from './live-connection.js';
const byId = (id: string) => document.getElementById(id)!;

export function installWorkspace(
  editor: Interaction,
  files: FileLifecycle,
  input: HTMLTextAreaElement,
  held: () => boolean,
) {
  const launch = hostRoom
    ? 'host='
    : workspaceSession() || (directWorkspace && !memberPath ? 'workspace=browser' : '');
  if (!launch) return;
  if (hostRoom) document.body.inert = true;
  let [mode, credential] = launch.split('=');
  const ownerLink = !!memberPath && mode === 'start' && location.hash === '#' + launch;
  let autoJoin = true;
  let live = new LiveBridge(editor, files, input, '', held);
  if (location.hash && (!directWorkspace || memberPath))
    history.replaceState(null, '', location.pathname + location.search);
  const owner = mode === 'start' || mode === 'workspace',
    guest = mode === 'share';
  const {css,panel,help,join,resume,share,draft} = mountWorkspacePanel(() => live);
  // Direct links use a fixed bar above the document. Reserve its actual
  // footprint even when room controls change. Embedded rooms use the footer.
  if (!hostRoom) {
    css.textContent += `
      body.workspace-modern > header[data-live-inset] {
        padding-inline-end: max(12px, var(--room-inset, 0px));
      }
      body.workspace-modern #co-bar:not(.co-attention) {
        max-width: min(65vw, calc(100vw - 152px));
        overflow-x: auto;
      }
      @media (max-width:700px) {
        body.workspace-modern #co-bar:not(.co-attention) { max-width: min(50vw, calc(100vw - 152px)) }
      }`;
    // Reserve space on the header alone. An inherited variable on body
    // would invalidate the entire SVG and toolbar at every ACK transition.
    let reservation=0;
    const reserve = () => {
      if(reservation){cancelAnimationFrame(reservation);reservation=0}
      const header=document.querySelector<HTMLElement>('body > header');
      if(!header)return;
      const box = panel.getBoundingClientRect();
      const inset = box.top < header.clientHeight
        ? Math.ceil(window.innerWidth - box.left) + 6 : 0;
      if(!header.hasAttribute('data-live-inset'))header.toggleAttribute('data-live-inset',true);
      if(header.style.getPropertyValue('--room-inset')!==inset+'px')header.style.setProperty('--room-inset', inset + 'px');
    };
    new ResizeObserver(reserve).observe(panel);
    new MutationObserver(()=>{
      if(!reservation)reservation=requestAnimationFrame(reserve);
    }).observe(panel, {attributes: true, attributeFilter: ['class']});
    window.addEventListener('resize', reserve);
  }
  const box = share.querySelector('input')!,
    linkButton = byId('co-copy');
  let original: Uint8Array | undefined,
    sourceDigest = '',
    link = '',
    connecting = false;
  let prepared: Promise<void> = Promise.resolve();
  let uploaded: { path: string; key: string; invitation: string } | undefined;
  const msg = (s: string) => {
    byId('co-status').textContent = s;
  };
  const warn = (e: unknown) => {
    const reason = e instanceof Error ? e.message : String(e);
    const detail: Record<string, string> = {
      LOW_STORAGE: '공동편집 서버 공간이 부족합니다.',
      STORAGE: '이 브라우저에서 사이트 데이터 저장을 허용한 뒤 다시 시도하세요.',
      OPEN_UNSUPPORTED_CONTENT:
        '이 파일에 아직 공동편집을 지원하지 않는 요소가 있습니다. 원본은 그대로 유지됩니다.',
      OPEN_INVALID_IMAGE: '그림 또는 미리보기 데이터를 읽을 수 없습니다.',
      OPEN_INVALID_XML: '본문 또는 그림 참조를 안전하게 확인하지 못해 공동편집을 시작하지 않았습니다.',
      OPEN_RESOURCE_LIMIT:
        '공동편집에서 처리할 수 있는 문서 또는 그림 크기를 넘습니다. 원본 파일은 변경되지 않았습니다.',
      OPEN_IMAGE_PIXEL_LIMIT: '내장 그림 한 장의 크기가 공동편집 처리 한도를 넘습니다.',
      OPEN_IMAGE_TOTAL_LIMIT: '내장 그림 전체의 크기가 공동편집 처리 한도를 넘습니다.',
      OPEN_CORRUPT_CONTAINER: '문서 압축을 풀 수 없습니다. 파일을 다시 내려받아 확인해 주세요.',
      OPEN_FORMAT_MISMATCH: '공동편집에는 HWPX 파일을 사용해 주세요.',
      OPEN_CHECK_FAILED: '이 문서의 내용과 배치를 확인하지 못해 공동편집을 시작하지 않았습니다.',
      STALE_LINK: '최신 문서가 반영된 후 다시 공유하세요.',
      EXPIRED: '공유가 끝났습니다. 이 링크로는 참여할 수 없습니다.',
      CAPACITY: '현재 서버에서 새 공동 문서를 열 자리가 없습니다. 작업 중인 문서는 그대로 유지됩니다.',
      STALE_SAVE: '아직 동기화 중이거나 문서가 변경됐습니다. 모두 반영된 뒤 다시 시도해 주세요.',
      EMPTY: '공동편집이 아직 시작되지 않았습니다.',
      ALREADY_OPEN: '이 주소에 이미 공동 문서가 있습니다. 현재 문서의 변경을 저장해 주세요.',
      LIMIT: '공동편집 참여 인원이 가득 찼습니다.',
      DENIED: '공동편집 링크가 유효하지 않습니다.',
      DUPLICATE_WINDOW: '같은 참여자가 이미 편집 중입니다. 먼저 연 창을 확인하세요.',
      ROUNDTRIP_DRIFT: '저장 전후의 구조가 달라 공동편집을 시작하지 않았습니다.',
      NO_SAFE_TARGET: '함께 편집할 수 있는 일반 문단이나 셀이 없습니다.',
      READ_ONLY: '읽기 전용 문서입니다. 원본을 그대로 열어 두고 공동편집은 시작하지 않았습니다.',
      SAVE_CHECK: '저장 사본에서 내용과 서식을 보존할 수 있는지 확인하지 못해 공유하지 않았습니다.',
      LOCAL_CHANGED: '문서가 바뀌어 공유를 멈췄습니다. 현재 편집본을 확인한 후 다시 시작하세요.',
    };
    const view = editor.adapter.scope !== 'edit';
    help.hidden = false;
    help.textContent =
      (detail[reason] ?? '이 문서에 연결하지 못했습니다. 주소와 연결 상태를 확인하세요.') +
      (owner && live.isSource() && !view && !editor.liveText
        ? ' 지금 연 문서에서 계속 작업할 수 있습니다.'
        : '');
    msg(owner && live.isSource() ? (view ? '읽기 전용' : '개인 편집 중') : '참여 대기');
    join.disabled = false;
  };
  function setLink(key: string) {
    if (!/^[a-f0-9]{36}$/.test(key)) throw Error('DENIED');
    link = pageUrl() + '#share=' + key;
    box.value = link;
    linkButton.hidden = !editor.liveText;
  }
  async function copyLink() {
    share.hidden = false;
    const out = share.querySelector('span')!;
    try {
      await navigator.clipboard.writeText(link);
      out.textContent = '복사했습니다.';
    } catch {
      box.select();
      out.textContent = '주소를 복사하세요.';
    }
  }
  live.onInvitation = setLink;
  const replaceInvitation = async (restart: boolean) => {
    if (
      !confirm(
        restart
          ? '같은 문서를 새 링크로 다시 공유할까요? 이전 링크는 계속 사용할 수 없습니다.'
          : '새 링크를 발급하면 이전 링크가 만료되고 참여자의 연결이 끊어집니다. 기존 편집 내용은 유지됩니다. 새로 발급할까요?',
      )
    )
      return;
    const out = share.querySelector('span')!;
    const current = live;
    try {
      await current.renewSharing();
      if (live !== current) return;
      share.hidden = false;
      box.select();
      out.textContent = '새 링크를 발급했습니다. 링크 복사를 눌러 공유하세요.';
    } catch {
      if (live !== current) return;
      if (restart) warn(Error('STALE_LINK'));
      else out.textContent = '변경이 반영된 뒤 다시 시도하세요.';
    }
  };
  byId('co-rotate').onclick = () => void replaceInvitation(false);
  byId('co-resume-link').onclick = () => void replaceInvitation(true);
  linkButton.onclick = copyLink;
  byId('co-recopy').onclick = copyLink;
  byId('co-hide').onclick = () => {
    share.hidden = true;
    input.focus({ preventScroll: true });
  };
  files.onRoomOpen = (id, bytes) => {
    if (editor.liveText) return;
    autoJoin = false;
    live.cancelJoin();
    uploaded = undefined;
    const { revision } = editor.adapter;
    original = bytes;
    join.disabled = true;
    sourceDigest = '';
    help.hidden = true;
    if (!bytes) {
      prepared = Promise.resolve();
      join.disabled = connecting || (!owner && !guest);
      if (!connecting) msg(owner ? '공유 전' : guest ? '공동 문서 초대' : '파일 열기');
      return;
    }
    prepared = hash(bytes).then((digest) => {
      if (editor.adapter.documentId !== id || original !== bytes) return;
      live.bind(id, digest, revision);
      sourceDigest = digest;
      if (!connecting) {
        join.disabled = !/\.hwpx?$/i.test(files.filename);
        msg(
          join.disabled
            ? 'HWPX 파일이 필요합니다'
            : editor.adapter.scope === 'edit'
              ? '공유 전'
              : '읽기 전용',
        );
      }
    });
  };
  const ready = (key: string) => {
    if (editor.adapter.scope !== 'edit') throw Error('READ_ONLY');
    if ((!owner && files.dirty) || !live.isPristine() || !sourceDigest || !/^[a-f0-9]{36}$/.test(key))
      throw Error('LOCAL_CHANGED');
    if (!hostRoom) {
      const version = captureDocumentVersion(editor.adapter);
      const joining = live;
      const room = uploaded;
      if (room) {
        setRoom(room.path);
        setLink(room.invitation);
      }
      live.onAdmission = (failure) => {
        if (joining !== live) return;
        if (failure !== undefined) {
          if (room && mode === 'workspace') setRoom('');
          if (!room) {
            try { sessionStorage.removeItem(sessionKey() + '/active'); } catch {}
            if (mode === 'start' && launcher?.startsWith('workspace=') && !version.current()) {
              try {
                clearRoomLaunch();
                setRoom('');
                mode = 'workspace';
                credential = launcher.slice(10);
              } catch {}
            }
          }
          resetBridge();
          live.bind(version.documentId, sourceDigest, version.revision);
          join.hidden = mode === 'start' && !!memberPath;
          resume.hidden = mode !== 'start';
          panel.dataset.mode = 'stop';
          warn(Error(failure === '공유 종료' || failure === '참여 인증 거절' ? 'DENIED' : failure));
          document.dispatchEvent(new Event('onedit:session-change'));
          return;
        }
        original = uploaded = undefined;
        if (room && mode === 'workspace') {
          credential = room.key;
          mode = 'start';
          byId('co-new').hidden = false;
        }
        // Only publish a reload target once the server has admitted this exact
        // document. A guest resumes with the invitation, never a member ticket.
        const entry = mode + '=' + credential;
        try {
          sessionStorage.setItem(sessionKey(), entry);
          if (room) history.replaceState(null, '', pageUrl());
          sessionStorage.setItem(sessionKey() + '/active', entry);
        } catch {
          // Tab persistence is optional. Keep the admitted in-memory session.
        }
      };
    } else original = undefined;
    live.enter(key);
  };
  async function joinExisting() {
    if (connecting || live.joining || editor.liveText || held()) return;
    autoJoin = false;
    if (files.dirty) return warn(Error('LOCAL_CHANGED'));
    connecting = true;
    join.disabled = true;
    help.hidden = true;
    msg('공동 문서 확인 중');
    try {
      // Each profile has a different anonymous member key, even for a common
      // invitation URL. The shared address never contains a participant ticket.
      const origin = captureDocumentVersion(editor.adapter);
      const member = await memberKey(credential);
      const res = await roomPost('document', credential, { headers: { 'X-Member': member } });
      if (!res.ok) throw Error(await res.text());
      const b = new Uint8Array(await res.arrayBuffer());
      const digest = await hash(b);
      if (
        digest !== res.headers.get('X-Sha') ||
        !origin.current() ||
        files.dirty ||
        held()
      )
        throw Error('LOCAL_CHANGED');
      const filename = decodeURIComponent(res.headers.get('X-Name')!);
      if (!(await files.openShared(new File([b], filename), owner))) throw Error('LOCAL_CHANGED');
      await prepared;
      if (sourceDigest !== digest || files.dirty || held()) throw Error('LOCAL_CHANGED');
      if (owner && res.headers.has('X-Link')) setLink(res.headers.get('X-Link')!);
      ready(res.headers.get('X-Ticket')!);
    } catch (e) {
      warn(e);
    } finally {
      connecting = false;
    }
  }
  if (hostRoom) {
    css.textContent +=
      'label:has(>#open),body:not([data-live-host-save]) #save,#save-as,#new,#workspace-save-state{display:none!important}#co-bar #co-join,#co-bar #co-user,#co-bar #co-enter{display:none}[data-viewer-disabled]{opacity:.42!important;cursor:not-allowed!important}#co-help{top:auto;bottom:calc(var(--co-height,60px) + 42px);max-width:min(460px,calc(100vw - 48px))}#co-bar{pointer-events:none;top:auto;bottom:34px}#co-bar button{pointer-events:auto}@media(max-width:670px){#co-bar #co-status{display:block}}';
    mountAdmission(async (proof, origin, sessionId, edit, admission, verified) => {
      if (!/^[a-f0-9]{36}\.[a-f0-9]{36}$/.test(proof) || location.hash || location.search)
        throw Error('DENIED');
      const [roomId, grant] = proof.split('.');
      setRoom(roomId);
      credential = grant;
      // Only an authenticated, integrity-checked response may start the
      // separate open/replay budget. Never renew a grant or an enter ticket.
      let end = performance.now() + 9000;
      let timedOut=false, denied=false;
      const {signal}=admission;
      const disconnect=()=>live.disconnectHost();
      signal.addEventListener('abort',disconnect,{once:true});
      const checkAdmission=()=>{
        if (signal.aborted || memberPath !== roomId || live.terminal) throw Error('DENIED');
        if (performance.now() >= end) throw new AIError('TIMEOUT','');
      };
      const wait = async () => {
        checkAdmission();
        await new Promise<void>((resolve) => {
          const finish=()=>{
            clearTimeout(timer);
            document.removeEventListener('rhwp:editor-state',finish);
            resolve();
          };
          const timer=setTimeout(finish,30);
          document.addEventListener('rhwp:editor-state',finish,{once:true});
        });
      };
      const cancel=()=>{denied=true;admission.abort()};
      const timeout=()=>{timedOut=true;admission.abort()};
      let timer=setTimeout(timeout,8000);
      connecting = true;
      try {
        checkAdmission();
        const redeem = roomPost('redeem', credential, {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ origin, sessionId }),
          signal,
        });
        if (document.head.querySelector('meta[name="onedit-live-transport"][content="parallel-redeem-v1"]'))
          live.preconnectHostTransport(cancel);
        const res = await redeem;
        if (res.status===408||res.status===504) throw new AIError('TIMEOUT','');
        if (res.status===429||res.status>=500) throw new AIError('BUSY','');
        if (!res.ok) throw Error('DENIED');
        const b = new Uint8Array(await res.arrayBuffer()),
          role = res.headers.get('X-Role');
        clearTimeout(timer);
        const ticket=res.headers.get('X-Ticket')??'';
        if (
          !/^[a-f0-9]{36}$/.test(ticket) ||
          !res.headers.get('X-Document') ||
          (role !== 'editor' && role !== 'viewer') ||
          edit !== (role === 'editor')
        )
          throw Error('DENIED');
        const digest = await hash(b);
        checkAdmission();
        if (digest !== res.headers.get('X-Sha')) throw new AIError('SOURCE_MISMATCH','');
        // Old clients never confirm the longer wait. Keep their original
        // deadline and start opening immediately (no extra blocking trip).
        const loadEnd=performance.now()+30000;
        timer=setTimeout(timeout,Math.ceil(end-performance.now()));
        verified(()=>{
          if(signal.aborted||performance.now()>=end)return;
          end=loadEnd;
          clearTimeout(timer);
          timer=setTimeout(timeout,Math.ceil(end-performance.now()));
        });
        while (
          !document.querySelector('#pages .page') ||
          document.documentElement.dataset.workspaceStartup ||
          held()
        )
          await wait();
        checkAdmission();
        live.hostDocument = res.headers.get('X-Document')!;
        live.hostRole = role;
        live.warmHostTransport();
        const file=new File([b],decodeURIComponent(res.headers.get('X-Name')!));
        const opened=await files.openAdmittedRoom(file,signal);
        checkAdmission();
        if (!opened) throw new AIError('UNSUPPORTED_UNSAFE_FILE','');
        await prepared;
        checkAdmission();
        if (sourceDigest !== digest) throw new AIError('SOURCE_MISMATCH','');
        ready(ticket);
        while (live.hostState().status !== 'online') {
          if (live.hostState().status === 'error') throw new AIError(live.admissionTimedOut?'TIMEOUT':'SESSION_CLOSED','');
          await wait();
        }
        checkAdmission();
        live.finishHostAdmission();
        mountHostView(live,origin,digest);
        const bar=document.getElementById("co-bar")!;
        new ResizeObserver(()=>{
          const height=bar.offsetHeight+"px";
          if(document.body.style.getPropertyValue("--co-height")!==height)
            document.body.style.setProperty("--co-height",height);
        }).observe(bar);
        document.body.inert = false;
        live.showRecovery();
        // Header and product dialog share the same local brand asset.
        document.querySelectorAll<HTMLImageElement>('.product-brand-logo[data-src]').forEach(logo => {
          if (logo.dataset.src) logo.src = logo.dataset.src;
        });
        return live;
      } catch (e) {
        const revoked=denied||live.terminal==='revoked';
        live.disconnectHost();
        if (timedOut) throw new AIError('TIMEOUT','');
        if (revoked) throw new AIError('PERMISSION_DENIED','');
        if (signal.aborted) throw new AIError('OPERATION_CANCELLED','');
        if (e instanceof AIError) throw e;
        if (e instanceof Error&&e.message==='DENIED') throw new AIError('PERMISSION_DENIED','');
        if (e instanceof Error&&e.message==='LOCAL_CHANGED') throw new AIError('STALE_DOCUMENT','');
        throw new AIError('SESSION_CLOSED','');
      } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort',disconnect);
        connecting = false;
      }
    });
  }
  window.addEventListener('offline', () => live.offlineNow());
  window.addEventListener('online', () => live.resume());
  window.addEventListener('beforeunload', (e) => live.protectInput(e));
  document.addEventListener('visibilitychange', () => (document.hidden ? live.suspend() : live.resume()));
  document.addEventListener('freeze', () => live.suspend());
  document.addEventListener('resume', () => live.resume());
  window.addEventListener('focus', () => live.resume());
  const identity = document.createElement('dialog');
  identity.id = 'co-alias';
  identity.innerHTML =
    '<form method="dialog"><label for="co-label">내 표시 이름</label><input id="co-label" maxlength="14" autocomplete="off" placeholder="이 창에서 쓸 이름" autofocus><p>한글·영문·숫자 등 14자까지 입력할 수 있습니다. 이름은 문서에 저장되지 않습니다.</p><footer><button value="back" type="button">취소</button><button value="ok">적용</button></footer></form>';
  css.textContent += `#co-bar #co-user{max-width:142px;text-overflow:ellipsis;overflow:hidden;background:#f3f7fb;color:#254b77;padding:0 8px;border:none}
  #co-alias{border:1px solid #cfdaec;border-radius:12px;padding:22px;width:min(330px,80vw);color:#1c3354;font:14px/1.6 system-ui,sans-serif}
  #co-alias::backdrop{background:#15243f5c}#co-alias label{font-size:17px;font-weight:700}
  #co-alias p{font-size:13px;color:#506786}#co-alias input{display:block;width:100%;box-sizing:border-box;padding:8px 10px;margin-top:12px;border:1px solid #becde0;border-radius:5px;font:inherit}
  #co-alias footer{display:flex;justify-content:flex-end;gap:8px}
  #co-alias button{background:white;border:1px solid #b8cce4;padding:6px 14px;border-radius:6px;cursor:pointer;color:inherit;font:inherit}
  #co-alias button[value=ok]{background:#164FA8;color:#fff}
  @media print {#co-bar,#co-peers,#co-help,#co-link,#co-review,#co-library,#co-start,#co-alias{display:none!important}}
  @media(max-width:800px){#co-bar #co-list{display:none}}
  #co-peers span:after{white-space:nowrap}
  `;
  document.body.append(identity);
  const alias = identity.querySelector('input')!;
  byId('co-user').onclick = () => {
    alias.setCustomValidity('');
    alias.value = sessionStorage.getItem(sessionKey() + '/alias') || '';
    identity.showModal();
    alias.select();
  };
  identity.querySelector('button')!.onclick = () => identity.close();
  alias.oninput = () =>
    alias.setCustomValidity(
      /^[\p{L}\p{N} ._-]{0,14}$/u.test(alias.value)
        ? ''
        : '이름에는 문자와 숫자, 공백, 마침표, 밑줄, 붙임표를 쓸 수 있습니다.',
    );
  identity.onsubmit = () => live.rename(alias.value.trim());
  const launcher = hostRoom
    ? null
    : directWorkspace
      ? 'workspace=browser'
      : sessionStorage.getItem(baseKey + '/launcher');
  if (owner && launcher?.startsWith('workspace=')) {
    byId('co-new').hidden = mode === 'workspace';
    const panel = document.createElement('dialog');
    panel.id = 'co-library';
    panel.innerHTML =
      '<h2>내 공동 문서</h2><p>이 작업 공간에서 공유한 문서입니다. 새 창에서 열립니다.</p><div></div><form method="dialog"><button autofocus>닫기</button></form>';
    css.textContent += `#co-library {font:14px/1.6 system-ui,sans-serif;color:#1b355c;width:min(520px,86vw);max-height:68vh;border:1px solid #b9cee9;border-radius:12px;padding:22px 26px}
      #co-library h2{margin:0;font-size:19px} #co-library::backdrop{background:#142a4340}
      #co-library button{background:white;border:1px solid #c8d8ee;border-radius:6px;padding:9px 14px;color:#124896;cursor:pointer;font:inherit}
      #co-library div button{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;text-align:left;overflow-wrap:anywhere;margin:8px auto}
      #co-library button:hover{background:#eff5ff} #co-library small{flex-shrink:0;color:#526885}
      #co-library form{display:flex;justify-content:flex-end;margin-top:16px} #co-bar #co-new,#co-bar #co-rooms{background:white;color:#17498e;border:1px solid #aec4e5}
      #co-bar{max-width:calc(100vw - 310px);top:2px;gap:6px;flex-wrap:nowrap;border:none;box-shadow:none;border-radius:0;font:12px/18px system-ui,sans-serif}
      #co-bar>*{white-space:nowrap} #co-status{overflow:hidden;text-overflow:ellipsis}
      #co-link #co-close{color:#993121}
      @media(max-width:1150px){#co-user,#co-revision,#co-bar strong{display:none} #co-bar #co-list span{width:18px;height:18px}}
      @media(max-width:1070px){#co-list,#co-new{display:none}#co-bar{max-width:68vw}#co-near{display:none}}
      @media(max-width:780px){#co-bar{overflow-x:auto;right:4px;max-width:68vw;gap:3px;padding:3px}#co-bar button{font-size:11px;padding-inline:5px}}
    `;
    document.body.appendChild(panel);
    const library = byId('co-rooms');
    library.hidden = false;
    library.onclick = async () => {
      const list = panel.querySelector('div')!;
      list.textContent = '목록을 불러오는 중입니다.';
      panel.showModal();
      try {
        const r = await workspacePost('rooms', launcher);
        if (!r.ok) throw Error('DENIED');
        const rows = await r.json();
        list.replaceChildren();
        if (!rows.length) list.textContent = '아직 공유한 문서가 없습니다.';
        for (const row of rows) {
          if (![row.id, row.owner].every((s) => typeof s === 'string' && /^[a-f0-9]{36}$/.test(s)))
            throw Error('DENIED');
          const btn = document.createElement('button'),
            meta = document.createElement('small');
          btn.textContent = row.name;
          meta.textContent = row.id === memberPath ? '현재 문서' : row.closed ? '공유 종료' : '공유 중';
          btn.append(meta);
          btn.disabled = row.id === memberPath;
          btn.onclick = () =>
            window.open('/?room=' + row.id + '#start=' + row.owner, '_blank', 'noopener,noreferrer');
          list.append(btn);
        }
      } catch {
        list.textContent = '문서 목록을 확인하지 못했습니다.';
      }
    };
    byId('co-new').onclick = () =>
      window.open(directWorkspace ? '/' : '/#' + launcher, '_blank', 'noopener,noreferrer');
  }
  function resetBridge() {
    live = new LiveBridge(editor, files, input, '', held);
    live.onInvitation = setLink;
    byId('co-versions').remove();
    live.mountHistory(document.createElement('style'));
    link = box.value = '';
    share.hidden = help.hidden = true;
    byId('co-peers').replaceChildren();
    byId('co-list').replaceChildren();
    delete byId('co-list').dataset.actors;
    byId('co-directory').querySelector('section')!.replaceChildren();
    delete byId('co-directory').querySelector('section')!.dataset.key;
    byId('co-directory').querySelector('output')!.textContent = '';
    for (const id of [
      'user',
      'people',
      'private',
      'history',
      'near',
      'resume-link',
      'copy',
      'enter',
      'attachment',
      'new',
      'retry',
      'peers',
      'unsent',
      'resume-draft',
      'close',
    ])
      byId('co-' + id).hidden = true;
    byId('co-revision').textContent = '';
    panel.classList.remove('co-attention');
    byId('co-status').title = '';
    byId('co-expiry').textContent = '';
    share.querySelector('span')!.textContent = '';
  }
  // A reload must not replace private work with the previous room. Either
  // removing the owner credential or clearing its room URL breaks that link.
  function clearRoomLaunch() {
    const key = sessionKey();
    let cleared = directWorkspace && !location.search;
    try {
      sessionStorage.removeItem(key);
      cleared = true;
      sessionStorage.removeItem(key + '/active');
    } catch {}
    if (memberPath) {
      try {
        history.replaceState(null, '', '/');
        cleared = true;
      } catch {}
    }
    if (!cleared) throw Error('ROOM_LAUNCH');
  }
  let ending = false;
  const returnToLocal = async (close: boolean) => {
    if (ending || !owner || hostRoom) return;
    if (
      !confirm(
        '공유를 종료하고 현재 내용으로 일반 편집을 계속할까요? 참여자의 연결이 끊기며 실행 취소 기록은 새로 시작됩니다. 기기에 저장하려면 별도로 저장하세요.',
      )
    )
      return;
    ending = true;
    try {
      if (live.hasParkedInput) {
        if (
          !confirm(
            '공동 문서에 반영되지 않은 충돌 입력이 있습니다. 별도 텍스트로 내려받고 일반 편집을 계속할까요?',
          )
        )
          return;
        live.downloadUnsent();
      }
      if (close) await live.endSharing();
      live.leaveShared(clearRoomLaunch);
      // Keep the loaded document, file identity, selection and local save
      // baseline. Only the collaborative model and its channels are retired.
      setRoom('');
      if (launcher?.startsWith('workspace=')) {
        mode = 'workspace';
        credential = launcher.slice(10);
      }
      sourceDigest = '';
      resetBridge();
      join.hidden = mode !== 'workspace';
      join.disabled = false;
      panel.dataset.mode = 'local';
      msg('일반 편집');
      document.dispatchEvent(new Event('onedit:session-change'));
      files.ui.change(true);
      input.focus({ preventScroll: true });
    } catch (error) {
      help.hidden = false;
      help.textContent = error instanceof Error && error.message === 'ROOM_LAUNCH'
        ? '공유를 종료했습니다. 이 브라우저에서 재접속 정보를 지울 수 없어 일반 편집 전환을 보류했습니다. 사이트 데이터 설정을 확인하고 다시 시도하세요.'
        : '일반 편집으로 전환하지 않았습니다. 미반영 입력과 백업을 확인하고 동기화가 끝난 뒤 다시 시도하세요.';
    } finally {
      ending = false;
    }
  };
  byId('co-close').onclick = () => void returnToLocal(true);
  byId('co-private').onclick = () => void returnToLocal(false);
  async function publishCopy() {
    if (connecting || live.joining || editor.liveText || held()) return;
    if (editor.adapter.scope !== 'edit') return warn(Error('READ_ONLY'));
    connecting = true;
    join.disabled = true;
    help.hidden = true;
    msg('현재 편집본 검사 중');
    try {
      const version = captureDocumentVersion(editor.adapter);
      const previous = live.isSource() ? original : undefined,
        filename = files.filename,
        dirty = files.dirty;
      if (!/\.hwpx?$/i.test(filename)) throw Error('OPEN_FORMAT_MISMATCH');
      const current = () =>
        version.current(editor.adapter) &&
        (live.isSource() ? original : undefined) === previous &&
        filename === files.filename &&
        editor.adapter.scope === 'edit' &&
        !held() &&
        files.dirty === dirty &&
        !editor.liveText;
      await prepared;
      if (!current()) throw Error('LOCAL_CHANGED');
      // An explicit retry of the same confirmed copy reuses its original
      // credential. A different file or revision always needs a new upload.
      if (uploaded && live.isPristine()) return ready(uploaded.key);
      uploaded = undefined;
      // HWP input is checked again below, but only its verified HWPX
      // snapshot may become a room source, even before the first edit.
      const binary = previous?.[0] === 0xd0 && previous[1] === 0xcf;
      const useBase = !binary && !dirty && !!previous && live.isPristine();
      // Verify the original container too. A local edit must not remove an
      // unsupported package entry merely by being reserialized for sharing.
      if (previous && live.isSource() && !useBase) {
        try {
          if (binary) localHwp(editor.adapter.doc, previous).free();
          else largeDesktopHwpx(editor.adapter.doc, previous, true).free();
        } catch {
          throw Error('OPEN_UNSUPPORTED_CONTENT');
        }
      }
      let snapshot: Awaited<ReturnType<typeof exportDocumentHwpx>>;
      try {
        snapshot = await exportDocumentHwpx(editor.adapter, current);
      } catch {
        throw Error(current() ? 'SAVE_CHECK' : 'LOCAL_CHANGED');
      }
      const bytes = useBase ? previous! : snapshot.bytes;
      const digest = await hash(bytes);
      if (!current()) throw Error('LOCAL_CHANGED');
      let key = credential,
        path = memberPath;
      if (mode === 'workspace') {
        const r = await workspacePost('new', launcher!);
        if (!r.ok) throw Error(await r.text());
        const { id, owner } = await r.json();
        if (![id, owner].every((k) => typeof k === 'string' && /^[0-9a-f]{36}$/.test(k)))
          throw Error('DENIED');
        path = id;
        key = owner;
      }
      if (!current()) throw Error('LOCAL_CHANGED');
      const res = await roomPost('start', key, {
        room: path,
        headers: {
          'X-Name': encodeURIComponent(hwpxName(filename)),
          'Content-Type': 'application/octet-stream',
          'X-Sha': digest,
        },
        body: new Uint8Array(bytes),
      });
      const text = await res.text();
      if (!res.ok) throw Error(text);
      if (!current()) throw Error('LOCAL_CHANGED');
      if (!/^[a-f0-9]{36}$/.test(text)) throw Error('DENIED');
      uploaded = { path, key, invitation: text };
      original = bytes;
      live.bind(version.documentId, digest, version.revision);
      sourceDigest = digest;
      ready(key);
    } catch (e) {
      warn(e);
    } finally {
      connecting = false;
    }
  }
  let confirmedSource: (() => boolean) | undefined;
  draft.onclose = () => {
    const current = confirmedSource;
    confirmedSource = undefined;
    if (draft.returnValue !== 'yes') return;
    if (!current?.()) return warn(Error('LOCAL_CHANGED'));
    void publishCopy();
  };
  join.textContent = owner ? '공동편집 시작' : guest ? '참여하기' : '참여';
  join.disabled = !guest && !owner;
  msg(owner ? '공유 전' : guest ? '공동 문서 초대' : '파일 열기');
  join.onclick = () => {
    if (join.disabled || held()) return;
    autoJoin = false;
    if (owner && editor.adapter.scope !== 'edit') return warn(Error('READ_ONLY'));
    if (!owner && files.dirty) return warn(Error('LOCAL_CHANGED'));
    if (guest) void joinExisting();
    else if (owner) {
      confirmedSource = captureDocumentVersion(editor.adapter).current;
      draft.returnValue = 'back';
      draft.showModal();
    } else ready(credential);
  };
  if (mode === 'start') {
    resume.hidden = false;
    resume.onclick = () => void joinExisting();
    if (memberPath) join.hidden = true;
  }
  if (directWorkspace) {
    css.textContent += `
      #co-bar{max-width:65vw;overflow-x:auto;box-sizing:border-box;white-space:nowrap;scrollbar-width:thin}
      #co-bar>*{flex:none} #co-bar #co-user:empty{display:none}
      #co-bar #co-join{background:#2054bb;color:white;border-color:#2054bb}
      #co-bar:has(#co-join:not([hidden]))>strong,#co-bar:has(#co-join:not([hidden])) #co-status{display:none}
      @media(max-width:700px){#co-bar{max-width:50vw;right:4px;gap:4px}#co-bar button{font-size:11px;padding:3px 5px}}
    `;
  }
  let previous = false;
  if (!hostRoom && (guest || mode === 'start')) {
    try { previous = sessionStorage.getItem(sessionKey() + '/active') === launch; } catch {}
  }
  if (previous || ownerLink) {
    const whenReady = () => {
      if (!autoJoin) return;
      if (
        !document.querySelector('#pages .page') ||
        document.documentElement.dataset.workspaceStartup ||
        held()
      ) {
        setTimeout(whenReady, 120);
        return;
      }
      void joinExisting();
    };
    setTimeout(whenReady, 160);
  }
  // Commit the OS preedit through native focus change, never synthesize text.
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (
        editor.liveText &&
        e.isTrusted &&
        e.button === 0 &&
        live.composing &&
        e.target instanceof Element &&
        e.target.closest('#pages,#co-review')
      )
        input.blur();
    },
    true,
  );
  // Some IBus paths deliver Process/Control before cancelling preedit and
  // forwarding the shortcut. End that native composition before dispatch so
  // paste and Undo see the last Hangul syllable exactly once.
  let echo = '';
  const endEcho = () => {
    echo = '';
  };
  for (const event of ['pointerdown', 'keyup', 'compositionstart', 'paste'])
    window.addEventListener(event, endEcho, true);
  window.addEventListener(
    'keydown',
    (e) => {
      endEcho();
      if (
        !editor.liveText ||
        !e.isTrusted ||
        e.target !== input ||
        !live.composing ||
        e.repeat ||
        e.keyCode !== 229 ||
        !e.ctrlKey ||
        !/^Control(Left|Right)$/.test(e.code)
      )
        return;
      const committed = (event: CompositionEvent) => {
        if (event.isTrusted) echo = event.data;
      };
      input.addEventListener('compositionend', committed, true);
      try {
        input.blur();
      } finally {
        input.removeEventListener('compositionend', committed, true);
      }
      input.focus({ preventScroll: true });
    },
    true,
  );
  // IBus may echo a native blur commit as a separate insertText before
  // forwarding the same modifier. Consume only that immediate, exact echo.
  const onEcho = (event: Event) => {
    if (!echo || event.target !== input) return;
    const e = event as InputEvent;
    const matches = e.isTrusted && !e.isComposing && e.inputType === 'insertText' && e.data === echo;
    if (!matches) {
      endEcho();
      return;
    }
    if (e.type === 'beforeinput' && !e.cancelable) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    endEcho();
    if (e.type === 'input') input.value = '';
  };
  window.addEventListener('beforeinput', onEcho, true);
  window.addEventListener('input', onEcho, true);
  // Ctrl+V, the context menu and the toolbar all use the standard clipboard
  // planner. Let it decide on Markdown, HTML, fragments and explicit text.
  window.addEventListener(
    'paste',
    (e) => {
      if (!editor.liveText || e.target !== input) return;
      if (live.composing) input.blur();
      if (live.composing || held()) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      editor.history.endTypingRun();
      input.focus({ preventScroll: true });
    },
    true,
  );
  byId('co-retry').onclick = () => live.connect(true);
  // Read only. Tests send all edits through pointer/key/IME UI events.
  if (!hostRoom && !directWorkspace)
    Object.defineProperty(window, 'liveCheck', {
      value: Object.freeze({
        state: () => live.audit(),
        rect: (key: string, i: number) => live.point(key, i),
      }),
    });
  css.textContent += `
    #co-directory{position:fixed;inset:auto 10px 72px auto;margin:0;width:min(300px,92vw);box-sizing:border-box;
      padding:12px;max-height:60dvh;overflow:auto;color:#14325c;background:white;
      border:1px solid #bdd0e7;border-radius:10px;box-shadow:0 6px 20px #16355020;font:13px/1.6 system-ui}
    #co-directory section{margin:8px 0}#co-directory section div{display:flex;gap:6px;margin:4px 0}
    #co-directory button{padding:6px;background:#eef4ff;color:#174392;cursor:pointer;border:none;border-radius:4px;font:inherit}
    #co-directory button:first-child{flex:1;overflow-wrap:anywhere;text-align:left}#co-directory button:disabled{opacity:.6}
    #co-directory output{display:block;border-top:1px solid #dbe4f4;padding-top:6px;overflow-wrap:anywhere}
    #co-bar #co-stop-follow{background:#78420e}#co-bar #co-people{padding:2px 6px}
    #co-recover{box-sizing:border-box;width:min(440px,95vw);max-height:90dvh;padding:20px;border:1px solid #c9d6ed;
      color:#1c3354;background:white;border-radius:12px;font:14px/1.55 system-ui,sans-serif;box-shadow:0 12px 36px #12365920}
    #co-recover::backdrop{background:#132d5340}
    #co-recover h2{font-size:18px;margin:0}#co-recover pre{white-space:pre-wrap;overflow-wrap:anywhere;
      background:#f3f7fb;padding:10px;max-height:32dvh;overflow:auto;font:inherit;border-radius:6px}
    #co-recover section label{display:flex;gap:6px;overflow-wrap:anywhere;padding:4px}#co-recover footer{display:flex;position:static;flex-wrap:wrap;gap:6px;justify-content:flex-end;height:auto;background:none;border:none;padding:0}
    #co-recover button{font:inherit;background:#fff;border:1px solid #bacbe5;color:#21477a;padding:6px 9px;border-radius:6px}
    #co-recover #co-restore{background:#194fa6;color:white}#co-recover button:disabled{opacity:.55}
    #co-bar[data-mode=wait] #co-status{color:#834308}
    #co-bar.co-attention #co-status{display:block;order:-1;flex:none;font-weight:600}
    #co-bar.co-attention{border:1px solid #edce92;background:#fff9ef}
    #co-bar.co-attention #co-unsent{order:-1}
    #co-bar #co-near{max-width:21vw;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
    #co-peers span:after{top:var(--dy);bottom:auto;left:var(--dx);max-width:144px;overflow:hidden;text-overflow:ellipsis;
      border-radius:4px;font:600 11px/17px system-ui,sans-serif;padding:0 5px;white-space:nowrap}
    @media(max-width:780px){
      #co-bar.co-attention{top:auto;bottom:34px;right:6px;max-width:calc(100vw - 12px);flex-wrap:wrap;
        gap:4px 6px;justify-content:flex-end;overflow:visible}
      #co-bar.co-attention #co-status{order:-2;font-size:11px;white-space:normal;max-width:100%;line-height:15px;overflow-wrap:anywhere}
      #co-bar.co-attention button{flex:none;white-space:nowrap}
      #co-bar.co-attention #co-unsent{font-size:11px;padding:0 5px}
      #co-bar.co-attention #co-retry{order:-1;font-size:11px;padding:0 5px}
      #co-bar[data-mode=live]:not(.co-attention):before{content:"";width:7px;height:7px;border-radius:50%;background:#087651}
    }
  `;
  let timer = window.setInterval(() => live.tick(), 90);
  window.addEventListener('pagehide', (e) => {
    clearInterval(timer);
    timer = 0;
    if (e.persisted) live.cachePage();
    else live.suspend();
  });
  window.addEventListener('pageshow', () => {
    if (!timer) timer = window.setInterval(() => live.tick(), 90);
    live.resume();
  });
}
