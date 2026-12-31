import { bindModalNavigation, closeEditorDialog, showDocumentEditingDialog } from "./editor-popup-focus.js";
import { editorFeedbackText } from "./editor-feedback-text.js";
import { formatInputGuard, sameFormatTarget } from "./integration/a-format-input-guard.js";
import type { Interaction } from "./interaction.js";
import type { Command, Props } from "./model.js";
import { styleCatalog, type StyleRow } from "./style-definitions.js";
import { styleAt } from "./style-observation.js";

// A single entrance for both editors. No definitions are read while typing.
// The command, including its undo, is owned by the active editor transaction.
export function mountStyleManager(root: HTMLElement, editor: Interaction, actions: {
  busy: () => boolean;
  execute: (command: Command, captured: ReturnType<Interaction["capture"]>) => void;
  changed: () => void;
}) {
  const doc = root.ownerDocument;
  const dialog = doc.createElement("dialog");
  dialog.id = "style-manager";
  dialog.className = "manager-dialog";
  dialog.setAttribute("aria-label", "문단·글자 스타일");
  const form = doc.createElement("form"), title = doc.createElement("h2");
  form.id = "style-manager-form";
  title.textContent = "문단·글자 스타일";
  form.append(title);
  const fields = doc.createElement("section");
  form.append(fields);
  function field<T extends HTMLSelectElement|HTMLInputElement>(holder: HTMLElement, text:string, input:T, name:string) {
    const label = doc.createElement("label");
    input.name = name;
    label.append(text,input);holder.append(label);
    return input;
  }
  function select(holder:HTMLElement,label:string,name:string,choices:string[][]) {
    const input = field(holder,label,doc.createElement("select"),name);
    for(const [value,text] of choices) input.add(new Option(text,value));
    return input;
  }
  const operation = select(fields,"작업","operation",[
    ["apply","스타일 적용"],["create","새 문단 스타일 만들기"],["character","새 글자 스타일 만들기"],["update","스타일 편집"],["delete","미사용 스타일 삭제"],
  ]);
  const source = select(fields,"기준 스타일","source",[]);
  const reset = field(fields,"직접 지정한 서식을 스타일 기본값으로 초기화",doc.createElement("input"),"resetDirect");
  reset.type="checkbox";
  const definitions = doc.createElement("fieldset");
  const legend = doc.createElement("legend");legend.textContent="스타일 설정";
  definitions.append(legend);
  fields.append(definitions);
  const name = field(definitions,"이름",doc.createElement("input"),"styleName");
  const english = field(definitions,"영문 이름",doc.createElement("input"),"englishName");
  const next = select(definitions,"다음 문단 스타일","next",[]);
  const size = field(definitions,"글자 크기 (pt)",doc.createElement("input"),"size");
  size.type="number";size.min="1";size.max="200";size.step=".01";size.placeholder="유지";
  const bold = select(definitions,"굵게","bold",[["","유지"],["yes","적용"],["no","해제"]]);
  const alignment = select(definitions,"정렬","alignment",[["","유지"],["left","왼쪽"],["center","가운데"],["right","오른쪽"],["justify","양쪽"]]);
  const note = doc.createElement("p"), error = doc.createElement("p");
  error.setAttribute("role","alert");
  fields.append(note,error);
  const footer = doc.createElement("footer"), confirm = doc.createElement("button"), cancel = doc.createElement("button");
  footer.className = "manager-footer";
  confirm.type="submit";cancel.type="button";cancel.textContent="취소";
  footer.append(confirm,cancel);form.append(footer);
  dialog.append(form);root.append(dialog);
  const guard = formatInputGuard(form,{deferPointerSubmit:true});
  bindModalNavigation(form,dialog);
  const close = ()=>{guard.close();closeEditorDialog(dialog)};
  guard.bindCancel(cancel,close);
  let target:ReturnType<Interaction["capture"]>|undefined;
  let rows:StyleRow[]=[];
  function refresh() {
    const original = rows[Number(source.value)], mode = operation.value;
    const create = mode==="create" || mode==="character", update = mode==="update";
    const character = create ? mode==="character" : original.type===1;
    next.parentElement!.hidden=alignment.parentElement!.hidden=character;
    reset.parentElement!.hidden = mode!=="apply" || character;
    reset.checked = false;
    definitions.hidden = definitions.disabled = !create&&!update;
    name.required = create||update;
    name.value = create?"":original.name;
    english.value = create?"":original.englishName;
    next.value = String(character && create ? 0 : original.nextStyleId);
    size.value=bold.value=alignment.value="";
    error.textContent="";
    confirm.textContent = create?"만들기":update?"변경":mode==="delete"?"삭제":"적용";
    note.textContent = create ? "기준 스타일을 복제합니다. 만든 스타일은 목록에서 선택해 적용하세요." :
      update ? (character ? "이후 적용하는 글자의 모양이 바뀝니다. 이미 적용한 글자는 그대로 유지합니다." :
        "이 스타일을 사용하는 다른 문단에도 변경이 반영될 수 있습니다.") :
      mode==="delete"?"사용하지 않고 다른 참조가 없는 스타일만 삭제할 수 있습니다." :
      character ? "선택한 글자에만 적용합니다. 문단 모양은 유지됩니다." :
      "선택한 문단 전체에 적용됩니다.";
  }
  operation.onchange=()=>{
    for (const option of Array.from(source.options))
      option.disabled = operation.value==="create" && rows[Number(option.value)].type===1;
    if (source.selectedOptions[0]?.disabled) source.value="0";
    refresh();
  };
  source.onchange=refresh;
  dialog.addEventListener("close",()=>{
    if(dialog.open)return;
    guard.close();target=undefined;rows=[];source.replaceChildren();next.replaceChildren();form.reset();
  });
  form.onsubmit = event=>{
    event.preventDefault();
    if(!target||!dialog.open||!guard.ready())return;
    try {
      if(actions.busy() || !sameFormatTarget(target,editor.capture()))
        throw Error("문서 또는 선택이 변경되었습니다. 스타일을 다시 여세요.");
      const id = Number(source.value), mode = operation.value;
      if(!source.value||!rows[id])throw Error("스타일을 선택하세요.");
      let command: Command;
      if(mode==="apply")command={type:"style",id,resetDirect:reset.checked};
      else if(mode==="delete")command={type:"style-manage",request:{operation:"delete",id}};
      else {
        const keepNext=mode==="update" && rows[id].type===1;
        if(!keepNext&&!next.value)throw Error("다음 문단 스타일을 선택하세요.");
        const char:Props={};
        if(size.value)char.fontSize=Math.round(size.valueAsNumber*100);
        if(bold.value)char.bold=bold.value==="yes";
        const settings={name:name.value,englishName:english.value,nextStyleId:keepNext?rows[id].nextStyleId:Number(next.value),
          ...(Object.keys(char).length?{char}:{}),...(alignment.value?{paragraph:{alignment:alignment.value}}:{})};
        command={type:"style-manage",request:mode==="character"?{operation:"create",baseId:id,character:true,...settings}:mode==="create"?{operation:"create",baseId:id,...settings}:{operation:"update",id,...settings}};
      }
      actions.execute(command,target);
      guard.consume();close();
      actions.changed();
    } catch(e) {error.textContent=editorFeedbackText(e);}
  };
  return {dialog,show(){
    if(actions.busy()||dialog.open)return;
    const captured=editor.capture();
    const targets=editor.styleTargets();
    const current=styleAt(editor.adapter,targets[0].p).id;
    rows=styleCatalog(editor.adapter);
    source.replaceChildren();next.replaceChildren();
    for(const row of rows) {
      source.add(new Option(row.type===1 ? row.name+" (글자)" : row.name,String(row.id)));
      if(row.type===0) next.add(new Option(row.name,String(row.id)));
    }
    if(!source.options.length)throw Error("문단 스타일이 없습니다.");
    if(rows[current]?.type===0)source.value=String(current);
    operation.value="apply";refresh();target=captured;
    guard.open();showDocumentEditingDialog(dialog);
    source.focus();
  },dispose:()=>guard.dispose()};
}
