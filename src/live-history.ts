// Only an owner already in this room can request a version. The normal
// document save path keeps its file name, dirty state and save handle.
type Version={version:number,time:number,actor:string,kind:'edit'|'original'|'restore'|'write'|'undo'|'redo',
  from?:number,area?:'cell'|'body',change?:'insert'|'delete'|'replace'};
type Page={head:number,original:Version,items:Version[],before:number};
type Snapshot={head:number,valid:()=>boolean,request:(path:'history'|'version'|'restore',id:number)=>Promise<Response>};
const description=(r:Version)=>{
  switch(r.kind){
    case 'original':return '공동편집 시작본';
    case 'restore':return r.from?'버전 '+r.from+' 복원':'시작본 복원';
    case 'redo':return '다시 실행';
    case 'undo':return '실행 취소';
    case 'edit':return r.area==='cell'?'표 구조·서식 변경':'서식 변경·표 삽입';
    case 'write':return (r.area==='cell'?'표 셀':'본문')+({'insert':' 입력','delete':' 삭제','replace':' 교체'}[r.change!]||' 수정');
  }
};
const stale='버전이 변경됐습니다. 새로고침한 뒤 다시 선택하세요.';
const title=(n:number)=>n?'버전 '+n:'시작본';
export async function readCheckedCopy(response:Response){
  const size=Number(response.headers.get('Content-Length'));
  if(!response.ok||!Number.isSafeInteger(size)||size<=0||size>64*1024*1024||!response.body)
    throw Error('공동 문서의 확정본을 확인하지 못했습니다. 다시 저장하세요.');
  const reader=response.body.getReader(),out=new Uint8Array(size);
  let n=0;
  try{
    for(;;){
      const part=await reader.read();if(part.done)break;
      if(n+part.value.byteLength>size)throw Error('공동 문서 크기가 맞지 않습니다.');
      out.set(part.value,n);n+=part.value.length;
    }
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
  const sum=new Uint8Array(await crypto.subtle.digest('SHA-256',out));
  if(size!==n||Array.from(sum,x=>x.toString(16).padStart(2,'0')).join('')!==response.headers.get('X-Sha'))
    throw Error('공동 문서가 전송 중에 변경되었습니다.');
  return out;
}

export function historyDialog(snapshot:()=>Snapshot,input:HTMLElement,css:HTMLStyleElement){
  const button=document.querySelector<HTMLButtonElement>('#co-history')!;
  const box=document.createElement('dialog');
  box.id='co-versions';box.setAttribute('aria-labelledby','co-versions-name');
  box.innerHTML=`<header><h2 id="co-versions-name">버전 기록</h2><button id="co-dismiss">닫기</button></header>
    <p>서버에 자동 저장된 기록입니다. 사본을 내려받아 내용을 확인할 수 있습니다.</p>
    <div class="controls"><span role="status" aria-live="polite"></span><button id="co-refresh-log">새로고침</button></div>
    <div class="scroll"><ol></ol><button id="co-more">이전 기록 더 보기</button></div>
    <footer></footer>`;
  document.body.append(box);
  css.textContent+=`
  #co-versions{width:min(570px,90vw);color:#1f3555;padding:20px 22px;box-sizing:border-box;
    max-height:min(74vh,700px);border:1px solid #c3d3e7;border-radius:14px;font:14px/1.5 system-ui,sans-serif}
  #co-versions[open]{display:flex;flex-direction:column;gap:10px}
  #co-versions::backdrop{background:#17284159}
  #co-versions :is(header,li,footer,.controls){display:flex;align-items:center;gap:7px}
  #co-versions :is(header,.controls){justify-content:space-between}
  #co-versions h2{font-size:19px;margin:0}#co-versions p{margin:0;color:#49607d;font-size:13px}
  #co-versions .controls{border-radius:6px;background:#edf4ff;color:#194d91;padding:6px 10px;font-size:13px}
  #co-versions [role=status][data-warn]{color:#8e390c}
  #co-versions ol{padding:0;margin:0}#co-versions .scroll{overflow-y:auto;overscroll-behavior:contain}
  #co-versions li,#co-versions footer{padding:10px 4px;border-top:1px solid #e1e9f4}
  #co-versions :is(li,footer)>div{flex:1;min-width:0} #co-versions small{display:block;color:#526b8a}
  #co-versions button{font:inherit;font-size:13px;white-space:nowrap;color:#234b83;background:white;
    padding:6px 10px;border:1px solid #c6d4e7;border-radius:6px;cursor:pointer}
  #co-versions button:hover{background:#f0f6ff}
  #co-versions button:disabled{opacity:.55;cursor:default}
  #co-versions #co-more{width:100%;margin:5px 0}
  #co-versions li[aria-current=true]{color:#0d539e;font-weight:600}
  #co-bar #co-history{color:#17498e;background:white;border:1px solid #aec4e5}
  @media print{#co-versions{display:none!important}}
  @media(max-width:480px){#co-versions{padding:14px}#co-versions button{padding:5px}}
  `;
  const el=<T extends HTMLElement=HTMLElement>(s:string)=>box.querySelector<T>(s)!;
  const list=el('ol'),notice=el('[role=status]'),first=el('footer');
  const close=el<HTMLButtonElement>('#co-dismiss'),more=el<HTMLButtonElement>('#co-more'),reload=el<HTMLButtonElement>('#co-refresh-log');
  let state:Snapshot|undefined,loading=false,cursor=0;
  const say=(s:string,warn=false)=>{notice.textContent=s;notice.toggleAttribute('data-warn',warn)};
  const locked=(lock:boolean)=>{
    loading=lock;
    for(const x of box.querySelectorAll('button'))x.disabled=lock;
  };
  const request=async(action:'history'|'version'|'restore',version:number)=>{
    if(!state?.valid())throw Error(stale);
    const response=await state.request(action,version);
    if(response.status===409)throw Error(stale);
    if(!response.ok)throw Error('이 버전의 보존 여부를 확인하지 못했습니다. 공동 문서는 그대로 유지됩니다.');
    return response;
  };
  const run=async(fn:()=>Promise<void>)=>{
    if(loading)return;
    locked(true);
    try{await fn()}
    catch(e){say(e instanceof Error&&e.message===stale?stale:'기록을 확인하지 못했습니다. 연결과 최신 버전을 확인하세요.',true)}
    finally{locked(false)}
  };
  const row=(item:Version,target:HTMLElement)=>{
    const n=item.version,current=n===state!.head;
    target.dataset.version=String(n);target.setAttribute('aria-current',String(current));target.replaceChildren();
    const name=document.createElement('div'),sub=document.createElement('small');
    name.append((current?'현재 · ':'')+(n?title(n)+' · ':'')+description(item));
    sub.textContent=(item.actor==='A'?'소유자':'참여자 '+item.actor)+' · '+new Date(item.time).toLocaleString('ko-KR');
    name.append(sub);target.append(name);
    const add=(id:string,label:string,fn:()=>Promise<void>)=>{
      const b=document.createElement('button');b.type='button';b.className=id;b.textContent=label;
      b.setAttribute('aria-label',title(n)+' '+label);b.onclick=()=>void run(fn);
      target.append(b);
    };
    add('co-version-copy','사본 받기',async()=>{
      say('사본을 확인하고 있습니다.');
      const res=await request('version',n);
      if(res.headers.get('X-Version')!==String(n))throw Error(stale);
      const data=await readCheckedCopy(res);
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([data],{type:'application/octet-stream'}));
      link.download='공동문서-'+(n?'버전'+n:'시작본')+'.hwpx';link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      say(title(n)+' 사본을 요청했습니다.');
    });
    if(!current)add('co-version-restore','복원',async()=>{
      if(!state?.valid())throw Error(stale);
      const head=state.head;
      if(!confirm(title(n)+'으로 모두의 문서를 복원할까요? 현재 버전 '+head+'도 기록에 남습니다. 전송되지 않은 입력은 해당 기기에 따로 보관됩니다.'))return;
      say('기록과 문서를 대조하고 있습니다.');
      const result=await (await request('restore',n)).json();
      if(result.version!==head+1||result.from!==n)throw Error(stale);
      box.close();
    });
  };
  const show=async(before=0)=>{
    if(!before){
      list.replaceChildren();first.replaceChildren();more.hidden=true;
      state=snapshot();
    }
    say('기록을 불러오고 있습니다.');
    const result:Page=await (await request('history',before)).json();
    if(!state?.valid()||result.head!==state.head)throw Error(stale);
    if(!before)row(result.original,first);
    for(const item of result.items){
      const li=document.createElement('li');row(item,li);list.append(li);
    }
    cursor=result.before;more.hidden=!cursor;
    say('현재 '+title(result.head)+' · '+(result.head?'서버 자동 저장됨':'저장된 시작본'));
  };
  button.onclick=()=>{
    if(box.open||loading)return;
    document.getElementById('co-link')!.hidden=true;
    box.showModal();void run(()=>show());
  };
  reload.onclick=()=>void run(()=>show());
  more.onclick=()=>void run(()=>show(cursor));
  close.onclick=()=>box.close();
  box.oncancel=e=>{if(loading)e.preventDefault()};
  box.onclose=()=>{state=undefined;input.focus({preventScroll:true})};
  return ()=>{if(box.open&&state&&!loading&&!state.valid())say(stale,true)};
}
