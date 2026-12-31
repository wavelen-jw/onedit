import type {OpenWork} from "./open-work.js";
import type { RhwpAdapter } from "./adapter.js";
import type { Position } from "./model.js";
import { shapeCatalog } from "./shapes.js";
import { textboxView } from "./textbox-edit.js";
import { readHwpxXmlMember, rewriteHwpxXmlMember } from "./clipboard-section-zip.js";

const paraNS = "http://www.hancom.co.kr/hwpml/2011/paragraph";
const appNS = "http://www.hancom.co.kr/hwpml/2011/app";
const number = (value: string | null) => value && /^\d+$/.test(value) ? Number(value) : -1;
function setting(xml: Document) {
  const root = xml.documentElement;
  if (root.namespaceURI !== appNS || root.localName !== "HWPApplicationSetting") return;
  const items = root.getElementsByTagNameNS(appNS, "CaretPosition");
  if (items.length === 1 && items[0].parentElement === root) return items[0];
}

// Native lists include headers and footers, even when Core exposes only
// drawing and table lists. Resolve against the serialized order, then require
// an unambiguous, editable root shape in the corresponding body paragraph.
async function resolve(a: RhwpAdapter, bytes: Uint8Array, target: number | Position, paragraph: number, work?:OpenWork) {
  // Native body is list 0; sublists begin at 2, in document order.
  let list = 1;
  let shapes: ReturnType<typeof shapeCatalog> | undefined;
  for (let sec = 0; sec < a.doc.getSectionCount(); sec++) {
    work?.charge(0);
    const xml = await readHwpxXmlMember(bytes, `Contents/section${sec}.xml`,work);
    work?.charge(0);
    for (const sub of Array.from(xml.getElementsByTagNameNS(paraNS, "subList"))) {
      if ((list&127)===0) work?.charge(0);
      list++;
      const owner = sub.parentElement;
      if (!owner || owner.namespaceURI !== paraNS ||
          !["tc", "drawText", "header", "footer"].includes(owner.localName)) return;
      if (typeof target === "number" && list !== target) continue;
      if (owner.localName !== "drawText") continue;
      const rect = owner.parentElement, host = rect?.parentElement?.parentElement;
      if (!rect || rect.localName !== "rect" || !host || host.localName !== "p" ||
          host.parentElement !== xml.documentElement) continue;
      const para = Array.from(xml.documentElement.children).filter(e => e.localName === "p").indexOf(host);
      if (para < 0 || typeof target !== "number" && (target.sec !== sec || target.para !== para)) continue;
      const matches = (shapes ??= shapeCatalog(a)).filter(row => row.target.sec === sec && row.target.para === para &&
        row.target.instanceId === number(rect.getAttribute("id")) && row.target.scInstId === number(rect.getAttribute("instid")));
      if (matches.length !== 1) return;
      const control = matches[0].target.control;
      if (typeof target !== "number" && (target.kind !== "cell" || control !== target.control)) continue;
      const v = textboxView(a, {kind:"object", focus:{kind:"body",sec,para,offset:0}, control}, paragraph);
      const p = sub.children[paragraph];
      if (!p || p.localName !== "p" || p.getElementsByTagNameNS(paraNS,"ctrl").length ||
          Array.from(p.getElementsByTagNameNS(paraNS,"t"), t => t.textContent).join("") !== v.text) return;
      return {list, text:v.text, sec, para, control};
    }
  }
}

export async function readTextboxCaret(a: RhwpAdapter, bytes: Uint8Array, work?:OpenWork): Promise<Position | undefined> {
  if (bytes[0] !== 80 || bytes[1] !== 75 || a.viewerOnlyReason || a.scope !== "edit") return;
  try {
    const item = setting(await readHwpxXmlMember(bytes, "settings.xml",work));
    if (!item) return;
    const list = number(item.getAttribute("listIDRef")), cellPara = number(item.getAttribute("paraIDRef")),
      pos = number(item.getAttribute("pos"));
    if (list < 2 || cellPara < 0 || pos < 0) return;
    const hit = await resolve(a,bytes,list,cellPara,work);
    work?.charge(0);
    if (!hit || pos > hit.text.length || /[\uDC00-\uDFFF]/.test(hit.text.charAt(pos))) return;
    const {sec,para,control} = hit;
    const p: Position = {kind:"cell",textbox:true,sec,para,control,cell:0,cellPara,offset:[...hit.text.slice(0,pos)].length};
    a.validate(p);
    return p;
  } catch { work?.charge(0); return; } // Optional view metadata must not prevent opening a document.
}

export async function writeTextboxCaret(a: RhwpAdapter, bytes: Uint8Array, p: Position) {
  if (p.kind !== "cell" || !p.textbox || p.ancestors?.length) return bytes;
  try {
    a.validate(p);
    const hit = await resolve(a,bytes,p,p.cellPara);
    if (!hit || p.offset > [...hit.text].length) return bytes;
    const pos = [...hit.text].slice(0,p.offset).join("").length;
    return await rewriteHwpxXmlMember(bytes,"settings.xml",xml => {
      const item = setting(xml);
      if (!item) return false;
      if (number(item.getAttribute("listIDRef")) === hit.list &&
          number(item.getAttribute("paraIDRef")) === p.cellPara && number(item.getAttribute("pos")) === pos) return false;
      item.setAttribute("listIDRef",String(hit.list));
      item.setAttribute("paraIDRef",String(p.cellPara));
      item.setAttribute("pos",String(pos));
    });
  } catch { return bytes; }
}
