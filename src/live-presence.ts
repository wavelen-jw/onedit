import { hostRoom } from './live-host.js';
import type { CoreCursor } from './core-owner-reads.js';
import type { Interaction } from './interaction.js';
import type { Flow } from './live-flow.js';
import type { SelectionBox } from './selection-display.js';
import { pageScale } from './integration/a-view-menu.js';

export type Peer = Readonly<{actor:string; target:string; offset:number; base:number; anchor?:number}>;
export const inks = ['#1552b6','#b34323','#038069','#7645b5','#a12a79','#8a5e1d','#087795','#53598e','#36793b','#993b50'];

type Mark = {caret: CoreCursor; boxes: SelectionBox[]; para: number};
type Frame = {
  doc: Interaction['adapter']['doc']; revision: number; native?: number; environment?: string;
  flow: Flow; edition: number; seq: number; aliases: Record<string,string>; online: string[];
  marks: Map<Peer, Mark>;
};

function watchView(viewport: HTMLElement, pages: HTMLElement, move: () => void, reflow: () => void) {
  const events = new AbortController(), {signal} = events;
  viewport.addEventListener('scroll', move, {signal, passive:true});
  window.addEventListener('scroll', move, {signal, passive:true});
  window.addEventListener('resize', move, {signal});
  document.addEventListener('rhwp:chrome-layout', move, {signal});
  document.addEventListener('rhwp:font-layout', reflow, {signal});
  document.fonts.addEventListener('loadingdone', reflow, {signal});
  document.fonts.addEventListener('loadingerror', reflow, {signal});
  const resize = new ResizeObserver(move);
  resize.observe(viewport);
  resize.observe(pages);
  // Page replacement, lazy rendering and zoom can change the painted text
  // without changing the collaboration revision. Skip local caret mutations.
  const layout = new MutationObserver(records => {
    for (const {target, type} of records) {
      if (target === pages || target.parentNode === pages) {
        if (type === 'childList' || target === pages) return reflow();
        move();
      } else if (target === viewport || target === viewport.parentNode || target === document.body) move();
    }
  });
  layout.observe(pages, {childList:true, subtree:true, attributes:true,
    attributeFilter:['class','style','data-render-pending','data-page']});
  for (const node of [viewport, viewport.parentElement, document.body]) if (node)
    layout.observe(node, {attributes:true, attributeFilter:['class','style','data-view-mode','data-editor-layout',
      'data-windows-paper-view','data-mobile-editing']});
  return () => {events.abort(); resize.disconnect(); layout.disconnect();};
}

/** One display layer per session. Navigation and follow always ask the editor
 * for fresh positions. The layer is never an input to editing or the wire. */
export class PeerOverlay {
  private frame?: Frame;
  get mappedCount(){return this.frame?.marks.size??0}
  private stop?: () => void;
  private moved = true;
  // A projection can briefly fail while a lazy page or font is being mounted.
  // Recheck on real layout signals even after the bounded retries are spent.
  private retries = 0;
  private missing?: Peer;
  get needsPaint(){return !!this.stop && (this.moved || !this.frame || this.retries>0)}
  private near?: {target?:string; para:number};

  clear() {
    if (!this.stop) return;
    this.stop();
    this.stop = this.frame = this.near = undefined;
    this.retries = 0;
    this.missing = undefined;
    document.getElementById('co-peers')!.replaceChildren();
    const notice = document.getElementById('co-near')!;
    notice.hidden = true;
    notice.textContent = '';
  }

