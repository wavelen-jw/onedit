import { rowColumnItem, rowColumnMenuGroups } from "./table-menu-items.js";
import { contextMenuAnchor, placeSubmenu, showContextMenuAt } from "./context-menu-placement.js";
import { sameFormatTarget } from "./integration/a-format-input-guard.js";
import {activeWorkset, withMenuDemand} from "./active-workset.js";
import { cellDialogFor, cellDialogMode } from "./cell-dialog-command.js";
import { cellParagraphTableBoxes, selectsCellParagraphTable } from "./cell-paragraph-table.js";
import {readFormatPresentation} from './typing-format-presentation.js';
import { contextRow, syncContextSeparators } from "./context-row.js";
import {registerPopupLifetime} from './menu-lifetime.js';
import type { EditAction } from "./integration/a-edit-menu.js";
import type { Interaction } from "./interaction.js";
import type { NavigationRect } from "./adapter.js";
import { sameContainer, sameTable, type Position, type Selection } from "./model.js";
import { pagePoint } from "./integration/a-view-menu.js";
import { tableMenuState } from "./integration/a-table-menu.js";
import { formatMenuState } from "./integration/a-format-menu.js";
import { objectCaptionCommand, type ObjectMenuCommand } from "./object-context-menu.js";

export function keepTableContextSelection(selection: Selection, hit: Position, selectedCells: number[]) {
  if (hit.kind !== "cell") return false;
  if (selection.kind === "cells" || selection.kind === "table")
    return sameTable(selection.focus, hit) && selectedCells.includes(hit.cell);
  if (selection.kind === "text" && sameContainer(selection.anchor, hit) && sameContainer(selection.focus, hit)) {
    const compare = (a: Position, b: Position) =>
      (a.kind === "cell" && b.kind === "cell" ? a.cellPara - b.cellPara : a.para - b.para) || a.offset - b.offset;
    const [a, b] = compare(selection.anchor, selection.focus) <= 0 ? [selection.anchor, selection.focus] : [selection.focus, selection.anchor];
    return compare(a, hit) <= 0 && compare(hit, b) <= 0;
  }
  return false;
}
export function sameTableContextTarget(a: ReturnType<Interaction["capture"]>, b: typeof a) {
  return sameFormatTarget(a, b);
}
export function tableContextKey(e: Pick<KeyboardEvent, "key" | "shiftKey" | "ctrlKey" | "metaKey" | "altKey" | "isComposing" | "keyCode" | "repeat">) {
  return !e.isComposing && e.keyCode !== 229 && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey &&
    (e.key === "ContextMenu" && !e.shiftKey || e.key === "F10" && e.shiftKey);
}

