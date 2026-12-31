import {activeWorkset} from "./active-workset.js";
import { prepareScreenPageReceipt, type ScreenPageReceipt } from "./screen-page-receipt.js";
import type { RhwpAdapter } from "./adapter.js";
import { hftPaintFamilies } from "./font-provider.js";
import { renderHftSvg } from "./hft-paint.js";
import {hasPageLayers} from './page-layers.js';
import { forgetSvgTextSource } from "./svg-text-region.js";
import { releasePaintedGlyphs } from "./selection-display.js";
import { createPageSvg, forgetPageTemplates } from "./svg-page.js";
import { projectControlLabels } from "./control-label-presentation.js";
import { updateHangulSvgText } from "./svg-text-update.js";
import { updateSvgTextRegion } from './svg-text-region.js';
import { paragraphOnlyMarkers, separateSpaceMarkers, projectParagraphMarks, viewMarkerState } from "./view-markers.js";

/** Apply identical screen marker policy to normal and speculative SVGs. */
export function projectScreenPageMarkers(svg:SVGSVGElement, adapter:RhwpAdapter, page:number, paragraphOnly=paragraphOnlyMarkers(adapter)){
  separateSpaceMarkers(svg,paragraphOnly);
  projectParagraphMarks(svg,adapter.presentationDpi());
  projectControlLabels(svg,adapter,page);
}

type RenderedPage = {
  doc: RhwpAdapter["doc"]; documentId: string; page: number; fontRevision: number;
  markup: string;
  paragraphOnly: boolean; controlCodes: boolean; width: number; height: number;
  svg: SVGSVGElement; observer: MutationObserver; dirty: boolean; receipt?: ScreenPageReceipt;
};

// Allocate the observer outside renderPage. Its callback must not share
// a lexical environment with the previous page, its proof or its DOM.
function observePage(surface: Omit<RenderedPage, "observer">): RenderedPage {
  const entry: RenderedPage = {
    ...surface,
    observer: new MutationObserver(() => { entry.dirty = true; }),
  };
  entry.observer.observe(entry.svg, { attributes: true, childList: true, characterData: true, subtree: true });
  return entry;
}

// Supplied only for currently visible pages in the established complete-layout
// ordinary SVG pass. No geometry, selection or editing permission is conveyed.
export type ScreenReceiptView = {pageCount: number; current: () => boolean};
type PagePresenterContext = {
  adapter: RhwpAdapter;
  document: Document;
  pages: HTMLElement;
  invalidateSelectionSvg: (svg: SVGSVGElement) => void;
};

