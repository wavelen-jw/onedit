import { sequenceHint } from "../editor-key-sequence.js";
import { editorFeedbackText } from "../editor-feedback-text.js";
import {firstPageBelow, activeMenuDemand} from '../active-workset.js';
import {mountEditorFullscreen} from '../fullscreen-view.js';
import {mountAutoPageLayout} from '../auto-page-layout.js';
import type { TableGuideMode } from "../table-guides.js";
import { mountViewMenuPresentation, setViewAttribute } from "../view-menu-presentation.js";
import { viewMarkerItems, type ViewMarker } from "../view-markers.js";
import { viewNumber } from "../status-navigation.js";
import { viewSequenceItems } from "../view-sequence.js";
// View-only geometry. Never mutates Core, selection, history or saved revision.
function checkedPageScale(width: number, displayed: number) {
  if (!(width > 0 && displayed > 0)) throw Error("페이지 배율을 확인할 수 없습니다");
  return displayed / width;
}
export function pageScale(page: HTMLElement, rect?: Pick<DOMRectReadOnly, "width">) {
  const width = parseFloat(page.style.width), displayed = (rect ?? page.getBoundingClientRect()).width;
  return checkedPageScale(width, displayed);
}
export function pagePoint(page: HTMLElement, clientX: number, clientY: number) {
  const r = page.getBoundingClientRect(), scale = checkedPageScale(parseFloat(page.style.width), r.width);
  return { x: (clientX - r.left) / scale, y: (clientY - r.top) / scale };
}
export function viewportPoint(page: HTMLElement, viewport: HTMLElement, x: number, y: number) {
  const r = page.getBoundingClientRect(), v = viewport.getBoundingClientRect(),
    scale = checkedPageScale(parseFloat(page.style.width), r.width);
  return { x: r.left - v.left - viewport.clientLeft + viewport.scrollLeft + x * scale,
    y: r.top - v.top - viewport.clientTop + viewport.scrollTop + y * scale, scale };
}
export function viewShortcut(e: Pick<KeyboardEvent, "code" | "shiftKey" | "ctrlKey" | "metaKey" | "altKey" | "isComposing" | "keyCode">) {
  if (e.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey || e.altKey || !e.shiftKey) return undefined;
  return e.code === "NumpadAdd" ? "in" : e.code === "NumpadSubtract" ? "out" : undefined;
}
const sidebarActions = new WeakMap<Document, (show: boolean) => boolean>();
export const sidebarActionFor = (doc: Document) => sidebarActions.get(doc);

