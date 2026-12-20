import type {LiveBridge} from './live-bridge.js';
export const hostRoom=typeof window!=='undefined'&&window!==window.parent&&location.pathname==='/ai/live/';
let admitHost:((key:string,origin:string,id:string,edit:boolean)=>Promise<LiveBridge>)|undefined;
export function admitRoom(key:string,origin:string,id:string,edit:boolean){
  if(!admitHost)throw Error('DENIED');
  const start=admitHost;admitHost=undefined;
  return start(key,origin,id,edit);
}
export function mountAdmission(start:NonNullable<typeof admitHost>){admitHost=start}
