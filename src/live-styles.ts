import type { RhwpAdapter } from './adapter.js';
import type { Command, Props } from './model.js';
import { styleCatalog, type StyleRow } from './style-definitions.js';
import { must } from './live-model.js';

// A remote user never chooses a native style or shape ID. Each receiving
// document must resolve one unambiguous style definition, including its
// actual format. A rename or a concurrent redefinition invalidates old intent.
type Reference = { name: string; stamp: string };
type Definition = { name:string; englishName:string; next:Reference; char?: Props; paragraph?: Props };
export type PortableStyle =
  | { type:'style'; source:Reference; resetDirect?:boolean }
  | { type:'style-manage'; source:Reference; request:
      | { operation:'delete' }
      | (({operation:'create';character?:true}|{operation:'update'}) & Definition) };
type Local = Extract<Command,{type:'style'|'style-manage'}>;

function references(a:RhwpAdapter) {
  const rows = styleCatalog(a);
  const ref = (row:StyleRow) => {
    must(row && rows.filter(s => s.name === row.name).length === 1, 'INVALID_STYLE');
    const detail = a.call('getStyleDetail',row.id);
    return {name:row.name,stamp:a.doc.workspaceChangeDigest(JSON.stringify([row,detail]))};
  };
  const lookup = (source:Reference) => {
    const row = rows.find(s => s.name === source.name);
    must(row && ref(row).stamp === source.stamp, 'STALE_TARGET');
    return row.id;
  };
  return {at:(id:number)=>ref(rows[id]),lookup};
}
export function portableStyle(a:RhwpAdapter,c:Local):PortableStyle {
  const {at} = references(a);
  if (c.type === 'style') return {type:c.type,source:at(c.id),resetDirect:c.resetDirect};
  const request = c.request;
  const source = at(request.operation === 'create' ? request.baseId : request.id);
  if (request.operation === 'delete') return {type:c.type,source,request:{operation:'delete'}};
  const {operation,name,englishName,nextStyleId,char,paragraph} = request;
  const definition={name,englishName,next:at(nextStyleId),char,paragraph};
  return {type:c.type,source,request:operation==='create'
    ? {operation,...definition,character:request.character} : {operation,...definition}};
}
export function bindStyle(a:RhwpAdapter,c:PortableStyle):Local {
  const {lookup} = references(a);
  const id = lookup(c.source);
  if (c.type === 'style') return {type:c.type,id,resetDirect:c.resetDirect};
  if (c.request.operation === 'delete') return {type:c.type,request:{operation:'delete',id}};
  const {operation,next,...changes} = c.request;
  const props = {...changes,nextStyleId:lookup(next)};
  return {type:c.type,request:operation === 'create' ? {operation,baseId:id,...props} : {operation,id,...props}};
}
export function validStyle(c:PortableStyle,propsOk:(props:Props,para?:boolean)=>boolean) {
  const valid = (ref:Reference)=>ref.name.length <= 256 && /^[0-9a-f]{64}$/.test(ref.stamp);
  if (!valid(c.source)) return false;
  if (c.type === 'style' || c.request.operation === 'delete') return true;
  const {next,name,englishName,char,paragraph} = c.request;
  return valid(next) && name.length <= 256 && englishName.length <= 256 &&
    (!char || propsOk(char)) && (!paragraph || propsOk(paragraph,true));
}
