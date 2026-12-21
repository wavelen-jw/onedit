// A bounded ZIP32 editor for one XML member in a Core-generated HWPX.
const archiveLimit = 16 * 1024 * 1024;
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
export async function readHwpxXmlMember(bytes: Uint8Array, member: XmlMember): Promise<Document> {
  let parsed: Document | undefined;
  await processMember(bytes, member, xml => { parsed = xml; return false; }, true);
  if (!parsed) invalid();
  return parsed;
}

// Local recovery for an invalid optional thumbnail only. Copy all other
// entries verbatim, never inflate the image, and revalidate the whole copy.
export function withoutInvalidThumbnail(bytes: Uint8Array) {
  return processMember(bytes, "Preview/PrvImage.png", () => false, false);
}

async function processMember(bytes: Uint8Array, member: XmlMember | "Preview/PrvImage.png",
  edit: (xml:Document)=>void | false, readOnly: boolean): Promise<Uint8Array> {
  if (bytes.length>archiveLimit || bytes.length<22) invalid();
  const input=view(bytes), eocd=bytes.length-22;
  const u16=(p:number)=>input.getUint16(p,true),u32=(p:number)=>input.getUint32(p,true);
  if (u32(eocd)!==0x06054b50 || u16(eocd+20)!==0 || u16(eocd+4)!==0 || u16(eocd+6)!==0 ||
      u16(eocd+8)!==u16(eocd+10)) invalid();
  const count=u16(eocd+10), centralAt=u32(eocd+16);
  if (count===0 || count>100 || centralAt+u32(eocd+12)!==eocd) invalid();
  const chunks:Uint8Array[] = [], central:Uint8Array[] = [];
  const names=new Set<string>();
  let c=centralAt, outputAt=0, inputAt=0, changed=false;
  let foundMember=false;
  for (let i=0;i<count;i++) {
    if (c+46>eocd || u32(c)!==0x02014b50 || u16(c+34)!==0) invalid();
    const flags=u16(c+8);
    if (flags && !(readOnly && u16(c+10)===8 && (flags & ~6)===0)) invalid();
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
    if (name===member) {
      foundMember=true;
      if (member === "Preview/PrvImage.png") {
        changed=true;
        c=record; inputAt=end;
        continue;
      }
      const compressed=bytes.slice(content,end), size=u32(c+24);
      if (size>(member==="settings.xml" ? 16384 : archiveLimit) || (u16(c+10)!==0 && u16(c+10)!==8)) invalid();
      let data: Uint8Array = compressed;
      if (u16(c+10)===8) {
        const reader = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
        data=new Uint8Array(size);
        let at=0;
        try {
          for (;;) {
            const next=await reader.read();
            if (next.done) break;
            if (at+next.value.length>size) invalid();
            data.set(next.value,at);at+=next.value.length;
          }
          if (at!==size) invalid();
        } finally { await reader.cancel(); }
      }
      if (data.length!==size || crc(data)!==u32(c+16)) invalid();
      const replacement = editXml(decoder.decode(data), edit);
      if (!replacement) {
        chunks.push(bytes.subarray(local,end));
        outputAt+=end-local;
        central.push(header);c=record;inputAt=end;
        continue;
      }
      const localHeader=bytes.slice(local,content),l=view(localHeader), sum=crc(replacement);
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
  const out=new Uint8Array(outputAt+directorySize+22);
  let at=0;
  for (const chunk of [...chunks,...central,tail]){out.set(chunk,at);at+=chunk.length;}
  return out;
}

