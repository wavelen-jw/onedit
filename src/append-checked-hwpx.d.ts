import type {HwpDocument} from "../development/core/rhwp.js";
export function appendCheckedHwpx(
  runtime: {openExternalDocument(bytes:Uint8Array,format:"hwpx"):HwpDocument},
  inputs: File[],
): Promise<{bytes:Uint8Array;warnings:{code:"LAYOUT_REFLOW";firstPage:number}[]}>;
