import { huToMm, mmToHu } from "./layout-units.js";
import { bindObjectSizeRatio, objectPointsToHu } from "./object-size-inputs.js";
import { popupForm } from "./popup-form.js";
import { editorFeedbackText } from "./editor-feedback-text.js";
import { closeEditorDialog, showDocumentEditingDialog, wrapDialogTab } from "./editor-popup-focus.js";
import { activeWorkset, activeMenuDemand } from "./active-workset.js";
import type { Command } from "./model.js";
import type { Interaction } from './interaction.js';
import { mountHancomObjectDialog, resetHancomObjectDialog } from './hancom-object-dialog.js';
import { pictureCatalog, selectedPicture, pictureCanvasPlacement, decodePictureBytes, pictureInitialSize, cellPictureSizeNote, pictureEditOptions, squareRotationFrame, type PictureFile, type PictureChange } from './pictures.js';
import { sameFormatTarget, formatInputGuard } from './integration/a-format-input-guard.js';
import { bodyTextWrapOptions } from './body-text-wrap.js';
export function mountPictures(host:HTMLElement,editor:Interaction,actions:{execute?:(command:Command,target:ReturnType<Interaction["capture"]>)=>void;busy:()=>boolean;changed:()=>void;focus:()=>void;error:(e:unknown)=>void}) {
  const menu=document.createElement('details');menu.id='picture-menu';const summary=document.createElement('summary');summary.textContent='그림';
  const insert=document.createElement('button'),properties=document.createElement('button'),list=document.createElement('select'),status=document.createElement('span');
  insert.textContent='그림 넣기…';properties.textContent='그림 속성…';properties.id='picture-properties';list.setAttribute('aria-label','본문 그림 선택');
  menu.append(summary,insert,list,properties,status);host.append(menu);
  const dialog=document.createElement('dialog'),form=document.createElement('form');form.id='picture-form';dialog.id='picture-dialog';dialog.setAttribute('aria-label','그림 속성');
  const title=document.createElement('h2');title.textContent='그림 넣기';
  const file=document.createElement('input');file.type='file';file.accept='image/png,image/jpeg';file.setAttribute('aria-label','PNG 또는 JPEG 그림');
  const label=(text:string,control:HTMLElement)=>{const l=document.createElement('label');l.textContent=text;l.append(control);return l;};
  const width=document.createElement('input'),height=document.createElement('input');for(const c of [width,height]){c.type='number';c.min='1';c.max='720';c.step='0.01';}
  const ratio=document.createElement('input');ratio.type='checkbox';ratio.checked=true;
  const placement=document.createElement('select');placement.setAttribute('aria-label','배치');for(const [v,t]of [['inline','글자처럼 취급'],...bodyTextWrapOptions])placement.add(new Option(t,v));
  const description=document.createElement('textarea');description.rows=2;description.dataset.pictureDescription='true';description.setAttribute('aria-label','개체 설명문');
  const descriptionRow=label('개체 설명문',description);descriptionRow.hidden=true;
  const message=document.createElement('p');message.setAttribute('role','status');
  const note=document.createElement('p');note.id='picture-file-help';note.textContent='PNG·JPEG로 교체하면 그림 크기·배치와 기존 자르기·회전·대칭을 유지합니다.';
  const bodyNote=note.textContent;
  const ok=document.createElement('button');ok.type='submit';ok.textContent='적용';
  const remove=document.createElement('button');remove.type='button';remove.textContent='그림 삭제';
  const cancel=document.createElement('button');cancel.type='button';cancel.textContent='취소';
  const widthRow=label('너비',width),heightRow=label('높이',height),placementRow=label('배치',placement);
  for(const [row,input,name] of [[widthRow,width,'너비'],[heightRow,height,'높이']] as const){
    const unit=document.createElement('span');unit.className='popup-unit';
    row.append(unit);input.dataset.dimension=name;
  }
  const ratioRow=document.createElement('label');ratioRow.className='popup-check';ratioRow.append(ratio,'가로 세로 비율 유지');
  const insertLayout=popupForm(document,title,cancel,ok);
  const fileHeading=document.createElement('span');fileHeading.className='popup-field-label';fileHeading.textContent='그림 파일';
  const fileRow=document.createElement('div');fileRow.className='popup-image-file';
  const preview=document.createElement('canvas');preview.width=80;preview.height=56;preview.setAttribute('aria-hidden','true');
  const info=document.createElement('div'),fileName=document.createElement('strong'),formats=document.createElement('small');
  info.append(fileName,formats);
  const pick=document.createElement('button');pick.type='button';pick.onclick=()=>file.click();
  const dims=document.createElement('div');dims.className='popup-dimensions';
  const resetInsert=()=>{
    title.textContent='그림 넣기';title.id='picture-insert-title';dialog.setAttribute('aria-labelledby',title.id);
    dialog.classList.add('popup-file-task');file.hidden=true;remove.hidden=true;ok.textContent='그림 넣기';
    fileName.textContent='선택한 그림 없음';formats.textContent='PNG 또는 JPEG · 최대 20MB';
    pick.textContent='그림 선택…';preview.hidden=true;
    width.value=height.value='';width.placeholder=height.placeholder='—';
    width.disabled=height.disabled=ratio.disabled=ok.disabled=true;
    fileRow.replaceChildren(preview,info,pick,file);dims.replaceChildren(widthRow,heightRow);
    insertLayout.header.prepend(title);insertLayout.footer.replaceChildren(cancel,ok);
    insertLayout.body.replaceChildren(fileHeading,fileRow,dims,ratioRow,placementRow,message);
    form.replaceChildren(insertLayout.header,insertLayout.body,insertLayout.footer);
  };
  dialog.append(form);document.body.append(dialog);
  const guard=formatInputGuard(form);let target:ReturnType<Interaction['capture']>|undefined,mode:'insert'|'edit'='insert',draft:PictureFile|undefined,initial={width:0,height:0,placement:''},initialDescription='',factor=1,reading=false,generation=0;
  let layout:ReturnType<typeof mountHancomObjectDialog>|undefined;
  const current=()=>{if(!target||!sameFormatTarget(target,editor.capture()))throw Error('문서·선택이 변경되었습니다. 닫고 다시 여세요.');if(actions.busy())throw Error('다른 작업을 마친 후 사용하세요.');return target;};
  const sync=()=>{if(activeWorkset(document)&&!activeMenuDemand(menu))return;list.replaceChildren(new Option('본문 그림 선택',''));try{for(const r of pictureCatalog(editor.adapter))list.add(new Option(`그림 · ${r.sec+1}구역 ${r.para+1}문단 (${(r.props.width/100).toFixed(2)}pt)`,`${r.sec}:${r.para}:${r.control}`));const s=editor.selection;list.value=s.kind==='object'&&s.focus.kind==='body'?`${s.focus.sec}:${s.focus.para}:${s.control}`:'';
    insert.disabled=actions.busy()||s.kind!=='caret'||s.focus.kind!=='body'||editor.adapter.scope!=='edit'||editor.adapter.documentLocked;
    const cellPicture=s.kind==='object'&&s.focus.kind==='cell'?selectedPicture(editor.adapter,s):undefined;
    properties.disabled=actions.busy()||(!list.value&&!cellPicture);status.textContent=cellPicture?cellPictureSizeNote:'본문 입력 위치 또는 본문 그림을 선택하세요.';
    if(list.value){const p=selectedPicture(editor.adapter,s).props,canvas=pictureCanvasPlacement(p);status.textContent=!canvas.supported?'이 배치의 캔버스 좌표는 미검증입니다. 목록/그림 속성을 사용하세요.':!canvas.click?'글 뒤로: 목록 선택 후 핸들 또는 그림 속성으로 크기를 변경하세요.':'';}
  }catch(e){properties.disabled=insert.disabled=true;status.textContent=editorFeedbackText(e);} };
  const show=(next:typeof mode)=>{try{if(actions.busy())throw Error('다른 작업을 마친 후 사용하세요.');resetHancomObjectDialog(form);editor.adapter.assertEditable(editor.selection.focus);mode=next;draft=undefined;reading=false;ok.disabled=false;generation++;file.value='';target=editor.capture();
    const picture = mode==='edit' ? selectedPicture(editor.adapter,editor.selection) : undefined;
    const options = picture && pictureEditOptions(picture.props);
    if(picture && options){
      const p=picture.props;
      initial={width:p.width,height:p.height,placement:p.treatAsChar?'inline':p.textWrap};
      if(!Array.from(placement.options).some(o=>o.value===initial.placement))throw Error('현재 그림 배치의 편집은 미지원입니다.');
      description.disabled=!options.description;
      description.value=typeof p.description==='string'?p.description:'';
      description.placeholder=description.disabled?'미조회 · 원본 유지':'그림의 개체 설명문';
      description.title=description.disabled?'설명문 미조회 · 변경하지 않고 원본 유지':'그림에 저장하는 개체 설명문입니다. 본문이나 캡션은 바뀌지 않습니다.';
    } else {
      if(editor.selection.kind!=='caret'||editor.selection.focus.kind!=='body')throw Error('본문 입력 위치에서 넣으세요.');
      initial={width:7200,height:3600,placement:'inline'};
    }
    // Textarea normalizes CRLF for display. Compare the initial displayed draft,
    // so opening/no-op never writes normalized text back into the original.
    initialDescription=description.value;descriptionRow.hidden=!picture;
    file.disabled=options?.replace===false;
    placement.disabled=options?.placement===false;
    width.disabled=height.disabled=ratio.disabled=options?.resize===false;
    note.textContent=file.disabled?'보호되거나 외부 파일에 연결된 그림은 교체할 수 없습니다.':bodyNote;
    if (picture) file.setAttribute('aria-describedby',note.id);
    else file.removeAttribute('aria-describedby');
    file.title=picture?note.textContent:'삽입할 PNG 또는 JPEG 그림을 선택하세요.';
    // The property editor has its own mm controls backed by points. Only the
    // new insertion fields are directly entered in mm.
    for(const field of [width,height]){
      const mm=mode==='insert', unit=mm?'mm':'pt';
      field.min=mm?'0.353':'1';field.max=mm?'254':'720';field.step=mm?'any':'0.01';
      field.setAttribute('aria-label',field.dataset.dimension+'('+unit+')');
      (field===width?widthRow:heightRow).querySelector('.popup-unit')!.textContent=unit;
    }
    // Existing picture properties expose independent width and height, as in Hancom.
    // Keep the default aspect-ratio lock when inserting a new picture.
    const square=!!picture&&squareRotationFrame(picture.props);
    ratio.checked = mode === 'insert'||square;
    if(square)ratio.disabled=true;
    width.value=String(initial.width/100);height.value=String(initial.height/100);factor=initial.width/initial.height;
    placement.value=initial.placement;remove.disabled=!picture;
    message.dataset.error='false';message.textContent='';
    layout=undefined;
    if(picture){
      dialog.classList.remove('popup-file-task');file.hidden=remove.hidden=false;
      form.replaceChildren(title,file,widthRow,heightRow,ratioRow,placementRow,descriptionRow,message,note,ok,remove,cancel);
      layout=mountHancomObjectDialog(form,'picture',picture.props,{
        title,width,height,ratio,placement,file,description,message,note,ok,cancel,remove,
        readOnlyReason:placement.disabled?'기존 배치와 여백을 유지합니다.':undefined,
      });
    }else{resetInsert();message.textContent='그림을 선택하면 크기와 배치를 지정할 수 있습니다.';}
    guard.open();showDocumentEditingDialog(dialog);if(layout)layout.focus();else pick.focus();
  }catch(e){actions.error(e);}};
  file.onchange=async()=>{const f=file.files?.[0];const own=++generation;draft=undefined;reading=!!f;ok.disabled=mode==='insert'||reading;message.dataset.error='false';message.textContent=f?'그림 읽는 중…':'';
    if(mode==='insert'){fileName.textContent=f?.name??'선택한 그림 없음';preview.hidden=true;width.value=height.value='';width.disabled=height.disabled=ratio.disabled=true;pick.textContent='그림 선택…';}
    if(!f)return;
    try{current();if(f.size>20*1024*1024)throw Error('20MB 이하 그림만 지원합니다.');const bytes=new Uint8Array(await f.arrayBuffer());if(own!==generation||!dialog.open)return;current();
      const next=await decodePictureBytes(bytes,f,mode==='insert'?bitmap=>{
        if(own!==generation||!dialog.open)return;
        const ctx=preview.getContext('2d');if(!ctx)return;
        const scale=Math.min(preview.width/bitmap.width,preview.height/bitmap.height);
        const w=bitmap.width*scale,h=bitmap.height*scale;
        ctx.clearRect(0,0,preview.width,preview.height);ctx.drawImage(bitmap,(preview.width-w)/2,(preview.height-h)/2,w,h);
        preview.hidden=false;
      }:undefined);if(own!==generation||!dialog.open)return;current();
      if(mode==='insert'){initial={...pictureInitialSize(next),placement:'inline'};width.value=displayMm(initial.width);height.value=displayMm(initial.height);factor=initial.width/initial.height;}
      draft=next;
      message.textContent=`그림 ${next.naturalWidth} × ${next.naturalHeight}px 준비됨`;
      if(Math.min(next.naturalWidth,next.naturalHeight)===1)
        message.textContent+=' · 한 변이 1픽셀인 그림은 한/글에서 확대할 때 흐려질 수 있습니다. 원본은 그대로 저장됩니다.';
    }catch(e){if(own===generation){message.dataset.error='true';message.textContent=editorFeedbackText(e);}}finally{if(own===generation){reading=false;ok.disabled=mode==='insert'&&!draft;if(mode==='insert'){width.disabled=height.disabled=ratio.disabled=!draft;if(draft)pick.textContent='다시 선택…';}}}};
  const displayMm=(hu:number)=>String(Number(huToMm(hu).toFixed(3)));
  const toHu=(value:string,source:number)=>mode==='edit'?objectPointsToHu(value)
    : value===displayMm(source)?source:Math.round(mmToHu(Number(value)));
  bindObjectSizeRatio(width, height, ratio, () => factor,()=>mode==='insert'?1000:100);
  const finish=(changes:PictureChange[])=>{const captured=current();if(reading||!guard.ready())return;
    // The command receives one composite operation, never multiple History entries.
    (actions.execute??((command,target)=>editor.execute(command,target)))({type:'picture',change:changes[0]},captured);guard.consume();closeEditorDialog(dialog);actions.changed();};
  form.onsubmit=e=>{e.preventDefault();try{if(reading||!guard.ready())return;const w=toHu(width.value,initial.width),h=toHu(height.value,initial.height);
    if(mode==='insert'){if(!draft)throw Error('그림 파일을 먼저 선택하세요.');finish([{action:'insert',file:draft,width:w,height:h,placement:placement.value,...(placement.value==='inline'?{}:{anchorAtParagraph:true as const})}]);}
    else if(draft){if(Object.keys(layout?.layout() ?? {}).length || w!==initial.width||h!==initial.height||placement.value!==initial.placement||description.value!==initialDescription)throw Error('그림 교체와 크기·배치·설명문은 각각 적용하세요. 초안은 유지됩니다.');finish([{action:'replace',file:draft}]);}
    else {const c:Extract<PictureChange,{action:'properties'}>={action:'properties',...layout?.layout()};if(w!==initial.width)c.width=w;if(h!==initial.height)c.height=h;if(placement.value!==initial.placement){c.treatAsChar=placement.value==='inline';if(!c.treatAsChar)c.textWrap=placement.value;}if(!description.disabled&&description.value!==initialDescription)c.description=description.value;finish([c]);}
  }catch(e){message.dataset.error='true';message.textContent=editorFeedbackText(e);}};
  remove.onclick=()=>{try{finish([{action:'delete'}]);}catch(e){message.textContent=editorFeedbackText(e);}};
  guard.bindCancel(cancel, () => closeEditorDialog(dialog));
  dialog.addEventListener('close',()=>{if(dialog.open)return;generation++;draft=undefined;target=undefined;reading=false;guard.close();sync();});
  dialog.addEventListener('keydown', event => wrapDialogTab(event, dialog));
  insert.onclick=()=>show('insert');properties.onclick=()=>show('edit');list.onchange=()=>{try{if(actions.busy())throw Error('현재 작업을 마친 후 선택하세요.');const [sec,para,control]=list.value.split(':').map(Number);const next={kind:'object' as const,focus:{kind:'body' as const,sec,para,offset:0},control};selectedPicture(editor.adapter,next);editor.finishSelection(next);actions.changed();actions.focus();}catch(e){actions.error(e);sync();}};
  menu.addEventListener("rhwp:menu-opening",()=>{menu.dataset.activeWorksetDemand="true";try{sync();}finally{delete menu.dataset.activeWorksetDemand;}});
  sync();return {sync,showInsert:()=>show('insert'),showProperties:()=>show('edit'),get open(){return dialog.open;}};
}
