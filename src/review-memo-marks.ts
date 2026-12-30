import {registerPageChrome} from './page-layers.js';
import {memos,memoSelection} from './review-memo.js';
import type {Interaction} from './interaction.js';

// Use only the authenticated host's negotiated label. Never copy an author's
// name from the loaded document or retain a previous account across sessions.
const names=new WeakMap<Interaction,string>();
export function setMemoAuthor(editor:Interaction,value?:string){
  if(value?.trim() && value.length<=64 && !/[\x00-\x1f\x7f]/.test(value))names.set(editor,value.trim());
  else names.delete(editor);
}
export const memoAuthor=(editor:Interaction)=>editor.liveText?.memoAuthor?.()||names.get(editor);

// Decorations are separate, screen-only controls. Resolve the exact quote
// against the current document, never by searching from the cursor.
export function mountMemoMarks(editor:Interaction,show:(id:number)=>void){
  const pages=document.getElementById("pages");
  if(!pages)return;
  const a=editor.adapter;
  let timer=0,epoch=0,docId="",rev=-1;
  const marks=new Set<HTMLButtonElement>();
  function schedule(){
    clearTimeout(timer);
    const task=++epoch;
    timer=window.setTimeout(()=>draw(task),145);
  }
  function draw(task:number){
    if(task!==epoch||a.transientEdit)return;
    for(const el of marks)el.remove();
    marks.clear();
    docId=a.documentId;rev=a.revision;
    if(typeof a.doc.listEditorMemos!=="function")return;
    let list:ReturnType<typeof memos>;
    try{list=memos(a);}catch{return;}
    const rows=new Map<string,HTMLButtonElement>();
    let index=0;
    const current=()=>task===epoch && a.documentId===docId && a.revision===rev && !a.transientEdit;
    const add=()=>{
      if(!current())return;
      const end=Math.min(index+12,list.length);
      for(;index<end;index++){
        const memo=list[index];
        try{
          const s=memoSelection(a,memo);
          if(s.kind!=="text")continue;
          const r=a.rect(s.anchor);
          const page=pages!.querySelector<HTMLElement>(`.page[data-page="${r.pageIndex}"]:not([data-render-pending])`);
          if(!page||!Number.isFinite(r.y))continue;
          const key=`${r.pageIndex}-${Math.floor(r.y/28)}`;
          const existing=rows.get(key);
          if(existing){
            const n=Number(existing.dataset.count)+1;
            existing.dataset.count=String(n);
            existing.textContent="+"+(n-1);
            existing.setAttribute('aria-label',`메모 ${n}개 보기`);
            continue;
          }
          const b=document.createElement("button");
          b.type="button";b.className="memo-gutter";b.dataset.count="1";
          b.style.top=`${Math.max(0,Math.floor(r.y/28)*28+1)}px`;
          b.title=`메모 ${memo.number} 보기`;
          b.setAttribute('aria-label',b.title);
          b.innerHTML='<svg aria-hidden="true" viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M2 3h16v11h-8l-5 4v-4H2Z M5 7h10M5 10h7"/></svg>';
          b.onpointerdown=e=>{e.stopPropagation();e.preventDefault()};
          b.onclick=e=>{e.stopPropagation();if(a.revision===rev && a.documentId===docId&&!a.transientEdit)show(memo.id)};
          registerPageChrome(page,b);page.append(b);
          marks.add(b);rows.set(key,b);
        }catch{/* Damaged or unresolved anchors remain available in the list. */}
      }
      if(index<list.length)requestAnimationFrame(add);
    };
    add();
  }
  document.addEventListener('rhwp:editor-state',()=>{
    if(docId!==a.documentId||rev!==a.revision)schedule();
  });
  // A newly composed or virtualized page needs badges even if no edit occurred.
  const observer=new MutationObserver(entries=>{
    if(entries.some(e=>e.target===pages || (e.target as Element).parentElement===pages &&
      (e.type==='attributes'||[...e.addedNodes].some(n=>n.nodeName==='svg'))))schedule();
  });
  observer.observe(pages,{subtree:true,childList:true,attributes:true,attributeFilter:['data-render-pending']});
  schedule();
}