/** A second presentation of the existing menu buttons, not another mutation route. */
export function mountTableContext(doc: Document, editor: Interaction, busy: () => boolean,
  select: (p: Position, rect?: NavigationRect) => void, restoreFocus: () => void, feedback: (reason: string) => void,
  edit: {
    state: () => Map<string, string>;
    invoke: (id: EditAction, target: ReturnType<Interaction["capture"]>) => void;
  }, tableCommands?: {invoke:(id:string,target:ReturnType<Interaction["capture"]>)=>void; formatInvoke:(id:string,target:ReturnType<Interaction["capture"]>)=>void}) {
  const pages = doc.getElementById("pages")!, input = doc.getElementById("input")!, win = doc.defaultView!;
  const popup = doc.createElement("div"); popup.id = "table-context-menu"; popup.hidden = true;
  popup.setAttribute("role", "menu"); popup.setAttribute("aria-label", "표 바로 가기 메뉴"); doc.body.append(popup);
  type Scope = "cell" | "range" | "table" | "paragraph-table";
  type Item = {
    button: HTMLButtonElement;
    source?: () => HTMLButtonElement | null;
    object?: ObjectMenuCommand;
    table?: string;
    edit?: EditAction;
    format?: string;
    scopes: readonly Scope[];
  };
  const allScopes: readonly Scope[] = ["cell", "range", "table"];
  const cellScopes: readonly Scope[] = ["cell", "range"];
  const cellCommand = cellDialogFor(doc);
  const items=new Map<string,Item>(),submenus=new Map<HTMLButtonElement,HTMLElement>();
  let captured:ReturnType<Interaction["capture"]>|undefined;
  const closeSubmenus=()=>{for(const [button,panel]of submenus){panel.hidden=true;button.setAttribute("aria-expanded","false");}};
  const close=(focus=false)=>{closeSubmenus();popup.hidden=true;captured=undefined;if(focus)restoreFocus();};
  const current=()=>{try{return !!captured&&sameTableContextTarget(captured,editor.capture());}catch{return false;}};
  const item=(parent:HTMLElement,id:string,label:string,options:Omit<Item,"button">,key="")=>{
    const button=doc.createElement("button");
    button.type="button";button.setAttribute("role","menuitem");
    if(options.table || options.object)button.dataset.tableContextAction=options.table ?? id;
    else if(options.edit)button.dataset.tableContextClipboard=options.edit;
    else button.dataset.tableContextFormat=id;
    contextRow(button,id,label,key);parent.append(button);items.set(id,{button,...options});
    const mode = options.table && cellDialogMode(options.table);
    button.onclick=()=>{
      if(!current()){close(true);feedback("문서·리비전·선택이 바뀌었습니다. 표 메뉴를 다시 여세요.");return;}
      sync();
      if (!captured || busy() || button.disabled) return;
      if (mode && cellCommand) {
        cellCommand.open(mode, captured, () => close());
        return;
      }
      const entry=items.get(id)!;
      if(entry.object){const target=captured;close();entry.object.run(target);return;}
      const source=entry.source?.();
      if(!source||(!activeWorkset(doc)&&source.disabled))return;
      if(activeWorkset(doc)&&(entry.edit||entry.table&&tableCommands||entry.format&&source.dataset.formatAction&&tableCommands)){
        const target=captured;close();
        if(entry.edit)edit.invoke(entry.edit,target);
        else if(entry.table)tableCommands!.invoke(entry.table,target);
        else tableCommands!.formatInvoke(entry.format!,target);
        return;
      }
      if(activeWorkset(doc)){
        // Table commands belong to the table root, not the nested disclosure.
        // Its synchronous opening listener refreshes the separate saved capture.
        const owner=source.closest<HTMLElement>(entry.table?'#table-menu':'details');
        if(!owner)return;
        withMenuDemand(owner,()=>owner.dispatchEvent(new Event('rhwp:menu-opening')));
      }
      if(source.disabled)return;
      const target=captured;close();
      if(entry.edit)edit.invoke(entry.edit,target);else source.click();
    };return button;
  };
  const separator=(parent=popup)=>{const hr=doc.createElement("hr");hr.setAttribute("role","separator");parent.append(hr);};
  const submenu=(label:string)=>{
    const button=doc.createElement("button"),panel=doc.createElement("div"),name=doc.createElement("span"),arrow=doc.createElement("span");
    button.type="button";button.setAttribute("role","menuitem");button.setAttribute("aria-haspopup","menu");button.setAttribute("aria-expanded","false");name.textContent=label;arrow.textContent="›";arrow.setAttribute("aria-hidden","true");button.append(name,arrow);
    panel.className="table-context-submenu";panel.id=`table-context-submenu-${submenus.size}`;panel.hidden=true;panel.setAttribute("role","menu");panel.setAttribute("aria-label",label);button.setAttribute("aria-controls",panel.id);popup.append(button,panel);submenus.set(button,panel);return panel;
  };
  const table = (parent: HTMLElement, id: string, label: string, key = "", scopes = allScopes) =>
    item(parent, id, label, {table: id, scopes, source: () => doc.querySelector(`#table-menu [data-table-action="${id}"]`)}, key);
  const editItem = (id: EditAction, label: string, key = "", scopes = allScopes, itemId = "edit-" + id) =>
    item(popup, itemId, label, {edit: id, scopes, source: () => doc.querySelector(`#edit-menu [data-edit-action="${id}"]`)}, key);

  table(popup, "properties", "표/셀 속성…");
  table(popup, "table-transpose", "표 뒤집기 · 줄/칸 전치…", "", ["cell", "table"]);
  const cellAppearance = submenu("셀 테두리/배경");
  table(cellAppearance, "border-properties", "각 셀마다 적용…", "", cellScopes);
  table(cellAppearance, "block-border", "하나의 셀처럼 적용…", "B", cellScopes);
  table(popup, "table-object-line", "표 개체 테두리…", "L", ["table"]);
  item(popup, "caption", "캡션 넣기…", {object:objectCaptionCommand(doc, editor, busy), scopes:["table"]});
  separator();
  editItem("cut", "잘라내기", "Ctrl+X");
  editItem("copy", "복사", "Ctrl+C");
  editItem("paste", "붙이기", "Ctrl+V", cellScopes);
  editItem("paste-special", "텍스트만 붙이기", "Ctrl+Shift+V", cellScopes);
  editItem("clear", "셀 내용 지우기", "", cellScopes);
  editItem("delete", "표 지우기", "Delete", ["table"]);
  editItem("delete", "선택 내용 지우기", "Ctrl+E", ["paragraph-table"], "edit-delete-paragraph");
  separator();
  const order = submenu("순서");
  table(order, "control-front", "맨 앞으로", "Shift+Page Up", ["table"]);
  table(order, "control-stepForward", "앞으로", "", ["table"]);
  table(order, "control-back", "맨 뒤로", "Shift+Page Down", ["table"]);
  table(order, "control-stepBackward", "뒤로", "", ["table"]);
  const placement = submenu("배치");
  table(placement, "control-inFrontOfText", "글 앞으로", "Shift+Home", ["table"]);
  table(placement, "control-behindText", "글 뒤로", "Shift+End", ["table"]);
  separator();
  table(popup, "merge", "셀 합치기", "M", ["range"]);
  table(popup, "split", "병합 셀 나누기", "", ["cell"]);
  table(popup, "split-dialog", "셀 나누기…", "S", cellScopes);
  table(popup, "range-size", "선택 범위 크기 조절…", "", ["range"]);
  const rowsAndColumns = submenu("줄·칸 편집");
  for (const ids of [rowColumnMenuGroups.add, rowColumnMenuGroups.remove]) {
    for (const id of ids) {
      const {label, key} = rowColumnItem(id);
      table(rowsAndColumns, id, label, key, ["cell"]);
    }
  }

  separator();
  for (const [id, label, key] of [["character", "글자 모양…", "Alt+L"], ["paragraph", "문단 모양…", "Alt+T"]])
    item(popup, "format-" + id, label, {format: id, scopes: ["cell"],
      source: () => doc.querySelector(`#format-menu [data-format-action="${id}"]`)}, key);

  const sync=()=>{
    if(captured&&(busy()||!current()))close();
    const opener=doc.querySelector<HTMLButtonElement>("[data-table-context-launch]");
    if(opener){opener.disabled=busy()||editor.selection.focus.kind!=="cell";opener.title=opener.disabled?"표 셀에 커서를 놓고 입력·대화상자를 마친 후 사용하세요":"Shift+F10 · 표 바로 가기 메뉴";}
    if (!captured) return;

    const selection = editor.selection;
    const {kind, focus} = selection;
    const selectedCells = kind === "cells" ? editor.cells() : [];
    const scope: Scope = selectsCellParagraphTable(selection) ? "paragraph-table"
      : kind === "table" ? "table" : selectedCells.length > 1 ? "range" : "cell";
    const cell = scope === "cell" && focus.kind === "cell"
      ? selectedCells[0] ?? editor.adapter.cells(focus).find(box => box.cellIdx === focus.cell) : undefined;
    const merged = !!cell && (cell.rowSpan > 1 || cell.colSpan > 1);
    const direct = activeWorkset(doc);
    const tableStates = tableMenuState(editor, false, false, !!cellCommand);
    const floatingTable = scope === "table" && !tableStates.get("control-inFrontOfText");
    const editStates = edit.state();
    const formats = scope === "cell"
      ? formatMenuState(editor, false, undefined, kind => readFormatPresentation(editor, kind)) : undefined;
    for (const entry of items.values()) {
      const {button, table, edit, format, scopes} = entry;
      let available = scopes.includes(scope) && (edit !== "clear" || kind === "cells") &&
        (table !== "split" || merged) && (!table?.startsWith("control-") || floatingTable);
      if (available) {
        const mode = table && cellDialogMode(table);
        if (mode && cellCommand)
          available = !cellCommand.reason(mode);
        else if (entry.object) available = !entry.object.reason();
        else {
          const source = entry.source?.();
          const reason = table ? tableStates.get(table) : edit ? editStates.get(edit) : formats?.get(format!)?.reason;
          available = !!source && !reason && (direct || !source.disabled);
        }
      }
      button.hidden = button.disabled = !available;
    }

    // The dialog covers the same add/remove actions when the current grid supports it.
    for (const ids of [rowColumnMenuGroups.add, rowColumnMenuGroups.remove]) {
      if (!items.get(ids[0])!.button.hidden) for (const id of ids.slice(1)) {
        const {button} = items.get(id)!;
        button.hidden = button.disabled = true;
      }
    }
    for (const [button, panel] of submenus) {
      button.hidden = !enabled(panel).length;
      if (button.hidden) {
        panel.hidden = true;
        button.setAttribute("aria-expanded", "false");
      }
    }
    syncContextSeparators(popup);
    popup.dataset.selectionKind = kind;
  };
  const enabled=(menu:HTMLElement)=>Array.from(menu.children).filter((n):n is HTMLButtonElement=>n instanceof HTMLButtonElement&&!n.hidden&&!n.disabled);
  const focus=(button?:HTMLButtonElement)=>{button?.focus({preventScroll:true});button?.scrollIntoView({block:"nearest"});};
  const position = (button: HTMLButtonElement, panel: HTMLElement) => placeSubmenu(button, popup, panel);
  const openSubmenu = (button: HTMLButtonElement, explicit = false) => {
    if (busy() || !current() || button.hidden) return;
    const panel = submenus.get(button)!;
    if (!explicit && !panel.hidden) return;
    panel.hidden = false;
    // Hover stays available for side-by-side menus. A narrow fallback needs
    // an explicit click or keyboard action because it can cover sibling rows.
    if (!position(button, panel) && !explicit) { panel.hidden = true; return; }
    for (const [other, sibling] of submenus) {
      const active = other === button;
      sibling.hidden = !active;
      other.setAttribute("aria-expanded", String(active));
    }
    if (explicit) focus(enabled(panel)[0]);
  };
  for(const [button]of submenus){button.onclick=()=>openSubmenu(button,true);button.onpointerenter=e=>{if(e.pointerType!=="touch")openSubmenu(button);};}
  popup.addEventListener("scroll",()=>{for(const [button,panel]of submenus)if(!panel.hidden)position(button,panel);},{passive:true});
  const open=(x:number,y:number)=>{
    if(busy()||editor.selection.focus.kind!=="cell")return;
    for(const menu of doc.querySelectorAll<HTMLDetailsElement>("#main-menu details[open], #table-tools"))menu.open=false;
    captured=editor.capture();
    sync();
    const first = enabled(popup)[0];
    if (!captured || !first) { close(true); return; }
    showContextMenuAt(popup, x, y);
    doc.dispatchEvent(new Event("rhwp:table-context"));focus(first);
  };
  const openKeyboard=()=>{
    if(busy()||editor.selection.focus.kind!=="cell")return;
    try{const rect=editor.cursorRect(),page=pages.querySelector<HTMLElement>(`[data-page="${rect.pageIndex}"]`);if(!page)return;open(...contextMenuAnchor(page, rect.x, rect.y + rect.height));}catch(error){close(true);feedback(String(error));}
  };
  const pointer=(e:PointerEvent)=>{if(e.button===2){e.preventDefault();e.stopPropagation();}};
  const context=(e:MouseEvent)=>{
    if(busy()){e.preventDefault();return;}
    try{
      const page=(e.target as Element).closest<HTMLElement>(".page");if(!page)return;
      const point=pagePoint(page,e.clientX,e.clientY),pageIndex=Number(page.dataset.page);
      const {position: hit, rect, repeatedHeader}=editor.adapter.hitWithRect(pageIndex,point.x,point.y);
      const selection = editor.selection;
      const insideSelectedTable = selectsCellParagraphTable(selection) &&
        cellParagraphTableBoxes(editor.adapter, selection).some(b => b.pageIndex === pageIndex &&
          point.x >= b.x && point.x <= b.x + b.width && point.y >= b.y && point.y <= b.y + b.height);
      if (hit.kind !== "cell") return;
      if (!insideSelectedTable && !editor.adapter.cells(hit).some(b => b.cellIdx === hit.cell &&
          b.pageIndex === pageIndex && point.x >= b.x && point.x <= b.x + b.w &&
          point.y >= b.y && point.y <= b.y + b.h)) return;
      e.preventDefault();e.stopImmediatePropagation();
      if (!repeatedHeader && !insideSelectedTable &&
          !keepTableContextSelection(selection,hit,editor.cells().map(c=>c.cellIdx))) select(hit,rect);
      open(e.clientX,e.clientY);
    }catch(error){e.preventDefault();close();feedback(String(error));}
  };
  const key=(e:KeyboardEvent)=>{
    if(e.target===input&&tableContextKey(e)&&editor.selection.focus.kind==="cell"){e.preventDefault();e.stopImmediatePropagation();if(!busy())openKeyboard();return;}
    if(popup.hidden||!popup.contains(e.target as Node))return;
    if(e.repeat&&["Enter"," "].includes(e.key)||e.isComposing||e.keyCode===229){e.preventDefault();e.stopImmediatePropagation();return;}
    if(e.ctrlKey||e.metaKey||e.altKey){e.stopImmediatePropagation();return;}
    const target=e.target as HTMLButtonElement,menu=target.closest<HTMLElement>('[role="menu"]')??popup;
    if(["ArrowDown","ArrowUp","Home","End","ArrowRight","ArrowLeft","Escape","Tab"].includes(e.key)){
      e.preventDefault();e.stopImmediatePropagation();
      if(e.key==="Tab"){close(true);return;}
      if(["ArrowLeft","Escape"].includes(e.key)){
        const open=[...submenus].find(([,panel])=>!panel.hidden);
        if(open){closeSubmenus();focus(open[0]);}else if(e.key==="Escape")close(true);return;
      }
      if(e.key==="ArrowRight"){if(submenus.has(target))openSubmenu(target,true);return;}
      const list=enabled(menu),at=list.indexOf(target),n=e.key==="Home"?0:e.key==="End"?list.length-1:(at+(e.key==="ArrowUp"?-1:1)+list.length)%list.length;focus(list[n]);
    }else if(e.key!=="Enter"&&e.key!==" "){e.preventDefault();e.stopImmediatePropagation();}
  };
  const doubleClick = (e: MouseEvent) => {
    const page = (e.target as Element).closest<HTMLElement>(".page");
    if (!page || !pages.contains(page) || e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || busy()) return;
    try {
      const xy = pagePoint(page, e.clientX, e.clientY), index = Number(page.dataset.page);
      // An image/shape inside this cell is not the cell background. Its exact
      // owner handler opens properties, or preserves an unsupported target.
      // Never fall back to editing the enclosing cell's properties.
      if((editor.adapter.call("getPageControlLayout",index).controls??[]).some((c:any)=>c.type!=="table"&&
        [c.x,c.y,c.w,c.h].every(Number.isFinite)&&xy.x>=c.x&&xy.x<=c.x+c.w&&xy.y>=c.y&&xy.y<=c.y+c.h))return;
      // Text double clicks keep their current text/cell editing route. Only
      // table lines or cell background are an object-properties entrance.
      if (editor.adapter.runs(index).some(r => r.text.trim() && xy.x >= r.x && xy.x < r.x+r.w && xy.y >= r.y && xy.y < r.y+r.h)) return;
      const {position: hit, rect, repeatedHeader, nestedRepeatedHeader} = editor.adapter.hitWithRect(index, xy.x, xy.y);
      if (nestedRepeatedHeader) return;
      if (hit.kind !== "cell" || !editor.adapter.cells(hit).some(b => b.pageIndex === index && b.cellIdx === hit.cell && xy.x >= b.x && xy.x <= b.x+b.w && xy.y >= b.y && xy.y <= b.y+b.h)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (repeatedHeader) return;
      select(hit, rect); close();
      cellCommand?.open("properties");
    } catch (error) { e.preventDefault(); feedback(String(error)); }
  };
  const disposeLifetime=registerPopupLifetime(doc,{root:popup,close:()=>close(),focus:restoreFocus});
  const resized = () => close();
  doc.addEventListener("keydown", key, true);
  pages.addEventListener("pointerdown", pointer, true); pages.addEventListener("contextmenu", context);
  pages.addEventListener("dblclick", doubleClick);
  win.addEventListener("resize", resized);
  const opener = doc.createElement("button"); opener.type = "button"; opener.dataset.tableContextLaunch = "true"; opener.textContent = "셀 바로 가기 메뉴 · Shift+F10"; opener.onclick = openKeyboard;
  doc.querySelector("#table-tools .workspace-menu-panel")?.prepend(opener);
  sync();
  return { sync, openAt:open, dispose() { disposeLifetime(); close(); popup.remove(); opener.remove(); doc.removeEventListener("keydown", key, true); pages.removeEventListener("dblclick", doubleClick); pages.removeEventListener("pointerdown", pointer, true); pages.removeEventListener("contextmenu", context); win.removeEventListener("resize", resized); } };
}
