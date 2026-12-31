import {createHash} from 'node:crypto';
import {lstat, readFile, readdir, realpath} from 'node:fs/promises';
import {join} from 'node:path';

export const noticeInputs = [
  'licenses/CORE-MIT.txt', 'licenses/MARKED-MIT.md',
  'licenses/WASM-DEPENDENCY-NOTICES.json',
  'public/fonts/HCR-NOTICE.md', 'public/fonts/OFL.txt',
  'public/fonts/NotoSerifKR-OFL.txt', 'public/fonts/NotoSansSymbols2-OFL.txt',
];
const fixed = [
  ...noticeInputs.filter(file => !file.startsWith('public/')),
  'tsconfig.json', 'package.json', 'package-lock.json', 'package-lock.sha256', 'index.html', 'style.css', 'workspace-ui.css',
  'development-runtime.json', 'scripts/build-inputs.mjs', 'scripts/build-development.mjs',
  'scripts/command-contract.mjs', 'scripts/core-runtime-selection.mjs', 'scripts/bundle-development.mjs', 'scripts/lock-policy.mjs', 'scripts/prepare-build-tools.mjs',
  'scripts/static-asset-policy.mjs', 'scripts/browser-runtime-inventory.mjs', 'scripts/candidate-runtime.mjs',
  'server/report-collector/interfaces.d.ts', 'build-tools/package.json', 'build-tools/package-lock.json', 'build-tools/package-lock.sha256',
];

const digest = bytes => createHash('sha256').update(bytes).digest('hex');

// Keep manifest keys independent of the host path separator. public/core is the
// old installed runtime. Only the four files pinned by development-runtime.json
// are consumed, and their bytes are checked separately in both trees.
export async function collectBuildInputs(checkout) {
  const root = await realpath(checkout);
  const names = new Set();
  const files = [];
  function register(key) {
    const folded = key.normalize('NFC').toLowerCase();
    if (names.has(folded)) throw Error('Ambiguous build input: ' + key);
    names.add(folded);
  }
  async function walk(key) {
    const dir = join(root, key);
    if (!(await lstat(dir)).isDirectory()) throw Error('Expected source directory: ' + key);
    for (const entry of await readdir(dir, {withFileTypes: true})) {
      if (/[\\/:]/.test(entry.name)) throw Error('Nonportable build input: ' + entry.name);
      const child = key + '/' + entry.name;
      register(child);
      if (child === 'public/core') continue;
      if (entry.isDirectory()) await walk(child);
      else if (entry.isFile()) files.push(child);
      else throw Error('Source link or special file refused: ' + child);
    }
  }
  for (const key of fixed) {
    register(key);
    files.push(key);
  }
  await walk('src');
  await walk('public');
  const inputs = {};
  for (const key of files.sort()) {
    const file = join(root, key);
    if (!(await lstat(file)).isFile() || await realpath(file) !== file)
      throw Error('Source link or non-file refused: ' + key);
    inputs[key] = digest(await readFile(file));
  }
  return {inputs, source: digest(JSON.stringify(inputs))};
}

export async function verifyBuildInputs(checkout, build) {
  const current = await collectBuildInputs(checkout);
  for (const key of new Set([...Object.keys(current.inputs), ...Object.keys(build.inputs)])) {
    if (current.inputs[key] !== build.inputs[key]) throw Error('Candidate input differs: ' + key);
  }
  if (current.source !== build.source || digest(JSON.stringify(build.inputs)) !== build.source)
    throw Error('Build input fingerprint differs');
}
