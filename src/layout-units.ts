/** Physical document distances are in HU (1/100 pt), not zoomed screen pixels.
 * Keep the calculation order of distance vs scale conversions. The caller owns
 * rounding (a content floor and a minimum required height round differently). */
const HU_PER_INCH = 7200;
const MM_PER_INCH = 25.4;
export const CSS_DPI = 96;
export const huToMm = (hu: number) => hu * MM_PER_INCH / HU_PER_INCH;
export const mmToHu = (mm: number) => mm * HU_PER_INCH / MM_PER_INCH;
export const huToPixels = (hu: number, dpi: number) => hu * dpi / HU_PER_INCH;
export const pixelsToHu = (pixels: number, dpi: number) => pixels * HU_PER_INCH / dpi;
export const pixelsPerHu = (dpi: number) => dpi / HU_PER_INCH;
export const huPerPixel = (dpi: number) => HU_PER_INCH / dpi;
/** CSS lengths and picture natural dimensions use 96 dpi even on HiDPI displays. */
export const HU_PER_CSS_PX = huPerPixel(CSS_DPI);

export const cssLengthInHu: Readonly<Record<string,number>> = Object.freeze({
  pt: HU_PER_INCH / 72, px: HU_PER_CSS_PX, in: HU_PER_INCH,
  cm: HU_PER_INCH / 2.54, mm: HU_PER_INCH / MM_PER_INCH,
});