  update(editor: Interaction, flow: Flow, edition: number, seq: number, peers: Map<string,Peer>,
      online: string[], aliases: Record<string,string>, target?: string) {
    if (!peers.size) return this.clear();
    const a = editor.adapter, last = this.frame;
    const native = a.nativeMutationGeneration(), environment = a.observedLocalBodyEnvironment();
    // A cursor message replaces the value in the map. An online message
    // replaces the roster and aliases. Never mutate a received cursor.
    // Embedded editors have no native counter. Leave an idle frame alone,
    // but require fresh coordinates whenever it needs to be painted again.
    const sameLayout = last && last.flow === flow && last.edition === edition && last.seq === seq &&
      last.doc === a.doc && last.revision === a.revision && native === last.native && (native !== undefined || !this.moved) &&
      environment !== undefined && environment === last.environment;
    if (!sameLayout || last.online !== online || last.aliases !== aliases ||
        last.marks.size !== peers.size || [...peers.values()].some(peer => !last.marks.has(peer))) {
      const marks = new Map<Peer, Mark>();
      // Readers often start at the same caret. Share one layout read per point
      // in this frame only; each participant keeps a separate name and colour.
      const points = new Map<string, Mark>();
      for (const peer of peers.values()) {
        if (!online.includes(peer.actor) || peer.base !== seq) continue;
        const prior = sameLayout && native !== undefined && last.marks.get(peer);
        if (prior) {marks.set(peer, prior); continue;}
        try {
          const key = peer.anchor === undefined || peer.anchor === peer.offset ? peer.target + '/' + peer.offset : '';
          const same = key && points.get(key);
          if (same) {marks.set(peer, same); continue;}
          const focus = flow.point(peer.target, peer.offset);
          const caret = a.rect(focus);
          const boxes = peer.anchor === undefined || peer.anchor === peer.offset ? [] :
            editor.rectangles(undefined, undefined, {kind:'text', anchor:flow.point(peer.target, peer.anchor), focus});
          const mark = {caret, boxes, para:focus.para};
          marks.set(peer, mark);
          if (key) points.set(key, mark);
        } catch { /* A temporarily unmappable cursor is retried next tick. */ }
      }
      const missing=marks.size!==peers.size ? [...peers.values()].find(p=>!marks.has(p)) : undefined;
      const retry = last && this.missing===missing && !this.moved && last.seq===seq && last.revision===a.revision &&
        last.doc===a.doc && last.online===online && last.flow===flow;
      this.missing=missing;
      this.retries = !missing ? 0 : retry ? Math.max(0,this.retries-1) : 3;
      // Even a read can advance the adapter's conservative dispatch counter.
      this.frame = {doc:a.doc, revision:a.revision, native:a.nativeMutationGeneration(), environment,
        flow, edition, seq, aliases, online, marks};
      this.near = undefined;
      this.moved = true;
    }

    const {marks} = this.frame!;
    const focus = editor.selection.focus;
    if (!this.near || this.near.target !== target || this.near.para !== focus.para) {
      this.near = {target, para:focus.para};
      const names = [...marks].filter(([peer, mark]) => peer.target === target &&
        (focus.kind === 'cell' || mark.para === focus.para)).map(([peer]) => aliases[peer.actor] || peer.actor).sort();
      const text = names.length ? names.join('·') + (focus.kind === 'cell' ? ' · 같은 셀' : ' · 같은 문단') : '';
      const notice = document.getElementById('co-near')!;
      if (notice.textContent !== text) notice.textContent = text;
      if (notice.hidden !== !text) notice.hidden = !text;
    }
    if (!this.moved) return;
    const viewport = document.getElementById('viewport')!, pages = document.getElementById('pages')!;
    this.stop ??= watchView(viewport, pages, () => {this.moved = true;}, () => {this.frame = undefined;});
    paint(viewport, pages, marks, aliases);
    this.moved = false;
  }
}

