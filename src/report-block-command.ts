import {withSelectionRollback} from "./selection-rollback.js";
import { pixelsToHu } from "./layout-units.js";
import { bodyParagraphIndex, sectionParagraphStart } from "./body-paragraph-owners.js";
import {reportBlockPresets,reportBlockFormat} from './report-block-presets.js';
import type { Interaction } from "./interaction.js";
import { copy, nested, type Command } from "./model.js";
import {toCoreParagraph} from "./formatting.js";

export const reportPrefix=(text:string)=>/^ *[□ㅁㅇ○*※-] ?/u.exec(text)?.[0]??"";
export function assertSlashStart(editor: Interaction) {
  const s = editor.selection, p = s.focus, a = editor.adapter;
  if (s.kind !== "caret" || p.offset !== 0 || nested(p) ||
      (a.text(p)!==""&&!reportPrefix(a.text(p))) || a.hasBodyLayoutObject(p))
    throw Error("빈 문단 또는 기존 기본블록의 문단 시작에서 사용하세요.");
  a.assertEditable(p); a.assertTextOnly(p);
  const controls = a.readModel("getControls");
  if (p.kind === "cell") {
    const list = a.list(p).listId;
    if (controls.some(c => c.list === list && c.para === p.cellPara)) throw Error("개체가 있는 셀입니다.");
  } else {
    const para = bodyParagraphIndex(a, p);
    if (controls.some(c => c.list === 0 && c.para === para && !["secd", "cold"].includes(c.ctrlId))) throw Error("개체가 있는 문단입니다.");
  }
}
/** @internal Existing empty-run operation shared by slash and command import.
 * Caller owns its compound History; native shape/no-op/rollback remain real. */
export function formatEmptyCommandParagraph(editor:Interaction,character:import('./model.js').Props){
  const a=editor.adapter,p=editor.selection.focus,before=copy(editor.selection);
  if(before.kind!=='caret'||p.offset!==0||a.text(p)!=='')throw Error('빈 문단의 글자 서식 대상이 아닙니다.');
  a.validate(p);a.assertEditable(p);a.assertTextOnly(p);
  let list=0,index=p.para;if(p.kind==='body')index += sectionParagraphStart(a, p.sec);else{list=a.list(p).listId;index=p.cellPara;}
  const original=JSON.stringify(a.call('getCharShapeSet',list,index,0));
  editor.retarget(editor.history.transact('empty-character',before,()=>{a.format(p,0,character);return before;},{ unchanged: ()=>JSON.stringify(a.call('getCharShapeSet',list,index,0))===original }));
  editor.execute({type:'char',props:character},editor.capture());
}
/** @internal Synchronous command steps; shared by the normal slash transaction
 * and an isolated Markdown compound transaction. No key/event emulation. */
export function executeReportBlockSteps(editor:Interaction,role:import('./report-block-presets.js').ReportBlockRole,prefixOverride?:string,defaultAlignment?:"justify"){
  assertSlashStart(editor);if(editor.adapter.text(editor.selection.focus)!=='')throw Error('새 기본블록은 빈 문단에서 적용하세요.');
  const {character,paragraph,prefix}=reportBlockFormat(role,prefixOverride,defaultAlignment);
  formatEmptyCommandParagraph(editor,character);
  editor.execute({type:'paragraph',props:paragraph},editor.capture());
  if(prefix){
    editor.execute({type:'insert',text:prefix},editor.capture());
    if(!defaultAlignment)alignReportPrefix(editor,prefix);
  }
}

/** Current native caret advances, within the caller's synchronous transaction.
 * Quantize to an integral physical HWPUNIT; never export a half-HU margin.
 * Apply only the first-line delta, leaving the list's level margin intact.
 * Markdown calls this after inserting the runs to use the justified prefix. */
export function alignReportPrefix(editor:Interaction,marker:string){
  const a=editor.adapter,p=editor.selection.focus,start={...p,offset:0};
  if(!a.text(start).startsWith(marker))throw Error('기본블록 접두부가 변경되었습니다.');
  const end={...start,offset:a.logical(start,[...marker].length)},left=a.rect(start),right=a.rect(end);
  const hu=Math.round(pixelsToHu(right.x - left.x, a.doc.getDpi()));
  if(left.pageIndex!==right.pageIndex||left.y!==right.y||!Number.isSafeInteger(hu)||hu<=0||hu>20000)throw Error('기본블록 기호의 현재 줄 폭을 확인할 수 없습니다.');
  editor.execute({type:'paragraph',props:toCoreParagraph({indent:-hu/100})},editor.capture());
}

/** Existing character/paragraph Commands in one existing History transaction.
 * Empty paragraph formatting uses Core's documented empty-run shape range;
 * no placeholder glyph or new heading model is inserted. */
export function endOfReportTitle(editor:Interaction) {
  const s=editor.selection,p=s.focus;
  if (s.kind!=="caret" || p.offset!==editor.adapter.length(p)) return false;
  const c=editor.formatState("char"),q=editor.formatState("paragraph");
  return c.fontSize===reportBlockPresets.slashTitle.size && c.bold===true &&
    c.underline===true && q.alignment==="center";
}

// Store the semantic action in the shared transaction as well. A plain
// paragraph split inherited the title run on both the sender and replicas.
function continueBody(editor:Interaction) {
  if (!endOfReportTitle(editor)) throw Error("제목 끝에 커서를 두고 다시 시도하세요.");
  withSelectionRollback(editor,({selection})=>{
    editor.retarget(editor.history.atomic("title-to-body",selection,()=>{
      editor.execute({type:"break"},editor.capture());
      executeReportBlockSteps(editor,"text");
      return editor.selection;
    }));
    editor.continueTyping(reportBlockFormat("text").character);
  });
}
export function applyReportBlock(editor:Interaction,role:Extract<Command,{type:"report-block"}>["role"]){
  if(role==="bodyAfterTitle")return continueBody(editor);
  assertSlashStart(editor);
  const range=editor.selection;
  const spec=role&&reportBlockPresets[role];if(!spec)throw Error("알 수 없는 기본 블록입니다.");
  const a=editor.adapter,p=range.focus;
  const {character,paragraph}=reportBlockFormat(role);
  withSelectionRollback(editor, ({selection:before,typing}) => {
    const prefix=reportPrefix(a.text(p));
    if(prefix){
      editor.retarget(editor.history.atomic("report-block-reapply",before,()=>{
        // Explicit preset application owns the whole paragraph, including the
        // subtitle text after its marker. Do not leave the old Batang run there.
        {
          const length=a.length(p);
          editor.retarget({kind:"text",anchor:{...p,offset:0},focus:{...p,offset:length}});
          editor.execute({type:"char",props:character},editor.capture());
        }
        editor.retarget({kind:"text",anchor:{...p,offset:0},focus:{...p,offset:prefix.length}});
        editor.execute({type:"delete",backward:false},editor.capture());
        editor.execute({type:"paragraph",props:paragraph},editor.capture());
        if(spec.text){
          // A range-format command does not update insertion typing. After
          // reopening, the replacement would otherwise inherit the default run.
          editor.execute({type:"char",props:character},editor.capture());
          editor.execute({type:"insert",text:reportBlockFormat(role).prefix},editor.capture());
          alignReportPrefix(editor,reportBlockFormat(role).prefix);
        }
        return editor.selection;
      }));
      editor.continueTyping({...typing,...character});return;
    }
    editor.retarget(editor.history.atomic('slash-block',before,()=>{
      executeReportBlockSteps(editor,role);return editor.selection;
    }));
    editor.continueTyping({...typing,...character});
  });
}
