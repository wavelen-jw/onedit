// Unified A development build. Installed public/core and product dist are never written.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {browserRuntimeInventory} from './browser-runtime-inventory.mjs';
import {bundleDevelopment} from './bundle-development.mjs';
import {readRuntimeSelection} from './core-runtime-selection.mjs';
import {collectBuildInputs} from './build-inputs.mjs';
import {verifyCandidateRuntime} from './candidate-runtime.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));process.chdir(root);
const sha=b=>createHash('sha256').update(b).digest('hex');
execFileSync(process.execPath,['scripts/command-contract.mjs'],{stdio:'inherit'});
const manifest=await readRuntimeSelection(root);
for(const [name,pin]of Object.entries(manifest.files)){
 const target=path.join(root,'development/core',name);let bytes;
 try{if((await fs.lstat(target)).isSymbolicLink())throw Error('Runtime symlink refused');bytes=await fs.readFile(target);}
 catch(e){if(e.code!=='ENOENT')throw e;bytes=await fs.readFile(path.join(manifest.source,name));if(sha(bytes)!==pin)throw Error('Fixed source runtime hash mismatch: '+name);await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,bytes,{flag:'wx'});}
 if(sha(bytes)!==pin)throw Error('Development runtime hash mismatch: '+name);
}
// Standalone editor source packages intentionally do not include the SDK workspace.
const sdkSource = await fs.stat('sdk/package.json').catch(error => {
 if (error.code !== 'ENOENT') throw error;
});
if (sdkSource) {
 execFileSync(process.execPath,['scripts/sync-sdk-contract.mjs'],{stdio:'inherit'});
}
if(process.argv.includes('--typecheck')){
 execFileSync(process.execPath,['node_modules/typescript/bin/tsc','--noEmit','-p','tsconfig.json'],{stdio:'inherit'});process.exit(0);
}
if (sdkSource) {
 execFileSync(process.execPath,['node_modules/typescript/bin/tsc','-p','sdk/tsconfig.json'],{stdio:'inherit'});
 execFileSync(process.execPath,['sdk/verify-wire-schema.mjs'],{stdio:'inherit'});
 execFileSync(process.execPath,['sdk/verify-release-dist.mjs'],{stdio:'inherit'});
}
const {inputs, source} = await collectBuildInputs(root);
const parent = path.join(root, 'output/unified-development');
const runtime = path.join(parent, source.slice(0, 16));
const prior = await fs.lstat(runtime).catch(error => {
  if (error.code !== 'ENOENT') throw error;
});
if (prior) {
  if (!prior.isDirectory()) throw Error('Expected candidate directory: ' + runtime);
  const checked = await verifyCandidateRuntime(runtime, root);
  if (checked.fingerprint.app !== source) throw Error('Existing candidate differs');
} else {
  await fs.mkdir(parent, {recursive: true});
  const staging = await fs.mkdtemp(path.join(parent, '.building-'));
  try {
    await writeCandidate(staging);
    const checked = await verifyCandidateRuntime(staging, root);
    if (checked.fingerprint.app !== source) throw Error('Candidate changed during build');
    await fs.rename(staging, runtime);
  } catch (error) {
    // Only the temporary directory allocated by this process can be discarded.
    await fs.rm(staging, {recursive: true, force: true});
    throw error;
  }
}
console.log(JSON.stringify({status:'PASS', runtime, source, reused:!!prior, WASM:manifest.files['rhwp_bg.wasm']}));

async function writeCandidate(out) {
  execFileSync(process.execPath,['node_modules/typescript/bin/tsc','-p','tsconfig.json','--outDir',path.join(out,'src')],{stdio:'inherit'});
  await fs.copyFile('src/append-checked-hwpx.js',path.join(out,'src/append-checked-hwpx.js'));
  // Fixed parser and its MIT notice are source-hashed inputs; tsc does not emit JS vendors.
  await fs.mkdir(path.join(out,'src/vendor'),{recursive:true});
  for(const name of ['marked.js','marked.LICENSE.md'])await fs.copyFile(path.join(root,'src/vendor',name),path.join(out,'src/vendor',name));
  await fs.mkdir(path.join(out,'development/core'),{recursive:true});for(const name of Object.keys(manifest.files))await fs.copyFile(path.join(root,'development/core',name),path.join(out,'development/core',name));
  await fs.mkdir(path.join(out,'public'),{recursive:true});for(const e of await fs.readdir('public',{withFileTypes:true}))if(e.name!=='core')await fs.cp(path.join('public',e.name),path.join(out,'public',e.name),{recursive:true});
  for(const name of ['index.html','style.css','workspace-ui.css'])await fs.copyFile(name,path.join(out,name));
  await bundleDevelopment(root,out,source,manifest,runtime);
  await fs.writeFile(path.join(out,'runtime-files.json'),JSON.stringify(await browserRuntimeInventory(out),null,2)+'\n');
  const files = [];
  async function collectOutputs(dir) {
    for (const entry of await fs.readdir(dir, {withFileTypes:true})) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) await collectOutputs(file);
      else files.push(path.relative(out, file).split(path.sep).join('/'));
    }
  }
  await collectOutputs(out);
  // Directory enumeration differs for e.g. marked.LICENSE.md and marked.js.
  const outputs = {};
  for (const name of files.sort()) outputs[name] = sha(await fs.readFile(path.join(out, name)));
  await fs.writeFile(path.join(out,'development-build.json'),JSON.stringify({scope:'A non-product development; no release/candidate replacement',source,inputs,outputs,runtime:manifest},null,2)+'\n');
}
