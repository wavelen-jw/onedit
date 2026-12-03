import { editorFeedbackText } from "./editor-feedback-text.js";
import { bindModalNavigation, closeEditorDialog, showDocumentEditingDialog } from "./editor-popup-focus.js";
import type {Interaction} from './interaction.js';
import {nested} from './model.js';
import {sameFormatTarget,formatInputGuard} from './integration/a-format-input-guard.js';
export function mountTableKeyDraft(doc:Document,editor:Interaction,actions:{blocked:()=>boolean;inFlight:()=>boolean;changed:()=>void;error:(e:unknown)=>void}) {
  const dialog=doc.createElement('dialog');dialog.id='table-key-draft';dialog.className='manager-dialog';
  const form=doc.createElement('form'),title=doc.createElement('h2'),fields=doc.createElement('div'),status=doc.createElement('p');status.setAttribute('role','status');
  const axis=doc.createElement('select');axis.name='axis';axis.add(new Option('줄','row'));axis.add(new Option('칸','col'));
  const after=doc.createElement('select');after.name='after';after.add(new Option('아래/오른쪽','true'));after.add(new Option('위/왼쪽','false'));
  const number=(name:string,initial:string)=>{const n=doc.createElement('input');n.type='number';n.name=name;n.min='1';n.max='16';n.step='1';n.value=initial;return n;};
  const count=number('count','1'),rows=number('rows','1'),cols=number('cols','2'),equal=doc.createElement('input');equal.type='checkbox';equal.name='equal';equal.checked=true;
  const label=(text:string,el:HTMLElement)=>{const l=doc.createElement('label');l.append(text,el);return l;};
  const ok=doc.createElement('button');ok.type='submit';ok.textContent='설정';ok.dataset.tableKeyApply='';
  const keep=doc.createElement('button');keep.type='submit';keep.textContent='남김';keep.hidden=true;
  const description=doc.createElement('p');
  description.id='table-key-delete-description';
  description.textContent='선택된 셀들을 지웁니다. 내용만 지우고 셀 모양은 남겨 둘까요?';
  description.hidden=true;
  const cancel=doc.createElement('button');cancel.type='button';cancel.textContent='취소';cancel.dataset.tableKeyCancel='';
  const footer=doc.createElement('footer');footer.className='manager-footer';footer.append(cancel,ok);
  form.dataset.ui2Draft='';form.append(title,description,fields,status,footer);dialog.append(form);doc.body.append(dialog);const guard=formatInputGuard(form);
  let target:ReturnType<Interaction['capture']>|undefined,mode:'table-add'|'table-delete'|'cell-split'='table-add',exactTracks:{row?:number;col?:number}|undefined;
  let nestedOptions: ReturnType<Interaction['nestedTrackDraftOptions']> = [];
  form.onsubmit=e=>{e.preventDefault();try{
    if(!guard.ready())return;
    if(actions.inFlight())throw Error('입력·저장·클립보드 작업을 마친 뒤 설정하세요.');
    if(!target||!sameFormatTarget(target,editor.capture()))throw Error('문서·선택이 변경되었습니다. 취소 후 다시 여세요.');
    if(mode==='cell-split')editor.execute({type:'table-split',rows:Number(rows.value),cols:Number(cols.value),equalHeight:equal.checked},target);
    else if (nestedOptions.length) {
      const choice = nestedOptions.find(({axis: value}) => value === axis.value);
      if (!choice) throw Error('편집할 줄이나 칸을 선택하세요.');
      const settings = mode === 'table-add' ? {count: Number(count.value), after: after.value === 'true'} : {};
      editor.execute({...choice.command, ...settings}, target);
    } else {
      const which=axis.value==='row'?'row':'col';
      const selected=exactTracks?.[which];
      if(exactTracks&&(!selected||editor.selectedDeleteTracks()[which]!==selected))
        throw Error('선택한 줄/칸을 확인할 수 없습니다. 취소 후 다시 선택하세요.');
      if(exactTracks&&e.submitter===keep)editor.execute({type:'clear-cells'},target);
      else editor.execute({type:'table-edit',operation:which==='row'?(mode==='table-add'?'row-add':'row-delete'):(mode==='table-add'?'col-add':'col-delete'),count:selected??Number(count.value),...(mode==='table-add'?{after:after.value==='true'}:{}),...(exactTracks?{fromCellBlock:true}:{})},target);
    }
    guard.consume();closeEditorDialog(dialog);actions.changed();
  }catch(error){status.textContent=editorFeedbackText(error);}};
  dialog.addEventListener('close',()=>{if(dialog.open)return;guard.close();target=undefined;exactTracks=undefined;nestedOptions=[];});

  guard.bindCancel(cancel, () => closeEditorDialog(dialog));
  bindModalNavigation(form, dialog);
  return {show(next:typeof mode,tracks?:typeof exactTracks){if(actions.blocked()||dialog.open)return;const p=editor.selection.focus;
    if(p.kind!=='cell')throw Error('표의 셀을 선택하세요.');
    const child = nested(p);
    nestedOptions = child && next !== 'cell-split' && !tracks
      ? editor.nestedTrackDraftOptions(next === 'table-add' ? 'add' : 'delete') : [];
    if (child && !nestedOptions.length) throw Error(next !== 'cell-split'
      ? '중첩 표에서 줄이나 칸을 편집할 기준 셀 하나를 선택하세요.'
      : '일반 표의 셀을 선택하세요.');
    const split = next === "cell-split" ? editor.tableSplitDraftTarget().merged : undefined;
    const merged = !child && next !== "cell-split" && !tracks && editor.tableTrackDraftProfile(next === "table-add") === "merged";
    target=editor.capture();mode=next;title.textContent=next==='cell-split'?'셀 나누기':next==='table-add'?'줄/칸 추가하기':'줄/칸 지우기';dialog.setAttribute('aria-label',title.textContent);
    count.max = merged ? "1" : "16";
    status.textContent = next === "table-delete" ? "지정한 줄이나 칸을 내용과 함께 지웁니다."
      : merged ? "선택한 셀을 기준으로 줄이나 칸 하나를 추가합니다."
      : split ? "기존 셀의 경계를 보존할 수 있는 줄·칸 수로 나눕니다."
      : "선택한 첫 셀을 기준으로 적용합니다.";
    exactTracks=tracks;
    keep.hidden=description.hidden=!tracks;
    if(tracks) {
      title.textContent='셀 지우기';
      dialog.setAttribute('aria-label',title.textContent);
      dialog.setAttribute('aria-describedby',description.id);
      footer.replaceChildren(keep,ok,cancel);
    } else {
      dialog.removeAttribute('aria-describedby');
      footer.replaceChildren(cancel,ok);
    }
    axis.replaceChildren(...(tracks?
      [...(tracks.row?[new Option('선택한 '+tracks.row+'줄','row')]:[]),...(tracks.col?[new Option('선택한 '+tracks.col+'칸','col')]:[])]
      :child ? nestedOptions.map(({axis}) => new Option(axis==='row'?'줄':'칸',axis))
      :[new Option('줄','row'),new Option('칸','col')]));
    if(tracks)status.textContent='';
    ok.textContent=next==='table-delete'?'지우기':next==='table-add'?'추가':'나누기';
    ok.classList.toggle('popup-destructive', next==='table-delete');
    count.value='1';rows.value=String(split?.rows??1);cols.value=String(split?.cols??2);after.value='true';equal.checked=true;
    fields.replaceChildren(...(next==='cell-split'?[label('줄 수',rows),label('칸 수',cols),label('줄 높이를 같게',equal)]:[label('줄/칸',axis),...(!tracks&&(!child||next==='table-add')?[label('개수',count)]:[]),...(next==='table-add'?[label('위치',after)]:[])]));
    doc.querySelectorAll('#main-menu details[open]').forEach(d=>d.removeAttribute('open'));guard.open();showDocumentEditingDialog(dialog);
    (tracks?keep:next==='cell-split'?rows:axis).focus();},dispose(){guard.close();dialog.remove();}};
}
