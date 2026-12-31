import type {OpenWork} from "./open-work.js";
// A bounded ZIP32 editor for one XML member in a Core-generated HWPX.
import {openLimits, assertSafeHwpxEntryNames} from "./hwpx-open-boundary.js";
const decoder = new TextDecoder("utf-8", {fatal:true});
function invalid(): never { throw Error("한/글 붙여넣기용 HWPX 구조를 확인하지 못했습니다."); }
function view(b: Uint8Array) { return new DataView(b.buffer,b.byteOffset,b.byteLength); }
const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  let value = byte;
  for (let bit = 0; bit < 8; bit++) {
    value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return value;
});

function crc(bytes: Uint8Array): number {
  let value = -1;
  for (let i = 0; i < bytes.length; i++) {
    value = (value >>> 8) ^ crcTable[(value ^ bytes[i]) & 0xff];
  }
  return (value ^ -1) >>> 0;
}

type XmlMember = `Contents/section${number}.xml` | "settings.xml";
export function rewriteSectionXml(bytes: Uint8Array, edit: (xml:Document)=>void | false) {
  return rewriteHwpxXmlMember(bytes, "Contents/section0.xml", edit);
}

function editXml(text: string, edit: (xml: Document) => void | false) {
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) invalid();
  const xml = new DOMParser().parseFromString(text, "application/xml");
  if (xml.querySelector("parsererror")) invalid();
  if (edit(xml) !== false) return new TextEncoder().encode(new XMLSerializer().serializeToString(xml));
}

export async function rewriteHwpxXmlMember(
  bytes: Uint8Array,
  member: XmlMember,
  edit: (xml:Document)=>void | false,
): Promise<Uint8Array> {
  return processMember(bytes, member, edit, false);
}

// Hancom uses ZIP deflate option flags on native saves. Accept those flags
// only in this read-only path, never when rewriting an archive.
export async function readHwpxXmlMember(bytes: Uint8Array, member: XmlMember, work?:OpenWork): Promise<Document> {
  let parsed: Document | undefined;
  await processMember(bytes, member, xml => { parsed = xml; return false; }, true,work);
  if (!parsed) invalid();
  return parsed;
}

// Local recovery for an invalid optional thumbnail only. Copy all other
// entries verbatim, never inflate the image, and revalidate the whole copy.
export function withoutInvalidThumbnail(bytes: Uint8Array, work?:OpenWork) {
  return processMember(bytes, "Preview/PrvImage.png", () => false, false,work);
}

// Some legacy mask DIBs use the implicit black/white palette supported by
// the renderer. Materialize only that palette on a bounded, detached copy.
// The native workspace gate must still validate all records and resources.
function explicitMaskPalette(data: Uint8Array) {
  const v=view(data), u16=(p:number)=>v.getUint16(p,true), u32=(p:number)=>v.getUint32(p,true);
  const base=u32(0)===0x9ac6cdd7?22:0;
  if (u16(base+2)!==9 || u32(base+6)*2!==data.length-base) invalid();
  const records:number[]=[];
  let max=u32(base+12);
  for (let p=base+18, count=0;p<data.length;) {
    const words=u32(p), end=p+words*2;
    if (++count>65536 || words<3 || words>65536 || words>u32(base+12) || end>data.length) invalid();
    const b=p+26;
    if (u16(p+4)===0x0b41 && end>=b+40 && u32(p+6)===0x00cc0020 &&
        u32(b)===40 && u16(b+12)===1 && u16(b+14)===1 && !u32(b+16) && !u32(b+32)) {
      const w=u32(b+4), h=Math.abs(v.getInt32(b+8,true));
      if (w && w<=4096 && h && h<=4096 && end===b+40+Math.ceil(w/32)*4*h) {
        records.push(p);
        max=Math.max(max,words+4);
      }
    }
    p=end;
  }
  if (!records.length) return;
  const out=new Uint8Array(data.length+records.length*8), dst=view(out);
  let start=0, offset=0;
  for (const p of records) {
    const split=p+66;
    out.set(data.subarray(start,split),start+offset);
    dst.setUint32(p+offset,u32(p)+4,true);
    out.set([0,0,0,0,255,255,255,0],split+offset);
    start=split; offset+=8;
  }
  out.set(data.subarray(start),start+offset);
  dst.setUint32(base+6,(out.length-base)/2,true);
  dst.setUint32(base+12,max,true);
  return out;
}

