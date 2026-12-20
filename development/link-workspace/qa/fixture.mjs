// CLI fixtures for the isolated regression suite. No file is implicitly loaded by the product.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {inspectFile} from './source.mjs';
export * from './source.mjs';
export const file=resolve(process.env.ONEDIT_FILE||'local/raw/156763518.hwpx');
export const selection=inspectFile(readFileSync(file));
export const {bytes,fileSha,keys,meta,counts,skipped,texts,seed,initial,checkedContent,control,roundtrip,edit}=selection;
if(process.argv[1]===fileURLToPath(import.meta.url))console.log(JSON.stringify({fileSha,counts,skipped}));