function paint(viewport: HTMLElement, pages: HTMLElement, marks: Map<Peer, Mark>, aliases: Record<string,string>) {
  const target = document.getElementById('co-peers')!, view = viewport.getBoundingClientRect();
  const borderX = viewport.clientLeft, borderY = viewport.clientTop;
  // Read each page only once, before writing any peer styles. A detached
  // page is picked up again by the page observer when it is mounted.
  const sheets = new Map<number, {rect:DOMRect; zoom:number} | undefined>();
  function measure(index: number) {
    if (sheets.has(index)) return;
    const page = pages.querySelector<HTMLElement>('[data-page="'+index+'"]');
    const rect = page?.getBoundingClientRect();
    sheets.set(index, page && rect?.width && parseFloat(page.style.width) > 0 ?
      {rect, zoom:pageScale(page, rect)} : undefined);
  }
  for (const {caret, boxes} of marks.values()) {
    measure(caret.pageIndex);
    for (const box of boxes) measure(box.pageIndex);
  }

  const labels: {x:number; y:number}[] = [], visible = new Set<string>();
  let index = 0;
  for (const [peer, {caret, boxes}] of marks) {
    const {actor} = peer, nick = aliases[actor] || actor;
    visible.add(actor);
    const line = document.getElementById('co-'+actor) ?? document.createElement('span');
    if (!line.id) {
      line.id = 'co-'+actor;
      line.textContent = actor;
      line.style.setProperty('--color', inks[actor.charCodeAt(0)-65]);
      target.append(line);
    }
    const selecting = peer.anchor !== undefined && peer.anchor !== peer.offset;
    const label = (nick === actor ? actor : actor+' · '+nick) + (selecting ? ' · 선택 중' : '');
    if (line.dataset.peer !== label) line.dataset.peer = label;
    const sheet = sheets.get(caret.pageIndex);
    if (!sheet) {if (!line.hidden) line.hidden = true;}
    else {
      // viewportPoint projected back to fixed screen coordinates.
      const cx = sheet.rect.left - borderX + caret.x*sheet.zoom;
      const cy = sheet.rect.top - borderY + caret.y*sheet.zoom, h = caret.height*sheet.zoom;
      const hidden = cy < view.top || cy+h >= view.bottom || cx < view.left || cx >= view.right;
      if(line.hidden!==hidden)line.hidden=hidden;
      if (!line.hidden) {
        // Names belong in the gutter, never over text. On narrow screens
        // the color-matched roster below the viewport owns the label.
        const gutter = sheet.rect.right + 6;
        const docked = hostRoom && gutter + 154 > view.right - 16;
        const x = hostRoom ? gutter : Math.max(view.left, Math.min(cx-2, view.right-154));
        const below = cy-view.top < 50;
        let y = below ? cy+h+5 : cy-29;
        while (labels.some(box => Math.abs(box.x-x)<154 && Math.abs(box.y-y)<19)) y += below ? 19 : -19;
        y = Math.max(view.top, Math.min(y, view.bottom-18));
        if (hostRoom) {
          const hide = docked || labels.some(box => Math.abs(box.y-y)<19);
          if (line.hasAttribute('data-docked') !== hide) line.toggleAttribute('data-docked', hide);
          if (!hide) labels.push({x,y});
        } else labels.push({x,y});
        const dx=(x-cx-2)+'px',dy=(y-cy)+'px';
        if(line.style.getPropertyValue?.('--dx')!==dx)line.style.setProperty('--dx',dx);
        if(line.style.getPropertyValue?.('--dy')!==dy)line.style.setProperty('--dy',dy);
      }
      line.style.left = cx+'px';
      line.style.top = cy+'px';
      line.style.height = h+'px';
    }
    for (const box of boxes) {
      const page = sheets.get(box.pageIndex);
      if (!page) continue;
      const {rect, zoom} = page;
      const x = rect.x+box.x*zoom, y = rect.y+box.y*zoom;
      const left = Math.max(x, view.left), top = Math.max(y, view.top);
      const w = Math.min(x+box.width*zoom, view.right)-left, h = Math.min(y+box.height*zoom, view.bottom)-top;
      if (!(w>0 && h>0)) continue;
      const id = 'co-ink-'+index++, ink = document.getElementById(id) ?? document.createElement('i');
      if (!ink.id) {ink.id = id; target.append(ink);}
      const key = [left,top,w,h,actor].join('/');
      if (ink.dataset.stamp !== key) {
        ink.dataset.stamp = key;
        ink.dataset.actor = actor;
        ink.style.cssText = 'position:fixed;pointer-events:none;z-index:29;opacity:.21;border-radius:2px;left:'+left+
          'px;top:'+top+'px;width:'+w+'px;height:'+h+'px;background:'+inks[actor.charCodeAt(0)-65];
      }
    }
  }
  for (const line of target.querySelectorAll('span')) if (!visible.has(line.textContent!)) line.remove();
  for (const ink of target.querySelectorAll('i')) if (Number(ink.id.slice(7)) >= index) ink.remove();
}
