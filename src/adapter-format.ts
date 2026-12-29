import { cellLayoutKeys } from "./cell-layout.js";
import type { Props } from "./model.js";

type Fields = Record<string, unknown>;
type ResolveFont = (language: number, family: string) => number;
type SpanPatch = (current: Fields) => Props;

const metricLanguage = /^(ratios|spacings|relativeSizes|charOffsets)Language([0-6])$/;
const fontLanguage = /^fontLanguage[0-6]$/;
const charBorder = /^charBorder(Left|Right|Top|Bottom)\.(type|width|color)$/;
const border = /^border(Left|Right|Top|Bottom)\.(type|width|color)$/;

// Core clones the original BorderFill. Keep inactive fields and the other
// sides. The command and the original model read may both be reused.
function setSide(patch: Fields, current: Fields, match: RegExpExecArray, value: unknown) {
  const side = "border" + match[1];
  patch[side] = { ...((patch[side] ?? current[side]) as Fields), [match[2]]: value };
}

function setFill(patch: Fields, current: Fields, value: unknown) {
  patch.fillType = value === "none" ? "none" : "solid";
  if (value !== "none") {
    patch.fillColor = value;
    patch.patternType = current.fillType === "solid" ? current.patternType : -1;
    patch.patternColor = current.patternColor;
  }
}

function fontIds(names: string[], resolve: ResolveFont, failure: string) {
  const ids = names.map((name, language) => resolve(language, name));
  if (ids.some(id => id < 0)) throw Error(failure);
  return ids;
}

export function singleFontPatch(props: Props, resolve: ResolveFont) {
  if (typeof props.fontFamily !== "string") return props;
  const { fontFamily, ...rest } = props;
  return { ...rest, fontIds: fontIds(Array(7).fill(fontFamily), resolve, "글꼴을 등록할 수 없습니다.") };
}

// Select the next translation once per range. Each span must still read its
// own values. Subsequent stages run through the adapter's usual validation.
export function characterSpanPatch(props: Props, resolve: ResolveFont): SpanPatch | undefined {
  const entries = Object.entries(props);
  const metrics = entries.filter(([key]) => metricLanguage.test(key));
  if (metrics.length) {
    const rest = Object.fromEntries(entries.filter(([key]) => !metricLanguage.test(key)));
    return current => {
      const patch = { ...rest };
      for (const [key, value] of metrics) {
        const [, name, index] = metricLanguage.exec(key)!;
        const positive = name === "ratios" || name === "relativeSizes";
        if (typeof value !== "number" || !Number.isInteger(value) ||
            value < (positive ? 1 : -100) || value > (positive ? 200 : 100))
          throw Error("잘못된 언어별 글자 간격");
        const original = current[name];
        if (!Array.isArray(original) || original.length !== 7)
          throw Error("언어별 글자 간격 조회 실패");
        const base = patch[name] ?? original;
        if (!Array.isArray(base)) throw Error("잘못된 언어별 글자 간격");
        const slots = (patch[name] === props[name] ? [...base] : base) as number[];
        slots[Number(index)] = value;
        patch[name] = slots;
      }
      return patch;
    };
  }
  const fonts = entries.filter(([key]) => fontLanguage.test(key));
  if (fonts.length) {
    const rest = Object.fromEntries(entries.filter(([key]) => !fontLanguage.test(key) && key !== "fontFamily"));
    return current => {
      const families = current.fontFamilies;
      if (!Array.isArray(families) || families.length !== 7) throw Error("언어별 글꼴 조회 실패");
      const names = typeof props.fontFamily === "string" ? Array(7).fill(props.fontFamily) : [...families];
      for (const [key, value] of fonts) {
        if (typeof value !== "string" || !value.trim() || value.length > 200 || /[\u0000-\u001f]/.test(value))
          throw Error("잘못된 글꼴 이름");
        names[Number(key.at(-1))] = value;
      }
      return { ...rest, fontIds: fontIds(names, resolve, "언어별 글꼴 등록 실패") };
    };
  }
  if (!entries.some(([key]) => key === "characterBackground" || /^charBorder(Left|Right|Top|Bottom)\./.test(key))) return;
  return current => {
    const patch: Fields = { ...props, borderFillId: current.borderFillId };
    for (const [key, value] of entries) {
      if (key === "characterBackground") {
        delete patch[key];
        setFill(patch, current, value);
      } else if (/^charBorder(Left|Right|Top|Bottom)\./.test(key)) {
        const match = charBorder.exec(key);
        if (!match) throw Error("잘못된 글자 테두리 항목입니다.");
        delete patch[key];
        setSide(patch, current, match, value);
      }
    }
    return patch as Props;
  };
}

export function paragraphPatch(props: Props, current: Fields) {
  const patch: Fields = { ...props };
  for (const [key, value] of Object.entries(props)) {
    const side = border.exec(key);
    if (key === "paragraphBackground" || side) {
      delete patch[key];
      patch.borderFillId = current.borderFillId;
      if (side) setSide(patch, current, side, value);
      else setFill(patch, current, value);
    } else if (/^borderGap[0-3]$/.test(key)) {
      delete patch[key];
      const spacing = patch.borderSpacing ??= [...(current.borderSpacing as number[])];
      (spacing as number[])[Number(key.at(-1))] = value as number;
    }
  }
  return patch;
}

export function cellPatch(props: Props, current: Fields, preserveNeighborBorders: boolean) {
  const patch: Fields = { borderFillId: current.borderFillId };
  if (preserveNeighborBorders) patch.preserveNeighborBorders = true;
  for (const [key, value] of Object.entries(props)) {
    const side = border.exec(key);
    if (key === "background") setFill(patch, current, value);
    else if (side) setSide(patch, current, side, value);
    else if ((cellLayoutKeys as readonly string[]).includes(key)) patch[key] = value;
    else throw Error(`미지원 셀 서식: ${key}`);
  }
  // The native cell setter uses borderLeft as its border-edit discriminator.
  if (Object.keys(props).some(key => key.startsWith("border")))
    patch.borderLeft ??= current.borderLeft;
  return patch;
}
