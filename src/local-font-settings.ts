import { closeEditorDialog, showUtilityDialog, wrapDialogTab } from "./editor-popup-focus.js";
import {cancelLocalFontScan,localFontNames,localFontState,redetectLocalFonts,clearLocalFontNames} from './local-font-access.js';
import { fontRecoveryAction } from './font-recovery-action.js';
import {localFontLookupNames,configuredFontFamilies,requestedFontFamilies,requestedFontDescriptions,allFontSupply,localFontCoreStatus,fontRecoveryDetails} from './font-provider.js';
import type {Interaction} from './interaction.js';
import {externalCopySetting} from './external-copy-images.js';

export function mountLocalFontSettings(doc:Document,editor:Interaction,actions:{busy:()=>boolean}){
  const launchers=[...doc.querySelectorAll<HTMLButtonElement>('[data-local-font-settings]')];if(!launchers.length)return;
  for(const launch of launchers){launch.disabled=false;launch.setAttribute('aria-disabled','false');launch.title='클립보드 복사와 로컬 글꼴 설정';launch.setAttribute('aria-description',launch.title);}
  const dialog=doc.createElement('dialog');dialog.id='local-font-settings';dialog.className='manager-dialog';dialog.setAttribute('aria-label','환경 설정');
  const body=doc.createElement('div'),title=doc.createElement('h2'),heading=doc.createElement('h3'),note=doc.createElement('p'),status=doc.createElement('p'),list=doc.createElement('ul'),footer=doc.createElement('div');
  title.textContent='환경 설정';heading.textContent='로컬 글꼴';note.textContent='이 기기에 설치된 글꼴을 확인합니다. 글꼴 파일은 서버로 보내지 않습니다.';note.className='manager-note';status.setAttribute('role','status');list.setAttribute('aria-label','감지한 설치 글꼴');list.style.cssText='max-height:240px;overflow:auto';footer.className='manager-footer';
  const button=(id:string,label:string)=>{const b=doc.createElement('button');b.id=id;b.type='button';b.textContent=label;footer.append(b);return b;};
  const detect=button('local-font-redetect','다시 확인'),cancel=button('local-font-cancel','확인 취소'),clear=button('local-font-clear','목록 초기화'),close=button('local-font-close','닫기');
  dialog.addEventListener('keydown',event=>wrapDialogTab(event,dialog));
  const pageSize=100,nav=doc.createElement('div'),count=doc.createElement('span');
  const previous=button('local-font-previous','이전 목록'),next=button('local-font-next','다음 목록');
  nav.append(previous,count,next);
  let offset=0;
  const sync=()=>{
    if(!dialog.open)return;
    const state=localFontState(),names=localFontNames();
    detect.disabled=clear.disabled=state.busy;
    cancel.hidden=!state.busy;
    status.textContent=state.busy?'글꼴 감지 중…':state.message;
    if(offset>=names.length)offset=0;
    nav.hidden=names.length<=pageSize;
    previous.disabled=!offset;
    next.disabled=names.length<=offset+pageSize;
    count.textContent=` ${offset+1}–${Math.min(names.length,offset+pageSize)} / ${names.length} `;
    list.replaceChildren(...names.slice(offset,offset+pageSize).map(name=>{
      const item=doc.createElement('li');item.textContent=name;return item;
    }));
    list.scrollTop=0;
    refreshDiagnostics();
  };
  previous.onclick=()=>{offset-=pageSize;sync();};
  next.onclick=()=>{offset+=pageSize;sync();};
  detect.onclick=()=>{
    const requested=requestedFontFamilies(editor.adapter);
    const candidates=[...configuredFontFamilies,'HY헤드라인M',...requested];
    offset=0;
    void redetectLocalFonts(candidates,localFontLookupNames(requested));
  };
  cancel.onclick=()=>cancelLocalFontScan();
  clear.onclick=clearLocalFontNames;
  close.onclick=()=>{cancelLocalFontScan();closeEditorDialog(dialog);};
  dialog.addEventListener('cancel',cancelLocalFontScan);
  dialog.addEventListener('close',()=>{if(!dialog.open)cancelLocalFontScan();});
  doc.defaultView?.addEventListener('pagehide',cancelLocalFontScan);
  doc.addEventListener('rhwp:local-font-scan',sync);
  const diagnostics=doc.createElement('details'),summary=doc.createElement('summary'),data=doc.createElement('pre');summary.textContent='글꼴 진단';data.style.cssText='white-space:pre-wrap;max-height:240px;overflow:auto';diagnostics.append(summary,data);
  diagnostics.dataset.fontDiagnostics='';
  const problems=doc.createElement('p');
  problems.className='manager-note';
  const recoveryStatus=doc.createElement('output');
  recoveryStatus.setAttribute('aria-live','polite');
  const recovery=fontRecoveryAction(doc,{
    blocked:()=>localFontState().busy||actions.busy(),
    announce:message=>{
      recoveryStatus.textContent=message;
      if(dialog.open && (doc.activeElement===recovery.button || doc.activeElement===doc.body))close.focus();
    },
  });
  const refreshDiagnostics=()=>{
    if(!dialog.open)return;
    recovery.sync();
    const failed=fontRecoveryDetails();
    problems.hidden=!failed.length;
    problems.textContent=failed.length
      ? '불러오지 못한 글꼴  '+failed.slice(0,2).join(' / ')+(failed.length>2?' 외 '+(failed.length-2)+'건':'')
      : '';
    if(diagnostics.open)data.textContent=JSON.stringify({failed,requested:requestedFontDescriptions(editor.adapter),supply:allFontSupply(),registeredCSS:[...doc.fonts].map(f=>({family:f.family,weight:f.weight,style:f.style,status:f.status})),localCoreOffset:offset,localCore:localFontNames().slice(offset,offset+pageSize).map(family=>({family,status:localFontCoreStatus(family,editor.adapter.doc)})),actualFaceAndGlyphCoverage:'별도 관측 필요'},null,2);};
  diagnostics.ontoggle=refreshDiagnostics;
  doc.addEventListener('rhwp:fonts-updated',refreshDiagnostics);
  doc.addEventListener('rhwp:local-fonts-updated',refreshDiagnostics);
  const guides=fontGuides(doc);
  const copy = externalCopySetting(doc);
  body.append(title,copy.section,heading,note,status,list,nav,problems,recovery.button,recoveryStatus,diagnostics,guides,footer);dialog.append(body);doc.body.append(dialog);
  for(const launch of launchers)launch.onclick=()=>{if(actions.busy()||doc.querySelector('dialog[open]'))return;doc.querySelectorAll('#main-menu details[open]').forEach(d=>d.removeAttribute('open'));copy.refresh();recoveryStatus.textContent='';showUtilityDialog(dialog, launch);sync();detect.focus();};
}

// Local and hosted builds have the same editor. Never advertise a test server
// resource as a bundled font, nor contact one during startup or editing.
function fontGuides(doc:Document){
  const details=doc.createElement('details');
  const summary=doc.createElement('summary');
  summary.textContent='글꼴 출처와 이용 조건';
  const bundled=doc.createElement('p');
  bundled.className='manager-note';
  const link=(label:string,url:string)=>{
    const a=doc.createElement('a');
    a.href=new URL(url,import.meta.url).href;
    a.textContent=label;
    a.target='_blank';
    a.rel='noopener';
    return a;
  };
  bundled.append(link('함초롬','../public/fonts/HCR-NOTICE.md'),' · ',
    link('Noto 한글','../public/fonts/OFL.txt'),' · ',
    link('Noto 기호','../public/fonts/NotoSansSymbols2-OFL.txt'));
  details.append(summary,bundled);

  return details;
}
