import { clampZoom, desktopPaperScale, scrollDelta, type FitMode, type ZoomMode } from "../paper-fit.js";

function desktopFit() {
  return (
    document.body.hasAttribute("data-windows-paper-view") &&
    !document.body.hasAttribute("data-mobile-editing") &&
    window.matchMedia("(hover:hover) and (pointer:fine)").matches
  );
}

function horizontalPadding(element: HTMLElement) {
  const { paddingLeft, paddingRight } = getComputedStyle(element);
  return parseFloat(paddingLeft) + parseFloat(paddingRight);
}

/** The sheet that determines the scale can differ from the visible anchor
 * after a wheel scroll. Keep it only for this mounted view and this document. */
export function createPaperFit(
  pages: HTMLElement,
  viewport: HTMLElement,
  widestSheet: () => number,
  selectionPage?: () => number | undefined,
) {
  let selectedPaper: HTMLElement | undefined;
  let horizontalBarHeight = 0;
  const at = (index: number) => pages.getElementsByClassName("page").item(index) as HTMLElement | null;

  function start(mode: ZoomMode, anchorPage: number | undefined) {
    const selected = mode !== "custom" && desktopFit() ? selectionPage?.() : undefined;
    selectedPaper =
      selected !== undefined && Number.isInteger(selected) && selected >= 0
        ? (at(selected) ?? undefined)
        : undefined;
    return selectedPaper && anchorPage === selected ? anchorPage : undefined;
  }
  function navigate(page: HTMLElement) {
    if (selectedPaper) selectedPaper = page;
  }
  function desktopScale(mode: FitMode, width: number, height: number) {
    const box = getComputedStyle(pages);
    const roomHeight = viewport.clientHeight;
    let hiddenBar;
    if (mode === "page") {
      // A landscape sheet can introduce a bar only at the taller fit.
      // Remember its measured height to avoid ResizeObserver oscillation.
      const style = getComputedStyle(viewport);
      const bar = Math.max(
        0,
        viewport.offsetHeight -
          roomHeight -
          Math.round(parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth)),
      );
      if (bar) horizontalBarHeight = bar;
      if (!bar && horizontalBarHeight)
        hiddenBar = { height: horizontalBarHeight, widestSheet: widestSheet() };
    }
    return desktopPaperScale({
      mode,
      width,
      height,
      roomHeight,
      roomWidth: viewport.clientWidth,
      dpr: window.devicePixelRatio,
      count: pages.childElementCount,
      left: parseFloat(box.paddingLeft),
      right: parseFloat(box.paddingRight),
      top: parseFloat(box.paddingTop),
      rowGap: parseFloat(box.rowGap),
      columnGap: parseFloat(box.columnGap),
      sideGap: parseFloat(box.getPropertyValue("--fit-side") || box.columnGap),
      hiddenBar,
    });
  }
  function measure(mode: FitMode, index: number, fallback: number) {
    const desktop = desktopFit();
    if (selectedPaper && (!pages.contains(selectedPaper) || !desktop)) selectedPaper = undefined;
    const page = selectedPaper ?? at(index);
    if (!page) return;
    const width = parseFloat(page.style.width);
    let ratio: number;
    if (desktop) ratio = desktopScale(mode, width, parseFloat(page.style.height));
    else if (mode === "width")
      ratio = (viewport.clientWidth - horizontalPadding(viewport)) / (width + horizontalPadding(pages));
    else
      ratio = Math.min(
        (viewport.clientWidth - 60) / width,
        (viewport.clientHeight - 40) / parseFloat(page.style.height),
      );
    return Number.isFinite(ratio) && ratio > 0 ? clampZoom(ratio) : fallback;
  }
  function reveal(mode: ZoomMode, index: number) {
    if (mode === "custom") return;
    const page = at(index);
    if (!page) return;
    const frame = page.getBoundingClientRect(),
      bounds = viewport.getBoundingClientRect();
    // Center a fitting row even when a wider row overflows.
    const row = pages.getBoundingClientRect();
    const dx =
      row.width <= viewport.clientWidth && frame.width <= viewport.clientWidth
        ? row.left - bounds.left - viewport.clientLeft + (row.width - viewport.clientWidth) / 2
        : scrollDelta(frame.left - bounds.left - viewport.clientLeft, frame.width, viewport.clientWidth);
    if (dx) viewport.scrollLeft += dx;
    if (mode === "page") {
      const dy = scrollDelta(
        frame.top - bounds.top - viewport.clientTop,
        frame.height,
        viewport.clientHeight,
      );
      if (dy) viewport.scrollTop += dy;
    }
  }
  return { start, navigate, measure, reveal };
}
