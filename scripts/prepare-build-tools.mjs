// Isolated build dependencies: never reify shared UI/QA node_modules or user settings.
import {verifyBuildCache, reviewedLock, npmEnvironment} from './lock-policy.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url)),manifest=await fs.readFile(path.join(root,'build-tools/package.json')),lock=reviewedLock(path.join(root,'build-tools'));
reviewedLock(root);
const sha=createHash('sha256').update(manifest).update(lock).digest('hex');
export const toolsDirectory=path.join(root,'.tools/build-'+sha.slice(0,16));
if (process.env.ESBUILD_BINARY_PATH) throw Error('Unexpected build tool override');
const entry=path.join(toolsDirectory,'node_modules/esbuild/lib/main.js');
const pinned = process.platform === 'linux' && process.arch === 'x64';
for (const part of [path.dirname(toolsDirectory), toolsDirectory,
                    path.join(toolsDirectory,'node_modules')]) {
 const stat = await fs.lstat(part).catch(error => {if(error.code!=='ENOENT') throw error;});
 if (stat && !stat.isDirectory()) throw Error('Unexpected build cache directory');
}
for (const name of ['package.json','package-lock.json']) {
 const stat = await fs.lstat(path.join(toolsDirectory,name)).catch(error => {if(error.code!=='ENOENT') throw error;});
 if (stat && !stat.isFile()) throw Error('Unexpected cache metadata');
}
// Other platforms always materialize from the integrity-checked lock.
if (!pinned || !(await fs.stat(entry).catch(error => {if(error.code!=='ENOENT') throw error;}))) {
 await fs.mkdir(toolsDirectory,{recursive:true});
 await fs.writeFile(path.join(toolsDirectory,'package.json'),manifest);await fs.writeFile(path.join(toolsDirectory,'package-lock.json'),lock);
 execFileSync('npm',['ci','--ignore-scripts','--no-audit','--no-fund','--cache',path.join(root,'.cache/build-npm')],{cwd:toolsDirectory,env:npmEnvironment(),stdio:'inherit'});
}
// A reused cache must still describe the exact inputs that selected it.
for (const [name,bytes] of [['package.json',manifest],['package-lock.json',lock]]) {
 if (!(await fs.readFile(path.join(toolsDirectory,name))).equals(bytes))
   throw Error('Build tool cache inputs changed');
}
if (pinned) verifyBuildCache(path.join(toolsDirectory,'node_modules'));
export const esbuild=await import(pathToFileURL(entry).href);
if(esbuild.version!=='0.25.12')throw Error('Unexpected isolated bundler version');
