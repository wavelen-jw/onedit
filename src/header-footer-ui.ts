import { setViewAttribute } from "./view-menu-presentation.js";
import { hasOpenDialog } from "./dialog-support.js";
import { editorFeedbackText } from "./editor-feedback-text.js";
import { bindModalNavigation, closeEditorDialog, showDocumentEditingDialog } from "./editor-popup-focus.js";
import type { Interaction } from './interaction.js';
import { formatInputGuard, sameFormatTarget } from './integration/a-format-input-guard.js';
import { headerFooterCatalog, headerFooterView, headerFooterEditReason, headerFooterPages, headerFooterTextEditable, type HeaderFooterAlignment, type HeaderFooterView } from './header-footer.js';

export function mountHeaderFooter(doc:Document,editor:Interaction,actions:{busy:()=>boolean;page:()=>number;changed:()=>void;focus:()=>void;error:(e:unknown)=>void}){
  const launch=doc.getElementById('header-footer-open') as HTMLButtonElement;
  const dialog=doc.createElement('dialog');dialog.id='header-footer-dialog';dialog.className='manager-dialog';dialog.setAttribute('aria-label','머리말·꼬리말');
  const form=doc.createElement('form');form.id='header-footer-form';const title=doc.createElement('h2');title.textContent='머리말·꼬리말';
  const fields=doc.createElement('section');fields.className='header-footer-fields';
  const section=doc.createElement('select'),kind=doc.createElement('select'),applyTo=doc.createElement('select'),list=doc.createElement('select');
  section.name='hfSection';kind.name='hfKind';applyTo.name='hfApplyTo';list.name='hfDefinition';
  for(const[value,label]of [['header','머리말'],['footer','꼬리말']]){const o=doc.createElement('option');o.value=value;o.textContent=label;kind.append(o);}
  for(const[value,label]of headerFooterPages){const o=doc.createElement('option');o.value=String(value);o.textContent=label;applyTo.append(o);}
  const text=doc.createElement("textarea"); text.name="hfText"; text.rows=4;
  const alignment=doc.createElement("select"); alignment.name="hfAlignment";
  for (const [value,label] of [["","기존 정렬 유지"],["left","왼쪽"],["center","가운데"],["right","오른쪽"],["justify","양쪽"]])
    alignment.add(new Option(label,value));
  const label=(name:string,field:HTMLElement)=>{const l=doc.createElement('label');l.append(doc.createTextNode(name),field);fields.append(l);};
  label('기존 머리말·꼬리말',list);label('구역',section);label('종류',kind);label('적용 쪽',applyTo);
  label("정렬",alignment);label("내용",text);
  const pageField = doc.createElement("input");
  pageField.type = "checkbox";
  const pageFieldLabel = doc.createElement("label");
  pageFieldLabel.append("현재 쪽 번호 필드만 넣기", pageField);
  const pageFieldRow = doc.createElement("div");
  pageFieldRow.append(pageFieldLabel);
  fields.append(pageFieldRow);
  const status=doc.createElement('p');status.className='manager-status';status.setAttribute('role','status');
  const note=doc.createElement('p');note.className='manager-note';note.textContent='대상을 바꾸면 입력 중인 내용이 지워집니다.';
  const footer=doc.createElement('div');footer.className='manager-footer';
  const ok=doc.createElement('button');ok.type='submit';ok.id='header-footer-apply';ok.textContent='추가';
  const remove=doc.createElement("button"); remove.type="button"; remove.id="header-footer-delete"; remove.textContent="삭제"; remove.hidden=true;
  const cancel=doc.createElement('button');cancel.type='button';cancel.id='header-footer-cancel';cancel.textContent='취소';footer.append(remove,cancel,ok);
  form.append(title,fields,status,note,footer);dialog.append(form);doc.body.append(dialog);const guard=formatInputGuard(form);
  let captured:ReturnType<Interaction['capture']>|undefined,view:HeaderFooterView|undefined,rows:HeaderFooterView[]=[];
  const target=()=>{if(!/^(0|[1-9]\d*)$/.test(section.value)||!['header','footer'].includes(kind.value)||!['0','1','2'].includes(applyTo.value))throw Error('구역, 종류, 적용할 쪽을 다시 선택하세요.');return{section:Number(section.value),isHeader:kind.value==='header',applyTo:Number(applyTo.value)};};
  const blocked=()=>actions.busy()||hasOpenDialog(doc, "header-footer-dialog");
  const stale=()=>!captured||!sameFormatTarget(captured,editor.capture());
  const sync=()=>{
    const disabled = blocked();
    launch.toggleAttribute('disabled', disabled);
    setViewAttribute(launch, 'title', disabled ? '입력·저장·열린 대화상자를 먼저 마치세요.' : '머리말·꼬리말을 만들거나 수정합니다.');
    if(!dialog.open)return;
    const reason=stale()?'문서나 선택이 바뀌었습니다. 닫고 다시 여세요.':blocked()?'현재 작업을 먼저 마치세요.':view?headerFooterEditReason(editor.adapter,editor.selection,view):'정의를 다시 선택하세요.';
    const exists = !!view?.exists;
    const textEditable = !!view && headerFooterTextEditable(view);
    const canInsertField = !!view && !exists && !view.target.isHeader;
    pageFieldRow.hidden = !canInsertField;
    pageField.disabled = !!reason || !canInsertField;
    ok.disabled = alignment.disabled = remove.disabled = text.disabled = !!reason;
    ok.title = reason;
    for (const field of [section,kind,applyTo,list]) field.disabled = stale() || blocked();
    text.readOnly = !textEditable || canInsertField && pageField.checked;
    ok.textContent = exists ? "적용" : "만들기";
    remove.hidden = !exists;
    status.textContent = reason || (textEditable ? "" : "필드나 개체가 포함된 내용은 유지됩니다. 정렬 또는 정의 삭제를 적용할 수 있습니다.");
  };
  const read = () => {
    if (stale() || blocked()) { sync(); return; }
    try {
      view = headerFooterView(editor.adapter,target());
      text.value = view.paragraphs.map(p=>p.text).join("\n");
      pageField.checked = false;
      const initial = view.paragraphs[0]?.alignment;
      alignment.value = !view.exists ? "justify"
        : initial && ["left","center","right","justify"].includes(initial) && view.paragraphs.every(p=>p.alignment===initial) ? initial : "";
      list.value = String(rows.findIndex(v=>JSON.stringify(v.target)===JSON.stringify(view!.target)));
      sync();
    } catch (error) {
      view = undefined;
      sync();
      status.textContent = editorFeedbackText(error);
    }
  };
  pageField.onchange = sync;
  for(const field of [section,kind,applyTo])field.onchange=read;
  list.onchange=()=>{const v=rows[Number(list.value)];if(!v||stale()||blocked())return;section.value=String(v.target.section);kind.value=v.target.isHeader?'header':'footer';applyTo.value=String(v.target.applyTo);read();};
  const open=()=>{if(dialog.open||blocked())return;try{
    captured=editor.capture();const a=editor.adapter;rows=headerFooterCatalog(a);
    section.replaceChildren();for(let n=0;n<a.doc.getSectionCount();n++){const o=doc.createElement('option');o.value=String(n);o.textContent=`${n+1}구역`;section.append(o);}
    list.replaceChildren();const blank=doc.createElement('option');blank.value='-1';blank.textContent='구역·종류·적용 쪽으로 선택';list.append(blank);
    rows.forEach((v,n)=>{const o=doc.createElement('option');o.value=String(n);o.textContent=`${v.target.section+1}구역 · ${v.target.isHeader?'머리말':'꼬리말'} · ${headerFooterPages.find(([code])=>code===v.target.applyTo)![1]}`;list.append(o);});
    const page=actions.page();if(!Number.isSafeInteger(page)||page<0||page>=a.pageCount)throw Error('현재 쪽을 확인할 수 없습니다.');
    const current=a.call('getHeaderFooterEditTarget',page,true);headerFooterView(a,{section:current.sectionIndex,isHeader:true,applyTo:current.applyTo});section.value=String(current.sectionIndex);kind.value='header';applyTo.value=String(current.applyTo);
    doc.querySelectorAll('#main-menu details[open]').forEach(d=>d.removeAttribute('open'));guard.open();read();showDocumentEditingDialog(dialog);sync();(text.disabled ? list : text.readOnly ? alignment : text).focus();
  }catch(error){captured=undefined;actions.error(error);}};
  launch.onclick=open;
  const close=()=>{guard.close();captured=undefined;view=undefined;closeEditorDialog(dialog);};
  const save = (action:"save"|"delete") => {
    if (!guard.ready()) return;
    try {
      if (blocked() || stale() || !view) throw Error("문서·선택 또는 처리 상태가 바뀌었습니다. 다시 여세요.");
      const selected = {target:view.target, expected:view};
      const insertPageField = !pageField.disabled && pageField.checked;
      editor.execute({type:"header-footer",change:action==="delete" ? {...selected,action} : {
        ...selected, action, pageField:insertPageField ? true : undefined,
        text:!insertPageField && headerFooterTextEditable(view) ? text.value : undefined,
        alignment:alignment.value ? alignment.value as HeaderFooterAlignment : undefined,
      }},captured);
      guard.consume(); close(); actions.changed();
    } catch(error) { status.textContent = editorFeedbackText(error); }
  };
  form.onsubmit = event => { event.preventDefault(); save("save"); };
  remove.onclick = () => save("delete");
  guard.bindCancel(cancel, close);
  dialog.addEventListener('close',()=>{if(dialog.open)return;guard.close();captured=undefined;view=undefined;sync();});
  bindModalNavigation(form, dialog);
  const observer=new MutationObserver(sync);observer.observe(doc.body,{subtree:true,attributes:true,attributeFilter:['open']});sync();return{sync,open};
}
