import { closeEditorDialog, showEditorDialog, wrapDialogTab } from "./editor-popup-focus.js";
import {editorFeedbackText} from './editor-feedback-text.js';
import {autofillPlan} from './table-autofill.js';
import {captionTarget} from './captions.js';
import {calculationPlan,type TableCalculation} from './table-calculation.js';
import {noteInsertion,noteCatalog,noteView,sameNote,noteAtCaret,type NoteKind,type NoteTarget} from './notes.js';
import {groupCandidates,pageHideTarget,hideKeys} from './group-hide.js';
import type {Interaction} from './interaction.js';
import {formatInputGuard,sameFormatTarget} from './integration/a-format-input-guard.js';
import {equationTarget,tablePartTarget,type RemainingEdit} from './remaining-shortcut-commands.js';
import {createPageSvg} from './svg-page.js';
import {browserShortcutScope} from './browser-shortcut-scope.js';
import {mountCharacterMap,characterMapAdmission} from './character-map.js';
export type RemainingDialog='table-autofill'|'caption'|'table-calculation'|'footnote'|'endnote'|'notes-edit'|'object-group'|'page-hide'|'character-map'|'equation'|'split-table'|'join-table';
// Drafts consume existing Core features. No shadow document, persistent settings,
// new Core object kind, alias key, or source mutation during preview.
export function mountRemainingShortcutUI(doc:Document,editor:Interaction,actions:{blocked:()=>boolean;inFlight:()=>boolean;focus:()=>void;changed:()=>void;error:(error:unknown)=>void}){
 const dialogs=new Map<RemainingDialog,()=>void>(),disposers:(()=>void)[]=[],buttons:HTMLButtonElement[]=[];
 const make=(id:RemainingDialog,title:string)=>{
  const dialog=doc.createElement('dialog');dialog.id='remaining-'+id;dialog.className='manager-dialog remaining-dialog';dialog.setAttribute('aria-label',title);
  const form=doc.createElement('form'),heading=doc.createElement('h2'),note=doc.createElement('p'),body=doc.createElement('div'),status=doc.createElement('p'),footer=doc.createElement('footer'),ok=doc.createElement('button'),cancel=doc.createElement('button');
  form.dataset.ui2Draft='';heading.textContent=title;status.setAttribute('role','status');ok.type='submit';ok.textContent='넣기';ok.dataset.remainingApply='';cancel.type='button';cancel.textContent='취소';cancel.onclick=()=>closeEditorDialog(dialog);footer.className='manager-footer';footer.append(cancel,ok);form.append(heading,note,body,status,footer);dialog.append(form);doc.body.append(dialog);
  const guard=formatInputGuard(form);let target:ReturnType<Interaction['capture']>|undefined,apply:()=>void=()=>{};
  form.onsubmit=e=>{e.preventDefault();try{if(!guard.ready())return;if(actions.inFlight())throw Error('입력·저장 작업을 마친 뒤 적용하세요.');if(!target||!sameFormatTarget(target,editor.capture()))throw Error('문서·리비전·선택이 변경되었습니다. 취소 후 다시 여세요.');apply();guard.consume();closeEditorDialog(dialog);actions.changed();actions.focus();}catch(e){status.textContent=editorFeedbackText(e);}};
  dialog.addEventListener('cancel',e=>{if(!guard.ready())e.preventDefault();});
  dialog.addEventListener('close',()=>{if(!dialog.open){guard.close();target=undefined;}});
  form.addEventListener('keydown',e=>{e.stopPropagation();wrapDialogTab(e,dialog);if(e.isComposing||e.keyCode===229)return;if(e.key==='Escape'&&!e.shiftKey&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&e.cancelable){e.preventDefault();if(guard.ready())closeEditorDialog(dialog);}});
  disposers.push(()=>{guard.close();dialog.remove();});
  return{dialog,form,note,body,status,ok,guard,get target(){if(!target)throw Error('대상이 만료되었습니다.');return target;},open(run:()=>void,focus:HTMLElement){
   if(actions.blocked()||doc.querySelector('dialog[open]'))return;target=editor.capture();apply=run;status.textContent='';doc.querySelectorAll('#main-menu details[open]').forEach(d=>d.removeAttribute('open'));guard.open();showEditorDialog(dialog);focus.focus();
  }};
 };
 const field=(parent:HTMLElement,label:string,input:HTMLElement)=>{const row=doc.createElement('label'),text=doc.createElement('span');text.textContent=label;input.setAttribute('aria-label',label);row.append(text,input);parent.append(row);return input;};
 const button=(label:string,run:()=>void)=>{const b=doc.createElement('button');b.type='button';b.textContent=label;b.onclick=run;return b;};
 const textAdmission=()=>{const s=editor.selection;if(s.kind!=='caret'&&s.kind!=='text')throw Error('본문·일반 셀 문자 위치 또는 텍스트 블록을 선택하세요.');for(const t of editor.targets()){editor.adapter.assertEditable(t.p);editor.adapter.assertTextOnly(t.p);}};
 const fill=make('table-autofill','표 자동 채우기'),fillPreview=doc.createElement('p'),fillMode=doc.createElement('select');fill.ok.textContent='채우기';
 fillMode.add(new Option('숫자 연속값 · 앞뒤 문자','series'));fillMode.add(new Option('문자·서식 반복','repeat'));field(fill.body,'채우기 방식',fillMode);fill.body.append(fillPreview);
 const fillPreviewUpdate=()=>{const repeat=fillMode.value==='repeat';fill.note.textContent=repeat?'첫 빈 셀 앞의 내용과 서식을 반복합니다. 첫 빈 셀 이후의 기존 내용은 덮어씁니다.':'처음 두 셀의 숫자 간격을 이어 채웁니다. 예: 제1차, 제2차. 첫 빈 셀 뒤의 기존 내용은 덮어쓰고 대상 서식은 유지합니다.';
  try{const plan=autofillPlan(editor.adapter,editor.selection,repeat);fill.ok.disabled=false;fill.status.textContent='';fillPreview.textContent=plan.writes.length?`${plan.writes.length}개 셀: ${plan.writes.slice(0,8).map(w=>w.text).join(', ')}${plan.writes.length>8?' …':''}`:'채울 셀이 없습니다. 변경하지 않습니다.';}catch(e){fill.ok.disabled=true;fillPreview.textContent='';fill.status.textContent=editorFeedbackText(e);}};
 fillMode.onchange=fillPreviewUpdate;
 dialogs.set('table-autofill',()=>{fillMode.value='series';fill.open(()=>editor.execute({type:'table-autofill',repeat:fillMode.value==='repeat'},fill.target),fillMode);fillPreviewUpdate();if(!fill.ok.disabled)fill.ok.focus();});
 const fillEntry=button('표 자동 채우기…',()=>show('table-autofill'));fillEntry.dataset.autofillEntry='';const fillKey=doc.createElement('kbd');fillKey.textContent='A · 셀 블록';fillEntry.append(fillKey);doc.querySelector('#table-menu>div')?.append(fillEntry);disposers.push(()=>fillEntry.remove());
 const guardedMenu=(label:string,id:string,selector:string,run:()=>void)=>{const b=button(label,()=>{try{if(actions.blocked())return;run();doc.querySelectorAll('#main-menu details[open]').forEach(d=>d.removeAttribute('open'));actions.changed();actions.focus();}catch(e){actions.error(e);actions.focus();}});b.dataset.pendingShortcut=id;doc.querySelector(selector)?.append(b);disposers.push(()=>b.remove());};
 guardedMenu('표 안에 탭 삽입','cell-tab','#table-menu>div',()=>{if(editor.selection.kind!=='caret'||editor.selection.focus.kind!=='cell')throw Error('표 안의 글자 커서에서 실행하세요.');textAdmission();editor.execute({type:'insert',text:'\t'},editor.capture());});
 guardedMenu('현재 셀 선택 · 방향키로 블록 확장','cell-extension','#table-menu>div',()=>editor.startCellExtension());
 guardedMenu('현재 줄 글자 지우기','delete-current-line','#edit-menu>div',()=>{if(editor.selection.kind!=='caret')throw Error('개체 없는 본문 글자 커서에서 실행하세요.');editor.execute({type:'delete-current-line'},editor.capture());});
 const char=mountCharacterMap(doc,editor,actions);dialogs.set('character-map',()=>char.show());disposers.push(()=>char.dispose());
 const calc=make('table-calculation','표 계산 · 현재 값 넣기'),calcOperation=doc.createElement('select'),calcAxis=doc.createElement('select'),calcFormula=doc.createElement('input'),calcPreview=doc.createElement('output');
 for(const [v,t]of [['SUM','합계'],['AVG','평균'],['PRODUCT','곱']])calcOperation.add(new Option(t,v));
 for(const [v,t]of [['row','가로 · 오른쪽 빈 셀'],['column','세로 · 아래 빈 셀'],['formula','직접 계산식']])calcAxis.add(new Option(t,v));
 calcFormula.type='text';calcFormula.value='=SUM(LEFT)';field(calc.body,'계산 종류',calcOperation);field(calc.body,'계산 방향',calcAxis);field(calc.body,'계산식',calcFormula);calc.body.append(calcPreview);
 calc.note.textContent='현재 계산값을 빈 셀에 넣습니다. 자동 갱신되지 않습니다.';calc.ok.textContent='현재 값 넣기';
 const calcChange=():TableCalculation=>({kind:'table-calculation',operation:calcOperation.value as TableCalculation['operation'],axis:calcAxis.value as TableCalculation['axis'],...(calcAxis.value==='formula'?{formula:calcFormula.value}:{})});
 const calcPaint=()=>{try{calcFormula.disabled=calcAxis.value!=='formula';const plan=calculationPlan(editor.adapter,editor.selection,calcChange());calcPreview.textContent=plan.writes.map(w=>`${w.formula} → ${w.text}`).join(' / ');calc.status.textContent='';calc.ok.disabled=false;}catch(error){calcPreview.textContent='';calc.status.textContent=String(error).replace(/^Error: /,'');calc.ok.disabled=true;}};
 for(const control of[calcOperation,calcAxis,calcFormula])control.addEventListener('input',calcPaint);
 dialogs.set('table-calculation',()=>{calc.open(()=>editor.execute({type:'remaining-edit',change:calcChange()},calc.target),calcOperation);if(calc.dialog.open)calcPaint();});
 const calculationOpen=(event:Event)=>{const value=(event as CustomEvent).detail as {operation?:TableCalculation['operation'];axis?:TableCalculation['axis']}|undefined;calcOperation.value=value?.operation??'SUM';calcAxis.value=value?.axis??'row';calcFormula.value='=SUM(LEFT)';show('table-calculation');};
 doc.addEventListener('rhwp:table-calculation',calculationOpen);disposers.push(()=>doc.removeEventListener('rhwp:table-calculation',calculationOpen));
 for(const [axis,label]of [['row','가로'],['column','세로']]as const)for(const [operation,name]of [['SUM','합계'],['AVG','평균'],['PRODUCT','곱']]as const){const b=button(label+' '+name+' · 현재 값…',()=>doc.dispatchEvent(new CustomEvent('rhwp:table-calculation',{detail:{axis,operation}})));b.dataset.calculationEntry=axis+'-'+operation;doc.querySelector('#table-menu>div')?.append(b);disposers.push(()=>b.remove());}
 const formulaEntry=button('계산식 · 현재 값…',()=>doc.dispatchEvent(new CustomEvent('rhwp:table-calculation',{detail:{axis:'formula'}})));formulaEntry.dataset.calculationEntry='formula';doc.querySelector('#table-menu>div')?.append(formulaEntry);disposers.push(()=>formulaEntry.remove());
 const blank=button('고정폭 빈칸 · Ctrl+; → Space',()=>{try{if(actions.blocked())return;textAdmission();editor.execute({type:'insert',text:'\u2007'},editor.capture());actions.changed();actions.focus();}catch(error){actions.error(error);}});blank.dataset.fixedSpace='';doc.querySelector('#insert-menu>div')?.append(blank);disposers.push(()=>blank.remove());
 const equation=make('equation','수식'),script=doc.createElement('textarea'),size=doc.createElement('input'),color=doc.createElement('input'),tools=doc.createElement('div'),choices=doc.createElement('div'),eqPreview=doc.createElement('div'),help=doc.createElement('details');
 script.rows=4;script.spellcheck=false;script.dataset.equationScript='';size.type='number';size.min='1';size.max='4096';size.step='.01';color.type='text';color.pattern='#[0-9a-fA-F]{6}';field(equation.body,'수식 크기 (pt)',size);field(equation.body,'수식 색 (#RRGGBB)',color);tools.className='equation-tools';choices.className='equation-tools';equation.body.append(tools,choices);field(equation.body,'수식 스크립트',script);eqPreview.dataset.equationPreview='';eqPreview.setAttribute('aria-label','수식 미리보기');equation.body.append(eqPreview,help);const hs=doc.createElement('summary');hs.textContent='수식 도움말 (F1)';const ht=doc.createElement('p');ht.textContent='^ 위첨자, _ 아래첨자, a over b 분수, sqrt {x} 근호, sum/int/lim, cases/pile/matrix. 행은 #, 열은 &로 나눕니다. 방향키/선택은 스크립트 입력 위치를 따르며 Shift+Esc로 넣고 Esc로 취소합니다.';help.append(hs,ht);
 const paint=()=>{if(!equation.guard.ready())return;try{eqPreview.replaceChildren();if(script.value.trim()){if(script.value.length>16384)throw Error('수식은 16384자 이내로 입력하세요.');eqPreview.append(createPageSvg(editor.adapter.doc.renderEquationPreview(script.value,Math.round(Number(size.value)*100),parseInt(color.value.slice(1),16)),0,doc));}equation.status.textContent='';}catch(e){equation.status.textContent=editorFeedbackText(e);}};
 const insert=(prefix:string,suffix='',useSelection=true)=>{if(!equation.guard.ready())return;const from=script.selectionStart,to=script.selectionEnd,selected=script.value.slice(from,to);script.setRangeText(prefix+(useSelection?selected:'')+suffix,from,to,'end');script.focus();script.setSelectionRange(from+prefix.length,from+prefix.length+selected.length);choices.replaceChildren();paint();};
 const choose=(items:readonly(readonly[string,string,string?])[],operator=false)=>{choices.replaceChildren(...items.map(([label,a,b])=>button(label,()=>{if(operator){if(!equation.guard.ready())return;const at=script.selectionEnd;script.setSelectionRange(at,at);insert(' '+a+' ','',false);}else insert(a,b??'');})));choices.querySelector<HTMLButtonElement>('button')?.focus();};
 const eqActions={decoration:()=>choose([['모자','hat {','}'],['막대','bar {','}'],['화살표','vec {','}'],['물결','tilde {','}']]),fraction:()=>insert('{','} over {}'),root:()=>insert('sqrt {','}'),sum:()=>insert('sum_{}^{} {','}'),integral:()=>insert('int_{}^{} {','}'),limit:()=>insert('lim_{} {','}'),relation:()=>choose([['같음','=',''],['다름','ne',''],['작거나 같음','leq',''],['크거나 같음','geq',''],['근사','approx','']],true),brackets:()=>choose([['소괄호','left ( {','} right )'],['대괄호','left [ {','} right ]'],['중괄호','left \{ {','} right \}']]),cases:()=>insert('cases {',' & {} # {} & {} }'),pile:()=>insert('pile {',' # {} }'),matrix:()=>insert('matrix {',' & {} # {} & {} }')};
 const eqKeys=[['decoration','장식 기호','D'],['fraction','분수','O'],['root','근호','R'],['sum','합','S'],['integral','적분','I'],['limit','극한','L'],['relation','관계','E'],['brackets','괄호','9'],['cases','경우','0'],['pile','세로 쌓기','P'],['matrix','행렬','M']]as const;
 for(const[id,label,key]of eqKeys){const b=button(label,eqActions[id]);b.title='Ctrl+'+key;b.dataset.equationTemplate=id;tools.append(b);}script.oninput=paint;size.oninput=paint;color.oninput=paint;script.addEventListener('compositionend',()=>setTimeout(()=>{if(equation.dialog.open)paint();},0));
 equation.form.addEventListener('keydown',e=>{if(e.getModifierState('AltGraph'))return;if(e.target===script&&e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='p'&&e.cancelable){e.preventDefault();if(!e.isComposing&&e.keyCode!==229&&!e.getModifierState('AltGraph')&&!e.repeat&&equation.guard.ready())eqActions.pile();return;}if(e.isComposing||e.keyCode===229||!equation.guard.ready()||!e.cancelable||e.altKey||e.metaKey)return;if(e.key==='Escape'&&e.shiftKey&&!e.ctrlKey){e.preventDefault();if(!e.repeat)equation.form.requestSubmit();return;}if(e.key==='F1'&&!e.ctrlKey&&!e.shiftKey){e.preventDefault();help.open=true;hs.focus();return;}if(e.target!==script)return;if(e.key==='Enter'&&!e.ctrlKey&&!e.shiftKey){e.preventDefault();insert(' # ','',false);return;}if(e.ctrlKey&&!e.shiftKey){const key=e.key.toUpperCase(),row=eqKeys.find(r=>r[2]===key);if(row){e.preventDefault();if(!e.repeat)eqActions[row[0]]();}}});
 dialogs.set('equation',()=>{const p=equationTarget(editor.adapter,editor.selection),props=editor.adapter.charProps(p);if(typeof props.fontSize!=='number'||typeof props.textColor!=='string'||!/^#[\da-f]{6}$/i.test(props.textColor))throw Error('현재 글자 크기·색을 조회할 수 없습니다.');size.value=String(props.fontSize/100);color.value=props.textColor;script.value='';choices.replaceChildren();eqPreview.replaceChildren();help.open=false;equation.open(()=>editor.execute({type:'remaining-edit',change:{kind:'equation',script:script.value,fontSize:Math.round(Number(size.value)*100),color:parseInt(color.value.slice(1),16)}},equation.target),script);});
 for(const operation of['split','join']as const){const kind=operation==='split'?'split-table':'join-table',entry=make(kind,operation==='split'?'표 나누기':'표 붙이기');entry.ok.textContent='적용';dialogs.set(kind,()=>{const{cell}=tablePartTarget(editor.adapter,editor.selection,operation);entry.note.textContent=operation==='split'?`${cell.row+1}번째 줄 앞에서 두 표로 나눕니다. 세로로 합쳐진 셀을 가르는 위치는 선택할 수 없습니다.`:'다음 표를 현재 표에 붙입니다. 두 표 사이에 빈 문단만 있어야 합니다.';entry.open(()=>editor.execute({type:'remaining-edit',change:{kind:'table-part',operation}},entry.target),entry.ok);});}
 const hide=make('page-hide','현재 쪽 감추기'),hideInputs=hideKeys.map((k,i)=>{const input=doc.createElement('input');input.type='checkbox';field(hide.body,['머리말','꼬리말','바탕쪽','쪽 테두리','쪽 배경','쪽 번호'][i],input);return input;});hide.ok.textContent='적용';hide.note.textContent='커서가 있는 본문 문단의 쪽 설정입니다. 체크한 항목을 감추며 내용과 다른 쪽의 설정은 유지합니다.';
 dialogs.set('page-hide',()=>{const{flags}=pageHideTarget(editor.adapter,editor.selection);hideInputs.forEach((input,i)=>input.checked=flags[hideKeys[i]]);hide.open(()=>editor.execute({type:'remaining-edit',change:{kind:'page-hide',flags:hideInputs.map(i=>i.checked)}},hide.target),hideInputs[0]);});
 const group=make('object-group','개체 묶기');group.ok.textContent='묶기';group.note.textContent='함께 묶을 사각형을 선택하세요.';
 dialogs.set('object-group',()=>{const rows=groupCandidates(editor.adapter,editor.selection),selected=editor.selection;group.body.replaceChildren();const checks=rows.map(r=>{const input=doc.createElement('input');input.type='checkbox';input.checked=selected.kind==='object'&&r.target.control===selected.control;input.dataset.groupControl=String(r.target.control);field(group.body,`문단 ${r.target.para+1} · 개체 ${r.target.control+1} · 사각형 (${r.props.width/100} × ${r.props.height/100}pt)`,input);return input;});group.open(()=>editor.execute({type:'remaining-edit',change:{kind:'object-group',targets:rows.filter((_,i)=>checks[i].checked).map(r=>r.target)}},group.target),checks[0]);});
 for(const kind of ['footnote','endnote']as const){const entry=make(kind,kind==='footnote'?'각주 넣기':'미주 넣기'),text=doc.createElement('textarea');text.rows=5;field(entry.body,'새 주석 내용',text);entry.note.textContent='커서 위치에 주석 번호와 내용을 넣습니다.';dialogs.set(kind,()=>{noteInsertion(editor.adapter,editor.selection);text.value='';entry.open(()=>editor.execute({type:'remaining-edit',change:{kind:'note-create',note:kind,text:text.value}},entry.target),text);});}
 const notes = make('notes-edit','각주·미주 편집');
 const owner = doc.createElement('select'), paragraph = doc.createElement('select'), noteText = doc.createElement('textarea');
 const alignment = doc.createElement('select'), fontSize = doc.createElement('input'), bold = doc.createElement('select');
 noteText.rows = 4;
 for (const [value,label] of [['','기존 정렬 유지'],['left','왼쪽'],['center','가운데'],['right','오른쪽'],['justify','양쪽']])
  alignment.add(new Option(label,value));
 fontSize.type = 'number'; fontSize.min = '1'; fontSize.max = '200'; fontSize.step = '0.1';
 fontSize.placeholder = '기존 크기 유지';
 for (const [value,label] of [['','기존 굵기 유지'],['true','굵게'],['false','보통']]) bold.add(new Option(label,value));
 field(notes.body,'주석',owner); field(notes.body,'주석 문단',paragraph); field(notes.body,'내용',noteText);
 field(notes.body,'정렬',alignment); field(notes.body,'글자 크기 (pt)',fontSize); field(notes.body,'굵기',bold);
 notes.ok.textContent = '적용';
 let rows: ReturnType<typeof noteCatalog> = [], view: ReturnType<typeof noteView> | undefined;
 let initialText = '', currentOwner = '0', currentParagraph = '0';
 const hasDraft = () => noteText.value !== initialText || !!(alignment.value || fontSize.value || bold.value);
 const readNoteParagraph = () => {
  const index = Number(paragraph.value);
  const start = view?.editableFrom[index];
  const text = view?.texts[index] ?? '';
  initialText = start == null ? text : [...text].slice(start).join('');
  noteText.value = initialText;
  alignment.value = fontSize.value = bold.value = '';
  for (const element of [noteText,alignment,fontSize,bold,notes.ok]) element.disabled = start == null;
  notes.note.textContent = start == null
   ? '필드나 개체가 포함된 주석 문단은 읽을 수 있습니다.'
   : '한 문단의 내용과 모양을 바꿉니다. 주석 번호는 유지됩니다.';
  notes.status.textContent = '';
  currentParagraph = paragraph.value;
 };
 const readNote = (index = 0) => {
  const row = rows[Number(owner.value)];
  if (!row) throw Error('주석을 고르세요.');
  view = noteView(editor.adapter,row.target);
  paragraph.replaceChildren(...view.texts.map((_,i)=>new Option(String(i+1),String(i))));
  paragraph.value = String(index < view.texts.length ? index : 0);
  currentOwner = owner.value;
  readNoteParagraph();
 };
 owner.onchange = () => {
  if (hasDraft()) { owner.value = currentOwner; notes.status.textContent = '적용하거나 취소한 뒤 다른 주석을 선택하세요.'; return; }
  readNote();
 };
 paragraph.onchange = () => {
  if (hasDraft()) { paragraph.value = currentParagraph; notes.status.textContent = '적용하거나 취소한 뒤 다른 문단을 선택하세요.'; return; }
  readNoteParagraph();
 };
 const openNote = (preferred?: NoteTarget, index = 0) => {
  rows = noteCatalog(editor.adapter);
  if (!rows.length) throw Error('현재 문서에 각주·미주가 없습니다.');
  const requested = preferred ?? noteAtCaret(editor.adapter,editor.selection,rows);
  const at = requested ? rows.findIndex(({target}) => sameNote(target,requested)) : 0;
  if (at < 0) throw Error('클릭한 각주의 편집 대상을 확인할 수 없습니다.');
  owner.replaceChildren(...rows.map(({target,number},i) =>
   new Option(`${target.kind==='footnote'?'각주':'미주'} ${number} · 문단 ${target.para+1}`,String(i))));
  owner.value = String(at);
  readNote(index);
  notes.open(() => {
   if (!view) throw Error('주석 대상이 없습니다.');
   editor.execute({type:'remaining-edit',change:{
    kind:'note-edit',target:view.target,paragraph:Number(paragraph.value),expected:view,text:noteText.value,
    alignment:alignment.value || undefined,fontSize:fontSize.value ? Math.round(Number(fontSize.value)*100) : undefined,
    bold:bold.value ? bold.value === 'true' : undefined,
   }},notes.target);
  },noteText.disabled ? owner : noteText);
 };
 dialogs.set('notes-edit',openNote);
 const noteClick = (event: Event) => {
  if (actions.blocked()) return;
  const {target,index} = (event as CustomEvent<{target:NoteTarget;index:number}>).detail;
  try { openNote(target,index); } catch(error) { actions.error(error); }
 };
 doc.addEventListener('rhwp:edit-note-at',noteClick);
 disposers.push(()=>doc.removeEventListener('rhwp:edit-note-at',noteClick));
 const cap=make('caption','캡션 넣기·내용 추가'),capText=doc.createElement('textarea'),capExisting=doc.createElement('textarea'),capParagraph=doc.createElement('select');capText.rows=3;capExisting.rows=3;capExisting.readOnly=true;field(cap.body,'캡션 문단',capParagraph);field(cap.body,'현재 캡션 (읽기 전용)',capExisting);field(cap.body,'캡션에 덧붙일 내용',capText);cap.note.textContent='선택한 그림·표·글상자에 캡션을 넣거나 기존 캡션 끝에 덧붙입니다.';cap.ok.textContent='적용';
 dialogs.set('caption',()=>{const view=captionTarget(editor.adapter,editor.selection);capText.value='';capParagraph.replaceChildren(...(view.props.hasCaption?view.paragraphs:[{text:''}]).map((p,i)=>new Option(String(i+1),String(i))));capParagraph.value='0';capParagraph.dataset.previous='0';capExisting.value=view.paragraphs[0]?.text??'새 캡션에 자동 번호가 붙습니다.';capParagraph.onchange=()=>{if(capText.value){cap.status.textContent='초안을 비운 뒤 문단을 바꾸세요.';capParagraph.value=capParagraph.dataset.previous??'0';return;}capParagraph.dataset.previous=capParagraph.value;capExisting.value=view.paragraphs[Number(capParagraph.value)]?.text??'';};cap.open(()=>editor.execute({type:'remaining-edit',change:{kind:'caption',target:view.target,expected:view,paragraph:Number(capParagraph.value),text:capText.value}},cap.target),capText);});
 const show=(kind:RemainingDialog)=>{if(actions.blocked())return;try{dialogs.get(kind)?.();}catch(e){actions.error(e);actions.focus();}};
 const entries:[string,string,string,RemainingDialog][]=[['#insert-menu [data-insert-held="m"]','캡션 넣기·내용 추가…','Ctrl+N,C','caption'],['#page-menu [data-page-held="i"]','감추기…','Ctrl+N,S','page-hide'],['#insert-menu [data-insert-held="c"]','문자표…','Ctrl+F10','character-map'],['#insert-menu [data-insert-held="s"]','수식…','Ctrl+N,M','equation']];
 for(const[selector,label,key,kind]of entries){const b=doc.querySelector<HTMLButtonElement>(selector);if(!b)continue;const original=b.cloneNode(true);b.replaceChildren(doc.createTextNode(label));b.disabled=false;b.setAttribute('aria-disabled','false');b.dataset.remainingEntry=kind;b.removeAttribute('data-insert-held');b.removeAttribute('data-page-held');const k=doc.createElement('kbd');k.textContent=key;if(key.startsWith('Ctrl+N'))browserShortcutScope(k,'new-window');b.append(k);b.onclick=()=>show(kind);buttons.push(b);disposers.push(()=>b.replaceWith(original));}
 for(const[kind,label,key]of[['split-table','표 나누기…','Ctrl+N,A'],['join-table','표 붙이기…','Ctrl+N,Z']]as const){const panel=doc.querySelector<HTMLElement>('#table-menu [data-table-panel]')!;const b=button(label,()=>show(kind)),k=doc.createElement('kbd');k.textContent=key;browserShortcutScope(k,'new-window');b.setAttribute('role','menuitem');b.dataset.remainingEntry=kind;b.append(k);panel.insertBefore(b,panel.querySelector('#table-supported-menu'));buttons.push(b);disposers.push(()=>b.remove());}
 for(const[kind,label,key]of [['footnote','각주 넣기…','Ctrl+N,N'],['endnote','미주 넣기…','Ctrl+N,E'],['notes-edit','각주·미주 편집…','']]as const){const b=button(label,()=>show(kind));b.dataset.remainingEntry=kind;b.setAttribute('role','menuitem');if(key){const k=doc.createElement('kbd');k.textContent=key;browserShortcutScope(k,'new-window');b.append(k);}doc.querySelector('#insert-menu>div')?.append(b);buttons.push(b);disposers.push(()=>b.remove());}
 const groupEntry=button('개체 묶기…',()=>show('object-group'));groupEntry.dataset.remainingEntry='object-group';groupEntry.setAttribute('role','menuitem');const groupKey=doc.createElement('kbd');groupKey.textContent='G';groupEntry.append(groupKey);doc.querySelector('#edit-menu>div')?.append(groupEntry);buttons.push(groupEntry);disposers.push(()=>groupEntry.remove());
 const sync = (entries: readonly HTMLButtonElement[] = buttons) => {
  for (const button of entries) {
   const kind = button.dataset.remainingEntry as RemainingDialog;
   let why = '';
   try {
    if (actions.blocked()) throw Error('입력·저장·대화상자를 마친 뒤 실행하세요.');
    if (kind === 'character-map') characterMapAdmission(editor);
    else if (kind === 'equation') equationTarget(editor.adapter, editor.selection);
    else if (kind === 'caption') captionTarget(editor.adapter, editor.selection);
    else if (kind === 'footnote' || kind === 'endnote') noteInsertion(editor.adapter, editor.selection);
    else if (kind === 'notes-edit') {
     if (!noteCatalog(editor.adapter).length) throw Error('현재 문서에 각주·미주가 없습니다.');
    } else if (kind === 'page-hide') pageHideTarget(editor.adapter, editor.selection);
    else if (kind === 'object-group') groupCandidates(editor.adapter, editor.selection);
    else tablePartTarget(editor.adapter, editor.selection, kind === 'split-table' ? 'split' : 'join');
   } catch (error) { why = editorFeedbackText(error); }
   button.disabled = !!why;
   button.title = why;
   button.setAttribute('aria-disabled', String(!!why));
  }
 };
 for (const root of doc.querySelectorAll<HTMLDetailsElement>('#insert-menu,#page-menu,#table-menu,#edit-menu')) {
  const demand = () => sync(buttons.filter(button => root.contains(button)));
  const opening = () => { if (root.open) demand(); };
  root.addEventListener('toggle', opening);
  root.addEventListener('rhwp:menu-opening', demand);
  disposers.push(() => {
   root.removeEventListener('toggle', opening);
   root.removeEventListener('rhwp:menu-opening', demand);
  });
 }
 const shortcut=(e:Event)=>{if((e as CustomEvent).detail==='object-group')show('object-group');if((e as CustomEvent).detail==='table-autofill')show('table-autofill');};doc.addEventListener('rhwp:shortcut-ui',shortcut);disposers.push(()=>doc.removeEventListener('rhwp:shortcut-ui',shortcut));
 const sequence=(e:Event)=>show((e as CustomEvent<RemainingDialog>).detail);doc.addEventListener('rhwp:remaining-open',sequence);disposers.push(()=>doc.removeEventListener('rhwp:remaining-open',sequence));
 return{show,dispose(){for(const d of disposers)d();}};
}
