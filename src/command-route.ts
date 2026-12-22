import type {Command} from "./model.js";

// A route selects the handler, never editing permission. The selection and
// any captured witnesses still have to pass the checks for the actual target.
export function routeCommand(command: Command) {
  switch (command.type) {
    case "report-block": case "replace-matches": case "fit-one-page":
      return {kind:"compound", command} as const;
    case "paste":
      return {kind:"paste", command} as const;
    case "insert": case "break":
      return {kind:"input", command} as const;
    case "delete":
      return {kind:"delete", command} as const;
    case "char": case "bold": case "paragraph": case "cell":
      return {kind:"direct", command} as const;
    case "script": case "toggle-char": case "underline":
      return {kind:"alias", command} as const;
    case "list-level": case "line-spacing-step": case "paragraph-relative":
    case "char-relative": case "numbering-restart": case "paragraph-list":
      return {kind:"relative", command} as const;
    case "format-copy": case "style-manage": case "style":
      return {kind:"style", command} as const;
    case "paragraph-current-position":
      return {kind:"position", command} as const;
    case "section-outline":
      return {kind:"outline", command} as const;
    case "columns": case "page-break": case "column-definition-break": case "column-break":
    case "memo": case "page-number": case "header-footer": case "textbox-insert": case "shape-size":
    case "cut-object": case "picture":
      return {kind:"page-object", command} as const;
    case "textbox-edit": case "remaining-edit": case "paragraph-move": case "cell-equal":
    case "paper": case "table-split": case "table-object": case "object-group": case "object-ungroup":
    case "control-offset": case "control-key": case "delete-line-end": case "delete-current-line":
    case "delete-word":
      return {kind:"target", command} as const;
    case "convert-body-selection-to-table":
      return {kind:"convert", command} as const;
    case "resize":
      return {kind:"resize", command} as const;
    case "table-edit": case "insert-table": case "clear-cells":
      return {kind:"table", command} as const;
    default: {
      command satisfies never;
      throw Error("편집 명령을 확인할 수 없습니다.");
    }
  }
}

type Route = ReturnType<typeof routeCommand>;
export type RoutedCommand<K extends Route["kind"]> = Extract<Route, {kind: K}>["command"];
