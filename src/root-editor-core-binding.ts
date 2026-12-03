// Generated from development-runtime.json by scripts/core-runtime-selection.mjs.
export const rootEditorCoreSha256: string = "00b1b34718a3ec701b286d9209a7981dc0bcf25965b151e05585714822b7c2a7";
type CoreAdmission = "checked-external-open" | "editor-format-snapshot" | "editor-owner-bindings";
const admissions: readonly CoreAdmission[] = [
  "checked-external-open",
  "editor-format-snapshot",
  "editor-owner-bindings"
];
export function hasSelectedCoreAdmission(sha256: string | undefined, capability: CoreAdmission) {
  return sha256 === rootEditorCoreSha256 && admissions.includes(capability);
}
