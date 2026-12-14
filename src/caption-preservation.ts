import { bodyParagraphIndex,bodyParagraphOwners} from './body-paragraph-owners.js';
import type {RhwpAdapter} from './adapter.js';
export type CaptionTarget={kind:'table'|'picture'|'shape';sec:number;para:number;control:number};
export function captionView(a:RhwpAdapter,t:CaptionTarget){
 return captionViewWithOwners(a,t,()=>a.readModel('getObjects'),()=>a.readModel('getControls'));
}
function captionViewWithOwners(a:RhwpAdapter,t:CaptionTarget,objects:()=>any[],owners:()=>any[]){
 if(!t||!['picture','table','shape'].includes(t.kind)||![t.sec,t.para,t.control].every(n=>Number.isSafeInteger(n)&&n>=0))throw Error('캡션 소유 위치를 확인하세요.');
 a.validate({kind:'body',sec:t.sec,para:t.para,offset:0});const global = bodyParagraphIndex(a, t);
 const object=objects().find(o=>o.para===global&&o.controlIndex===t.control);
 const owner=owners().find(o=>o.list===0&&o.para===global&&o.controlIndex===t.control);
 if(!object||object.kind!==t.kind||!owner)throw Error('선택한 캡션 개체가 변경되었습니다.');
 const props=a.call(t.kind==='table'?'getTableProperties':t.kind==='picture'?'getPictureProperties':'getShapeProperties',t.sec,t.para,t.control);
 if(t.kind==='shape'&&(typeof props.tbVerticalAlign!=='string'||!Object.hasOwn(props,'roundRate')))throw Error('그룹·중첩·일반 도형의 캡션은 아직 연결되지 않았습니다.');
 if(typeof props.hasCaption!=='boolean')throw Error('실제 캡션 상태를 조회할 수 없습니다.');
 // Core's existing table-caption sentinel and Picture-caption owner are API
 // addresses, never fake cell selections. A caption keeps its real object owner.
 const cell=t.kind==='table'?65534:t.kind==='shape'?1:0;
 const count=props.hasCaption?a.doc.getCellParagraphCount(t.sec,t.para,t.control,cell):0;
 if(!Number.isSafeInteger(count)||count<0||count>256||props.hasCaption&&count===0)throw Error('캡션 문단을 확인할 수 없습니다.');
 const paragraphs=Array.from({length:count},(_,i)=>{const n=a.doc.getCellParagraphLength(t.sec,t.para,t.control,cell,i),text=a.doc.getTextInCell(t.sec,t.para,t.control,cell,i,0,n);if([...text].length!==n)throw Error('캡션 문자 범위가 일치하지 않습니다.');return{text,properties:a.call('getCellParaPropertiesAt',t.sec,t.para,t.control,cell,i),chars:[...text].map((_,offset)=>a.call('getCellCharPropertiesAt',t.sec,t.para,t.control,cell,i,offset))};});
 return{target:{...t},cell,props,locked:!!owner.props?.Lock,paragraphs};
}
export function captionCatalog(a:RhwpAdapter,objects=a.readModel('getObjects')){
 const body=bodyParagraphOwners(a);
 let owners:any[]|undefined;
 return objects.flatMap(({kind,para,controlIndex})=>{
   if(kind!=='shape' && kind!=='table' && kind!=='picture') return [];
   const p=body[para];
   if(kind==='shape'){
     const v=a.readModel('getShapeProperties',p.sec,p.para,controlIndex);
     if(typeof v.tbVerticalAlign!=='string'||!Object.hasOwn(v,'roundRate')) return [];
   }
   const view=captionViewWithOwners(a,{...p,kind,control:controlIndex},()=>objects,()=>owners??=a.readModel('getControls'));
   return view.props.hasCaption?[view]:[];
 });
}
