// Generated from development-runtime.json by scripts/core-runtime-selection.mjs.
export const rootEditorCoreSha256: string = "3a79b95ab71c8d310a5efb5ae44c908a8b70e58e2206ff3e179b255946154f69";
type CoreAdmission = "checked-external-open" | "editor-format-snapshot" | "editor-owner-bindings";
const admissions: readonly CoreAdmission[] = [
  "checked-external-open",
  "editor-format-snapshot",
  "editor-owner-bindings"
];
export function hasSelectedCoreAdmission(sha256: string | undefined, capability: CoreAdmission) {
  return sha256 === rootEditorCoreSha256 && admissions.includes(capability);
}
