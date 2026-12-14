import { huToMm } from "./layout-units.js";
import { tablePaginationOptions } from './table-pagination-options.js';
import { sides } from './formatting.js';
import type { Props } from './model.js';
import { mountCellBorderPreview, type CellBorderPreview } from './cell-border-preview.js';
import { objectLinePalette } from './object-line-palette.js';
import { formatDisclosure } from './format-dialog-layout.js';
import { bodyTextWrapOptions, isBodyTextWrap } from './body-text-wrap.js';
import { bodyWrapPicker } from './body-wrap-picker.js';
// UI1-TABLE-PROPERTIES-{EXISTING,MARGIN-CAPTION,TABLE,CELL} and
// UI1-CELL-BORDER-{EACH,BACKGROUND,DIAGONAL}. Presentation of existing cell drafts.
const lifetimes = new WeakMap<HTMLElement, AbortController>();
export function resetHancomCellDialog(root: HTMLElement) {
  lifetimes.get(root)?.abort(); lifetimes.delete(root);
  root.closest("dialog")?.querySelector(".cell-close")?.remove();
  root.closest("dialog")?.querySelector(".cell-scope-note")?.remove();
}
export type TablePaginationDisplay = {
  treatAsChar: boolean;
  pageBreak: 0 | 1 | 2;
  textWrap?: string;
  horzRelTo?: string;
  vertRelTo?: string;
  horzAlign?: string;
  vertAlign?: string;
  horzOffset?: number;
  vertOffset?: number;
};
const placementLabels = new Map([
  ["Paper", "종이"], ["Page", "쪽"], ["Column", "단"], ["Para", "문단"],
  ["Top", "위"], ["Left", "왼쪽"], ["Center", "가운데"], ["Right", "오른쪽"],
  ["Bottom", "아래"], ["Inside", "안쪽"], ["Outside", "바깥쪽"],
]);

