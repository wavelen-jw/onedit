import {hasTextBox} from './core-model-reads.js';
import { pixelsToHu } from "./layout-units.js";
import {reportBlockFormat} from './report-block-presets.js';
import {initializeBlankDocument} from './blank-document-defaults.js';
import {analyzeMarkdown,type MarkdownRequest,type MarkdownRun} from './markdown-import.js';
import {alignReportPrefix,executeReportBlockSteps,formatEmptyCommandParagraph} from './report-block-command.js';
import {RhwpAdapter} from './adapter.js';
import type {Interaction} from './interaction.js';
import {headerFooterCatalog} from './header-footer.js';
import {siblingDocument} from './core-runtime.js';
import type {HwpDocument} from '../development/core/rhwp.js';
import {fitShortLastLine} from './markdown-line-fit.js';
import {fitMarkdownTable} from './markdown-table-fit.js';
import {assertValidatedMergedGrids,constructFreshMergedGrid,type MergedGridBlock,type NativeDocumentPlan} from './ai-merged-grid.js';
import {withSelectionRollback} from './selection-rollback.js';
import {copy,type PaintedRun,type Position,type Props,type Run,type Selection} from './model.js';
import {hasRunSource} from './core-wire.js';

const gfmTableFont = '맑은 고딕';
const gfmHeaderBackground = '#DDEBF7';

/** @internal Safety of the generated Edit document, not source visual fidelity.
 * Native page/line and render frames are the authority; never fix dimensions
 * after the fact or attach imported markup. No cross-event geometry cache. */
export function assertMarkdownSafety(a:RhwpAdapter){
  // Coordinates in getPageInfo and getPageTextLayout are independently
  // rounded for display. Validate bounds in the same native page projection.
  const issues: { page: number; type: string; bounds?: Rect; allowed?: Rect; owner?: LayoutNode[] }[] = [];
  for (let page = 0; page < a.pageCount; page++) {
    const tree: LayoutNode = a.call('getPageRenderTree', page, true);
    const body = tree.children?.find(node => node.type === 'Body')?.bbox;
    if (!body) {
      issues.push({page, type:'body-frame'});
      continue;
    }
    const walk = (node: LayoutNode, cell?: Rect, ancestors: LayoutNode[] = []) => {
      const { children, ...owner } = node;
      const path = [...ancestors, owner];
      const box = node.bbox;
      if (node.type === 'Table' && !within(box, body))
        issues.push({page, type:'table', bounds:box, allowed:body, owner:path});
      if (node.type === 'TextRun' && node.text) {
        const line = ancestors.at(-1);
        if (!withinTextLine(box, body, line, node.text.length))
          issues.push({page, type:'body', bounds:box, allowed:body, owner:path});
        if (cell && !withinTextLine(box, cell, line, node.text.length))
          issues.push({page, type:'cell-text', bounds:box, allowed:cell, owner:path});
      }
      for (const child of children ?? []) walk(child, node.type === 'Cell' ? box : cell, path);
    };
    walk(tree);
    if (!issues.length) bodyRunGeometry(a,page,a.paintedRuns(page),undefined,tree);
  }
  if (issues.length) throw Object.assign(Error('가져온 내용이 페이지 여백이나 표 셀을 넘어갑니다. 원본 문서는 유지했습니다.'), {
    code:'MARKDOWN_LAYOUT_UNSAFE', details:[...new Set(issues.map(issue => `page${issue.page}:${issue.type}`))], geometry:issues,
  });
}

/** Existing HWPX only: a native Header/Footer text run can be outside the
 * body. Exempt it only when its explicit owner, geometry and unique matching
 * text-layout run agree. The caller compares this proof across the edit. */
export function existingHwpxLayoutProof(a:RhwpAdapter, memo=false):string{
  return inspectMarkdownLayout(a,true,memo);
}

