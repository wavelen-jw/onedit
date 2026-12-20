import {cellBlock,selectedBlockCells,uniqueCells} from './cell-block-scope.js';
import {bodyParagraphIndex} from './body-paragraph-owners.js';
import {adjacentBodyObject,assertInlineTableRemoval,wholeBodySection,crossSectionTextSegments} from './body-selection.js';
import {bodyRangeEdit,fitsTextStream} from './command-transaction.js';
import {maxCommandBytes} from './command-payload.js';
import {recaptureCut,releaseFormat} from './command-clipboard.js';
import {transferable,type TransferIntent} from './command-transfer.js';
import {EditGraph,changes,inspectEntities,selectionIds,trackEntities,type ChangeRecord} from './edit-entities.js';
import {reconcileFields,refreshRuns} from './edit-fields.js';
import {bindMatches,drawingAddress,drawingSelection,drawingTarget,packCommand,unpackCommand,validPayload} from './live-objects.js';
// Editor commands travel as bounded intent and stable flow anchors. Neither
// native style identifiers nor document bytes are accepted from a participant.
import type {HwpDocument as Doc} from '../development/core/rhwp.js';
import {prepareShapeSize} from './shapes.js';
import {previewSharedTrackBoundary} from './table-track-resize.js';
import {sameTrackPlan} from './table-track-receipt.js';
import {Interaction} from './interaction.js';
import {RhwpAdapter} from './adapter.js';
import type {LiveCommand as Command} from './live-model.js';
import {applyGripMove,type NestedDrop} from './object-handles.js';
import {samePosition,sameTable,isTextRangeFormatCommand,type Position,type Selection,type Props} from './model.js';
import {charKeys,paraKeys,metricKeys,validTabStop} from './formatting.js';
import {resolveCharacterAlias} from './character-style-commands.js';
import {Flow,change,fieldKey,verifyRich,read,row,tableCells,tableContains,cellAccess,pathFor,type Keys} from './live-flow.js';
import {Model,operation,value,anchoredEdit,hostText,boundary,graphemeStops,must,textLength,type Seed,type RichSeed,type EditorAction,type Action,type Write} from './live-model.js';

