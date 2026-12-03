import { editorFeedbackText } from "./editor-feedback-text.js";
import { closeEditorDialog, showEditorDialog, wrapDialogTab } from "./editor-popup-focus.js";
import { formatInputGuard, sameFormatTarget } from "./integration/a-format-input-guard.js";
import type { Interaction } from "./interaction.js";
import type { Command, Selection } from "./model.js";

export function outlineSection(selection:Selection):number {
  if (selection.focus.kind === 'body' && (selection.kind === 'caret' ||
      (selection.kind === 'text' && selection.anchor.kind === 'body' && selection.anchor.sec === selection.focus.sec)))
    return selection.focus.sec;
  throw Error('개요 번호 모양은 같은 구역의 본문에서 지정하세요.');
}

export function mountSectionOutline(host:HTMLElement, editor:Interaction, actions:{
  busy:()=>boolean; changed:()=>void; focus:()=>void;
  execute:(command:Command, target:ReturnType<Interaction['capture']>)=>void;
}) {
  const document=host.ownerDocument;
  const dialog=document.createElement('dialog');
  dialog.id='section-outline';dialog.classList.add('manager-dialog');dialog.setAttribute('aria-labelledby','section-outline-title');
  const form=document.createElement('form');
  const title=document.createElement('h2');title.id='section-outline-title';title.textContent='개요 번호 모양';form.append(title);
  const style=document.createElement('select');style.name='outlineStyle';style.required=true;
  const startMode=document.createElement('select');startMode.name='outlineStartMode';
  startMode.add(new Option('앞 구역에 이어서','continue'));startMode.add(new Option('새 번호로 시작','restart'));
  const start=document.createElement('input');start.name='outlineStart';start.type='number';start.min='1';start.max='65535';start.step='1';start.required=true;
  const scope=document.createElement('select');scope.name='outlineScope';
  scope.add(new Option('현재 구역','current'));scope.add(new Option('문서 전체','all'));
  const label=(text:string,control:HTMLElement)=>{
    const row=document.createElement('label');row.append(document.createTextNode(text),control);form.append(row);return row;
  };
  label('번호 모양',style);label('시작 번호 방식',startMode);const startLabel=label('1수준 시작 번호',start);label('적용 범위',scope);
  const status=document.createElement('p');status.setAttribute('aria-live','polite');form.append(status);
  const footer=document.createElement('footer');footer.className='manager-footer';
  const apply=document.createElement('button');apply.type='submit';apply.textContent='적용';
  const cancel=document.createElement('button');cancel.type='button';cancel.textContent='취소';
  footer.append(cancel,apply);form.append(footer);dialog.append(form);host.append(dialog);

  const guard=formatInputGuard(form);
  let captured:ReturnType<Interaction['capture']>|undefined;
  let initialStyle='',initialStart=0;
  const sync=()=>{start.disabled=startLabel.hidden=startMode.value!=='restart';};
  const close=()=>{guard.close();captured=undefined;closeEditorDialog(dialog);actions.focus();};
  startMode.addEventListener('change',sync);
  guard.bindCancel(cancel,close);
  dialog.addEventListener('close',()=>{if(captured&&!dialog.open){guard.close();captured=undefined;actions.focus();}});
  form.addEventListener('keydown',event=>{wrapDialogTab(event,dialog);event.stopPropagation();});
  form.addEventListener('submit',event=>{
    event.preventDefault();
    try {
      if(!guard.ready())return;
      if(!captured||!sameFormatTarget(captured,editor.capture())||actions.busy())
        throw Error('문서 또는 선택이 바뀌었습니다. 개요 번호 모양을 다시 여세요.');
      const restart=startMode.value==='restart'?Number(start.value):0;
      const all=scope.value==='all';
      guard.consume();
      if(style.value!==initialStyle||restart!==initialStart||all){
        actions.execute({type:'section-outline',style:style.value,start:restart,all},captured);
        actions.changed();
      }
      close();
    } catch(error) {status.textContent=editorFeedbackText(error);guard.open();}
  });
  return {
    show(){
      if(dialog.open||actions.busy())return;
      const target=editor.capture();
      const section=outlineSection(target.selection), adapter=editor.adapter;
      adapter.assertEditable(target.selection.focus);
      if(typeof adapter.doc.setSectionOutline!=='function')throw Error('이 Core는 구역 개요 번호 변경을 지원하지 않습니다.');
      const current=adapter.call('getSectionDef',section).outlineNumberingId;
      const numbers=adapter.paragraphListCatalog().numbers;
      const definition=numbers.find(n=>n.id===current);
      initialStyle=definition?String(definition.id):'';initialStart=definition?.startNumber??0;
      style.replaceChildren(new Option('번호 모양 선택',''),new Option('I. / A. / 1. / a)','roman'));
      for(const n of numbers)style.add(new Option(`정의 ${n.id} · ${n.levelFormats.filter(Boolean).join(' / ')}`,String(n.id)));
      style.value=initialStyle;
      startMode.value=initialStart>0?'restart':'continue';start.value=String(Math.max(1,initialStart));
      scope.value='current';status.textContent='';captured=target;sync();guard.open();
      showEditorDialog(dialog);style.focus();
    },
    dispose(){guard.close();dialog.remove();},
  };
}
