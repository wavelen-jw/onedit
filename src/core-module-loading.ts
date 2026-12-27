import { rootEditorCoreSha256 } from "./root-editor-core-binding.js";
import { verifiedAssetBytes } from "./verified-asset-cache.js";
import { startupNow, startupStage } from "./startup-timing.js";

interface CoreTiming {
  engine: 'network' | 'cache' | 'failed' | 'unknown';
  started?: number;
  verified?: number;
  compiled?: number;
}
const first: CoreTiming = {engine: 'unknown'};
export const initialCoreTiming = () => ({...first});

async function compileRootCore(timing?: CoreTiming): Promise<WebAssembly.Module> {
  const asset = new URL("./" + rootEditorCoreSha256 + "-rhwp_bg.wasm", import.meta.url);
  const readStart = startupNow();
  if (timing) timing.started = readStart;
  const observation: {source?: 'network' | 'cache'} = {};
  const bytes = await verifiedAssetBytes(asset, rootEditorCoreSha256, "wasm", undefined, true, false, observation);
  if (timing) {
    timing.engine = observation.source ?? 'unknown';
    timing.verified = startupNow() - readStart;
  }
  startupStage("core-verified-bytes", readStart);
  const compileStart = startupNow();
  const module = await WebAssembly.compile(bytes);
  if (timing) timing.compiled = startupNow() - compileStart;
  startupStage("core-compile", compileStart);
  return module;
}

// Begin the same verified load while the editor's UI module graph is loading.
// The runtime consumes this promise once. Subsequent factories own fresh loads.
let starting: Promise<WebAssembly.Module> | undefined;
export function startRootCoreLoad() {
  // The async head entry may arrive after the normal entry consumed it.
  if (first.started !== undefined) return;
  starting = compileRootCore(first);
  // UI import can still be pending when verification fails. The original
  // rejection is delivered to its normal startup handler in takeRootCoreModule.
  void starting.catch(() => { first.engine = 'failed'; });
}

export function takeRootCoreModule(): Promise<WebAssembly.Module> {
  const module = starting;
  starting = undefined;
  return module ?? compileRootCore();
}