type Rect={x:number;y:number;w:number;h:number};
export type LayoutNode={type:string; bbox:Rect; text?:string; pi?:number; secIdx?:number; charStart?:number; ci?:number; row?:number; col?:number; children?:LayoutNode[]};
function rectValues(b:Rect){return [b.x,b.y,b.w,b.h];}
function within(r:Rect,b:Rect){
  return r.x>=b.x&&r.y>=b.y&&r.x+r.w<=b.x+b.w&&r.y+r.h<=b.y+b.h;
}
function withinTextLine(run:Rect, frame:Rect, line:LayoutNode|undefined, units:number):boolean {
  if (within(run, frame)) return true;
  if (line?.type !== 'TextLine') return false;
  const bounds = line.bbox, bottom = frame.y + frame.h;
  if ([run, bounds].some(box => box.x < frame.x || box.y < frame.y || box.y + box.h > bottom)) return false;
  const right = frame.x + frame.w, lineRight = bounds.x + bounds.w;
  // A justified line sums distributed glyph advances before computing the
  // final run width. Both the line and run end at the frame, but an indented
  // line can arrive there through different floating-point edge sums.
  const edgeRoundoff = 4 * Number.EPSILON * Math.max(Math.abs(lineRight), Math.abs(right));
  if (Math.abs(lineRight - right) > edgeRoundoff) return false;
  const edge = run.x + run.w;
  const roundoff = (units + 2) * Number.EPSILON * Math.max(Math.abs(edge), Math.abs(right));
  return edge - right <= roundoff;
}
function runKey(pi:number,text:string,b:Rect){return JSON.stringify([pi,text,...rectValues(b)]);}
function plainPageRun(r:Run){
  return r.parentParaIdx===undefined&&r.controlIdx===undefined&&
    r.cellIdx===undefined&&r.cellParaIdx===undefined&&r.cellPath===undefined;
}
// Text layout rounds x and w independently. Use its address and projected box
// for identity only. The physical line, run and frame come from the exact tree.
export function bodyRunGeometry(a:RhwpAdapter,page:number,runs:PaintedRun[],
  tree:LayoutNode=a.call('getPageRenderTree',page),
  exact:LayoutNode=a.call('getPageRenderTree',page,true)) {
  const reject=():never=>{throw Object.assign(Error('본문 줄과 원문 위치를 확인할 수 없습니다.'),{
    code:'MARKDOWN_LAYOUT_UNSAFE',details:[`page${page}:body`],
  })};
  const bodies=exact.children?.filter(n=>n.type==='Body');
  if(exact.type!=='Page'||bodies?.length!==1||!bodies[0].bbox)return reject();
  const body=bodies[0].bbox;
  const plain=new Map<string,Run>();
  const key=(sec:number,pi:number,start:number,b:Rect)=>[sec,pi,start,...rectValues(b)].join('/');
  const sources=new Map<string,string[]>();
  const checked=new Set<PaintedRun>();
  for(const r of runs){
    if(!r.text||!hasRunSource(r)||!plainPageRun(r))continue;
    const id=key(r.secIdx,r.paraIdx,r.charStart,r);
    if(plain.has(id))return reject();
    plain.set(id,r);
  }
  function visit(node:LayoutNode,display:LayoutNode,parent?:LayoutNode){
    if(!display||node.type!==display.type||node.pi!==display.pi||node.text!==display.text||
      node.children?.length!==display.children?.length)return reject();
    if(node.type==='TextRun'&&node.text&&node.secIdx!==undefined){
      if(node.pi===undefined||node.charStart===undefined)return reject();
      const r=plain.get(key(node.secIdx,node.pi,node.charStart,display.bbox));
      const length=Array.from(node.text).length;
      if(!r||checked.has(r)||r.text!==node.text||parent?.type!=='TextLine'||parent.pi!==node.pi||
        !withinTextLine(node.bbox,body,parent,length))return reject();
      const id=r.secIdx+'/'+r.paraIdx;
      let source=sources.get(id);
      if(!source){
        source=Array.from(a.text({kind:'body',sec:r.secIdx,para:r.paraIdx,offset:0}));
        sources.set(id,source);
      }
      if(source.slice(r.charStart,r.charStart+length).join('')!==r.text)return reject();
      checked.add(r);
    }
    if(['Page','Body','Column','TextLine'].includes(node.type))
      node.children?.forEach((child,i)=>visit(child,display.children![i],node));
  }
  visit(exact,tree);
  return checked;
}

function inspectMarkdownLayout(a:RhwpAdapter,existing:boolean,memo=false):string{
  const issues:string[]=[],proof:unknown[]=[];
  for(let page=0;page<a.pageCount;page++){
    const info=a.readLayout('getPageInfo',page),runs=a.paintedRuns(page),top=info.headerArea.y+info.headerArea.height,bottom=info.footerArea.y;
    const tree=a.call('getPageRenderTree',page);
    const checked=bodyRunGeometry(a,page,runs,tree);
    const outsideBody=(r:PaintedRun)=>!checked.has(r)&&(r.x<info.bodyLeft||r.x+r.w>info.bodyRight||r.y<top||r.y+r.h>bottom);
    const decorations=new Set<PaintedRun>();
    if(existing&&tree.type==='Page'){
      const candidates=new Map<string,Run[]>();
      for(const r of runs){
        if(!r.text||!outsideBody(r)||!hasRunSource(r)||!plainPageRun(r))continue;
        const key=runKey(r.paraIdx,r.text,r),group=candidates.get(key)??[];
        group.push(r);candidates.set(key,group);
      }
      for(const owner of tree.children??[]){
        if(owner.type!=='Header'&&owner.type!=='Footer')continue;
        const area=owner.type==='Header'?info.headerArea:info.footerArea;
        const bounds={x:area.x,y:area.y,w:area.width,h:area.height};
        if(!owner.bbox||JSON.stringify(rectValues(owner.bbox))!==JSON.stringify(rectValues(bounds))){
          issues.push(`page${page}:decoration-frame`);continue;
        }
        const matched:Run[]=[];
        // Restrict the exception to direct native header/footer text lines.
        for(const line of owner.children??[]){
          if(line.type!=='TextLine')continue;
          for(const leaf of line.children??[]){
            if(leaf.type!=='TextRun'||!leaf.text)continue;
            const box=leaf.bbox;
            if(!box||leaf.pi===undefined||leaf.pi!==line.pi||!within(box,bounds)){
              issues.push(`page${page}:decoration-text`);continue;
            }
            const group=candidates.get(runKey(leaf.pi,leaf.text,box));
            if(group?.length!==1||decorations.has(group[0])){
              issues.push(`page${page}:decoration-owner`);continue;
            }
            decorations.add(group[0]);matched.push(group[0]);
          }
        }
        // Include the full owned subtree and full text layout records, so
        // a different resource, style, owner or position cannot be exempted.
        if(owner.children?.length)proof.push([page,owner,matched]);
      }
    }
    for(const r of runs)if(r.text&&outsideBody(r)&&!decorations.has(r))issues.push(`page${page}:body`);
    // A memo replacement cannot target a nested cell. A pre-existing
    // line ending in a space can extend beyond its clipped cell, still inside
    // both the real table and parent cell. Bind the exact native subtree and
    // path to the original. A new, moved or changed overhang fails equality.
    const walk=(node:LayoutNode,cell?:Rect,outer?:Rect,table?:Rect,path:number[]=[])=>{
      const box=node.bbox as Rect|undefined;
      if(node.type==='Table'&&box&&!within(box,{x:info.bodyLeft,y:top,w:info.bodyRight-info.bodyLeft,h:bottom-top}))issues.push(`page${page}:table`);
      if(node.type==='TextRun'&&node.text&&cell&&box&&!within(box,cell)){
        if(memo && outer && table && node.text.endsWith(' ') &&
           box.x>=cell.x && box.y>=cell.y && box.y+box.h<=cell.y+cell.h &&
           box.x+box.w>cell.x+cell.w && within(box,outer) && within(box,table)){
          proof.push(['nested-line',page,path,outer,table,cell,node]);
        }else issues.push(`page${page}:cell-text`);
      }
      const childCell=node.type==='Cell';
      const address=node.type==='Cell'?[...path,node.row??-1,node.col??-1]:
        node.type==='Table'?[...path,node.pi??-1,node.ci??-1]:path;
      for(const child of node.children??[])walk(child,childCell?box:cell,childCell?cell:outer,
        node.type==='Table'?box:table,address);
    };walk(memo?a.call('getPageRenderTree',page,true):tree);
  }
  if(issues.length)throw Object.assign(Error('가져온 내용이 페이지 여백이나 표 셀을 넘어갑니다. 원본 문서는 유지했습니다.'),{code:'MARKDOWN_LAYOUT_UNSAFE',details:[...new Set(issues)]});
  return existing?JSON.stringify([headerFooterCatalog(a),proof]):"";
}

