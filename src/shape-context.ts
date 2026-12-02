import { contextMenuAnchor, showContextMenuAt } from "./context-menu-placement.js";
import {registerPopupLifetime} from './menu-lifetime.js';
import type {Interaction} from "./interaction.js";
import {shapeCatalog} from "./shapes.js";
import {clipboardSupport} from "./clipboard-ui-state.js";
import {editorFeedbackText} from "./editor-feedback-text.js";
import {assertSelectedBodyTextbox} from "./object-clipboard.js";
import {sameFormatTarget} from "./integration/a-format-input-guard.js";
import {tableContextKey} from "./table-context.js";
import {bodyContextAppShortcut} from "./body-context.js";
import { renderObjectContextItems, sharedObjectMenuCommands, type ObjectMenuCommand } from "./object-context-menu.js";
import {controlPoint,onControlOutline,controlClientPoint,type ControlPointer} from "./object-hit-point.js";

// Only exact body textboxes expose this context menu. Plain front-of-text
// rectangles can also use the existing object selection on a left click.
// No drag/resize or cell/group addressing policy is added.
export function mountShapeContext(doc:Document,editor:Interaction,actions:{busy:()=>boolean;changed:()=>void;selectionChanged:()=>void;focus:()=>void;properties:()=>void;line:ObjectMenuCommand;error:(e:unknown)=>void}) {
  const win=doc.defaultView!,pages=doc.getElementById("pages")!,input=doc.getElementById("input")!;
  const popup=doc.createElement("div");popup.id="shape-context-menu";popup.hidden=true;popup.setAttribute("role","menu");popup.setAttribute("aria-label","글상자 바로 가기 메뉴");doc.body.append(popup);
  let captured:ReturnType<Interaction["capture"]>|undefined;
  let lastPointer:ControlPointer|undefined;
  function selected(){const s=editor.selection;if(s.kind!=="object"||s.focus.kind!=="body")return;return shapeCatalog(editor.adapter).find(r=>r.name==="글상자"&&r.target.sec===s.focus.sec&&r.target.para===s.focus.para&&r.target.control===s.control);}
  const close=(focus=false)=>{popup.hidden=true;captured=undefined;if(focus)actions.focus();};
  const valid=()=>!!captured&&sameFormatTarget(captured,editor.capture())&&!!selected();
  const shared = sharedObjectMenuCommands(doc, editor, actions);
  const reason=(id:string)=>{
    const command = shared.get(id);
    if (command) return command.reason();
    if(actions.busy())return "입력·저장·열린 대화상자를 먼저 마치세요.";
    if(id==="copy"||id==="cut")return clipboardSupport(editor,id).reason??"";
    if(id==="properties")return selected()?.propertiesReason??"";
    if(id==="delete"){
      try {
        const selection = editor.selection;
        editor.adapter.assertEditable(selection.focus);
        assertSelectedBodyTextbox(editor.adapter, selection);
        return "";
      } catch (error) { return editorFeedbackText(error); }
    }
    return "이 글상자 명령의 UI 연결은 미지원입니다. 원본과 내부 내용을 유지합니다.";
  };
  const sync = () => {
    if (!captured) return;
    try {
      if (!valid() || actions.busy()) { close(); return; }
      for (const [id, button] of buttons) button.hidden = button.disabled = !!reason(id);
    } catch { close(); }
  };
  const activate = (id: string) => {
    try {
      if (!valid()) throw Error("문서·선택한 글상자가 바뀌었습니다. 메뉴를 다시 여세요.");
      const why = reason(id);
      if (why) throw Error(why);
      const target = captured!;
      close();
      const command = shared.get(id);
      if (command) command.run(target);
      else if (id === "properties") actions.properties();
      else if (id === "delete") {
        editor.execute({type:"picture",change:{action:"delete"}},target);
        actions.changed();
        actions.focus();
      }
      else {
        actions.focus();
        input.dispatchEvent(new ClipboardEvent(id, {bubbles: true, cancelable: true}));
      }
    } catch (error) {
      close(true);
      actions.error(error);
    }
  };
  const buttons=renderObjectContextItems(popup,"textbox",activate,"shapeContextAction");
  function boxes(page:number, layout=editor.adapter.call("getPageControlLayout",page).controls??[], rectangles=false){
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
          Math.abs(b.w-p.width/75)>.11||Math.abs(b.h-p.height/75)>.11)return [];
      return [{...b,target:r.target,page,rectangle}];
    });
  }
  function open(x:number,y:number){
    captured=editor.capture();sync();if(!captured)return;
    const first = [...buttons.values()].find(button => !button.hidden);
    if (!first) { close(true); return; }
    for(const menu of doc.querySelectorAll<HTMLDetailsElement>("#main-menu details[open]"))menu.open=false;
    showContextMenuAt(popup, x, y);
    first.focus({preventScroll: true});
  }
  const context=(e:MouseEvent,properties=false,selectionOnly=false)=>{const page=(e.target as Element).closest<HTMLElement>(".page");if(!page||!pages.contains(page))return;
    if(!page.querySelector(":scope > svg"))return;
    if(e.type==='pointerdown')lastPointer={page,documentId:editor.adapter.documentId,revision:editor.adapter.revision,x:e.clientX,y:e.clientY,time:e.timeStamp};
    try{const client=controlClientPoint(page,e,lastPointer,editor.adapter.documentId,editor.adapter.revision),xy=controlPoint(page,client.x,client.y),pageIndex=Number(page.dataset.page);
      const inside=(b:any)=>xy.x>=b.x&&xy.x<=b.x+b.w&&xy.y>=b.y&&xy.y<=b.y+b.h;
      const layout=editor.adapter.call("getPageControlLayout",pageIndex).controls??[];
      const hit=boxes(pageIndex,layout,selectionOnly&&e.isTrusted).filter((b:any)=>inside(b)||onControlOutline(page,b,client.x,client.y));
      if(!hit.length||layout.some((c:any)=>inside(c)&&!hit.some((b:any)=>c.type==="shape"&&
        c.secIdx===b.secIdx&&c.paraIdx===b.paraIdx&&c.controlIdx===b.controlIdx&&!c.cellPath?.length&&!c.path?.length&&!c.headerFooter&&!c.noteRef)))return;
      // Among root shapes in the same front-of-text plane, SVG paints by
      // z-order and then by paragraph/control. Leave mixed-layer hits alone.
      if(hit.length>1){
        if(!hit.every((b:any)=>b.rectangle&&b.plane===hit[0].plane)||
           new Set(hit.map((b:any)=>JSON.stringify(b.stableIndex))).size!==hit.length)return;
        hit.sort((a:any,b:any)=>b.zOrder-a.zOrder||b.paraIdx-a.paraIdx||b.controlIdx-a.controlIdx);
      }
      const b=hit[0];
      e.preventDefault();e.stopImmediatePropagation();if(actions.busy())return;const t=b.target;editor.adapter.assertEditable({kind:"body",sec:t.sec,para:t.para,offset:0});
      const next={kind:"object"as const,focus:{kind:"body"as const,sec:t.sec,para:t.para,offset:0},control:t.control};if(JSON.stringify(next)!==JSON.stringify(editor.selection)){editor.selection=next;actions.selectionChanged();}if(selectionOnly)actions.focus();else if(properties){if(onControlOutline(page,b,client.x,client.y))actions.properties();else actions.focus();}else open(e.clientX,e.clientY);
    }catch(e2){e.preventDefault();e.stopImmediatePropagation();close();actions.error(e2);}};
  const pointer=(e:PointerEvent)=>{if(e.button===0&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&!e.altKey)context(e,false,true);};
  const doubleClick=(e:MouseEvent)=>{if(e.button===0&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&!e.altKey)context(e,true);};
  const key=(e:KeyboardEvent)=>{if(e.target===input&&tableContextKey(e)&&selected()){
    e.preventDefault();e.stopImmediatePropagation();if(actions.busy())return;try{const s=editor.selection;if(s.kind!=="object")return;const matches=[...pages.querySelectorAll<HTMLElement>(".page")].flatMap(p=>boxes(Number(p.dataset.page)).map((b:any)=>({p,b}))).filter(({b})=>b.target.sec===s.focus.sec&&b.target.para===s.focus.para&&b.target.control===s.control);if(matches.length!==1)throw Error("정확한 글상자의 메뉴 좌표를 확인하지 못했습니다. 기존 속성 목록을 사용하세요.");const {p,b}=matches[0];open(...contextMenuAnchor(p, b.x, b.y + b.h));}catch(e2){close(true);actions.error(e2);}return;}
    if(popup.hidden||!popup.contains(e.target as Node))return;e.stopImmediatePropagation();if(e.isComposing||e.keyCode===229||e.repeat){e.preventDefault();return;}if(e.key==="Escape"||e.key==="Tab"){e.preventDefault();close(true);return;}if(bodyContextAppShortcut(e)){e.preventDefault();return;}if(e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.shiftKey&&e.key.toLowerCase()==="e"){e.preventDefault();activate("delete");return;}if(e.ctrlKey||e.altKey||e.metaKey)return;
    if(e.key.toLowerCase()==="p"){e.preventDefault();activate("properties");return;}const enabled=[...buttons.values()].filter(b=>!b.disabled),at=enabled.indexOf(doc.activeElement as HTMLButtonElement);if(["ArrowDown","ArrowUp","Home","End"].includes(e.key)){e.preventDefault();enabled[e.key==="Home"?0:e.key==="End"?enabled.length-1:(at+(e.key==="ArrowUp"?-1:1)+enabled.length)%enabled.length]?.focus();}else if(!["Enter"," "].includes(e.key))e.preventDefault();};
  const disposeLifetime=registerPopupLifetime(doc,{root:popup,close:()=>close(),focus:actions.focus}),relocated=()=>close();
  win.addEventListener("pointerdown",pointer,true);win.addEventListener("contextmenu",context,true);win.addEventListener("dblclick",doubleClick,true);win.addEventListener("keydown",key,true);win.addEventListener("resize",relocated);doc.getElementById("viewport")?.addEventListener("scroll",relocated);
  return {sync,dispose(){disposeLifetime();close();popup.remove();win.removeEventListener("pointerdown",pointer,true);win.removeEventListener("contextmenu",context,true);win.removeEventListener("dblclick",doubleClick,true);win.removeEventListener("keydown",key,true);win.removeEventListener("resize",relocated);doc.getElementById("viewport")?.removeEventListener("scroll",relocated);}};
}
