import {groupSelectionReason} from './object-group-selection.js';
import { closeEditorDialog, showDocumentEditingDialog, wrapDialogTab } from "./editor-popup-focus.js";
import {editorFeedbackText} from './editor-feedback-text.js';
import {captionTarget} from './captions.js';
import {noteInsertion,noteCatalog,noteView,sameNote,noteAtCaret,type NoteKind,type NoteTarget} from './notes.js';
import {groupCandidates,pageHideTarget,hideKeys} from './group-hide.js';
import type {Interaction} from './interaction.js';
import {formatInputGuard,sameFormatTarget} from './integration/a-format-input-guard.js';
import {tablePartTarget} from './remaining-shortcut-commands.js';
import {browserShortcutScope} from './browser-shortcut-scope.js';
import {mountCharacterMap,characterMapAdmission} from './character-map.js';
export type RemainingDialog='caption'|'footnote'|'endnote'|'notes-edit'|'object-group'|'page-hide'|'character-map'|'split-table'|'join-table';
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
   if(actions.blocked()||doc.querySelector('dialog[open]'))return;target=editor.capture();apply=run;status.textContent='';doc.querySelectorAll('#main-menu details[open]').forEach(d=>d.removeAttribute('open'));guard.open();showDocumentEditingDialog(dialog);focus.focus();
  }};
 };
 const field=(parent:HTMLElement,label:string,input:HTMLElement)=>{const row=doc.createElement('label'),text=doc.createElement('span');text.textContent=label;input.setAttribute('aria-label',label);row.append(text,input);parent.append(row);return input;};
 const button=(label:string,run:()=>void)=>{const b=doc.createElement('button');b.type='button';b.textContent=label;b.onclick=run;return b;};
 const textAdmission=()=>{const s=editor.selection;if(s.kind!=='caret'&&s.kind!=='text')throw Error('본문·일반 셀 문자 위치 또는 텍스트 블록을 선택하세요.');for(const t of editor.targets()){editor.adapter.assertEditable(t.p);editor.adapter.assertTextOnly(t.p);}};
 const guardedMenu=(label:string,id:string,selector:string,run:()=>void)=>{const b=button(label,()=>{try{if(actions.blocked())return;run();doc.querySelectorAll('#main-menu details[open]').forEach(d=>d.removeAttribute('open'));actions.changed();actions.focus();}catch(e){actions.error(e);actions.focus();}});b.dataset.pendingShortcut=id;doc.querySelector(selector)?.append(b);disposers.push(()=>b.remove());};
 guardedMenu('표 안에 탭 삽입','cell-tab','#table-menu>div',()=>{if(editor.selection.kind!=='caret'||editor.selection.focus.kind!=='cell')throw Error('표 안의 글자 커서에서 실행하세요.');textAdmission();editor.execute({type:'insert',text:'\t'},editor.capture());});
 guardedMenu('현재 셀 선택 · 방향키로 블록 확장','cell-extension','#table-menu>div',()=>editor.startCellExtension());
 guardedMenu('현재 줄 글자 지우기','delete-current-line','#edit-menu>div',()=>{if(editor.selection.kind!=='caret')throw Error('개체 없는 본문 글자 커서에서 실행하세요.');editor.execute({type:'delete-current-line'},editor.capture());});
 const char=mountCharacterMap(doc,editor,actions);dialogs.set('character-map',()=>char.show());disposers.push(()=>char.dispose());
 const blank=button('고정폭 빈칸 · Ctrl+; → Space',()=>{try{if(actions.blocked())return;textAdmission();editor.execute({type:'insert',text:'\u2007'},editor.capture());actions.changed();actions.focus();}catch(error){actions.error(error);}});blank.dataset.fixedSpace='';doc.querySelector('#insert-menu>div')?.append(blank);disposers.push(()=>blank.remove());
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
 const askDelete=button('주석 삭제',()=>{
  if(!view||!notes.guard.ready())return;
  const what=view.target.kind==='footnote'?'각주':'미주';
  confirmLabel.textContent=`${what} ${view.number} 전체를 삭제할까요?${hasDraft()?' 입력 중인 변경도 사라집니다.':''}`;
  notes.body.hidden=true;notes.note.hidden=true;notes.ok.hidden=true;askDelete.hidden=true;
  decision.hidden=false;notes.status.textContent='';keepNote.focus();
 });
 askDelete.dataset.noteDelete='';notes.ok.parentElement!.prepend(askDelete);
 const decision=doc.createElement('div'),confirmLabel=doc.createElement('p');
 const keepNote=button('돌아가기',()=>{normalNote();askDelete.focus();});
 const confirmDelete=button('삭제',()=>{
  if(!view||!notes.guard.ready()||decision.hidden)return;
  try{
   if(actions.inFlight()||!sameFormatTarget(notes.target,editor.capture()))throw Error('문서 또는 선택이 바뀌었습니다. 다시 여세요.');
   editor.execute({type:'remaining-edit',change:{kind:'note-delete',target:view.target,expected:view}},notes.target);
   notes.guard.consume();closeEditorDialog(notes.dialog);actions.changed();actions.focus();
  }catch(e){notes.status.textContent=editorFeedbackText(e);}
 });
 confirmDelete.dataset.noteConfirm='';decision.append(confirmLabel,keepNote,confirmDelete);
 notes.body.after(decision);
 const normalNote=()=>{
  decision.hidden=true;notes.body.hidden=false;notes.note.hidden=false;notes.ok.hidden=false;askDelete.hidden=false;
 };
 notes.form.addEventListener('submit',e=>{if(!decision.hidden){e.preventDefault();e.stopImmediatePropagation();}},{capture:true});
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
  askDelete.textContent=(view.target.kind==='footnote'?'각주':'미주')+' 삭제';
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
  normalNote();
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
 const entries:[string,string,string,RemainingDialog][]=[['#insert-menu [data-insert-held="m"]','캡션 넣기·내용 추가…','Ctrl+N,C','caption'],['#page-menu [data-page-held="i"]','감추기…','Ctrl+N,S','page-hide'],['#insert-menu [data-insert-held="c"]','문자표…','Ctrl+F10','character-map']];
 for(const[selector,label,key,kind]of entries){const b=doc.querySelector<HTMLButtonElement>(selector);if(!b)continue;const original=b.cloneNode(true);b.replaceChildren(doc.createTextNode(label));b.disabled=false;b.setAttribute('aria-disabled','false');b.dataset.remainingEntry=kind;b.removeAttribute('data-insert-held');b.removeAttribute('data-page-held');const k=doc.createElement('kbd');k.textContent=key;if(key.startsWith('Ctrl+N'))browserShortcutScope(k,'new-window');b.append(k);b.onclick=()=>show(kind);buttons.push(b);disposers.push(()=>b.replaceWith(original));}
 for(const[kind,label,key]of[['split-table','표 나누기…','Ctrl+N,A'],['join-table','표 붙이기…','Ctrl+N,Z']]as const){const panel=doc.querySelector<HTMLElement>('#table-menu [data-table-panel]')!;const b=button(label,()=>show(kind)),k=doc.createElement('kbd');k.textContent=key;browserShortcutScope(k,'new-window');b.setAttribute('role','menuitem');b.dataset.remainingEntry=kind;b.append(k);panel.insertBefore(b,panel.querySelector('#table-supported-menu'));buttons.push(b);disposers.push(()=>b.remove());}
 for(const[kind,label,key]of [['footnote','각주 넣기…','Ctrl+N,N'],['endnote','미주 넣기…','Ctrl+N,E'],['notes-edit','각주·미주 편집…','']]as const){const b=button(label,()=>show(kind));b.dataset.remainingEntry=kind;b.setAttribute('role','menuitem');if(key){const k=doc.createElement('kbd');k.textContent=key;browserShortcutScope(k,'new-window');b.append(k);}doc.querySelector('#insert-menu>div')?.append(b);buttons.push(b);disposers.push(()=>b.remove());}
 const groupEntry=button('개체 묶기',()=>{try{editor.execute({type:'object-group'},editor.capture());actions.changed();actions.focus();}catch(error){actions.error(error);}});groupEntry.dataset.remainingEntry='object-group';groupEntry.setAttribute('role','menuitem');const groupKey=doc.createElement('kbd');groupKey.textContent='G';groupEntry.append(groupKey);doc.querySelector('#edit-menu>div')?.append(groupEntry);buttons.push(groupEntry);disposers.push(()=>groupEntry.remove());
 const sync = (entries: readonly HTMLButtonElement[] = buttons) => {
  for (const button of entries) {
   const kind = button.dataset.remainingEntry as RemainingDialog;
   let why = '';
   try {
    if (actions.blocked()) throw Error('입력·저장·대화상자를 마친 뒤 실행하세요.');
    if (kind === 'character-map') characterMapAdmission(editor);
    else if (kind === 'caption') captionTarget(editor.adapter, editor.selection);
    else if (kind === 'footnote' || kind === 'endnote') noteInsertion(editor.adapter, editor.selection);
    else if (kind === 'notes-edit') {
     if (!noteCatalog(editor.adapter).length) throw Error('현재 문서에 각주·미주가 없습니다.');
    } else if (kind === 'page-hide') pageHideTarget(editor.adapter, editor.selection);
    else if (kind === 'object-group') why=groupSelectionReason(editor.adapter,editor.selection);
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
 const shortcut=(e:Event)=>{if((e as CustomEvent).detail==='object-group')show('object-group');};doc.addEventListener('rhwp:shortcut-ui',shortcut);disposers.push(()=>doc.removeEventListener('rhwp:shortcut-ui',shortcut));
 const sequence=(e:Event)=>show((e as CustomEvent<RemainingDialog>).detail);doc.addEventListener('rhwp:remaining-open',sequence);disposers.push(()=>doc.removeEventListener('rhwp:remaining-open',sequence));
 return{show,dispose(){for(const d of disposers)d();}};
}
