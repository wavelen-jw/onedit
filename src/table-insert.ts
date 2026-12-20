import { bindLocalFormAction } from "./local-form-action.js";
import { mmToHu } from "./layout-units.js";
import { tableCreationShortcuts } from "./editor-key-sequence.js";
import { bindModalNavigation, closeEditorDialog, keepDialogFieldFocus, showDocumentEditingDialog } from "./editor-popup-focus.js";
import {activeWorkset,displayedControl} from './active-workset.js';
import { assertTableEntry, sameTableTarget, tableEntryReason, type TableTarget as EntryTarget } from "./table-command-access.js";
import type { Interaction } from "./interaction.js";
import type { Command } from "./model.js";
import { formatInputGuard } from "./integration/a-format-input-guard.js";
import { bodyTableSelection } from "./table-insert-target.js";

type EntryMode = "create" | "convert";

// A bounded UI draft, not a new Core limit or a new table/geometry command.
export function tableInsertCommand(rows: string, cols: string, inline: boolean, widthMm?: string): Extract<Command,{type:"insert-table"}> {
  if (!/^\d+$/.test(rows) || !/^\d+$/.test(cols)) throw Error("줄 수와 칸 수에 양의 정수를 입력하세요.");
  const r=Number(rows),c=Number(cols);
  if (!Number.isSafeInteger(r)||!Number.isSafeInteger(c)||r<1||c<1||r>20||c>20||r*c>100)
    throw Error("현재 표 만들기 화면은 줄·칸 각각 1~20, 합계 100셀까지 지원합니다.");
  if (!inline) {
    if (widthMm !== undefined) throw Error("떠 있는 표는 삽입 후 너비를 조절하세요.");
    return {type:"insert-table",rows:r,cols:c};
  }
  const command = {type:"insert-table" as const,rows:r,cols:c,inline:true};
  if (widthMm === undefined) return command;
  const value = widthMm.trim();
  const widthHu = Math.round(mmToHu(Number(value)));
  if (!/^\d+(?:\.\d+)?$/.test(value) || !Number.isSafeInteger(widthHu) || widthHu <= 0)
    throw Error("표 너비를 0보다 큰 mm 값으로 입력하세요.");
  return {...command,widthHu};
}

export function assertTableInsertTarget(editor: Interaction, target: EntryTarget, busy=false) {
  return assertTableEntry(editor, target, "create", busy);
}

