import { shortcutPlatform } from "./hancom-web-shortcuts.js";

// Han/word 2024 View shortcuts. These resolve to existing menu buttons only.
export const viewSequenceItems = [
  ["KeyT", "paragraph-marks", "T"],
  ["KeyC", "control-codes", "C"],
  ["KeyQ", "actual", "Q"],
  [shortcutPlatform() === "mac" ? "KeyW" : "KeyB", "width", shortcutPlatform() === "mac" ? "W" : "B"],
  ["KeyP", "page", "P"],
  ["KeyZ", "fullscreen", "Z"],
] as const;

export function viewSequenceAction(key: string) {
  return viewSequenceItems.find(([code, action]) =>
    code.slice(3).toLowerCase() === key || action === "width" && key === "w")?.[1];
}
