// A collaboration journal must not contain a browser clipboard, DOM, native
// shape index or serialized editor. Rebind local inputs to this replica before
// invoking the ordinary Command. Every replica still runs the normal guards.
import type {Command, Selection} from './model.js';
import type {TransferIntent} from './command-transfer.js';
import type {RhwpAdapter} from './adapter.js';
import type {Interaction} from './interaction.js';
import type {EditGraph} from './edit-entities.js';
import type {Flow} from './live-flow.js';
import {must} from './live-model.js';
import {captureFormatAt, type FormatCopySample} from './format-copy.js';
import {captureParentTableCut} from './parent-table-cut.js';
import {captureCellBlockObjectCut} from './cell-block-cut.js';
import {clipboardMarkdown} from './clipboard-markdown.js';
import {decodeEnvelope,envelopeFromHTML,hasClipboardMarker} from './clipboard-envelope.js';
import {PasteFormatUnavailable} from './paste-format-fallback.js';

type Paste=Extract<Command,{type:'paste'}>;
type PortablePaste=Extract<TransferIntent,{type:'paste'}>;
type FormatIntent=Extract<TransferIntent,{type:'format-copy'}>;
const unavailable='공동편집에서 이 형식을 그대로 붙일 수 없습니다.';
const sourceExpired='모양을 복사한 원본이 변경되었습니다. 다시 복사하세요.';

