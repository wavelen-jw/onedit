import {createHash} from 'node:crypto';
import {lstatSync, readdirSync, readlinkSync, linkSync, mkdtempSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync} from 'node:fs';
import {delimiter, isAbsolute, join} from 'node:path';
import {devNull} from 'node:os';

export function npmEnvironment() {
  const env = {...process.env};
  for (const key of Object.keys(env)) {
    if (/^(node_options|node_path|esbuild_binary_path)$/i.test(key) ||
        /^npm_config_/i.test(key) && !/^npm_config_(offline|fetch_retries|cache|registry)$/i.test(key))
      delete env[key];
  }
  const registry = env.npm_config_registry ?? env.NPM_CONFIG_REGISTRY;
  if (registry && registry !== 'https://registry.npmjs.org/' &&
      !/^http:\/\/127\.0\.0\.1:[0-9]+\/$/.test(registry))
    throw Error('Unapproved npm registry');
  for (const key of Object.keys(env)) if (/^npm_config_registry$/i.test(key)) delete env[key];
  env.npm_config_registry = registry ?? 'https://registry.npmjs.org/';
  env.npm_config_userconfig = devNull;
  env.npm_config_ignore_scripts = 'true';
  env.PATH = (env.PATH ?? '').split(delimiter).filter(isAbsolute).join(delimiter);
  if (!env.PATH) throw Error('Absolute npm search path required');
  return env;
}

export const digestLock = bytes => createHash('sha256').update(bytes).digest('hex');

export function reviewedLock(directory) {
  const lock = readFileSync(join(directory,'package-lock.json'));
  if (digestLock(lock) !== readFileSync(join(directory,'package-lock.sha256'),'utf8').trim()) {
    throw new Error('Unreviewed npm lock. Restore the reviewed lock and run scripts/refresh-lock.mjs.');
  }
  return lock;
}

// Keep the original lock until both replacements succeed. Only an exact
// interrupted pair can be rolled back, never a later manual edit.
export function recoverLock(root) {
  const pending = join(root,'.lock-pending.json');
  let record;
  try { record = JSON.parse(readFileSync(pending,'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  if (!Number.isSafeInteger(record.pid) || record.pid <= 0) throw Error('Invalid lock owner');
  try { process.kill(record.pid,0); throw Error('Lock publication in progress'); }
  catch (error) { if (error.code !== 'ESRCH') throw error; }
  const file = join(root,'package-lock.json');
  const current = digestLock(readFileSync(file));
  const approved = readFileSync(join(root,'package-lock.sha256'),'utf8').trim();
  const original = Buffer.from(record.previous,'base64');
  const old = digestLock(original);
  if (approved === old && current === record.next && current !== old) {
    const tmp = mkdtempSync(join(root,'.lock-recover-'));
    try {
      writeFileSync(join(tmp,'original'),original);
      renameSync(join(tmp,'original'),file);
    } finally { rmSync(tmp,{recursive:true,force:true}); }
  } else if (current !== approved || (current !== old && current !== record.next)) {
    throw Error('Unexpected lock state. Manual review required.');
  }
  reviewedLock(root);
  unlinkSync(pending);
}

export function publishLock(root, cwd, previous, candidate) {
  const pending = join(root,'.lock-pending.json');
  const receipt = join(cwd,'receipt');
  writeFileSync(receipt,JSON.stringify({pid:process.pid,previous:previous.toString('base64'),next:digestLock(candidate)}));
  linkSync(receipt,pending);
  if (!reviewedLock(root).equals(previous) ||
      !readFileSync(join(root,'package.json')).equals(readFileSync(join(cwd,'package.json')))) {
    unlinkSync(pending);
    throw Error('Dependency inputs changed during review');
  }
  for (const file of ['package-lock.json','package-lock.sha256']) renameSync(join(cwd,file),join(root,file));
  unlinkSync(pending);
}

// Reviewed installed payload for the offline Linux x64 builder (esbuild 0.25.12).
// npm generates its own hidden lock and one relative command link.
const payload = {
  "@esbuild/linux-x64/README.md": "3b0ebdffe92e5b77c948c4ac0bf4bc4a38803b15405d0425b517705221c27a2f",
  "@esbuild/linux-x64/bin/esbuild": "bab29b2ca7a9e89b67cf720b77b2d743f9f31f5cf0d5bd74ee8c8de30ced7014",
  "@esbuild/linux-x64/package.json": "fdf02f1b53a4651a3eea731e2ad0a9c7d4fd8646430a5935d551e610e8d469fc",
  "esbuild/LICENSE.md": "b40ec5baec7bb34fa5b1c09521fa3cd52d5fad7adafed74932a2010d3612a681",
  "esbuild/README.md": "6d481cd60ec3c679e5e395f547ab4221147f35642894f6b95a8df38fd25c87bd",
  "esbuild/bin/esbuild": "3d1037d9a128440856daec17f4358ebb465b73823858a88a5fe1ce702cc17944",
  "esbuild/install.js": "10f6fa3644d8d23d066ff67b0ae449074e75884503546a9fedb667f1dcb9ade2",
  "esbuild/lib/main.d.ts": "161c8e0690c46021506e32fda85956d785b70f309ae97011fd27374c065cac9b",
  "esbuild/lib/main.js": "0d1241812c443111d39475dfc66836003e9ef8b87e54d990dd67df29d20010e1",
  "esbuild/package.json": "cb7d5b1fe478f8cbaae566a86031b6fdf5f7d444354f35d1cb3cba9adf6d2935"
};
export function verifyBuildCache(directory) {
  const missing = new Set(Object.keys(payload));
  function walk(prefix) {
    const dir = join(directory, prefix);
    if (!lstatSync(dir).isDirectory()) throw Error('Unexpected build cache directory');
    for (const name of readdirSync(dir)) {
      const key = prefix ? prefix+'/'+name : name;
      const file = join(directory,key), stat = lstatSync(file);
      if (stat.isDirectory()) {
        walk(key);
        continue;
      }
      if (key === '.bin/esbuild' && stat.isSymbolicLink() &&
          readlinkSync(file) === '../esbuild/bin/esbuild') continue;
      if (!stat.isFile() || (stat.mode & 0o111) && !key.endsWith('/bin/esbuild'))
        throw Error('Unexpected build cache entry');
      if (key === '.package-lock.json') continue;
      if (!missing.delete(key) || digestLock(readFileSync(file)) !== payload[key])
        throw Error('Unexpected build payload');
    }
  }
  walk('');
  if (missing.size) throw Error('Incomplete build payload');
}