export type Frame={model:Model,flow:Flow};
export type Origin={keys:Keys,seed:Seed,styles:RichSeed};
export const startFrame=(o:Origin):Frame=>({model:new Model(o.seed,o.styles),flow:new Flow(o.keys,o.seed)});
export const structural=(record?:ChangeRecord)=>!!record&&(record.added+record.retired+record.moved>0);
const cellCommand=(c:TransferIntent)=>['table-edit','table-split','clear-cells','table-object','cell','resize','cell-equal'].includes(c.type);
export const enhanced=(op:Action,m:Model)=>op.type==='edit'||(op.type==='write'?!!op.format||!!op.members:m.commands.has(op.group)||m.batches.has(op.group));
const refusal='공동편집에서 이 명령을 적용할 수 없습니다.';
const int=(v:unknown,min:number,max:number)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const only=(o:object,names:string[])=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).every(k=>names.includes(k));
function propsOk(props:Props,para=false){
  if(!props||Object.getPrototypeOf(props)!==Object.prototype||!Object.keys(props).length)return false;
  return Object.entries(props).every(([key,v])=>{
    if(para&&key==='tabStops')return Array.isArray(v)&&v.length<=128&&v.every(validTabStop);
    if(para&&/^borderGap[0-3]$/.test(key))return int(v,0,32767);
    if(key===(para?'paragraphBackground':'characterBackground'))return color(v);
    if(new RegExp('^'+(para?'border':'charBorder')+'(Left|Right|Top|Bottom)\\.(color|width|type)$').test(key))return edgeValue(key,v);
    if(!para&&/^(ratios|spacings|relativeSizes|charOffsets)Language[0-6]$/.test(key))
      return /^(ratios|relativeSizes)/.test(key)?int(v,1,200):int(v,-100,100);
    if(!para&&metricKeys.some(k=>k===key))return Array.isArray(v)&&v.length===7&&
      v.every(n=>key==='ratios'||key==='relativeSizes'?int(n,1,200):int(n,-100,100));
    if(!para&&/^(fontFamily|fontLanguage[0-6])$/.test(key))
      return typeof v==='string'&&v.length>0&&v.length<=128&&!/[\u0000-\u001f<>"\\]/.test(v);
    if(para&&key==='spacingUnitScale')return v===1;
    if(!(para?paraKeys:charKeys).includes(key))return false;
    if(key==='alignment')return typeof v==='string'&&['left','center','right','justify','distribute','split'].includes(String(v));
    if(key==='lineSpacingType')return typeof v==='string'&&['Percent','Fixed','Minimum','SpaceOnly'].includes(String(v));
    if(key==='lineSpacing')return int(v,1,props.lineSpacingType&&props.lineSpacingType!=='Percent'?200000:1000);
    if(key==='fontSize')return int(v,100,20000);
    if(key==='underlineType')return typeof v==='string'&&['None','Top','Bottom'].includes(String(v));
    if(key.endsWith('Color'))return typeof v==='string'&&/^(#[0-9a-f]{6}|none)$/i.test(v);
    if(['marginLeft','marginRight','indent','spacingBefore','spacingAfter'].includes(key))return int(v,-200000,200000);
    if(['headType','numberingId','paraLevel','tabStops'].includes(key))return false;
    if(['koreanBreakUnit','englishBreakUnit','verticalAlign'].includes(key))return typeof v==='string'&&/^[a-zA-Z]{1,24}$/.test(v);
    if(['underlineShape','strikeShape','outlineType','shadowType','shadowOffsetX','shadowOffsetY','emphasisDot'].includes(key))
      return int(v,-100,255);
    return typeof v==='boolean';
  });
}

const color=(v:unknown)=>typeof v==='string'&&/^(#[0-9a-f]{6}|none)$/i.test(v);
const edgeValue=(k:string,v:unknown)=>k.endsWith('color')?v!=='none'&&color(v):int(v,0,k.endsWith('width')?15:3);
function cellStyle(c:Extract<Command,{type:'cell'}>){
  if(c.mergedVertical!==undefined&&(c.mergedVertical!==true||c.cellScope||c.borders||
    !only(c.props,['verticalAlign'])||!int(c.props.verticalAlign,0,2)))return false;
  if(c.placement!==undefined&&!only(c.placement,['treatAsChar','pageBreak','textWrap']))return false;
  if(c.cellScope!==undefined&&c.cellScope!=='block'&&c.cellScope!=='physical')return false;
  const b=c.borders;
  if(b&&(!only(b,['edges','style','preset'])||!Array.isArray(b.edges)||b.edges.length>6||
    !only(b.style,['type','width','color'])||!Object.entries(b.style).every(([k,v])=>edgeValue(k,v))))return false;
  return c.props&&Object.getPrototypeOf(c.props)===Object.prototype&&Object.entries(c.props).every(([k,v])=>{
    if(k==='background')return color(v);
    if(k==='applyInnerMargin')return typeof v==='boolean';
    if(k==='verticalAlign')return int(v,0,2);
    if(/^padding(Left|Right|Top|Bottom)$/.test(k))return int(v,0,32767);
    return /^border(Left|Right|Top|Bottom|InsideH|InsideV)\.(type|color|width)$/.test(k)&&edgeValue(k,v);
  });
}
function allowed(c:TransferIntent){
  if(!transferable(c)||!validPayload(c))return false;
  // Unlike the root/field grammar, these are the actual shared resource
  // limits and constraints on open-ended property dictionaries.
  switch(c.type){
    case 'cell':return cellStyle(c);
    case 'paragraph-list':return !c.props||propsOk(c.props,true);
    case 'char':case 'paragraph':return propsOk(c.props,c.type==='paragraph');
    case 'table-edit':return c.count===undefined||int(c.count,1,100);
    case 'table-split':return int(c.rows,1,16)&&int(c.cols,1,16)&&c.rows*c.cols>1;
    case 'insert-table':return int(c.rows,1,20)&&int(c.cols,1,20)&&c.rows*c.cols<=100&&
      (c.widthHu===undefined||int(c.widthHu,1,1000000));
    case 'resize':return int(c.width,-1000000,1000000)&&int(c.height,-1000000,1000000);
    default:return true;
  }
}
// A text splice can only operate inside one admitted flow. The ordinary
// editor owns page/column boundaries, whole-body deletion and longer ranges.
// This predicate is evaluated on both the sending and replaying documents.
export function requiresTransaction(a:RhwpAdapter,flow:Flow,c:Pick<TransferIntent,'type'> & {backward?:boolean;text?:string},s:Selection){
  const name=flow.name(s.focus),field=name&&flow.byName.get(name);
  if(field&&field.fragment&&s.focus.kind==='cell'){
    if(c.type==='break'||c.text&&/[\r\n]/.test(c.text))return true;
    if(s.kind==='text'&&s.anchor.kind==='cell'&&s.anchor.cellPara!==s.focus.cellPara)return true;
    if(c.type==='delete'&&s.kind==='caret'){
      const index=flow.index(name!,s.focus);
      return c.backward?s.focus.offset===0&&index>0:
        s.focus.offset===field.lengths[index]&&index+1<field.starts.length;
    }
  }
  if(s.kind==='text'){
    if(c.type==='delete'&&wholeBodySection(a,s))return true;
    const key=flow.name(s.focus);
    return !key||key!==flow.name(s.anchor)||Math.abs(flow.offset(key,s.focus)-flow.offset(key,s.anchor))>1024;
  }
  if(s.kind!=='caret'||s.focus.kind!=='body')return false;
  if(!name&&hostText(c))return true;
  if(c.type!=='delete')return false;
  const p=s.focus;
  if(c.backward?p.offset!==0:p.offset!==a.length(p))return false;
  const adjacent={...p,para:p.para+(c.backward?-1:1),offset:0};
  return flow.name(p)!==flow.name(adjacent);
}
// A structural replacement replays in separate native documents. Only the
// author knows their pending character style, just like an ordinary write.
const usesTyping=(type:string)=>type==='insert'||type==='break'||type==='paste';
export function editAction(i:Interaction,s:Selection,c:Command,f:Frame,actor:string,id:string,cut?:EditorAction['cut']):EditorAction{
  // The focus of a find panel may be anywhere, including a table host.
  // Use the first consumed hit as the journal anchor for a bulk operation.
  if(c.type==='replace-matches'&&c.mode!=='one'){
    must(c.matches.length,'STALE_TARGET');
    s={kind:'caret',focus:c.matches[0].start};
  }
  if(c.type==='bold')c={type:'char',props:{bold:i.formatState('char',s).bold!==true}};
  if(c.type==='underline'||c.type==='script'||c.type==='toggle-char')c=resolveCharacterAlias(c,()=>i.formatState('char',s));
  const whole=bodyRangeEdit(c)&&wholeBodySection(i.adapter,s);
  const childRemoval=c.type==='delete'&&c.confirmedCellTable!==undefined&&s.kind==='caret'&&s.focus.kind==='cell'&&
    s.afterCellTable===(c.backward?c.confirmedCellTable:undefined);
  const address=(p:Position)=>{
    const target=f.flow.name(p);
    if(!target&&p.kind==='body'&&(whole||hostText(c)&&
      (s.kind==='caret'||s.kind==='text'&&s.anchor.sec===s.focus.sec&&s.anchor.para===s.focus.para)))
      return {target:'@body',offset:p.offset};
    if(!target&&childRemoval)return {target:'@carrier',offset:p.offset};
    if(!target&&p.kind==='cell'&&(s.kind==='table'||s.kind==='cells')&&(c.type==='move-grip'||cut))
      return {target:'@carrier',offset:p.offset};
    must(target,'해당 위치는 공동편집 중 읽기 전용입니다.');
    return {target,offset:f.flow.offset(target,p)};
  };
  if(c.type==='shape-size')prepareShapeSize(i.adapter,s,c.change);
  const graphic=s.kind==='object'||s.kind==='objects'||s.focus.kind==='cell'&&s.focus.textbox;
  const drawing=graphic?drawingAddress(i.adapter,inspectEntities(i.adapter.doc,f),s):undefined;
  must(drawing||(s.kind==='text'&&s.cellParagraphTable===undefined)||s.kind==='cells'||s.kind==='table'||
    (s.kind==='caret'&&s.afterBodyTable===undefined&&(s.afterCellTable===undefined||childRemoval)&&s.tableContinuation===undefined),refusal);
  let edge:EditorAction['edge'];
  if(c.type==='resize'&&c.nativeEdge){
    const {nativeEdge:e,nativeEdgePlan,...rest}=c;
    if(e.sharedTrackPreview){
      const preview=previewSharedTrackBoundary(i.adapter,e,c.width||c.height);
      must(preview.delta!==0&&sameTrackPlan(preview.plan,nativeEdgePlan),refusal);
    }
    edge={owner:address(e.owner),page:e.page,boundary:e.boundary,axis:e.axis,intent:e.intent,
      ...(e.sharedTrackPreview?{preview:true}:{}),...(e.rangeEnd?{end:address(e.rangeEnd)}:{})};
    c=rest;
  }
  const op:EditorAction={type:'edit',actor,id,base:f.model.seen.size,group:id,...(drawing?{drawing,target:drawingTarget,offset:0}:address(s.focus)),kind:s.kind,
    command:JSON.parse(JSON.stringify(packCommand(c,i.adapter,()=>inspectEntities(i.adapter.doc,f),f.flow))),...(cut?{cut}:{}),...(edge?{edge}:{}),...(!drawing&&'anchor' in s?{anchor:address(s.anchor)}:{}),...(s.kind==='cells'?{phase:s.phase}:{})};
  if(usesTyping(c.type)&&Object.keys(i.typing).length)op.typing=structuredClone(i.typing);
  must(allowed(op.command),refusal);
  must(new TextEncoder().encode(JSON.stringify(op)).length<=maxCommandBytes,'공동편집의 개체 전송 한도를 초과합니다.');
  if(op.target==='@body'||op.anchor?.target==='@body'||op.target==='@carrier'||op.anchor?.target==='@carrier'||f.model.rebased.has(op.target)||op.anchor&&f.model.rebased.has(op.anchor.target))
    op.pin=selectionIds(inspectEntities(i.adapter.doc,f),s);
  return op;
}

// Selecting a table by its handle also selects cells whose text flow is
// unavailable because the cell hosts another table. Require an admitted leaf
// in every branch. This never grants a text cursor in a control paragraph.
function wholeField(f:Frame,p:Position){
  const name=f.flow.name(p);
  return !!name&&!f.flow.byName.get(name)!.fragment;
}
function tableCarrier(d:Doc,f:Frame,g:EditGraph,p:Position):boolean{
  if(p.kind!=='cell'||p.textbox||!cellAccess(d,p))return false;
  const host=g.paragraph(p)?.parent;
  if(!host||host.kind!=='c'||!host.children.some(n=>n.children.length))return false;
  return host.children.every(para=>!para.children.length?!!para.position&&!!f.flow.name(para.position):
    para.children.every(t=>t.kind==='t'&&t.children.length>0&&
    t.children.every(cell=>!!cell.position&&(wholeField(f,cell.position)||tableCarrier(d,f,g,cell.position)))));
}

// Only genuine picture or table owners qualify. A failed text admission
// (a field, an explicit tab, a long or locked paragraph) is NOT authority
// to replay arbitrary text at an unverified raw offset.
function editableBodyHost(a:RhwpAdapter,f:Frame,g:EditGraph,p:Extract<Position,{kind:'body'}>){
  const owner=g.paragraph(p),n=bodyParagraphIndex(a,p);
  if(!owner?.children.length)return false;
  const controls=a.readModel('getControls').filter(c=>c.list===0&&c.para===n&&c.ctrlId!=='secd'&&c.ctrlId!=='cold');
  return controls.length===owner.children.length&&controls.every(c=>{
    const object=g.object(p.sec,p.para,c.controlIndex);
    if(!object||c.props?.Lock)return false;
    if(object.kind==='i')return c.ctrlId==='gso'&&c.userDesc==='그림';
    return c.ctrlId==='tbl'&&object.kind==='t'&&object.children.length>0&&object.children.every(cell=>
      !!cell.position&&(wholeField(f,cell.position)||tableCarrier(a.doc,f,g,cell.position)));
  });
}

function resolve(f:Frame,op:EditorAction,d:Doc,graph:EditGraph,projecting:boolean):Selection{
  must(only(op,['type','actor','id','base','group','kind','command','target','offset','anchor','phase','edge','drawing','record','pin','committed','hostReceipt','batch','fitColumn','cut','typing'])&&allowed(op.command),refusal);
  if(op.typing!==undefined)must(usesTyping(op.command.type)&&transferable({type:'char',props:op.typing})&&propsOk(op.typing),'INVALID_STYLE');
  if(op.cut!==undefined)must(op.command.type==='delete'&&!op.command.backward&&!op.drawing&&
    (op.cut==='block'&&op.kind==='cells'||op.cut==='parent'&&op.kind==='table'),refusal);
  const childRemoval=op.command.type==='delete'&&op.command.confirmedCellTable!==undefined;
  if(childRemoval)must(op.kind==='caret'&&op.target==='@carrier'&&!op.anchor&&!op.drawing&&!op.cut,refusal);
  if(op.drawing){
    must(!op.anchor&&!op.edge&&!op.phase,refusal);
    if(op.kind==='caret'||op.kind==='text'){
      must(['insert','delete','break'].includes(op.command.type)||isTextRangeFormatCommand(op.command.type),refusal);
      return drawingSelection(new RhwpAdapter(d),graph,op);
    }
    must(['move-grip','control-key','control-offset','textbox-edit','delete','cut-object','shape-size',
      'object-group','object-ungroup','picture'].includes(op.command.type)&&
      !(op.command.type==='picture'&&op.command.change.action==='insert'),refusal);
    return drawingSelection(new RhwpAdapter(d),graph,op);
  }
  must(!['object','objects'].includes(op.kind)&&
    !['cut-object','shape-size','textbox-edit','object-group','object-ungroup'].includes(op.command.type)&&
    !(op.command.type==='picture'&&op.command.change.action!=='insert'),refusal);
  const point=(k:string,n:number,id?:string,within?:number,pin?:string)=>{
    if(k==='@body'){
      const p=pin&&graph.ids.get(pin)?.position;
      const a=new RhwpAdapter(d);
      must(p&&p.kind==='body'&&!f.flow.name(p)&&int(n,0,a.length(p)),'STALE_TARGET');
      const pos={...p,offset:n};
      must(op.kind==='text'||op.kind==='caret'&&!op.anchor,'STALE_TARGET');
      must(editableBodyHost(a,f,graph,pos),'해당 위치는 공동편집 중 읽기 전용입니다.');
      a.assertEditable(pos);
      if(op.kind==='caret'&&op.command.type==='delete'){
        const start=n-Number(op.command.backward);
        must(start>=0&&start<a.length(pos),'STALE_TARGET');
        const hit=adjacentBodyObject(a,pos,op.command.backward);
        if(hit?.table)assertInlineTableRemoval(a,hit.start,hit.control);
      }
      return pos;
    }
    if(k==='@carrier'){
      const p=pin&&graph.ids.get(pin)?.position;
      must(p&&p.kind==='cell'&&(childRemoval||
        (op.kind==='table'||op.kind==='cells')&&(op.command.type==='move-grip'||op.cut))&&
        !f.flow.name(p)&&tableCarrier(d,f,graph,p),'STALE_TARGET');
      const a=new RhwpAdapter(d);
      must(int(n,0,a.length(p)),'STALE_TARGET');
      const pos={...p,offset:n};
      a.validate(pos);a.assertEditable(pos);
      return pos;
    }
    must(typeof k==='string'&&f.model.fields.has(k),'STALE_TARGET');
    const v=f.model.visible(k);
    if(projecting&&id&&within!==undefined){
      const current=graph.ids.get(id)?.position;
      must(current&&f.flow.name(current)===k,'DEPENDENT_EDIT');
      n=f.flow.offset(k,{...current,offset:within});
    }
    must(int(n,0,v.length)&&boundary(v,n),'STALE_TARGET');
    return f.flow.point(k,n);
  };
  const focus=point(op.target,op.offset,op.record?.focus,op.record?.within,op.pin?.focus);
  const e=op.edge;
  if(e!==undefined){
    must(op.command.type==='resize'&&only(e,['owner','end','page','axis','intent','boundary','preview'])&&
      int(e.page,0,100000)&&int(e.boundary,0,65535)&&['column','row'].includes(e.axis)&&
      ['internalBoundary','cellRowBoundary','localRowBoundary','outerBoundary','firstObjectOutline'].includes(e.intent)&&
      (e.preview===undefined||e.preview===true),refusal);
    for(const a of e.end===undefined?[e.owner]:[e.owner,e.end])
      must(only(a,['target','offset'])&&sameTable(point(a.target,a.offset),focus),refusal);
  }
  if(op.kind==='caret')return op.command.type==='delete'&&op.command.backward&&childRemoval
    ?{kind:'caret',focus,afterCellTable:op.command.confirmedCellTable}:{kind:'caret',focus};
  if(op.kind==='table'&&focus.kind==='cell')return {kind:'table',focus};
  must(op.anchor&&only(op.anchor,['target','offset']),'STALE_TARGET');
  const anchor=point(op.anchor.target,op.anchor.offset,op.record?.anchor,op.record?.anchorWithin,op.pin?.anchor);
  if(op.kind==='cells'&&anchor.kind==='cell'&&focus.kind==='cell'&&sameTable(anchor,focus)&&
      op.phase&&(op.phase===1||op.phase===2||op.phase===3))return {kind:'cells',anchor,focus,phase:op.phase};
  must(op.kind==='text'&&(op.target===op.anchor.target||
    (focus.kind==='body'&&anchor.kind==='body'&&(focus.sec===anchor.sec||
      op.command.type==='delete'||op.command.type==='paste'&&!op.command.structured&&!op.command.markdown&&!op.command.html))),'STALE_TARGET');
  return {kind:'text',anchor,focus};
}

// Restrict the replay surface to the very same editable text containers that
// were admitted at opening. A track operation may change every cell in a grid.
export function affected(f:Frame,op:EditorAction,d:Doc,before=inspectEntities(d,f),projecting=false){
  const s=resolve(f,op,d,before,projecting),p=s.focus,cmd=op.command;
  const ids=selectionIds(before,s);
  if(op.pin!==undefined)must(only(op.pin,['focus','anchor'])&&op.pin.focus===ids.focus&&op.pin.anchor===ids.anchor,'STALE_TARGET');
  if(op.committed!==undefined){
    const c=op.committed;
    must(op.record&&only(c,['scope','effect','changed'])&&int(c.changed,0,200000)&&
      [c.scope,c.effect].every(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)),'TRANSACTION_MISMATCH');
  }
  if(op.record!==undefined){
    const r=op.record;
    must(only(r,['v','focus','within','anchor','anchorWithin','added','retired','changed','moved','scope','effect','owners','inputs','checkCopy'])&&r.v===1&&
      r.focus===ids.focus&&r.within===p.offset&&r.anchor===ids.anchor&&
      r.anchorWithin===('anchor' in s?s.anchor?.offset:undefined)&&typeof r.checkCopy==='boolean'&&[r.added,r.retired,r.changed,r.moved].every(n=>int(n,0,200000))&&
      (r.inputs===null||typeof r.inputs==='string'&&/^[a-f0-9]{64}$/.test(r.inputs))&&
      [r.scope,r.effect,r.owners].every(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)),'STALE_TARGET');
  }else if(f.model.rebased.has(op.target)||op.anchor&&f.model.rebased.has(op.anchor.target)){
    // Legacy position-only requests cannot prove which grid they addressed.
    // Trusted local preparation attaches its selection before the first run.
    must(op.pin,'STALE_TARGET');
  }
  const targets=new Set<string>([op.target]);
  let nestedDrop:NestedDrop|undefined;
  if(cmd.type==='move-grip'){
    if(cmd.inline==='cell'){
      const {to,dx,dy}=cmd;
      const host=before.ids.get(to.id),position=host?.position;
      must(s.kind==='table'&&s.focus.ancestors?.length&&host?.kind==='p'&&host.stamp===to.stamp&&
        position?.kind==='cell'&&!position.textbox&&cellAccess(d,position)&&!tableContains(s.focus,position),'STALE_TARGET');
      const a=new RhwpAdapter(d),dest=f.flow.name(position);
      must(int(to.offset,0,a.length(position))&&(dest||tableCarrier(d,f,before,position)),'STALE_TARGET');
      nestedDrop={position:{...position,offset:to.offset},dx,dy};
      a.validate(nestedDrop.position);a.assertEditable(nestedDrop.position);
      if(dest)targets.add(dest);
    }else must(s.kind==='object'&&!s.textbox&&s.focus.kind==='body'||s.kind==='table'&&!s.focus.ancestors?.length,refusal);
    if(cmd.inline===true){
      const {target,offset}=cmd.to;
      must(f.model.fields.has(target)&&boundary(f.model.visible(target),offset)&&f.flow.point(target,offset).kind==='body','STALE_TARGET');
      targets.add(target);
    }
  }
  if(cmd.type==='replace-matches'){
    const rows=bindMatches(cmd,before,f.flow);
    const seen=new Map<string,Set<number>>();
    for(const {start,end} of rows){
      const k=f.flow.name(start)!;
      let stops=seen.get(k);
      if(!stops){stops=graphemeStops(f.model.visible(k));seen.set(k,stops)}
      must(stops.has(f.flow.offset(k,start))&&stops.has(f.flow.offset(k,end)),'STALE_TARGET');
      targets.add(k);
    }
    if(cmd.mode!=='one')must(s.kind==='caret'&&samePosition(s.focus,rows[0].start),'STALE_TARGET');
  }
  if(cmd.type==='fit-one-page'){
    // A reviewed fit is a whole-document change. No skipped paragraph,
    // object carrier or unrelated section may be included in it.
    must(!op.drawing&&d.getSectionCount()===1&&p.kind==='body',refusal);
    for(let para=0;para<d.getParagraphCount(0);para++){
      const k=f.flow.name({kind:'body',sec:0,para,offset:0});
      must(k,refusal);targets.add(k);
    }
  }
  if(cmd.type==='format-copy'){
    const pos=before.ids.get(cmd.sample.origin)?.position,src=pos&&f.flow.name(pos);
    must(src,'STALE_TARGET');targets.add(src);
  }
  if(op.drawing)return {s,targets,nestedDrop};
  const a=new RhwpAdapter(d);
  const rangeEdit=bodyRangeEdit(cmd);
  const whole=rangeEdit&&wholeBodySection(a,s);
  const bodyObject=op.target==='@body'&&hostText(cmd)&&(s.kind==='caret'||s.kind==='text'&&
    op.anchor?.target==='@body'&&ids.anchor===ids.focus);
  if(op.target==='@body'||op.anchor?.target==='@body')must(whole||bodyObject,refusal);
  if(bodyObject&&cmd.type==='paste')must(fitsTextStream(cmd.text),refusal);
  if(cmd.type==='insert'||cmd.type==='break'||cmd.type==='delete'&&s.kind!=='cells'&&s.kind!=='table'){
    must((s.kind==='caret'||s.kind==='text')&&(cmd.type==='break'&&cmd.soft||
      cmd.type==='delete'&&cmd.confirmedCellTable!==undefined||requiresTransaction(a,f.flow,cmd,s)),refusal);
    if(cmd.type==='insert')must(fitsTextStream(cmd.text),refusal);
    if(cmd.type==='delete'){
      if(bodyObject||cmd.confirmedCellTable!==undefined){
        for(const [key,item] of f.flow.byName)
          if(item.position.sec===p.sec&&item.position.para===p.para)targets.add(key);
      }else if(s.kind==='caret'&&p.kind==='body'){
        const adjacent={...p,para:p.para+(cmd.backward?-1:1),offset:0};
        if(adjacent.para>=0&&adjacent.para<a.count(p)){
          const k=f.flow.name(adjacent);must(k,refusal);targets.add(k);
        }
      }
    }
  }
  if(cmd.type==='clear-cells')must(s.kind==='cells'||s.kind==='table',refusal);
  if(cmd.type==='insert-table')must(
    s.kind==='caret'&&p.kind==='body'||
    (s.kind==='caret'||s.kind==='table'||s.kind==='cells')&&p.kind==='cell'&&!p.textbox&&
      cmd.widthHu===undefined&&!cmd.useEmptyBodyHost&&!cmd.htmlColumnWidthsHu,refusal);
  else if(cmd.type==='paste'||cmd.type==='textbox-insert'||cmd.type==='picture'||op.drawing){
    must(op.drawing||s.kind==='caret'||s.kind==='text'||cmd.type==='paste'&&(s.kind==='cells'||s.kind==='table'),refusal);
  }
  else if(cellCommand(cmd))must(p.kind==='cell',refusal);
  if(s.kind==='text'&&p.kind==='body'){
    const sections=crossSectionTextSegments(a,s)??[[p,s.anchor]];
    for(const [from,to] of sections)for(let n=Math.min(from.para,to.para);n<=Math.max(from.para,to.para);n++){
      const pos={...from,para:n,offset:0},k=f.flow.name(pos);
      if(k){targets.add(k);continue}
      // Deletion and replacement share the editor's body block logic.
      // A missing text owner is never a general-purpose target. Every cell
      // has to be accessible, including each nested table's leaves. The
      // editor separately validates controls and locks before any removal.
      must((bodyObject||rangeEdit&&s.anchor.sec===p.sec)&&pos.kind==='body'&&editableBodyHost(a,f,before,pos),
        rangeEdit?'보호된 셀이나 편집할 수 없는 개체가 포함되어 선택 범위를 변경하지 않았습니다.':
          '표나 개체를 포함한 본문 범위에는 이 명령을 적용할 수 없습니다.');
      for(const [key,item] of f.flow.byName)
        if(item.position.sec===pos.sec&&item.position.para===pos.para)targets.add(key);
    }
  }
  if(p.kind==='cell'&&cmd.type!=='insert-table'&&(cellCommand(cmd)||s.kind==='cells'||s.kind==='table')){
    // Commands may affect neighbouring tracks. Recheck all live siblings,
    // without turning a protected or control-bearing sibling into a target.
    for(const [k,{position:q}] of f.flow.byName)if(tableContains(p,q))targets.add(k);
    if(s.kind==='cells'||s.kind==='table'){
      const a=new RhwpAdapter(d);
      const cells=a.cells(p),anchor=s.kind==='cells'?s.anchor:p;
      must(anchor.kind==='cell',refusal);
      const start=cells.find(c=>c.cellIdx===anchor.cell),end=cells.find(c=>c.cellIdx===p.cell);
      must(start&&end,refusal);
      for(const c of cells){
        if(s.kind==='table'||(c.row<=Math.max(start.row,end.row)&&c.row+c.rowSpan>Math.min(start.row,end.row)&&
          c.col<=Math.max(start.col,end.col)&&c.col+c.colSpan>Math.min(start.col,end.col))){
          const current={...p,cell:c.cellIdx,cellPara:0};
          must(wholeField(f,current)||(cmd.type==='move-grip'||op.cut)&&tableCarrier(d,f,before,current),refusal);
        }
      }
    }
  }
  return {s,targets,nestedDrop};
}

// A temporary command context, not a second document. The outer transaction
// owns rollback and revision. Discard this context's regular undo immediately.
function native(a:RhwpAdapter,s:Selection,c:Command,flow:Flow,typing?:Props,cut?:EditorAction['cut'],nestedDrop?:NestedDrop){
  const i=new Interaction(a);
  try{
    i.finishSelection(s,typing);
    if(c.type==='move-grip'){
      const drop=c.inline==='cell'?nestedDrop:c.inline?flow.point(c.to.target,c.to.offset):c;
      if(!drop||'kind' in drop&&drop.kind==='cell')throw Error(refusal);
      applyGripMove(i,s,c.sourcePage,drop);
    }else i.execute(c,cut?recaptureCut(i,s,cut):
      c.type==='delete'&&c.confirmedCellTable!==undefined?i.capture():undefined);
    a.completeLocalBodyFlow();
    return {selection:i.selection,typing:i.typing,changed:a.revision!==0};
  }finally{if(c.type==='format-copy')releaseFormat(c.sample);i.history.clear()}
}

// Structural operations may renumber protected siblings but must not drop,
// unlock, edit, duplicate or reorder them. Native grid checks still apply.
function reserved(d:Doc,p:Position,graph:EditGraph){
  if(p.kind!=='cell'||p.textbox)return [];
  return tableCells(d).filter(c=>tableContains(p,c.p)&&!cellAccess(d,c.p)).map(({p:q,list})=>{
    const owner=graph.cells.get(fieldKey(q));
    must(owner?.parent,'PROTECTED_CELL');
    const props=JSON.parse(d.getCellOwnPropertiesByPath(q.sec,q.para,pathFor(q)));
    const lines=Array.from({length:list.paraCount},(_,i)=>read(d,row(q,i)));
    return {id:owner.id,parent:owner.parent.id,props:JSON.stringify(props),lines,
      protected:props.cellProtect&&!props.fieldName&&!props.editableInForm&&!props.textDirection,
      empty:lines.length===1&&!lines[0]&&owner.children.length===1&&!owner.children[0].children.length,
      row:list.row,col:list.col,rows:list.rowSpan,cols:list.colSpan};
  });
}

// Core copies protection into a blank slot in a new track. Keep every
// original locked owner in order and permit only such a new locked blank
// directly below/beside its template. Never admit it as a writable field.
function checkReserved(saved:ReturnType<typeof reserved>,next:ReturnType<typeof reserved>,
                       command:Command,before:EditGraph,owner:Position){
  const fail='PROTECTED_CELL';
  const original=new Map(saved.map(c=>[c.id,c]));
  const track=command.type==='table-edit'&&command.after===true&&command.count===1&&
    (command.operation==='row-add'||command.operation==='col-add')?command.operation:null;
  const table=owner.kind==='cell'?before.cells.get(fieldKey(owner))?.parent?.id:undefined;
  let i=0;
  for(const c of next){
    if(original.has(c.id)){
      const prior=saved[i++];
      must(prior?.id===c.id&&prior.parent===c.parent&&prior.props===c.props&&
        JSON.stringify(prior.lines)===JSON.stringify(c.lines),fail);
    }else{
      must(track&&table===c.parent&&!before.ids.has(c.id)&&c.empty&&c.protected&&
        saved.some(v=>v.parent===table&&v.protected&&v.props===c.props&&
          (track==='row-add'?c.row===v.row+v.rows&&c.rows===1&&c.col===v.col&&c.cols===v.cols:
            c.col===v.col+v.cols&&c.cols===1&&c.row===v.row&&c.rows===v.rows)),fail);
    }
  }
  must(i===saved.length,fail);
}

// Controls occupy logical positions but do not contribute to body text.
// Derive the only permitted change from the original text and the command,
// never from the output of Core or a client-supplied before/after string.
function hostChange(a:RhwpAdapter,s:Selection,c:Command,flow:Flow){
  const p=s.focus;
  if(p.kind!=='body'||(s.kind!=='caret'&&s.kind!=='text')||!hostText(c))return;
  const l=s.kind==='text'?s.anchor.offset:p.offset;
  let start=Math.min(l,p.offset),end=Math.max(l,p.offset);
  if(s.kind==='caret'&&c.type==='delete'){
    if(adjacentBodyObject(a,p,c.backward))return;
    if(c.backward)start--;else end++;
  }
  const from=a.textOffset(p,start),to=a.textOffset(p,end);
  must(end-start===to-from,'STALE_TARGET');
  const previous=read(a.doc,p),text=[...previous];
  must(from>=0&&to<=text.length,'STALE_TARGET');
  const replacement=c.type==='insert'||c.type==='paste'?c.text:'';
  const current=text.slice(0,from).join('')+replacement+text.slice(to).join('');
  const key='b'+p.sec+'_'+flow.base(p.sec,p.para);
  return {key,previous,current};
}

// Fit only a requested new column. Scale cumulative HU boundaries once
// so every row closes at its original right edge, including rounded tracks.
function columnFit(a:RhwpAdapter,p:Position){
  must(p.kind==='cell'&&!p.textbox,'FIT_COLUMN');
  const geometry=()=>{
    const cells=uniqueCells(a.cells(p));
    const widths=cells.map(c=>{
      const owner={...p,cell:c.cellIdx,cellPara:0,offset:0};
      must(cellAccess(a.doc,owner),'PROTECTED_CELL');
      return a.cellAppearanceProps(owner).width as number;
    });
    const total=cells.reduce((n,c,i)=>c.row===0?n+widths[i]:n,0);
    must(Number.isSafeInteger(total)&&total>0&&widths.every(w=>Number.isSafeInteger(w)&&w>0),'FIT_COLUMN');
    return {cells,widths,total};
  };
  const old=geometry();
  return ()=>{
    const {cells,widths,total}=geometry();
    must(cells.length>old.cells.length&&total>=old.total,'FIT_COLUMN');
    if(total===old.total)return;
    const edge=new Map<number,number>([[0,0]]);
    const target=cells.map((c,i)=>{
      const start=edge.get(c.col);
      must(start!==undefined,'FIT_COLUMN');
      const end=start+widths[i],at=c.col+c.colSpan;
      must(end<=total&&(!edge.has(at)||edge.get(at)===end),'FIT_COLUMN');
      edge.set(at,end);
      const next=Math.round(end*old.total/total)-Math.round(start*old.total/total);
      must(next>0,'FIT_COLUMN');
      return next;
    });
    const updates=JSON.stringify(cells.map((c,i)=>({cellIdx:c.cellIdx,widthDelta:target[i]-widths[i],heightDelta:0})));
    if(p.ancestors?.length)a.call('resizeTableCellsByPath',p.sec,p.para,pathFor(p),updates);
    else a.call('resizeTableCells',p.sec,p.para,p.control,updates);
    const fit=geometry();
    must(fit.total===old.total&&fit.cells.length===cells.length&&fit.cells.every((c,i)=>c.cellIdx===cells[i].cellIdx&&
      c.rowSpan===cells[i].rowSpan&&c.colSpan===cells[i].colSpan&&fit.widths[i]===target[i]),'FIT_COLUMN');
  };
}

export function executeEdit(d:Doc,frame:Frame,op:EditorAction,typing?:Props,replaying=false,projecting=false,verifyOrigin?:()=>void,component=false){
  const before=inspectEntities(d,frame);
  const {s,nestedDrop}=affected(frame,op,d,before,projecting);
  const f={flow:frame.flow,model:replaying?frame.model:frame.model.copy()};
  if(component)f.model.applyComponent(op);else f.model.apply(op);
  const local=new RhwpAdapter(d);
  let command=unpackCommand(local,op.command,s,before,f.flow);
  if(op.edge&&command.type==='resize'){
    const {owner,end,preview,...rest}=op.edge;
    const cell=(address:typeof owner)=>{
      const p=f.flow.point(address.target,address.offset);must(p.kind==='cell',refusal);return p;
    };
    const nativeEdge={...rest,owner:cell(owner),rangeEnd:end&&cell(end),sharedTrackPreview:preview};
    const plan=preview&&previewSharedTrackBoundary(new RhwpAdapter(d),nativeEdge,command.width||command.height);
    if(plan)must(plan.delta===(command.width||command.height)&&plan.plan,refusal);
    command={...command,nativeEdge,nativeEdgePlan:plan?.plan};
  }
  const host=op.target==='@body'&&(s.kind==='caret'||s.kind==='text'&&
    op.pin?.anchor===op.pin?.focus&&!wholeBodySection(local,s))?hostChange(local,s,command,f.flow):undefined;
  const saved=reserved(d,s.focus,before);
  if(op.fitColumn)must(op.hostReceipt&&command.type==='table-edit'&&command.operation==='col-add','FIT_COLUMN');
  const fit=op.fitColumn?columnFit(local,s.focus):undefined;
  const result=native(local,s,command,f.flow,usesTyping(command.type)?op.typing:typing,op.cut,nestedDrop);
  fit?.();
  if(!result.changed&&!replaying)return {...result,frame};
  const after=new EditGraph(d);
  trackEntities(before,after,op.id,command.type==='move-grip'?[s,result.selection]:undefined);
  if(saved.length)checkReserved(saved,reserved(d,s.focus,after),command,before,s.focus);
  const record=changes(d,before,after,s);
  if(host){
    const prior=before.paragraph(s.focus),next=after.paragraph(s.focus);
    const earlier=f.model.hostEdits.get(host.key);
    must(prior&&next&&prior.id===next.id&&prior.children.length===next.children.length&&
      !structural(record)&&prior.children.every((owner,n)=>owner.id===next.children[n].id&&owner.stamp===next.children[n].stamp)&&
      (!earlier||earlier.current===host.previous)&&read(d,s.focus)===host.current,'TRANSACTION_MISMATCH');
    const initial=earlier?.initial??host.previous;
    if(initial===host.current)f.model.hostEdits.delete(host.key);
    else f.model.hostEdits.set(host.key,{initial,current:host.current});
    record.checkCopy=true;
  }
  if(!op.record)op.record=record;
  else if(projecting){
    // A private Undo may renumber native styles or move unrelated owners.
    // Never let it silently redirect a surviving edit to another owner.
    must(record.owners===op.record.owners,'DEPENDENT_EDIT');
  }else{
    const expected={...op.record,...op.committed};
    const matches=(receipt:ChangeRecord)=>(Object.keys(record) as (keyof ChangeRecord)[]).every(k=>record[k]===receipt[k]);
    if(!matches(expected)){
      // Concurrent edits in different paragraphs can allocate different
      // native style numbers. Match every actual input and owner first.
      // A second, independently replayed copy must verify the sender's
      // original effect in full. Only the server can issue this receipt.
      const committed={scope:record.scope,effect:record.effect,changed:record.changed};
      must(verifyOrigin&&!op.committed&&!structural(record)&&record.inputs&&matches({...expected,...committed}),'TRANSACTION_MISMATCH');
      verifyOrigin();
      op.committed=committed;
    }
  }
  reconcileFields(d,f,before,after,op.id);
  return {...result,frame:f};
}

// Formatting selected before typing is part of the same write, including IME.
// Resolve the new atom interval after concurrent inserts have been ordered.
export function formatInsertion(d:Doc,f:Frame,op:Write){
  if(!op.format)return;
  must(propsOk(op.format)&&op.text.length>0,'INVALID_STYLE');
  const v=f.model.visible(op.target),start=v.findIndex(a=>a.id===op.id+':0'),n=textLength(op.text);
  must(start>=0&&v.slice(start,start+n).every((a,i)=>a.id===op.id+':'+i),'STYLE_DRIFT');
  native(new RhwpAdapter(d),{kind:'text',anchor:f.flow.point(op.target,start),focus:f.flow.point(op.target,start+n)},
    {type:'char',props:op.format},f.flow);
  refreshRuns(d,f,[op.target]);
}
// A later command can move with its cells, but must never acquire an
// unapproved owner between its endpoints. Check the complete track on
// deletion: a perpendicular insert can also add cells outside the rectangle.
function batchOwners(d:Doc,flow:Flow,action:EditorAction){
  const a=action.anchor&&flow.byName.get(action.anchor.target)?.position;
  const b=flow.byName.get(action.target)?.position;
  must(a?.kind==='cell'&&b?.kind==='cell'&&sameTable(a,b),'STALE_TARGET');
  const grid=uniqueCells(new RhwpAdapter(d).cells(a));
  const block=selectedBlockCells(grid,cellBlock(a,b,2));
  const c=action.command;
  if(c.type==='table-edit'&&(c.operation==='row-delete'||c.operation==='col-delete')){
    const rows=c.operation==='row-delete';
    const start=rows?block[0].row:block[0].col;
    const end=start+(c.count??1);
    const tracks=grid.filter(x=>rows?x.row<end&&x.row+x.rowSpan>start:x.col<end&&x.col+x.colSpan>start);
    must(tracks.length===block.length&&tracks.every((x,i)=>x===block[i])&&
      tracks.every(x=>rows?x.row>=start&&x.row+x.rowSpan<=end:x.col>=start&&x.col+x.colSpan<=end)&&
      tracks.some(x=>(rows?x.row+x.rowSpan:x.col+x.colSpan)===end),'STALE_TARGET');
  }
  return block.map(x=>{
    const name=flow.name({...a,cell:x.cellIdx,cellPara:0,offset:0});
    must(name,'STALE_TARGET');
    return name;
  });
}

// Retain identities only within this one checked transaction. Physical
// coordinates are read afresh from Core; none are supplied by the host.
function tableState(d:Doc,f:Frame,key:string){
  const pos=f.flow.byName.get(key)?.position;
  must(pos?.kind==='cell'&&!pos.textbox,'STALE_TARGET');
  const graph=inspectEntities(d,f);
  const table=graph.cells.get(fieldKey(pos))?.parent;
  must(table?.kind==='t','STALE_TARGET');
  return {id:table.id,owners:new Set(table.children.map(c=>c.id)),graph,flow:f.flow};
}
type TableState=ReturnType<typeof tableState>;
function stepResult(d:Doc,f:Frame,prior:TableState,action:EditorAction,selected:string[]){
  const graph=inspectEntities(d,f);
  const table=graph.ids.get(prior.id);
  const first=table?.children[0]?.position;
  must(table?.kind==='t'&&first?.kind==='cell','STALE_TARGET');
  const cmd=action.command;
  const merge=cmd.type==='table-edit'&&cmd.operation==='merge';
  const split=cmd.type==='table-split';
  const selectedIds=new Set(selected.map(k=>{
    const owner=prior.graph.cells.get(fieldKey(prior.flow.byName.get(k)!.position));
    must(owner&&owner.parent?.id===prior.id,'STALE_TARGET');
    return owner.id;
  }));
  const output:(string|undefined)[]=[];
  const cells=uniqueCells(new RhwpAdapter(d).cells(first));
  for(const box of cells){
    const cell=table.children[box.cellIdx],p=cell?.position;
    must(p?.kind==='cell','STALE_TARGET');
    if(!prior.owners.has(cell.id)||((merge||split)&&selectedIds.has(cell.id))){
      const key=f.flow.name(p);
      output.push(key&&!f.flow.byName.get(key)?.fragment?key:undefined);
    }
  }
  must(output.length>0&&output.length===table.children.length-prior.owners.size+
    (merge||split?selected.length:0)&&(!merge||output.length===1)&&(!split||output.length===2),'STALE_TARGET');
  return output;
}

function continueTable(d:Doc,f:Frame,root:EditorAction,results:(string|undefined)[][],
                       projecting:boolean,verifyOrigin?:()=>void){
  const {writes,following,steps}=root.batch!;
  const actor=root.actor,refusal='STALE_TARGET';
  for(const [i,step] of steps!.entries()){
    const {ref}=step,source=results[ref.from];
    const last='through' in ref?ref.through:ref.cell;
    const keys=source?.slice(ref.cell-1,last);
    must(keys&&keys.length===last-ref.cell+1&&keys.every(Boolean),refusal);
    const names=keys as string[];
    const id=root.id+'#'+(following.length+writes.length+i);
    const adapter=new RhwpAdapter(d);
    const positions=names.map(k=>{
      const field=f.flow.byName.get(k),p=field?.position;
      must(p?.kind==='cell'&&!p.textbox&&!field?.fragment&&p.cellPara===0&&cellAccess(d,p),refusal);
      adapter.assertEditable(p);
      return p;
    });
    if(step.owners)must(step.owners.length===names.length&&names.every((k,n)=>k===step.owners![n]),refusal);
    else step.owners=names;
    const key=names[0],pos=positions[0];
    if(ref.operation==='replace'){
      const before=f.model.visible(key),text=step.value;
      must(typeof text==='string'&&value(before)===f.flow.text(d,key)&&before.length<=4000&&
        text!==value(before),'EDIT_REFUSED');
      const write=operation(f.model,actor,id,root.base,key,0,before.length,text);
      f.model.applyComponent({...write,hostReceipt:root.hostReceipt});
      const after=f.model.visible(key);
      change(d,f.flow,key,before,after);
      f={model:f.model,flow:new Flow(f.flow.keys,f.flow.seed,f.model)};
      must(f.flow.text(d,key)===text&&value(after)===text,'FLOW_DRIFT');
      verifyRich(d,pos,after);
      results.push([key]);
      continue;
    }
    const selection=cellBlock(pos,positions.at(-1)!,2);
    const op=ref.operation;
    const deleting=op==='row-delete'||op==='col-delete';
    let count=1;
    if(deleting){
      const rows=op==='row-delete';
      const grid=uniqueCells(adapter.cells(pos));
      const picked=uniqueCells(selectedBlockCells(grid,selection));
      const begin=Math.min(...picked.map(c=>rows?c.row:c.col));
      count=Math.max(...picked.map(c=>rows?c.row+c.rowSpan:c.col+c.colSpan))-begin;
      // batchOwners checks the complete live strip again, including
      // spanning neighbours. Never infer permission from endpoints.
      must(picked.length<grid.length&&count>=1&&count<=16,refusal);
    }
    const command:Command=op==='split-row'||op==='split-col'
      ?{type:'table-split',rows:op==='split-row'?2:1,cols:op==='split-col'?2:1,equalHeight:false}
      :deleting?{type:'table-edit',operation:op,fromCellBlock:true,count}
      :op==='merge'?{type:'table-edit',operation:'merge'}
      :{type:'table-edit',operation:op==='col-add-fit'?'col-add':op,after:true,count:1};
    const action=editAction(new Interaction(adapter),selection,command,f,actor,id);
    action.hostReceipt=root.hostReceipt;
    if(op==='col-add-fit')action.fitColumn=true;
    if(step.record)action.record=step.record;
    const actual=batchOwners(d,f.flow,action);
    must(actual.length===names.length&&actual.every((k,j)=>k===names[j]),refusal);
    const prior=tableState(d,f,key);
    const changed=executeEdit(d,f,action,undefined,true,projecting,verifyOrigin,true);
    must(changed.changed,'NO_DOCUMENT_CHANGE');
    step.record=action.record;
    f=changed.frame;
    if(deleting){
      const table=inspectEntities(d,f).ids.get(prior.id);
      const removed=new Set(names.map(k=>prior.graph.cells.get(fieldKey(prior.flow.byName.get(k)!.position))!.id));
      must(table?.kind==='t'&&removed.size===names.length&&table.children.length===prior.owners.size-removed.size&&
        table.children.every(c=>prior.owners.has(c.id)&&!removed.has(c.id)),refusal);
      // No ordinal of the deleted step or any earlier alias can resolve
      // to the new occupant at the same grid address.
      const retired=new Set(names);
      for(const row of results)for(const [j,key] of row.entries())if(key&&retired.has(key))row[j]=undefined;
      results.push([]);
    }else results.push(stepResult(d,f,prior,action,names));
  }
  return f;
}

export function advance(d:Doc,current:Frame,op:Action,live=true,replaying=false,projecting=false,verifyOrigin?:()=>void){
  if(op.type==='edit'&&op.batch){
    const {writes,following}=op.batch;
    must(op.hostReceipt&&/^[a-f0-9]{64}$/.test(op.hostReceipt)&&following.length<16&&writes.length<=256,'INVALID_BLOCK');
    const model=replaying?current.model:current.model.copy();
    const prior=writes.map(w=>model.visible(w.target));
    // Children get unique atom/entity ids, but never a separate journal
    // sequence, approval, or history slot. Projection omits the whole root.
    for(const [i,child] of [...following,...writes].entries()){
      must(child.actor===op.actor&&child.id===op.id+'#'+i&&child.group===child.id&&child.base===op.base&&
        child.hostReceipt===op.hostReceipt&&(i<following.length?child.type==='edit'&&!child.batch:
          child.type==='write'&&!child.members&&!child.format),'INVALID_BLOCK');
    }
    const actions=[op,...following];
    const scopes=actions.map((action,i)=>{
      const pos=current.flow.byName.get(action.target)?.position;
      if(!pos||!actions.slice(0,i).some(prev=>sameTable(pos,current.flow.byName.get(prev.target)!.position)))return;
      must(action.pin,'STALE_TARGET');
      return batchOwners(d,current.flow,action);
    });
    for(const w of writes)model.applyComponent(w);
    const flow=new Flow(current.flow.keys,current.flow.seed,model);
    for(const [i,w] of writes.entries()){
      const after=model.visible(w.target);
      change(d,current.flow,w.target,prior[i],after);
      must(flow.text(d,w.target)===value(after),'FLOW_DRIFT');
    }
    let frame={model,flow};
    for(const [i,action] of actions.entries()){
      const approved=scopes[i];
      if(approved){
        const actual=batchOwners(d,frame.flow,action);
        must(approved.length===actual.length&&approved.every((k,j)=>k===actual[j]),'STALE_TARGET');
      }
      const sequence=op.batch.steps&&i===actions.length-1;
      const priorGrid=sequence?tableState(d,frame,action.target):undefined;
      const selected=sequence?(approved??batchOwners(d,frame.flow,action)):undefined;
      const result=executeEdit(d,frame,action,undefined,true,projecting,verifyOrigin,action!==op);
      must(result.changed,'NO_DOCUMENT_CHANGE');
      frame=result.frame;
      if(priorGrid&&selected){
        const output=stepResult(d,frame,priorGrid,action,selected);
        frame=continueTable(d,frame,op,[selected,output],projecting,verifyOrigin);
      }
    }
    return frame;
  }
  if(op.type==='edit'){
    const result=executeEdit(d,current,op,undefined,replaying,projecting,verifyOrigin);
    must(result.changed||replaying,'NO_DOCUMENT_CHANGE');
    return result.frame;
  }
  const model=replaying?current.model:current.model.copy(),k=op.target;
  const members=op.type==='write'?op.members:model.batches.get(op.group);
  const changes=[k,...(members??[]).map(p=>p.target)].map(target=>({target,before:model.visible(target)}));
  model.apply(op,live);
  const flow=new Flow(current.flow.keys,current.flow.seed,model);
  for(const {target,before} of changes)change(d,current.flow,target,before,model.visible(target));
  if(op.type==='write')formatInsertion(d,{flow,model},op);
  return {model,flow};
}

// An inverse splice restores text and runs, but Core can regenerate page
// line data that was absent or different in the initial package. Save one
// transient checkpoint on replay, only when the plain prefix has an Undo.
// Keep validating every action and retain inactive atoms for stable redo.
export function withTextOrigin<T>(d:Doc,actions:Action[],run:(after:(op:Action,model:Model)=>void)=>T):T{
  const first=actions.find(op=>op.type==='undo'||op.type==='edit'||op.type==='write'&&op.format);
  if(first?.type!=='undo')return run(()=>{});
  const original=d.saveSnapshot();
  try{
    return run((op,model)=>{
      if(op.type==='undo'&&model.backAtTextOrigin())
        must(JSON.parse(d.restoreSnapshot(original,true)).ok,'ORIGIN_RESTORE');
    });
  }finally{d.discardSnapshot(original)}
}

// Selective undo of a native command needs a fresh projection: restoring a
// participant's old document would erase newer work. The origin is one native
// snapshot, never a file per operation. Re-run the original scalar operations
// in order, omitting only withdrawn commands and retired, inactive branches.
export function projectJournal(d:Doc,origin:Origin,actions:Action[]){
  return withTextOrigin(d,actions,after=>replayJournal(d,origin,actions,after));
}
function replayJournal(d:Doc,origin:Origin,actions:Action[],after:(op:Action,model:Model)=>void){
  const inactive=new Set<string>();
  for(const op of actions){
    if(op.type==='undo')inactive.add(op.group);
    if(op.type==='redo')inactive.delete(op.group);
  }
  let f=startFrame(origin);
  const displaced=new Set<string>();
  for(const op of actions){
    // A cold replay without withdrawn predecessors must match every byte of
    // the recorded witness. Only a deliberately different history projection
    // may compare by owner set, still bound to the same logical endpoints.
    if(op.type==='edit'&&inactive.has(op.id))displaced.add(op.id);
    if((op.type==='undo'||op.type==='redo')&&f.model.commands.has(op.group)){
      if((op.type==='undo')===inactive.has(op.group))displaced.delete(op.group);
      else displaced.add(op.group);
    }
    if((op.type==='edit'&&inactive.has(op.id))||((op.type==='undo'||op.type==='redo')&&f.model.commands.has(op.group))){
      f.model.apply(op,true,true);
      continue;
    }
    if(!f.model.fields.has(op.target)&&!anchoredEdit(op)){
      must(inactive.has(op.group),'DEPENDENT_EDIT');
      f.model.apply(op,true,true);
      continue;
    }
    f=advance(d,f,op,true,true,displaced.size>0);
    after(op,f.model);
  }
  return f;
}
