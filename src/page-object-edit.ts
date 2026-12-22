import {type RoutedCommand} from "./command-route.js";
import {prepareParentTableCut} from "./parent-table-cut.js";
import {prepareCellBlockObjectCut} from "./cell-block-cut.js";
import {prepareShapeSize, prepareTextboxInsert} from "./shapes.js";
import {prepareHeaderFooter} from "./header-footer.js";
import {prepareMemo} from "./review-memo.js";
import {preparePageNumber} from "./page-number.js";
import {preparePageBreak} from "./page-break.js";
import {prepareColumnBreak} from "./column-break.js";
import {prepareColumnDefinitionBreak} from "./column-definition-break.js";
import {prepareColumns} from "./columns.js";
import {preparePicture} from "./pictures.js";
import {prepareBodyRectangleRemoval, prepareObjectCut, selectedCellPictureForRemoval} from "./object-clipboard.js";
import {type Selection} from "./model.js";
import type {Interaction} from "./interaction.js";
import {prepared, type ExecutionCapture, type PreparedEdit} from "./prepared-edit.js";

type Context = Pick<Interaction, "adapter" | "cells" | "clear">;

export function preparePageObjectEdit(
  ctx: Context, command: RoutedCommand<"page-object" | "delete">,
  s: Selection, captured?: ExecutionCapture,
): PreparedEdit | undefined {
  const a = ctx.adapter;
  // Cut proof is specific to both the captured object and the operation.
  if (captured?.parentTableCut) {
    if (command.type !== "delete" || command.backward || s.kind !== "table" || captured.cellBlockCut)
      throw Error("잘라낼 부모표 선택이 변경되었습니다.");
    return prepared("cut-parent-table", prepareParentTableCut(a, s, captured.parentTableCut), "replace");
  }
  if (captured?.cellBlockCut) {
    if (command.type !== "delete" || command.backward || s.kind !== "cells")
      throw Error("잘라낼 셀 블록 선택이 변경되었습니다.");
    const apply = prepareCellBlockObjectCut(a, s, captured.cellBlockCut, ctx.cells(s).map(c => c.cellIdx));
    return prepared("delete", () => apply(() => ctx.clear(s)), "replace");
  }
  if (s.kind === "object" && s.focus.kind === "cell" &&
      (command.type === "delete" || command.type === "picture" && command.change.action === "delete")) {
    return prepared("picture", prepareObjectCut(a, s, selectedCellPictureForRemoval(a,s)), "replace");
  }
  switch (command.type) {
    case "columns": return prepared(command.type, prepareColumns(a,s,command.change), "anchor");
    case "page-break": return prepared(command.type, preparePageBreak(a,s), "break");
    case "column-definition-break": return prepared(command.type, prepareColumnDefinitionBreak(a,s), "break");
    case "column-break": return prepared(command.type, prepareColumnBreak(a,s), "break");
    case "memo": return prepared(command.type, prepareMemo(a,s,command.change), "anchor");
    case "page-number": return prepared(command.type, preparePageNumber(a,s,command.change), "anchor");
    case "header-footer": return prepared(command.type, prepareHeaderFooter(a,s,command.change), "anchor");
    case "textbox-insert": return prepared(command.type, prepareTextboxInsert(a,s,command.change), "anchor");
    case "shape-size": return prepared(command.type, prepareShapeSize(a,s,command.change), "anchor");
    case "cut-object":
      if (!captured) throw Error("잘라낼 개체 선택이 변경되었습니다.");
      return prepared(command.type, prepareObjectCut(a,s,command.source), "replace");
    case "picture": {
      try {
        const apply = preparePicture(a,s,command.change);
        if (!command.dropped) return prepared(command.type, apply, "anchor");
        if (!apply || command.change.action !== "insert" || command.change.placement !== "inline" ||
            s.kind !== "caret" || s.focus.kind !== "body" || a.hasBodyLayoutObject(s.focus))
          throw Error("그림을 개체 없는 본문 글줄에 놓으세요.");
        // Keep the original file-drop verification inside the same transaction
        // as the picture insertion, including on independent journal replay.
        return prepared("file-picture-drop", () => {
          const next = apply();
          a.exportChecked();
          return next;
        }, "anchor", {undoSelection: captured?.dropSelectionBefore});
      } catch (pictureError) {
        if (command.change.action !== "delete" || s.kind !== "object" || s.focus.kind !== "body") throw pictureError;
        let apply;
        try { apply = prepareBodyRectangleRemoval(a,s); } catch { throw pictureError; }
        if (!apply) throw pictureError;
        return prepared("delete", apply, "replace");
      }
    }
    case "delete": throw Error("개체 또는 쪽 편집 대상을 확인할 수 없습니다.");
    default: command satisfies never; throw Error("개체 편집 명령을 확인할 수 없습니다.");
  }
}
