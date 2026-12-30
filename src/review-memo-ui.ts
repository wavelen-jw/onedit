import {memoAuthor,mountMemoMarks} from './review-memo-marks.js';
import type {Interaction} from './interaction.js';
import {makeMemo,memoSelection,memos,selectedQuote,type ReviewMemo,type MemoChange} from './review-memo.js';

function panel(title:string){
 const d=document.createElement('dialog');
 d.id='review-memo-panel';
 d.setAttribute('aria-label',title);
 d.style.cssText='width:min(440px,92vw);max-height:80dvh;overflow:auto;box-sizing:border-box;padding:18px;border:1px solid #bbc9de;border-radius:12px;color:#19345b;background:white';
 const add=(tag:string,label:string,parent:HTMLElement=d)=>{
  const node=document.createElement(tag);node.textContent=label;
  node.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;margin:5px 4px 7px 0;max-width:100%;line-height:1.5';
  parent.append(node);return node;
 };
 const button=(label:string,click:()=>void,parent?:HTMLElement)=>{
  const b=add('button',label,parent) as HTMLButtonElement;b.type='button';b.onclick=click;return b;
 };
 add('h3',title);document.body.append(d);
 d.onclose=()=>d.remove();
 return {d,add,button};
}
export function confirmMemo(c:MemoChange){
 return new Promise<boolean>(resolve=>{
  const {d,add,button}=panel(c.action==='create'?'메모 추가':c.action==='delete'?'메모 삭제':'메모 수정');
  add('blockquote',c.quote);
  if(c.action!=='create')add('p','기존 메모 · '+c.previous);
  if(c.text)add('p',c.text);
  if(c.action==='create')add('small','작성자 · '+c.author);
  button('취소',()=>d.close());
  button('승인',()=>d.close('yes'));
  d.addEventListener('close',()=>resolve(d.returnValue==='yes'),{once:true});
  d.showModal();
 });
}
export function mountReviewMemos(editor:Interaction,busy:()=>boolean,refresh:()=>void){
 const doc=document;
 const open=(create:boolean,focusId?:number)=>{
  if(busy())return;
  const a=editor.adapter,cap=editor.capture(),original=editor.liveText;
  const readonly=a.scope!=='edit'||a.documentLocked||doc.body.hasAttribute('data-viewer')||original?.memoViewer?.();
  const {d,add,button}=panel('검토 메모');
  const note=add('p','');note.setAttribute('role','alert');
  const guard=(fn:()=>void)=>{try{
   if(original?.memoPending?.()||editor.liveText!==original||a.documentId!==cap.documentId||a.revision!==cap.revision)throw Error('문서가 바뀌었습니다. 메모를 다시 열어 주세요.');
   fn();
  }catch(e){note.textContent=String(e);d.scrollTop=0}};
  const finish=()=>{d.close();refresh();doc.getElementById('input')?.focus({preventScroll:true})};
  const form=(m?:ReviewMemo)=>{
   const q=m?.quote??selectedQuote(a,cap.selection).quote;
   const area=add('div','');
   add('blockquote',q,area);
   const author=doc.createElement('input');author.placeholder='작성자';author.value=memoAuthor(editor)??'';author.setAttribute('aria-label','메모 작성자');author.maxLength=64;
   if(!m&&!original)area.append(author);
   const t=doc.createElement('textarea');t.value=m?.text??'';t.placeholder='검토 의견';t.maxLength=4000;t.rows=3;
   t.style.cssText='width:100%;box-sizing:border-box;margin:8px 0';area.append(t);
   const submit=(remove=false)=>guard(()=>{
    const change:MemoChange=m?{action:remove?'delete':'update',id:m.id,previous:m.text,quote:q,...(remove?{}:{text:t.value})}:makeMemo(editor,t.value,author.value.trim()||'작성자');
    if(m)editor.finishSelection(memoSelection(a,m));
    editor.execute({type:'memo',change},m?editor.capture():cap);
    finish();
   });
   button(m?'수정 적용':'메모 추가',()=>submit(),area);
   if(m){
    button('삭제',()=>{area.replaceChildren();add('p','이 메모를 삭제할까요?',area);button('삭제 확인',()=>submit(true),area);button('취소',()=>area.remove(),area)},area);
    button('닫기',()=>area.remove(),area);
   }
   return area;
  };
  button('닫기',()=>d.close()).className='memo-close';
  let focused:HTMLElement|undefined;
  if(create&&!readonly){
   try{form()}catch{add('p','본문 또는 한 셀의 글자를 선택한 뒤 메모를 추가하세요.')}
  }
  const list=memos(a);
  add('h4','메모 '+list.length+'개');
  for(const m of list){
   const item=add('section','');item.style.borderTop='1px solid #dbe2ef';
   if(m.id===focusId){focused=item;item.tabIndex=-1;item.classList.add('memo-current');}
   add('strong',m.author||'작성자 미상',item);
   add('small',m.created?' · '+m.created:'',item);
   add('blockquote',m.quote??'위치를 확인할 수 없는 메모',item);
   add('p',m.text,item);
   if(m.quote&&m.target.cellPath.length<=3)button('위치로 이동',()=>guard(()=>{editor.finishSelection(memoSelection(a,m));finish()}),item);
   if(m.editable&&!readonly)button('수정·삭제',()=>guard(()=>{const f=form(m);item.append(f);f.querySelector('textarea')?.focus()}),item);
  }
  d.addEventListener('close',()=>{
   if(!doc.querySelector('dialog[open]'))doc.getElementById('input')?.focus({preventScroll:true});
  },{once:true});
  d.showModal();
  if(create)d.querySelector('textarea')?.focus();
  if(focused){focused.focus();focused.scrollIntoView({block:'nearest'});}
 };
 mountMemoMarks(editor,id=>open(false,id));
 for(const [id,create] of [['I35',true],['V07',false]] as const){
  const button=doc.querySelector<HTMLButtonElement>('#main-menu [data-menu-scope-id="'+id+'"]');
  if(!button)continue;
  button.textContent='메모';
  button.title=create?'선택한 글에 메모 추가':'메모 목록과 위치 보기';
  button.removeAttribute('aria-description');
  button.removeAttribute('aria-disabled');
  button.disabled=false;
  button.onpointerdown=e=>e.preventDefault();
  button.onclick=()=>{
   for(const root of doc.querySelectorAll<HTMLDetailsElement>('#main-menu details[open]'))root.open=false;
   open(create);
  };
 }
}
