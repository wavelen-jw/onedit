import { sameCellPath, samePosition, type ParagraphTarget, type Selection, type SelectionReference } from "./model.js";

function sameOwner(a: ParagraphTarget, b: ParagraphTarget) {
  return a.targetId === b.targetId && a.sectionIndex === b.sectionIndex &&
    a.parentParaIndex === b.parentParaIndex && a.charLength === b.charLength &&
    sameCellPath(a.path, b.path);
}

type Textbox = Extract<Selection, {kind:"object"}>["textbox"];
function sameTextbox(a: Textbox, b: Textbox) {
  if (!a || !b) return a === b;
  return a.instanceId === b.instanceId && a.scInstId === b.scInstId &&
    a.anchor === b.anchor && a.offset === b.offset && sameOwner(a.target, b.target);
}

/** Direction, block phase and the selected side of a zero-width table are
 * editing state. Key insertion order is not. This compares model selections;
 * callers still check generation, native identity and command preconditions. */
export function sameSelection(a: Selection, b: Selection): boolean {
  if (!a || !b || a.kind !== b.kind || !a.focus || !b.focus || !samePosition(a.focus, b.focus))
    return false;
  switch (a.kind) {
    case "caret":
      return b.kind === a.kind && a.tableContinuation === b.tableContinuation &&
        a.afterBodyTable === b.afterBodyTable && a.afterCellTable === b.afterCellTable;
    case "text":
      return b.kind === a.kind && samePosition(a.anchor, b.anchor) &&
        a.cellParagraphTable === b.cellParagraphTable;
    case "cells":
      return b.kind === a.kind && a.phase === b.phase && samePosition(a.anchor, b.anchor);
    case "table":
      return true;
    case "object":
      return b.kind === a.kind && a.control === b.control && sameTextbox(a.textbox, b.textbox);
    case "objects":
      return b.kind === a.kind && a.members.length === b.members.length &&
        a.members.every((x, i) => {
          const y = b.members[i];
          return x.sec === y.sec && x.para === y.para && x.control === y.control && x.page === y.page;
        });
    default:
      a satisfies never;
      return false;
  }
}

type Endpoint = SelectionReference["focus"];
function sameEndpoint(a: Endpoint, b: Endpoint) {
  return a && b ? a.offset === b.offset && sameOwner(a.target, b.target) : a === b;
}

export function sameSelectionReference(a?: SelectionReference, b?: SelectionReference) {
  if (!a || !b) return a === b;
  return a.documentId === b.documentId && sameSelection(a.selection, b.selection) &&
    sameEndpoint(a.focus, b.focus) && sameEndpoint(a.anchor, b.anchor);
}
