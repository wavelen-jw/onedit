// The transport inherits every plain data command directly from the editor.
// Native handles and selections are resolved by the receiving instance. They
// are never interpreted as arbitrary operations on a participant's document.
import {maxEncoded,maxCommandBytes} from './command-payload.js';
import type {Command} from './model.js';
import type {GripMove} from './live-model.js';
import {commandRoots,grammar} from './command-contract.generated.js';

type Wire<C extends Command> =
  C extends {type:'style'|'style-manage'} ? import('./live-styles.js').PortableStyle :
  C extends {type:'replace-matches'} ? Omit<C,'matches'> & {matches:{owner:string; offsets:number[]}[]} :
  C extends {type:'resize'} ? Omit<C,'nativeEdge'|'nativeEdgePlan'> :
  C extends {type:'cut-object'} ? Pick<C,'type'> :
  C extends {type:'shape-size'} ? {type:C['type'],change:Omit<C['change'],'target'>} :
  C extends {type:'format-copy'} ? {type:C['type'],sample:{
    mode:C['sample']['mode']; origin:string; offset:number; signature:string;
    cell?:NonNullable<C['sample']['source']>['cell']; snapshot?:true;
  }} :
  C extends {type:'paste'} ? Pick<C,'type'|'structured'|'text'|'cellPasteMode'|'html'|'responseSpacing'> & {markdown?:true;latex?:true;stablePages?:true} :
  C;
export type TransferIntent=Wire<Command>|GripMove;

const scalar=/^[^\ud800-\udfff]*$/u;
function record(v:unknown):v is Record<string,unknown>{
  return !!v&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype;
}
// A finite budget applies across all union alternatives, including failures.
export function transferable(command:unknown){
  if(!record(command)||typeof command.type!=='string'||!Object.hasOwn(commandRoots,command.type))return false;
  let budget=65536;
  function accept(id:number,x:unknown,depth=0):boolean{
    if(--budget<0||depth>24||id<0)return false;
    const rule=grammar[id];
    if(!rule)return false;
    const child=(n:number,v:unknown)=>accept(n,v,depth+1);
    switch(rule[0]){
      case '=':return rule[1]===x;
      case 'number':return typeof x==='number'&&Number.isFinite(x)&&Math.abs(x)<=4294967295;
      case 'string':return typeof x==='string'&&x.length<=100000&&scalar.test(x);
      case 'bytes':return typeof x==='string'&&x.length<=maxEncoded;
      case 'boolean':return typeof x==='boolean';
      case '|':return rule.slice(1).some(n=>child(n as number,x));
      case '*':return Array.isArray(x)&&x.length<=4096&&x.every(v=>child(rule[1] as number,v));
      case 'tuple':return Array.isArray(x)&&x.length===rule.length-1&&x.every((v,i)=>child(rule[i+1] as number,v));
      case '{}':{
        if(!record(x))return false;
        const keys=Object.keys(x),fields=rule[1] as Record<string,number>,required=rule[2] as string[];
        return keys.length<=256&&required.every(k=>Object.hasOwn(x,k))&&keys.every(k=>
          !Object.hasOwn(Object.prototype,k)&&k!=='prototype'&&k.length<=128&&
          child(Object.hasOwn(fields,k)?fields[k]:rule[3] as number,x[k]));
      }
      default:return false;
    }
  }
  // Structured fragments are validated separately by decodeEnvelope.
  if(command.type==='paste'&&typeof command.structured==='string'){
    if(command.structured.length>maxCommandBytes)return false;
    command={...command,structured:''};
  }
  const value=command as Record<string,unknown>,tag=value.type as string;
  return accept(commandRoots[tag],value);
}