export function mountHancomCellDialog(root: HTMLElement, borderFirst = false, nestedOwner = false, blockScope = false, nestedValign = false, pagination?: TablePaginationDisplay, inspectOnly = false, preview?: CellBorderPreview) {
  const lifetime = new AbortController(); lifetimes.set(root, lifetime);
  const dialog = root.closest<HTMLDialogElement>("dialog")!;
  const rows = new Map([...root.querySelectorAll<HTMLElement>("label[data-field]")].map(r => [r.dataset.field!, r]));
  const controls = new Map([...rows].map(([name, row]) => [name, row.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`)!]));
  if(blockScope)for(const [name,control]of controls)if(name!=='background'&&!/^border(Left|Right|Top|Bottom)\./.test(name)){
    control.disabled=true;control.title='선택 범위의 테두리와 단색 배경을 바꿀 수 있습니다.';
  }
  for (const [name, control] of controls) {
    if (inspectOnly || nestedValign && name !== "verticalAlign") {
      control.disabled = true;
      control.title = "이 중첩 셀의 속성은 조회할 수 있습니다.";
    }
  }
  const borderOnly = borderFirst || blockScope;
  const panel = document.createElement("section");
  panel.className = "cell-tab-panel cell-format-controls";
  const layout = document.createElement("div");
  function group(p: HTMLElement, title: string, cls = "") {
    const f = document.createElement("fieldset"), l = document.createElement("legend");
    f.className = cls; l.textContent = title; f.append(l); p.append(f); return f;
  }
  function move(name: string, target: HTMLElement, caption?: string) {
    const row = rows.get(name); if (!row) return;
    target.append(row);
    if (caption) { const span = row.querySelector("span"); if (span?.firstChild) span.firstChild.textContent = caption; }
  }
  function marginProxy(name: string, target: HTMLElement, caption: string) {
    move(name, target); const source = controls.get(name) as HTMLInputElement;
    const row = rows.get(name)!; row.dataset.cellBacking = "true";
    const label = document.createElement("label"), text = document.createElement("span"), input = document.createElement("input");
    text.textContent = caption; input.type = "number"; input.min = "0"; input.max = String(327.67 * 25.4 / 72); input.step = "any";
    input.dataset.cellMargin = name; input.setAttribute("aria-label", `${caption} 안 여백 (mm)`);
    input.placeholder = source.placeholder || "혼합 / 유지"; input.disabled = source.disabled;
    input.dataset.valueState=source.dataset.valueState;input.dataset.mixed=source.dataset.mixed;
    input.title = source.title || "안 여백 (mm)";
    input.value = source.value === "" ? "" : (Number(source.value) * 25.4 / 72).toFixed(2);
    input.oninput = () => {
      source.value = input.value === "" ? "" : String(Math.round(Number(input.value) * 72 / 25.4 * 100) / 100);
      source.dispatchEvent(new Event("input", { bubbles: true }));
    };
    input.addEventListener("invalid", () => { marginDetails.open = true; }, true);
    label.append(text, input, document.createTextNode("mm")); target.append(label);
  }
  const breaks = group(layout, "위치와 본문 배치", "cell-placement-controls");
  const inline = document.createElement("input");
  const pageBreak = document.createElement("select");
  const wrap = document.createElement("select");
  if (!borderOnly && pagination) {
    const placement = document.createElement("label");
    inline.type = "checkbox";
    inline.checked = pagination.treatAsChar;
    inline.dataset.tablePagination = "inline";
    inline.disabled = nestedOwner;
    placement.append(inline, document.createTextNode("글자처럼 취급"));
    wrap.dataset.tablePagination = "wrap";
    const wrapLabel = document.createElement("label");
    const originalWrap = pagination.textWrap ?? "";
    for (const [mode, name] of bodyTextWrapOptions) wrap.add(new Option(name, mode));
    if (!isBodyTextWrap(originalWrap)) wrap.add(new Option("기존 배치", originalWrap));
    wrap.value = originalWrap;
    wrapLabel.append("본문과의 배치", wrap);
    const wrapPicker = bodyWrapPicker(wrap, lifetime.signal);
    const boundary = document.createElement("label");
    pageBreak.dataset.tablePagination = "mode";
    pageBreak.setAttribute("aria-label", "쪽 경계에서");
    for (const [value, text] of tablePaginationOptions)
      pageBreak.add(new Option(text, value));
    pageBreak.value = String(pagination.pageBreak);
    boundary.append(document.createTextNode("쪽 경계에서"), pageBreak);
    const detail = document.createElement("p");
    const syncPlacement = () => {
      wrap.disabled = nestedOwner || inline.checked;
      wrapPicker.sync();
      pageBreak.disabled = wrap.disabled || wrap.value !== "TopAndBottom";
      detail.textContent = nestedOwner ? "중첩 표의 배치를 조회할 수 있습니다."
        : inline.checked ? "글자처럼 취급을 끄면 본문과의 배치를 선택할 수 있습니다."
          : pageBreak.disabled ? "쪽 나누기는 자리 차지에서 설정할 수 있습니다." : "";
      detail.hidden = !detail.textContent;
    };
    const position = document.createElement("dl");
    position.className = "cell-table-position";
    const value = (caption: string, text?: string) => {
      if (!text) return;
      const title = document.createElement("dt"), item = document.createElement("dd");
      title.textContent = caption;
      item.textContent = text;
      position.append(title, item);
    };
    const coordinate = (origin?: string, alignment?: string, offset?: number) => {
      if (!origin || !alignment || typeof offset !== "number" || !Number.isFinite(offset)) return;
      return `${placementLabels.get(origin) ?? origin} 기준 ${placementLabels.get(alignment) ?? alignment} ${huToMm(offset).toFixed(2)} mm`;
    };
    const {horzRelTo, horzAlign, horzOffset, vertRelTo, vertAlign, vertOffset} = pagination;
    value("가로 위치", coordinate(horzRelTo, horzAlign, horzOffset));
    value("세로 위치", coordinate(vertRelTo, vertAlign, vertOffset));
    position.hidden = inline.checked;
    inline.onchange = () => {
      syncPlacement();
      position.hidden = inline.checked;
    };
    wrap.onchange = syncPlacement;
    syncPlacement();
    breaks.append(placement, wrapLabel, wrapPicker.group, boundary, detail);
    if (position.childElementCount) breaks.append(position);
    detail.className = "cell-placement-note";
  }
  const marginDetails = formatDisclosure("안쪽 여백");
  marginDetails.classList.add("cell-margin-details");
  const margins = group(marginDetails, "", "cell-margins");
  margins.querySelector("legend")!.remove();
  move("applyInnerMargin", margins, "안 여백 지정");
  const apply = controls.get("applyInnerMargin") as HTMLSelectElement;
  rows.get("applyInnerMargin")!.dataset.cellBacking = "true";
  const applyLabel = document.createElement("label"), applyProxy = document.createElement("input"); applyProxy.type = "checkbox"; applyProxy.dataset.cellInnerMargin = "true";
  applyProxy.onchange = () => { apply.value = String(applyProxy.checked); apply.dispatchEvent(new Event("change", { bubbles: true })); };
  applyLabel.className = "cell-inner-toggle"; applyLabel.append(applyProxy, document.createTextNode("안 여백 지정")); margins.append(applyLabel);
  for (const [side, label] of [["Left", "왼쪽"], ["Top", "위쪽"], ["Right", "오른쪽"], ["Bottom", "아래쪽"]]) marginProxy("padding" + side, margins, label);
  const properties = group(layout, "셀 속성", "cell-properties");
  move("verticalAlign", properties); rows.get("verticalAlign")!.dataset.cellBacking = "true";
  const align = controls.get("verticalAlign") as HTMLSelectElement, aligns = document.createElement("div"); aligns.className = "cell-aligns";
  const alignTitle = document.createElement("span"); alignTitle.textContent = "세로 정렬"; aligns.append(alignTitle);
  const alignButtons: HTMLButtonElement[] = [];
  for (const [value, label] of [["0", "위"], ["1", "가운데"], ["2", "아래"]]) {
    const b = document.createElement("button"); b.type = "button"; b.dataset.cellAlign = value; b.setAttribute("aria-label", `세로 ${label} 정렬`); b.title = `세로 ${label} 정렬`;
    const icon = document.createElement("span"); icon.className = `cell-align-icon cell-align-${value}`; icon.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 4; i++) icon.append(document.createElement("i")); b.append(icon); b.onclick = () => { align.value = value; align.dispatchEvent(new Event("change", { bubbles: true })); }; aligns.append(b); alignButtons.push(b);
  }
  properties.append(aligns);
  // The actual visible proxies, rather than their hidden backing inputs, own
  // the adjacent admission explanation. No setter/default value is changed.
  const marginReason=document.createElement("small"),alignReason=document.createElement("small");
  marginReason.id="cell-margin-reason";alignReason.id="cell-align-reason";
  for(const note of [marginReason,alignReason])note.className="ui2-field-reason";
  margins.append(marginReason);aligns.append(alignReason);
  applyProxy.setAttribute("aria-describedby",marginReason.id);
  for(const input of margins.querySelectorAll<HTMLInputElement>("[data-cell-margin]"))input.setAttribute("aria-describedby",marginReason.id);
  for(const b of alignButtons)b.setAttribute("aria-describedby",alignReason.id);
  const palettes = new Map<string, ReturnType<typeof objectLinePalette>>();
  function setDraft(control: HTMLInputElement | HTMLSelectElement, value: string) {
    if (control instanceof HTMLSelectElement && ![...control.options].some(option => option.value === value))
      control.add(new Option(value, value));
    control.value = value;
  }
  function colorProxy(name: string, parent: HTMLElement, caption: string, label: string) {
    move(name, parent, caption);
    const backing = controls.get(name)!, row = rows.get(name)!;
    row.dataset.cellBacking = 'true';
    const palette = objectLinePalette(backing.value, lifetime.signal, {
      id: 'cell-color-' + name.replace('.', '-') + '-popup', label, caption,
      keep: true, allowNone: name === 'background', boundary: root,
      onChange: value => {
        setDraft(backing, value);
        backing.dispatchEvent(new Event('change', {bubbles: true}));
      }
    });
    palette.row.classList.add('cell-color-palette'); palette.row.dataset.cellColorRow = name;
    const trigger = palette.row.querySelector<HTMLButtonElement>('[data-object-line-color]')!;
    delete trigger.dataset.objectLineColor; trigger.dataset.cellColor = name;
    trigger.disabled = backing.disabled; trigger.title = backing.disabled ? backing.title : label;
    parent.append(palette.row); palettes.set(name, palette);
  }
  const border = group(panel, "테두리", "cell-border-controls");
  const editor = document.createElement("div");
  editor.className = "cell-border-editor";
  const lineSamples: Record<string, string> = {"1":"━━━━━", "2":"━ ━ ━", "3":"·······"};
  const borderInitial = new Map<string, string>();
  for (const [name, control] of controls) {
    if (name === "background" || name.startsWith("border")) borderInitial.set(name, control.value);
    if (name.endsWith(".type") && control instanceof HTMLSelectElement)
      for (const option of control.options)
        if (lineSamples[option.value]) option.text += "  " + lineSamples[option.value];
  }
  type Edge = typeof sides[number] | "InsideH" | "InsideV";
  const physicalBorders = !blockScope && !!preview?.some(cell => cell.mask !== undefined);
  const endRow = (cell: NonNullable<typeof preview>[number]) => cell.row + cell.rowSpan;
  const endCol = (cell: NonNullable<typeof preview>[number]) => cell.col + cell.colSpan;
  const insideLines = {InsideH: [] as CellBorderPreview[number]["lines"]["Top"][],
    InsideV: [] as CellBorderPreview[number]["lines"]["Left"][]};
  if (physicalBorders && preview)
    for (const cell of preview) for (const other of preview) {
      if (endRow(cell) === other.row && cell.col < endCol(other) && other.col < endCol(cell))
        insideLines.InsideH.push(cell.lines.Bottom, other.lines.Top);
      if (endCol(cell) === other.col && cell.row < endRow(other) && other.row < endRow(cell))
        insideLines.InsideV.push(cell.lines.Right, other.lines.Left);
    }
  const inside = (["InsideH", "InsideV"] as const).filter(side => insideLines[side].length);
  const chosen = new Set<Edge>(blockScope ? sides : []);
  let defaultBlockSelection = blockScope;
  const innerValues = new Map<string, string>(), innerInitial = new Map<string, string>();
  for (const side of inside) {
    const lines = insideLines[side];
    for (const key of ["type", "width", "color"] as const) {
      const value = lines.every(line => line[key] === lines[0][key]) ? String(lines[0][key]) : "";
      innerInitial.set(`border${side}.${key}`, value);
      innerValues.set(`border${side}.${key}`, value);
    }
  }
  const presets = document.createElement("div"), edges = document.createElement("div");
  presets.className = "cell-edge-presets"; edges.className = "cell-edge-picker";
  presets.setAttribute("role", "group"); presets.setAttribute("aria-label", "테두리 빠른 선택");
  edges.setAttribute("role", "group"); edges.setAttribute("aria-label", "테두리 방향");
  const presetButtons = new Map<HTMLButtonElement, readonly Edge[]>();
  const edgeButtons = new Map<HTMLButtonElement, Edge>();
  const edgeButton = (id: string, label: string) => {
    const b = document.createElement("button");
    b.type = "button"; b.dataset.cellEdge = id; b.textContent = label;
    return b;
  };
  for (const [id, label, group] of [
    ["All", "바깥쪽", sides], ["Inside", "안쪽", inside], ["Every", "모든 선", [...sides, ...inside]],
  ] as const) {
    if (id !== "All" && !inside.length) continue;
    const button = edgeButton(id, label);
    button.onclick = () => {
      defaultBlockSelection = false;
      chosen.clear();
      for (const edge of group) chosen.add(edge);
      sync();
    };
    presets.append(button); presetButtons.set(button, group);
  }
  const labels = {Left: "왼쪽", Right: "오른쪽", Top: "위쪽", Bottom: "아래쪽", InsideH: "안쪽 가로", InsideV: "안쪽 세로"};
  for (const side of [...sides, ...(inside.length ? (["InsideH", "InsideV"] as const) : [])]) {
    const button = edgeButton(side, labels[side]);
    if (side === "InsideH" || side === "InsideV") button.disabled = !inside.includes(side);
    button.onclick = () => {
      if (defaultBlockSelection) { defaultBlockSelection = false; chosen.clear(); }
      if (chosen.has(side)) chosen.delete(side);
      else chosen.add(side);
      sync();
    };
    edges.append(button); edgeButtons.set(button, side);
  }
  for (const side of sides) {
    for (const [key, text] of [["type", "선 모양"], ["width", "굵기"]]) move(`border${side}.${key}`, editor, text);
    colorProxy(`border${side}.color`, editor, "색", `${labels[side]} 테두리 색`);
  }
  const singleOuter = () => chosen.size === 1 ? sides.find(side => chosen.has(side)) : undefined;
  const selectedFieldNames = (key: string) => [...chosen].map(side => `border${side}.${key}`);
  const fieldUnavailable = (key: string) => !chosen.size ||
    selectedFieldNames(key).some(name => controls.get(name)?.disabled);
  const commonValue = (key: string) => {
    const values = selectedFieldNames(key).map(name => controls.get(name)?.value ?? innerValues.get(name));
    return values.every(value => value === values[0]) ? values[0] ?? "" : "";
  };
  const applyStyle = (key: string, value: string) => {
    if (!value || fieldUnavailable(key)) return;
    for (const name of selectedFieldNames(key)) {
      const control = controls.get(name);
      if (control) setDraft(control, value);
      else innerValues.set(name, value);
    }
    sync();
  };
  const readInsideBorders = () => {
    const props: Props = {};
    for (const [name, value] of innerValues)
      if (value && value !== innerInitial.get(name)) props[name] = name.endsWith(".color") ? value : Number(value);
    return props;
  };
  const allBorders = document.createElement("div");
  allBorders.className = "cell-border-all-controls";
  const allSelectors = new Map<string, HTMLSelectElement>();
  for (const [key, caption] of [["type", "선 모양"], ["width", "굵기"]]) {
    const row = document.createElement("label"), label = document.createElement("span"), select = document.createElement("select");
    label.textContent = caption; select.dataset.cellOuter = key;
    select.setAttribute("aria-label", caption);
    const mixed = new Option("혼합 / 유지", ""); mixed.disabled = true;
    select.add(mixed);
    for (const option of (controls.get(`borderLeft.${key}`) as HTMLSelectElement).options)
      if (option.value && !option.text.startsWith("현재:")) select.add(new Option(option.text, option.value));
    select.onchange = () => applyStyle(key, select.value);
    row.append(label, select); allBorders.append(row); allSelectors.set(key, select);
  }
  const allPalette = objectLinePalette("", lifetime.signal, {
    id: "cell-color-outer-popup", label: "선택한 테두리 색", caption: "색", boundary: root,
    onChange: value => applyStyle("color", value),
  });
  allPalette.row.classList.add("cell-color-palette");
  const trigger = allPalette.row.querySelector<HTMLButtonElement>("[data-object-line-color]")!;
  delete trigger.dataset.objectLineColor;
  trigger.dataset.cellColor = "outer";
  allBorders.append(allPalette.row);
  editor.append(allBorders);
  const sample = document.createElement("figure");
  sample.className = "cell-border-sample";
  const caption = document.createElement("figcaption");
  caption.textContent = "적용 미리보기";
  sample.append(caption);
  const renderPreview = mountCellBorderPreview(sample, preview, blockScope);
  border.append(presets, edges, editor, sample);
  const background = group(panel, "배경");
  colorProxy("background", background, "배경색", "셀 배경 면 색");
  if (preview?.some(cell => cell.hasGradient)) {
    const mark = document.createElement("small");
    mark.textContent = "기존 그라데이션은 배경색을 바꾸기 전까지 유지됩니다.";
    background.append(mark);
  }
  const note = document.createElement("p"); note.className = "cell-scope-note"; note.textContent = "선택한 셀에 바꾼 항목만 적용합니다.";
  note.hidden = !blockScope && !inspectOnly;
  if (inspectOnly) note.textContent = "중첩 표에서 선택한 셀의 속성을 보고 있습니다.";
  if(blockScope)note.textContent='선택한 선에 변경값을 적용합니다. 이웃 셀과 맞닿은 선은 양쪽에서 함께 바뀝니다.';
  if (!borderOnly) {
    const appearance = document.createElement("div");
    appearance.className = "cell-appearance";
    appearance.append(background, properties);
    panel.prepend(appearance);
    if (pagination) panel.prepend(breaks);
    panel.append(marginDetails);
  }
  root.replaceChildren(panel);
  // Keep admission/preservation guidance visible beside the action buttons,
  // without adding another footer row to the captured native window height.
  dialog.querySelector("form")!.append(note);
  const close = document.createElement("button"); close.type = "button"; close.className = "cell-close"; close.setAttribute("aria-label", "표/셀 대화상자 닫기"); close.textContent = "×"; close.onclick = () => dialog.querySelector<HTMLButtonElement>("#cancel")!.click(); root.before(close);
  dialog.querySelector("#format-title")!.textContent = borderOnly
    ? blockScope ? "선택 범위 테두리·배경" : "셀 테두리·배경"
    : "표/셀 속성";
  function sync() {
    dialog.dataset.cellPage = borderOnly ? "border" : "properties";
    dialog.dataset.cellScope = blockScope ? "block" : "each";
    for (const [name, row] of rows) {
      const side = /^border(Left|Right|Top|Bottom)\./.exec(name)?.[1];
      row.hidden = !!side && side !== singleOuter();
    }
    for (const [name, palette] of palettes) {
      palette.row.hidden = rows.get(name)!.hidden; palette.setValue(controls.get(name)!.value);
      if (palette.row.hidden) palette.close(false);
    }
    allBorders.hidden = !!singleOuter();
    for (const [key, select] of allSelectors) {
      const value = commonValue(key);
      select.value = [...select.options].some(option => option.value === value) ? value : "";
      select.disabled = fieldUnavailable(key);
    }
    allPalette.setValue(commonValue("color"));
    trigger.disabled = fieldUnavailable("color");
    if (allBorders.hidden) allPalette.close(false);
    applyProxy.checked = apply.value === "true"; applyProxy.indeterminate = apply.value === ""; applyProxy.disabled = apply.disabled; applyProxy.title = apply.title;
    applyProxy.dataset.valueState=apply.dataset.valueState;applyProxy.dataset.mixed=apply.dataset.mixed;
    const marginWhy=apply.disabled?(apply.title):
      apply.value!=="true"?`${apply.value===""?(apply.dataset.valueState==="mixed"?"셀마다 안 여백 설정이 다릅니다.":"안 여백 설정을 읽을 수 없습니다."):"안 여백 지정이 꺼져 있습니다."} 안 여백을 바꾸려면 지정을 켜세요.`:"";
    const alignWhy=align.disabled?(align.title):align.value===""?`세로 정렬이 ${align.dataset.valueState==="mixed"?"혼합":"미조회"}입니다. 명시적으로 선택하기 전에는 유지됩니다.`:"";
    for(const [note,text]of [[marginReason,marginWhy],[alignReason,alignWhy]] as const){if(note.textContent!==text)note.textContent=text;note.hidden=!text;}
    for (const input of root.querySelectorAll<HTMLInputElement>("[data-cell-margin]")) input.disabled = controls.get(input.dataset.cellMargin!)!.disabled || apply.value !== "true";
    for (const b of alignButtons) { b.disabled = align.disabled; b.title = align.title || b.getAttribute("aria-label")!;b.dataset.valueState=align.dataset.valueState;
      if(align.value===""&&align.dataset.valueState==="unavailable")b.removeAttribute("aria-pressed");else b.setAttribute("aria-pressed", align.value === "" ? "mixed" : String(b.dataset.cellAlign === align.value)); }
    for (const [b, edge] of edgeButtons) b.setAttribute("aria-pressed", String(chosen.has(edge)));
    for (const [b, group] of presetButtons)
      b.setAttribute("aria-pressed", String(group.length === chosen.size && group.every(side => chosen.has(side))));
    const delta: Props = {};
    for (const [name, initial] of borderInitial) {
      const control = controls.get(name)!;
      if (!control.disabled && control.value && control.value !== initial)
        delta[name] = /\.(type|width)$/.test(name) ? Number(control.value) : control.value;
    }
    renderPreview({...delta, ...readInsideBorders()});
  }
  root.addEventListener("change", sync, { signal: lifetime.signal });
  root.addEventListener("invalid", event => {
    const field = event.target as HTMLInputElement;
    const disclosure = field.closest("details");
    if (disclosure) disclosure.open = true;
    const side = sides.find(side => field.name.startsWith(`border${side}.`));
    if (side) { chosen.clear(); chosen.add(side); sync(); }
  }, { capture: true, signal: lifetime.signal });
  dialog.addEventListener("keydown", e => { if (e.isComposing || e.keyCode === 229 || e.getModifierState("AltGraph") || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat) return; if (e.key.toLowerCase() === "d") { e.preventDefault(); dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!.click(); } }, { signal: lifetime.signal });
  sync();
  return {
    physicalBorders, readInsideBorders,
    readPlacement() {
      if (borderOnly || nestedOwner || !pagination) return;
      const treatAsChar = inline.checked;
      const next = Number(pageBreak.value);
      if (next !== 0 && next !== 1 && next !== 2) throw Error("표의 쪽 나누기 방식을 선택하세요.");
      const wrapChanged = !treatAsChar && wrap.value !== pagination.textWrap && isBodyTextWrap(wrap.value);
      const pageBreakChanged = !pageBreak.disabled && next !== pagination.pageBreak;
      if (treatAsChar !== pagination.treatAsChar || wrapChanged || pageBreakChanged) {
        const keepWrap = !treatAsChar && isBodyTextWrap(wrap.value);
        return {treatAsChar, pageBreak: pageBreak.disabled && keepWrap ? 0 : next,
          ...(keepWrap ? {textWrap: wrap.value} : {})};
      }
    },
  };
}
