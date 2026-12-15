// Generated from development-runtime.json by scripts/core-runtime-selection.mjs.
export const rootEditorCoreSha256: string = "cbe1c141b5778c7c99d7bea67a16618ed380c2b48a2b2fca05aec5c0245b8544";
type CoreAdmission = "checked-external-open" | "editor-format-snapshot" | "editor-owner-bindings";
const admissions: readonly CoreAdmission[] = [
  "checked-external-open",
  "editor-format-snapshot",
  "editor-owner-bindings"
];
export function hasSelectedCoreAdmission(sha256: string | undefined, capability: CoreAdmission) {
  return sha256 === rootEditorCoreSha256 && admissions.includes(capability);
}
