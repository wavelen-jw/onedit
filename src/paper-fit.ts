/** Paper and viewport measurements are CSS pixels. Round only at the device
 * pixel boundaries used by desktop fit. Never round the document or caret. */
export type FitMode = "page" | "width";
export type ZoomMode = FitMode | "custom";
type DesktopFrame = {
  mode: FitMode;
  width: number;
  height: number;
  count: number;
  left: number;
  right: number;
  top: number;
  columnGap: number;
  rowGap: number;
  sideGap: number;
  roomWidth: number;
  roomHeight: number;
  dpr: number;
  // Only when the horizontal bar has disappeared after an earlier fit.
  hiddenBar?: { height: number; widestSheet: number };
};

export function clampZoom(scale: number) {
  return Math.min(3, Math.max(0.25, scale));
}

export function desktopPaperScale(frame: DesktopFrame) {
  const {
    width,
    height,
    left,
    right,
    top,
    columnGap,
    rowGap,
    sideGap,
    dpr,
    count,
    mode,
    roomWidth,
    roomHeight,
    hiddenBar,
  } = frame;
  const frameWidth = width + left + right + 2 * sideGap;
  const frameHeight = height + top + rowGap;
  const availableWidth = Math.round(roomWidth * dpr);
  const dpi = 96 * dpr;

  function fitAt(room: number) {
    const availableHeight = Math.round(room * dpr);
    const fit = Math.min(
      availableWidth / (frameWidth * dpr),
      mode === "page" ? availableHeight / (frameHeight * dpr) : Infinity,
    );
    const percent = Math.floor(fit * 100);
    const ratio = Math.round((dpi * percent) / 100) / dpi;
    // An odd spread is centered on a sheet. An even one is centered on a gap.
    const gap = columnGap * ratio * dpr;
    const usable = availableWidth - (left + right) * ratio * dpr;
    const paper = width * ratio * dpr;
    const across = Math.min(count, Math.floor((usable + gap) / (paper + gap)));
    if (across > 0 && paper > 0) {
      const snapped =
        across % 2 === 1 ? 2 * Math.round(paper / 2) : Math.round(paper + gap / 2) - Math.round(gap / 2);
      const adjusted = snapped / (width * dpr);
      // Never displace the last sheet to another row to gain a subpixel.
      const row = across * width + (across - 1) * columnGap;
      if (adjusted > 0 && row * adjusted * dpr <= usable) return adjusted;
    }
    return ratio;
  }

  const ratio = fitAt(roomHeight);
  if (
    mode === "page" &&
    hiddenBar &&
    roomHeight > hiddenBar.height &&
    (hiddenBar.widestSheet + left + right) * ratio * dpr > availableWidth
  )
    return fitAt(roomHeight - hiddenBar.height);
  return ratio;
}

export function scrollDelta(start: number, size: number, limit: number) {
  if (size > limit) return 0;
  if (start < 0) return Math.floor(start);
  return Math.ceil(Math.max(0, start + size - limit));
}
