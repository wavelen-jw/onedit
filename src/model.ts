import type { MarkdownPlan } from "./markdown-import.js";

// Body offsets count inline objects as one logical slot; cell offsets count Unicode scalars.
// getCursorRect consumes logical offsets, hitTest/format APIs use text offsets.
export type CellPathEntry = {
  controlIndex: number;
  cellIndex: number;
  cellParaIndex: number;
};
export type Position =
  | {
      kind: "body";
      sec: number;
      para: number;
      offset: number;
    }
  | {
      kind: "cell";
      sec: number;
      para: number;
      control: number;
      cell: number;
      cellPara: number;
      // A flat drawing text list uses Core’s existing cell-path coordinates.
      textbox?: true;
      offset: number;
      // Ancestor cells retain the exact paragraph hosting the next table.
      // The leaf is held in control/cell/cellPara so spread navigation stays safe.
      ancestors?: CellPathEntry[];
    };
export type BodyObjectTarget={sec:number;para:number;control:number;page:number};
export type Selection =
  | {
      kind: "caret";
      focus: Position;
      // The native join Redo leaves a paragraph insertion point after the table.
      // This is a selection state. The paragraph is created by the next input.
      tableContinuation?: number;
      // A floating table takes no logical body slot. Preserve which side of
      // its stream position owns the next text insertion.
      afterBodyTable?: number;
      // Cell scalars do not count inline table slots. Resolve the second
      // boundary by its control index in the caret's exact cell paragraph.
      afterCellTable?: number;
    }
  | {
      kind: "text";
      anchor: Position;
      focus: Position;
      /** Explicitly selected floating table owned by the whole cell paragraph. */
      cellParagraphTable?: number;
    }
  | {
      kind: "cells";
      anchor: Extract<
        Position,
        {
          kind: "cell";
        }
      >;
      focus: Extract<
        Position,
        {
          kind: "cell";
        }
      >;
      phase: 1 | 2 | 3;
    }
  | {
      kind: "table";
      focus: Extract<
        Position,
        {
          kind: "cell";
        }
      >;
    }
  | {
      kind: "objects";
      focus: Extract<Position,{kind:"body"}>;
      members: BodyObjectTarget[];
    }
  | {
      kind: "object";
      focus: Position;
      control: number;
      textbox?: import("./textbox-edit.js").TextboxCaret;
    };
// Live-document references only; never serialized into document semantics/HWPX.
export type ParagraphTarget = {
  targetId: string;
  sectionIndex: number;
  parentParaIndex: number;
  path: CellPathEntry[];
  charLength: number;
};
export type SelectionReference = {
  documentId: string;
  selection: Selection;
  focus?: { target: ParagraphTarget; offset: number };
  anchor?: { target: ParagraphTarget; offset: number };
};
export type Box = {
  pageIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
};
export type CellBox = {
  pageIndex: number;
  cellIdx: number;
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
  x: number;
  y: number;
  w: number;
  h: number;
};
// Page paint includes generated text (e.g. automatic page numbers and
// control labels). Only a source-backed run can be converted to a Position.
type RunAddress = { secIdx: number; paraIdx: number; charStart: number };
export type PaintedRun = Partial<RunAddress> & {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  charX: number[];
  charShapeId?: number;
  fontSize?: number;
  textColor?: string;
  parentParaIdx?: number;
  controlIdx?: number;
  cellIdx?: number;
  cellParaIdx?: number;
  cellPath?: CellPathEntry[];
  isTextBox?: true;
};
export type Run = PaintedRun & RunAddress;
export type TabStop = { position: number; type: number; fill: number };
export type Props = Record<
  string,
  string | number | boolean | number[] | TabStop[]