export async function normalizeLocalWmf(bytes: Uint8Array, work?:OpenWork) {
  const result=await processMember(bytes,"wmf",()=>false,false,work);
  return processMember(result,"Contents/content.hpf",xml=>{
    let changed=false;
    for (const item of xml.getElementsByTagNameNS("*","item")) {
      if (/^BinData\/[^/]+\.wmf$/i.test(item.getAttribute("href")??"") &&
          item.getAttribute("media-type")==="application/octet-stream") {
        item.setAttribute("media-type","image/wmf"); changed=true;
      }
    }
    if (!changed) return false;
  },false,work);
}

// Only an isolated, read-only view may substitute an unreadable later
// section. Never decode the corrupt XML in Core or persist the placeholder.
type PartialView = { unreadable?: number };
export async function partialLocalView(bytes: Uint8Array, work?:OpenWork) {
  const view: PartialView = {};
  const display = await processMember(bytes, view, () => false, false,work);
  if (!view.unreadable) invalid();
  return { display, section: view.unreadable };
}
function sectionPlaceholder(view: PartialView, name: string, data: Uint8Array) {
  const text=decoder.decode(data);
  if (/<!DOCTYPE|<!ENTITY/i.test(text) || text.length>2*1024*1024) invalid();
  const xml=new DOMParser().parseFromString(text,"application/xml");
  if (!xml.querySelector("parsererror")) return;
  if (view.unreadable || !/^<\?xml[^>]*\?>\s*<hs:sec\b/.test(text)) invalid();
  view.unreadable=Number(name.slice("Contents/section".length,-4))+1;
  return new TextEncoder().encode('<hs:sec xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph"><hp:p><hp:run><hp:t/></hp:run></hp:p></hs:sec>');
}

