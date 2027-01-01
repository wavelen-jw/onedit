import {AIError,fitsReportBytes,reportBudget} from './ai-integration/contract.js';
import type {ReportBlockRole} from './report-block-presets.js';
import { readSectionNumber, romanHeading, readRomanSection } from './report-section-number.js';
import { hasMathNotation, mathSpan } from './latex-symbols.js';
import { Lexer, type MarkedOptions } from './vendor/marked.js';

export type MarkdownMode = 'source' | 'report';
export type MarkdownDiagnostic = { id: string; code: string; line: number; column: number; source: string; message: string; severity: 'error' | 'confirm'; treatment: string };
export type MarkdownRun = { text: string; bold?: boolean; italic?: boolean; strikethrough?: boolean; code?: boolean };
export type MarkdownBlock = { kind: 'paragraph'; runs: MarkdownRun[]; role: 'body' | 'heading' | 'code' | 'quote' | 'list'; level?: number; prefix?: string; reportRole?: ReportBlockRole; quoteGroup?: number } | { kind: 'table'; alignment?: 'left' | 'center' | 'right'; rows: MarkdownRun[][][]; align: ('left' | 'center' | 'right' | null)[] };
export type MarkdownPlan = { version: 1; mode: MarkdownMode; blocks: MarkdownBlock[]; diagnostics: MarkdownDiagnostic[]; ready: boolean; preview: string; clipboardSource?: string; legacyClipboardPagination?: true; latex?: 'literal'|'converted'; renderedHtml?: boolean; trailingParagraphBreaks?: number };
export type MarkdownRequest = { source: string; mode?: MarkdownMode; acceptedDiagnostics?: string[]; fitShortLastLine?:boolean };
export const markdownLimits = Object.freeze({ characters: 100000, blocks: 500, cells: 1000, columns: 12, depth: 8 });
// Check nested list items and table cells before rendering even a comparison preview.
export function boundedMarkdown(source:string, options:MarkedOptions, limit = 10000) {
  const tokens = Lexer.lex(source, options);
  function visit(nodes:readonly unknown[], depth:number) {
    if (depth > 48) throw Error("Markdown 중첩 한도 초과");
    for (const item of nodes) {
      if (--limit < 0) throw Error("Markdown 토큰 한도 초과");
      const node = item as {type?:string, header?: unknown[], rows?: unknown[][], items?: unknown[], tokens?: unknown[]};
      if (node.type === 'table') {
        visit(node.header!, depth+1);
        for (const row of node.rows!) visit(row, depth+1);
      }
      if (node.type === 'list') visit(node.items!, depth+1);
      if (node.tokens?.length) visit(node.tokens, depth+1);
    }
  }
  visit(tokens,0);
  return tokens;
}
export function decodeMarkdownFile(bytes: Uint8Array): string {
  if (bytes.byteLength > 400000) throw Error('Markdown 파일은 UTF-8 400,000 bytes 이하만 지원합니다.');
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}
const decodeEntities = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (raw, key: string) => {
  const named: Record<string,string> = {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:'\u00a0'};
  if (!key.startsWith('#')) return named[key.toLowerCase()] ?? raw;
  const n = key[1]?.toLowerCase() === 'x' ? parseInt(key.slice(2),16) : parseInt(key.slice(1),10);
  return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : raw;
});
// No rendering of HTML and no URL fetching. Unsupported semantics stay visible
// as exact Markdown literals, only after an explicit per-diagnostic acceptance.
export function analyzeMarkdown(request: MarkdownRequest,sdkReport=false,publicReport=false,readSymbols=true): MarkdownPlan {
  const { source, mode = 'source' } = request;
  if(request.fitShortLastLine!==undefined&&typeof request.fitShortLastLine!=='boolean')throw Error('마지막 줄 정리 옵션이 올바르지 않습니다.');
  if (typeof source !== 'string' || !source.trim()) throw Error('비어 있지 않은 Markdown이 필요합니다.');
  const tooLarge=(what:string)=>{
    if(sdkReport)throw new AIError('CONTENT_LIMIT_EXCEEDED',what+' 한도를 넘었습니다. 원문을 내려받거나 보고서를 나누어 주세요.');
    throw Error(what+' 한도 초과');
  };
  if(sdkReport?!fitsReportBytes(source):source.length>markdownLimits.characters)tooLarge('Markdown 입력');
  const blockLimit=sdkReport?reportBudget.markdownBlocks:markdownLimits.blocks;
  const tokenLimit=sdkReport?reportBudget.tokens:10000;
  if (!['source','report'].includes(mode)) throw Error('지원하지 않는 서식 모드입니다.');
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(source)) throw Error('지원하지 않는 제어문자가 있습니다.');
  if (request.acceptedDiagnostics !== undefined && (!Array.isArray(request.acceptedDiagnostics) || request.acceptedDiagnostics.some(x=>typeof x!=='string'))) throw Error('진단 승인 목록이 올바르지 않습니다.');
  if (/\p{Surrogate}/u.test(source)) throw Error('잘못된 Unicode surrogate 입력입니다.');
  const normalized = source.replace(/^\uFEFF/u,'').replace(/\r\n?/g,'\n');
  // Per-parse lexer options. Keep the original source and diagnostic offsets,
  // including the delimiters of unsupported math. Never reinterpret code or links.
  let latex: MarkdownPlan['latex'];
  const mathEnabled=readSymbols && hasMathNotation(normalized);
  const gfm = (): MarkedOptions => ({
    gfm:true, breaks:false,
    ...(mathEnabled ? {extensions:{
      renderers:{}, childTokens:{},
      startInline:[(text:string)=>text.search(/\$|\\(?=\$|\(|\[)|\/\/|mailto:/i)],
      inline:[function(text:string){
        if(this.lexer.state.inLink || this.lexer.state.inRawBlock) return;
        // Marked owns ordinary web links. Also protect file and relative URLs
        // that it would otherwise split into plain text and a math token.
        const url=/^(?:\/\/|mailto:)[^\s<>"']+/i.exec(text)?.[0];
        if(url?.includes('$'))return {type:'math-literal',raw:url,text:url};
        // Let Marked unescape a run of literal backslashes in a single step.
        const slashes=/^\\{2,}/.exec(text)?.[0];
        if(slashes && text[slashes.length]!=='$'){
          const pairs=Math.floor(slashes.length/2);
          return {type:'escape',raw:slashes.slice(0,2*pairs),text:'\\'.repeat(pairs)};
        }
        const span=mathSpan(text,0);
        if(!span || /\t|<(?:[a-z!/]|[?])|\]\(|:\/\//i.test(span.raw))return;
        return {type:'math-literal', ...span};
      }],
    }} : {}),
  });
  const diagnostics: MarkdownDiagnostic[] = [], blocks: MarkdownBlock[] = [];
  // Diagnostics can arrive out of order for nested blocks. Reuse the
  // source offsets instead of repeatedly slicing and splitting the prefix.
  const starts:number[]=[];
  const diagnostic = (code:string, offset:number, raw:string, message:string, severity:'error'|'confirm'='confirm', treatment='원문 Markdown 기호·주소를 문자 그대로 보존') => {
    const pos=Math.min(normalized.length,Math.max(0,offset));
    let lo=0,hi=starts.length;
    while(lo<hi){
      const mid=(lo+hi)>>>1;
      if(starts[mid]<=pos)lo=mid+1;else hi=mid;
    }
    const line=lo,column=pos-starts[lo-1]+1;
    const id=`${code}:${offset}:${diagnostics.length}`;
    diagnostics.push({id,code,line,column,source:raw,message,severity,treatment});
  };
  // Marked pads/truncates ragged cells. Reject this before lexing rather than
  // accepting already-lossy tokens. Escaped pipes do not split cells in GFM.
  const splitRow=(s:string)=>{
    s=s.trim();if(s.startsWith('|'))s=s.slice(1);
    const cells:string[]=[];let begin=0;
    for(let i=0;i<s.length;i++)if(s[i]==='|'){
      let slashes=0;for(let j=i-1;j>=0&&s[j]==='\\';j--)slashes++;
      if(slashes%2===0){cells.push(s.slice(begin,i));begin=i+1;}
    }
    if(begin<s.length||!cells.length)cells.push(s.slice(begin));
    return cells;
  };
  const lines=normalized.split('\n'); let inFence:string|undefined, lineOffset=0;
  for(let i=0;i<lines.length;i++) {
    starts.push(lineOffset);
    const line=lines[i]; const fence=/^ {0,3}(`{3,}|~{3,})/.exec(line);
    if(fence){if(!inFence)inFence=fence[1][0];else if(fence[1][0]===inFence)inFence=undefined;}
    if(!inFence && line.includes('|') && splitRow(line).every(c=>/^\s*:?-{3,}:?\s*$/.test(c)) && i>0){
      const width=splitRow(lines[i-1]).length;
      if(splitRow(line).length!==width)diagnostic('MALFORMED_TABLE',lineOffset,line,'표 구분선 열 수가 머리행과 다릅니다.','error','차단');

    }
    lineOffset+=line.length+1;
  }
  let count=0, cellCount=0, quoteSequence=0;
  const inline=(tokens:any[],base:number,depth=0,style:Omit<MarkdownRun,'text'>={},keepBreaks=false,inCell=false):MarkdownRun[]=>{
    if(depth>markdownLimits.depth)throw Error('Markdown 인라인 중첩 한도 초과');
    const runs:MarkdownRun[]=[];let at=base;
    for(const t of tokens){
      if(++count>tokenLimit)tooLarge('Markdown 토큰');
      const where=normalized.indexOf(t.raw??'',at);const offset=where<0?at:where;at=offset+(t.raw?.length??0);
      if(t.type==='strong'||t.type==='em'||t.type==='del') runs.push(...inline(t.tokens,offset,depth+1,{...style,[t.type==='strong'?'bold':t.type==='em'?'italic':'strikethrough']:true},keepBreaks,inCell));
      else if(t.type==='math-literal') {
        latex=t.text===t.raw ? latex??'literal' : 'converted';
        runs.push({...style,text:t.text});
      }
      else if(t.type==='codespan') runs.push({...style,text:t.text,code:true});
      else if(t.type==='br'||sdkReport&&inCell&&t.type==='html'&&/^<br[ \t]*\/?>$/i.test(t.raw)) runs.push({...style,text:'\n'});
      else if(t.type==='escape') runs.push({...style,text:t.text});
      else if(t.type==='text') {
        if(t.tokens)runs.push(...inline(t.tokens,offset,depth+1,style,keepBreaks,inCell));
        else {
          if (/&(?!(?:amp|lt|gt|quot|apos|nbsp|#\d+|#x[0-9a-f]+);)[a-z][a-z0-9]+;/i.test(t.text)) diagnostic('ENTITY_LITERAL',offset,t.raw,'이 HTML named entity는 해석하지 않고 원문 표기를 보존합니다.');
          if(t.text.includes('\t')) diagnostic('TEXT_TAB',offset,t.raw,'일반 본문 탭의 정지점 변환은 이번 범위에서 지원하지 않습니다.','error','차단');
          const decoded=decodeEntities(keepBreaks?t.text:t.text.replace(/\n/g,' '));
          if(/[\u0000-\u0009\u000b-\u001f\u007f]/u.test(decoded)) diagnostic('ENTITY_CONTROL',offset,t.raw,'문자 참조로 표현된 제어문자는 지원하지 않습니다.','error','차단');
          runs.push({...style,text:decoded});
        }
      } else {
        const code=t.type==='image'?'IMAGE_LITERAL':t.type==='link'?'LINK_LITERAL':t.type==='html'?'HTML_LITERAL':'INLINE_LITERAL';
        diagnostic(code,offset,t.raw,`${t.type}의 원래 기능은 생성하지 않습니다. 원문 표기를 유지하려면 확인하세요.`);
        runs.push({...style,text:t.raw});
      }
    }
    return runs;
  };
  const visit=(tokens:any[],start=0,depth=0,quote=0,quoteGroup?:number)=>{
    if(depth>markdownLimits.depth)throw Error('Markdown 블록 중첩 한도 초과');let cursor=start;
    for(const t of tokens){
      if(++count>tokenLimit)tooLarge('Markdown 토큰');
      const where=normalized.indexOf(t.raw??'',cursor),offset=where<0?cursor:where;cursor=offset+(t.raw?.length??0);
      if(t.type==='space')continue;
      if(sdkReport&&quote&&!['paragraph','text','blockquote','list','hr'].includes(t.type))
        diagnostic('COMPLEX_QUOTE',offset,t.raw,'인용 안의 복합 블록은 변환할 수 없습니다.','error','차단');
      if(t.type==='heading'||t.type==='paragraph'||t.type==='text'){
        if (mode === 'report' && t.type === 'paragraph' && !quote && t.text.includes('\n')) {
          const manual = String(t.text).split('\n');
          // Consecutive hand-written report markers are paragraph boundaries.
          // Leave multiline inline constructs and ordinary prose to GFM.
          const markedLine = (line: string) => /^ {0,3}[□ㅁ○ㅇ][ \t]+\S/u.test(line) || readRomanSection(line);
          if (manual.every(markedLine) &&
              !t.tokens?.some((token: any) => token.type !== 'text' && token.raw?.includes('\n'))) {
            let lineOffset = offset;
            for (const line of manual) {
              blocks.push({kind:'paragraph',role:'body',runs:inline(Lexer.lexInline(line,gfm()),lineOffset)});
              lineOffset += line.length + 1;
            }
            if (blocks.length > blockLimit) tooLarge('문단/블록');
            continue;
          }
        }
        const runs=inline(t.tokens??[{type:'text',text:t.text,raw:t.raw}],offset,0,{},sdkReport&&quote>0);
        blocks.push({kind:'paragraph',role:quote&&mode==='report'?'quote':t.type==='heading'?'heading':quote?'quote':'body',runs,level:t.depth??quote,...(quoteGroup!==undefined?{quoteGroup}:{})});
      } else if(t.type==='blockquote'){
        if(sdkReport){
          // Keep GFM paragraph boundaries and inline token styles. SDK previews
          // map each paragraph to an editable native block, without a shape.
          visit(t.tokens,offset,depth+1,quote+1);
        }else if(mode==='report'){
          // Preserve each consecutive quoted run as one box, including hard
          // line breaks. Blank non-quote lines separate independent boxes.
          const chunks:string[][]=[];let part:string[]=[];
          for(const line of String(t.raw).replace(/\n+$/,'').split('\n')){
            if(!line.trim()){if(part.length)chunks.push(part);part=[];continue;}
            part.push(line.replace(/^ {0,3}> ?/,''));
          }
          if(part.length)chunks.push(part);
          for(const chunk of chunks)visit(Lexer.lex(chunk.join('\n'),gfm()),offset,depth+1,quote+1,quoteGroup??++quoteSequence);
        }else visit(t.tokens,offset,depth+1,quote+1);
      }
      else if(t.type==='code'){
        const rawLines=String(t.raw).replace(/\n+$/,'').split('\n');
        if(mode==='report'&&!t.lang&&!/^ {0,3}[`~]{3}/.test(t.raw)&&rawLines.every((line:string)=>/^ +[-*※] +\S/.test(line))){
          // Unfenced, explicitly marked report lines can have indentation
          // without a GFM parent. Fenced and ordinary code remain code.
          for(const line of rawLines){
            const m=/^( +)([-*※]) +(.*)$/.exec(line)!;
            blocks.push({kind:'paragraph',role:'list',runs:inline(Lexer.lexInline(m[3],gfm()),offset),level:1+Math.ceil(m[1].length/2),prefix:m[2]+' '});
          }
          if(blocks.length>blockLimit)tooLarge('문단/블록');
          continue;
        }
        const rawTabs=t.raw.includes('\t');
        if(rawTabs)diagnostic('CODE_TAB',offset,t.raw,'코드 내 탭은 글꼴/탭정지점에 따라 배치가 다릅니다. 이번 버전은 탭 코드를 차단합니다.','error','차단');
        for(const line of t.text.split('\n')) blocks.push({kind:'paragraph',role:'code',runs:[{text:line,code:true}]});
        if(t.lang)diagnostic('CODE_LANGUAGE',offset,t.raw,`코드 언어(${t.lang})의 구문 강조는 적용하지 않습니다. 코드 내용·공백·줄은 보존합니다.`,'confirm','언어 표시는 문서 속성으로 저장하지 않고 코드 내용·공백·줄 보존');
      } else if(t.type==='list'){
        let n=Number(t.start)||1;
        for(const item of t.items){
          const itemOffset=normalized.indexOf(item.raw,offset);const rawMarker=/^\s*([-+*]|\d+[.)])/.exec(item.raw)?.[1]??(t.ordered?`${n}.`:'-');n++;
          // Report lines with an explicit unindented note/plain continuation
          // are independent blocks, while source-mode GFM remains unchanged.
          let itemTokens=item.tokens,tail='',tailOffset=0;
          if(mode==='report'&&!quote){
            const rawLines=String(item.raw).split('\n'),indent=/^ */.exec(rawLines[0])![0].length;
            const cut=rawLines.findIndex((line:string,i:number)=>i>0&&line.trim()&&/^ */.exec(line)![0].length<=indent&&!/^ *(?:[-+*]|\d+[.)]) +/.test(line));
            if(cut>0){const head=rawLines.slice(0,cut).join('\n');tail=rawLines.slice(cut).join('\n');tailOffset=Math.max(offset,itemOffset)+head.length+1;itemTokens=Lexer.lex(head.replace(/^ *([-+*]|\d+[.)]) +/,''),gfm());}
          }
          const before=blocks.length;visit(itemTokens.filter((token:any)=>token.type!=='checkbox'),Math.max(offset,itemOffset),depth+1,quote,quoteGroup);
          for(const [index, continuation] of blocks.slice(before).entries()){
            if(continuation.kind!=='paragraph'||(['quote','code','heading'].includes(continuation.role)&&!(mode==='report'&&quote&&continuation.role==='quote'))) diagnostic('COMPLEX_LIST',Math.max(offset,itemOffset),item.raw,'목록 안 표·코드·인용·제목은 아직 구조 보존을 검증하지 않았습니다.','error','차단');
            else if(continuation.role==='body'){
              // GFM can absorb a two-space report note into the previous dash
              // item. Give it its existing reference preset rather than a
              // second list marker and the parent item's spacing.
              const note = index>0 && mode==='report' && !quote &&
                /^\s*※\s+\S/u.test(continuation.runs.map(run=>run.text).join(''));
              if(!note){continuation.role='list';continuation.level=depth+1;}
            }
          }
          const first=blocks[before];
          if(!first || first.kind!=='paragraph')diagnostic('LIST_STRUCTURE',offset,item.raw,'첫 내용이 문단이 아닌 목록은 지원하지 않습니다.','error','차단');
          else {
            const orderedChild=mode==='report'&&!quote&&!item.task&&rawMarker==='-'&&first.role==='list'&&/^\d+[.)] /u.test(first.prefix??'')
              ? first.prefix : undefined;
            first.role=quote&&mode==='report'?'quote':'list';first.level=depth+1+(depth===0&&mode==='report'?Math.ceil((/^ */.exec(t.raw)?.[0].length??0)/2):0);if(quoteGroup!==undefined)first.quoteGroup=quoteGroup;first.prefix=orderedChild??(rawMarker+' '+(item.task?(item.tokens.find((token:any)=>token.type==='checkbox')?.raw??`[${item.checked?'x':' '}] `):''));
            // Native numbering is intentionally not synthesized. Literal marker
            // preserves authored numbers; diagnostic discloses no auto-renumber.
          }
          if(tail)visit(Lexer.lex(tail,gfm()),tailOffset,depth,quote,quoteGroup);
        }
      } else if(t.type==='table'){
        const rows=[t.header,...t.rows];cellCount+=rows.length*t.header.length;
        if(t.header.length>markdownLimits.columns || rows.length*t.header.length>markdownLimits.cells || (!sdkReport&&cellCount>markdownLimits.cells))tooLarge('표 크기');
        if(sdkReport&&cellCount*4>reportBudget.work)tooLarge('표 조판량');
        const rawRows=t.raw.replace(/\n+$/,'').split('\n');let rowAt=offset;
        for(let n=0;n<rawRows.length;n++){
          if(n!==1 && splitRow(rawRows[n]).length!==t.header.length)diagnostic('MALFORMED_TABLE',rowAt,rawRows[n],'표 행의 열 수가 다릅니다. 생략/채움 없이 차단합니다.','error','차단');
          rowAt+=rawRows[n].length+1;
        }
        let rowOffset=offset;
        blocks.push({kind:'table',rows:rows.map((r:any[],ri:number)=>{
          const line=rawRows[ri===0?0:ri+1]??'',parts=splitRow(line);let cellAt=rowOffset;
          const rendered=r.map((c:any,ci:number)=>{const start=normalized.indexOf(parts[ci]?.trim()??'',cellAt);const at=start<0?cellAt:start;cellAt=at+(parts[ci]?.trim().length??0)+1;return inline(c.tokens,at,0,{},false,true);});
          rowOffset+=line.length+1+(ri===0?(rawRows[1]?.length??0)+1:0);return rendered;
        }),align:t.align});
      } else {
        diagnostic(t.type==='html'?'HTML_LITERAL':mode==='report'&&t.type==='hr'?'RULE_LITERAL':'BLOCK_LITERAL',offset,t.raw,`${t.type}는 원문 기호를 문자로 보존하는 처리만 지원합니다.`);
        for(const line of t.raw.replace(/\n$/,'').split('\n')) blocks.push({kind:'paragraph',...(sdkReport&&quote?{role:'quote' as const,level:quote}:{role:'body' as const}),runs:[{text:line}]});
      }
      if(blocks.length>blockLimit)tooLarge('문단/블록');
    }
  };
  const tokens=boundedMarkdown(normalized,gfm(),tokenLimit);
  if(Object.keys(tokens.links).length){
    const definition=/^ {0,3}\[[^\]]+\]:/m.exec(normalized);
    diagnostic('REFERENCE_DEFINITIONS',definition?.index??0,definition?.[0]??'', '참조형 링크 정의의 원문 위치·주소 보존은 아직 지원하지 않습니다. 인라인 링크로 직접 변경한 뒤 다시 확인하세요.','error','차단');
  }
  visit(tokens);
  if(mode==='report'){
    let informalParent=false;
    let symbolReport = false;
    let sectionSequence = 0;
    let numberedSection: number | undefined;
    const textOf=(runs:MarkdownRun[])=>runs.map(r=>r.text).join('');
    const beginsWithDigit=(runs:MarkdownRun[])=>/^\s*\d/u.test(textOf(runs));
    const consumePrefix = (runs: MarkdownRun[], prefix: string) => {
      let length = prefix.length;
      while(length&&runs.length){const n=Math.min(length,runs[0].text.length);runs[0]={...runs[0],text:runs[0].text.slice(n)};length-=n;if(!runs[0].text)runs.shift();}
      return prefix.trim();
    };
    const stripPrefix = (runs: MarkdownRun[], pattern: RegExp) => {
      const prefix = pattern.exec(textOf(runs))?.[0];
      return prefix ? consumePrefix(runs, prefix) : undefined;
    };
    for(const b of blocks){
      // A table can belong to the current report subitem. The next explicit
      // heading or ordinary body paragraph owns its own hierarchy boundary.
      if(b.kind!=='paragraph')continue;
      if(b.role==='quote')continue;
      if(b.role==='heading'){
        informalParent = false;
        // Keep authored title text intact and leave the section counter untouched.
        if(publicReport && b===blocks[0] && b.level===2){
          b.reportRole='title';
          continue;
        }
        const level = b.level ?? 1;
        if(publicReport&&level>1&&/^□\s+\S/u.test(textOf(b.runs))){
          stripPrefix(b.runs,/^□\s*/u);
          b.reportRole='subtitle';b.prefix='□ ';continue;
        }
        b.reportRole = level === 1 ? "title" : level === 2 ? "section"
          : level === 3 && numberedSection !== undefined ? "subsection" : "subtitle";
        if (level <= 2) symbolReport = false;
        // A decorative bullet may surround an explicit number. Keep the
        // last number and emit a single formatting prefix.
        let marker: string | undefined;
        const decorative = /^[□■ㅁㅇ○◦●*※-]$/u;
        const headingMarker = level > 1
          ? /^(?:[□■ㅁㅇ○◦●*※-]|[IVXLCDM]+[.)]|[\u2160-\u217f]+[.)])(?:\s+|$)/u
          : /^(?:[□■ㅁㅇ○◦●*※-]|\d+[.)]|[IVXLCDM]+[.)])\s+/u;
        for(let n=0;n<markdownLimits.depth;n++){
          // Read compound ordinals before the single-number rule, including
          // headings that consist entirely of the marker.
          const numeric=level>1
            ? stripPrefix(b.runs,/^\d+(?:\.\d+)+(?:[.)])?(?:\s+|$)/u)
              ??stripPrefix(b.runs,/^\d+[.)](?:\s+|$)/u)
            : undefined;
          const next=numeric??stripPrefix(b.runs,headingMarker);
          if (!next) break;
          if (!marker || !decorative.test(next)) marker = next;
        }
        const suppliedNumber = marker && !decorative.test(marker) ? marker : undefined;
        if (level === 1) {
          numberedSection = undefined;
        } else if (level === 2) {
          const specified = suppliedNumber === undefined ? undefined : readSectionNumber(suppliedNumber);
          if (suppliedNumber !== undefined && specified === undefined) {
            // Keep nonstandard explicit labels intact without using them as a counter.
            b.prefix = suppliedNumber + " ";
            numberedSection = undefined;
          } else {
            sectionSequence = specified ?? sectionSequence + 1;
            numberedSection = sectionSequence;
            b.prefix = romanHeading(numberedSection) + ". ";
          }
        } else {
          const child = suppliedNumber && /^(\d+)\.(\d+)[.)]?$/u.exec(suppliedNumber);
          if (level === 3 && child && Number(child[1]) === numberedSection) {
            b.prefix = child[2] + ". ";
          } else if (suppliedNumber) {
            b.prefix = suppliedNumber + " ";
          } else if (publicReport && /^\d+(?:년|월|일|분기|차|회|주)(?:\s|$)/u.test(textOf(b.runs))) {
            b.prefix = "□ ";
          } else if (beginsWithDigit(b.runs)) {
            b.prefix = "";
          } else if (marker) {
            b.prefix = "□ ";
          }
        }
      }else if(b.role==='list'){
        let marker=b.prefix?.trim()??'-';
        // An authored reference inside a dash item uses the reference preset.
        // Keep the text runs after the marker, including their inline emphasis.
        if (marker === '-' && !b.runs[0]?.code && stripPrefix(b.runs, /^\s*※[ \t]+(?=\S)/u)) marker = '※';
        const nestedDash = marker === '-' && symbolReport && numberedSection === undefined;
        const level=Math.min(4,(b.level??1)+(informalParent&&(b.level??1)===1?1:0));
        b.reportRole = nestedDash ? 'symbolDetail'
          : marker==='*'?'reference1':marker==='※'?'reference2':level===1?'body1':level===2?'body2':level===3?'reference1':'reference2';
        if(sdkReport&&/^[-+*]\s+\[[ xX]\]$/.test(marker))b.prefix=marker+' ';
        else if(/^\d+[.)]/u.test(marker))b.prefix=b.prefix?.trimStart();
        else if((b.reportRole==='body1'||b.reportRole==='body2'||b.reportRole==='symbolDetail')&&/^\s*\d+[.)]\s/u.test(textOf(b.runs)))b.prefix='';
        else delete b.prefix;
      }else if(b.role==='body'){
        const chapter = readRomanSection(textOf(b.runs));
        if (chapter) {
          consumePrefix(b.runs, chapter.prefix);
          sectionSequence = numberedSection = chapter.number;
          b.reportRole = 'section';
          b.prefix = romanHeading(sectionSequence) + '. ';
          symbolReport = informalParent = false;
          continue;
        }
        const marker=stripPrefix(b.runs,/^\s*(?:[○◦●※□]\s*|[ㅇㅁ](?:\s+|(?=\d))|\*\s+)/u);
        if (marker) {
          const square = marker === '□' || marker === 'ㅁ';
          const circle = /^[ㅇ○◦●]$/u.test(marker);
          if (numberedSection === undefined && (square || circle)) symbolReport = true;
          b.reportRole = circle ? (numberedSection === undefined ? 'symbolBody' : 'body1') : marker === '*' ? 'reference1' : marker === '※' ? 'reference2'
            : numberedSection === undefined ? 'subtitle' : 'subsection';
          informalParent = circle;
          // In public reports a written square and the section number are both intentional.
          const keepSquare = publicReport && marker === '□';
          if (!keepSquare && (square || circle) && beginsWithDigit(b.runs)) b.prefix = '';
          else if (marker === 'ㅇ') b.prefix = 'ㅇ ';
        } else {
          b.reportRole = 'text';
          informalParent = false;
        }
      }
    }
  }
  if(blocks.some(b=>b.kind==='paragraph'&&b.role==='heading')) diagnostic('HEADING_PRESENTATION',0,'','제목 수준 1~6은 글자 크기·굵게로 구분합니다. 문서 개요/목차의 제목 메타데이터는 생성하지 않습니다.','confirm','제목 내용·수준별 시각 서식 보존; 개요 메타데이터 없음');
  if(blocks.some(b=>b.kind==='paragraph'&&b.role==='list')) diagnostic('LITERAL_LIST_MARKERS',0,'',mode==='report'?'목록 수준은 기본블록의 표시 기호로 적용합니다. 작성된 번호·체크상태는 유지합니다.':'목록 번호·체크상태는 정확한 표시 문자로 보존합니다. 자동 번호/체크 컨트롤은 아닙니다.','confirm','원 번호·마커 문자와 들여쓰기 보존; 자동 재번호 없음');
  if(sdkReport&&blocks.some(b=>b.kind==='paragraph'&&b.role==='quote'))
    diagnostic('QUOTE_PRESENTATION',0,'','인용문은 왼쪽 여백이 있는 본문 문단으로 표시합니다.','confirm','편집 가능한 들여쓴 문단');
  if(mode==='report')diagnostic('REPORT_PRESENTATION',0,'',sdkReport?'보고서 문단 서식을 적용합니다.':'기본블록 서식과 보고서 목록 기호를 적용하고 인용은 글상자로 만듭니다.','confirm',sdkReport?'문단과 인용 여백 보존':'본문 내용 유지, 기본블록 기호·서식 및 인용 글상자 적용');
  if(!blocks.length)throw Error('생성할 내용이 없습니다.');
  const known=new Set(diagnostics.map(d=>d.id));
  if(request.acceptedDiagnostics?.some(id=>!known.has(id)))throw Error('현재 원문에 없는 진단 승인입니다. 다시 미리보세요.');
  const accepted=new Set(request.acceptedDiagnostics??[]);
  const ready=diagnostics.every(d=>d.severity!=='error'&&accepted.has(d.id));
  const preview=blocks.map(b=>b.kind==='paragraph'?(b.prefix??'')+b.runs.map(r=>r.text).join(''):b.rows.map(row=>row.map(c=>c.map(r=>r.text).join('')).join(' | ')).join('\n')).join('\n');
  return {version:1,mode,blocks,diagnostics,ready,preview,...(latex?{latex}:{})};
}
