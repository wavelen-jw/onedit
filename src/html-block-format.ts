// Default indentation for HTML list containers: 40 CSS px at 96 dpi.
export const htmlListIndentPt = 30;

// Desktop Hancom's retained-source HTML defaults for body paragraphs and headings.
export const htmlParagraphFamily = "굴림";
export const htmlParagraphLineSpacing = 120; // percent
const headingPoints = [24, 18, 14, 12, 10, 8] as const;
export function htmlHeadingSizePt(level: number): number {
  const points = headingPoints[level - 1];
  if (points === undefined) throw new RangeError("Invalid HTML heading level");
  return points;
}
