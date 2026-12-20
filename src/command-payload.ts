// Single bounded WebSocket frame for binary commands. The same representation
// backs the author's outbox. The journal, validators and ordinary editor see
// the original command, including its exact clipboard envelope.
import {MAX_CLIPBOARD_BYTES,encodeClipboardBytes} from './clipboard-envelope.js';
import type {Action,EditorAction,Entry} from './live-model.js';

const maxSideband=128*1024;
// Reserve room for the peer receipt and the assigned server sequence.
// A submission must also fit when broadcast after a stale rebase.
const receiptReserve=1024;
const prefix=12;
const version=0x4f454401;
export const maxFrame=prefix+maxSideband+MAX_CLIPBOARD_BYTES;
export const maxEncoded=4*Math.ceil(MAX_CLIPBOARD_BYTES/3);
export const maxCommandBytes=maxEncoded+maxSideband;
const encoder=new TextEncoder();
const decoder=new TextDecoder('utf-8',{fatal:true});
const bad=()=>{throw Error('PAYLOAD')};
const tooLarge='공동편집에서 한 번에 전송할 그림·클립보드 원본은 8 MiB까지입니다.';
type Message={type:'submit';action:Action;room?:string;edition?:number}|{type:'commit';entry:Entry};
type Intent=EditorAction['command'];
function body(c:Intent):unknown{
  if(c.type==='picture'&&'file' in c.change)return c.change.file.bytes;
  if(c.type==='paste')return c.structured;
}
export function largeCommand(c:Intent){
  const value=body(c);
  return typeof value==='string'&&value.length>=512*1024;
}
function decode(s:unknown,left:number){
  if(typeof s!=='string'||s.length>maxEncoded||!s.length||s.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(s))throw Error(tooLarge);
  const raw=atob(s);
  if(raw.length>left)throw Error(tooLarge);
  const out=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i);
  if(encodeClipboardBytes(out)!==s)bad();
  return out;
}
function replace(c:Intent,raw:string):Intent{
  if(c.type==='paste')return {...c,structured:raw};
  if(c.type==='picture'&&'file' in c.change)
    return {...c,change:{...c.change,file:{...c.change.file,bytes:raw}}} as unknown as Intent;
  return bad();
}
export function packBinary(msg:Message):Uint8Array<ArrayBuffer>|undefined{
  const action=msg.type==='submit'?msg.action:msg.type==='commit'?msg.entry.action:undefined;
  if(action?.type!=='edit'||!largeCommand(action.command))return;
  const c=action.command,original=body(c) as string;
  let first:Uint8Array,second:Uint8Array|undefined,stub='';
  if(c.type==='paste'){
    const envelope=JSON.parse(original);
    if(JSON.stringify(envelope)!==original)throw Error('표준 온편집 조각으로 다시 복사하세요.');
    first=decode(envelope.payload,MAX_CLIPBOARD_BYTES);
    envelope.payload='';
    if(envelope.cellBlockContent!==undefined){
      second=decode(envelope.cellBlockContent,MAX_CLIPBOARD_BYTES-first.length);
      envelope.cellBlockContent='';
    }
    stub=JSON.stringify(envelope);
  }else first=decode(original,MAX_CLIPBOARD_BYTES);
  const small={...action,command:replace(c,stub)};
  const message=msg.type==='submit'?{...msg,action:small}:{...msg,entry:{...msg.entry,action:small}};
  const header=encoder.encode(JSON.stringify(message));
  if(header.length>maxSideband-(msg.type==='submit'?receiptReserve:0))throw Error('그림에 딸린 텍스트와 메타데이터가 너무 큽니다.');
  const bytes=new Uint8Array(prefix+header.length+first.length+(second?.length??0)),view=new DataView(bytes.buffer);
  view.setUint32(0,version);view.setUint32(4,header.length);view.setUint32(8,first.length);
  bytes.set(header,prefix);bytes.set(first,prefix+header.length);
  if(second)bytes.set(second,prefix+header.length+first.length);
  return bytes;
}
export function unpackBinary(data:Uint8Array,expected:Message['type']){
  if(data.length<=prefix||data.length>maxFrame)bad();
  const view=new DataView(data.buffer,data.byteOffset,data.byteLength);
  const size=view.getUint32(4),start=prefix+size,n=view.getUint32(8),end=start+n;
  if(view.getUint32(0)!==version||size>maxSideband-(expected==='submit'?receiptReserve:0)||!n||end>data.length||data.length-start>MAX_CLIPBOARD_BYTES)bad();
  const msg=JSON.parse(decoder.decode(data.subarray(prefix,start)));
  if(msg?.type!==expected)bad();
  const action=expected==='submit'?msg.action:msg.entry?.action;
  const c=action?.command;
  if(action?.type!=='edit'||!c)bad();
  const stub=body(c);
  if(typeof stub!=='string')return bad();
  if(c.type==='paste'){
    const envelope=JSON.parse(stub);
    if(envelope?.payload!==''||(end<data.length?envelope.cellBlockContent!=='':envelope.cellBlockContent!==undefined))bad();
    envelope.payload=encodeClipboardBytes(data.subarray(start,end));
    if(end<data.length)envelope.cellBlockContent=encodeClipboardBytes(data.subarray(end));
    action.command=replace(c,JSON.stringify(envelope));
  }else{
    if(stub!==''||end!==data.length)bad();
    action.command=replace(c,encodeClipboardBytes(data.subarray(start)));
  }
  if(!largeCommand(action.command))bad();
  return msg;
}
