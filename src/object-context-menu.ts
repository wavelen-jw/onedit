import { isProcessKey, shortcutKeyInput, shortcutLetter } from "./shortcut-letter.js";
import { focusObjectPropertySection } from './hancom-object-dialog.js';
import { captionTarget } from "./captions.js";
import { editorFeedbackText } from "./editor-feedback-text.js";
import { showContextMenuAt } from "./context-menu-placement.js";
import { sameFormatTarget } from "./integration/a-format-input-guard.js";
import { registerPopupLifetime } from "./menu-lifetime.js";
import type { Interaction } from "./interaction.js";
import type { EditAction } from "./integration/a-edit-menu.js";

export type ObjectMenuCommand = {
  reason(): string;
  run(target: ReturnType<Interaction["capture"]>): void;
};
export type ObjectEditActions = {
  state: () => ReadonlyMap<EditAction,string>;
  invoke: (id:EditAction,target:ReturnType<Interaction["capture"]>)=>void;
};

/** Own one popup's captured editor selection and its common lifecycle. */
export function objectContextSession(popup: HTMLElement, editor: Interaction,
  actions: {busy: () => boolean; focus: () => void; validate?: () => void; reset?: () => void}) {
  let target: ReturnType<Interaction["capture"]> | undefined;
  const close = (focus = false) => {
    target = undefined;
    popup.hidden = true;
    actions.reset?.();
    if (focus) actions.focus();
  };
  const current = () => {
    if (!target || actions.busy()) return false;
    try {
      if (!sameFormatTarget(target, editor.capture())) return false;
      actions.validate?.();
      return true;
    } catch { return false; }
  };
  const open = (x: number, y: number, project: () => HTMLButtonElement | undefined) => {
    if (actions.busy()) return false;
    target = editor.capture();
    if (!current()) { close(); return false; }
    const doc = popup.ownerDocument;
    for (const menu of doc.querySelectorAll<HTMLDetailsElement>("#main-menu details[open], #table-tools[open]")) menu.open = false;
    const first = project();
    if (!target || !first) { close(true); return false; }
    showContextMenuAt(popup, x, y);
    first.focus({preventScroll:true});
    return true;
  };
  const dispose = registerPopupLifetime(popup.ownerDocument, {root:popup, close:() => close(), focus:actions.focus});
  return {get target() { return target; }, close, current, open, dispose() { dispose(); close(); }};
}

export function objectLineCommand(
  doc: Document,
  resolve: () => { dialog: "#picture-dialog" | "#shape-dialog"; open: () => void },
) {
  return {
    reason() {
      try { resolve(); return ""; }
      catch (error) { return editorFeedbackText(error); }
    },
    run() {
      const { dialog, open } = resolve();
      open();
      const root = doc.querySelector(`${dialog}[open]`);
      if (!root) return; // The property dialog handles and reports its own admission failures.
      if (!focusObjectPropertySection(root, "line")) throw Error("현재 개체의 선 속성을 열 수 없습니다.");
    },
  };
}

export function objectCaptionCommand(doc: Document, editor: Interaction, busy: () => boolean): ObjectMenuCommand {
  return {
    reason() {
      try {
        if (busy()) return "현재 작업을 마친 후 사용하세요.";
        captionTarget(editor.adapter, editor.selection);
        return "";
      } catch (error) {
        return editorFeedbackText(error);
      }
    },
    run() { doc.dispatchEvent(new CustomEvent("rhwp:remaining-open", {detail: "caption"})); },
  };
}

export function sharedObjectMenuCommands(
  doc: Document,
  editor: Interaction,
  actions: { busy(): boolean; line: ObjectMenuCommand },
): ReadonlyMap<string, ObjectMenuCommand> {
  const commands = new Map<string, ObjectMenuCommand>();
  commands.set("caption", objectCaptionCommand(doc, editor, actions.busy));
  commands.set("line", actions.line);
  return commands;
}

const objectContextItems: readonly (readonly [string, string, string?, boolean?])[] = [
  ["properties", "개체 속성…", "P"],
  ["cut", "잘라내기", "Ctrl+X"],
  ["copy", "복사", "Ctrl+C"],
  ["line", "선 속성…", "L"],
  ["caption", "캡션 넣기…", "Alt+N,C / Alt+N+C"],
  ["delete", "지우기", "Ctrl+E", true],
];