// One UI-owned page cache. Scheduling and selection geometry stay with the caller.
export function createPagePresenter({adapter, document, pages, invalidateSelectionSvg}: PagePresenterContext) {
  const renderedPages = new WeakMap<HTMLElement, RenderedPage>();
  function renderPage(page: number, info: { width: number; height: number }, div: HTMLElement | undefined, fontRevision: number, reusePages: boolean, hangulUpdate = false, resizeCanvas = false, receiptView?: ScreenReceiptView) {
    return adapter.withUpdateReads(() => {
    const hftFaces = hftPaintFamilies(adapter);
    const controlCodes = viewMarkerState(adapter,'control-codes') === true;
    // Keep a composition surface through its commit; keyboard/range navigation restores SVG.
    // Enabled control labels require their SVG margin projection even when
    // paragraph marks happen to be off (e.g. a restored view state).
    if ((hangulUpdate || resizeCanvas) && !hftFaces.size && !controlCodes && viewMarkerState(adapter,'paragraph-marks')!==true) {
      let canvas = div?.querySelector<HTMLCanvasElement>(":scope > canvas");
      if (!canvas) {
        canvas = document.createElement("canvas");
        div = document.createElement("div");
        div.className = "page"; div.dataset.page = String(page);
        const overlay = document.createElement("div"); overlay.className = "overlay";
        div.append(canvas, overlay);
      }
      delete div!.dataset.imeCanvas;
      delete div!.dataset.resizeCanvas;
      if (resizeCanvas) div!.dataset.resizeCanvas = "true";
      else div!.dataset.imeCanvas = "true";
      canvas.style.display = "block";
      adapter.doc.renderPageToCanvasFilteredWithProfile(page, canvas, devicePixelRatio, "all", "screen");
      // Core rounds the bitmap outward. Do not shrink the rounded bitmap back
      // into fractional page dimensions: that resamples every glyph. Preserve
      // page geometry and clip only the extra blank edge pixels.
      if (canvas.width === Math.ceil(info.width * devicePixelRatio) &&
          canvas.height === Math.ceil(info.height * devicePixelRatio)) {
        canvas.style.width = `${canvas.width / devicePixelRatio}px`;
        canvas.style.height = `${canvas.height / devicePixelRatio}px`;
        canvas.style.clipPath = `inset(0 ${Math.max(0, canvas.width / devicePixelRatio - info.width)}px ${Math.max(0, canvas.height / devicePixelRatio - info.height)}px 0)`;
      } else {
        // The Core may cap extreme bitmap dimensions. Keep its established
        // scale behavior rather than guessing the normalization policy.
        canvas.style.width = `${info.width}px`; canvas.style.height = `${info.height}px`;
        canvas.style.clipPath = "";
      }
      div!.style.width = `${info.width}px`; div!.style.height = `${info.height}px`;
      div!.style.removeProperty("content-visibility");
      div!.style.removeProperty("visibility"); delete div!.dataset.renderPending;
      const current = pages.children[page];
      if (current !== div) { mount(div!, current); }
      return;
    }
    const cached = div && renderedPages.get(div);
    if (cached?.observer.takeRecords().length) cached.dirty = true;
    const previousReceipt = cached?.receipt;
    if (cached) cached.receipt = undefined; // A fallback or unrequested page never carries this proof forward.
    // Control label placement has additional browser-side layout inputs. Its
    // enabled mode stays on the established SVG+sanitizer route.
    const eligible = receiptView && div && div === pages.children[page] && div.isConnected &&
      !div.hasAttribute("data-render-pending") && !hangulUpdate && !resizeCanvas &&
      receiptView.current() && !controlCodes;
    const environment = eligible ? adapter.localBodyEnvironmentToken(true) : undefined;
    const paragraphOnly = paragraphOnlyMarkers(adapter);
    const previousIsMounted = eligible && cached && !cached.dirty && cached.doc === adapter.doc &&
      cached.documentId === adapter.documentId && cached.page === page && cached.fontRevision === fontRevision &&
      cached.width === info.width && cached.height === info.height && cached.paragraphOnly === paragraphOnly && cached.controlCodes === controlCodes &&
      hasPageLayers(div!, cached.svg);
    const decision = environment === undefined ? undefined : prepareScreenPageReceipt(adapter.doc, page,
      {key:JSON.stringify(["a-screen-svg-v1",fontRevision,adapter.presentationDpi(),
        document.defaultView?.devicePixelRatio,pages.style.zoom,paragraphOnly]),composing:false},
      previousIsMounted ? previousReceipt : undefined);
    const receiptCurrent = () => receiptView?.current() && adapter.localBodyEnvironmentToken(true) === environment;
    if (decision?.status === "reuse" && cached && previousIsMounted && receiptCurrent() && decision.pageCount === receiptView?.pageCount) {
      cached.receipt = decision.receipt;
      return; // Exact native witness for this same already sanitized mounted SVG.
    }
    const markup = renderHftSvg(adapter,page,adapter.doc.renderPageSvg(page),hftFaces);
    // The browser resolves font faces again on attached SVG text. Compare the
    // new Core drawing before retaining any ink, and retire measured geometry.
    const refreshFonts = cached && cached.fontRevision !== fontRevision &&
      activeWorkset(document) && document.fonts.status === "loaded" && !hangulUpdate && !resizeCanvas &&
      !controlCodes && !cached.controlCodes && !cached.dirty && cached.doc === adapter.doc &&
      cached.documentId === adapter.documentId && cached.page === page &&
      cached.width === info.width && cached.height === info.height && cached.paragraphOnly === paragraphOnly &&
      div === pages.children[page] && hasPageLayers(div, cached.svg);
    if (refreshFonts) invalidateSelectionSvg(cached.svg);
    // A page that previously had no projected labels can acquire its first
    // one on an edit. The presence of a label in the old DOM is not an
    // admission test for an incremental renderer.
    if (!controlCodes && div && cached && !cached.controlCodes && !cached.dirty && cached.doc === adapter.doc &&
        cached.documentId === adapter.documentId && cached.page === page && (cached.fontRevision === fontRevision || refreshFonts) &&
        cached.width === info.width && cached.height === info.height && hasPageLayers(div,cached.svg) &&
        cached.paragraphOnly === paragraphOnly && cached.markup !== markup &&
        updateSvgTextRegion(cached.svg, cached.markup, markup, paragraphOnly,
          fragment => createPageSvg(fragment, page, document, cached.svg))) {
      cached.markup = markup;
      cached.observer.takeRecords();
      invalidateSelectionSvg(cached.svg);
    }
    if (hangulUpdate && !controlCodes && div && cached && !cached.controlCodes && !cached.dirty && cached.doc === adapter.doc &&
        cached.documentId === adapter.documentId && cached.page === page && cached.fontRevision === fontRevision &&
        cached.width === info.width && cached.height === info.height && hasPageLayers(div,cached.svg) &&
        cached.paragraphOnly === paragraphOnly && !paragraphOnly && cached.markup !== markup && updateHangulSvgText(cached.svg, cached.markup, markup)) {
      cached.markup = markup;
      // Consume only our synchronous text writes. The independent glyph-bounds
      // observer still sees them; Core run queries must also get fresh text.
      cached.observer.takeRecords();
      invalidateSelectionSvg(cached.svg);
    }
    if (refreshFonts && cached.markup === markup) cached.fontRevision = fontRevision;
    // Ask Core for every page when that page is consumed. Only an identical, already
    // sanitized SVG in this same document can skip DOM parse/import. Commands,
    // snapshots and selection queries remain fresh. Never reuse a mutated SVG.
    if (!div || !cached || cached.doc !== adapter.doc || cached.documentId !== adapter.documentId ||
        cached.page !== page || cached.fontRevision !== fontRevision || cached.dirty ||
        cached.markup !== markup || cached.paragraphOnly !== paragraphOnly || cached.controlCodes !== controlCodes || cached.width !== info.width || cached.height !== info.height ||
        !hasPageLayers(div,cached.svg)) {
      div = document.createElement("div");
      // The existing parser reuses only exact, already-decoded font attribute
      // strings. Ordinary edits need the same benefit as IME: all new geometry,
      // text/entities, namespaces and resources still take the full parser and
      // sanitizer path. Never reuse a modified SVG or another document/font view.
      const previousSvg = cached && !cached.dirty && cached.doc === adapter.doc &&
        cached.documentId === adapter.documentId && cached.page === page && cached.fontRevision === fontRevision
        ? cached.svg : undefined;
      const svg = createPageSvg(markup, page, document, previousSvg);
      projectScreenPageMarkers(svg,adapter,page,paragraphOnly);
      div.append(svg);
      const overlay = document.createElement("div");
      overlay.className = "overlay";
      div.append(overlay);
      if (reusePages) {
        const entry = observePage({
          doc: adapter.doc, documentId: adapter.documentId, page, fontRevision,
          markup, paragraphOnly, controlCodes, width: info.width, height: info.height, svg, dirty: false,
        });
        renderedPages.set(div, entry);
      }
    }
    // Text-region updates can create new markers too. Consume only our own
    // projection writes; unrelated DOM mutations retain the existing fallback.
    const displayed=div.querySelector<SVGSVGElement>(':scope > svg');
    if(displayed){projectParagraphMarks(displayed,adapter.presentationDpi());renderedPages.get(div)?.observer.takeRecords();}
    if (div.className !== "page") div.className = "page";
    if (div.dataset.page !== String(page)) div.dataset.page = String(page);
    // Identical dimensions are not a page-layout change. Avoid waking the
    // layout observer for a write that leaves its input unchanged.
    if (div.style.width !== `${info.width}px`) div.style.width = `${info.width}px`;
    if (div.style.height !== `${info.height}px`) div.style.height = `${info.height}px`;
    div.style.removeProperty("content-visibility");
    div.style.removeProperty("visibility");
    delete div.dataset.renderPending;
    // Keep identical validated siblings attached. Detaching the entire page
    // list on each IME update invalidates layout even for unchanged pages.
    const current = pages.children[page];
    if (current !== div) {
      mount(div, current);
    }
    // Publish only after successful original SVG rendering/sanitization and
    // attachment, with exact document/layout/view provenance still in scope.
    if (decision?.status === "render" && receiptCurrent() && decision.pageCount === receiptView?.pageCount) {
      const mounted = renderedPages.get(div);
      if (mounted && !mounted.dirty && hasPageLayers(div,mounted.svg) && pages.children[page] === div)
        mounted.receipt = decision.receipt;
    }
    });
}
  function mount(next: HTMLElement, previous?: Element) {
    if (!previous) return pages.append(next);
    pages.replaceChild(next, previous);
    // Keep the old surface intact until the new surface is attached.
    if (previous instanceof HTMLElement) discard(previous);
  }
  function discard(div:HTMLElement) {
    const entry=renderedPages.get(div);
    entry?.observer.disconnect();
    renderedPages.delete(div);
    // Chrome can retain the detached SVG root in its document extensions.
    // Release text spans and the large descendant tree independently.
    for (const svg of div.querySelectorAll<SVGSVGElement>(":scope > svg")) {
      forgetSvgTextSource(svg);
      forgetPageTemplates(svg);
      releasePaintedGlyphs(svg);
      invalidateSelectionSvg(svg);
      svg.replaceChildren();
      svg.remove();
    }
  }
  function release(div:HTMLElement) {
    const entry=renderedPages.get(div);
    discard(div);
    const child=div.firstChild;
    if(!entry && child instanceof HTMLDivElement && !child.nextSibling && !child.firstChild &&
        child.className==='overlay' && child.attributes.length===1)return;
    div.replaceChildren();const overlay=document.createElement('div');overlay.className='overlay';div.append(overlay);
  }
  function samePaper(div:HTMLElement,info:{width:number;height:number}) {
    const entry=renderedPages.get(div);
    return !!entry && entry.doc===adapter.doc && entry.documentId===adapter.documentId &&
      entry.width===info.width && entry.height===info.height && !entry.dirty &&
      !div.hasAttribute('data-render-pending') && hasPageLayers(div,entry.svg);
  }
  return {renderPage,discard,release,samePaper};
}