/** Clipboard text keeps the receiving font unless the Markdown selects code. */
export function markdownInlineFormat(run:MarkdownRun, codeFont = 'monospace'):Props {
  return {
    ...(run.bold ? {bold:true} : {}),
    ...(run.italic ? {italic:true} : {}),
    ...(run.strikethrough ? {strikethrough:true} : {}),
    ...(run.code ? {fontFamily:codeFont} : {}),
  };
}

// The bundled blank is a binary HWP. Start table specs on its empty HWPX
// equivalent so shared column tracks use the target container's layout rules.
// No authored content is exported or reopened to repair a mismatch.
function emptyHwpxDraft(source: HwpDocument) {
  const blank = siblingDocument(source);
  try {
    const adapter = new RhwpAdapter(blank);
    initializeBlankDocument(adapter, "markdown");
    return siblingDocument(blank, adapter.exportChecked().bytes);
  } finally {
    blank.free();
  }
}

function markdownDraft(source: Interaction, plan?: NativeDocumentPlan) {
  const doc = plan?.hwpxTableDraft ? emptyHwpxDraft(source.adapter.doc) : siblingDocument(source.adapter.doc);
  try {
    const adapter = new RhwpAdapter(doc), editor = source.createDraftEditor(adapter);
    if (!plan?.hwpxTableDraft) initializeBlankDocument(adapter, "markdown");
    return {doc, adapter, editor, dispose() {
      try { editor.history.clear(); }
      finally { doc.free(); }
    }};
  } catch (error) {
    doc.free();
    throw error;
  }
}

// Query the final detached Core document, never the visible editor or a text-width estimate.
export function measureBlocks(a:RhwpAdapter, locations:{kind:'paragraph'|'table';paragraph:number;text?:string}[]):import('./ai-host-v1/wire.js').BlockLines[]{
  // After synthetic line segments are discarded, getLineInfo can count only
  // the first hard-break segment. Count the actual body lines for those
  // paragraphs, without attributing any table cell lines to their owner.
  const multiline=new Set(locations.filter(l=>l.text?.includes('\n')).map(l=>l.paragraph));
  const painted=new Map<number,number>();
  if(multiline.size){
    const count=(node:LayoutNode)=>{
      if(node.type==='TextLine'&&node.pi!==undefined&&multiline.has(node.pi))
        painted.set(node.pi,(painted.get(node.pi)??0)+1);
      if(['Page','Body','Column'].includes(node.type))node.children?.forEach(count);
    };
    for(let page=0;page<a.pageCount;page++)count(a.call('getPageRenderTree',page,true));
  }
  return locations.map(({kind,paragraph:para,text},index)=>{
    const unknown={index,lineCount:null,firstPage:null,lastPage:null};
    if(kind==='table')return {...unknown,reason:'TABLE' as const};
    const first={kind:'body' as const,sec:0,para,offset:0};
    try{
      if(a.text(first)!==text)return {...unknown,reason:'UNAVAILABLE' as const};
      const native=a.bodyLine(first);
      const lineCount=multiline.has(para)?painted.get(para):native.lineCount;
      if(!lineCount)return {...unknown,reason:'UNAVAILABLE' as const};
      try{
        const last={...first,offset:a.length(first)};
        const firstPage=a.rect(first).pageIndex+1,lastPage=a.rect(last).pageIndex+1;
        if(Number.isSafeInteger(firstPage)&&Number.isSafeInteger(lastPage)&&firstPage>=1&&firstPage<=lastPage&&lastPage<=a.pageCount)
          return {index,lineCount,firstPage,lastPage};
      }catch{ /* a line count can be available without caret geometry */ }
      return {...unknown,lineCount};
    }catch{return {...unknown,reason:'UNAVAILABLE' as const}}
  });
}
// Only the composer of a new blank draft owns this operation. Synthetic
// line arrays on body and table-host paragraphs are omitted by the HWPX
// writer. Measuring them while appending would permanently encode temporary
// overflows as explicit page breaks. Let Core derive the same flow as the
// reader before making any break decision, without serializing a trial file.
function refreshDraftFlow(a:RhwpAdapter){
  a.completeLocalBodyFlow();
  a.invalidateUpdateReads();
  a.doc.finalizeFreshTableLayout();
}

