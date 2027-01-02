import { HU_PER_CSS_PX } from "./layout-units.js";
import {bodyParagraphOwners} from './body-paragraph-owners.js';
import type { RhwpAdapter } from './adapter.js';
import { copy, ordered, sameContainer, paraIndex, withPara, type Selection } from './model.js';
import { assertPictureOwners, prepareObjectCut, selectedCellPictureForRemoval, selectedFragmentObject } from './object-clipboard.js';
import { isBodyTextWrap } from './body-text-wrap.js';
export const cellPictureSizeNote='선택한 셀 그림에만 적용합니다. 그림을 교체해도 크기·배치와 기존 자르기·회전·대칭을 유지합니다.';
export function pictureEditOptions(p:Record<string, any>) {
  return {
    resize: !p.locked && !p.sizeProtect,
    replace: !p.locked && p.externalPath === undefined,
    description: !p.locked && typeof p.description==='string',
    placement: !p.locked,
  };
}
// At 45° (+ quarter turns) an enclosing frame must stay square. Drag
// and dialog edits both keep its aspect ratio, while rotated pictures
// using a legacy rectangular frame retain their independent axes.
export function squareRotationFrame(p:Record<string,any>) {
  return Math.abs(p.rotationAngle)%90===45 && p.width===p.height;
}
export type PictureFile = { bytes: Uint8Array; extension: 'png'|'jpg'; naturalWidth: number; naturalHeight: number };
export function pictureInitialSize(
  file: Pick<PictureFile, 'naturalWidth' | 'naturalHeight'>,
  frame?: {width: number; height: number},
) {
  const sourceWidth = frame?.width ?? file.naturalWidth * HU_PER_CSS_PX;
  const sourceHeight = frame?.height ?? file.naturalHeight * HU_PER_CSS_PX;
  const scale = Math.max(100 / Math.min(sourceWidth, sourceHeight), Math.min(1, 72000 / Math.max(sourceWidth, sourceHeight)));
  const width = Math.round(sourceWidth * scale);
  const height = Math.round(sourceHeight * scale);
  if (Math.max(width, height) > 72000 || Math.min(width, height) < 100)
    throw Error('현재 그림 크기 범위에서 원본 비율을 유지할 수 없습니다.');
  return {width, height};
}
const picturePositionChoices = {
  horzRelTo:['Paper','Page','Column','Para'], vertRelTo:['Paper','Page','Para'],
  horzAlign:['Left','Center','Right'], vertAlign:['Top','Center','Bottom'],
} as const;
export type PictureChange = { action:'insert'; file:PictureFile; width:number; height:number; placement?:string; anchorAtParagraph?:true; replaceSelection?:true } | {action:'replace';file:PictureFile} | {action:'delete'} | {action:'resize-frame';box:PictureLayoutBox;width:number;height:number;dx:number;dy:number} | {action:'properties';width?:number;height?:number;treatAsChar?:boolean;textWrap?:string;description?:string;outerMarginLeft?:number;outerMarginRight?:number;outerMarginTop?:number;outerMarginBottom?:number;horzRelTo?:string;vertRelTo?:string;horzAlign?:string;vertAlign?:string;horzOffset?:number;vertOffset?:number};
export function imageDimensions(b:Uint8Array): {width:number;height:number;extension:'png'|'jpg'} {
  if(b.length>=24&&[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v)) {const v=new DataView(b.buffer,b.byteOffset,b.byteLength);return {width:v.getUint32(16),height:v.getUint32(20),extension:'png'};}
  if(b[0]===255&&b[1]===216){let i=2;while(i+4<b.length){if(b[i++]!==255)break;while(b[i]===255)i++;const marker=b[i++];if(marker===217||marker===218)break;const n=(b[i]<<8)|b[i+1];if(n<2||i+n>b.length)break;
    if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)&&n>=8)return {height:(b[i+3]<<8)|b[i+4],width:(b[i+5]<<8)|b[i+6],extension:'jpg'};i+=n;}}
  throw Error('PNG/JPEG 원본 크기를 확인할 수 없습니다.');
}
export function pictureFile(file:PictureFile) {
  if (!(file.bytes instanceof Uint8Array) || !file.bytes.length || file.bytes.length>20*1024*1024) throw Error('그림 파일은 20MB 이하이어야 합니다.');
  const b=file.bytes, png=b.length>24 && [137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v), jpg=b.length>4&&b[0]===255&&b[1]===216&&b[2]===255;
  if (!(file.extension==='png'&&png || file.extension==='jpg'&&jpg)) throw Error('PNG/JPEG 파일만 지원합니다. 파일 형식을 확인하세요.');
  const dimensions=imageDimensions(b);if(dimensions.width!==file.naturalWidth||dimensions.height!==file.naturalHeight||dimensions.extension!==file.extension)throw Error('그림 원본 정보가 일치하지 않습니다.');
  for(const n of [file.naturalWidth,file.naturalHeight]) if(!Number.isInteger(n)||n<1||n>20000) throw Error('그림 원본 크기가 지원 범위를 벗어났습니다.');
  if(file.naturalWidth*file.naturalHeight>40000000)throw Error('그림은 4천만 화소 이하만 지원합니다.');
}
/** Validate the unmodified bytes and the decoded pixel frame for each picture entry point. */
export async function decodePictureBytes(
  bytes: Uint8Array<ArrayBuffer>,
  source?: Blob,
  preview?: (bitmap: ImageBitmap) => void,
): Promise<PictureFile> {
  const {width, height, extension} = imageDimensions(bytes);
  const picture = {bytes, extension, naturalWidth: width, naturalHeight: height};
  pictureFile(picture);
  const bitmap = source
    ? await createImageBitmap(source)
    : await createImageBitmap(new Blob([bytes], {type: extension === 'png' ? 'image/png' : 'image/jpeg'}),
        {imageOrientation: 'none'});
  try {
    if (bitmap.width !== width || bitmap.height !== height)
      throw Error('그림 원본 크기와 브라우저 해석이 다릅니다. 원본은 변경하지 않았습니다.');
    preview?.(bitmap);
    return picture;
  } finally {
    bitmap.close();
  }
}
// A new floating insertion has no drag coordinates. Use the selected
// paragraph, not the native low-level default at the paper origin. Only
// compare objects sharing this coordinate system. Never move existing art.
function newPictureAnchor(a:RhwpAdapter,sec:number,para:number,width:number,height:number) {
  const intervals=pictureCatalog(a).filter(r=>r.sec===sec&&r.para===para)
    .map(r=>r.props).filter(p=>!p.treatAsChar&&p.vertRelTo==='Para'&&p.horzRelTo==='Para'
      &&p.vertAlign==='Top'&&p.horzAlign==='Left'&&p.horzOffset<width&&p.horzOffset+p.width>0)
    .sort((x,y)=>x.vertOffset-y.vertOffset);
  let top=0;
  for(const p of intervals) {
    if(top+height<=p.vertOffset) break;
    top=Math.max(top,p.vertOffset+p.height);
  }
  if(top>0) {
    const page=a.readModel('getPageDef',sec);
    if(top+height>page.height-page.marginTop-page.marginBottom-page.marginHeader-page.marginFooter)
      throw Error('이 문단에 그림을 겹치지 않게 넣을 공간이 부족합니다. 다른 문단을 선택하거나 글자처럼 취급을 사용하세요.');
  }
  return {horzRelTo:'Para',vertRelTo:'Para',horzOffset:0,vertOffset:top};
}
export function pictureCatalog(a:RhwpAdapter) {
 const body=bodyParagraphOwners(a);
  return (a.readModel('getControls') as any[]).filter(c=>c.list===0&&c.ctrlId==='gso').flatMap(c=>{
    const p=body[c.para];if(!p)return [];
    try {const props=a.call('getPictureProperties',p.sec,p.para,c.controlIndex);return [{...p,control:c.controlIndex,props,locked:!!c.props?.Lock||!!props.locked}];}catch{return [];}
  });
}
export function selectedPicture(a:RhwpAdapter,s:Selection) {
  if(s.kind==='object'&&s.focus.kind==='cell'){
    const row=selectedFragmentObject(a,s);
    if(row.kind!=='그림'||row.focus.kind!=='cell')throw Error('셀 안의 그림을 다시 선택하세요.');
    assertPictureOwners(a,s);
    return {...row,cellPath:row.path};
  }
  if(s.kind!=='object'||s.focus.kind!=='body')throw Error('본문 또는 표 셀의 그림 한 개를 선택하세요.');
  const row=pictureCatalog(a).find(r=>r.sec===s.focus.sec&&r.para===s.focus.para&&r.control===s.control);
  if(!row)throw Error('선택한 그림이 현재 문서에 없습니다. 다시 선택하세요.');
  if(row.locked)throw Error('보호된 그림은 변경할 수 없습니다.');
  return {...row,cellPath:undefined};
}
// Canvas scope is narrower than the existing property API. Never infer an anchor.
export function pictureCanvasPlacement(p:Record<string,any>) {
  if(p.treatAsChar)return {supported:true,click:true,handles:true};
  const known=['Square','TopAndBottom','BehindText','InFrontOfText'].includes(p.textWrap);
  const aligned=p.vertAlign==='Top'&&p.horzAlign==='Left'
    &&[p.vertOffset,p.horzOffset].every(v=>Number.isSafeInteger(v)&&v>=0);
  const handles=known&&aligned&&p.horzRelTo===p.vertRelTo&&['Para','Paper'].includes(p.vertRelTo);
  // Hancom's standalone Square picture uses the column for X and paragraph
  // for Y. The verified page box can select it without granting resize drags.
  const columnSquare=aligned&&p.textWrap==='Square'&&p.horzRelTo==='Column'&&p.vertRelTo==='Para';
  return {supported:handles||columnSquare,click:columnSquare||handles&&p.textWrap!=='BehindText',handles};
}
export type PictureLayoutBox = {page:number;x:number;y:number;w:number;h:number;sec:number;para:number;control:number;click:boolean};
// Layout reports an unrotated frame. For rotated objects select only
// its intersection with the painted rectangle, using Core's SVG centre.
// Mirroring either local axis preserves that rectangle.
export function withinPictureRotation(
  box: {x:number;y:number;w:number;h:number},
  rotation:number,
  point: {x:number;y:number},
) {
  // The painter already interchanges local axes at quarter turns.
  // In that case the full page control frame is covered by the image.
  if(!rotation||rotation%90===0)return true;
  const angle=rotation*Math.PI/180, dx=point.x-box.x-box.w/2, dy=point.y-box.y-box.h/2;
  const u=dx*Math.cos(angle)+dy*Math.sin(angle), v=dy*Math.cos(angle)-dx*Math.sin(angle);
  return Math.abs(u)<box.w/2&&Math.abs(v)<box.h/2;
}
// The same verified body-picture geometry supplies the canvas and selected-object
// input/reveal anchor. A picture selection is not a text caret in its empty owner.
export function pictureLayoutBoxes(a:RhwpAdapter,page:number,hit?:{x:number;y:number}):PictureLayoutBox[] {
  const catalog=pictureCatalog(a);
  return (a.readModel('getPageControlLayout',page).controls??[]).flatMap((c)=>{
    const row=catalog.find(r=>r.sec===c.secIdx&&r.para===c.paraIdx&&r.control===c.controlIdx),p=row?.props;
    if(!Array.isArray(c.stableIndex)||c.stableIndex.length!==3||c.stableIndex.some((v:number,i:number)=>v!==[c.secIdx,c.paraIdx,c.controlIdx][i]))return [];
    if(c.type!=='image'||!p||!pictureCanvasPlacement(p).supported||c.cellPath?.length||c.path?.length||c.headerFooter||c.noteRef||c.missing)return [];
    // Size handles use the verified page frame (hp:sz). A rotated
    // bitmap still has to pass the pointer hit test before selection.
    if(!hit&&!p.rotationAngle&&(p.horzFlip||p.vertFlip||p.cropLeft||p.cropTop||p.cropRight||p.cropBottom))return [];
    if(hit&&!withinPictureRotation(c,p.rotationAngle,hit))return [];
    if(!p.treatAsChar&&c.wrap!==({Square:'square',TopAndBottom:'topAndBottom',BehindText:'behindText',InFrontOfText:'inFrontOfText'} as Record<string,string>)[p.textWrap])return [];
    if(![c.x,c.y,c.w,c.h].every(Number.isFinite)||c.w<=0||c.h<=0||Math.abs(c.w-p.width/HU_PER_CSS_PX)>.11||Math.abs(c.h-p.height/HU_PER_CSS_PX)>.11)return [];
    return [{page,x:c.x,y:c.y,w:c.w,h:c.h,sec:row.sec,para:row.para,control:row.control,click:pictureCanvasPlacement(p).click}];
  });
}
export function pictureSelectionRect(a:RhwpAdapter,s:Selection) {
  if(s.kind!=='object'||s.focus.kind!=='body')return;
  const boxes=Array.from({length:a.pageCount},(_,page)=>pictureLayoutBoxes(a,page)).flat()
    .filter(b=>b.sec===s.focus.sec&&b.para===s.focus.para&&b.control===s.control);
  if(boxes.length>1)throw Error('선택한 그림의 표시 위치가 모호합니다.');
  const b=boxes[0];if(b)return {pageIndex:b.page,x:b.x,y:b.y,height:b.h};
}
export function preparePicture(a:RhwpAdapter,s:Selection,change:PictureChange): (()=>Selection)|undefined {
  a.assertEditable(s.focus);
  const dimension=(n:number)=>{if(!Number.isInteger(n)||n<100||n>72000)throw Error('그림 크기는 0.353~254mm 범위입니다.');};
  if(change.action==='insert') {
    let target=s;
    let erase:(()=>void)|undefined;
    if(s.kind==='text'&&change.replaceSelection) {
      const [from,to]=ordered(s.anchor,s.focus);
      a.validate(from);a.validate(to);a.assertEditable(from);
      a.assertTextOnly(from,paraIndex(to));
      // Reuse the existing multi-paragraph delete/owner policy, but never erase
      // an existing inline control as a side effect of replacing selected text.
      for(let i=paraIndex(from);i<=paraIndex(to);i++) {
        const p=withPara(from,i),start=i===paraIndex(from)?from.offset:0,end=i===paraIndex(to)?to.offset:a.length(p);
        if(a.textOffset(p,end)-a.textOffset(p,start)!==end-start)
          throw Error('개체가 포함된 선택은 그림으로 대체할 수 없습니다.');
      }
      target={kind:'caret',focus:copy(from)};
      erase=()=>a.remove(from,to);
    } else if(s.kind==='cells'&&change.replaceSelection) {
      if(!sameContainer(s.anchor,s.focus))throw Error('여러 셀을 한 그림으로 대체할 수 없습니다. 한 셀을 선택하세요.');
      const from={...s.focus,cellPara:0,offset:0},last={...from,cellPara:a.count(from)-1};
      const to={...last,offset:a.length(last)};
      a.validate(from);a.validate(to);a.assertTextOnly(from,to.cellPara);
      target={kind:'caret',focus:from};erase=()=>a.remove(from,to);
    }
    if(target.kind!=='caret'||(target.focus.kind==='cell'&&!change.replaceSelection))throw Error('본문·셀 입력 위치 또는 텍스트를 선택하세요.');
    pictureFile(change.file);dimension(change.width);dimension(change.height);
    const p=target.focus,f=change.file,placement=change.placement??'inline';
    if(!['inline','Square','TopAndBottom','BehindText','InFrontOfText'].includes(placement))throw Error('지원하지 않는 그림 배치입니다.');
    // Interaction owns one snapshot transaction around both operations. All
    // byte/size/target checks above complete before deleting selected text.
    // Old collaboration journals contain no anchor request and replay unchanged.
    const anchor=change.anchorAtParagraph&&p.kind==='body'&&placement!=='inline'
      ?newPictureAnchor(a,p.sec,p.para,change.width,change.height):undefined;
    return ()=>{erase?.();const cell=p.kind==='cell',r=a.call('insertPicture',p.sec,p.para,a.textOffset(p),cell?a.path(p):'[]',f.bytes,cell?change.width:f.naturalWidth*HU_PER_CSS_PX,cell?change.height:f.naturalHeight*HU_PER_CSS_PX,f.naturalWidth,f.naturalHeight,f.extension,'');
      // Core's documented cell path inserts a floating sibling of the host
      // table at that exact cell's paper position. Keep that actual object owner
      // and placement instead of converting it to a body-inline picture.
      const next:Selection={kind:'object',focus:{kind:'body',sec:p.sec,para:r.paraIdx,offset:0},control:r.controlIdx};
      // Hancom stores the wrap to restore when an inline picture is floated.
      // Set it once at insertion. Existing pictures keep their own wrap.
      const textWrap=placement==='inline'?'TopAndBottom':placement;
      if(!cell)a.call('setPictureProperties',p.sec,r.paraIdx,r.controlIdx,JSON.stringify({
        width:change.width,height:change.height,treatAsChar:placement==='inline',textWrap,...anchor,
      }));
      const after=selectedPicture(a,next).props;
      if(after.width!==change.width||after.height!==change.height||
         after.treatAsChar!==(cell?false:placement==='inline')||(!cell&&after.textWrap!==textWrap))
        throw Error('삽입 그림 속성 재조회 실패');
      // A mixed text/table host can expose a Core control-offset round-trip
      // failure. Verify before committing this cell transaction; do not leave
      // deleted text or an unsavable picture when the existing Core rejects it.
      if(cell)a.exportChecked();
      return next;};
  }
  const r=selectedPicture(a,s),p=r.props;
  const options=pictureEditOptions(p);
  if(r.cellPath&&change.action==='resize-frame')throw Error('셀 그림의 기준 위치를 이동할 수 없습니다. 오른쪽·아래쪽 손잡이를 사용하세요.');
  if(change.action==='delete') {
    if(r.cellPath)return prepareObjectCut(a,s,selectedCellPictureForRemoval(a,s));
    const before = s.focus;
    let offset = 0;
    if (before.kind === "body" && p.treatAsChar) {
      const anchor = a.inlinePictures(before).find(picture => picture.controlIndex === r.control);
      if (!anchor) throw Error("선택한 그림의 본문 위치를 확인할 수 없습니다.");
      offset = anchor.offset;
    }
    const focus = {...before, offset};
    return () => {
      a.call('deletePictureControl',r.sec,r.para,r.control);
      a.validate(focus);
      return {kind:'caret',focus};
    };
  }
  if(change.action==='replace') {
    pictureFile(change.file);const f=change.file;
    // Core retains the source crop plane. Re-read every property including
    // rotation, flips and all four crop insets before committing the edit.
    if(!options.replace)throw Error('보호되거나 외부 파일에 연결된 그림은 교체할 수 없습니다.');
    const path=r.cellPath??'[]';
    const old=a.doc.getControlImageData(r.sec,r.para,path,r.control);
    if(old.length===f.bytes.length&&old.every((v,i)=>v===f.bytes[i]))return;
    return ()=>{
      a.call('assignPictureImage',r.sec,r.para,path,r.control,f.bytes,f.naturalWidth,f.naturalHeight,f.extension);
      const bytes=a.doc.getControlImageData(r.sec,r.para,path,r.control), after=selectedPicture(a,s).props;
      if(bytes.length!==f.bytes.length||bytes.some((v,i)=>v!==f.bytes[i])||
        Object.keys(p).some(key=>after[key]!==p[key]))
        throw Error('그림 교체 후 내용이나 배치가 달라져 취소했습니다.');
      a.exportChecked();
      return copy(s);
    };
  }
  const verifyRetained= (requested:Record<string,unknown>, after:Record<string,unknown>)=>{
    if(Object.entries(requested).some(([key,value])=>after[key]!==value) ||
       ((r.cellPath||p.rotationAngle) && Object.keys(p).some(key=>!Object.hasOwn(requested,key)&&after[key]!==p[key])))
      throw Error('그림 속성이나 기존 배치를 유지할 수 없어 변경을 취소했습니다.');
    if(r.cellPath||p.rotationAngle)a.exportChecked();
  };
  if(change.action==='resize-frame'){
    const {box,width,height,dx,dy}=change;
    dimension(width);dimension(height);
    if(p.sizeProtect||p.treatAsChar||!pictureCanvasPlacement(p).handles
      || ![dx,dy].every(Number.isSafeInteger)
      || (dx!==0&&dx!==p.width-width)||(dy!==0&&dy!==p.height-height))
      throw Error('그림의 크기 또는 배치 기준이 변경되었습니다. 다시 선택하세요.');
    const current=pictureLayoutBoxes(a,box.page).find(b=>b.sec===r.sec&&b.para===r.para&&b.control===r.control);
    if(!current||JSON.stringify(box)!==JSON.stringify(current))
      throw Error('그림 위치가 변경되었습니다. 다시 선택하세요.');
    const horzOffset=p.horzOffset+dx,vertOffset=p.vertOffset+dy;
    if(![horzOffset,vertOffset].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=2147483647))
      throw Error('현재 배치 기준의 시작점 밖에는 놓을 수 없습니다.');
    const next={width,height,horzOffset,vertOffset};
    return ()=>{
      a.call('setPictureProperties',r.sec,r.para,r.control,JSON.stringify(next));
      const props=selectedPicture(a,s).props;
      const painted=pictureLayoutBoxes(a,box.page).find(b=>b.sec===r.sec&&b.para===r.para&&b.control===r.control);
      verifyRetained(next,props);
      if(!painted
        ||Math.abs(painted.x-box.x-dx/HU_PER_CSS_PX)>.11||Math.abs(painted.y-box.y-dy/HU_PER_CSS_PX)>.11)
        throw Error('그림의 표시 위치가 요청과 달라 원래 크기와 위치를 복원했습니다.');
      return copy(s);
    };
  }
  if(change.action!=='properties')throw Error('지원하지 않는 그림 명령입니다.');
  const props:Record<string,unknown>={};
  for(const [key,value]of Object.entries(change)){
    if(key==='action')continue;
    if(!options.placement&&!['description','width','height'].includes(key))
      throw Error('보호된 그림의 배치를 변경할 수 없습니다.');
    const isMargin = ['outerMarginLeft','outerMarginRight','outerMarginTop','outerMarginBottom'].includes(key);
    if(isMargin && (typeof value!=='number' || !Number.isInteger(value) || value<0 || value>32767))throw Error('그림 바깥 여백 값을 확인하세요.');
    const coordinate = key==='horzOffset' || key==='vertOffset';
    const choice = Object.hasOwn(picturePositionChoices,key);
    if(coordinate || choice){
      if(change.treatAsChar ?? p.treatAsChar)throw Error('떠 있는 그림에서 위치를 변경하세요.');
      if(coordinate && (typeof value!=='number'||!Number.isInteger(value)||value < -2147483648||value > 2147483647))throw Error('그림 위치 값을 확인하세요.');
      if(choice && !(picturePositionChoices[key as keyof typeof picturePositionChoices] as readonly unknown[]).includes(value))throw Error('그림 위치 기준을 확인하세요.');
    }
    if(!isMargin && !coordinate && !choice && !['width','height','treatAsChar','textWrap','description'].includes(key))throw Error('지원하지 않는 그림 속성입니다.');
    if(key==='width'||key==='height'){dimension(value as number);if(!options.resize)throw Error('크기가 보호된 그림입니다.');}
    if(key==='treatAsChar'&&typeof value!=='boolean')throw Error('잘못된 그림 배치입니다.');
    if(key==='textWrap'&&!isBodyTextWrap(value))throw Error('지원하지 않는 본문 배치입니다.');
    if(key==='description'){
      if(typeof p.description!=='string')throw Error('현재 그림의 개체 설명문을 조회할 수 없습니다. 원본을 유지합니다.');
      if(typeof value!=='string'||Array.from(value).some(c=>{const n=c.codePointAt(0)!;return !(n===9||n===10||n===13||n>=32&&n<=0xd7ff||n>=0xe000&&n<=0xfffd||n>=0x10000&&n<=0x10ffff);}))throw Error('개체 설명문에 저장할 수 없는 문자가 있습니다.');
    }
    if(p[key]!==value)props[key]=value;
  }
  if(!Object.keys(props).length)return;
  return ()=>{
    if(r.cellPath)a.call('setCellPicturePropertiesByPath',r.sec,r.para,r.cellPath,r.control,JSON.stringify(props));
    else a.call('setPictureProperties',r.sec,r.para,r.control,JSON.stringify(props));
    verifyRetained(props,selectedPicture(a,s).props);
    return copy(s);
  };
}
