import { closeEditorDialog, showUtilityDialog } from "./editor-popup-focus.js";
import { browserReplacementPolicy, wordWebShortcutsURL, wordWebTableURL } from "./browser-shortcut-scope.js";
import { shortcutResultReason } from "./shortcut-result-reasons.js";
import { editorShortcutList, shortcutByReference, withCurrentShortcut } from "./editor-shortcut-list.js";
import type { MenuPreference } from './menu-settings.js';
import type { ShortcutResultRow } from './shortcut-reference-data.js';

// The comparison sources load on demand; the editor shortcut list is available immediately.
export function mountShortcutResults(doc:Document, options:{blocked:()=>boolean;preferences:()=>MenuPreference[]}) {
  const anchor=doc.getElementById('tools-shortcut-settings');
  if(!anchor)return;
  const element=<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string)=>{
    const node=doc.createElement(tag);if(text!==undefined)node.textContent=text;return node;
  };
  const launch=element('button','단축키 비교…');launch.type='button';launch.id='shortcut-results-open';launch.setAttribute('role','menuitem');anchor.after(launch);
  const dialog=element('dialog');dialog.id='shortcut-results';dialog.className='manager-dialog';dialog.setAttribute('aria-labelledby','shortcut-results-title');
  const title=element('h2','단축키 비교');title.id='shortcut-results-title';
  const intro=element('div');intro.className='shortcut-result-intro';
  const guide=element('details');const guideTitle=element('summary','표 읽는 법과 출처');
  const introText=element('p','한·영 자판에서 같은 키를 사용합니다. 표의 한 글자 단축키는 셀 블록이나 표 전체를 선택한 뒤 사용하세요.');
  const note=element('p','Ctrl+K,N은 Ctrl+K를 누르고 뗀 뒤 N, Ctrl+K+N은 Ctrl을 누른 채 이어서 N을 누르는 방식입니다. /는 가능한 입력 방법을 구분합니다. 한/글 비교 범위에서는 원래 키와 온편집 연결키를 함께 볼 수 있습니다. 상태는 온편집의 키 연결 여부를 나타냅니다.');
  const source=element('a','한/글 2022 공식 단축키 일람');source.href='https://help.hancom.com/hoffice120/ko-KR/Hwp/view/toolbar/shortcut(table).htm';source.target='_blank';source.rel='noopener noreferrer';guide.append(guideTitle,note,source);const webSource=element('a','한컴 웹 공식 단축키');webSource.href='https://webhwp.hancomdocs.com/cloud-hwp/help/Hwp/ko_kr/shortcut/shortcut.htm';webSource.target='_blank';webSource.rel='noopener noreferrer';guide.append(webSource,element('p','한컴 웹 목록은 공식 도움말 본문을 기준으로 합니다. 자판 동작은 Linux Chrome에서 확인했습니다. Windows·macOS 실제 키 전달은 환경에 따라 다릅니다. ⌃ Control · ⌥ Option(Alt) · ⌘ Command · ⇧ Shift.'));intro.append(introText,guide);
  const controls=element('div');controls.className='shortcut-result-controls';
  const query=element('input');query.type='search';query.setAttribute('aria-label','기능·키·사유 검색');query.placeholder='기능, 단축키, 사유 검색';
  const select=(label:string,items:[string,string][])=>{const s=element('select');s.setAttribute('aria-label',label);for(const[value,text]of items){const o=element('option',text);o.value=value;s.append(o);}return s;};
  const scope=select('단축키 목록 범위',[['current',`온편집 주요 단축키 (${editorShortcutList.length})`],['web','한컴 웹 단축키 (187)'],['official','한/글 2022 단축키 (330)'],['supplement','목록 밖 제외·설정 (69)'],['all','전체 대조 자료']]);
  const group=select('단축키 메뉴 분류',[['','모든 메뉴']]);
  const referenceStates=['구현','일부 지원','미구현','사용 중지','수동제외','명시제외','브라우저 제한','미검증'];
  const currentStates=['사용','브라우저 제한','사용 중지'];
  const filter=select('단축키 결과 상태',[['전체','전체']]);
  const reset=element('button','필터 초기화');reset.type='button';
  const labelOf=(value:string)=>value.replaceAll("수동제외","수동 제외").replaceAll("명시제외","명시 제외").replaceAll("끝줄로","끝 줄로");
  const count=element('output');count.setAttribute('aria-live','polite');controls.append(query,scope,group,filter,reset,count);
  const totals=element('p');totals.className='shortcut-result-totals';
  const alternatives=element('details'),alternativesTitle=element('summary','브라우저 제한 · 웹용 Word 대체키 기준'),alternativesNote=element('p',browserReplacementPolicy),alternativesList=element('dl');alternatives.className='shortcut-alternatives';alternativesList.tabIndex=0;alternativesList.setAttribute('role','region');alternativesList.setAttribute('aria-label','브라우저 충돌키와 대체 여부');alternatives.append(alternativesTitle,alternativesNote,alternativesList);
  for(const [label,href]of [['Microsoft 공식 웹용 Word 단축키',wordWebShortcutsURL],['Microsoft 공식 표 삽입 안내 · Web 절',wordWebTableURL]]){const link=element('a',label);link.href=href;link.target='_blank';link.rel='noopener noreferrer';alternatives.append(link);}
  const viewport=element('div');viewport.className='shortcut-result-scroll';viewport.tabIndex=0;viewport.setAttribute('role','region');viewport.setAttribute('aria-label','한/글 단축키 결과표');
  const table=element('table');const caption=element('caption','한/글 공식 순서 · 문맥별 원키와 Edit 연결 상태');
  const cols=element('colgroup'), head=element('thead');
  const setColumns=(current:boolean)=>{
    const labels=current?['기능','온편집 단축키','사용 조건·제한','상태']:
      ['기능','한컴 Windows 원키','온편집 Windows','한컴 macOS 원키','온편집 macOS','상태 · Windows / macOS','사용 조건·제한','상세'];
    const widths=current?['function','edit','reason','state']:['function','native','edit','native','edit','state','reason','detail'];
    cols.replaceChildren(...widths.map(name=>{const col=element('col');col.className='shortcut-col-'+name;return col;}));
    const row=element('tr');
    for(const label of labels){const th=element('th',label);th.scope='col';row.append(th);}
    head.replaceChildren(row);
    table.classList.toggle('current-shortcuts',current);
    caption.textContent=current?'온편집 단축키와 사용 조건':'한/글 공식 순서 · 문맥별 원키와 온편집 연결 상태';
  };
  const body=element('tbody');table.append(caption,cols,head,body);viewport.append(table);
  const close=element('button','닫기');close.type='button';const footer=element('div');footer.className='manager-footer';footer.append(close);
  dialog.append(title,intro,controls,totals,alternatives,viewport,footer);doc.body.append(dialog);
  let entries:readonly ShortcutResultRow[]|undefined,preferences:MenuPreference[]=[];
  const official=(r:ShortcutResultRow)=>/^HK\d{3}$/.test(r.id);
  const web=(r:ShortcutResultRow)=>/^W\d{3}$/.test(r.id);
  const sourceRows=()=>entries?.filter(r=>scope.value==='all'||
    (scope.value==='web'?web(r):scope.value==='official'?official(r):!official(r)&&!web(r)))??[];
  const normalize=(value:string)=>value.normalize('NFKC').toLowerCase().replace(/\s*([+,/])\s*/g,'$1');
  const matches=(...fields:(string|undefined)[])=>{
    const text=normalize(fields.join(' '));
    return normalize(query.value.trim()).split(/\s+/).every(term=>text.includes(term));
  };
  const option=(value:string)=>{const node=element('option',labelOf(value));node.value=value;return node;};
  const setFilters=(preserveSelection=false)=>{
    const current=scope.value==='current';
    const previousGroup=group.value, previousFilter=filter.value;
    const rows=current?editorShortcutList:sourceRows();
    group.replaceChildren(element('option','모든 메뉴'),...Array.from(new Set(rows.map(r=>r.group)),option));
    group.options[0].value='';
    filter.replaceChildren(...['전체',...(current?currentStates:referenceStates)].map(option));
    if(preserveSelection){
      if([...group.options].some(option=>option.value===previousGroup))group.value=previousGroup;
      if([...filter.options].some(option=>option.value===previousFilter))filter.value=previousFilter;
    }
    setColumns(current);
    totals.hidden=current;
    alternatives.hidden=current;
  };
  const badge=(state:string,label=state)=>{
    const node=element('span',labelOf(label));node.className='shortcut-result-badge';node.dataset.state=state;return node;
  };
  const sectionRow=(section:string,columns:number)=>{
    const tr=element('tr');tr.className='shortcut-result-section';
    const th=element('th',section);th.colSpan=columns;tr.append(th);return tr;
  };
  const updateRows=(fragment:DocumentFragment,length:number,total:number,columns:number)=>{
    if(!length){const row=element('tr'),td=element('td','검색 조건에 맞는 항목이 없습니다.');td.colSpan=columns;row.append(td);fragment.append(row);}
    body.replaceChildren(fragment);viewport.scrollTop=0;count.textContent=`${length} / ${total}개`;
  };
  const renderCurrent=()=>{
    const selected=editorShortcutList.filter(item=>(!group.value||item.group===group.value)&&
      (filter.value==='전체'||filter.value===(item.state??'사용'))&&
      matches(item.name,item.group,item.keys,item.macKeys,item.context,item.note,item.state));
    const fragment=doc.createDocumentFragment();
    let section='';
    for(const item of selected){
      if(item.group!==section){section=item.group;fragment.append(sectionRow(section,4));}
      const row=element('tr');row.dataset.shortcutResult=item.id;
      const key=element('td');key.className='shortcut-result-key';
      key.append(element('span',item.keys));
      if(item.macKeys&&item.macKeys!==item.keys)key.append(element('small','macOS '+item.macKeys));
      const context=element('td',item.context);
      if(item.note)context.append(element('small',item.note));
      const status=element('td');status.append(badge(item.state??'사용'));
      row.append(element('td',labelOf(item.name)),key,context,status);fragment.append(row);
      for (const td of row.cells) td.dataset.label=head.rows[0].cells[td.cellIndex].textContent!;
    }
    updateRows(fragment,selected.length,editorShortcutList.length,4);
  };
  function render(){
    if(scope.value==='current'){renderCurrent();return;}
    if(!entries){body.replaceChildren();count.textContent='비교 자료 읽는 중…';return;}
    const base=sourceRows();
    const selected=base.filter(r=>(!group.value||r.group===group.value)&&
      (filter.value==='전체'||r.status===filter.value||r.macStatus===filter.value)&&
      matches(r.id,r.function,labelOf(r.function),r.native,r.edit,r.macNative,r.macEdit,r.reason,r.scopeId,r.context,r.group,r.menu,r.proposal,
        r.status==='미구현'?shortcutResultReason(r.id):undefined));
    const fragment=doc.createDocumentFragment();let section='';
    for(const r of selected){
      const current=r.group+' · '+r.context;
      if(current!==section){fragment.append(sectionRow(current,8));section=current;}
      const tr=element('tr');tr.dataset.shortcutResult=r.id;tr.dataset.shortcutState=r.status;
      const pref=r.commandId?preferences.find(p=>p.id===r.commandId):undefined;
      const extra=pref?.shortcut?` · 사용자 추가 ${pref.shortcut.replace('Control','Ctrl').replace('Digit','')}`:'';
      const name=element('td');name.append(element('span',labelOf(r.function)),element('small',r.id));
      const native=element('td',official(r)||web(r)?r.native:'—');native.className='shortcut-result-key';
      const edit=element('td',r.edit+extra);edit.className='shortcut-result-key';
      const macNative=element('td',r.macNative??'—'),macEdit=element('td',r.macEdit??'한컴 웹 목록에서 확인');macNative.className=macEdit.className='shortcut-result-key';
      const state=element('td');state.append(badge(r.status,r.status+(r.macStatus?' / '+r.macStatus:'')));
      const reason=element('td',shortcutByReference.has(r.id)?r.reason:
        web(r)?(r.status==='구현'&&r.macStatus==='구현'?'—':r.reason):r.status==='미구현'?shortcutResultReason(r.id):'—');reason.className='shortcut-result-reason';
      const more=element('td');const toggle=element('button','상세');toggle.type='button';toggle.setAttribute('aria-label',`${r.id} ${r.function} 상세`);toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-controls','shortcut-detail-'+r.id);more.append(toggle);
      const detail=element('tr');detail.id='shortcut-detail-'+r.id;detail.className='shortcut-result-detail';detail.hidden=true;
      const cell=element('td');cell.colSpan=8;const dl=element('dl');
      for(const[label,value]of(r.status==='미구현'?[['사용 문맥',r.context],['한/글 메뉴',r.menu],['Edit 연결',r.edit+extra]]:[['사용 문맥',r.context],['한/글 메뉴',r.menu],['Edit 연결',r.edit+extra],['사유 · 가능한 조작',r.reason],['대체안',r.proposal]])){dl.append(element('dt',label),element('dd',value));}cell.append(dl);detail.append(cell);
      toggle.onclick=()=>{detail.hidden=!detail.hidden;toggle.setAttribute('aria-expanded',String(!detail.hidden));toggle.textContent=detail.hidden?'상세':'접기';};
      tr.append(name,native,edit,macNative,macEdit,state,reason,more);fragment.append(tr,detail);
      for (const td of tr.cells) td.dataset.label=head.rows[0].cells[td.cellIndex].textContent!;
    }
    updateRows(fragment,selected.length,base.length,8);
    totals.textContent='검색 결과 · Windows 기준  '+referenceStates.map(state=>`${labelOf(state)} ${selected.filter(r=>r.status===state).length}`).join('  /  ');
  }
  reset.onclick=()=>{
    query.value=""; group.value=""; filter.value="전체"; render(); query.focus();
  };
  query.oninput=render;filter.onchange=render;group.onchange=render;
  scope.onchange=()=>{setFilters();render();};
  launch.onclick=async()=>{
    if(options.blocked()||dialog.open)return;
    doc.querySelectorAll('#main-menu details[open]').forEach(n=>n.removeAttribute('open'));
    preferences=options.preferences();
    showUtilityDialog(dialog,launch);
    query.focus();
    render();
    if(entries)return;
    try{
      const [{shortcutReference},{hancomWebShortcutReference}]=await Promise.all([
        import('./shortcut-reference-data.js'),import('./hancom-web-shortcut-reference.js'),
      ]);
      entries=[...shortcutReference,...hancomWebShortcutReference].map(withCurrentShortcut);
      for (const opt of scope.options) {
        const total=opt.value==='current'?editorShortcutList.length:entries.filter(r=>opt.value==='all'||
          (opt.value==='web'?web(r):opt.value==='official'?official(r):!official(r)&&!web(r))).length;
        opt.text=opt.text.replace(/\s*\(\d+\)$/, '')+` (${total})`;
      }
      alternativesList.replaceChildren(...entries.filter(r=>r.status==='브라우저 제한'||['HK031','HK262','HK268'].includes(r.id))
        .flatMap(r=>[element('dt',`${r.function} (${r.native})`),element('dd',r.proposal)]));
      if(scope.value!=='current'){setFilters(true);if(dialog.open)render();}
    }catch{
      if(scope.value!=='current')count.textContent='비교 자료를 읽지 못했습니다. 닫고 다시 여세요.';
    }
  };
  setFilters();
  close.onclick=()=>closeEditorDialog(dialog);
  dialog.addEventListener('keydown',e=>{
    e.stopPropagation();if(e.isComposing||e.keyCode===229)return;
    if(e.key==='Tab'){
      const all=Array.from(dialog.querySelectorAll<HTMLElement>('input,select,button,a[href],summary,[tabindex="0"]')).filter(n=>n.getClientRects().length>0&&!n.matches(':disabled'));
      const at=all.indexOf(doc.activeElement as HTMLElement);
      if(e.shiftKey&&at<=0||!e.shiftKey&&at===all.length-1){e.preventDefault();all[e.shiftKey?all.length-1:0]?.focus();}
    }
  });
}
