import type { Interaction } from "./interaction.js";

// Views consume the live instance by identity. No cloned editor, snapshots
// or bound methods survive the publication, and no edit/history writer is
// exposed by these interfaces. Execution always resolves its own target.
type Reads<K extends keyof Interaction> = Readonly<Pick<Interaction, K>>;
type HistoryReads<K extends keyof Interaction["history"]> = {
  readonly history: Readonly<Pick<Interaction["history"], K>>;
};

export type SelectionRead = Reads<"selection" | "adapter">;
export type TargetRead = SelectionRead & Reads<"targets">;
export type ClipboardRead = TargetRead & Reads<"cells">;
export type EditMenuRead = ClipboardRead & HistoryReads<"commandReason"> &
  Reads<"capture" | "formatSelectionTargets" | "selectedDeleteTracks">;
export type FormatMenuRead = TargetRead &
  Reads<"formatState" | "formatSelectionTargets" | "paragraphAdjustmentPlan" | "paragraphStepPlan">;
export type MenuAdmissionRead = EditMenuRead & FormatMenuRead & HistoryReads<"checkpoint"> &
  Reads<"currentSelectionGeneration" | "menuCaretReferenceMatches">;
export type ToolbarRead = EditMenuRead & FormatMenuRead &
  Reads<"clickedTableDisplayChecks" | "presentationTargets">;
export type ToolbarReadWithRefresh = ToolbarRead & Reads<"freshDisplayFormat">;
export type HistoryDepthRead = HistoryReads<"undoDepth" | "redoDepth">;
export type HistoryAction = HistoryDepthRead & HistoryReads<"commandReason"> & Reads<"undo">;
