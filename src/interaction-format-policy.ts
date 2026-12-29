import type { RhwpAdapter } from "./adapter.js";
import type { Position, Props } from "./model.js";
import { bodyBorderHold, keepWithNextHold, lineProtectionBodyUnsupported } from "./formatting.js";
import { normalizeUnderlineChange } from "./line-position.js";

type Target = { p: Position; end: number };
type Targets = () => readonly Target[];

// These checks apply to both direct commands and copied formatting. Keep the
// target reads lazy: a plain character change does not need a range scan.
export function assertCharacterFormat(
  props: Props,
  targets: Targets,
  samples: (target: Target) => readonly Props[],
) {
  normalizeUnderlineChange(props);
  const changesBody = (changed: (current: Props) => boolean) =>
    targets().some(t => t.p.kind === "body" && samples(t).some(changed));
  if ("outlineType" in props && changesBody(current => current.outlineType !== props.outlineType))
    throw Error("NOT_SUPPORTED: 본문 외곽선은 저장만 지원하고 설치 Core SVG 화면에는 반영되지 않습니다. 기존 값은 보존됩니다.");

  const offsets = [2, 3, 5, 6];
  if ((Array.isArray(props.charOffsets) || offsets.some(n => `charOffsetsLanguage${n}` in props)) &&
      changesBody(current => {
        // Per-language overrides and the full Core array are both accepted.
        const stored = current.charOffsets as number[] | undefined;
        return offsets.some(n =>
          (`charOffsetsLanguage${n}` in props && props[`charOffsetsLanguage${n}`] !== stored?.[n]) ||
          (Array.isArray(props.charOffsets) && props.charOffsets[n] !== stored?.[n]));
      }))
    throw Error("NOT_SUPPORTED: 본문 한자·일어·기호·사용자 글자 위치는 저장만 지원하고 화면에는 반영되지 않습니다. 기존 값은 보존됩니다.");
}

export function assertParagraphFormat(
  adapter: Pick<RhwpAdapter, "paraProps">,
  props: Props,
  targets: Targets,
) {
  const enablesOnBody = (key: string) => props[key] === true && targets().some(t =>
    t.p.kind === "body" && adapter.paraProps(t.p)[key] !== true);
  if (["fontLineHeight", "autoSpaceKrEn", "autoSpaceKrNum"].some(enablesOnBody))
    throw Error("NOT_SUPPORTED: 본문 자동 간격은 저장만 지원하고 화면에는 반영되지 않습니다. 기존 값 유지·명시적 해제는 가능합니다.");

  if (targets().some(t => {
    if (t.p.kind !== "body") return false;
    const current = adapter.paraProps(t.p);
    const spacing = Array.isArray(current.borderSpacing) ? current.borderSpacing : [];
    // Commands are already in Core units (borderGap UI pt → HWPUNIT).
    return [0, 1].some(n =>
      (`borderGap${n}` in props && props[`borderGap${n}`] !== spacing[n]) ||
      (Array.isArray(props.borderSpacing) && props.borderSpacing[n] !== spacing[n]));
  })) throw Error(bodyBorderHold);

  for (const key of ["keepLines", "widowOrphan"] as const)
    if (enablesOnBody(key)) throw Error(lineProtectionBodyUnsupported(key));

  // Unlike the body-only guards above, keepWithNext also covers cell text.
  if (props.keepWithNext === true && targets().some(t => adapter.paraProps(t.p).keepWithNext !== true))
    throw Error(keepWithNextHold);
}
