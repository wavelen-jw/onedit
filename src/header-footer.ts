import { bodyParagraphIndex } from "./body-paragraph-owners.js";
import { editorFeedbackText } from "./editor-feedback-text.js";
import type { RhwpAdapter } from './adapter.js';
import { copy, type Selection } from './model.js';
export type HeaderFooterTarget = {section:number; isHeader:boolean; applyTo:number};
export type HeaderFooterAlignment = "left" | "center" | "right" | "justify";
type HeaderFooterParagraph = {text:string; charCount:number; alignment:string; plainTextEditable:boolean};
export type HeaderFooterView = {
  target: HeaderFooterTarget;
  exists: boolean;
  owner?: {para:number; control:number};
  paragraphs: HeaderFooterParagraph[];
};
export type HeaderFooterChange = {target:HeaderFooterTarget; expected:HeaderFooterView} & (
  {action:"save"; text?:string; alignment?:HeaderFooterAlignment; pageField?:true} | {action:"delete"}
);
export function headerFooterTextEditable(v: HeaderFooterView) {
  return v.paragraphs.every(p => p.plainTextEditable);
}
export const headerFooterPages = [[0,'양 쪽'],[1,'짝수 쪽'],[2,'홀수 쪽']] as const;
const key=(t:HeaderFooterTarget)=>`${t.section}:${t.isHeader}:${t.applyTo}`;
function valid(a:RhwpAdapter,t:HeaderFooterTarget){
  if(!t||!Number.isSafeInteger(t.section)||t.section<0||t.section>=a.doc.getSectionCount()||typeof t.isHeader!=='boolean'||![0,1,2].includes(t.applyTo))throw Error('머리말·꼬리말 소유 구역/적용 쪽이 올바르지 않습니다.');
}
export function headerFooterView(a:RhwpAdapter,target:HeaderFooterTarget):HeaderFooterView {
  valid(a,target);const raw=a.call('getHeaderFooter',target.section,target.isHeader,target.applyTo);
  if(typeof raw.exists!=='boolean')throw Error('머리말·꼬리말 조회 응답을 확인할 수 없습니다.');
  if(!raw.exists)return{target:{...target},exists:false,paragraphs:[]};
  if(raw.kind!==(target.isHeader?'header':'footer')||raw.applyTo!==target.applyTo)throw Error('조회된 머리말·꼬리말 종류/적용 쪽이 요청과 일치하지 않습니다.');
  if(!Number.isSafeInteger(raw.paraIndex)||raw.paraIndex<0||raw.paraIndex>=a.doc.getParagraphCount(target.section)||!Number.isSafeInteger(raw.controlIndex)||raw.controlIndex<0||!Number.isSafeInteger(raw.paraCount)||raw.paraCount<1||raw.paraCount>256)throw Error('머리말·꼬리말 소유 문단/컨트롤을 확인할 수 없습니다.');
  const paragraphs=Array.from({length:raw.paraCount},(_,index)=>{
    const p=a.call('getHeaderFooterParaInfo',target.section,target.isHeader,target.applyTo,index);
    if(p.paraCount!==raw.paraCount||typeof p.text!=='string'||!Number.isSafeInteger(p.charCount)||p.charCount<0)throw Error('머리말·꼬리말 문단 조회가 일치하지 않습니다.');
    const {alignment} = a.call("getParaPropertiesInHf", target.section, target.isHeader, target.applyTo, index);
    if (typeof alignment !== "string") throw Error("머리말·꼬리말 정렬을 확인할 수 없습니다.");
    return {text:p.text, charCount:p.charCount, alignment,
      plainTextEditable:p.plainTextEditable === true && [...p.text].length === p.charCount};
  });
  return{target:{...target},exists:true,owner:{para:raw.paraIndex,control:raw.controlIndex},paragraphs};
}
export function headerFooterCatalog(a:RhwpAdapter):HeaderFooterView[]{
  const raw=a.call('getHeaderFooterList',0,true,0),seen=new Set<string>();
  if(!Array.isArray(raw.items))throw Error('머리말·꼬리말 목록을 확인할 수 없습니다.');
  return raw.items.map((row:any)=>{
    const t={section:row.sectionIdx,isHeader:row.isHeader,applyTo:row.applyTo};valid(a,t);
    if(seen.has(key(t)))throw Error('같은 구역·적용 쪽의 중복 정의는 편집하지 않습니다.');seen.add(key(t));
    const v=headerFooterView(a,t);if(!v.exists)throw Error('머리말·꼬리말 목록의 대상이 없습니다.');return v;
  });
}
function headerFooterHost(s: Selection, v: HeaderFooterView) {
  if (s.kind !== "caret") throw Error("머리말·꼬리말을 편집할 구역에 커서를 놓으세요.");
  const sec = v.target.section;
  if (v.owner) return {kind: "body" as const, sec, para: v.owner.para, offset: 0};
  // A different section is an explicit dialog choice. Its first body paragraph
  // is the only unambiguous anchor because the caret belongs to another section.
  if (s.focus.sec !== sec) return {kind: "body" as const, sec, para: 0, offset: 0};
  if (s.focus.kind !== "body") throw Error("새 머리말·꼬리말을 만들 본문에 커서를 놓으세요.");
  return {...s.focus, offset: 0};
}