function renderObjectContextItems(popup:HTMLElement,kind:"picture"|"textbox",activate:(id:string)=>void,dataName:"pictureContextAction"|"shapeContextAction") {
  popup.classList.add("object-ui1-context");popup.dataset.objectKind=kind;
  const buttons=new Map<string,HTMLButtonElement>();
  for(const [id,label,shortcut,separator]of objectContextItems) {
    const b=document.createElement("button"),text=document.createElement("span"),key=document.createElement("span");b.type="button";b.setAttribute("role","menuitem");b.dataset[dataName]=id;
    text.textContent=label;key.textContent=shortcut??"";key.className="object-menu-shortcut";b.append(text,key);if(separator)b.classList.add("object-menu-separator");b.onclick=()=>activate(id);popup.append(b);buttons.set(id,b);
  }
  return buttons;
}

export function mountDrawingObjectMenu(doc:Document, editor:Interaction, kind:"picture"|"textbox",
  actions:{busy:()=>boolean;focus:()=>void;error:(e:unknown)=>void;edit:ObjectEditActions;
    validate:()=>void;properties:ObjectMenuCommand;line:ObjectMenuCommand}) {
  const viewport=doc.getElementById("viewport");
  const win=doc.defaultView!, picture=kind==="picture";
  const popup=doc.createElement("div");
  popup.id=picture?"picture-context-menu":"shape-context-menu";
  popup.setAttribute("role","menu");
  popup.setAttribute("aria-label",`${picture?"그림":"글상자"} 바로 가기 메뉴`);
  popup.hidden=true;
  doc.body.append(popup);
  const session=objectContextSession(popup,editor,actions);
  const commands=new Map(sharedObjectMenuCommands(doc,editor,actions));
  commands.set("properties",actions.properties);
  const isEdit=(id:string):id is "copy"|"cut"|"delete"=>id==="copy"||id==="cut"||id==="delete";
  const remove=(target:ReturnType<Interaction["capture"]>)=>actions.edit.invoke("delete",target);
  const sync=()=>{
    if (!session.target) return;
    if (!session.current()) { session.close(); return; }
    const edits=actions.edit.state();
    for(const [id,button] of buttons)button.hidden=button.disabled=!!(isEdit(id)?edits.get(id):commands.get(id)?.reason());
  };
  const activate=(id:string)=>{
    try {
      const target=session.target;
      if (!target || !session.current()) throw Error("문서나 선택한 개체가 바뀌었습니다. 메뉴를 다시 여세요.");
      if(isEdit(id)){session.close();actions.edit.invoke(id,target);return;}
      const command=commands.get(id)!;
      const reason=command.reason();
      if(reason)throw Error(reason);
      session.close();
      command.run(target);
    } catch(error) { session.close(true); actions.error(error); }
  };
  const buttons=renderObjectContextItems(popup,kind,activate,picture?"pictureContextAction":"shapeContextAction");
  const enabled=()=>[...buttons.values()].filter(button=>!button.hidden&&!button.disabled);
  const openAt=(x:number,y:number)=>session.open(x,y,()=>{sync();return enabled()[0];});
  const handleKey=(e:KeyboardEvent,blockShortcut:boolean)=>{
    if(popup.hidden||!popup.contains(e.target as Node))return;
    e.stopImmediatePropagation();
    const key = shortcutKeyInput(e, true);
    if(key.isComposing || key.altGraph || isProcessKey(key) || e.repeat || blockShortcut){e.preventDefault();return;}
    if(key.key==="Escape"||key.key==="Tab"){e.preventDefault();session.close(true);return;}
    if(e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.shiftKey&&shortcutLetter(key)==="e"){e.preventDefault();activate("delete");return;}
    if(e.ctrlKey||e.altKey||e.metaKey)return;
    if(shortcutLetter(key)==="p"){e.preventDefault();activate("properties");return;}
    if(["ArrowDown","ArrowUp","Home","End"].includes(key.key)){
      e.preventDefault();
      const list=enabled(),at=list.indexOf(doc.activeElement as HTMLButtonElement);
      list[key.key==="Home"?0:key.key==="End"?list.length-1:(at+(key.key==="ArrowUp"?-1:1)+list.length)%list.length]?.focus({preventScroll:true});
    }else if(key.key!=="Enter"&&key.key!==" ")e.preventDefault();
  };
  const relocated=()=>session.close();
  const openProperties=()=>{
    const reason=actions.properties.reason();
    if(reason)throw Error(reason);
    actions.properties.run(editor.capture());
  };
  win.addEventListener("resize",relocated);
  viewport?.addEventListener("scroll",relocated);
  return {sync,openAt,handleKey,remove,openProperties,close:session.close,dispose(){
    session.dispose();popup.remove();win.removeEventListener("resize",relocated);viewport?.removeEventListener("scroll",relocated);
  }};
}