function overflowingBlock(body:LayoutNode):number|undefined{
  const bottom=body.bbox.y+body.bbox.h;
  function first(node:LayoutNode,host?:number):number|undefined{
    const object=node.type==='Table'||node.type==='Shape';
    const owner=host??node.pi;
    if((object||node.type==='TextRun'&&node.text)&&node.bbox.y+node.bbox.h>bottom)
      return owner;
    for(const child of node.children??[]){
      const result=first(child,object?owner:host);
      if(result!==undefined)return result;
    }
  }
  return first(body);
}

// A heading and the first line of the next body block (or the start of
// its table) belong together. Use the generated paragraph IDs, since quotes
// may combine multiple input blocks. Inspect the painted owners, never an
// empty tail caret or the contents of a nested table cell.
function reportBoundary(a:RhwpAdapter,page:number,overflow:number|undefined,headings:Set<number>){
  const owners=(n:number)=>a.runs(n).filter(r=>r.secIdx===0&&r.text).map(r=>r.parentParaIdx??r.paraIdx);
  const current=new Set(owners(page));
  const last=Array.from(current).at(-1);
  const trailing=last!==undefined&&headings.has(last)&&page+1<a.pageCount;
  if(overflow===undefined&&!trailing)return;
  const next=trailing?owners(page+1):[];
  const split=last!==undefined&&next.includes(last);
  // Pick the boundary before setting any break. A second pass that moves
  // the heading alone would leave the old forced break on its follower.
  let start=overflow??last!;
  while(headings.has(start-1)&&current.has(start-1))start--;
  if(start>0&&Array.from(current).some(p=>p<start))return start;
  // A group already at the top cannot be moved as a whole. A real
  // overflow still needs the usual fit check. Never create a blank page.
  if(split&&overflow===undefined)throw Error('보고서 제목이 한 쪽을 넘습니다.');
  return overflow;
}

function* paginateDraft(a:RhwpAdapter,locations:{paragraph:number}[],headings:Set<number>){
  refreshDraftFlow(a);
  const available=new Set(locations.map(l=>l.paragraph));
  for(let page=0;page<a.pageCount;){
    const tree:LayoutNode=a.call('getPageRenderTree',page,true);
    const body=tree.children?.find(n=>n.type==='Body');
    if(!body)throw Error('조판할 본문 영역을 확인하지 못했습니다.');
    const overflow=overflowingBlock(body);
    const para=headings.size?reportBoundary(a,page,overflow,headings):overflow;
    if(para===undefined){page++;continue;}
    const p={kind:'body' as const,sec:0,para,offset:0};
    if(para===0||!available.delete(para)||a.paraProps(p).pageBreakBefore)
      throw Error('한 쪽 안에 안전하게 배치할 수 없는 블록입니다. 내용을 나누어 주세요. 원본 문서는 유지했습니다.');
    a.paragraph(p,{pageBreakBefore:true});
    refreshDraftFlow(a);
    page=Math.max(0,page-1);
    yield;
  }
}

function exportMarkdownDraft(a: RhwpAdapter, plan: NativeDocumentPlan) {
  const {bytes} = a.exportChecked();
  verifyMergedRoundtrip(a.doc, a, plan, bytes);
  return {bytes, pageCount: a.pageCount};
}

export function captureMarkdownBody(target:Interaction,section:number,plan:NativeDocumentPlan){
  const {doc,adapter:a,editor,dispose}=markdownDraft(target);
  try{
    a.call('setPageDef',0,JSON.stringify(target.adapter.readModel('getPageDef',section)));
    const {locations}=applyDocumentPlan(editor,plan);
    const end=editor.selection.focus;
    if(end.kind!=='body'||end.sec!==0)throw Error('마크다운 끝 위치를 확인할 수 없습니다.');
    return {fragment:doc.captureBodyClipboard(0,0,0,end.para,end.offset),locations};
  }finally{dispose();}
}

export function applyDocumentPlan(editor:Interaction,plan:NativeDocumentPlan,fitShortLines=true,publicReport=false){
  return applyPlan(editor,plan,{fitShortLines,publicReport});
}

// Only layout choices enter the pagination generator. Line counts are a
// read of the fully exported draft, independent of heading protection.
type PlanLayout=Readonly<{fitShortLines:boolean;publicReport:boolean}>;
type DraftOptions=Readonly<{layout:PlanLayout;measureBlockLines:boolean}>;

// Older internal callers requested heading protection and measurement with
// one flag. Resolve it here so neither policy can implicitly select the other.
function draftOptions(options:DraftOptions|boolean,legacyReport:boolean):DraftOptions{
  return typeof options==='boolean'
    ?{layout:{fitShortLines:options,publicReport:legacyReport},measureBlockLines:legacyReport}
    :options;
}

function applyPlan(editor:Interaction,plan:NativeDocumentPlan,layout:PlanLayout){
  const work=documentPlan(editor,plan,layout,false);
  let result!:ReturnType<typeof work.next>;
  withSelectionRollback(editor, ({selection:before}) => {
    editor.retarget(editor.history.atomic('markdown-command-import',before,()=>{
      do{result=work.next();}while(!result.done);
      return editor.selection;
    }));
  });
  if(!result.done)throw Error('문서 생성이 완료되지 않았습니다.');
  return result.value;
}

