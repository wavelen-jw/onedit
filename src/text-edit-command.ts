import {checkPasteWork} from "./paste-work.js";
import {inheritLastGlyph,inputText} from "./command-transaction.js";
import {type RoutedCommand} from "./command-route.js";
import {inlineCellTableAt} from "./search-object-safety.js";
import {externalTextFormat} from "./external-text-format.js";
import {toCoreCharacter} from "./formatting.js";
import {type Selection, type Position, type Command, copy, start, ordered, samePosition, paraIndex, withPara} from "./model.js";
import type {Interaction} from "./interaction.js";

type TextCommand = RoutedCommand<"input" | "paste" | "delete"> | Extract<Command, {type:"clear-cells"}>;
type TextEditor = Pick<Interaction, "adapter" | "cells" | "typing" | "clipboard" | "clear">;

export function applyTextEdit(ctx: TextEditor, command: TextCommand, s: Selection, position: Position): Selection {
  if(command.type==="paste")checkPasteWork(command);
  const a = ctx.adapter;
  let p = position;
  const collapse = (p: Position): Selection => ({ kind: "caret", focus: p });
  if(s.kind==='caret'&&s.tableContinuation!==undefined&&
      (command.type==='insert'||command.type==='paste'||command.type==='break')){
    const slot=p.kind==='body'&&a.inline(p).find(t=>t.controlIndex===s.tableContinuation);
    if(!slot||p.offset!==slot.offset+1||p.offset!==a.length(p))
      throw Error('합쳐진 표 뒤의 문단 위치를 확인할 수 없습니다.');
    p=a.split(p);
    if(command.type==='break'&&!command.soft)return collapse(p);
  }
  const erase = () => {
    if (s.kind === "text") {
      const [from, to] = ordered(s.anchor, s.focus);
      a.remove(from, to);
      p = copy(from);
    } else if (s.kind === "cells") {
      // Resolve the validated destination BEFORE clearing its paragraph. The
      // old block endpoint can no longer resolve once its text is removed.
      const destination = {
        ...s.focus,
        cell: ctx.cells(s)[0].cellIdx,
        cellPara: 0,
        offset: 0,
      };
      ctx.clear(s);
      p = destination;
    } else if (s.kind === "table") {
      const t = a
        .inline(s.focus)
        .find((t) => t.controlIndex === s.focus.control);
      if (!t) throw Error("글자취급 표만 잘라낼 수 있습니다.");
      p = {
        kind: "body",
        sec: s.focus.sec,
        para: s.focus.para,
        offset: t.offset,
      };
      a.remove(p, { ...p, offset: p.offset + 1 });
    } else if (s.kind !== "caret")
      throw Error("이 선택에 텍스트 편집을 적용할 수 없습니다.");
  };
  if (command.type === "insert" || command.type === "paste") {
    const external = command.type === "paste" && !command.structured
      ? externalTextFormat(command.html ?? "", command.text) : undefined;
    // Core owns the insertion run. The toolbar's glyph-format query can
    // describe the character to the right instead of this insertion point
    // (also after leading section/column slots). Keep replacement/paste
    // semantics unchanged; explicit typing still overrides Core below.
    // With no surviving character in a paragraph, typed replacement inherits
    // the last selected glyph. Keep Core's normal insertion affinity otherwise.
    let replacementShape: number | undefined;
    if (s.kind === "text" && command.type === "insert" && command.text) {
      const [from, to] = ordered(s.anchor, s.focus);
      const whole = from.offset === 0 && to.offset > 0 && samePosition({...from, offset: to.offset}, to) &&
          to.offset === a.length(to) && a.textOffset(to) === to.offset;
      if (inheritLastGlyph(command.type, command.text, whole)) {
        const id = a.charProps({...to, offset: to.offset - 1}).charShapeId;
        if (typeof id === "number") replacementShape = id;
      }
    }
    const applyInputStyle = (start: Position, end: number) => {
      if (replacementShape !== undefined) a.inheritCharacterShape(start, end, replacementShape);
      if (Object.keys(ctx.typing).length) a.format(start, end, ctx.typing);
    };
    const afterBodyTable = s.kind === "caret" ? s.afterBodyTable : undefined;
    const afterCellTable = s.kind === "caret" ? s.afterCellTable : undefined;
    if (command.type === "insert" && command.insertAtFocus && command.text === "\u00ad") {
      const end = a.insert(p, command.text, false,
        p.kind === "cell" ? afterCellTable : afterBodyTable, "softHyphen");
      applyInputStyle(p, end.offset);
      return collapse(end);
    }
    if (s.kind === "text" && s.focus.kind === "cell" &&
        (command.type === "insert" || !command.structured && !command.html)) {
      const [from, to] = ordered(s.anchor, s.focus);
      const local = a.tryReplaceCellTableText(from, to, command.text);
      if (local) {
        if (command.text) applyInputStyle(from, local.offset);
        return collapse(local);
      }
    }
    if (command.type === "insert" && (s.kind === "caret" || s.kind === "text") && afterBodyTable === undefined) {
      const [from, to] = s.kind === "text" ? ordered(s.anchor, s.focus) : [p, p];
      const local = a.tryReplaceLocalBody(from, to, command.text);
      if (local) {
        if (command.text) applyInputStyle(from, local.offset);
        return collapse(local);
      }
    }
    erase();
    if (command.type === "paste" && (command.html || command.structured)) {
      if (
        command.structured ||
        ctx.clipboard.recognizes(command.html ?? "") ||
        /<table[\s>]/i.test(command.html ?? "")
      )
        return collapse(ctx.clipboard.paste(a, p, command.html ?? "", command.structured, s.kind==='caret', command.nativeHancomRange));
      if (!command.text)
        throw Error("외부 HTML은 텍스트 대체 데이터가 필요합니다.");
    }
    const lines = inputText(command.text).split("\n");
    // Plain multi-paragraph paste needs only the final pagination. Keep every
    // split, insert and protection check inside the original transaction. The
    // client and shared replay must both finish layout before verification.
    const batch = command.type === "paste" && lines.length > 1 &&
      !command.html && !command.structured && !external && !Object.keys(ctx.typing).length &&
      s.kind === "caret" && s.tableContinuation === undefined &&
      afterBodyTable === undefined && afterCellTable === undefined &&
      (p.kind === "body" ? !!a.doc.plainSpliceInfo(p.sec, p.para, undefined, undefined, 0)
        : !p.textbox && !p.ancestors?.length && !!a.doc.plainSpliceInfo(p.sec, p.para, p.control, p.cell, p.cellPara));
    if (batch) a.call("beginBatch");
    try {
      for (const [i, line] of lines.entries()) {
        if (i) p = a.split(p);
        const from = copy(p);
        if (i === 0 && line && p.kind === "body" && afterBodyTable !== undefined) {
          const result = a.call("insertTextAfterBodyTable", p.sec, p.para, p.offset, afterBodyTable, line);
          if (!result.ok || result.logicalOffset !== p.offset + Array.from(line).length)
            throw Error("표 뒤에 글자를 넣은 위치를 확인할 수 없습니다.");
          p = {...p, offset: result.logicalOffset};
          a.validate(p);
        } else {
          p = a.insert(p, line, command.type === "insert" && s.kind === "caret" &&
            i === 0 && line === command.text && !Object.keys(ctx.typing).length,
            i === 0 ? afterCellTable : undefined);
        }
        if (line) applyInputStyle(from, p.offset);
        if (external && line) a.format(from, p.offset, toCoreCharacter(external.props));
      }
    } finally {
      if (batch) a.call("endBatch");
    }
    return collapse(p);
  }
  if (command.type === "break") {
    if (command.soft && s.kind !== "caret" && s.kind !== "text")
      throw Error("문단 내 줄바꿈은 글자 커서 또는 텍스트 선택에서 사용하세요.");
    erase();
    if (!command.soft) return collapse(a.split(p));
    const from = copy(p);
    p = a.insert(p, "\n");
    if (Object.keys(ctx.typing).length) a.format(from, p.offset, ctx.typing);
    return collapse(p);
  }
  if (command.type === "delete") {
    // Only this ordinary, single BODY range is eligible. Structural/paste/
    // cross-paragraph/cell commands keep the original Adapter operations.
    if (s.kind === "text") {
      const [from, to] = ordered(s.anchor, s.focus);
      const local = a.tryReplaceLocalBody(from, to, "");
      if (local) return collapse(local);
    } else if (s.kind === "caret" && p.kind === "body") {
      const from = command.backward ? { ...p, offset: p.offset - 1 } : p;
      const to = command.backward ? p : { ...p, offset: p.offset + 1 };
      if (from.offset >= 0 && to.offset <= a.length(p)) {
        const local = a.tryReplaceLocalBody(from, to, "");
        if (local) return collapse(local);
      }
    }
    if (s.kind !== "caret") {
      erase();
      return collapse(p);
    }
    const next = copy(p);
    if (command.backward) {
      if (s.afterCellTable !== undefined)
        throw Error("셀 안의 표를 지우려면 삭제를 확인하세요.");
      if (p.offset > 0) {
        p.offset--;
        a.remove(p, next);
      } else if (paraIndex(p) > 0) {
        p = withPara(p, paraIndex(p) - 1);
        p.offset = a.length(p);
        a.remove(p, next);
      }
    } else if (p.offset < a.length(p)) {
      next.offset++;
      const afterTable = p.kind === "cell" && s.afterCellTable !== undefined
        ? inlineCellTableAt(a, p) : undefined;
      if (s.afterCellTable !== undefined && afterTable?.controlIndex !== s.afterCellTable)
        throw Error("글자를 지울 셀 안의 표 뒤 위치가 변경되었습니다.");
      a.remove(p, next, !afterTable);
      if (afterTable) return {kind:"caret", focus:p, afterCellTable:afterTable.controlIndex};
    } else if (paraIndex(p) + 1 < a.count(p)) {
      const end = { ...withPara(p, paraIndex(p) + 1), offset: 0 };
      a.remove(p, end);
    }
    return collapse(p);
  }
  if (command.type === "clear-cells") {
    ctx.clear(s);
    if (s.kind === "cells")
      return {
        ...copy(s),
        anchor: { ...s.anchor, cellPara: 0, offset: 0 },
        focus: { ...s.focus, cellPara: 0, offset: 0 },
      };
    if (s.kind === "table")
      return { ...copy(s), focus: { ...s.focus, cellPara: 0, offset: 0 } };
    return copy(s);
  }
  command satisfies never;
  throw Error("텍스트 편집 명령을 확인할 수 없습니다.");
}
