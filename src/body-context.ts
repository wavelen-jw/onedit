import { isProcessKey, shortcutKeyInput, shortcutLetter } from "./shortcut-letter.js";
import { contextMenuAnchor, showContextMenuAt } from "./context-menu-placement.js";
import { subscribeWhileOpen } from "./ui-demand-lifetime.js";
import { activeWorkset } from "./active-workset.js";
import { formatMenuState } from "./integration/a-format-menu.js";
import { contextRow, syncContextSeparators } from "./context-row.js";
import {registerPopupLifetime} from './menu-lifetime.js';
import type { Interaction } from "./interaction.js";
import type { EditAction } from "./integration/a-edit-menu.js";
import { ordered, sameContainer, type Position, type Selection } from "./model.js";
import { pagePoint } from "./integration/a-view-menu.js";
import { sameTableContextTarget, tableContextKey } from "./table-context.js";

export function keepBodyContextSelection(selection: Selection, hit: Position) {
  if (selection.kind !== "text" || hit.kind !== "body" ||
      !sameContainer(selection.anchor, hit) || !sameContainer(selection.focus, hit)) return false;
  const [a, b] = ordered(selection.anchor, selection.focus);
  const compare = (p: Position, q: Position) => p.para - q.para || p.offset - q.offset;
  return compare(a, hit) <= 0 && compare(hit, b) <= 0;
}

// Only existing editor chords are consumed while this popup owns focus.
// Browser/OS chords (for example Ctrl+R/T/W and F6/F11) retain their defaults.
export function bodyContextAppShortcut(e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"> & {code?: string}) {
  const k = shortcutLetter({key:e.key, code:e.code ?? ""}), primary = (e.ctrlKey || e.metaKey) && !(e.ctrlKey && e.metaKey);
  return primary && !e.altKey && (e.shiftKey ? ["z", "s", "v"] : ["z", "y", "b", "i", "u", "s", "o", "p", "a", "c", "x", "v", "f", "h"]).includes(k) ||
    e.altKey && !e.ctrlKey && !e.metaKey && (e.shiftKey ? ["b", "i", "u", "p", "s"] : ["l", "t"]).includes(k) ||
    !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.key === "F5";
}