function* documentPlan(editor:Interaction,plan:NativeDocumentPlan,{fitShortLines,publicReport}:PlanLayout,detached:boolean){
  const headings=new Set<number>();
  assertValidatedMergedGrids(plan);
  const a=editor.adapter;
  if(!plan.ready)throw Object.assign(Error('미지원 요소의 처리를 확인하거나 차단 항목을 수정하세요.'),{code:'MARKDOWN_DIAGNOSTICS',details:plan.diagnostics});
  const first:Position={kind:'body',sec:0,para:0,offset:0};
  if(a.doc.getSectionCount()!==1||a.doc.getParagraphCount(0)!==1||a.text(first)!==''||a.hasBodyLayoutObject(first))throw Error('마크다운 입력은 별도 빈 문서에서 시작합니다. 기존 문서는 유지합니다.');
  const locations:{kind:'paragraph'|'table';paragraph:number;text?:string;rows?:string[][];grid?:MergedGridBlock}[]=[];
  const lineFit:ReturnType<typeof fitShortLastLine>[]=[];
  const tableFit:ReturnType<typeof fitMarkdownTable>[]=[];
  const execute=(command:Parameters<Interaction['execute']>[0])=>editor.execute(command,editor.capture());
  const character=(p:Position,end:Position,props:Props)=>{
    editor.retarget({kind:'text',anchor:copy(p),focus:copy(end)});
    execute({type:'char',props});editor.point(end);
  };
  const populate=(p:Position,runs:MarkdownRun[],base:Props,options:{codeFont?:string;hangingPrefix?:string}={})=>{
    const {codeFont,hangingPrefix=''}=options;
    editor.point(p);formatEmptyCommandParagraph(editor,base);
    if(hangingPrefix)execute({type:'insert',text:hangingPrefix});
    const text=runs.map(r=>r.text).join('');
    // Hard inline Markdown breaks are the ordinary soft-break command, while
    // block transitions below use Enter. Keep Unicode scalar offsets intact.
    for(const [n,part]of text.split('\n').entries()){
      if(n)execute({type:'break',soft:true});if(part)execute({type:'insert',text:part});
    }
    const end=copy(editor.selection.focus);
    if(hangingPrefix||text)character(p,end,base);
    let offset=[...hangingPrefix].length;
    for(const run of runs){const length=[...run.text].length;
      if(length){const from={...p,offset:a.logical(p,offset)},to={...p,offset:a.logical(p,offset+length)};
        character(from,to,{bold:!!base.bold,italic:false,strikethrough:false,...markdownInlineFormat(run,codeFont)});}
      offset+=length;
    }
    if(a.text(p)!==hangingPrefix+text)throw Error('마크다운 명령 입력의 공백·줄바꿈·내용이 일치하지 않습니다.');
    editor.point(end);
    if(hangingPrefix)alignReportPrefix(editor,hangingPrefix);
    return hangingPrefix+text;
  };
  const noBreaks=(runs:MarkdownRun[])=>runs.every(run=>!/[\n\r\t]/u.test(run.text));
  const populateFlat=(p:Position,runs:MarkdownRun[],base:Props,codeFont?:string)=>{
    if(a.text(p)!=='')throw Error('새 문단 위치가 비어 있지 않습니다.');
    const text=runs.map(run=>run.text).join('');
    a.format(p,0,base);
    const end=text?a.insert(p,text):p;
    if(text)a.format(p,end.offset,base);
    let at=0;
    for(const run of runs){
      const length=[...run.text].length;
      if(length&&(run.bold||run.italic||run.strikethrough||run.code))
        a.format({...p,offset:at},at+length,{bold:!!base.bold,italic:false,strikethrough:false,...markdownInlineFormat(run,codeFont)});
      at+=length;
    }
    if(end.offset!==at||a.text(p)!==text)throw Error('생성 문단의 원문과 길이가 다릅니다.');
    return {text,end};
  };
  const quote=(host:number,paragraphs:MarkdownRun[][])=>{
    const page=a.readModel('getPageDef',0),width=page.width-page.marginLeft-page.marginRight-page.marginGutter,
      maxHeight=page.height-page.marginTop-page.marginBottom-page.marginHeader-page.marginFooter;
    // Existing textbox command retains the normal default floating placement;
    // this explicit existing-model option is the requested inline quote path.
    execute({type:'textbox-insert',change:{width,height:maxHeight,inline:true}});
    const controls=a.readModel('getControls').filter(c=>c.list===0&&c.para===host&&c.ctrlId==='gso');
    if(controls.length!==1)throw Error('새 인용 글상자의 소유자를 확인할 수 없습니다.');
    const control=controls[0].controlIndex,props=a.readModel('getShapeProperties',0,host,control);
    if(!hasTextBox(props))throw Error('새 인용 글상자의 안쪽 여백을 확인할 수 없습니다.');
    let selection:Extract<Selection,{kind:'object'}>={kind:'object',focus:{kind:'body',sec:0,para:host,offset:0},control};
    const fonts=Array.from({length:7},(_,lang)=>a.doc.findOrCreateFontIdForLang(lang,'맑은 고딕'));
    const before=copy(editor.selection);
    for(let n=0;n<paragraphs.length;n++){
      editor.retarget(selection);const runs=paragraphs[n],text=runs.map(r=>r.text).join('');
      execute({type:'textbox-edit',change:{expected:'',text,caret:[...text].length}});
      selection=copy(editor.selection)as typeof selection;
      const path=JSON.stringify([{controlIndex:control,cellIndex:0,cellParaIndex:n}]);
      // The ordinary textbox editor owns content/split/owner. Its existing
      // path-format APIs own the requested quote formatting (not a fake cell).
      editor.history.transact('quote-format',editor.selection,()=>{
        a.call('applyCharFormatInCellByPath',0,host,path,0,[...text].length,JSON.stringify({fontIds:fonts,fontSize:1200,bold:false,italic:false,underline:false,strikethrough:false,textColor:'#000000'}));
        a.call('applyParaFormatInCellByPath',0,host,path,JSON.stringify({alignment:'justify',marginLeft:0,marginRight:0,indent:0,spacingBefore:0,spacingAfter:0,lineSpacing:140,lineSpacingType:'Percent',headType:'None',numberingId:0,paraLevel:0}));
        let at=0;for(const run of runs){const length=[...run.text].length;if(length)a.call('applyCharFormatInCellByPath',0,host,path,at,at+length,JSON.stringify({bold:!!run.bold,italic:!!run.italic,strikethrough:!!run.strikethrough}));at+=length;}return editor.selection;
      });
      if(n<paragraphs.length-1){editor.retarget(selection);execute({type:'textbox-edit',change:{expected:text,text,caret:[...text].length,splitAt:[...text].length}});selection=copy(editor.selection)as typeof selection;}
    }
    const begin=a.readModel('getCursorRectByPath',0,host,JSON.stringify([{controlIndex:control,cellIndex:0,cellParaIndex:0}]),0),end=a.readModel('getCursorRectByPath',0,host,JSON.stringify([{controlIndex:control,cellIndex:0,cellParaIndex:paragraphs.length-1}]),[...paragraphs.at(-1)!.map(r=>r.text).join('')].length);
    const height=Math.ceil(pixelsToHu(end.y + end.height - begin.y, a.doc.getDpi())+props.tbMarginTop+props.tbMarginBottom);
    if(begin.pageIndex!==end.pageIndex||!Number.isSafeInteger(height)||height<=0||height>maxHeight)throw Error('한 쪽보다 긴 인용은 글상자를 나누어 주세요. 기존 문서는 유지합니다.');
    editor.history.transact('quote-content-height',selection,()=>{a.call('setShapeProperties',0,host,control,JSON.stringify({height}));const after=a.readModel('getShapeProperties',0,host,control);if(after.treatAsChar!==true||after.width!==width||after.height!==height)throw Error('인용 글상자의 글자처럼 취급·크기가 일치하지 않습니다.');return selection;});
    editor.retarget(before);editor.point({kind:'body',sec:0,para:host,offset:a.length({kind:'body',sec:0,para:host,offset:0})});
    return paragraphs.map(r=>r.map(x=>x.text).join('')).join('\n');
  };
  // Only for replay of pre-2.1.14 clipboard fragments. Their saved room
  // commands were composed synchronously with per-block pagination.
  const legacyOverflow=(paragraph:number)=>{
    let below=false;
    for(let page=0;page<a.pageCount;page++){
      const info=a.readLayout('getPageInfo',page);
      if(a.runs(page).some(r=>r.secIdx===0&&(r.parentParaIdx??r.paraIdx)===paragraph&&r.text&&r.y+r.h>info.footerArea.y))below=true;
      const visit=(node:any)=>{if(node.pi===paragraph&&['Table','Shape'].includes(node.type)&&node.bbox&&node.bbox.y+node.bbox.h>info.footerArea.y)below=true;for(const child of node.children??[])visit(child);};
      visit(a.call('getPageRenderTree',page));
    }
    return below;
  };
    const flatBody=(index:number)=>{
      const b=plan.blocks[index];
      return detached&&b?.kind==='paragraph'&&b.role==='body'&&b.reportRole==='text'&&b.prefix===undefined&&noBreaks(b.runs)?b:null;
    };
    editor.point(first);
    for(let index=0;index<plan.blocks.length;index++){
      const block=plan.blocks[index],p=copy(editor.selection.focus);
      if(p.kind!=='body'||p.offset!==0||a.text(p)!=='')throw Error('마크다운 다음 블록의 빈 본문 위치가 아닙니다.');
      let body=flatBody(index);
      if(body){
        const preset=reportBlockFormat('text',undefined,'justify');
        const character=fitShortLines?{...preset.character,spacings:Array(7).fill(0)}:preset.character;
        let at:Position=p;
        const positions:Position[]=[];
        a.call('beginBatch');
        try{
          for(let n=0;;n++){
            if(a.text(at)!==''||a.hasBodyLayoutObject(at))throw Error('보고서 새 본문 위치가 올바르지 않습니다.');
            a.paragraph(at,{...preset.paragraph,pageBreakBefore:false});
            const {text,end}=populateFlat(at,body.runs,character);
            positions.push(at);
            locations.push({kind:'paragraph',paragraph:at.para,text});
            at=index<plan.blocks.length-1?a.split(end):end;
            body=n<11?flatBody(index+1):null;
            if(!body)break;
            index++;
          }
        }finally{a.call('endBatch');}
        editor.point(at);
        editor.setTypingFormat({...character});
        for(const pos of positions){
          if(fitShortLines)lineFit.push(fitShortLastLine(editor,pos,true));
        }
        yield;
        continue;
      }
      // Enter inherits paragraph properties: do not propagate a generated page
      // break to every following block. Other formatting uses the shared preset.
      execute({type:'paragraph',props:{pageBreakBefore:false}});
      // A fitted preceding paragraph must not pass its tracking through Enter
      // into another generated paragraph, quote or table. OFF keeps the old path.
      if(fitShortLines)formatEmptyCommandParagraph(editor,{spacings:Array(7).fill(0)});
      if(block.kind==='paragraph'&&plan.mode==='report'&&block.role==='quote'&&block.quoteGroup===undefined){
        const preset=reportBlockFormat('text',undefined,'justify');
        execute({type:'paragraph',props:{...preset.paragraph,marginLeft:3000*(block.level||1)}});
        const text=populate(p,block.runs,preset.character,{hangingPrefix:block.prefix});
        locations.push({kind:'paragraph',paragraph:p.para,text});
      }else if(block.kind==='paragraph'&&plan.mode==='report'&&block.role==='quote'){
        const paragraphs:MarkdownRun[][]=[],group=block.quoteGroup;
        do{const q=plan.blocks[index];if(q.kind!=='paragraph')throw Error('인용 블록이 일치하지 않습니다.');const rows:MarkdownRun[][]=[[]];for(const run of q.runs){run.text.split('\n').forEach((text,n)=>{if(n)rows.push([]);if(text)rows.at(-1)!.push({...run,text});});}paragraphs.push(...rows);const next=plan.blocks[index+1];if(!next||next.kind!=='paragraph'||next.role!=='quote'||next.quoteGroup!==group)break;index++;}while(true);
        executeReportBlockSteps(editor,'text',undefined,'justify');locations.push({kind:'paragraph',paragraph:p.para,text:quote(p.para,paragraphs)});
      }else if(block.kind==='paragraph'){
        const role=plan.mode==='report'?block.reportRole:undefined;
        if(role){
          executeReportBlockSteps(editor,role,block.prefix,'justify');
          // Slash owns paragraph and empty-run/prefix formatting. Fill the rest
          // with the same insertion command, then style only the parsed spans.
          const base={...editor.typing},prefix=a.text(p);editor.point({...p,offset:a.length(p)});
          const text=block.runs.map(r=>r.text).join('');
          for(const[n,part]of text.split('\n').entries()){if(n)execute({type:'break',soft:true});if(part)execute({type:'insert',text:part});}
          const end=copy(editor.selection.focus);let at=[...prefix].length;
          for(const run of block.runs){const size=[...run.text].length;if(size)character({...p,offset:a.logical(p,at)},{...p,offset:a.logical(p,at+size)},{bold:!!base.bold,italic:false,strikethrough:false,...markdownInlineFormat(run)});at+=size;}
          if(a.text(p)!==prefix+text)throw Error('기본블록 입력 내용이 일치하지 않습니다.');
          editor.point(end);
          if(prefix)alignReportPrefix(editor,prefix);
          if(publicReport&&(block.role==='heading'||prefix.trim()==='□'||role==='section'||role==='subsection'||role==='subtitle')){
            headings.add(p.para);
          }
          locations.push({kind:'paragraph',paragraph:p.para,text:prefix+text});
        }else{
          const level = block.level ?? 1;
          const heading = block.role === 'heading';
          const fontSize = heading ? 2000-Math.min(5,level-1)*150 : 1000;
          const marginLeft = block.role === 'list' || block.role === 'quote' ? 600 * level : 0;
          execute({type:'paragraph',props:{alignment:block.role==='code'?'left':'justify',marginLeft,marginRight:0,indent:0,spacingBefore:0,spacingAfter:0,lineSpacing:160,lineSpacingType:'Percent'}});
          const text=populate(p,block.runs,{fontFamily:'함초롬바탕',fontSize,bold:heading,underline:false,italic:false,strikethrough:false,textColor:'#000000'},{hangingPrefix:block.prefix});
          locations.push({kind:'paragraph',paragraph:p.para,text});
        }
      }else if(block.kind==='merged-grid'){
        executeReportBlockSteps(editor,'text');
        execute({type:'insert-table',inline:true,rows:block.rowCount,cols:block.colCount,useEmptyBodyHost:true});
        const table=copy(editor.selection.focus);
        if(table.kind!=='cell')throw Error('새 병합 격자의 표 소유자가 없습니다.');
        constructFreshMergedGrid(a,table,block,(cell,entry)=>{
          populate(cell,[{text:entry.text}],{fontFamily:'맑은 고딕',fontSize:1200,bold:entry.row===0,italic:false,underline:false,strikethrough:false,textColor:'#000000'});
          execute({type:'paragraph',props:{alignment:block.alignment??(entry.row===0?'center':'left'),marginLeft:0,marginRight:0,indent:0,spacingBefore:0,spacingAfter:0,lineSpacing:160,lineSpacingType:'Percent',headType:'None',numberingId:0,paraLevel:0}});
        });
        locations.push({kind:'table',paragraph:table.para,grid:block});
        const host:Position={kind:'body',sec:table.sec,para:table.para,offset:0};
        const inline=a.inline(host).find(x=>x.controlIndex===table.control);
        if(!inline)throw Error('새 표를 담은 본문 소유자가 없습니다.');
        editor.point({...host,offset:inline.offset+1});
      }else{
        executeReportBlockSteps(editor,'text');
        execute({type:'insert-table',inline:true,rows:block.rows.length,cols:block.align.length,useEmptyBodyHost:true});
        const table=copy(editor.selection.focus);if(table.kind!=='cell')throw Error('일반 표 삽입 결과가 셀 위치가 아닙니다.');
        const rows:string[][]=[];
        const simpleRow=(r:number)=>detached&&r<block.rows.length&&block.rows[r].every(noBreaks);
        for(let r=0;r<block.rows.length;){
          const simple=simpleRow(r);
          const stop=Math.min(block.rows.length,r+Math.max(1,Math.floor(48/block.align.length)));
          if(simple)a.call('beginBatch');
          try{
            do{
              const texts:string[]=[];
              for(let c=0;c<block.align.length;c++){
                const cell:Position={...table,cell:r*block.align.length+c,cellPara:0,offset:0};
                const header = r === 0;
                const base = {
                  fontFamily:gfmTableFont, fontSize:plan.mode==='report'?1200:1000,
                  bold:header || c === 0, italic:false, underline:false, strikethrough:false, textColor:'#000000',
                };
                const props:Props={alignment:block.alignment??(header?'center':block.align[c]??'left'),marginLeft:0,marginRight:0,indent:0,spacingBefore:0,spacingAfter:0,lineSpacing:140,lineSpacingType:'Percent',headType:'None',numberingId:0,paraLevel:0};
                const runs=block.rows[r][c];
                if(simple){texts.push(populateFlat(cell,runs,base,gfmTableFont).text);a.paragraph(cell,props);}
                else{texts.push(populate(cell,runs,base,{codeFont:gfmTableFont}));execute({type:'paragraph',props});}
                if (header) a.cellFormat(cell, {background:gfmHeaderBackground}, true);
              }
              rows.push(texts);r++;
            }while(simple&&r<stop&&simpleRow(r));
          }finally{if(simple)a.call('endBatch');}
          if(detached)yield;
        }
        tableFit.push(fitMarkdownTable(editor,table));
        locations.push({kind:'table',paragraph:table.para,rows});
        const host:Position={kind:'body',sec:table.sec,para:table.para,offset:0};const inline=a.inline(host).find(x=>x.controlIndex===table.control);if(!inline)throw Error('새 표를 담은 본문 소유자가 없습니다.');editor.point({...host,offset:inline.offset+1});
      }
      if(fitShortLines&&block.kind==='paragraph'&&block.role!=='quote'&&block.role!=='code')lineFit.push(fitShortLastLine(editor,p,detached));
      if(plan.legacyClipboardPagination&&legacyOverflow(p.para)){
        const end=copy(editor.selection);editor.point(p);
        execute({type:'paragraph',props:{pageBreakBefore:true}});editor.retarget(end);
        if(legacyOverflow(p.para))throw Error('한 쪽 안에 안전하게 배치할 수 없는 블록입니다. 내용을 나누어 주세요. 원본 문서는 유지했습니다.');
      }
      if(index<plan.blocks.length-1)execute({type:'break'});
      if(detached)yield;
    }
    // Set after splitting paragraphs so the following body cannot inherit the heading flag.
    for(const para of headings)if(para<locations[locations.length-1].paragraph)
      a.paragraph({kind:'body',sec:0,para,offset:0},{keepWithNext:true});
    if(!plan.legacyClipboardPagination)yield* paginateDraft(a,locations,headings);
    assertMarkdownSafety(a);
    return {plan,locations,lineFit,tableFit};
}