export function mountTableInsert(doc: Document, editor: Interaction, actions: {
  busy:()=>boolean;
  execute:(command:Extract<Command,{type:"insert-table" | "convert-body-selection-to-table"}>,target:ReturnType<Interaction["capture"]>)=>void;
  error:(error:unknown)=>void;
  changed:()=>void;
}) {
  const dialog=doc.createElement("dialog"),form=doc.createElement("form");
  dialog.id="table-insert-dialog";dialog.setAttribute("aria-label","표 만들기");form.id="table-insert-form";form.noValidate=true;
  form.innerHTML='<h2>표 만들기</h2><fieldset><legend>표 크기</legend><label>줄 수 <input name="rows" type="number" min="1" max="20" step="1" value="2"></label><label>칸 수 <input name="cols" type="number" min="1" max="20" step="1" value="2"></label><label data-inline-mode><input type="checkbox" name="inline" checked>글자처럼 취급</label><label data-width-mode>너비 <select name="widthMode"><option value="default">기본 너비</option><option value="fixed">직접 지정</option></select></label><label data-fixed-width>너비 (mm) <input name="widthMm" type="number" min="0.01" step="any" inputmode="decimal"></label></fieldset><p data-table-location></p><output aria-live="polite"></output><div class="table-insert-footer"><button type="button" data-cancel>취소</button><button type="submit">만들기</button></div>';
  dialog.append(form);doc.body.append(dialog);
  const rows=form.querySelector<HTMLInputElement>('[name="rows"]')!,cols=form.querySelector<HTMLInputElement>('[name="cols"]')!,location=form.querySelector<HTMLElement>("[data-table-location]")!,note=form.querySelector("output")!,ok=form.querySelector<HTMLButtonElement>('[type="submit"]')!;
  const heading = form.querySelector('h2')!;
  const sizeFields = form.querySelector('fieldset')!;
  const conversionFields = doc.createElement('fieldset');
  conversionFields.innerHTML = `<legend>분리 방법</legend>
    <label><input type="radio" name="conversionMode" value="auto" checked>자동으로 넣기</label>
    <label><input type="radio" name="conversionMode" value="manual">분리 방법 지정</label>
    <fieldset data-separators aria-label="구분자" disabled>
      <label><input type="radio" name="separator" value="tab" checked>탭</label>
      <label><input type="radio" name="separator" value="comma">쉼표</label>
      <label><input type="radio" name="separator" value="spaces">3칸 이상의 빈칸</label>
      <label><input type="radio" name="separator" value="lines">선 그리기 문자</label>
      <label><input type="radio" name="separator" value="characters">기타 문자</label>
      <label><input type="radio" name="separator" value="literal">문자열</label>
      <label data-delimiter hidden>구분할 값 <input name="delimiter" type="text" disabled></label>
    </fieldset>
    <label><input type="checkbox" name="keepSeparator">구분자 유지</label>`;
  conversionFields.hidden = conversionFields.disabled = true;
  sizeFields.after(conversionFields);
  const automatic = conversionFields.querySelector<HTMLInputElement>('[value="auto"]')!;
  const tab = conversionFields.querySelector<HTMLInputElement>('[value="tab"]')!;
  const separatorFields = conversionFields.querySelector<HTMLFieldSetElement>('[data-separators]')!;
  const delimiterLabel = conversionFields.querySelector<HTMLElement>('[data-delimiter]')!;
  const delimiter = conversionFields.querySelector<HTMLInputElement>('[name="delimiter"]')!;
  const keepSeparator = conversionFields.querySelector<HTMLInputElement>('[name="keepSeparator"]')!;
  type Separator = NonNullable<Extract<Command, {type:"convert-body-selection-to-table"}>["options"]>["separator"];
  const chosenSeparator = () => conversionFields.querySelector<HTMLInputElement>('[name="separator"]:checked')!.value as Separator;
  const syncConversion = () => {
    const separator = chosenSeparator();
    separatorFields.disabled = automatic.checked;
    delimiter.disabled = delimiterLabel.hidden = automatic.checked || (separator !== 'characters' && separator !== 'literal');
  };
  conversionFields.addEventListener('change', syncConversion);
  const cancel = form.querySelector<HTMLButtonElement>('[data-cancel]')!;
  const widthMode=form.querySelector<HTMLSelectElement>('[name="widthMode"]')!,widthMm=form.querySelector<HTMLInputElement>('[name="widthMm"]')!;
  const widthModeLabel=form.querySelector<HTMLElement>('[data-width-mode]')!,fixedWidthLabel=form.querySelector<HTMLElement>('[data-fixed-width]')!;
  const inline=form.querySelector<HTMLInputElement>('[name="inline"]')!;
  const syncWidth=()=>{
    const inBody=captured?.selection.focus.kind==="body" || captured?.selection.kind==="table";
    inline.disabled=inline.parentElement!.hidden=captured?.selection.kind!=="caret"||!inBody;
    widthMode.disabled=widthModeLabel.hidden=!inBody||!inline.checked;
    widthMm.disabled=fixedWidthLabel.hidden=!inBody||!inline.checked||widthMode.value!=="fixed";
  };
  inline.addEventListener("change",()=>{
    syncWidth();
    location.textContent=inline.checked?"본문 커서에 글자처럼 삽입합니다.":"본문 커서에 떠 있는 표로 삽입합니다.";
  });
  widthMode.addEventListener("change",syncWidth);
  const guard=formatInputGuard(form);let captured:ReturnType<Interaction["capture"]>|undefined;
  const assertTarget = (mode: EntryMode, target: EntryTarget) =>
    assertTableEntry(editor, target, mode, actions.busy());
  const reason = (mode: EntryMode) => tableEntryReason(editor, mode, actions.busy());
  const entries:{button:HTMLButtonElement;mode:EntryMode}[]=[];
  const sync=(menuOpening=false)=>{
    if(activeWorkset(doc)&&!menuOpening&&!dialog.open&&!entries.some(e=>displayedControl(e.button)))return;
    const reasons = {create: reason("create"), convert: reason("convert")};
    for(const {button,mode} of entries){
      const blocked=reasons[mode];
      button.disabled=!!blocked||dialog.open;
      button.title=blocked;
    }
    if(dialog.open){
      const why = reasons[sizeFields.disabled ? "convert" : "create"];
      const stale=!captured||!sameTableTarget(captured,editor.capture());
      ok.disabled=!!why||stale;
      if(stale){guard.consume();note.textContent="문서·리비전·선택이 변경되었습니다. 취소 후 다시 여세요.";}
      else if(why)note.textContent=why;
    }
  };
  const close=()=>{guard.close();captured=undefined;closeEditorDialog(dialog);sync();};
  const open=(mode:EntryMode, expected?:EntryTarget)=>{
    if(dialog.open)return;
    try {
      const target=assertTarget(mode,expected ?? editor.capture());
      const selected = !!bodyTableSelection(target.selection);
      for(const menu of doc.querySelectorAll<HTMLDetailsElement>("#main-menu > details[open]"))menu.open=false;
      if (mode === 'create' && selected) {
        actions.execute({type:'convert-body-selection-to-table'}, target);
        actions.changed();
        return;
      }
      captured=target;
      const converting = mode === 'convert';
      const title = converting ? '문자열을 표로' : '표 만들기';
      heading.textContent = title;
      dialog.setAttribute('aria-label', title);
      sizeFields.hidden = sizeFields.disabled = converting;
      conversionFields.hidden = conversionFields.disabled = !converting;
      automatic.checked = true;
      tab.checked = true;
      keepSeparator.checked = false;
      delimiter.value = '';
      syncConversion();
      ok.textContent = converting ? '설정' : '만들기';
      rows.value=cols.value="2";
      inline.checked=true;
      widthMode.value="default";
      widthMm.value="";
      syncWidth();
      location.textContent=converting ? '선택한 본문을 표의 셀로 옮깁니다.' :
        target.selection.kind==="table"?"삽입 위치: 선택한 표 바로 앞":target.selection.focus.kind==="cell"?"삽입 위치: 현재 셀 안 · 셀 너비에 맞춤":"삽입 위치: 본문 커서 · 글자처럼 취급";
      note.textContent="";
      guard.open();
      showDocumentEditingDialog(dialog);
      sync();
      if (converting) automatic.focus();
      else { rows.focus(); rows.select(); }
    } catch(error){actions.error(error);}
  };
  const show=(target?:EntryTarget)=>open('create',target);
  const keyboardEntry=()=>show();
  doc.addEventListener('rhwp:table-insert',keyboardEntry);
  const enter=(parent:Element|null,mode:EntryMode)=>{
    if(!parent)return;
    const button=doc.createElement("button");
    button.type="button";
    if(mode==="create"){
      button.textContent="표 만들기…";
      const key=doc.createElement("kbd");
      key.textContent=tableCreationShortcuts.compact;
      key.title=`${tableCreationShortcuts.keys}. ${tableCreationShortcuts.note}`;
      button.append(key);
      button.dataset.tableInsertEntry="true";
    }else{
      button.textContent="문자열을 표로";
      button.dataset.tableConvertEntry="true";
    }
    button.onclick=()=>open(mode);
    parent.prepend(button);
    entries.push({button,mode});
  };
  const tablePanel = doc.querySelector('#table-menu > [data-table-panel]');
  enter(tablePanel, "convert");
  enter(tablePanel, "create");
  enter(doc.querySelector('#insert-menu > div'), "convert");
  enter(doc.querySelector('.tool-group[aria-label="표·그림 입력"]'),"create");
  // Preserve the existing immediate 2x2 controls and handlers, but name their scope.
  for(const [selector,text]of [["#table","빠른 표 (2×2)"],["#inline-table","빠른 글자처럼 표 (2×2)"],["[data-command-proxy=\"#table\"]","빠른 표 (2×2)"],["[data-command-proxy=\"#inline-table\"]","빠른 글자처럼 표 (2×2)"]])for(const e of doc.querySelectorAll(selector))e.textContent=text;
  bindLocalFormAction(form, () => {
    if (!guard.ready()) return;
    try {
      if (!captured) throw Error('대상 문서를 다시 선택하세요.');
      const target = assertTarget(sizeFields.disabled ? "convert" : "create", captured);
      const command = bodyTableSelection(target.selection)
        ? {type: 'convert-body-selection-to-table' as const, options: conversionFields.disabled ? undefined : {
          separator: automatic.checked ? undefined : chosenSeparator(),
          delimiter: delimiter.disabled ? undefined : delimiter.value,
          keepSeparator: keepSeparator.checked,
        }}
        : tableInsertCommand(rows.value, cols.value, inline.checked, widthMm.disabled ? undefined : widthMm.value);
      guard.consume();
      actions.execute(command, target);
      close();
      actions.changed();
    } catch (error) {
      note.textContent = error instanceof Error ? error.message : typeof error === 'string' ? error : '표를 만들지 못했습니다.';
      guard.open();
      sync();
    }
  });
  guard.bindCancel(cancel, close);
  const mouseFocus = [ok, cancel].map(button => keepDialogFieldFocus(dialog, button, () => !actions.busy()));
  dialog.addEventListener("close",()=>{if(dialog.open)return;guard.close();captured=undefined;sync();});
  bindModalNavigation(form,dialog,{checkedRadioOnly:true});
  const observer=new MutationObserver(()=>sync());
  if(!activeWorkset(doc))observer.observe(doc.body,{subtree:true,attributes:true,attributeFilter:["open"]});
  else observer.observe(dialog,{attributes:true,attributeFilter:["open"]});
  const demand=(event:Event)=>{const root=event.target instanceof Element?event.target.closest<HTMLDetailsElement>('details'):null;
    if(root&&['table-menu','insert-menu'].includes(root.id))sync(true);
  };
  if(activeWorkset(doc)){doc.addEventListener('rhwp:menu-opening',demand,true);
    for(const root of doc.querySelectorAll('#table-menu > summary,#insert-menu > summary'))root.addEventListener('click',demand,true);}
  sync();
  return {sync,show,get open(){return dialog.open;},dispose(){
    doc.removeEventListener('rhwp:menu-opening',demand,true);
    for(const root of doc.querySelectorAll('#table-menu > summary,#insert-menu > summary'))root.removeEventListener('click',demand,true);
    doc.removeEventListener('rhwp:table-insert',keyboardEntry);
    guard.close();
    guard.dispose();
    mouseFocus.forEach(dispose=>dispose());
    observer.disconnect();
    dialog.remove();
    for(const {button} of entries)button.remove();
  }};
}