export function portablePaste(c:Paste):PortablePaste{
  const structured=c.structured??(c.html?envelopeFromHTML(c.html):undefined);
  if(structured){
    // Locally prepared native document replacements are not text fragments.
    if(c.hancomMixedBody||c.nativeHancomRange)throw new PasteFormatUnavailable(unavailable);
    return {type:'paste',text:c.text,structured,cellPasteMode:c.cellPasteMode};
  }
  if(c.markdown){
    const source=c.markdown.clipboardSource;
    if(!source)throw new PasteFormatUnavailable(unavailable);
    // Inline paste never invokes the detached block composer. Older journal
    // entries must still produce their original fragment on server restart.
    const [first]=c.markdown.blocks;
    const fragment=c.markdown.blocks.length!==1||first.kind!=='paragraph'||first.role!=='body'||first.runs.some(run=>run.text.includes('\n'));
    return {type:'paste',text:source,markdown:true,...(c.markdown.latex?{latex:true}:{}),
      ...(fragment&&!c.markdown.legacyClipboardPagination?{stablePages:true}:{})};
  }
  if(c.mixedPicture||c.nativeHancomRange||c.hancomMixedBody)throw new PasteFormatUnavailable(unavailable);
  if(!c.html)return {type:'paste',text:c.text,...(c.cellPasteMode ? {cellPasteMode:c.cellPasteMode} : {})};
  // Never forward unselected page content, CF_HTML source URLs or comments.
  // The regular HTML parser validates the selected fragment before publish.
  const html=c.html;
  const parts=[...html.matchAll(/<!--(?:Start|End)Fragment-->/gi)];
  let fragment=html;
  if(parts.length){
    if(parts.length!==2||!/StartFragment/i.test(parts[0][0])||!/EndFragment/i.test(parts[1][0]))
      throw new PasteFormatUnavailable(unavailable);
    fragment=html.slice(parts[0].index!+parts[0][0].length,parts[1].index);
  }else fragment=/<body\b[^>]*>([\s\S]*?)<\/body\s*>/i.exec(html)?.[1]??html;
  if(!fragment.trim()||/<style\b/i.test(html)||/<!--/.test(fragment))
    throw new PasteFormatUnavailable(unavailable);
  return {type:'paste',text:c.text,html:fragment,responseSpacing:c.responseSpacing};
}
export function validPaste(c:PortablePaste){
  if((c.latex||c.stablePages) && !c.markdown)return false;
  if(c.structured!==undefined){
    if(!c.structured||c.html!==undefined||c.markdown||c.responseSpacing)return false;
    decodeEnvelope(c.structured);
    return true;
  }
  if(c.cellPasteMode!==undefined && (c.cellPasteMode!=='content'||c.html!==undefined||
      c.markdown||c.responseSpacing||!c.text.includes('\t')))return false;
  if(c.markdown)return !!c.text&&!c.responseSpacing&&c.html===undefined;
  if(c.responseSpacing&&(!c.html||c.responseSpacing.some(x=>!Number.isSafeInteger(x.tableIndex)||
      x.tableIndex<0||x.beforePt<0||x.beforePt>1000)))return false;
  if(c.html!==undefined)return !!c.html&&!hasClipboardMarker(c.html)&&!/<(!|\/?(?:html|body|style|script|img|iframe|object|svg|link|base|embed)\b)/i.test(c.html);
  return !!c.text&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(c.text);
}
export function bindPaste(c:PortablePaste):Paste{
  if(!c.markdown)return {...c,markdown:undefined};
  // Missing journal flags select the original literal-symbol and per-block
  // pagination modes. Never infer a public report from its heading markers.
  const readSymbols=c.latex===true,stablePages=c.stablePages===true;
  const markdown=clipboardMarkdown('',c.text,readSymbols);
  if(!markdown)throw new PasteFormatUnavailable(unavailable);
  if(!stablePages)markdown.legacyClipboardPagination=true;
  return {type:'paste',text:c.text,markdown};
}
function signature(a:RhwpAdapter,sample:FormatCopySample,stamp:string){
  return a.doc.workspaceChangeDigest(JSON.stringify([stamp,sample.mode,sample.character,sample.paragraph,sample.source?.cell]));
}
export function portableFormat(a:RhwpAdapter,sample:FormatCopySample,g:EditGraph,flow:Flow):FormatIntent{
  const p=sample.source?.position;
  must(p&&flow.name(p)&&a.documentId===sample.documentId&&
    (sample.snapshot&&!sample.source?.cell?sample.snapshot.native===a.doc:sample.revision===a.revision),sourceExpired);
  const owner=g.paragraph(p);
  must(owner,sourceExpired);
  return {type:'format-copy',sample:{mode:sample.mode,origin:owner.id,offset:p.offset,
    signature:signature(a,sample,owner.stamp+(sample.source?.cell?owner.parent!.stamp:'')),cell:sample.source?.cell,...(sample.snapshot?{snapshot:true}:{})}};
}
export function releaseFormat(sample:FormatCopySample){
  const ref=sample.snapshot;
  ref?.value?.free();ref?.paragraphOnly?.free();ref?.cell?.free();
}
export function bindFormat(a:RhwpAdapter,c:FormatIntent,g:EditGraph,flow:Flow):Extract<Command,{type:'format-copy'}>{
  const {origin,offset,mode,cell,snapshot}=c.sample;
  const owner=g.ids.get(origin);
  must(owner?.kind==='p'&&owner.position&&flow.name(owner.position)&&Number.isSafeInteger(offset)&&offset>=0,sourceExpired);
  const sample=captureFormatAt(a,{...owner.position,offset},mode,cell,!!snapshot);
  if(signature(a,sample,owner.stamp+(cell?owner.parent!.stamp:''))!==c.sample.signature){
    releaseFormat(sample);throw Error(sourceExpired);
  }
  return {type:'format-copy',sample};
}
export function recaptureCut(i:Interaction,s:Selection,cut:'block'|'parent'){
  const captured=i.capture();
  if(cut==='parent'&&s.kind==='table'){
    const parentTableCut=captureParentTableCut(i.adapter,s);
    must(parentTableCut,'STALE_TARGET');
    return {...captured,parentTableCut};
  }
  must(cut==='block'&&s.kind==='cells','STALE_TARGET');
  const cellBlockCut=captureCellBlockObjectCut(i.adapter,s,i.cells(s).map(v=>v.cellIdx));
  must(cellBlockCut,'STALE_TARGET');
  return {...captured,cellBlockCut};
}