async function processMember(bytes: Uint8Array, member: XmlMember | "Preview/PrvImage.png" | "wmf" | "Contents/content.hpf" | PartialView,
  edit: (xml:Document)=>void | false, readOnly: boolean, work?:OpenWork): Promise<Uint8Array> {
  // Only private repair operations can take desktop archives. The amount we
  // actually inflate stays bounded independently of untouched binary members.
  const repair = typeof member === "object" || member === "wmf" ||
    member === "Contents/content.hpf" || member === "Preview/PrvImage.png";
  const archiveLimit = repair ? openLimits.desktopBytes : openLimits.clipboardBytes;
  if (bytes.length>archiveLimit || bytes.length<22) invalid();
  if (repair) assertSafeHwpxEntryNames(bytes);
  const input=view(bytes), eocd=bytes.length-22;
  const u16=(p:number)=>input.getUint16(p,true),u32=(p:number)=>input.getUint32(p,true);
  if (u32(eocd)!==0x06054b50 || u16(eocd+20)!==0 || u16(eocd+4)!==0 || u16(eocd+6)!==0 ||
      u16(eocd+8)!==u16(eocd+10)) invalid();
  const count=u16(eocd+10), centralAt=u32(eocd+16);
  if (count===0 || count>(repair ? openLimits.members : openLimits.clipboardMembers) || centralAt+u32(eocd+12)!==eocd) invalid();
  const chunks:Uint8Array[] = [], central:Uint8Array[] = [];
  const names=new Set<string>();
  let c=centralAt, outputAt=0, inputAt=0, changed=false;
  let foundMember=false, remaining:number=openLimits.repairInflatedBytes;
  for (let i=0;i<count;i++) {
    if ((i&63)===0) work?.charge(0);
    if (c+46>eocd || u32(c)!==0x02014b50 || u16(c+34)!==0) invalid();
    const flags=u16(c+8);
    const allowed = (repair ? 0x800 : 0) | ((repair || readOnly) && u16(c+10)===8 ? 6 : 0);
    if (flags & ~allowed) invalid();
    const n=u16(c+28), f=u16(c+30), comment=u16(c+32), record=c+46+n+f+comment;
    if (record>eocd) invalid();
    const name=decoder.decode(bytes.subarray(c+46,c+46+n)), local=u32(c+42), packed=u32(c+20);
    if (names.has(name) || local!==inputAt || local+30>centralAt || u32(local)!==0x04034b50 ||
        u16(local+6)!==flags || u16(local+8)!==u16(c+10) || u16(local+26)!==n ||
        u32(local+14)!==u32(c+16) || u32(local+18)!==packed || u32(local+22)!==u32(c+24)) invalid();
    names.add(name);
    const content=local+30+n+u16(local+28), end=content+packed;
    if (end>centralAt || decoder.decode(bytes.subarray(local+30,local+30+n))!==name) invalid();
    const header=bytes.slice(c,record), h=view(header);
    h.setUint32(42,outputAt,true);
    if (typeof member==="object" ? /^Contents\/section[1-9]\d{0,2}\.xml$/.test(name) : member==="wmf" ? /^BinData\/[^/]+\.wmf$/i.test(name) : name===member) {
      foundMember=true;
      if (member === "Preview/PrvImage.png") {
        changed=true;
        c=record; inputAt=end;
        continue;
      }
      const size=u32(c+24);
      if ((remaining-=size)<0 || size>(member==="settings.xml" ? 16384 : openLimits.repairInflatedBytes) || (u16(c+10)!==0 && u16(c+10)!==8)) invalid();
      if (packed > openLimits.repairInflatedBytes) invalid();
      work?.charge(size+packed);
      const compressed=bytes.slice(content,end);
      let data: Uint8Array = compressed;
      if (u16(c+10)===8) {
        const reader = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
        data=new Uint8Array(size);
        let at=0;
        try {
          for (;;) {
            work?.charge(0);
            const next=await (work ? work.wait(reader.read()) : reader.read());
            work?.charge(0);
            if (next.done) break;
            if (at+next.value.length>size) invalid();
            data.set(next.value,at);at+=next.value.length;
          }
          if (at!==size) invalid();
        } finally {
          // A stalled cancellation must not keep the document transition busy.
          void reader.cancel().catch(()=>{});
        }
      }
      work?.charge(0);
      if (data.length!==size || crc(data)!==u32(c+16)) invalid();
      const replacement = typeof member==="object" ? sectionPlaceholder(member,name,data) : member==="wmf" ? explicitMaskPalette(data) : editXml(decoder.decode(data), edit);
      if (!replacement) {
        chunks.push(bytes.subarray(local,end));
        outputAt+=end-local;
        central.push(header);c=record;inputAt=end;
        continue;
      }
      const localHeader=bytes.slice(local,content),l=view(localHeader), sum=crc(replacement);
      l.setUint16(6,flags & ~6,true); h.setUint16(8,flags & ~6,true);
      l.setUint16(8,0,true); l.setUint32(14,sum,true);
      l.setUint32(18,replacement.length,true);l.setUint32(22,replacement.length,true);
      h.setUint16(10,0,true);h.setUint32(16,sum,true);
      h.setUint32(20,replacement.length,true);h.setUint32(24,replacement.length,true);
      chunks.push(localHeader,replacement);outputAt+=localHeader.length+replacement.length;
      changed=true;
    } else {
      chunks.push(bytes.subarray(local,end));outputAt+=end-local;
    }
    central.push(header);c=record;inputAt=end;
  }
  if (!foundMember || c!==eocd || inputAt!==centralAt || outputAt+eocd-centralAt+22>archiveLimit) invalid();
  if (!changed) return bytes;
  const tail=bytes.slice(eocd);view(tail).setUint32(16,outputAt,true);
  const directorySize=central.reduce((total, entry)=>total+entry.length,0);
  view(tail).setUint16(8,central.length,true);
  view(tail).setUint16(10,central.length,true);
  view(tail).setUint32(12,directorySize,true);
  work?.charge(outputAt+directorySize+22);
  const out=new Uint8Array(outputAt+directorySize+22);
  let at=0;
  for (const chunk of [...chunks,...central,tail]){out.set(chunk,at);at+=chunk.length;}
  return out;
}

