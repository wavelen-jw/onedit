import {checkModelAddress, checkModelRead, type CoreModelReads} from "./core-model-reads.js";
import type { HwpDocument } from "../development/core/rhwp.js";
// Only these three JSON-valued Core reads are admitted by the matched adapter.
// No permission, command reason, selected geometry or mutable object is cached.
export type WidthMethod = "getPageDef" | "getTableProperties" | "getCellProperties";
export type WidthSite = "menu" | "toolbar";
export type WidthEvent = {site:WidthSite; method:WidthMethod; args:readonly number[]; result:"miss"|"hit"|"fallback"; from?:WidthSite};
export type WidthArgs<K extends WidthMethod> = Parameters<HwpDocument[K]>;
export type WidthLookup = <K extends WidthMethod>(method:K,...args:WidthArgs<K>)=>CoreModelReads[K];
export function widthPreviewReads(
  current:()=>boolean,
  native:(method:WidthMethod,args:number[])=>string,
  decode:<T>(raw:string)=>T,
  legacy:WidthLookup,
  observe?:(row:WidthEvent)=>void,
) {
  const values = new Map<string, { raw:string; site:WidthSite }>();
  let active=true, reading=false, units=0;
  const close=()=>{active=false;values.clear();units=0;};
  const valid=()=>active&&current();
  const by=(site:WidthSite):WidthLookup=> <K extends WidthMethod>(method:K,...args:WidthArgs<K>)=>{
    const report=(result:WidthEvent["result"],from?:WidthSite)=>observe?.({site,method,args:[...args],result,from});
    const fallback=()=>{report("fallback");return legacy(method,...args);};
    if(reading||!valid()){close();return fallback();}
    if(!args.every(n=>Number.isInteger(n)&&n>=0&&n<=0xffffffff))return fallback();
    const key=method+":"+args.join(","), hit=values.get(key);
    reading=true;
    try{
      if(hit){
        const value=checkModelRead(method,decode<unknown>(hit.raw));
        if(!valid()){close();return fallback();}
        report("hit",hit.site);return value;
      }
      checkModelAddress(method,args);
      const raw=native(method,args),value=checkModelRead(method,decode<unknown>(raw));
      if(!valid()){close();return fallback();}
      if(values.size<64&&units+raw.length<=32768){values.set(key,{raw,site});units+=raw.length;}
      report("miss");return value;
    }catch(error){close();throw error;}
    finally{reading=false;}
  };
  return {by,close,valid};
}
