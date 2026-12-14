import { HU_PER_CSS_PX } from "./layout-units.js";
import { sameSelection } from "./selection-identity.js";
import { contextMenuAnchor } from "./context-menu-placement.js";
import type {Interaction} from "./interaction.js";
import {selectedBodyTextbox,shapeCatalog} from "./shapes.js";
import {tableContextKey} from "./table-context.js";
import {bodyContextAppShortcut} from "./body-context.js";
import { mountDrawingObjectMenu, type ObjectEditActions, type ObjectMenuCommand } from "./object-context-menu.js";
import {paintedAboveDrawing,controlPoint,onControlOutline,controlClientPoint,type ControlPointer} from "./object-hit-point.js";

// Only exact body textboxes expose this context menu. Plain front-of-text
// rectangles can also use the existing object selection on a left click.
export function mountShapeContext(doc:Document,editor:Interaction,actions:{busy:()=>boolean;selectionChanged:()=>void;focus:()=>void;properties:ObjectMenuCommand;line:ObjectMenuCommand;edit:ObjectEditActions;error:(e:unknown)=>void}) {
  const win=doc.defaultView!,pages=doc.getElementById("pages")!,input=doc.getElementById("input")!;
  let lastPointer:ControlPointer|undefined;
  const selected=()=>selectedBodyTextbox(editor.adapter,editor.selection);
  const menu=mountDrawingObjectMenu(doc,editor,"textbox",{...actions,
    validate:()=>{if(!selected())throw Error("글상자 한 개를 선택하세요.");},
  });
  function boxes(page:number, layout=editor.adapter.readModel("getPageControlLayout",page).controls??[], rectangles=false){
    const rows=shapeCatalog(editor.adapter);
    return layout.flatMap((b:any)=>{
      const r=rows.find(r=>r.target.sec===b.secIdx&&r.target.para===b.paraIdx&&r.target.control===b.controlIdx);
      if(!r)return [];
      const p=r.props, rectangle=r.name==="사각형";
      if(r.name!=="글상자"&&(!rectangles||!rectangle||r.reason||p.treatAsChar||b.wrap!=="inFrontOfText"||
          !Number.isSafeInteger(b.plane)||!Number.isSafeInteger(b.zOrder)||b.paraIdx>65535||b.controlIdx>65535))return [];
      if(b.type!=="shape"||JSON.stringify(b.stableIndex)!==JSON.stringify([b.secIdx,b.paraIdx,b.controlIdx])||
          b.cellPath?.length||b.path?.length||b.headerFooter||b.noteRef||p.rotationAngle||p.horzFlip||p.vertFlip||
          ![b.x,b.y,b.w,b.h].every(Number.isFinite)||b.w<=0||b.h<=0||
          Math.abs(b.w-p.width/HU_PER_CSS_PX)>.11||Math.abs(b.h-p.height/HU_PER_CSS_PX)>.11)return [];
      return [{...b,target:r.target,page,rectangle}];
    });
  }
  const context=(e:MouseEvent,properties=false,selectionOnly=false)=>{const page=(e.target as Element).closest<HTMLElement>(".page");if(!page||!pages.contains(page))return;
    if(!page.querySelector(":scope > svg"))return;
    if(e.type==='pointerdown')lastPointer={page,documentId:editor.adapter.documentId,revision:editor.adapter.revision,x:e.clientX,y:e.clientY,time:e.timeStamp};
    try{const client=controlClientPoint(page,e,lastPointer,editor.adapter.documentId,editor.adapter.revision),xy=controlPoint(page,client.x,client.y),pageIndex=Number(page.dataset.page);
      const inside=(b:any)=>xy.x>=b.x&&xy.x<=b.x+b.w&&xy.y>=b.y&&xy.y<=b.y+b.h;
      const layout=editor.adapter.readModel("getPageControlLayout",pageIndex).controls??[];
      const hit=boxes(pageIndex,layout,selectionOnly&&e.isTrusted).filter((b:any)=>inside(b)||onControlOutline(page,b,client.x,client.y));
      if(!hit.length||layout.some((c:any)=>inside(c)&&!hit.every((b:any)=>paintedAboveDrawing(b,c))&&!hit.some((b:any)=>c.type==="shape"&&
        c.secIdx===b.secIdx&&c.paraIdx===b.paraIdx&&c.controlIdx===b.controlIdx&&!c.cellPath?.length&&!c.path?.length&&!c.headerFooter&&!c.noteRef)))return;
      // Among root shapes in the same front-of-text plane, SVG paints by
      // z-order and then by paragraph/control. Leave mixed-layer hits alone.
      if(hit.length>1){
        if(!hit.every((b:any)=>b.rectangle&&b.plane===hit[0].plane)||
           new Set(hit.map((b:any)=>JSON.stringify(b.stableIndex))).size!==hit.length)return;
        hit.sort((a:any,b:any)=>b.zOrder-a.zOrder||b.paraIdx-a.paraIdx||b.controlIdx-a.controlIdx);
      }
      const b=hit[0];
      // The outline selects the drawing. Its interior belongs to the native text hit.
      if(!b.rectangle && e.button===0 && e.type!=="contextmenu" && !onControlOutline(page,b,client.x,client.y))return;
      e.preventDefault();e.stopImmediatePropagation();if(actions.busy())return;const t=b.target;editor.adapter.assertEditable({kind:"body",sec:t.sec,para:t.para,offset:0});
      const next={kind:"object"as const,focus:{kind:"body"as const,sec:t.sec,para:t.para,offset:0},control:t.control};if(!sameSelection(next, editor.selection)){editor.finishSelection(next);actions.selectionChanged();}if(selectionOnly)actions.focus();else if(properties){if(onControlOutline(page,b,client.x,client.y))menu.openProperties();else actions.focus();}else menu.openAt(e.clientX,e.clientY);
    }catch(e2){e.preventDefault();e.stopImmediatePropagation();menu.close();actions.error(e2);}};
  const pointer=(e:PointerEvent)=>{if(e.button===0&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&!e.altKey)context(e,false,true);};
  const doubleClick=(e:MouseEvent)=>{if(e.button===0&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&!e.altKey)context(e,true);};
  const key=(e:KeyboardEvent)=>{if(e.target===input&&tableContextKey(e)&&selected()){
    e.preventDefault();e.stopImmediatePropagation();if(actions.busy())return;try{const s=editor.selection;if(s.kind!=="object")return;const matches=[...pages.querySelectorAll<HTMLElement>(".page")].flatMap(p=>boxes(Number(p.dataset.page)).map((b:any)=>({p,b}))).filter(({b})=>b.target.sec===s.focus.sec&&b.target.para===s.focus.para&&b.target.control===s.control);if(matches.length!==1)throw Error("정확한 글상자의 메뉴 좌표를 확인하지 못했습니다. 기존 속성 목록을 사용하세요.");const {p,b}=matches[0];menu.openAt(...contextMenuAnchor(p, b.x, b.y + b.h));}catch(e2){menu.close(true);actions.error(e2);}return;}
    menu.handleKey(e,bodyContextAppShortcut(e));
  };
  win.addEventListener("pointerdown",pointer,true);win.addEventListener("contextmenu",context,true);
  win.addEventListener("dblclick",doubleClick,true);win.addEventListener("keydown",key,true);
  return {sync:menu.sync,openAt:menu.openAt,dispose(){
    menu.dispose();win.removeEventListener("pointerdown",pointer,true);win.removeEventListener("contextmenu",context,true);
    win.removeEventListener("dblclick",doubleClick,true);win.removeEventListener("keydown",key,true);
  }};
}
