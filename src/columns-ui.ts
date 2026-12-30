import { setViewAttribute } from "./view-menu-presentation.js";
import { hasOpenDialog } from "./dialog-support.js";
import { editorFeedbackText } from "./editor-feedback-text.js";
import { bindModalNavigation, closeEditorDialog, showDocumentEditingDialog } from "./editor-popup-focus.js";
import {menuControlDemanded} from './menu-lifetime.js';
import type { Interaction } from './interaction.js';
import { formatInputGuard, sameFormatTarget } from './integration/a-format-input-guard.js';
import { columnView, columnEditReason, columnLimit, columnSpacingHu, type ColumnView } from './columns.js';

const twoColumnPresetGap = 2268; // Hancom's 8 mm for the equal two-column preset, in HU.

export function mountColumns(doc:Document,editor:Interaction,actions:{busy:()=>boolean;changed:()=>void;focus:()=>void;error:(e:unknown)=>void}) {
  const launch=doc.getElementById('columns-open') as HTMLButtonElement;
  const presets=[...doc.querySelectorAll<HTMLButtonElement>('[data-column-preset]')];
  const pageMenu=doc.querySelector<HTMLDetailsElement>('#page-menu');
  const dialog=doc.createElement('dialog');dialog.id='columns-dialog';dialog.className='manager-dialog';dialog.setAttribute('aria-label','다단');
  const form=doc.createElement('form');form.id='columns-form';const title=doc.createElement('h2');title.textContent='다단';
  const target=doc.createElement('p'),fields=doc.createElement('section');fields.className='header-footer-fields';
  const count=doc.createElement('select');count.name='columnCount';for(const n of [1,2]){const o=doc.createElement('option');o.value=String(n);o.textContent=n+'단';count.append(o);}
  const spacing=doc.createElement('input');spacing.name='columnSpacing';spacing.type='number';spacing.min='0';spacing.step='0.01';
  for(const [name,input]of [['단 수',count],['단 사이 간격 (pt)',spacing]] as const){const l=doc.createElement('label');l.append(doc.createTextNode(name),input);fields.append(l);}
  const note=doc.createElement('p');note.className='manager-note';note.textContent='현재 구역 전체에 적용합니다.';
  const status=doc.createElement('p');status.className='manager-status';status.setAttribute('role','status');
  const footer=doc.createElement('div');footer.className='manager-footer';const ok=doc.createElement('button');ok.type='submit';ok.id='columns-apply';ok.textContent='설정';
  const cancel=doc.createElement('button');cancel.type='button';cancel.id='columns-cancel';cancel.textContent='취소';footer.append(cancel,ok);
  form.append(title,target,fields,status,note,footer);dialog.append(form);doc.body.append(dialog);const guard=formatInputGuard(form);
  let captured:ReturnType<Interaction['capture']>|undefined,view:ColumnView|undefined;
  const busy=()=>actions.busy()||hasOpenDialog(doc, "columns-dialog");
  const stale=()=>!captured||!sameFormatTarget(captured,editor.capture());
  const reason=()=>stale()?'문서·선택이 변경되었습니다. 취소 후 다시 여세요.':busy()?'입력·저장·열린 대화상자를 먼저 마치세요.':view?columnEditReason(editor.adapter,editor.selection,view):'기존 단 정의를 확인할 수 없습니다.';
  const sync=(opening=false)=>{
    const disabled = busy();
    launch.toggleAttribute('disabled', disabled);
    setViewAttribute(launch, 'title', disabled ? '입력·저장·열린 대화상자를 먼저 마치세요.' : columnLimit);
    if(!opening&&!pageMenu?.open&&!dialog.open&&!presets.some(menuControlDemanded)&&!menuControlDemanded(launch))return;
    let why='', current:number|undefined;
    try {
      const layout=columnView(editor.adapter,editor.selection.focus.sec);
      current=layout.columnCount;
      why=busy()?'열린 작업을 마친 뒤 사용하세요.':editor.liveText?
        '공동편집에서는 단 수를 변경할 수 없습니다. 개인 편집에서 설정하세요.':
        columnEditReason(editor.adapter,editor.selection,layout);
    }catch(e){why=String(e);}
    for(const b of presets){
      b.disabled=!!why;b.setAttribute('aria-disabled',String(!!why));b.title=why?editorFeedbackText(why):'';
      setViewAttribute(b,'aria-pressed',String(Number(b.dataset.columnPreset)===current));
    }
    if(!dialog.open)return;const r=reason();ok.disabled=count.disabled=spacing.disabled=!!r;status.textContent=r;ok.title=r;};
  for(const b of presets)b.onclick=()=>{try{if(busy())return;const target=editor.capture(),current=columnView(editor.adapter,target.selection.focus.sec),why=columnEditReason(editor.adapter,target.selection,current);if(why)throw Error(why);
    const count=Number(b.dataset.columnPreset);if(count!==1&&count!==2)throw Error('지원하지 않는 단 수입니다.');
    editor.execute({type:'columns',change:{expected:current,count,spacing:count===2?twoColumnPresetGap:0}},target);actions.changed();
  }catch(error){actions.error(error);}finally{actions.focus();}};
  launch.onclick=()=>{if(busy()||dialog.open)return;try{
    captured=editor.capture();view=columnView(editor.adapter,captured.selection.focus.sec);
    target.textContent=`적용 범위: 현재 ${view.section+1}구역 전체 · 현재 ${view.columnCount}단 / ${['일반','배분','평행'][view.columnType]} / ${view.sameWidth?'같은 너비':'다른 너비'}`;
    count.value=String(view.columnCount);spacing.value=String(view.spacing/100);
    doc.querySelectorAll('#main-menu details[open]').forEach(d=>d.removeAttribute('open'));guard.open();showDocumentEditingDialog(dialog);sync();(count.disabled?cancel:count).focus();
  }catch(error){captured=undefined;actions.error(error);}};
  const close=()=>{guard.close();captured=undefined;view=undefined;closeEditorDialog(dialog);};
  guard.bindCancel(cancel, close);
  form.onsubmit=e=>{e.preventDefault();if(!guard.ready())return;try{
    const r=reason();if(r||!view)throw Error(r);
    const n=Number(count.value);if(n!==1&&n!==2)throw Error('지원하는 단 수를 선택하세요.');
    editor.execute({type:'columns',change:{expected:view,count:n,spacing:columnSpacingHu(spacing.value)}},captured);
    guard.consume();close();actions.changed();
  }catch(error){status.textContent=editorFeedbackText(error);}};
  dialog.addEventListener('close',()=>{if(dialog.open)return;guard.close();captured=undefined;view=undefined;sync();});
  bindModalNavigation(form, dialog);
  // The shared page menu reads the presets before the nested menu is visible.
  doc.addEventListener('rhwp:menu-opening',event=>{if(event.target===pageMenu)sync(true);},true);
  const observer=new MutationObserver(()=>sync());observer.observe(doc.body,{subtree:true,attributes:true,attributeFilter:['open']});sync();return{sync};
}