// The SDK prepares an isolated document and yields between finite batches.
// Existing edit commands retain their local rollback; the entire draft is
// discarded on deadline, stale binding, validation failure, or disconnect.
export async function composeSdkDocument(source:Interaction,plan:NativeDocumentPlan,options:DraftOptions|boolean|undefined,checkpoint:()=>void,legacyReport=false){
  // Cooperative drafts historically left tracking alone when unspecified.
  const {layout,measureBlockLines}=draftOptions(options??false,legacyReport);
  const {adapter:a,editor,dispose}=markdownDraft(source,plan);
  try{
    const work=documentPlan(editor,plan,layout,true);
    let result!:ReturnType<typeof work.next>;
    do{
      checkpoint();
      const until=performance.now()+24;
      editor.retarget(editor.history.atomic('sdk-prepare-slice',editor.selection,()=>{
        do{result=work.next();}while(!result.done&&performance.now()<until);
        return editor.selection;
      }));
      editor.history.clear();
      if(!result.done)await new Promise<void>(resolve=>setTimeout(resolve,0));
    }while(!result.done);
    checkpoint();
    const exported=exportMarkdownDraft(a,plan);
    checkpoint();
    const blockLines=measureBlockLines?measureBlocks(a,result.value.locations):undefined;
    checkpoint();
    return{...exported,...result.value,blockLines};
  }finally{dispose();}
}

