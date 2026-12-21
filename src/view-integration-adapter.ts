import {registerTransferView} from "./ai-integration/view-transfer.js";
import { editorSequencePrefix, editorSequenceTakesKey } from "./editor-key-sequence.js";
import {firstPageBelow} from './active-workset.js';
import { StalePointerTarget } from "./interaction.js";
import { editorChanged } from "./editor-state-adapter.js";
import { tableGuideState,setTableGuideMode,type TableGuideMode } from "./table-guides.js";
import { TouchIntent } from './touch-intent.js';
import {mountTouchSelectionHandles} from './touch-selection.js';
import {pointerTextRange} from './pointer-text-selection.js';
import {noteAtPoint} from './notes.js';
import {copy} from './model.js';
import { setViewMarker, toggleViewMarker, viewMarkerState } from "./view-markers.js";
import { isPageChrome } from "./page-layers.js";
import { isWindowsScreenStep } from "./hancom-web-shortcuts.js";
// D integration only; the A controller is pinned to 9833d714.
import {
  mountViewMenu,
  pagePoint,
  pageScale,
  viewportPoint,
} from "./integration/a-view-menu.js";
import type { FileLifecycle } from "./file-lifecycle.js";

const connections = new WeakMap<Document, { files: FileLifecycle }>();
export function connectViewIntegration(
  files: FileLifecycle,
  document: Document,
) {
  const existing = connections.get(document);
  if (existing) {
    existing.files = files;
    return;
  }
  const pages = document.getElementById("pages"),
    viewport = document.getElementById("viewport"),
    sidebar = document.querySelector<HTMLElement>("aside"),
    input = document.getElementById("input");
  const window = document.defaultView;
  if (!pages || !viewport || !sidebar || !input || !window) return;
  let pageObserver: MutationObserver | undefined;
  const connection = { files };
  connections.set(document, connection);
  let composing = false,
    pointerId: number | null = null;
  let root = document.getElementById("view-menu") as HTMLDetailsElement | null;
  if (!root) {
    const nav = document.querySelector("header nav, #workspace-quickbar nav");
    if (!nav) return;
    root = document.createElement("details");
    root.id = "view-menu";
    const summary = document.createElement("summary");
    summary.textContent = "보기";
    const panel = document.createElement("div");
    panel.dataset.viewPanel = "";
    panel.setAttribute("aria-label", "문서 보기 명령");
    // Host the unchanged A controller without editing A's HTML or stylesheet.
    root.style.position = "relative";
    Object.assign(panel.style, {
      position: "absolute",
      right: "0",
      zIndex: "20",
      background: "white",
      minWidth: "260px",
      padding: "8px",
    });
    root.append(summary, panel);
    nav.append(root);
  }
  const viewStatus = document.getElementById("view-status") ?? document.createElement("span");
  if (!viewStatus.isConnected) {
    viewStatus.id = "view-status";
    viewStatus.setAttribute("role", "status");
    root.after(viewStatus);
  }
  // Keep the guard live through dialog insertion/removal and open/close. The
  // browser-maintained tag collection avoids rescanning the document SVG tree.
  const dialogs = document.getElementsByTagName("dialog");
  const modal = () => {
    for (let i = 0; i < dialogs.length; i++)
      if (dialogs[i].hasAttribute("open")) return true;
    return false;
  };
  const blocked = () =>
    viewBlocked(
      connection.files,
      composing,
      modal(),
      pages.getElementsByClassName("page").length,
    );
  const locate = () => {
    const f = connection.files;
    const prepared = f.editor.presentationCursorRect();
    // Only the current synchronous, fully validated F5 presentation can
    // supply a rect. Scroll/modal and unproved paths keep fresh capture.
    if (!prepared && !f.editor.clickedTableDisplay()) f.editor.capture(true);
    const rect = prepared ?? f.editor.cursorRect();
    const page = pages.querySelector<HTMLElement>(
      `.page[data-page="${rect.pageIndex}"]`,
    );
    if (!page) throw Error("선택 쪽이 아직 렌더되지 않았습니다.");
    return { rect, page, selectionPage: rect.pageIndex };
  };
  // Within one view publication the IME anchor and selection page consume
  // the same validated current rect. Failure is shared only in that call.
  type Located = ReturnType<typeof locate>;
  const readLocation = (): Located | null => { try { return locate(); } catch { return null; } };
  const inputPosition = (reveal = false, location = readLocation) => {
    // ui.ts positions the native IME anchor at the isolated preview caret.
    if (input.dataset.imePreview === "true") return false;
    try {
      const current = location();
      if (!current) return false;
      const { rect, page } = current, point = viewportPoint(page, viewport, rect.x, rect.y);
      input.style.left = `${point.x}px`;
      input.style.top = `${point.y}px`;
      if (reveal) {
        const height = rect.height * point.scale;
        if (point.y < viewport.scrollTop + 16)
          viewport.scrollTop = Math.max(0, point.y - 16);
        else if (
          point.y + height >
          viewport.scrollTop + viewport.clientHeight - 16
        )
          viewport.scrollTop = point.y + height - viewport.clientHeight + 16;
        if (point.x < viewport.scrollLeft) viewport.scrollLeft = point.x;
        else if (point.x > viewport.scrollLeft + viewport.clientWidth - 16)
          viewport.scrollLeft = point.x - viewport.clientWidth + 16;
      }
      return true;
    } catch {
      /* Invalid paths are already reported by the existing state adapter. */
      return false;
    }
  };
  // Ruler is absent from the product UI. Do not mount a hidden projection or
  // acquire page geometry for it on every edit/scroll/view refresh.
  const setGuides = (mode: TableGuideMode) => {
    const f = connection.files;
    const nativeGuides = viewMarkerState(f.adapter, "transparent-borders") === true;
    if (nativeGuides) setViewMarker(f.adapter, "transparent-borders", false);
    setTableGuideMode(f.editor, mode);
    f.ui.change(nativeGuides);
    root!.open = false;
    input.focus({preventScroll:true});
  };
  const view = mountViewMenu(
    root,
    pages,
    viewport,
    sidebar,
    blocked,
    () => {
      connection.files.ui.change(false);
      inputPosition();
      publish();
    },
    () => {
      inputPosition(true);
      input.focus({ preventScroll: true });
      publish();
    },
    {
      read: id => id==="transparent-borders"?tableGuideState(connection.files.editor).mode!=="hidden":viewMarkerState(connection.files.adapter, id),
      toggle: id => {
        if (id === "transparent-borders") {
          setGuides(tableGuideState(connection.files.editor).mode === "hidden" ? "all" : "hidden");
          return;
        }
        const f = connection.files, current = viewMarkerState(f.adapter, id);
        if (current === undefined) throw Error("현재 Core/SVG 표시 연결 미지원");
        toggleViewMarker(f.adapter, id);
        f.ui.change(true); // Existing full SVG render; no document mutation.
        root!.open = false;
        input.focus({preventScroll: true});
      },
      error: error => connection.files.ui.error(error),
    },
    undefined,
    {read:()=>tableGuideState(connection.files.editor),set:setGuides},
    () => {
      const a = connection.files.adapter;
      return a.scope === "edit" && !a.documentLocked && !a.viewerOnlyReason
        ? readLocation()?.selectionPage : undefined;
    },
  );
  registerTransferView({viewport,zoom:()=>view.zoom(),setZoom:value=>view.setZoom(value)});
  // Browser pinch/modified wheel is document zoom only while over its surface.
  // Regular wheel scroll and gestures outside the viewport remain browser-owned.
  viewport.addEventListener("wheel", event => {
    if (!event.ctrlKey && !event.metaKey || !event.cancelable) return;
    event.preventDefault();
    if (!blocked() && Number.isFinite(event.deltaY) && event.deltaY !== 0)
      view.setZoom(event.ctrlKey
        ? (Math.round(view.zoom() * 100) - Math.sign(event.deltaY) * 5) / 100
        : view.zoom() * Math.exp(-Math.max(-100, Math.min(100, event.deltaY)) * .01));
  }, {passive: false});
  let gestureZoom: number | undefined;
  viewport.addEventListener("gesturestart", event => {
    if (!event.cancelable) return;
    event.preventDefault(); gestureZoom = blocked() ? undefined : view.zoom();
  }, {passive: false});
  viewport.addEventListener("gesturechange", event => {
    if (!event.cancelable) return;
    event.preventDefault(); const factor = (event as Event & {scale?: number}).scale;
    if (gestureZoom !== undefined && !blocked() && typeof factor === "number" && factor > 0)
      view.setZoom(gestureZoom * factor);
  }, {passive: false});
  viewport.addEventListener("gestureend", event => {
    if (event.cancelable) event.preventDefault();
    gestureZoom = undefined;
  }, {passive: false});
  const publishLocation = (location = readLocation) => connection.files.adapter.withUpdateReads(() => {
    const top = viewport.getBoundingClientRect().top + viewport.clientTop + 24;
    // Keep the original first-visible/last-page rule. The selected page's
    // box also supplies the scale in this synchronous, read-only phase.
    const first = firstPageBelow(pages, top);
    // The last-page fallback can be unmeasurable in a hidden host panel.
    const visible = first?.rect.width ? first.page : undefined, visibleRect = first?.rect;
    const selected = location()?.selectionPage ?? null;
    const adapter = connection.files.adapter;
    const selectionPage = selected !== null && adapter.scope === "edit" &&
      !adapter.documentLocked && !adapter.viewerOnlyReason ? String(selected + 1) : undefined;
    if (viewStatus.dataset.viewSelectionPage !== selectionPage) {
      if (selectionPage === undefined) delete viewStatus.dataset.viewSelectionPage;
      else viewStatus.dataset.viewSelectionPage = selectionPage;
    }
    const state = JSON.stringify({
      documentId: adapter.documentId,
      pageCount: adapter.pageCount,
      renderedPages: pages.children.length,
      visiblePage: visible ? Number(visible.dataset.page) : null,
      selectionPage: selected,
      scale: visible ? pageScale(visible, visibleRect) : null,
      busy: blocked(),
    });
    if (document.documentElement.dataset.rhwpViewState !== state)
      document.documentElement.dataset.rhwpViewState = state;
  });
  const publish = () => publishLocation();
  const refresh = () => connection.files.adapter.withUpdateReads(() => {
    // The synchronous editor-state projection below reads the current tree.
    // Consume only mutations already pending before that read. Later changes
    // (including deferred pages) remain observable; no geometry is cached.
    // Composition keeps its established preview/anchor refresh order. The
    // measured optimization is limited to committed, non-composing input.
    if (!composing && !connection.files.adapter.transientEdit)
      pageObserver?.takeRecords();
    view.refresh();
    let observed: Located | null | undefined;
    const location = () => observed === undefined ? (observed = readLocation()) : observed;
    inputPosition(false, location);
    publishLocation(location);
  });
  document.addEventListener("rhwp:editor-state", event => {
    if (editorChanged(event,"document","selection","format","admission")) refresh();
  });
  new MutationObserver(refresh).observe(document.body, {
    subtree: true, attributes: true, attributeFilter: ["open"],
  });
  // Scroll and the IME anchor use viewport geometry, while the status needs
  // the selection page. One native location suffices within this callback.
  let revealed = 0;
  const revealAndPublish = () => {
    const current = readLocation();
    const positioned = inputPosition(true, () => current);
    publishLocation(() => current);
    if (positioned) revealed++;
    return positioned;
  };
  document.addEventListener("rhwp:reveal-selection", event => {
    const onReveal = (event as CustomEvent<{onReveal?:()=>void}>).detail?.onReveal;
    if (revealAndPublish() && typeof onReveal === "function") onReveal();
  });
  viewport.addEventListener("scroll", publish, { passive: true });
  pageObserver = new MutationObserver((records) => {
    // Caret/highlight and owner-registered absolute page chrome do not change
    // page geometry. Handle replacement otherwise schedules another full view
    // projection after every drained SVG. Keep real page/SVG and unknown-node
    // changes fresh, including records mixed with registered chrome.
    if (records.some(record => {
      const target = record.target.nodeType === 1 ? record.target as Element : record.target.parentElement;
      const changed = [...record.addedNodes, ...record.removedNodes];
      if (target?.matches('#pages > .page') && changed.length &&
          changed.every(node => node.nodeType === 1 && isPageChrome(target, node as Element))) return false;
      return !target?.closest('#pages > .page > .overlay');
    })) refresh();
  });
  pageObserver.observe(pages, {
    childList: true,
    subtree: true,
  });
  const point = (e: Pick<PointerEvent, "clientX" | "clientY">, extend: boolean, start = false, focusInput = true, scopedClick = false) => {
    const targetAtPointer=()=>document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>('.page');
    const target=targetAtPointer();
    if (!target || !pages.contains(target)) return false;
    const {adapter,editor}=connection.files;
    const painted=target.querySelector(':scope > svg');
    const native=adapter.doc, id=adapter.documentId, rev=adapter.revision, selection=editor.currentSelectionGeneration;
    const select=(page:HTMLElement)=>{
      const p=pagePoint(page,e.clientX,e.clientY);
      editor.pointer(Number(page.dataset.page),p.x,p.y,extend,start);
      connection.files.ui.change(false);
      inputPosition();
    };
    try {
      if (start && scopedClick && !extend) {
        const p = pagePoint(target,e.clientX,e.clientY);
        const note = noteAtPoint(adapter,Number(target.dataset.page),p.x,p.y);
        if (note) {
          stopPointer();
          document.dispatchEvent(new CustomEvent('rhwp:edit-note-at',{detail:note}));
          return null;
        }
      }
      try {
        if(scopedClick&&connection.files.ui.clickTableScope)connection.files.ui.clickTableScope(target,e,()=>select(target));
        else select(target);
      } catch(error) {
        if(!(error instanceof StalePointerTarget))throw error;
        // A refreshed SVG can retire the optional table-click witness before
        // selection installs. Only retry a fresh hit for the same press.
        const current=connection.files.adapter===adapter&&connection.files.editor===editor&&
          adapter.doc===native&&adapter.documentId===id&&adapter.revision===rev&&editor.currentSelectionGeneration===selection;
        const fresh=current&&scopedClick&&start&&!extend?targetAtPointer():undefined;
        const freshSvg=fresh?.querySelector(':scope > svg');
        if(!fresh||!freshSvg||freshSvg===painted||fresh.parentElement!==pages||
           fresh.dataset.page!==target.dataset.page||document.fonts.status!=='loaded'||blocked()||
           fresh.matches('[data-render-pending],[data-ime-canvas],[data-resize-canvas]')){stopPointer();return null;}
        try { select(fresh); }
        catch(retry){if(retry instanceof StalePointerTarget){stopPointer();return null;}throw retry;}
      }
      if(focusInput)input.focus({preventScroll:true});
    } catch(error) {
      stopPointer();
      connection.files.ui.error(error);
      return null;
    }
    return true;
  };
  // A stationary pointer produces no pointermove. Keep the existing exact
  // hit/owner path active while scrolling; never manufacture an endpoint.
  let edgeFrame = 0, edgeTime = 0;
  let drag: { x: number; y: number; documentId: string; revision: number; selection: string; click: boolean } | undefined;
  const pauseEdge = () => {
    if (edgeFrame) window.cancelAnimationFrame(edgeFrame);
    edgeFrame = edgeTime = 0;
  };
  const stopPointer = () => { pauseEdge(); pointerId = null; drag = undefined; };
  const currentDrag = () => !!drag && !blocked() && !document.hidden &&
    drag.documentId === connection.files.adapter.documentId &&
    drag.revision === connection.files.adapter.revision &&
    drag.selection === JSON.stringify(connection.files.editor.selection);
  const edgeVelocity = () => {
    if (!drag) return 0;
    const r = viewport.getBoundingClientRect();
    const left = r.left + viewport.clientLeft, top = r.top + viewport.clientTop;
    const bottom = top + viewport.clientHeight;
    if (drag.x < left || drag.x >= left + viewport.clientWidth) return 0;
    const band = Math.min(48, viewport.clientHeight / 4);
    if (drag.y < top + band) return -900 * Math.min(1, (top + band - drag.y) / band);
    if (drag.y > bottom - band) return 900 * Math.min(1, (drag.y - bottom + band) / band);
    return 0;
  };
  const edgeStep = (now: number) => {
    edgeFrame = 0;
    if (!currentDrag()) { stopPointer(); return; }
    const velocity = edgeVelocity(), previous = viewport.scrollTop;
    const elapsed = Math.min(50, Math.max(0, now - edgeTime)); edgeTime = now;
    if (!velocity || velocity < 0 && previous <= 0 ||
        velocity > 0 && previous >= viewport.scrollHeight - viewport.clientHeight) { pauseEdge(); return; }
    viewport.scrollTop += velocity * elapsed / 1000;
    // The first frame timestamp may precede queueEdge's clock; fractional
    // scroll writes may also round to zero. Neither is a document boundary.
    if (viewport.scrollTop !== previous) {
      const r = viewport.getBoundingClientRect(), top = r.top + viewport.clientTop;
      const d = drag!;
      d.click = false;
      // Clamp only viewport coordinates, not Core addresses. Page gaps keep the
      // last valid endpoint until the next real page passes under the pointer.
      point({clientX: d.x, clientY: Math.max(top + 1, Math.min(top + viewport.clientHeight - 1, d.y))}, true);
      if (drag !== d) return;
      d.selection = JSON.stringify(connection.files.editor.selection);
    }
    edgeFrame = window.requestAnimationFrame(edgeStep);
  };
  const queueEdge = () => {
    if (!edgeVelocity()) { pauseEdge(); return; }
    if (!edgeFrame) { edgeTime = window.performance.now(); edgeFrame = window.requestAnimationFrame(edgeStep); }
  };
  const touch = new TouchIntent();
  const touchKey = () => `${connection.files.adapter.documentId}:${connection.files.adapter.revision}:${viewport.scrollLeft}:${viewport.scrollTop}:${viewport.clientWidth}:${viewport.clientHeight}:${view.zoom()}`;
  let tapRelease: { x: number; y: number; key: string; focus: boolean } | undefined;
  let holdTimer: number | undefined;
  const clearHold = () => { if (holdTimer !== undefined) window.clearTimeout(holdTimer); holdTimer = undefined; };
  const captureTouch = () => ({documentId:connection.files.adapter.documentId,revision:connection.files.adapter.revision,
    ...connection.files.editor.captureEditingState(),selecting:touch.selecting});
  let downBefore: ReturnType<typeof captureTouch> | undefined;
  let tapRestore: {before:ReturnType<typeof captureTouch>;after:string} | undefined;
  const selectionStamp = () => JSON.stringify(connection.files.editor.selection);
  let touchDocument = connection.files.adapter.documentId;
  let lastPagePointerWasTouch = false;
  window.addEventListener('pointerdown',e=>{
    lastPagePointerWasTouch=e.pointerType==='touch'&&e.target instanceof Node&&pages.contains(e.target);
  },true);
  const blockTouchCompatibilityClick = (e: MouseEvent) => {
    // Compatibility mouse events cannot re-enter body/table double-click
    // editing after a touch zoom. A real mouse pointerdown clears this latch.
    if(lastPagePointerWasTouch&&e.target instanceof Node&&pages.contains(e.target)){
      e.preventDefault();e.stopImmediatePropagation();
    }
  };
  window.addEventListener('dblclick', blockTouchCompatibilityClick, true);
  window.addEventListener('click', e => { if (e.detail === 3) blockTouchCompatibilityClick(e); }, true);
  const handles = mountTouchSelectionHandles(document,connection.files.editor,viewport,pages,{
    active:()=>touch.selecting,blocked,changed:()=>connection.files.ui.change(false),error:e=>connection.files.ui.error(e),
  });
  const touchMode = () => {pages.toggleAttribute('data-touch-selection', touch.selecting);handles.refresh();};
  const cancelContact = () => {clearHold();touch.cancel();tapRelease=undefined;tapRestore=undefined;downBefore=undefined;};
  const resetTouch = () => {cancelContact();touch.reset();touchMode();};
  const selectTouchWord = (x: number, y: number) => {
    const page = document.elementFromPoint(x,y)?.closest<HTMLElement>('.page');
    if (!page || !pages.contains(page) || page.hasAttribute('data-render-pending')) return false;
    const at = pagePoint(page,x,y), f = connection.files;
    const range = pointerTextRange(f.adapter,Number(page.dataset.page),at.x,at.y,'touch-word');
    if (!range) return false;
    f.editor.selectPointerRange(range[0],range[1]);
    touch.selecting = true;
    touchMode();
    f.ui.change(false);
    inputPosition();
    handles.refresh();
    document.dispatchEvent(new Event('rhwp:touch-selection'));
    return true;
  };
  document.addEventListener('rhwp:editor-state', () => {
    if (touchDocument !== connection.files.adapter.documentId) {
      touchDocument = connection.files.adapter.documentId; resetTouch();
    }
  });
  pages.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch') { resetTouch(); return; }
    clearHold();tapRelease=undefined;downBefore=undefined;
    if (!e.isPrimary || blocked()) { cancelContact(); return; }
    const key=touchKey();
    if(!touch.start(e.pointerId,e.clientX,e.clientY,e.timeStamp,key)){cancelContact();return;}
    downBefore=captureTouch();const origin=selectionStamp(),x=e.clientX,y=e.clientY,id=e.pointerId;
    // One finite stationary-contact timer. No focus/value/native-input mutation
    // from this callback; release still owns permitted keyboard activation.
    holdTimer=window.setTimeout(()=>{
      holdTimer=undefined;
      if(blocked()||document.hidden||document.fonts.status==='loading'||selectionStamp()!==origin||
          !touch.isCurrent(id,touchKey())||!touch.hold(id,window.performance.now(),touchKey()))return;
      tapRestore=undefined;
      try {
        if(!selectTouchWord(x,y))touch.rejectHold();
      }catch(error){touch.rejectHold();touchMode();connection.files.ui.error(error);}
    },520);
  },true);
  window.addEventListener('pointermove',e=>{
    if(e.pointerType!=='touch')return;
    // Moving on the page is native pan, including while a range is visible.
    // Only the separately mounted handles capture a selection extension.
    if(touch.move(e.pointerId,e.clientX,e.clientY)){clearHold();tapRestore=undefined;}
  },{capture:true,passive:true});
  window.addEventListener('pointerup',e=>{
    if(e.pointerType!=='touch')return;
    clearHold();
    const before=downBefore;downBefore=undefined;
    const result=blocked()?(touch.cancel(),'none'):touch.end(e.pointerId,e.clientX,e.clientY,e.timeStamp,touchKey());
    if(result==='none'){tapRestore=undefined;return;}
    if(e.cancelable)e.preventDefault();
    if(result==='held'){
      if(touch.selecting)tapRelease={x:e.clientX,y:e.clientY,key:touchKey(),focus:false};
      touchMode();return;
    }
    if(result==='double-tap'){
      const restore=tapRestore;tapRestore=undefined;
      try {
        if(selectTouchWord(e.clientX,e.clientY)){
          tapRelease={x:e.clientX,y:e.clientY,key:touchKey(),focus:false};
          return;
        }
      } catch(error) { resetTouch(); connection.files.ui.error(error); return; }
      if(restore&&restore.before.documentId===connection.files.adapter.documentId&&
          restore.before.revision===connection.files.adapter.revision&&restore.after===selectionStamp()){
        const f=connection.files,old=restore.before;
        f.editor.restoreEditingState(copy(old));touch.selecting=old.selecting;
      }
      view.toggleTouchWidth();touchMode();
      tapRelease={x:e.clientX,y:e.clientY,key:touchKey(),focus:false};return;
    }
    input.focus({preventScroll:true});
    if(point(e,false,true)!==true){resetTouch();return;}
    touch.acceptTap();touchMode();
    if(before)tapRestore={before,after:selectionStamp()};
    tapRelease={x:e.clientX,y:e.clientY,key:touchKey(),focus:true};root!.open=false;
    document.dispatchEvent(new Event('rhwp:touch-caret'));
  },true);
  window.addEventListener('touchend',e=>{
    const tap=tapRelease;tapRelease=undefined;
    if(!tap||blocked()||tap.key!==touchKey()||e.touches.length||e.changedTouches.length!==1)return;
    const t=e.changedTouches[0];if(Math.hypot(t.clientX-tap.x,t.clientY-tap.y)>10)return;
    if(e.cancelable)e.preventDefault();if(tap.focus)input.focus({preventScroll:true});
  },{capture:true,passive:false});
  window.addEventListener('pointercancel',e=>{if(e.pointerType==='touch')cancelContact();},true);
  pages.addEventListener('contextmenu',e=>{
    // Suppress the browser/custom right-click callout only for an active touch
    // hold; actual desktop right-click still uses its unchanged menus.
    if(touch.active()||(e as PointerEvent).pointerType==='touch'){
      e.preventDefault();e.stopImmediatePropagation();
    }
  },true);
  window.addEventListener('keydown',e=>{if(e.key==='Escape')resetTouch();else cancelContact();},true);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelContact();});
  // Keyboard appearance changes the visual viewport without changing Core or
  // selection. Reveal only the focused live caret; never refocus on resize.
  const revealMobileCaret = () => {
    if (document.activeElement !== input || composing || modal() ||
        connection.files.editor.selection.kind !== "caret") return;
    const v = window.visualViewport;
    if (!v || Math.abs(v.scale - 1) >= .05 || !inputPosition()) return;
    const r = input.getBoundingClientRect();
    const visible = viewport.getBoundingClientRect();
    const tools = document.getElementById("mobile-edit-tools");
    const choices = document.getElementById("mobile-edit-choices");
    const toolbar = tools && !tools.hidden ? (choices && !choices.hidden ? choices : tools) : undefined;
    const bottom = Math.min(v.offsetTop + v.height, visible.bottom,
      toolbar?.getBoundingClientRect().top ?? Infinity);
    const top = Math.max(v.offsetTop, visible.top + viewport.clientTop);
    if (bottom - top <= 32) return;
    if (r.bottom > bottom - 16) viewport.scrollTop += r.bottom - (bottom - 16);
    else if (r.top < top + 16) viewport.scrollTop -= top + 16 - r.top;
  };
  window.visualViewport?.addEventListener('resize', () => {
    // Window resizing (including scrollbar changes) must keep the viewed
    // page, even if a menu restored focus to an off-screen text input.
    // A touch keyboard can also shrink the layout viewport on tablets.
    if (document.body.hasAttribute('data-mobile-editing')) return;
    const visual = window.visualViewport;
    if (visual && (Math.round(visual.height) < document.documentElement.clientHeight ||
        window.matchMedia('(pointer: coarse)').matches)) revealMobileCaret();
  });
  document.addEventListener('rhwp:mobile-keyboard-layout', revealMobileCaret);
  pages.addEventListener(
    "pointerdown",
    (e) => {
      if (e.pointerType === 'touch') return;
      if (e.button !== 0 || !e.isPrimary) return;
      if (blocked()) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      const pointed = point(e,e.shiftKey,true,true,e.isTrusted&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&!e.altKey);
      if (pointed === false) return;
      // Capture replaces the legacy unscaled handler, so forward A's outside
      // click dismissal explicitly before stopping the bubbling event.
      root!.open = false;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (pointed === null) return;
      pointerId = e.pointerId;
      drag = {x: e.clientX, y: e.clientY, documentId: connection.files.adapter.documentId,
        revision: connection.files.adapter.revision, selection: JSON.stringify(connection.files.editor.selection),
        click: e.isTrusted && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey};
      queueEdge();
    },
    true,
  );
  window.addEventListener(
    "pointermove",
    (e) => {
      if (pointerId !== e.pointerId) return;
      if (!(e.buttons & 1) || !currentDrag()) { stopPointer(); return; }
      e.preventDefault();
      e.stopImmediatePropagation();
      if (drag) drag.click = false;
      point(e, true);
      if (drag) { drag.x = e.clientX; drag.y = e.clientY;
        drag.selection = JSON.stringify(connection.files.editor.selection); queueEdge(); }
    },
    true,
  );
  const endPointer = (e: PointerEvent) => {
    if (pointerId !== e.pointerId) return;
    const revealClick = e.type === "pointerup" && e.isTrusted && drag?.click && currentDrag();
    stopPointer();
    if (!revealClick || document.activeElement !== input) return;
    const selection = connection.files.editor.selection;
    if (selection.kind !== "caret" || selection.focus.kind !== "body") return;
    // A margin click may select a body line outside the current viewport.
    // Reveal the already-painted caret after the click, without reselecting.
    const caret = pages.querySelector(".page > .overlay > .caret");
    if (!caret) return;
    const r = caret.getBoundingClientRect();
    const top = viewport.getBoundingClientRect().top + viewport.clientTop;
    if (r.top < top || r.bottom > top + viewport.clientHeight) inputPosition(true);
  };
  window.addEventListener("pointerup", endPointer, true);
  window.addEventListener("pointercancel", endPointer, true);
  window.addEventListener("pointerout", e => {
    if (pointerId === e.pointerId && !e.relatedTarget &&
        (e.clientX < 0 || e.clientY < 0 || e.clientX >= window.innerWidth || e.clientY >= window.innerHeight)) stopPointer();
  }, true);
  // Dismissing the keyboard/control focus ends a double-tap sequence, but must
  // not discard an existing deliberate range while its controls are in use.
  input.addEventListener("blur", () => { stopPointer(); cancelContact(); });
  window.addEventListener("blur", () => { stopPointer(); cancelContact(); });
  window.addEventListener("pointerdown", () => { stopPointer(); }, true);
  document.addEventListener("visibilitychange", () => { if (document.hidden) stopPointer(); });
  window.addEventListener("keydown", stopPointer, true);
  window.addEventListener(
    "compositionstart",
    (e) => {
      // A local form's start/end cannot acquire OR release body composition.
      if (e.target !== input) return;
      stopPointer();
      composing = true;
      refresh();
    },
    true,
  );
  window.addEventListener(
    "compositionend",
    (e) => {
      // A local form's start/end cannot acquire OR release body composition.
      if (e.target !== input) return;
      composing = false;
      queueMicrotask(refresh);
    },
    true,
  );
  document.addEventListener("rhwp:view-sequence", event => {
    if (blocked()) return;
    const action = (event as CustomEvent<string | undefined>).detail;
    const button = root.querySelector<HTMLButtonElement>(`[data-view-action="${action}"]`);
    if (button && !button.disabled) button.click();
  });
  window.addEventListener(
    "keydown",
    (e) => {
      const target = e.target as HTMLElement | null;
      if (
        target !== input &&
        target?.closest("input,textarea,select,[contenteditable=true],#body-context-menu")
      )
        return;
      if (view.key(e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      // A plain character (including Space) in a text selection/caret belongs
      // to the native textarea. A capture-phase microtask can run before its
      // default editing action; do not move the input anchor or force a Core
      // location read from that keydown. The existing input listener below
      // reveals/publishes after the actual edit. Command keys and platform
      // preedit keep their existing paths.
      const selection = connection.files.editor.selection;
      const nativeTextKey = (selection.kind === "caret" || selection.kind === "text") &&
        e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey &&
        !e.isComposing && e.keyCode !== 229 && !e.getModifierState("AltGraph");
      // Modifier-only keydown must not reveal the anchor before Shift-click.
      const modifierKey = ["Shift", "Control", "Alt", "Meta", "AltGraph"].includes(e.key);
      // Plain text deletion and paragraph splits reveal the resulting caret
      // from the command handler. Revealing the old one can force layout before the edit.
      const editableDelete = (e.key === "Backspace" || e.key === "Delete") &&
        e.cancelable && !composing && connection.files.adapter.scope === "edit" &&
        !connection.files.adapter.documentLocked && !connection.files.adapter.viewerOnlyReason;
      const textEditKey = (e.key === "Enter" || editableDelete) && (selection.kind === "caret" || selection.kind === "text") &&
        !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey &&
        !e.isComposing && e.keyCode !== 229 && !e.getModifierState("AltGraph");
      // Screen paging owns reveal after the command. Revealing the previous
      // caret here would reset the scroll before crossing a blank paper area.
      // A command chord has no caret motion until its command runs. Revealing
      // the caret on the prefix alone loses the viewport before view fitting.
      if (target === input && e.ctrlKey && !modifierKey &&
          (editorSequencePrefix(e) === "Ctrl+G" || editorSequenceTakesKey(input, e))) return;
      if (target === input && !nativeTextKey && !textEditKey && !modifierKey && !isWindowsScreenStep(e) && !blocked())
        queueMicrotask(revealAndPublish);
    },
    true,
  );
  let nativeInputReveal: { event: InputEvent; before: number } | undefined;
  input.addEventListener("input", event => {
    // Record the exact browser event before the editor handles it. A
    // committed plain insertion already reveals from the safe command path.
    if (event.bubbles && event.isTrusted && event.inputType === "insertText" && !event.isComposing && !composing)
      nativeInputReveal = {event, before:revealed};
  }, true);
  input.addEventListener("input", event => {
    if (nativeInputReveal?.event !== event) queueMicrotask(revealAndPublish);
  });
  document.addEventListener("input", event => {
    const observed = nativeInputReveal;
    if (!observed || observed.event !== event || event.target !== input) return;
    nativeInputReveal = undefined;
    if (observed.before === revealed) queueMicrotask(revealAndPublish);
  });
  refresh();
}

export function viewBlocked(
  files: FileLifecycle,
  composing: boolean,
  modal: boolean,
  renderedPages: number,
) {
  // Viewing remains available in readonly documents; incomplete DOM is not Core.
  return (
    files.busy ||
    composing ||
    modal ||
    renderedPages !== files.adapter.pageCount
  );
}
