import { resolveCharacterAlias } from "./character-style-commands.js";
import type { Interaction } from "./interaction.js";
import type { Command, Selection } from "./model.js";
import type { CatalogCommand } from "./integration/a-format-menu.js";
import { scriptCycleFromState } from "./hancom-key-links.js";

// A menu may have captured a range before the input regained focus.
// Resolving a visible value never grants permission to edit that range.
export function lowerMenuCommand(
  editor: Pick<Interaction, "formatState">,
  command: CatalogCommand,
  selection?: Selection,
): Command {
  if (command.type === "script-cycle") return scriptCycleFromState(editor.formatState("char", selection));
  if (command.type === "toggle-char" || command.type === "underline")
    return resolveCharacterAlias(command, () => editor.formatState("char", selection));
  return command;
}