export function composeMarkdownHwpx(source:Interaction,request:MarkdownRequest){
  return composeDocumentPlan(source,analyzeMarkdown(request),request.fitShortLastLine);
}

/** Internal trusted plan; never accept a caller-supplied MarkdownPlan on the wire. */
export function composeDocumentPlan(source:Interaction,plan:NativeDocumentPlan,options:DraftOptions|boolean=true,legacyReport=false){
  const {layout,measureBlockLines}=draftOptions(options,legacyReport);
  const {adapter:a,editor,dispose}=markdownDraft(source,plan);
  try{
    const result=applyPlan(editor,plan,layout);
    return{...exportMarkdownDraft(a,plan),...result,blockLines:measureBlockLines?measureBlocks(a,result.locations):undefined};
  }
  finally{dispose();}
}

function verifyMergedRoundtrip(doc:HwpDocument,a:RhwpAdapter,plan:NativeDocumentPlan,bytes:Uint8Array){
    if(plan.blocks.some(block=>block.kind==='merged-grid')){
      // This is a new, bounded creation contract. Do not alter the legacy
      // composer or use HWPX reopen to repair the live generated model.
      const coldDoc=siblingDocument(doc,bytes);
      try{
        const cold=new RhwpAdapter(coldDoc);
        assertMarkdownSafety(cold);
        if(cold.pageCount!==a.pageCount)throw Object.assign(Error('GRID_NATIVE_PRESERVATION'),{code:'GRID_NATIVE_PRESERVATION',detail:'FRESH_PAGE_COUNT'});
        for(let page=0;page<a.pageCount;page++){
          if(a.doc.getPageTextLayout(page)!==coldDoc.getPageTextLayout(page)||
             a.doc.renderPageSvg(page)!==coldDoc.renderPageSvg(page))
            throw Object.assign(Error('GRID_NATIVE_PRESERVATION'),{code:'GRID_NATIVE_PRESERVATION',detail:'FRESH_LAYOUT'});
        }
      }finally{coldDoc.free();}
    }
}
