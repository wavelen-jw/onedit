import { sectionParagraphStart } from "./body-paragraph-owners.js";
import type {RhwpAdapter} from './adapter.js';
import type {Interaction} from './interaction.js';
import {type BodyObjectTarget,type Selection} from './model.js';
import {controlPoint} from './object-hit-point.js';
import {editorFeedbackText} from './editor-feedback-text.js';
import {selectedGroup} from './object-ungroup.js';

type Frame=BodyObjectTarget&{x:number;y:number;w:number;h:number;type:string;plane:number;zOrder:number;wrap?:string};
const key=({sec,para,control}:BodyObjectTarget)=>JSON.stringify([sec,para,control]);
const focus=({sec,para}:BodyObjectTarget)=>({kind:'body' as const,sec,para,offset:0});
const supported=new Set(['image','shape','line','group','path','table']);

function frames(a:RhwpAdapter,page:number):Frame[]{
  return (a.readModel('getPageControlLayout',page).controls??[]).flatMap((r)=>{
    if (r.secIdx===undefined || r.paraIdx===undefined || r.controlIdx===undefined ||
        r.plane===undefined || r.zOrder===undefined) return [];
    const item:Frame={sec:r.secIdx,para:r.paraIdx,control:r.controlIdx,page,
      x:r.x,y:r.y,w:r.w,h:r.h,type:r.type,plane:r.plane,zOrder:r.zOrder,wrap:r.wrap};
    return supported.has(item.type)&&r.stableIndex&&JSON.stringify(r.stableIndex)===key(item)&&
      [item.x,item.y,item.w,item.h].every(Number.isFinite)&&Math.max(item.w,item.h)>0?[item]:[];
  });
}
export function objectFrame(a:RhwpAdapter,target:BodyObjectTarget){
  return frames(a,target.page).find(item=>key(item)===key(target));
}
function single(item:Frame):Selection{
  const p=focus(item);
  return item.type==='table'
    ?{kind:'table',focus:{...p,kind:'cell',control:item.control,cell:0,cellPara:0}}
    :{kind:'object',focus:p,control:item.control};
}

function groupingFrames(a:RhwpAdapter,s:Selection){
  if(s.kind!=='objects'||s.members.length<2)throw Error('Shift를 누른 채 그림이나 도형을 둘 이상 선택하세요.');
  const {page,sec}=s.members[0];
  if(s.members.some(t=>t.page!==page||t.sec!==sec))
    throw Error('같은 쪽과 구역에 있는 개체를 선택하세요.');
  const list=frames(a,page),first=s.members.map(target=>list.find(f=>key(f)===key(target)));
  const owners=a.readModel('getControls');
  const groupLists=a.readModel('getCursorModel').lists;
  const start = sectionParagraphStart(a, sec);
  const rows=first.map(item=>{
    if(!item||!['image','shape','line','path'].includes(item.type))throw Error('그림과 일반 도형을 묶을 수 있습니다.');
    a.assertEditable(focus(item));
    const owner=owners.find(c=>c.list===0&&c.para===start+item.para&&c.controlIndex===item.control);
    const properties=a.call(item.type==='image'?'getPictureProperties':'getShapeProperties',sec,item.para,item.control);
    if(!owner||owner.props?.Lock||properties.sizeProtect||properties.treatAsChar||properties.hasCaption||
      groupLists.some((l:any)=>l.sectionIndex===sec&&l.hostListId===0&&l.hostPara===item.para&&l.controlIndex===item.control))
      throw Error('캡션이나 내부 편집 영역이 없는 잠기지 않은 떠 있는 개체를 선택하세요.');
    return item;
  });
  if(!['behindText','inFrontOfText'].includes(rows[0].wrap??'')||rows.some(item=>item.wrap!==rows[0].wrap))
    throw Error('같은 글 앞 또는 글 뒤 배치의 개체를 선택하세요.');
  return rows.sort((a,b)=>a.zOrder-b.zOrder||a.para-b.para||a.control-b.control);
}
export function groupSelectionReason(a:RhwpAdapter,s:Selection){
  try{groupingFrames(a,s);return '';}catch(error){return editorFeedbackText(error);}
}
export function prepareCanvasGroup(a:RhwpAdapter,s:Selection):()=>Selection{
  const rows=groupingFrames(a,s),{sec,page}=rows[0],para=Math.min(...rows.map(r=>r.para));
  const texts=()=>Array.from({length:a.doc.getParagraphCount(sec)},(_,p)=>a.doc.getTextRange(sec,p,0,a.doc.getParagraphLength(sec,p)));
  const before=texts();
  return()=>{
    const r=a.call('groupShapes',JSON.stringify({sectionIdx:sec,pageIndex:page,
      targets:rows.map(({para,control})=>({paraIdx:para,controlIdx:control}))}));
    const item=objectFrame(a,{sec,para,page,control:r.controlIdx});
    if(r.ok!==true||r.paraIdx!==para||item?.type!=='group'||JSON.stringify(texts())!==JSON.stringify(before))
      throw Error('묶음 개체의 위치 또는 본문을 확인할 수 없습니다.');
    const left=Math.min(...rows.map(v=>v.x)),top=Math.min(...rows.map(v=>v.y));
    if(Math.abs(item.x-left)>.25||Math.abs(item.y-top)>.25)
      throw Error('묶기 전과 개체 위치가 달라 적용을 취소했습니다.');
    a.exportChecked();
    return single(item);
  };
}

