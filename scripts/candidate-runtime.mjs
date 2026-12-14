import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import assert from "node:assert/strict";
import { browserRuntimeInventory } from "./browser-runtime-inventory.mjs";
import { parseAssetManifest } from "./static-asset-policy.mjs";
import { verifyBuildInputs } from "./build-inputs.mjs";
import { readRuntimeSelection } from "./core-runtime-selection.mjs";

const digest = bytes => createHash("sha256").update(bytes).digest("hex");

async function checkFiles(root, files) {
  for (const [name, expected] of Object.entries(files)) {
    const file = resolve(root, name);
    if (!file.startsWith(root + sep) || !(await lstat(file)).isFile() ||
        await realpath(file) !== file || digest(await readFile(file)) !== expected)
      throw Error("Candidate file differs: " + name);
  }
}

export async function verifyCandidateRuntime(runtime, sourceRoot) {
  const root = await realpath(runtime);
  const buildBytes = await readFile(join(root, "development-build.json"));
  const build = JSON.parse(buildBytes.toString("utf8"));
  const manifestBytes = await readFile(join(root, "asset-manifest.json"));
  const inventoryBytes = await readFile(join(root, "runtime-files.json"));
  const manifest = parseAssetManifest(manifestBytes.toString("utf8"));
  const inventory = JSON.parse(inventoryBytes.toString("utf8"));
  await verifyBuildInputs(sourceRoot, build);
  assert.equal(manifest.app, build.source, "Asset manifest belongs to a different App");
  assert.deepEqual(inventory, await browserRuntimeInventory(root), "Browser asset inventory differs");
  const selected = await readRuntimeSelection(sourceRoot);
  assert.deepEqual(build.runtime, selected, "Selected Core differs");
  // Older Windows builds recorded native separators in the output manifest.
  const outputEntries = Object.entries(build.outputs).map(([name, hash]) => [name.replaceAll("\\", "/"), hash]);
  const outputs = Object.fromEntries(outputEntries);
  assert.equal(Object.keys(outputs).length, outputEntries.length, "Duplicate build output path");
  // Browser and Node test runners consume different forms of the same build.
  for (const [name, expected] of Object.entries(inventory))
    assert.equal(outputs[name], expected, "Build and browser inventory disagree: " + name);
  await checkFiles(root, outputs);
  const core = Object.fromEntries(Object.entries(selected.files).map(
    ([name, hash]) => ["development/core/" + name, hash]));
  await checkFiles(await realpath(sourceRoot), core);
  await checkFiles(root, core);
  function asset(matchesName) {
    const matches = Object.keys(manifest.files).filter(matchesName);
    assert.equal(matches.length, 1, "Missing or ambiguous browser asset");
    return manifest.files[matches[0]];
  }
  const wasm = asset(name => name.endsWith("-rhwp_bg.wasm"));
  assert.equal(wasm, selected.files["rhwp_bg.wasm"], "Served WASM differs from selected Core");
  return { root, files: inventory, coreFiles: selected.files, fingerprint: {
    app: manifest.app,
    ui: asset(name => name.startsWith("assets/" + manifest.app + "-ui-") && name.endsWith(".js")),
    wasm, manifest: digest(manifestBytes), inventory: digest(inventoryBytes), build: digest(buildBytes),
  } };
}