export function headerFooterEditReason(a:RhwpAdapter,s:Selection,v:HeaderFooterView){
  try{
    if(s.kind!=='caret')throw Error('머리말·꼬리말을 편집할 구역에 커서를 놓으세요.');
    a.assertEditable(s.focus);valid(a,v.target);
    a.assertEditable(headerFooterHost(s,v));
    const globalPara=v.owner&&bodyParagraphIndex(a, {sec: v.target.section, para: v.owner.para});
    const c=v.owner&&a.readModel('getControls').find(c=>c.list===0&&c.para===globalPara&&c.controlIndex===v.owner!.control);
    if(v.exists&&(!c||c.ctrlId!==(v.target.isHeader?'head':'foot')))throw Error('머리말·꼬리말의 실제 소유 컨트롤이 일치하지 않습니다.');
    if(c?.props?.Lock)throw Error('보호된 머리말·꼬리말은 편집할 수 없습니다.');
    return '';
  }catch(error){return editorFeedbackText(error);}
}
// Replace only the changed interval so an unchanged prefix or suffix keeps
// its original character properties. Prefer independent edits for existing lines.
function replaceHeaderFooterText(a: RhwpAdapter, t: HeaderFooterTarget, before: string[], after: string[]) {
  const replace = (oldText: string, newText: string, lines: string[], base: number) => {
    if (oldText === newText) return;
    const old = Array.from(oldText), next = Array.from(newText);
    let start = 0, end = old.length, nextEnd = next.length;
    while (start < end && start < nextEnd && old[start] === next[start]) start++;
    while (end > start && nextEnd > start && old[end - 1] === next[nextEnd - 1]) { end--; nextEnd--; }
    const position = (offset: number): [number, number] => {
      for (const [index, line] of lines.entries()) {
        const count = Array.from(line).length;
        if (offset <= count) return [base + index, offset];
        offset -= count + 1;
      }
      throw Error("머리말·꼬리말 문자 위치를 확인할 수 없습니다.");
    };
    a.call("replaceRangeInHeaderFooter", t.section, t.isHeader, t.applyTo,
      ...position(start), ...position(end), next.slice(start, nextEnd).join(""));
  };
  if (before.length === after.length) {
    before.forEach((line, index) => replace(line, after[index], [line], index));
  } else {
    replace(before.join("\n"), after.join("\n"), before, 0);
  }
}

