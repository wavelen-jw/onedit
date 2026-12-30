import {withSelectionRollback} from "./selection-rollback.js";
import { assertSlashStart, reportPrefix } from "./report-block-command.js";
export { assertSlashStart, alignReportPrefix, executeReportBlockSteps, formatEmptyCommandParagraph } from "./report-block-command.js";
import { activeWorkset } from "./active-workset.js";
import {slashReportRoles,reportBlockFormat} from './report-block-presets.js';
import type { Interaction } from "./interaction.js";
import { copy, nested, type Command, type Selection } from "./model.js";
import { sameFormatTarget } from "./integration/a-format-input-guard.js";
import { searchCommands, ensureSearchCatalog, type SearchCommand } from "./command-search-catalog.js";

// One view of the existing supported catalog. Approved basic presets reuse
// actual character/paragraph formatting; no new bullet/heading model.
const literalBlocks = () => [
  ["□", "미음", "ㅁ 네모 미음 mieum square"], ["○", "이응", "ㅇ 동그라미 이응 ieung circle"],
  ["-", "하이픈", "하이픈 hyphen dash"], ["*", "별표", "별표 asterisk star"], ["※", "당구장", "당구장 reference mark"], ["#", "제목", "제목 heading title"],
].map(([text,name,aliases],i)=>({row:{id:`literal-${i}`,label:i===5?"제목":text,group:"기본 블록",command:i===5?{type:"char",props:reportBlockFormat("slashTitle").character}:{type:"insert",text}} as SearchCommand,
  icon:text,name:i===5?"제목":text,description:i===5?"기호 없이 제목 서식":`${name} · 지정 글자·문단 서식`,aliases:`${text} ${name} ${aliases}`,category:"기본 블록"}));
const category=(row:SearchCommand)=>row.insertion||row.group==="입력"?"개체 삽입":row.id.startsWith("list-")||row.id.endsWith("break")?"기본 텍스트":
  row.group==="표"||row.group==="개체"?"표·개체 작업":row.entrance&&!/글자|문단|서식/.test(row.group)?"문서·보기·도구":"글자·문단 서식";
const order=["기본 텍스트","개체 삽입","글자·문단 서식","표·개체 작업","문서·보기·도구"];
export const buildSlashCommands=()=>{ensureSearchCatalog();return [...literalBlocks(),...searchCommands.filter(row=>!row.unavailable).map(row=>({row,
  icon:row.insertion==="table"?"▦":row.insertion==="picture"?"▧":row.insertion==="textbox"?"▭":row.group==="표"?"▦":row.entrance?"⌘":"T",
  name:row.label.replace(/…$/,""),description:row.group,aliases:`${row.label} ${row.id} ${row.aliases??""}`,category:category(row),
})).sort((a,b)=>order.indexOf(a.category)-order.indexOf(b.category))];};
export let slashCommands:ReturnType<typeof buildSlashCommands>=typeof document!=="undefined"&&activeWorkset(document)?[]:buildSlashCommands();
export function refreshSlashCatalog(){slashCommands=buildSlashCommands();}
export const matchesSlash = (aliases: string, query: string) => {
  const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s/g, "");
  return query.trim().split(/\s+/).every(word => norm(aliases).includes(norm(word)));
};
export function slashRange(editor: Interaction, target: ReturnType<Interaction["capture"]>, text: string): Selection {
  if (!sameFormatTarget(target, editor.capture()) || target.selection.kind !== "caret") throw Error("빠른 삽입의 문서·선택이 변경되었습니다.");
  const p = target.selection.focus;
  // Search draft is UI-only. Save/print/settings can run without writing a
  // command string into a file or disturbing dirty/Redo on cancellation.
  if(!nested(p)&&text.startsWith("/")&&p.offset===0&&(editor.adapter.text(p)===""||!!reportPrefix(editor.adapter.text(p)))){
    assertSlashStart(editor);return copy(target.selection);
  }
  if (nested(p) || !text.startsWith("/") || editor.adapter.text(p) !== text ||
      editor.adapter.length(p) !== [...text].length || p.offset !== [...text].length)
    throw Error("빠른 삽입의 검색어·대상 문단이 변경되었습니다.");
  editor.adapter.assertEditable(p); editor.adapter.assertTextOnly(p);
  return { kind: "text", anchor: { ...p, offset: 0 }, focus: copy(p) };
}
export function executeSlash(editor: Interaction, target: ReturnType<Interaction["capture"]>, text: string, command: Command) {
  const range = slashRange(editor, target, text);
  withSelectionRollback(editor, ({selection}) => {
    // No document prefix exists for a UI-only search. The existing Command
    // owns its one transaction/no-op/typing contract; do not add a dummy Undo.
    if(range.kind==="caret"){editor.execute(command,target);return;}
    editor.retarget(editor.history.atomic("slash-insert", selection, () => {
      editor.execute({ type: "delete", backward: false }, { documentId: target.documentId, revision: target.revision, selection: range });
      editor.execute(command, editor.capture());
      return editor.selection;
    }));
  });
}
export function slashCommandMatches(row: SearchCommand, command: Command) {
  return row.insertion === "table" ? command.type === "insert-table"
    : row.insertion === "picture" ? command.type === "picture" && command.change.action === "insert"
    : row.insertion === "textbox" ? command.type === "textbox-insert"
    : row.dialog ? command.type === row.dialog || row.dialog === "paragraph" && ["paragraph-relative","paragraph-list"].includes(command.type)
    : row.command?.type === command.type;
}

export function executeSlashBlock(editor:Interaction,target:ReturnType<Interaction["capture"]>,text:string,id:string){
  const range=slashRange(editor,target,text);if(range.kind!=="caret")throw Error("기본 블록은 빈 문단에서 실행하세요.");
  assertSlashStart(editor);
  const index=Number(id.slice("literal-".length)),role=id==='text'?'text':slashReportRoles[index];
  if(!role)throw Error("알 수 없는 기본 블록입니다.");
  editor.execute({type:"report-block",role},target);
  if(role==="slashTitle")editor.rememberSlashTitle();
}
