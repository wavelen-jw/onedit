import { editorFeedbackText } from "./editor-feedback-text.js";
import { bindModalNavigation, closeEditorDialog, closeForDialogAction, focusEditorAfterPopup, showDocumentEditingDialog } from "./editor-popup-focus.js";
import {inspectMarkdown} from "./inspection.js";
import {decodeMarkdownFile,markdownLimits,type MarkdownPlan} from './markdown-import.js';
import type {FileLifecycle} from './file-lifecycle.js';
import type {NextHostAdapter} from './host.js';
import {formatInputGuard,sameFormatTarget} from './integration/a-format-input-guard.js';
import type {Interaction} from './interaction.js';

// Standalone adoption creates a document. An embedded editor must keep the
// host binding, so use the same guarded, undoable paste as an explicit Ctrl+V.
const installed = new WeakSet<Document>();
export function installMarkdownImport(host:NextHostAdapter,files:FileLifecycle){
  if(installed.has(document))return;
  installed.add(document);
  const insertHere=!files.ui.standalone;
  const doc=document,button=doc.createElement('button');button.id='markdown-import-open';button.type='button';button.textContent='마크다운 가져오기';button.setAttribute('role','menuitem');
  if(!insertHere)queueMicrotask(()=>doc.querySelector('#file-menu [data-file-entry="o"]')?.after(button));
  const open=doc.querySelector<HTMLInputElement>('#open');
  if(open&&!insertHere){const sync=()=>{button.disabled=open.disabled;};sync();new MutationObserver(sync).observe(open,{attributes:true,attributeFilter:['disabled']});}
  let parkedSource: string | undefined;
  const show=(captured=host.editor.capture())=>{
    if(button.disabled||files.transitionBlockReason||doc.querySelector('dialog[open]')||!sameFormatTarget(captured,host.editor.capture())){
      files.ui.error(Error('진행 중인 작업을 마친 뒤 마크다운 가져오기를 다시 여세요.'));return;
    }
    const context={documentId:host.adapter.documentId,expectedRevision:host.adapter.revision};
    const current=()=>sameFormatTarget(captured,host.editor.capture())&&host.adapter.documentId===context.documentId&&host.adapter.revision===context.expectedRevision;
    const dialog=doc.createElement('dialog');dialog.id='markdown-import-dialog';dialog.className='markdown-import';dialog.setAttribute('aria-label','마크다운 가져오기');
    const form=doc.createElement('form'),title=doc.createElement('h2');title.textContent=insertHere?'마크다운 가져오기 · 현재 위치에 삽입':'마크다운 가져오기';
    const label=doc.createElement('label'),source=doc.createElement('textarea');label.textContent='마크다운 내용';source.id='markdown-source';source.name='markdown';source.value=parkedSource??'';source.rows=7;source.placeholder='여기에 마크다운을 붙여넣으세요.';label.className='markdown-source-label';label.htmlFor=source.id;
    const picker=doc.createElement('input');picker.id='markdown-file';picker.type='file';picker.accept='.md,.markdown,text/markdown';picker.hidden=true;
    const status=doc.createElement('p');status.id='markdown-status';status.setAttribute('role','status');status.hidden=true;
    const footer=doc.createElement('footer');footer.className='markdown-import-footer';
    const attach=doc.createElement('button');attach.type='button';attach.id='markdown-attach';attach.textContent='.md 파일 선택';attach.className='markdown-file-choose';
    const cancel=doc.createElement('button');cancel.type='button';cancel.id='markdown-cancel';cancel.textContent='취소';
    const submit=doc.createElement('button');submit.type='submit';submit.id='markdown-import-apply';submit.className='primary';submit.textContent=insertHere?'본문에 넣기':'가져오기';
    const confirm=doc.createElement('button');confirm.type='button';confirm.id='markdown-confirm-literals';confirm.textContent='원문 표기를 유지하여 가져오기';confirm.hidden=true;
    footer.append(attach,cancel,submit);form.append(title,label,source,picker,status,confirm,footer);dialog.append(form);
    const guard = formatInputGuard(form);
    bindModalNavigation(form, dialog);
    let busy=false,choice:{source:string;plan:MarkdownPlan}|undefined;
    const message=(s:string)=>{status.textContent=s;status.hidden=!s;};
    const lock=(value:boolean)=>{busy=value;source.disabled=attach.disabled=submit.disabled=cancel.disabled=confirm.disabled=value;};
    const create=async(text:string,plan:MarkdownPlan)=>{
      if(busy || !guard.ready())return;
      let currentReturn: (()=>boolean) | undefined;
      lock(true);message('');
      try{
        if(!current())throw Error('문서가 변경되었습니다. 다시 가져오세요.');
        if(insertHere){
          host.editor.execute({type:'paste',text,markdown:{...plan,ready:true}},captured);
          guard.consume();
          currentReturn=closeForDialogAction(dialog);
          files.ui.change(true);
          return;
        }
        // Confirmation and the live Undo entry use the same analyzed plan.
        await files.openMarkdownCommands({...plan, ready: true}, context, () => {
          host.binding = null;
          parkedSource = undefined;
          currentReturn = closeForDialogAction(dialog);
        }, error => message(editorFeedbackText(error)));
        if (files.state().transition && dialog.open) {
          // Download confirmation lives outside the modal. Keep the draft
          // available when that confirmation is canceled or cannot continue.
          parkedSource = text;
          closeEditorDialog(dialog, false);
        }
      }catch(error){if(dialog.open)message(editorFeedbackText(error));else files.ui.error(error);}
      finally{
        if(dialog.open){lock(false);source.focus();}
        else if(currentReturn?.() && !files.busy)focusEditorAfterPopup(doc);
      }
    };
    let parsing:AbortController|undefined;
    const select=async(text:string)=>{
      if(busy)return;
      try{
        if(!current())throw Error('문서가 변경되었습니다. 다시 가져오세요.');
        if(text.length>markdownLimits.characters)throw Error('마크다운은 100,000자 이하만 지원합니다.');
        parsing=new AbortController();
        lock(true);cancel.disabled=false;
        let plan:MarkdownPlan;
        try { plan=await inspectMarkdown({source:text,mode:'report'},false,false,parsing.signal); }
        finally { parsing=undefined;lock(false); }
        if (!dialog.open || !current() || source.value!==text) return;
        const error=plan.diagnostics.find(d=>d.severity==='error');if(error)throw Error(error.message);
        const presentation=new Set(['HEADING_PRESENTATION','LITERAL_LIST_MARKERS','REPORT_PRESENTATION','RULE_LITERAL']);
        if(plan.diagnostics.some(d=>!presentation.has(d.code))){
          choice={source:text,plan};confirm.hidden=false;
          message('지원하지 않는 그림·링크·HTML은 마크다운 원문으로 남습니다.');confirm.focus();return;
        }
        void create(text,plan);
      }catch(error){message(editorFeedbackText(error));}
    };
    source.addEventListener('input',()=>{choice=undefined;confirm.hidden=true;message('');});
    form.onsubmit=e=>{e.preventDefault();if(guard.ready())select(source.value);};
    attach.onclick=()=>{if(!busy)picker.click();};
    picker.oncancel=()=>{if(!busy&&dialog.open)source.focus();};
    const acceptFile=async(file:File|undefined)=>{if(!file||busy)return;lock(true);
      try{
        if(!/\.(md|markdown)$/i.test(file.name)||file.size>400000)throw Error('400KB 이하의 UTF-8 .md 파일을 선택하세요.');
        const text=decodeMarkdownFile(new Uint8Array(await file.arrayBuffer()));
        if(!dialog.open)return;if(!current())throw Error('문서가 변경되었습니다. 다시 가져오세요.');
        source.value=text;choice=undefined;confirm.hidden=true;lock(false);if(insertHere)source.focus();else select(text);
      }catch(error){if(dialog.open){message(editorFeedbackText(error));lock(false);}}
    };
    picker.onchange=()=>{const file=picker.files?.[0];picker.value='';void acceptFile(file);};
    dialog.addEventListener('dragover',e=>{
      if(!e.dataTransfer?.types.includes('Files'))return;
      e.preventDefault();e.stopPropagation();
      e.dataTransfer.dropEffect=busy?'none':'copy';
    });
    dialog.addEventListener('drop',e=>{const files=e.dataTransfer?.files;if(!files?.length)return;e.preventDefault();e.stopPropagation();if(busy)return;if(files.length!==1){message('마크다운 파일을 하나만 선택하세요.');return;}void acceptFile(files[0]);});
    confirm.onclick=()=>{if(choice&&source.value===choice.source)void create(choice.source,choice.plan);};
    guard.bindCancel(cancel,()=>{parsing?.abort();parkedSource=undefined;closeEditorDialog(dialog);},()=>!busy||!!parsing);
    dialog.addEventListener('close',()=>{parsing?.abort();guard.dispose();dialog.remove();},{once:true});
    doc.body.append(dialog);
    guard.open();
    doc.querySelectorAll('#main-menu details[open]').forEach(d=>d.removeAttribute('open'));showDocumentEditingDialog(dialog);source.focus();
  };
  button.onclick=()=>show();doc.addEventListener('rhwp:markdown-import',event=>{const e=event as CustomEvent<ReturnType<Interaction['capture']>>;if(e.detail)show(e.detail);});
}
