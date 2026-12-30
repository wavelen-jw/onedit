import { editorFeedbackText } from "./editor-feedback-text.js";
import { bindModalNavigation, closeEditorDialog, showDocumentEditingDialog } from "./editor-popup-focus.js";
import type {Interaction} from './interaction.js';
import { planTableDraft, sameTableTarget, type SelectedTracks, type TableDraft } from "./table-command-access.js";
import { formatInputGuard } from "./integration/a-format-input-guard.js";
export function mountTableKeyDraft(doc:Document,editor:Interaction,actions:{blocked:()=>boolean;inFlight:()=>boolean;changed:()=>void;error:(e:unknown)=>void}) {
  const dialog=doc.createElement('dialog');dialog.id='table-key-draft';dialog.className='manager-dialog';
  const form=doc.createElement('form'),title=doc.createElement('h2'),fields=doc.createElement('div'),status=doc.createElement('p');status.setAttribute('role','status');
  const axis=doc.createElement('select');axis.name='axis';axis.add(new Option('줄','row'));axis.add(new Option('칸','col'));
  let after = true;
  const number=(name:string,initial:string)=>{const n=doc.createElement('input');n.type='number';n.name=name;n.min='1';n.max='16';n.step='1';n.value=initial;return n;};
  const count=number('count','1'),rows=number('rows','2'),cols=number('cols','1'),equal=doc.createElement('input');equal.type='checkbox';equal.name='equal';
  for (const [field, shortcut] of [[rows, 'Alt+A'], [cols, 'Alt+B'], [equal, 'Alt+H']] as const) {
    field.setAttribute('aria-keyshortcuts', shortcut);
    field.title = shortcut;
  }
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
  let target:ReturnType<Interaction['capture']>|undefined,mode:TableDraft='table-add',exactTracks:SelectedTracks|undefined;
  let lastSplitRows = '2';
  let lastDeletionAxis: string | undefined;
  let lastInsertion: {axis: string; after: boolean; count: string} | undefined;
  form.onsubmit=e=>{e.preventDefault();try{
    if(!guard.ready())return;
    if(actions.inFlight())throw Error('입력·저장·클립보드 작업을 마친 뒤 설정하세요.');
    if(!target||!sameTableTarget(target,editor.capture()))throw Error('문서·선택이 변경되었습니다. 취소 후 다시 여세요.');
    const {nestedOptions, deleteCounts} = planTableDraft(editor, mode, undefined, exactTracks);
    if (deleteCounts && deleteCounts[axis.value === "row" ? "row" : "col"] !== Number(count.value))
      throw Error("기준 셀이 차지하는 줄이나 칸을 다시 확인하세요.");
    if(mode==='cell-split')editor.execute({type:'table-split',rows:Number(rows.value),cols:Number(cols.value),equalHeight:equal.checked},target);
    else if (nestedOptions.length) {
      const choice = nestedOptions.find(({axis: value}) => value === axis.value);
      if (!choice) throw Error('편집할 줄이나 칸을 선택하세요.');
      const settings = mode === 'table-add' ? {count: Number(count.value), after} : {};
      editor.execute({...choice.command, ...settings}, target);
    } else {
      const which=axis.value==='row'?'row':'col';
      const selected=exactTracks?.[which];
      if (exactTracks && !selected)
        throw Error('선택한 줄/칸을 확인할 수 없습니다. 취소 후 다시 선택하세요.');
      if(exactTracks&&e.submitter===keep)editor.execute({type:'clear-cells'},target);
      else editor.execute({type:'table-edit',operation:which==='row'?(mode==='table-add'?'row-add':'row-delete'):(mode==='table-add'?'col-add':'col-delete'),count:selected??Number(count.value),...(mode==='table-add'?{after}:{}),...(exactTracks?{fromCellBlock:true}:{})},target);
    }
    if (mode === 'cell-split' && Number(rows.value) > 1) lastSplitRows = rows.value;
    if (mode === 'table-delete' && !exactTracks) lastDeletionAxis = axis.value;
    if (mode === 'table-add') lastInsertion = {axis: axis.value, after, count: count.value};
    guard.consume();closeEditorDialog(dialog);actions.changed();
  }catch(error){status.textContent=editorFeedbackText(error);}};
  dialog.addEventListener('close',()=>{if(dialog.open)return;guard.close();target=undefined;exactTracks=undefined;});

  guard.bindCancel(cancel, () => closeEditorDialog(dialog));
  bindModalNavigation(form, dialog);
  return {show(next:typeof mode,tracks?:typeof exactTracks){if(actions.blocked()||dialog.open)return;
    const { focus:p, child, merged, nestedOptions, deleteCounts } = planTableDraft(editor, next, undefined, tracks);
    target=editor.capture();mode=next;title.textContent=next==='cell-split'?'셀 나누기':next==='table-add'?'줄/칸 추가하기':'줄/칸 지우기';dialog.setAttribute('aria-label',title.textContent);
    count.readOnly = !!deleteCounts;
    status.textContent = deleteCounts ? "기준 셀이 차지하는 줄이나 칸을 지웁니다."
      : next === "table-delete" ? "지정한 줄이나 칸을 내용과 함께 지웁니다."
      : merged ? "선택한 셀을 기준으로 지정한 수만큼 추가합니다."
      : next === "cell-split" ? "선택한 각 셀을 지정한 줄·칸 수로 나눕니다."
      : "선택한 첫 셀을 기준으로 적용합니다.";
    const block=!tracks && next!=="cell-split" && editor.hasMultipleSelectedCells();
    if(block)status.textContent=next==="table-add"?"선택 영역의 바깥쪽에 추가합니다.":"선택 영역이 걸친 줄 또는 칸 전체와 그 내용을 지웁니다.";
    exactTracks=tracks;
    keep.hidden=description.hidden=!tracks;
    // Match the native cell-delete prompt. These buttons are also reused by
    // other table dialogs, where the same letters have different meanings.
    for (const [button, key] of [[keep, 'y'], [ok, 'n'], [cancel, 'c']] as const) {
      if (tracks) {
        button.title = 'Alt+' + key.toUpperCase();
        button.setAttribute('aria-keyshortcuts', button.title);
      } else {
        button.removeAttribute('aria-keyshortcuts');
        button.removeAttribute('title');
      }
    }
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
    if (block && deleteCounts) {
      const grid=editor.adapter.cells(p);
      for(const option of axis.options){
        const key=option.value==="row"?"row":"col";
        option.disabled=deleteCounts[key]>16 || deleteCounts[key]>=new Set(grid.map(c=>c[key])).size;
      }
      const valid=[...axis.options].find(o=>!o.disabled);
      if(!valid)throw Error("표에 한 줄과 한 칸 이상 남도록 16개 이하의 줄 또는 칸을 선택하세요.");
      axis.value=valid.value;
    }
    if (next === 'table-delete' && !tracks && lastDeletionAxis &&
        [...axis.options].some(option => !option.disabled && option.value === lastDeletionAxis)) {
      axis.value = lastDeletionAxis;
    }
    if(tracks)status.textContent='';
    ok.textContent=next==='table-delete'?'지우기':next==='table-add'?'추가':'나누기';
    ok.classList.toggle('popup-destructive', next==='table-delete');
    const setCount = () => { count.value = String(deleteCounts?.[axis.value === "row" ? "row" : "col"] ?? 1); };
    axis.onchange = deleteCounts ? setCount : null;
    setCount();
    rows.value=lastSplitRows;
    cols.value='1';
    equal.checked=false;
    after = true;
    const previous = lastInsertion;
    if (next === 'table-add' && previous &&
        [...axis.options].some(option => option.value === previous.axis)) {
      axis.value = previous.axis;
      after = previous.after;
      count.value = previous.count;
    }
    fields.replaceChildren();
    let firstControl: HTMLElement = rows;
    fields.classList.toggle('split-fields', next === 'cell-split');
    fields.classList.toggle('track-delete-fields', next !== 'cell-split');
    if (next === 'cell-split') fields.append(label('줄 수',rows),label('칸 수',cols),label('줄 높이를 같게',equal));
    if (!tracks) {
      ok.setAttribute('aria-keyshortcuts','Alt+D');
      ok.title = 'Alt+D';
    }
    if (next === 'table-add') {
      const directions = doc.createElement('fieldset');
      const legend = doc.createElement('legend');
      directions.className = 'track-insert-directions';
      legend.textContent = '추가 위치';
      directions.append(legend);
      for (const [value, trailing, caption, key] of [
        ['row',false,'위쪽에 줄','T'], ['row',true,'아래쪽에 줄','B'],
        ['col',false,'왼쪽에 칸','L'], ['col',true,'오른쪽에 칸','R'],
      ] as const) {
        if (![...axis.options].some(option => option.value === value)) continue;
        const radio = doc.createElement('input');
        radio.type = 'radio';
        radio.name = 'insert-direction';
        radio.checked = axis.value === value && after === trailing;
        radio.setAttribute('aria-keyshortcuts','Alt+' + key);
        if (radio.checked) firstControl = radio;
        radio.onchange = () => { axis.value = value; after = trailing; };
        const choice = doc.createElement('label');
        choice.title = 'Alt+' + key;
        choice.append(radio, caption);
        directions.append(choice);
      }
      count.setAttribute('aria-keyshortcuts','Alt+C');
      count.title = 'Alt+C';
      fields.append(directions, label('추가할 개수',count));
    }
    if (next === 'table-delete') {
      const directions = doc.createElement('fieldset');
      const grid = editor.adapter.cells(p);
      const selected = editor.selection.kind === 'cells'
        ? editor.cells() : grid.filter(cell => cell.cellIdx === p.cell);
      // A complete track block starts at its first track. Other edits use the
      // first selected cell, just as the structural edit command does.
      const origin = tracks || block ? selected : selected.slice(0, 1);
      const preview = doc.createElement('figure');
      preview.className = 'delete-track-preview';
      const drawing = doc.createElement('canvas');
      drawing.setAttribute('aria-hidden', 'true');
      const range = doc.createElement('figcaption');
      range.setAttribute('aria-live', 'polite');
      preview.append(drawing, range);
      const paint = () => {
        const horizontal = axis.value === 'row';
        const start = origin.reduce((n,c) => Math.min(n, horizontal ? c.row : c.col), Infinity);
        const length = Number(tracks?.[horizontal ? 'row' : 'col'] ?? count.value);
        const end = start + length;
        const unit = horizontal ? '줄' : '칸';
        range.textContent = (length === 1 ? String(start + 1) : (start + 1) + '–' + end) + '번째 ' + unit + ' 삭제';
        const rows = grid.reduce((n,c) => Math.max(n,c.row+c.rowSpan),0);
        const cols = grid.reduce((n,c) => Math.max(n,c.col+c.colSpan),0);
        const w = 240, h = 72, dpr = doc.defaultView?.devicePixelRatio || 1;
        drawing.width = Math.round(w*dpr); drawing.height = Math.round(h*dpr);
        const ctx = drawing.getContext('2d');
        if (!ctx || !rows || !cols) return;
        ctx.scale(drawing.width/w,drawing.height/h);
        const dx = (w-2)/cols, dy = (h-2)/rows;
        ctx.fillStyle = '#fff'; ctx.fillRect(0,0,w,h);
        const x = horizontal ? 1 : 1 + start * dx;
        const y = horizontal ? 1 + start * dy : 1;
        const width = horizontal ? w - 2 : length * dx;
        const height = horizontal ? length * dy : h - 2;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, width, height);
        ctx.clip();
        ctx.fillStyle = '#ffe5e2';
        ctx.fillRect(x, y, width, height);
        ctx.strokeStyle = '#dd9994';
        ctx.beginPath();
        for (let i = -h; i < w; i += 7) {
          ctx.moveTo(i, h);
          ctx.lineTo(i + h, 0);
        }
        ctx.stroke();
        ctx.restore();
        ctx.strokeStyle = '#778392';
        ctx.beginPath();
        for (const c of grid) ctx.rect(1+c.col*dx,1+c.row*dy,c.colSpan*dx,c.rowSpan*dy);
        ctx.stroke();
        ctx.strokeStyle = '#2459ab';
        ctx.lineWidth = 2;
        for (const c of selected) {
          ctx.strokeRect(1+c.col*dx,1+c.row*dy,c.colSpan*dx,c.rowSpan*dy);
        }

      };
      const legend = doc.createElement('legend');
      legend.textContent = '삭제 대상';
      directions.append(legend);
      for (const option of axis.options) {
        const name = option.value === 'row' ? '가로줄' : '세로칸';
        const caption = tracks ? name + ' ' + tracks[option.value as 'row' | 'col'] + '개' : name;
        if (tracks && axis.options.length === 1) {
          const summary = doc.createElement('strong');
          summary.textContent = caption;
          directions.append(summary);
          continue;
        }
        const radio = doc.createElement('input');
        radio.type = 'radio';
        radio.name = 'delete-axis';
        radio.disabled = option.disabled;
        if (!tracks) radio.setAttribute('aria-keyshortcuts',option.value === 'row' ? 'Alt+R' : 'Alt+C');
        radio.value = option.value;
        radio.checked = option.selected;
        if (radio.checked) firstControl = radio;
        radio.onchange = () => { axis.value = radio.value; setCount(); paint(); };
        const choice = doc.createElement('label');
        choice.append(radio, caption);
        directions.append(choice);
      }
      fields.replaceChildren(directions, preview);
      paint();
      description.textContent = '남김을 선택하면 내용만 비웁니다. 지우기를 선택하면 줄이나 칸도 삭제합니다.';
    }
    doc.querySelectorAll('#main-menu details[open]').forEach(d=>d.removeAttribute('open'));guard.open();showDocumentEditingDialog(dialog);
    (tracks ? keep : firstControl).focus();},dispose(){guard.dispose();dialog.remove();}};
}