export function mountViewMenu(root: HTMLDetailsElement, pages: HTMLElement, viewport: HTMLElement, sidebar: HTMLElement,
  busy: () => boolean, changed: () => void, revealSelection?: () => void,
  markers?: {read: (id: ViewMarker) => boolean | undefined; toggle: (id: ViewMarker) => void; error: (error: unknown) => void},
  ruler?: {refresh: () => void; state: () => {shown: boolean; reason: string}; toggle: () => void},
  guides?:{read:()=>{mode:TableGuideMode;reason:string};set:(mode:TableGuideMode)=>void}) {
  const panel = root.querySelector<HTMLElement>("[data-view-panel]")!;
  let scale = 1, mode = "custom";
  let appliedZoom: string | undefined;
  const publishZoom = () => {
    pages.style.setProperty("zoom", String(scale));
    // CSSOM can serialize zoom at lower precision than the calculated scale.
    appliedZoom = pages.style.getPropertyValue("zoom");
  };
  let beforeTouchWidth: { scale: number; mode: string } | undefined;
  const layout=mountAutoPageLayout(pages,viewport);
  const pageList = () => Array.from(pages.getElementsByClassName("page")) as HTMLElement[];
  const current = () => {
    const top = viewport.getBoundingClientRect().top + viewport.clientTop + 24;
    return firstPageBelow(pages, top)?.index ?? 0;
  };
  const button = (text: string, action: string, callback: () => void) => {
    const b = document.createElement("button"); b.type = "button"; b.textContent = text; b.dataset.viewAction = action;
    b.onclick = () => { if (!busy()) { callback(); refresh(); changed(); } }; panel.append(b); return b;
  };
  const go = (index: number) => {
    const list = pageList(); if (!Number.isInteger(index) || index < 0 || index >= list.length) return false;
    const fitted = mode === "custom" ? undefined : fittedScale(index);
    if (fitted !== undefined && fitted !== scale) {
      scale = fitted;
      publishZoom();
      layout.refresh();
    }
    viewport.scrollTop = Math.max(0, viewport.scrollTop + list[index].getBoundingClientRect().top - viewport.getBoundingClientRect().top - viewport.clientTop - 20);
    revealFit(index);
    return true;
  };
  const fittedScale = (index: number) => {
    const page = pages.getElementsByClassName("page").item(index) as HTMLElement | null;
    if (!page) return;
    const width = parseFloat(page.style.width);
    let ratio: number;
    if (mode === "width") {
      const horizontalPadding = (element: HTMLElement) => {
        const { paddingLeft, paddingRight } = getComputedStyle(element);
        return parseFloat(paddingLeft) + parseFloat(paddingRight);
      };
      ratio = (viewport.clientWidth - horizontalPadding(viewport)) / (width + horizontalPadding(pages));
    } else {
      const height = parseFloat(page.style.height);
      ratio = Math.min((viewport.clientWidth - 60) / width, (viewport.clientHeight - 40) / height);
    }
    return Number.isFinite(ratio) && ratio > 0 ? Math.min(3, Math.max(.25, ratio)) : scale;
  };
  const revealFit = (index: number) => {
    if (mode === "custom") return;
    const page = pages.getElementsByClassName("page").item(index);
    if (!page) return;
    const frame = page.getBoundingClientRect(), bounds = viewport.getBoundingClientRect();
    const scrollDelta = (start: number, size: number, limit: number) => {
      if (size > limit) return 0;
      if (start < 0) return Math.floor(start);
      return Math.ceil(Math.max(0, start + size - limit));
    };
    // Fitting replaces the previous horizontal anchor. When the row fits,
    // show the whole row centered, including when other rows overflow.
    const row = pages.getBoundingClientRect();
    const dx = row.width <= viewport.clientWidth && frame.width <= viewport.clientWidth
      ? row.left - bounds.left - viewport.clientLeft + (row.width - viewport.clientWidth) / 2
      : scrollDelta(frame.left - bounds.left - viewport.clientLeft, frame.width, viewport.clientWidth);
    if (dx) viewport.scrollLeft += dx;
    if (mode === "page") {
      const dy = scrollDelta(frame.top - bounds.top - viewport.clientTop, frame.height, viewport.clientHeight);
      if (dy) viewport.scrollTop += dy;
    }
  };
  const zoom = (value: number, newMode = "custom") => {
    beforeTouchWidth = undefined;
    const keep=layout.anchor(),index = current(); mode = newMode; scale = Math.min(3, Math.max(.25, value));
    viewport.dataset.viewMode = mode;
    if (mode !== "custom") {
      const fitted = fittedScale(index);
      if (fitted !== undefined) { scale = fitted; publishZoom(); }
    } else publishZoom();
    layout.refresh(keep);
    if (!keep || mode === "page") go(index);
    else revealFit(index);
  };
  // Han/word 2024 View: buttons and Shift+Num +/- change by five percent.
  const stepZoom = (direction: -1 | 1) => zoom(scale + direction * .05);
  const nav = [button("첫 쪽", "first", () => go(0)), button("이전 쪽", "previous", () => go(current() - 1)),
    button("다음 쪽", "next", () => go(current() + 1)), button("마지막 쪽", "last", () => go(pageList().length - 1))];
  const label = document.createElement("label"); label.textContent = "쪽 번호 ";
  const number = document.createElement("input"); number.type = "number"; number.min = "1"; number.step = "1";
  number.setAttribute("aria-label", "이동할 쪽 번호"); label.append(number); panel.append(label);
  const submitPage = () => { try { go(viewNumber(number.value,1,pageList().length,"쪽 번호") - 1); number.setCustomValidity(""); } catch(error) { number.setCustomValidity(editorFeedbackText(error)); } number.reportValidity(); };
  const goButton = button("지정 쪽으로 이동", "go", submitPage);
  const enter = (field: HTMLInputElement, action: () => void) => field.addEventListener("keydown", e => {
    if (e.key !== "Enter" || e.isComposing || e.keyCode === 229 || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    e.preventDefault(); e.stopPropagation();
    if (!busy() && pageList().length) { action(); refresh(); changed(); }
  });
  enter(number, submitPage);
  number.addEventListener("blur", e => { if (e.relatedTarget !== goButton) refresh(); });
  const percentLabel = document.createElement("label"); percentLabel.textContent = "배율 (%) ";
  const percent = document.createElement("input"); percent.type = "number"; percent.min = "25"; percent.max = "300"; percent.step = "1";
  percent.setAttribute("aria-label", "문서 배율 (%)"); percentLabel.append(percent); panel.append(percentLabel);
  const submitZoom = () => {
    try { zoom(viewNumber(percent.value,25,300,"확대율") / 100); percent.setCustomValidity(""); }
    catch(error) { percent.setCustomValidity(editorFeedbackText(error)); }
    percent.reportValidity();
  };
  const zoomButton = button("배율 적용", "zoom-go", submitZoom); enter(percent, submitZoom);
  percent.addEventListener("input", () => percent.setCustomValidity("")); percent.addEventListener("blur", e => { if (e.relatedTarget !== zoomButton) refresh(); });
  if (revealSelection) button("선택 위치로 이동", "selection", revealSelection);
  number.addEventListener("input", () => number.setCustomValidity(""));
  const zoomOut = button("축소 · Shift+숫자패드 −", "out", () => stepZoom(-1));
  const zoomIn = button("확대 · Shift+숫자패드 +", "in", () => stepZoom(1));
  zoomOut.setAttribute("aria-keyshortcuts", "Shift+Subtract"); zoomIn.setAttribute("aria-keyshortcuts", "Shift+Add");
  const presets = [button("100%", "actual", () => zoom(1)), button("폭 맞춤", "width", () => zoom(scale, "width")), button("쪽 맞춤", "page", () => zoom(scale, "page"))];
  const showSidebar = (show: boolean) => {
    if (busy()) return false;
    sidebar.hidden = !show;
    refresh();
    changed();
    return true;
  };
  const side = button("선택 속성 패널 표시", "sidebar", () => {});
  side.onclick = () => { showSidebar(Boolean(sidebar.hidden)); };
  sidebarActions.set(root.ownerDocument, showSidebar);
  const marks = document.createElement("details"), marksTitle = document.createElement("summary");
  marksTitle.textContent = "표시/숨기기"; marks.append(marksTitle); panel.append(marks);
  const markerButtons = viewMarkerItems.map(item => {
    const b = button(item.label, item.id, () => {
      try { markers?.toggle(item.id); } catch (error) { markers?.error(error); }
    });
    marks.append(b); return {item, button: b};
  });
  const selectedGuides = guides && button("선택한 표만", "table-guides-selected", () =>
    guides.set(guides.read().mode === "selected" ? "hidden" : "selected"));
  if (selectedGuides) marks.append(selectedGuides);
  const guideNote = document.createElement("small");
  guideNote.id = "table-guides-note";
  if (guides) marks.append(guideNote);
  const hint = document.createElement("small");
  hint.textContent = "화면 표시만 변경합니다. 공백 표시는 조판 부호에서만 켭니다. 조판 부호는 기존 문단·줄바꿈 부호도 포함합니다. 저장·인쇄에는 포함하지 않습니다."; marks.append(hint);
  const windowGroup = document.createElement("details"), windowTitle = document.createElement("summary");
  windowTitle.textContent = "문서 창"; windowGroup.append(windowTitle); panel.append(windowGroup);
  const rulerButton = button("가로 눈금자", "horizontal-ruler", () => ruler?.toggle()); windowGroup.append(rulerButton);
  // Retain the internal presentation source for compatible menu consumers,
  // without refreshing an unavailable feature on the product editing path.
  if (!ruler) {
    rulerButton.disabled = true;
    rulerButton.title = "현재 제공하지 않는 보기 기능입니다.";
    rulerButton.setAttribute("aria-pressed", "false");
    rulerButton.setAttribute("aria-disabled", "true");
  }
  const rulerNote = document.createElement("small"); rulerNote.textContent = "쪽 본문 폭 · mm · 조회 전용. 여백·탭 끌기 편집과 세로 눈금자는 미지원입니다."; windowGroup.append(rulerNote);
  const fullscreen=mountEditorFullscreen(root,busy,e=>markers?.error(e));windowGroup.append(fullscreen.button);
  const status = document.getElementById("view-status")!;
  for (const [, action, key] of viewSequenceItems) {
    const b = panel.querySelector<HTMLButtonElement>(`[data-view-action="${action}"]`)!;
    const hint = document.createElement("kbd"); hint.textContent = sequenceHint("Ctrl+G", key);
    b.append(hint); b.title = `본문 편집기 · ${hint.textContent}`;
  }
  function restoreField(field: HTMLInputElement, value: string) {
    if (field.value !== value) field.value = value;
    if (field.validity.customError) field.setCustomValidity("");
  }
  const presentation = mountViewMenuPresentation(root, busy);
  const specialAdmission = new Set([...nav, zoomIn, zoomOut, fullscreen.button, ...markerButtons.map(row => row.button)]);
  function refresh() {
    const count = pages.children.length;
    let index = current();
    if (mode !== "custom") {
      const fitted = fittedScale(index);
      if (fitted !== undefined && (fitted !== scale || pages.style.getPropertyValue("zoom") !== appliedZoom)) {
        // Preserve the old anchor before writing the new zoom. A stable fit
        // needs neither the anchor scan nor a second visible-page lookup.
        const before = scale, keep = layout.anchor();
        scale = fitted;
        publishZoom();
        if (scale !== before) {layout.refresh(keep);if(!keep)go(index);else if(mode==="width")revealFit(index);}
        index = current();
      }
    }
    layout.refresh();
    // All fields below describe the same synchronous view publication.
    // Each user action still checks the current editor state on entry.
    const isBusy = busy(), unavailable = isBusy || !count;
    if (number.max !== String(count)) number.max = String(count);
    number.toggleAttribute("disabled", unavailable);
    percent.toggleAttribute("disabled", unavailable);
    // A discarded draft's error must not describe the restored current value.
    // Keep both value and validation feedback while its input still has focus.
    if (document.activeElement !== percent) restoreField(percent, String(Math.round(scale * 100)));
    if (document.activeElement !== number) restoreField(number, count ? String(index + 1) : "");
    const label = `${count ? index + 1 : 0} / ${count}쪽 · ${Math.round(scale * 100)}%${mode === "width" ? " · 폭 맞춤" : mode === "page" ? " · 쪽 맞춤" : ""}`;
    if (status.textContent !== label) status.textContent = label;
    for (const [key,value] of Object.entries({viewPage:count ? index+1 : 0,viewPages:count,viewZoom:Math.round(scale*100),viewMode:mode,viewBusy:unavailable}))
      if (status.dataset[key] !== String(value)) status.dataset[key] = String(value);
    for (const b of panel.querySelectorAll<HTMLButtonElement>("[data-view-action]")) {
      // Publish the final admission once. Toggling a disabled control on and
      // back off wakes proxy observers and can force layout at the caret read.
      if (specialAdmission.has(b)) continue;
      b.toggleAttribute("disabled", unavailable);
    }
    for (const {item, button} of markerButtons) {
      let value: boolean | undefined, error = "";
      try { value = markers?.read(item.id); } catch (e) { error = String(e); }
      const reason = error || (value === undefined ? "현재 Core/SVG 표시 연결 미지원" : isBusy ? "입력·저장 또는 열린 대화상자를 먼저 마치세요." : !count ? "문서를 먼저 여세요." : "");
      button.toggleAttribute("disabled", !!reason);
      const description = reason ? editorFeedbackText(reason) : (item.id === "transparent-borders" ? "선 없음 표·셀 경계를 화면에 점선으로 표시 · 저장/인쇄 제외" : item.id === "paragraph-marks" ? "문단 끝·기존 줄바꿈 표시 · 공백 표시는 조판 부호로 제어합니다." : "공백·조판 부호와 기존 문단 부호를 화면에 표시 · 저장/인쇄 제외");
      const shortcut = viewSequenceItems.find(([, action]) => action === item.id);
      const title = !reason && shortcut ? description + ` · ${sequenceHint("Ctrl+G", shortcut[2])}` : description;
      setViewAttribute(button, "title", title);
      setViewAttribute(button, "aria-pressed", String(value === true));
      setViewAttribute(button, "aria-disabled", String(!!reason));
    }
    if (guides && selectedGuides) {
      const state = guides.read();
      const checked = String(state.mode === "selected");
      setViewAttribute(selectedGuides, "role", "menuitemcheckbox");
      setViewAttribute(selectedGuides, "aria-pressed", checked);
      setViewAttribute(selectedGuides, "aria-checked", checked);
      setViewAttribute(selectedGuides, "title", "선택한 표의 선 없음 구간만 화면에 표시합니다.");
      const note = state.reason || "투명 선을 켜면 테두리 없는 구간을 점선으로 표시합니다. 저장·인쇄에는 나타나지 않습니다.";
      if (guideNote.textContent !== note) guideNote.textContent = note;
    }
    if (ruler && (activeMenuDemand(root) || ruler.state().shown)) {
      ruler.refresh();
      const rulerState = ruler.state(), rulerReason = rulerState?.reason || (!rulerState ? "현재 Core 쪽 눈금 조회 미지원" : busy() ? "입력·저장 또는 열린 대화상자를 먼저 마치세요." : "");
      rulerButton.disabled = !!rulerReason; rulerButton.title = rulerReason ? editorFeedbackText(rulerReason) : "가로 눈금자 표시/숨기기 · mm · 조회 전용 · 저장/인쇄 제외";
      rulerButton.setAttribute("aria-pressed", String(rulerState?.shown === true));
      rulerButton.setAttribute("aria-disabled", String(!!rulerReason));
    }
    nav.forEach((b, i) => b.toggleAttribute("disabled", unavailable || (i < 2 ? index === 0 : index === count - 1)));
    zoomOut.toggleAttribute("disabled", unavailable || scale <= .25);
    zoomIn.toggleAttribute("disabled", unavailable || scale >= 3);
    presets.forEach((b, n) => setViewAttribute(b, "aria-pressed", String(n === 0 ? mode === "custom" && Math.abs(scale - 1) < .001 : mode === (n === 1 ? "width" : "page"))));
    setViewAttribute(side, "aria-pressed", String(!sidebar.hidden));
    presentation.refresh(!!count);fullscreen.refresh();
  }
  viewport.addEventListener("scroll", refresh, { passive: true });
  root.addEventListener("toggle", refresh);
  root.addEventListener("keydown", e => {
    // Nested menus use the workspace's existing closest-owner Escape handler.
    if (e.key === "Escape" && !e.defaultPrevented && !e.isComposing && e.keyCode !== 229 &&
        !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && e.target instanceof Element && e.target.closest("details") === root) {
      e.preventDefault(); e.stopPropagation(); root.open = false; document.getElementById("input")?.focus({preventScroll:true});
    }
  });
  root.addEventListener("pointerdown", e => { if (busy()) e.preventDefault(); });
  const resize = new ResizeObserver(() => { refresh(); changed(); }); resize.observe(viewport);
  refresh();
  const setZoom = (value: number) => { if (!Number.isFinite(value) || value <= 0 || busy() || !pageList().length) return; zoom(value); refresh(); changed(); };
  const toggleTouchWidth = () => {
    if (busy() || !pageList().length) return;
    if (mode === 'width') {
      const previous = beforeTouchWidth ?? {scale:1,mode:'custom'};
      zoom(previous.scale,previous.mode);
    } else {
      const previous = {scale,mode}; zoom(scale,'width'); beforeTouchWidth = previous;
    }
    refresh(); changed();
  };
  return { refresh, dispose:()=>{if(sidebarActionFor(root.ownerDocument)===showSidebar)sidebarActions.delete(root.ownerDocument);fullscreen.dispose();layout.dispose();}, zoom: () => scale, setZoom, toggleTouchWidth, key(e: KeyboardEvent) {
    // Original Hancom numbering depth owns exact Ctrl+numpad +/-; retain
    // main-row Ctrl+=/- and Meta zoom. Do not let the earlier view consumer
    // swallow an already-supported editing Command.
    if(e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey&&['NumpadAdd','NumpadSubtract'].includes(e.code))return false;
    // Existing native SHY uses the main Minus key, including layouts reporting '-'.
    if(e.ctrlKey&&!e.metaKey&&!e.altKey&&e.shiftKey&&(e.code==='Minus'||!e.code&&['-','_'].includes(e.key)))return false;
    // Only document focus owns browser-style zoom keys. Local form fields,
    // chrome and user-configured shortcuts keep their existing routers.
    if (!e.defaultPrevented && !e.isComposing && e.keyCode !== 229 && !e.altKey &&
        (e.ctrlKey !== e.metaKey) && e.target instanceof Node && viewport.contains(e.target)) {
      const direction = ["+", "="].includes(e.key) ? 1 : e.key === "-" ? -1 : 0;
      if (direction || e.key === "0" && !e.shiftKey) {
        if (!busy() && pageList().length) setZoom(direction ? scale + direction * .05 : 1);
        return true;
      }
    }
    const action = viewShortcut(e); if (!action || busy() || !pageList().length) return false;
    stepZoom(action === "in" ? 1 : -1); refresh(); changed(); return true;
  } };
}