export function prepareHeaderFooter(a:RhwpAdapter,s:Selection,c:HeaderFooterChange):(()=>Selection)|undefined {
  const t = c.target;
  const view = headerFooterView(a,t), reason = headerFooterEditReason(a,s,view);
  if (reason) throw Error(reason);
  if (JSON.stringify(c.expected) !== JSON.stringify(view))
    throw Error("머리말·꼬리말 대상이나 내용이 바뀌었습니다. 다시 여세요.");

  const oldLines = view.paragraphs.map(p => p.text);
  const oldText = oldLines.join("\n");
  let next = oldLines, alignment:HeaderFooterAlignment|undefined;
  const pageField = c.action === "save" && c.pageField === true;
  if (c.action === "delete") {
    if (!view.owner) throw Error("지울 머리말·꼬리말이 없습니다.");
  } else {
    alignment = c.alignment ?? (view.exists ? undefined : "justify");
    if (alignment !== undefined && !["left","center","right","justify"].includes(alignment))
      throw Error("머리말·꼬리말 정렬을 확인하세요.");
    const text = c.text;
    if (pageField) {
      if (view.exists || t.isHeader || text !== undefined)
        throw Error("현재 쪽 번호 필드는 새 꼬리말에 단독으로 넣으세요.");
      next = [""];
    } else if (!view.exists && !text?.trim()) {
      throw Error("머리말·꼬리말에 넣을 내용을 입력하세요.");
    }
    if (text !== undefined && text !== oldText) {
      if (!headerFooterTextEditable(view)) throw Error("필드나 개체가 포함된 텍스트는 이 창에서 바꿀 수 없습니다.");
      if (typeof text !== "string" || [...text].length > 2000 || /[\u0000-\u0009\u000b-\u001f\u007f]/u.test(text))
        throw Error("내용은 줄바꿈을 포함해 2,000자 이내로 입력하세요.");
      next = text.split("\n");
      if (next.length > 256) throw Error("머리말·꼬리말은 256줄까지 입력할 수 있습니다.");
    }
    if (view.exists && next === oldLines && (!alignment || view.paragraphs.every(p => p.alignment === alignment))) return;
  }
  const others = headerFooterCatalog(a).filter(v => key(v.target) !== key(t));
  const host = headerFooterHost(s,view);
  const body = a.text(host);
  return () => {
    if (c.action === "delete") {
      a.call("deleteHeaderFooter", t.section, t.isHeader, t.applyTo);
      if (headerFooterView(a,t).exists) throw Error("머리말·꼬리말 삭제를 확인하지 못했습니다.");
    } else {
      if (!view.exists)
        a.call("createHeaderFooterAtParagraph", t.section, host.para, t.isHeader, t.applyTo);
      const editable = view.exists ? view : headerFooterView(a,t);
      if (editable.owner?.para !== host.para)
        throw Error("머리말·꼬리말 생성 위치를 확인하지 못했습니다.");
      if (next !== oldLines) replaceHeaderFooterText(a,t,editable.paragraphs.map(p => p.text),next);
      if (pageField) a.call("insertFieldInHf", t.section, false, t.applyTo, 0, 0, 1);
      if (alignment) for (let index=0; index<next.length; index++)
        a.call("applyParaFormatInHf", t.section, t.isHeader, t.applyTo, index, JSON.stringify({alignment}));
      const after = headerFooterView(a,t);
      if (!after.exists || JSON.stringify(after.owner) !== JSON.stringify(editable.owner) ||
          JSON.stringify(after.paragraphs.map(p => p.text)) !== JSON.stringify(pageField ? ["\u0015"] : next) ||
          pageField && headerFooterTextEditable(after) ||
          alignment && after.paragraphs.some(p => p.alignment !== alignment))
        throw Error("머리말·꼬리말 내용과 정렬을 확인하지 못했습니다.");
    }
    const removed = c.action === "delete" ? view.owner : undefined;
    const expected = others.map(v => removed && v.owner && v.target.section === t.section &&
      v.owner.para === removed.para && v.owner.control > removed.control
      ? {...v, owner:{...v.owner, control:v.owner.control-1}} : v);
    if (a.text(host) !== body || JSON.stringify(headerFooterCatalog(a).filter(v => key(v.target) !== key(t))) !== JSON.stringify(expected))
      throw Error("본문 또는 다른 머리말·꼬리말이 바뀌어 적용을 취소했습니다.");
    return copy(s);
  };
}
