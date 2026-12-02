import {selectNumericDraftOnClick} from "./numeric-draft-selection.js";
import { cellLayoutInput, cellLayoutKeys, cellLayoutHold } from "./cell-layout.js";
import {
  type FormatKind,
  type FormatState,
  assertFormatFontName,
  paragraphAutoTabs,
  toCoreCharacter,
  toCoreParagraph,
} from "./formatting.js";
import { linePositions, connectUnderlineDraft } from "./line-position.js";
import { mountParagraphLists, type ListCatalog } from "./paragraph-lists.js";
import type { Props } from "./model.js";
import { resetHancomCharacterDialog } from "./hancom-character-dialog.js";
import {paragraphFieldText} from './paragraph-spacing-display.js';
import { cellFields, shadeOptions, toggleOptions, readFormatScalar, type FormatField } from "./format-fields.js";
export function fields(kind: FormatKind): FormatField[] {
  if (kind === "char")
    return [
      { name: "fontFamily", label: "글꼴" },
      {
        name: "fontSize",
        label: "크기 (pt)",
        type: "number",
        min: 1,
        max: 200,
        step: 0.5,
      },
      ...["bold", "italic", "underline"].map((name, n) => ({
        name,
        label: ["굵게", "기울임", "밑줄"][n],
        options: toggleOptions,
      })),
      { name: "underlineType", label: "선 위치", options: linePositions.map(([value, label]) => [value, label]) },
      { name: "textColor", label: "글자색 (#RRGGBB)" },
      { name: "shadeColor", label: "글자 음영", options: shadeOptions },
    ];
  if (kind === "paragraph")
    return [
      {
        name: "alignment",
        label: "정렬",
        options: [
          ["left", "왼쪽"],
          ["center", "가운데"],
          ["right", "오른쪽"],
          ["justify", "양쪽"],
          ["distribute", "배분"],
          ["split", "나눔"],
        ],
      },
      ...[
        "indent",
        "marginLeft",
        "marginRight",
        "spacingBefore",
        "spacingAfter",
      ].map((name, n) => ({
        name,
        label: [
          "첫 줄 (pt, −는 내어쓰기)",
          "왼쪽 여백 (pt)",
          "오른쪽 여백 (pt)",
          "문단 앞 (pt)",
          "문단 뒤 (pt)",
        ][n],
        type: "number" as const,
        min: name === "indent" ? -200 : 0,
        max: 1000,
        step: 0.5,
      })),
      {
        name: "lineSpacing",
        label: "줄 간격 (%)",
        type: "number",
        min: 1,
        max: 1000,
        step: 1,
      },
    ];
  return cellFields();
}
// Controls hold drafts only. A single Command receives explicitly edited fields.
export function mountFields(
  container: HTMLElement,
  kind: FormatKind,
  state: FormatState,
  listCatalog?: ListCatalog,
) {
  resetHancomCharacterDialog(container);
  container.replaceChildren();
  const controls = new Map<string, HTMLInputElement | HTMLSelectElement>();
  const initial = new Map<string, string>();
  for (const field of fields(kind)) {
    const label = document.createElement("label");
    const caption = document.createElement("span");
    caption.textContent = field.label;
    label.append(caption);
    let value = state[field.name];
    if(kind==='paragraph'&&value!==undefined&&['spacingBefore','spacingAfter'].includes(field.name))value=paragraphFieldText(field.name,value);
    if (field.name === "lineSpacing" && state.lineSpacingType !== "Percent")
      value = undefined;
    let control: HTMLInputElement | HTMLSelectElement;
    if (field.options) {
      control = document.createElement("select");
      control.add(new Option(value === undefined ? "혼합 / 유지" : "유지", ""));
      for (const [v, text] of field.options) control.add(new Option(text, v));
      if (
        value !== undefined &&
        !field.options.some(([v]) => v === String(value))
      )
        control.add(new Option(`현재: ${value}`, String(value)));
    } else {
      control = document.createElement("input");
      control.type = field.type ?? "text";
      control.placeholder = value === undefined ? "혼합 / 유지" : "유지";
      if (field.type === "number") {
        control.min = String(field.min);
        control.max = String(field.max);
        control.step = "any"; // Imported Core values need not be multiples of the UI increment.
        selectNumericDraftOnClick(control);
      }
      if (/Color$|\.color$/.test(field.name)) {
        control.pattern = "#[0-9a-fA-F]{6}";
        control.title = "#RRGGBB 형식";
      }
    }
    if (kind === "cell" && state.__cellLayoutHold === true && (cellLayoutKeys as readonly string[]).includes(field.name)) { control.disabled = true; control.title = cellLayoutHold; }
    control.name = field.name;
    control.value = value === undefined ? "" : String(value);
    control.dataset.mixed = String(value === undefined);
    if (field.name === "lineSpacing" && state.lineSpacingType !== "Percent")
      control.title =
        "현재 고정/최소/혼합 간격: 값을 입력하면 비율(%)로 변경합니다.";
    const hint = document.createElement("small");
    hint.textContent =
      value === undefined
        ? "혼합 또는 조회 불가 · 미변경 시 유지"
        : `현재: ${value}`;
    if (field.name === "background" && value === "none")
      hint.textContent = "단색 없음 · 그림/그라데이션은 조회 불가";
    caption.append(hint);
    initial.set(field.name, control.value);
    controls.set(field.name, control);
    label.append(control);
    container.append(label);
    if (field.name === "shadeColor" || field.name === "background") {
      const custom = document.createElement("input");
      custom.type = "text";
      custom.pattern = "#[0-9a-fA-F]{6}";
      custom.placeholder = "직접 입력 #RRGGBB";
      custom.setAttribute("aria-label", `${field.label} 사용자 색`);
      custom.addEventListener("input", () => {
        if (/^#[\da-f]{6}$/i.test(custom.value)) {
          const select = control as HTMLSelectElement;
          const color = custom.value.toLowerCase();
          if (![...select.options].some((o) => o.value === color))
            select.add(new Option(color, color));
          select.value = color;
        }
      });
      // A palette choice replaces the custom draft, including invalid text
      // that would otherwise keep native form validation from submitting it.
      control.addEventListener("change", () => { custom.value = ""; });
      label.append(custom);
    }
  }
  const autoTabs = new Map<string, HTMLInputElement>();
  if (kind === "paragraph") {
    const group = document.createElement("fieldset");
    const heading = document.createElement("legend");
    heading.textContent = "자동 탭";
    group.append(heading);
    for (const [name, caption] of paragraphAutoTabs) {
      const label = document.createElement("label");
      const checkbox = document.createElement("input");
      checkbox.name = name;
      checkbox.type = "checkbox";
      checkbox.checked = state[name] === true;
      checkbox.indeterminate = typeof state[name] !== "boolean";
      checkbox.disabled = Array.isArray(state.__unavailableFields) && state.__unavailableFields.some((field: unknown) => field === name);
      label.append(checkbox, caption);
      group.append(label);
      autoTabs.set(name, checkbox);
    }
    container.append(group);
  }
  connectUnderlineDraft(controls);
  const lists = kind === "paragraph" && listCatalog ? mountParagraphLists(container, state, listCatalog) : undefined;
  const read = (): Props => {
    const props: Props = {};
    for (const f of fields(kind)) {
      const v = controls.get(f.name)!.value;
      if (!v || v === initial.get(f.name)) continue;
      if (f.name === "fontFamily") assertFormatFontName(v);
      props[f.name] = readFormatScalar(f, v, ["bold", "italic", "underline", "applyInnerMargin"].includes(f.name));
    }
    for (const [name, checkbox] of autoTabs) {
      if (!checkbox.disabled && !checkbox.indeterminate && checkbox.checked !== state[name])
        props[name] = checkbox.checked;
    }
    if (kind === "paragraph" && "lineSpacing" in props)
      props.lineSpacingType = "Percent";
    return kind === "char"
      ? toCoreCharacter(props)
      : kind === "paragraph"
        ? toCoreParagraph(props)
        : cellLayoutInput(props);
  };
  return Object.assign(read, { paragraphListChange: () => lists?.read() });
}
