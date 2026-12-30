import { editorFeedbackText } from "./editor-feedback-text.js";
import { closeEditorDialog, showDocumentEditingDialog } from "./editor-popup-focus.js";
import { managerTabs, visibleManagerControls } from "./manager-layout.js";
import { numberRestartReason } from './numbering-restart.js';
import type { Interaction } from './interaction.js';
import type { Command } from './model.js';
import { numberStyleLabel, type ListCatalog, type ParagraphListChange } from './paragraph-lists.js';
import { defaultNumberDefinition, numberCodes, numberRestartHold, validateNumberDefinition } from './numbering-definitions.js';
import { formatInputGuard, sameFormatTarget } from './integration/a-format-input-guard.js';

// Draft-only manager. The common paragraph-list Command owns the single
// create+apply transaction; closing or editing a draft never changes Core.
export function mountNumberManager(host:HTMLElement,editor:Interaction,actions:{
  busy:()=>boolean; execute:(command:Command,captured:ReturnType<Interaction['capture']>)=>void;
  changed:()=>void; closed:()=>void;
}) {
  const dialog=document.createElement('dialog'),form=document.createElement('form');
  dialog.id='number-manager';dialog.setAttribute('aria-label','문단 번호 관리');form.id='number-manager-form';form.noValidate=true;dialog.classList.add('manager-dialog');
  const title=document.createElement('h2');title.textContent='문단 번호 관리';
  const status=document.createElement('p');status.setAttribute('aria-live','polite');
  const note=document.createElement('p');note.textContent='기존 번호 정의를 선택하거나 새 정의를 만듭니다.';
  const mode=document.createElement('select');mode.name='numberMode';for(const[v,t]of [['','변경 안 함'],['Number','문단 번호'],['Outline','개요 번호']])mode.add(new Option(t,v));
  const list=document.createElement('select');list.name='managedNumber';const level=document.createElement('select');level.name='numberLevel';level.add(new Option('변경 안 함',''));for(let i=0;i<7;i++)level.add(new Option(`${i+1}수준`,String(i)));
  const fields=document.createElement('div');fields.dataset.numberDefinition='true';fields.id='number-definition-fields';
  const bar=document.createElement('div'),footer=document.createElement('footer');footer.className='manager-footer';
  const button=(id:string,text:string,parent:HTMLElement=bar)=>{const b=document.createElement('button');b.id=id;b.type='button';b.textContent=text;parent.append(b);return b;};
  const add=button('number-new','새 번호 만들기'),existing=button('number-existing','기존 번호 보기');
  const cancel=button('number-manager-cancel','취소',footer);
  const ok=button('number-manager-apply','적용',footer);ok.type='submit';
  const restartButton=button('number-restart','이 문단부터 새 시작'),continueButton=button('number-continue','앞 번호 이어가기');
  const restart=document.createElement('select');restart.name='restartMode';for(const[v,t]of [['','번호 연결 유지'],['0','앞 번호 이어'],['1','이전 번호 목록 이어'],['2','새 번호로 시작']])restart.add(new Option(t,v));
  const start=document.createElement('input');start.name='restartStart';start.type='number';start.min='1';start.max='65535';
  start.required = true;
  const label=(text:string,c:HTMLElement,parent:HTMLElement)=>{const l=document.createElement('label');l.append(document.createTextNode(text),c);parent.append(l);};
  const tabs=document.createElement('div'),selection=document.createElement('section'),connection=document.createElement('section');tabs.id='number-manager-tabs';selection.dataset.managerGroup='selection';fields.dataset.managerGroup='definition';connection.dataset.managerGroup='connection';label('번호 종류',mode,selection);label('번호 모양',list,selection);label('번호 수준',level,selection);label('문단 번호 연결',restart,connection);label('시작 번호',start,connection);connection.append(restartButton,continueButton);selection.append(bar);tabs.append(selection,fields,connection);const tabState=managerTabs(tabs,[['selection','번호·개요'],['definition','새 번호 모양'],['connection','새 시작·이어가기']],row=>row.dataset.managerGroup!);footer.className='manager-footer';status.className='manager-status';note.className='manager-note';form.append(title,tabs,status,note,footer);dialog.append(form);host.append(dialog);
  const guard=formatInputGuard(form);let captured:ReturnType<Interaction['capture']>|undefined,catalog:ListCatalog,creating=false;
  let initialMode='',initialLevel='',initialId='',controls=new Map<string,HTMLInputElement|HTMLSelectElement>();
  const current=()=>{if(!captured||!sameFormatTarget(captured,editor.capture()))throw Error('문서·리비전·선택이 변경되었습니다. 취소 후 다시 여세요.');if(actions.busy())throw Error('입력·저장을 마친 후 사용하세요.');editor.adapter.assertEditable(captured.selection.focus);return captured;};
  const paint=()=>{
    controls=new Map();fields.replaceChildren();list.disabled=creating;
    tabState.show('definition',creating);
    const draft=defaultNumberDefinition();
    const input=(name:string,text:string,value:string,options?:readonly(readonly[number,string])[])=>{const c=options?document.createElement('select'):document.createElement('input');c.name=name;if(options)for(const[v,t]of options)(c as HTMLSelectElement).add(new Option(t,String(v)));c.value=value;c.disabled=!creating;if(name==='numberStart'){const n=c as HTMLInputElement;n.type='number';n.min='1';n.max='65535';n.step='1';}else if(name.startsWith('numberFormat'))(c as HTMLInputElement).maxLength=32;controls.set(name,c);label(text,c,fields);return c;};
    if (creating) {
      input('numberStart','시작 번호',String(draft.startNumber));
      for(let i=0;i<7;i++) {
        const field=input('numberFormat'+i,`${i+1}수준 모양`,draft.levelFormats[i]) as HTMLInputElement;
        field.placeholder=`예) ^${i+1}. → ${["1","가","1","가","①","1","a"][i]}.`;
        field.title=field.placeholder;
        input('numberCode'+i,`${i+1}수준 문자 종류`,String(draft.numberFormats[i]),numberCodes);
      }
    }
    add.disabled=creating||typeof editor.adapter.doc.createNumbering!=='function'||catalog.numbers.length>=65535;
    existing.disabled=!creating;
    existing.title=creating ? "새 번호 만들기를 취소하고 기존 모양을 봅니다." : "현재 기존 번호 모양을 보고 있습니다.";
    add.title=add.disabled ? (creating?"새 번호 모양을 작성 중입니다.":"이 문서에는 번호를 더 만들 수 없습니다.") : "선택한 문단을 위한 새 번호 모양 만들기";
    const reason=creating?'새 정의를 먼저 적용한 뒤 문단 번호 연결을 변경하세요.':numberRestartReason(editor);
    restart.disabled=restartButton.disabled=continueButton.disabled=!!reason;
    const feedback = reason ? editorFeedbackText(reason) : '';
    restart.title=restartButton.title=continueButton.title=feedback;
    start.disabled=!!reason||restart.value!=='2';
    const kind=initialMode==='Number' ? '문단 번호' : initialMode==='Outline' ? '개요 번호' : '번호 없음 또는 혼합';
    const depth=initialMode && initialLevel!=='' ? ` · ${Number(initialLevel)+1}수준` : '';
    status.textContent=creating ? '수준별 번호 모양을 정하세요. 예를 들어 ^1.은 첫 수준에 1.로 표시됩니다.' :
      `현재 선택 · ${kind}${depth}`;
    note.textContent=creating ? "적용하면 선택한 문단에만 새 번호 모양이 연결됩니다." :
      `기존 번호 모양을 보고 있습니다. ${feedback ? '새 시작·이어가기 · '+feedback : '시작 번호를 바꾸려면 새 시작·이어가기를 선택하세요.'}`;
    syncApply();
  };
  function syncApply() {
    const changed = creating || (!!mode.value && mode.value!==initialMode)
      || (!!list.value && list.value!==initialId) || (!!level.value && level.value!==initialLevel);
    const linking = restart.value!=='';
    ok.disabled = !captured || !sameFormatTarget(captured,editor.capture()) ||
      (linking ? restart.disabled || changed || (restart.value==='2' && (!start.value || !start.validity.valid))
        : !changed || !mode.value);
    ok.title = ok.disabled ? (linking && changed ? "번호 모양을 먼저 적용한 다음 이어가기를 설정하세요."
      : linking ? "올바른 시작 번호를 입력하세요." : !mode.value ? "번호 종류를 선택하세요." : "변경할 항목을 선택하세요.") : "";
  }
  form.addEventListener("input",syncApply);
  form.addEventListener("change",syncApply);
  const close=()=>{guard.close();captured=undefined;closeEditorDialog(dialog);actions.closed();};
  restart.addEventListener('change',()=>{start.disabled=restart.disabled||restart.value!=='2';});
  restartButton.onclick=()=>{if(restartButton.disabled)return;restart.value='2';start.disabled=false;syncApply();tabState.activate('connection');start.focus();};
  continueButton.onclick=()=>{if(continueButton.disabled)return;restart.value='0';start.disabled=true;syncApply();};
  add.onclick=()=>{try{current();if(add.disabled)return;creating=true;if(!mode.value)mode.value='Number';paint();tabState.activate('definition');controls.get('numberFormat0')?.focus();}catch(e){status.textContent=editorFeedbackText(e);}};
  existing.onclick=()=>{try{current();creating=false;paint();tabState.activate('selection');}catch(e){status.textContent=editorFeedbackText(e);}};
  mode.addEventListener('change',()=>{if (!creating) list.value = mode.value===initialMode ? initialId : mode.value==='Number' ? String(catalog.numbers.find(d=>!d.sectionOutline)?.id ?? '') : '';});
  list.addEventListener('change',()=>{try{current();paint();}catch(e){status.textContent=editorFeedbackText(e);}});
  const touched = new Set<string>();
  for (const [field, control] of [['mode',mode],['definition',list],['level',level]] as const)
    control.addEventListener('change',()=>touched.add(field));
  form.addEventListener('submit',e=>{e.preventDefault();try{
    if(ok.disabled||!guard.ready())return;const target=current(),change:ParagraphListChange={};
    if(mode.value && !['Number','Outline'].includes(mode.value))throw Error('지원하지 않는 번호 종류입니다.');
    if(mode.value&&(mode.value!==initialMode||touched.has('mode')))change.mode=mode.value as 'Number'|'Outline';
    if(level.value!==''&&(level.value!==initialLevel||touched.has('level')))change.level=Number(level.value);
    if(creating){const read=(n:string)=>controls.get(n)!.value;change.custom={levelFormats:Array.from({length:7},(_,i)=>read('numberFormat'+i)),numberFormats:Array.from({length:7},(_,i)=>Number(read('numberCode'+i))),startNumber:Number(read('numberStart'))};validateNumberDefinition(change.custom);}
    else if(list.value&&(list.value!==initialId||touched.has('definition')))change.definition=Number(list.value);
    if((change.custom||change.definition!==undefined||change.level!==undefined)&&!mode.value)throw Error('혼합 선택에서는 번호 종류를 명시적으로 선택하세요.');
    if(restart.value!==''){
      if(creating||Object.keys(change).length)throw Error('번호 정의·종류·수준을 먼저 적용한 뒤 연결 방식을 바꾸세요.');
      if(restart.disabled)throw Error(numberRestartReason(editor)||numberRestartHold);
      const mode=Number(restart.value);if(![0,1,2].includes(mode))throw Error('지원하지 않는 번호 연결 방식입니다.');
      guard.consume();actions.execute({type:'numbering-restart',change:{mode:mode as 0|1|2,...(mode===2?{start:Number(start.value)}:{})}},target);close();actions.changed();return;
    }
    if(Object.keys(change).length&&touched.size)change.explicit=true;
    guard.consume();if(Object.keys(change).length)actions.execute({type:'paragraph-list',list:change},target);close();actions.changed();
  }catch(error){status.textContent=editorFeedbackText(error);guard.open();}});
  guard.bindCancel(cancel, close);
  dialog.addEventListener('close',()=>{if(!dialog.open&&captured){guard.close();captured=undefined;actions.closed();}});
  form.addEventListener('keydown',e=>{if(e.key==='Tab'){const active=visibleManagerControls(form),at=active.indexOf(document.activeElement as HTMLElement);if(active.length&&(at<0||(e.shiftKey?at===0:at===active.length-1))){e.preventDefault();active[e.shiftKey?active.length-1:0].focus();}}e.stopPropagation();});
  return {dispose(){guard.dispose();dialog.remove();},get open(){return dialog.open;},show(){if(dialog.open)return;if(actions.busy())throw Error('입력·저장을 마친 후 사용하세요.');touched.clear();captured=editor.capture();editor.adapter.assertEditable(captured.selection.focus);catalog=editor.adapter.paragraphListCatalog();const state=editor.formatState('paragraph');initialMode=['Number','Outline'].includes(String(state.headType))?String(state.headType):'';initialLevel=state.paraLevel===undefined?'':String(state.paraLevel);initialId=initialMode&&catalog.numbers.some(r=>r.id===state.numberingId)?String(state.numberingId):'';mode.value=initialMode;level.value=initialLevel;list.replaceChildren(new Option('변경 안 함',''));for(const row of catalog.numbers)list.add(new Option(numberStyleLabel(row),String(row.id)));list.value=initialId;creating=false;restart.value='';start.value=String(Math.max(1,Number(editor.adapter.paraProps(editor.selection.focus).numberingStartNum)||1));paint();tabState.activate('selection');guard.open();showDocumentEditingDialog(dialog);mode.focus();},sync(){if(dialog.open&&captured&&!sameFormatTarget(captured,editor.capture())){guard.consume();for(const b of [add,existing,ok,restartButton,continueButton,restart,start])b.disabled=true;status.textContent='문서·리비전·선택이 변경되었습니다. 취소 후 다시 여세요.';}}};
}
