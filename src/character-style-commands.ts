import type { Command } from "./model.js";
import type { FormatState } from "./formatting.js";
import { toggleUnderline } from "./line-position.js";

type CharacterStyle = "bold" | "italic" | "underline" | "strikethrough"
  | "superscript" | "subscript" | "normal" | "char-normal";

const shortcutStyles: ReadonlyMap<string, CharacterStyle> = new Map([
  ["b", "bold"], ["i", "italic"], ["u", "underline"],
  ["p", "superscript"], ["s", "subscript"],
]);

// The menu and keyboard keep their own target and shortcut admission rules.
export function characterStyleCommand(style: CharacterStyle): Command {
  switch (style) {
    case "bold":
    case "underline":
      return { type: style };
    case "italic":
    case "strikethrough":
      return { type: "toggle-char", property: style };
    case "superscript":
    case "subscript":
    case "normal":
      return { type: "script", mode: style };
    case "char-normal":
      return {
        type: "char",
        props: {
          bold: false, italic: false, underline: false, underlineType: "None",
          textColor: "#000000", shadeColor: "none", underlineShape: 0, underlineColor: "#000000",
          strikethrough: false, superscript: false, subscript: false,
          outlineType: 0, shadowType: 0, emboss: false, engrave: false,
        },
      };
  }
}

export function characterStyleShortcut(letter: string): Command | undefined {
  const style = shortcutStyles.get(letter);
  return style && characterStyleCommand(style);
}

// Both the UI and native command aliases must read the intent's own target.
// Read lazily so an explicit reset still works without querying mixed state.
export function resolveCharacterAlias(
  command: Extract<Command, {type: "toggle-char" | "underline" | "script"}>,
  read: () => FormatState,
): Extract<Command, {type: "char"}> {
  switch (command.type) {
    case "toggle-char":
      return {type: "char", props: {[command.property]: read()[command.property] !== true}};
    case "underline":
      return {type: "char", props: toggleUnderline(read().underline === true)};
    case "script": {
      const {mode} = command;
      const enabled = mode !== "normal" && read()[mode] !== true;
      return {type: "char", props: {
        superscript: mode === "superscript" && enabled,
        subscript: mode === "subscript" && enabled,
      }};
    }
  }
}
