import { HU_PER_CSS_PX } from "./layout-units.js";
import { sameSelection } from "./selection-identity.js";
import { afterShortcutRelease, isProcessKey, shortcutKeyInput, shortcutLetter } from "./shortcut-letter.js";
import { contextMenuAnchor } from "./context-menu-placement.js";
import type { Interaction } from "./interaction.js";
import { pictureCanvasBoxes, pictureCanvasHit } from "./picture-canvas.js";
import { selectedPicture } from "./pictures.js";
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
    if((!p.treatAsChar&&box.wrap==="behindText")||p.rotationAngle||p.horzFlip||p.vertFlip||p.cropLeft||p.cropTop||p.cropRight||p.cropBottom||
      Math.abs(box.w-p.width/HU_PER_CSS_PX)>.11||Math.abs(box.h-p.height/HU_PER_CSS_PX)>.11)return;
    // Core represents a nested table node with a placeholder (0,0) cell
    // address followed by its control index. Normalize that table address
    // before comparing with the image's actual ancestor tables.
    const owners = new Set(path.flatMap((h,i)=>{
      const prefix=address.slice(0,2+i*3);
      const table=[...prefix,h.controlIndex];
      return i===0?[JSON.stringify(table)]:[
        JSON.stringify(table),JSON.stringify([...table,0,0,h.controlIndex]),
      ];
    }));
    if(controls.some((c:any)=>c!==box&&contains(c)&&
      !(c.type==="table"&&owners.has(JSON.stringify(c.stableIndex)))))return;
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
      editor.adapter.assertEditable(hit.selection.focus);editor.finishSelection(hit.selection);(actions.selectionChanged??actions.changed)();actions.focus();
    }catch(error){e.preventDefault();e.stopImmediatePropagation();actions.error(error);}
  };
  const key = (e: KeyboardEvent) => {
    const keys = shortcutKeyInput(e);
    // The native picture menu advertises Ctrl+E. Keep normal text alignment and
    // other object policies outside this exact, typed picture selection.
    if(e.target===input&&editor.selection.kind==="object"&&editor.selection.focus.kind==="body"&&e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey&&shortcutLetter(keys)==="e") {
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