/** Body-only presentation of existing commands. Cell/object menus keep their owners. */
export function mountBodyContext(doc: Document, editor: Interaction, busy: () => boolean,
  sources: Map<EditAction, HTMLButtonElement>,
  readEditState: () => ReadonlyMap<EditAction, string>,
  invoke: (id: EditAction, target: ReturnType<Interaction["capture"]>) => void,
  select: (page: number, x: number, y: number) => void,
  restoreFocus: () => void, feedback: (reason: string) => void, formatInvoke?: (id:string,target:ReturnType<Interaction["capture"]>)=>void) {
  const pages = doc.getElementById("pages")!, input = doc.getElementById("input")!, win = doc.defaultView!;
  const popup = doc.createElement("div"); popup.id = "body-context-menu"; popup.hidden = true;
  popup.setAttribute("role", "menu"); popup.setAttribute("aria-label", "본문 바로 가기 메뉴"); doc.body.append(popup);
  const items = new Map<string, { button: HTMLButtonElement; source: () => HTMLButtonElement | null; edit?: EditAction }>();
  let captured: ReturnType<Interaction["capture"]> | undefined;
  const close = (focus = false) => { popup.hidden = true; captured = undefined; if (focus) restoreFocus(); };
  const valid = () => {
    try { return !!captured && sameTableContextTarget(captured, editor.capture()); } catch { return false; }
  };
  const eligible = () => (editor.selection.kind === "caret" || editor.selection.kind === "text") && editor.selection.focus.kind === "body";
  const sync = () => {
    if (!captured) return;
    if (busy() || !valid() || !eligible()) { close(); return; }
    const direct = activeWorkset(doc);
    const editStates = direct ? readEditState() : undefined;
    const formats = direct ? formatMenuState(editor, false) : undefined;
    for (const [id, {button, source, edit}] of items) {
      const original = source();
      const reason = edit ? editStates?.get(edit) : formats?.get(id)?.reason;
      button.hidden = button.disabled = !original || (direct ? !!reason : original.disabled);
    }
    syncContextSeparators(popup);
  };
  const activate = (id: string) => {
    if (!valid()) { close(true); feedback("문서·리비전·선택이 바뀌었습니다. 본문 메뉴를 다시 여세요."); return; }
    sync();
    const item = items.get(id)!, source = item.source();
    if (!captured || busy() || !source || item.button.disabled || (!activeWorkset(doc)&&source.disabled)) return;
    const target = captured; close();
    if (item.edit) invoke(item.edit, target);
    else if(activeWorkset(doc)&&formatInvoke)formatInvoke(id,target);
    else source.click(); // Existing format entry captures the same, revalidated selection.
  };
  const groups = [
    [["cut", "잘라내기", "Ctrl+X"], ["copy", "복사", "Ctrl+C"],
      ["paste", "붙이기", "Ctrl+V"], ["paste-special", "텍스트만 붙이기", "Ctrl+Shift+V"]],
    [["undo", "실행 취소", "Ctrl+Z"], ["redo", "다시 실행", "Ctrl+Y"]],
    [["character", "글자 모양…", "Alt+L"], ["paragraph", "문단 모양…", "Alt+T"]],
  ] as const;
  for (const [index, group] of groups.entries()) {
    if (index) {
      const separator = doc.createElement("hr");
      separator.setAttribute("role", "separator");
      popup.append(separator);
    }
    for (const [id, label, key] of group) {
      const button = doc.createElement("button");
      button.type = "button";
      button.dataset.bodyContextAction = id;
      button.setAttribute("role", "menuitem");
      const edit = id === "character" || id === "paragraph" ? undefined : id;
      items.set(id, {button, edit, source: () => edit
        ? sources.get(edit) ?? null : doc.getElementById(id) as HTMLButtonElement | null});
      contextRow(button, id, label, key);
      button.onclick = () => activate(id);
      popup.append(button);
    }
  }
  const open = (x: number, y: number) => {
    if (busy() || !eligible()) return;
    for (const menu of doc.querySelectorAll<HTMLDetailsElement>("#main-menu details[open]")) menu.open = false;
    captured = editor.capture();
    sync();
    const first = [...items.values()].find(({button}) => !button.hidden)?.button;
    if (!captured || !first) { close(true); return; }
    showContextMenuAt(popup, x, y);
    first.focus({preventScroll: true});
  };
  const openKeyboard = () => {
    if (busy() || !eligible()) return;
    try {
      const rect = editor.adapter.rect(editor.selection.focus), page = pages.querySelector<HTMLElement>(`[data-page="${rect.pageIndex}"]`);
      if (!page) return;
      open(...contextMenuAnchor(page, rect.x, rect.y + rect.height));
    } catch (error) { close(true); feedback(String(error)); }
  };
  const pointer = (e: PointerEvent) => {
    if (e.button === 2) { e.preventDefault(); e.stopPropagation(); }
  };
  const context = (e: MouseEvent) => {
    if (busy()) { e.preventDefault(); return; }
    if (editor.selection.kind === "object" || (e.target as Element).closest("image")) return;
    try {
      const page = (e.target as Element).closest<HTMLElement>(".page"); if (!page) return;
      const p = pagePoint(page, e.clientX, e.clientY), index = Number(page.dataset.page), hit = editor.adapter.hit(index, p.x, p.y);
      if (hit.kind !== "body") return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (!keepBodyContextSelection(editor.selection, hit)) select(index, p.x, p.y);
      open(e.clientX, e.clientY);
    } catch (error) { e.preventDefault(); close(); feedback(String(error)); }
  };
  const key = (e: KeyboardEvent) => {
    if (e.target === input && tableContextKey(e) && eligible()) {
      e.preventDefault(); e.stopImmediatePropagation(); openKeyboard(); return;
    }
    if (popup.hidden || !popup.contains(e.target as Node)) return;
    // Stop editor shortcuts behind the popup, retaining browser/OS defaults.
    e.stopImmediatePropagation();
    const key = shortcutKeyInput(e, true);
    if (key.isComposing || key.altGraph || isProcessKey(key) || e.repeat) { e.preventDefault(); return; }
    if (bodyContextAppShortcut(key)) { e.preventDefault(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const enabled = [...items.values()].map(i => i.button).filter(b => !b.disabled&&!b.hidden), index = enabled.indexOf(doc.activeElement as HTMLButtonElement);
    if (key.key === "Escape" || key.key === "Tab") { e.preventDefault(); close(true); }
    else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(key.key)) {
      e.preventDefault();
      const next = key.key === "Home" ? 0 : key.key === "End" ? enabled.length - 1 : (index + (key.key === "ArrowUp" ? -1 : 1) + enabled.length) % enabled.length;
      enabled[next]?.focus();
    }
  };
  const disposeLifetime=registerPopupLifetime(doc,{root:popup,close:()=>close(),focus:restoreFocus});
  const resized = () => close(popup.contains(doc.activeElement));
  const observer = new MutationObserver(sync); if(!activeWorkset(doc))observer.observe(doc.body, {subtree:true, attributes:true, attributeFilter:["open"]});
  win.addEventListener("keydown", key, true);
  pages.addEventListener("pointerdown", pointer, true); pages.addEventListener("contextmenu", context);
  win.addEventListener("resize", resized); sync();
  const disposeDemand=activeWorkset(doc)?subscribeWhileOpen(doc,popup,sync,false):()=>{};
  return {sync, dispose() { disposeDemand(); disposeLifetime(); observer.disconnect(); close(); popup.remove(); win.removeEventListener("keydown", key, true); pages.removeEventListener("pointerdown", pointer, true); pages.removeEventListener("contextmenu", context); win.removeEventListener("resize", resized); }};
}
