import { closeEditorDialog, showUtilityDialog } from "./editor-popup-focus.js";
import { mountFeatureUsage } from "./feature-usage.js";
declare const __ONEDIT_NOTICES__: Record<string,string>;
declare const __ONEDIT_VERSION__: string;
const sha256 = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

/** Current product information. Presentation only: no document or History writes. */
export function mountProductInfo(doc: Document, panel: HTMLElement, busy: () => boolean) {
  const line = doc.createElement('hr'), button = doc.createElement('button');
  button.type = 'button'; button.dataset.fileEntry = 'about'; button.textContent = '제품 정보';
  button.setAttribute('role', 'menuitem'); panel.append(line, button);
  const d = doc.createElement('dialog'); d.id = 'product-info'; d.setAttribute('aria-labelledby', 'product-info-title');
  const h = doc.createElement('h2'); h.id = 'product-info-title';
  const brand = doc.querySelector('header .product-brand');
  if (brand) h.append(brand.cloneNode(true)); else h.textContent = '온편집';
  const intro = doc.createElement('p'); intro.className = 'product-intro';
  intro.textContent = '브라우저에서 쓰는 한글 문서 편집기';
  const fontNotice = doc.createElement('p');
  fontNotice.textContent = '서버에서 제공하는 글꼴은 온편집 테스트 용도로만 사용됩니다.';
  const buildBox = doc.createElement('div'); buildBox.className = 'product-build';
  const version = doc.createElement('p'); version.textContent = '온편집 버전 ' + (typeof __ONEDIT_VERSION__ === 'string' ? __ONEDIT_VERSION__ : '확인 불가');
  const tab = doc.createElement('p'), server = doc.createElement('p');
  // The running module URL belongs to this tab even after the public entry changes.
  const assetDirectory = new URL('./', import.meta.url);
  const tabSource = /\/assets\/([a-f0-9]{64})-[^/]+\.js$/.exec(new URL(import.meta.url).pathname)?.[1];
  const uiEntries = [...doc.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"][href]')]
    .map(link => new URL(link.href))
    .filter(url => new URL('./', url).href === assetDirectory.href &&
      url.pathname.split('/').at(-1)?.startsWith(tabSource + '-ui-'));
  const uiPath = tabSource && uiEntries.length === 1
    ? 'assets/' + uiEntries[0].pathname.split('/').at(-1) : undefined;
  tab.textContent = tabSource ? '이 탭의 빌드 ' + tabSource.slice(0, 12) : '이 탭의 빌드: 확인할 수 없음';
  if (tabSource) tab.title = tabSource;
  server.setAttribute('role', 'status');
  buildBox.append(version, tab);
  const technical = doc.createElement('details'), technicalSummary = doc.createElement('summary'), fingerprint = doc.createElement('pre');
  technicalSummary.textContent = '빌드 정보'; technical.append(technicalSummary, server, fingerprint);
  buildBox.append(technical);
  const thanks = doc.createElement('p');
  thanks.className = 'product-thanks';
  thanks.textContent = '온편집은 RHWP를 바탕으로 만들었습니다. 한글 문서 편집 기술을 함께 나눠 주신 Edward Kim 님과 RHWP 기여자 여러분께 감사드립니다.';
  const notices = __ONEDIT_NOTICES__;
  const licenses = doc.createElement('section');
  const title = doc.createElement('h3');
  title.textContent = '오픈소스 라이브러리';
  licenses.append(title);
  function notice(caption:string, terms:string, purpose:string, ...files:string[]) {
    const group = doc.createElement('details'), summary = doc.createElement('summary');
    const name = doc.createElement('strong'), badge = doc.createElement('span'), description = doc.createElement('span');
    name.textContent = caption;
    badge.className = 'product-terms';
    badge.textContent = terms;
    description.className = 'product-purpose';
    description.textContent = purpose;
    summary.append(name, badge, description);
    group.append(summary);
    licenses.append(group);
    for (const file of files) {
      const label = doc.createElement('p'), pre = doc.createElement('pre');
      label.textContent = file;
      pre.dataset.notice = file;
      pre.tabIndex = 0;
      pre.setAttribute('aria-label',file);
      pre.textContent = notices[file];
      group.append(label,pre);
    }
  }
  notice('RHWP '+notices.rhwp, 'MIT', 'HWP·HWPX 문서 읽기, 편집 및 조판', 'licenses/CORE-MIT.txt');
  notice('Marked '+notices.marked, 'MIT', '마크다운의 제목, 목록, 표 분석', 'licenses/MARKED-MIT.md');
  const packages = 'licenses/WASM-DEPENDENCY-NOTICES.json';
  notice('문서 엔진 의존성', notices[packages].split('\n').length+'개 항목', '압축, XML 분석, 그림 처리 및 빌드 도구', packages);
  const extra = doc.createElement('p');
  extra.textContent = '패키지별 버전과 라이선스입니다. Rust 상세 고지는 배포본의 runtime/licenses 폴더에서 확인할 수 있습니다.';
  licenses.lastElementChild!.append(extra);
  const fonts = doc.createElement('h3');
  fonts.textContent = '글꼴';
  licenses.append(fonts);
  notice('Noto', 'SIL OFL 1.1', '한글·기호 표시 · Sans KR, Serif KR, Sans Symbols 2',
    'public/fonts/OFL.txt','public/fonts/NotoSerifKR-OFL.txt','public/fonts/NotoSansSymbols2-OFL.txt');
  notice('함초롬바탕·함초롬돋움', '한컴 별도 조건', '한글 문서의 글꼴과 조판 재현', 'public/fonts/HCR-NOTICE.md');
  licenses.append(fontNotice);
  const close = doc.createElement('button'); close.type = 'button'; close.textContent = '닫기';
  close.onclick = () => closeEditorDialog(d);
  const usage = doc.createElement('div');
  const content = doc.createElement('div'); content.className = 'product-content';
  content.append(h, intro, buildBox, thanks, licenses, usage);
  d.append(content, close); doc.body.append(d);
  mountFeatureUsage(doc, usage, busy);
  d.addEventListener('keydown', event => {
    if (event.key !== 'Tab' || event.defaultPrevented || event.isComposing ||
        event.altKey || event.ctrlKey || event.metaKey) return;
    const active = doc.activeElement;
    if (!event.shiftKey && active === close) {
      event.preventDefault();
      technicalSummary.focus();
    } else if (event.shiftKey && active === technicalSummary) {
      event.preventDefault();
      close.focus();
    }
  });
  button.onclick = () => {
    if (busy() || doc.querySelector('dialog[open]')) return;
    doc.querySelectorAll('#main-menu details[open]').forEach(e => e.removeAttribute('open'));
    showUtilityDialog(d, button); technicalSummary.focus({preventScroll:true}); content.scrollTop=0;
    server.textContent = '서버 빌드 확인 중…';
    fingerprint.textContent = tabSource ? '이 탭 Source ' + tabSource : '';
    void fetch(new URL('../asset-manifest.json', import.meta.url), {cache: 'no-store'})
      .then(r => { if (!r.ok) throw Error(); return r.json(); })
      .then(m => {
        if (m.version !== 1 || !sha256(m.app)) throw Error();
        if(tabSource && tabSource !== m.app)technical.open = true;
        server.textContent = '서버 빌드 ' + m.app.slice(0, 12) +
          (tabSource && tabSource !== m.app ? ' · 이 탭과 다릅니다. 문서를 저장한 뒤 새로고침하세요.' : '');
        const ui = uiPath ? m.files?.[uiPath] : undefined;
        fingerprint.textContent = [
          tabSource && '이 탭 Source ' + tabSource,
          sha256(ui) && '이 탭 UI (목록 지문) ' + ui,
          '서버 Source ' + m.app,
        ].filter(Boolean).join('\n');
      }).catch(() => { server.textContent = '서버 빌드를 확인할 수 없습니다.'; });
  };
}