>;
export type Command =
  | {type:"fit-one-page"; percent:number; source:string; layout:string;
     marks:boolean; codes:boolean; borders:boolean}
  | {type:"report-block"; role:"text" | "bodyAfterTitle" | typeof import("./report-block-presets.js").slashReportRoles[number]}
  | {type:"replace-matches"; mode:"one"|"ranges"|"document"; includeCells:boolean; query:string; text:string; sensitive:boolean;
     matches:import("./search-edit.js").SearchMatch[]}
  | {type:"textbox-edit";change:import("./textbox-edit.js").TextboxEdit}
  | {type:'remaining-edit';change:import('./remaining-shortcut-commands.js').RemainingEdit}
  | {type:'table-object';action:'transpose'|'format'|'pagination';props?:Props}
  | {type:'object-ungroup'}
  | {type:'object-group'}
  | {type:'paper';change:import('./shortcut-supported2.js').PaperChange}
  | {type:'cell-equal';axis:'width'|'height'}
  | {type:'paragraph-move';direction:-1|1}
  | { type: "format-copy"; sample: import("./format-copy.js").FormatCopySample }
  | {type:"script";mode:"superscript"|"subscript"|"normal"}
  | {type:"toggle-char";property:"italic"|"strikethrough"}
  | {type:"underline"}
  | {type:"delete-line-end";confirmedObjectIndices?:readonly number[]}
  | {type:"delete-current-line"}
  | {type:"delete-word";backward:boolean}
  | {type:"table-split";rows:number;cols:number;equalHeight:boolean}
  | {type:"control-key";action:import("./control-shortcuts.js").ControlKey}
  | {type:"control-offset";dx:number;dy:number}
  | {type:"list-level"; direction: -1 | 1}
  | {type:"line-spacing-step"; direction: -1 | 1}
  | {type:"header-footer";change:import("./header-footer.js").HeaderFooterChange}
  | {type:"memo";change:import("./review-memo.js").MemoChange}
  | {type:"page-number" ;change:import("./page-number.js").PageNumberChange}
  | {type:"page-break"}
  | {type:"column-break"}
  | {type:"column-definition-break"}
  | {type:"columns";change:import("./columns.js").ColumnChange}
  | { type: "textbox-insert"; change: import("./shapes.js").TextboxInsert }
  | { type: "shape-size"; change: import("./shapes.js").ShapeSize }
  | { type: "picture"; dropped?: true; change: import("./pictures.js").PictureChange }
  | { type: "cut-object"; source: import("./object-clipboard.js").ClipboardObjectSource }
  | { type: "paragraph-relative"; change: import("./paragraph-adjustments.js").ParagraphAdjustment }
  | { type: "paragraph-current-position" }
  | { type: "numbering-restart"; change: import("./numbering-restart.js").NumberRestart }
  | { type: "style-manage"; request: import("./style-definitions.js").StyleMutation }
  | {type:"char-relative"; change: import("./character-increments.js").RelativeCharacterChange}
  | {type:"paragraph-list"; list: import("./paragraph-lists.js").ParagraphListChange; props?: Props}
  | {type:"section-outline"; style:string; start:number; all:boolean}
  | { type: "style"; id: number; resetDirect?: boolean }
  | {
      type: "insert";
      insertAtFocus?: boolean;
      nativeTypingAppend?: boolean;
      typedReplacement?: boolean;
      text: string;
    }
  | {
      type: "delete";
      backward: boolean;
      confirmedCellTable?: number;
    }
  | {
      type: "break";
      // Existing Core newline character; keep this paragraph and its properties.
      soft?: boolean;
    }
  | {
      type: "char";
      props: Props;
    }
  | {
      type: "paragraph";
      props: Props;
    }
  | {
      type: "cell";
      props: Props;
      // UI intent only; lowered to existing cell props before Core consumption.
      borders?: import("./cell-border-plan.js").CellBorderDraft;
      // One dialog may edit both the selected cells and their owning table.
      placement?: Props;
      // Re-resolve and validate the focused 3×1 cell on every replay.
      mergedVertical?: true;
      cellScope?: 'block' | 'physical'; // UI-only edge scope; never sent to Core.
    }
  | {
      type: "bold";
    }
  | {
      type: "clear-cells";
    }
  | {
      type: "table-edit";
      count?: number;
      after?: boolean;
      fromTableTab?: true;
      fromTableKey?: true;
      fromCellBlock?: true;
      operation:
        | "merge"
        | "split"
        | "row-add"
        | "row-delete"
        | "col-add"
        | "col-delete";
    }
  | {
      type: "insert-table";
      inline?: boolean;
      rows: number;
      cols: number;
      widthHu?: number;
      /** Unstyled HTML grid in the document composer's fresh host. */
      htmlColumnWidthsHu?: number[];
      /** The document composer has already allocated the empty body paragraph for this block. */
      useEmptyBodyHost?: true;
    }
  | {
      type: "convert-body-selection-to-table";
      options?: {
        separator?: "tab" | "comma" | "spaces" | "lines" | "characters" | "literal";
        delimiter?: string;
        keepSeparator: boolean;
      };
    }
  | {
      type: "resize";
      /** Ordinary internal boundary: compensate the immediately adjacent track. */
      redistribute?: "x" | "y";
      /** Existing localResize: only the selected cell and its one neighbor. */
      cellOnly?: true;trackBoundary?:true;
      nativeTrackKeys?: true;
      nativeTrackStepKey?: true;
      splitRowKey?: true;
      splitRangeKey?: true;
      nativeTrackRequired?: true;
      nativeTrackMenu?: true;
      nativeEdge?: import('./table-track-resize.js').NativeResizeEdge;
      nativeEdgePlan?: Record<string,unknown>;
      width: number;
      height: number;
    }
  | {
      type: "paste";
      text: string;
      html?: string;
      structured?: string;
      nativeHancomRange?: boolean;
      hancomMixedBody?: boolean;
      cellPasteMode?: import("./cell-paste-dialog.js").CellPasteMode;
      responseSpacing?: import("./clipboard-rendered-response.js").ResponseTableSpacing[];
      markdown?: MarkdownPlan;
      mixedPicture?: import("./clipboard-image.js").HancomMixedPicture;
    };