export function mountObjectGroupSelection(doc:Document, editor:Interaction, actions:{
  busy:()=>boolean; selectionChanged:()=>void; focus:()=>void; run:(type:'object-group'|'object-ungroup')=>void; error:(error:unknown)=>void;
}){
  const pages=doc.getElementById('pages')!,win=doc.defaultView!;
  const popup=doc.createElement('div');popup.className='object-ui1-context';popup.hidden=true;
  popup.setAttribute('role','menu');doc.body.append(popup);
  const button=doc.createElement('button');button.type='button';button.setAttribute('role','menuitem');
  popup.append(button);
  const close=()=>{popup.hidden=true;};
  const hit=(e:MouseEvent)=>{
    const target=e.target instanceof Element?e.target:undefined;
    const paper=target?.closest<HTMLElement>('.page');
    if(!paper||paper.parentNode!==pages||paper.dataset.renderPending!==undefined)return;
    const {x,y}=controlPoint(paper,e.clientX,e.clientY);
    return frames(editor.adapter,Number(paper.dataset.page))
      .filter(f=>x>=f.x-1&&y>=f.y-1&&x<=f.x+f.w+1&&y<=f.y+f.h+1)
      .sort((a,b)=>b.plane-a.plane||b.zOrder-a.zOrder||b.para-a.para||b.control-a.control)[0];
  };
  const choose=(s:Selection)=>{
    editor.finishSelection(s);
    actions.selectionChanged();actions.focus();
  };
  let groupPresence:{doc:RhwpAdapter['doc'];revision:number;exists:boolean}|undefined;
  function hasGroup(){
    const a=editor.adapter;
    if(groupPresence?.doc!==a.doc||groupPresence.revision!==a.revision)
      groupPresence={doc:a.doc,revision:a.revision,exists:a.readModel('getControls')
        .some(c=>c.list===0&&c.ctrlId==='gso'&&c.userDesc==='그리기')};
    return groupPresence.exists;
  }
  const pointer=(e:PointerEvent)=>{
    if(!popup.contains(e.target as Node))close();
    if(e.button!==0||e.altKey||actions.busy())return;
    try{
      const add=e.shiftKey||e.ctrlKey||e.metaKey;
      if(!add&&(!(e.target instanceof Element)||!e.target.closest('.page')||!hasGroup()))return;
      const item=hit(e);if(!item||!add&&item.type!=='group')return;
      e.preventDefault();e.stopImmediatePropagation();
      if(!add){choose(single(item));return;}
      const s=editor.selection,a=editor.adapter;
      let previous:BodyObjectTarget[]=[];
      if(s.kind==='objects')previous=s.members;
      else if((s.kind==='object'&&!s.textbox&&s.focus.kind==='body')||s.kind==='table'){
        const {sec,para}=s.focus,control=s.kind==='table'?s.focus.control:s.control;
        const page=editor.cursorRect().pageIndex;
        const first=objectFrame(a,{sec,para,control,page});
        if(first)previous=[first];
      }
      let members:BodyObjectTarget[];
      if(previous.some(v=>key(v)===key(item)))members=previous.filter(v=>key(v)!==key(item));
      else members=[...previous,item];
      if(members.length<2){
        const left=members[0]&&objectFrame(a,members[0]);
        choose(left?single(left):{kind:'caret',focus:focus(item)});return;
      }
      const ref=members.map(({sec,para,control,page})=>({sec,para,control,page}));
      choose({kind:'objects',focus:focus(ref.at(-1)!),members:ref});
    }catch(error){actions.error(error);}
  };
  const menu=(e:MouseEvent)=>{
    if(actions.busy())return;
    try{
      const s=editor.selection;
      if(s.kind!=='objects'&&!hasGroup())return;
      const item=hit(e);if(!item)return;
      const multi=s.kind==='objects'&&s.members.some(v=>key(v)===key(item));
      if(!multi&&item.type!=='group')return;
      e.preventDefault();e.stopImmediatePropagation();
      if(!multi)choose(single(item));
      button.textContent=multi?'개체 묶기':'개체 풀기';
      let reason=multi?groupSelectionReason(editor.adapter,editor.selection):'';
      if(!multi)try{selectedGroup(editor.adapter,editor.selection);}catch(error){reason=editorFeedbackText(error);}
      button.disabled=!!reason;button.title=reason;
      button.onclick=()=>{close();actions.run(multi?'object-group':'object-ungroup');};
      popup.hidden=false;
      Object.assign(popup.style,{left:Math.min(e.clientX,win.innerWidth-popup.offsetWidth-5)+'px',top:Math.min(e.clientY,win.innerHeight-popup.offsetHeight-5)+'px'});
      button.focus();
    }catch(error){close();actions.error(error);}
  };
  const escape=(e:KeyboardEvent)=>{if(!popup.hidden&&e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close();actions.focus();}};
  win.addEventListener('pointerdown',pointer,true);win.addEventListener('contextmenu',menu,true);
  win.addEventListener('keydown',escape,true);doc.getElementById('viewport')?.addEventListener('scroll',close);
}
