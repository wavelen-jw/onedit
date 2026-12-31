import { acquireEditorPointerFocus } from "./editor-popup-focus.js";
import { HU_PER_CSS_PX } from "./layout-units.js";
import { sameSelection } from "./selection-identity.js";
import { afterShortcutRelease, isProcessKey, shortcutKeyInput, shortcutLetter } from "./shortcut-letter.js";
import { contextMenuAnchor } from "./context-menu-placement.js";
import type { Interaction } from "./interaction.js";
import { pictureCanvasBoxes, pictureCanvasHit } from "./picture-canvas.js";
import { selectedPicture, withinPictureRotation } from "./pictures.js";
import { pagePoint } from "./integration/a-view-menu.js";
import { tableContextKey } from "./table-context.js";
import { bodyContextAppShortcut } from "./body-context.js";
import { mountDrawingObjectMenu, type ObjectEditActions, type ObjectMenuCommand } from "./object-context-menu.js";
import { controlPoint, onControlOutline,controlClientPoint,type ControlPointer } from "./object-hit-point.js";
import type { Selection } from "./model.js";
import { cellPictureSelectionBoxes, selectedCellPicture } from "./inline-cell-picture.js";

import { selectedCellPictureForRemoval } from "./object-clipboard.js";

// Keep eligibility for picture properties separate from exact object selection.
export function mountPictureContext(doc: Document, editor: Interaction, actions: {
  busy: () => boolean; changed: () => void; focus: () => void;
  properties: ObjectMenuCommand; line: ObjectMenuCommand; edit:ObjectEditActions; error: (error: unknown) => void; selectionChanged?:()=>void;
}) {
  const win = doc.defaultView!, pages = doc.getElementById("pages")!, input = doc.getElementById("input")!;
  let lastPointer:ControlPointer|undefined;
  const menuPicture = (s: Selection) => s.focus.kind === "cell"
    ? selectedCellPictureForRemoval(editor.adapter, s) : selectedPicture(editor.adapter, s);
  const validate=()=>{menuPicture(editor.selection);};
  const menu=mountDrawingObjectMenu(doc,editor,"picture",{...actions,validate});
  const cellHit = (page: HTMLElement, x: number, y: number) => {
    if(!page.querySelector(":scope > svg"))return; // Existing IME/resize surface restores SVG before hit testing.
    const point=controlPoint(page,x,y), controls=editor.adapter.readModel("getPageControlLayout",Number(page.dataset.page)).controls??[];
    const contains=(c:any)=>[c.x,c.y,c.w,c.h].every(Number.isFinite)&&point.x>=c.x&&point.x<=c.x+c.w&&point.y>=c.y&&point.y<=c.y+c.h;
    const hits=controls.filter((c:any)=>c.type==="image"&&c.cellPath?.length&&!c.headerFooter&&
      (contains(c)||onControlOutline(page,c,x,y)));
    if(hits.length!==1)return;
    const box=hits[0],s=box.stableIndex,path=box.cellPath;
    const root=box.parentParaIdx??box.paraIdx;
    if(!path?.length || root===undefined || box.secIdx===undefined || box.controlIdx===undefined)return;
    const address=[box.secIdx,root,...path.flatMap(h=>[h.controlIndex,h.cellIndex,h.cellParaIndex]),box.controlIdx];
    if(!Array.isArray(s)||s.length!==address.length||
      address.some((v,i)=>!Number.isSafeInteger(v)||v<0||v!==s[i]))return;
    const focus=editor.adapter.fromPath(box.secIdx,root,path,0);
    const row=selectedCellPicture(editor.adapter,{kind:"object",focus,control:box.controlIdx});
    if(!row)return;
    const p=row.props;
    if((!p.treatAsChar&&box.wrap==="behindText")||
      Math.abs(box.w-p.width/HU_PER_CSS_PX)>.11||Math.abs(box.h-p.height/HU_PER_CSS_PX)>.11)return;
    if(!withinPictureRotation(box,p.rotationAngle,point))return;
    // The image path is rooted at the body paragraph. Nested table layout
    // also uses a cell-local paragraph and a placeholder (0,0) cell. Match
    // that form only for this path, at the actual owner cell, once per level.
    const seen = new Set<number>();
    const owns = (c:typeof box) => {
      if(c.type!=="table" || !Array.isArray(c.stableIndex))return false;
      const id=JSON.stringify(c.stableIndex);
      return path.some((h,i)=>{
        if(seen.has(i))return false;
        const table=address.slice(0,3+i*3);
        if(id!==JSON.stringify(table)) {
          if(!i)return false;
          const padded=[...table,0,0,h.controlIndex];
          if(id!==JSON.stringify(padded)){
            padded[1]=path[i-1].cellParaIndex;
            if(id!==JSON.stringify(padded)||!c.cells?.some(cell=>cell.cellIdx===h.cellIndex&&contains(cell)))return false;
          }
        }
        seen.add(i);
        return true;
      });
    };
    if(controls.some(c=>c!==box&&contains(c)&&!owns(c)))return;
    const selection:Selection={kind:"object",focus:row.focus,control:row.control};
    return {selection,outline:onControlOutline(page,box,x,y)};
  };
  const context = (e: MouseEvent, properties = false) => {
    const page = (e.target as Element).closest<HTMLElement>(".page"); if (!page || !pages.contains(page)) return;
    try {
      const client=controlClientPoint(page,e,lastPointer,editor.adapter.documentId,editor.adapter.revision);
      const cell=cellHit(page,client.x,client.y);
      const point = pagePoint(page, e.clientX, e.clientY), hit = cell?undefined:pictureCanvasHit(editor, Number(page.dataset.page), point.x, point.y);
      if (!hit&&!cell) return;
      const next = cell?.selection ?? { kind: "object" as const, focus: { kind: "body" as const, sec: hit!.sec, para: hit!.para, offset: 0 }, control: hit!.control };
      // Only the double-click property route requires property-edit support.
      if(properties&&cell){try{selectedPicture(editor.adapter,next);}catch{return;}}
      e.preventDefault(); e.stopImmediatePropagation(); if (actions.busy()) return;
      if(!cell)selectedPicture(editor.adapter, next);
      editor.adapter.assertEditable(next.focus);
      if (!sameSelection(next, editor.selection)) { editor.finishSelection(next); (cell?actions.selectionChanged??actions.changed:actions.changed)(); }
      // Native's eight stream units are not eight Unicode scalar characters.
      // Reuse the accepted whole-cell-picture object block at the exact edge.
      if(properties&&cell?.outline)actions.focus();
      else if (properties) menu.openProperties();
      else menu.openAt(e.clientX, e.clientY);
    } catch (error) { e.preventDefault(); e.stopImmediatePropagation(); menu.close(); actions.error(error); }
  };
  const doubleClick = (e: MouseEvent) => { if (e.button === 0 && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) context(e, true); };
  const pointer=(e:PointerEvent)=>{
    if(e.button!==0||e.shiftKey||e.ctrlKey||e.metaKey||e.altKey)return;
    const page=(e.target as Element).closest<HTMLElement>(".page");if(!page||!pages.contains(page))return;
    lastPointer={page,documentId:editor.adapter.documentId,revision:editor.adapter.revision,x:e.clientX,y:e.clientY,time:e.timeStamp};
    try{const hit=cellHit(page,e.clientX,e.clientY);if(!hit||hit.outline)return;
      e.preventDefault();e.stopImmediatePropagation();if(actions.busy())return;
      editor.adapter.assertEditable(hit.selection.focus);editor.finishSelection(hit.selection);
      acquireEditorPointerFocus(doc,e);
      (actions.selectionChanged??actions.changed)();actions.focus();
    }catch(error){e.preventDefault();e.stopImmediatePropagation();actions.error(error);}
  };
  const key = (e: KeyboardEvent) => {
    const keys = shortcutKeyInput(e);
    // The native picture menu advertises Ctrl+E. Keep normal text alignment and
    // other object policies outside this exact, typed picture selection.
    if(e.target===input&&editor.selection.kind==="object"&&e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey&&shortcutLetter(keys)==="e") {
      try {selectedPicture(editor.adapter,editor.selection);}catch{return;}
      e.preventDefault();e.stopImmediatePropagation();if(keys.isComposing||keys.altGraph||isProcessKey(keys)||e.repeat||!e.cancelable||actions.busy())return;
      afterShortcutRelease(input, e, () => {try{menu.remove(editor.capture());}catch(error){actions.error(error);}});return;
    }
    if (e.target === input && editor.selection.kind === "object" && tableContextKey(e)) {
      try { menuPicture(editor.selection); } catch { return; }
      e.preventDefault(); e.stopImmediatePropagation(); if (actions.busy()) return;
      try {
        const s = editor.selection;
        const boxes = s.focus.kind==='cell' ? cellPictureSelectionBoxes(editor.adapter,s).flatMap(b=>{
          const page=pages.querySelector<HTMLElement>(`[data-page="${b.pageIndex}"]`);
          return page?[{page,box:{x:b.x,y:b.y,w:b.width,h:b.height}}]:[];
        }) : Array.from(pages.querySelectorAll<HTMLElement>(".page")).flatMap(page =>
          pictureCanvasBoxes(editor, Number(page.dataset.page)).map(box => ({ page, box })))
          .filter(({ box }) => box.sec === s.focus.sec && box.para === s.focus.para && box.control === s.control);
        if (boxes.length !== 1) throw Error("이 그림의 바로 가기 메뉴 좌표는 확인되지 않았습니다. 기존 그림 목록/속성을 사용하세요.");
        const { page, box } = boxes[0];
        menu.openAt(...contextMenuAnchor(page, box.x, box.y + box.h));
      } catch (error) { menu.close(true); actions.error(error); }
      return;
    }
    menu.handleKey(e,bodyContextAppShortcut(e) || (e.altKey && shortcutLetter(keys) === "c"));
  };
  win.addEventListener("contextmenu", context, true); win.addEventListener("keydown", key, true);
  win.addEventListener("dblclick", doubleClick, true);
  win.addEventListener("pointerdown",pointer,true);
  return { sync:menu.sync, openAt:menu.openAt, dispose() {
    menu.dispose(); win.removeEventListener("pointerdown",pointer,true); win.removeEventListener("dblclick", doubleClick, true);
    win.removeEventListener("contextmenu", context, true); win.removeEventListener("keydown", key, true);
  }};
}