export const start = (): Position => ({
  kind: "body",
  sec: 0,
  para: 0,
  offset: 0,
});
export const copy = <T>(v: T): T => structuredClone(v);
// Core JSON and render paths may enumerate the same keys in different orders.
// Compare path coordinates structurally; object insertion order is not identity.
export const sameCellPath = (a: CellPathEntry[] = [], b: CellPathEntry[] = []) =>
  a.length === b.length &&
  a.every(
    (step, n) =>
      step.controlIndex === b[n].controlIndex &&
      step.cellIndex === b[n].cellIndex &&
      step.cellParaIndex === b[n].cellParaIndex,
  );
export const sameContainer = (a: Position, b: Position) =>
  a.kind === b.kind &&
  a.sec === b.sec &&
  (a.kind === "body" ||
    (b.kind === "cell" &&
      a.para === b.para &&
      a.control === b.control &&
      a.textbox === b.textbox &&
      sameCellPath(a.ancestors, b.ancestors) &&
      a.cell === b.cell));
export const sameTable = (a: Position, b: Position) =>
  a.kind === "cell" && !a.textbox &&
  b.kind === "cell" && !b.textbox &&
  a.sec === b.sec &&
  a.para === b.para &&
  a.control === b.control &&
  sameCellPath(a.ancestors, b.ancestors);
export const nested = (p: Position) =>
  p.kind === "cell" && !!p.ancestors?.length;
export const cellPath = (p: Extract<Position, { kind: "cell" }>) => [
  ...(p.ancestors ?? []),
  { controlIndex: p.control, cellIndex: p.cell, cellParaIndex: p.cellPara },
];
export const paraIndex = (p: Position) =>
  p.kind === "cell" ? p.cellPara : p.para;
export const samePosition = (a: Position, b: Position) =>
  sameContainer(a, b) && paraIndex(a) === paraIndex(b) && a.offset === b.offset;
export function ordered(a: Position, b: Position): [Position, Position] {
  if (!sameContainer(a, b))
    throw Error("서로 다른 편집 영역의 텍스트 선택은 지원하지 않습니다.");
  return paraIndex(a) < paraIndex(b) ||
    (paraIndex(a) === paraIndex(b) && a.offset <= b.offset)
    ? [a, b]
    : [b, a];
}
export function crossSectionBounds(s: Selection) {
  if (s.kind !== "text" || s.anchor.kind !== "body" || s.focus.kind !== "body" || s.anchor.sec === s.focus.sec)
    return;
  return s.anchor.sec < s.focus.sec ? [s.anchor, s.focus] as const : [s.focus, s.anchor] as const;
}
export function isTextRangeFormatCommand(type: string) {
  return ["char", "bold", "underline", "script", "toggle-char", "script-cycle", "char-relative",
    "paragraph", "paragraph-relative", "paragraph-list", "list-level", "line-spacing-step", "format-copy"].includes(type);
}
export const withPara = (p: Position, n: number): Position =>
  p.kind === "cell" ? { ...p, cellPara: n } : { ...p, para: n };
