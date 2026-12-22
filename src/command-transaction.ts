import { samePosition, type Command, type Selection } from "./model.js";
import type { RoutedCommand } from "./command-route.js";

// Only normalized commands with a lossless shared representation can reach
// a session. Other commands must stop before any local shortcut or typing state.
export type SharedCommand = RoutedCommand<"input" | "delete" | "paste">;
export function plainPaste(c:Command){
  return c.type==='paste'&&!c.cellPasteMode&&c.text.length>0&&!c.html&&!c.structured&&!c.markdown&&!c.mixedPicture?c:undefined;
}
// Native insertion and the shared text stream must agree on paragraph
// boundaries, including CRLF copied on Windows. A bounded literal paste can
// split the current field without retiring the IDs of its surviving text.
export const inputText=(text:string)=>text.replace(/\r\n?/g,'\n');
export const maxWriteLines=65;

// When typing replaces every glyph of exactly one paragraph, the editor
// keeps the last selected glyph's shape. Paste retains native gap affinity.
export function inheritLastGlyph(source:'insert'|'paste', text:string, wholeParagraph:boolean){
  return wholeParagraph && source==='insert' && text.length>0 && !/[\r\n]/.test(text);
}

// The ordinary block operation deletes a selected body range before
// inserting the confirmed text or line break. An insertion explicitly at
// the focus keeps the selection's other paragraphs and objects intact.
export function bodyRangeInput(c:{type:string;text?:unknown;insertAtFocus?:boolean}){
  return c.type==='break'||c.type==='insert'&&!!c.text&&!c.insertAtFocus;
}
export function bodyRangeEdit(c:Parameters<typeof bodyRangeInput>[0]){
  return c.type==='delete'||bodyRangeInput(c);
}
export function validAtomText(text:string){
  return text.length<=2048&&!/[\x00-\x08\x0b-\x1f\x7f\u2028\u2029\ud800-\udfff]/u.test(text)&&
    [...text].length<=1024;
}
export function fitsTextStream(text:string){
  return validAtomText(text)&&text.split('\n').length<=maxWriteLines;
}
function scalarPaste(c:RoutedCommand<"paste">,s:Selection):boolean{
  const plain=plainPaste(c);
  return !!plain&&!plain.text.includes('\t')&&!plain.nativeHancomRange&&!plain.hancomMixedBody&&!plain.cellPasteMode&&!plain.responseSpacing&&
    plain.text.length<=2048&&fitsTextStream(inputText(plain.text))&&
    (s.kind==='caret'||s.kind==='text'&&samePosition({...s.anchor,offset:s.focus.offset},s.focus)&&
      Math.abs(s.anchor.offset-s.focus.offset)<=1024);
}
// The only fast path is the atom stream (including uncommitted IME).
// All other intents are ordinary editor transactions, including commands
// added to Command later. They never need another collaboration dispatcher.
export function usesAtomStream(c:Command,s:Selection,live?:SharedSession):boolean {
  return (s.kind==='caret'||s.kind==='text')&&!(s.focus.kind==='cell'&&s.focus.textbox)&&
    (c.type==='insert'||c.type==='paste'&&scalarPaste(c,s)||c.type==='break'&&!c.soft||c.type==='delete'&&c.confirmedCellTable===undefined)&&
    !live?.requiresTransaction?.(c,s);
}
export function assertSharedCommand(command: Command, selection: Selection): asserts command is SharedCommand {
  if ((selection.kind !== "caret" && selection.kind !== "text") ||
      (selection.kind === "caret" && (selection.tableContinuation !== undefined ||
        selection.afterCellTable !== undefined || selection.afterBodyTable !== undefined)) ||
      !(command.type === "insert" || command.type === "paste" && scalarPaste(command,selection) || (command.type === "delete" && command.confirmedCellTable === undefined) ||
        (command.type === "break" && !command.soft))) {
    throw Error("공동편집에서 현재 선택 영역에 글자를 직접 입력하거나 지울 수 없습니다.");
  }
}

// Planning cannot mutate Core or enqueue a message. Verification still runs
// under the native rollback snapshot. Publish only after History accepts it.
export interface PendingChange {
  verify(result: Selection): void;
  publish(): void;
}

export type Reconcile = (selection: Selection, apply: () => Selection, unchanged?: () => boolean) => void;

export interface SharedSession {
  memoPending?():boolean;
  memoAuthor?():string;
  memoViewer?():boolean;
  endTypingRun?():void;
  requiresTransaction?(command:SharedCommand,selection:Selection):boolean;
  executeEdit?(command:Command,selection:Selection,cut?:'block'|'parent'):void;
  moveGrip?(selection:Selection,page:number,drop:import('./object-handles.js').GripDrop):void;
  prepare(command: SharedCommand, selection: Selection): PendingChange;
  imeStart(selection: Selection): (text: string) => PendingChange | undefined;
  imeEnd(text: string): void;
  depth(redo: boolean): number;
  travel(redo: boolean): void;
  allowExport(): number;
  committedCopy(revision: number): Promise<Uint8Array>;
}
