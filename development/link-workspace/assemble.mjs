// Offline assembly from an existing Onedit development build. No server state or input documents.
import {readFileSync,writeFileSync,mkdirSync,copyFileSync,cpSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,'../..');
const dest=process.argv[3]&&resolve(process.argv[3]);
assert(dest&&process.argv[2],'node development/link-workspace/assemble.mjs <built-runtime-folder> <new-destination>');
const input=resolve(process.argv[2]), manifest=JSON.parse(readFileSync(join(input,'asset-manifest.json')));
const hash=b=>createHash('sha256').update(b).digest('hex');
const selected=JSON.parse(readFileSync(join(root,'development-runtime.json'))).files;
const provenance=JSON.parse(readFileSync(join(root,'PUBLIC_CORE_BINARY_MANIFEST.json')));
assert.deepEqual(selected,provenance.files);
assert(readFileSync(join(here,'workspace-integrity.mjs'),'utf8').includes(`const wasmSha='${selected['rhwp_bg.wasm']}'`));
assert(Object.values(manifest.files).includes(selected['rhwp_bg.wasm']));
for(const [name,sum] of Object.entries(selected))assert.equal(hash(readFileSync(join(root,'development/core',name))),sum);
for(const f of ['live-flow','live-history','live-model','live-bridge','live-frames']){
 assert.equal(readFileSync(join(input,'src',f+'.js')).length>0,true);
}
const inventory=JSON.parse(readFileSync(join(input,'runtime-files.json')));
for(const [path,digest] of Object.entries(inventory)){
 assert(/^(?:index\.html|asset-manifest\.json|(?:assets|public)\/[\w.\/ -]+)$/.test(path)&&!path.includes('..'));
 assert.equal(hash(readFileSync(join(input,path))),digest,path);
}
process.umask(0o077);
mkdirSync(dest,{mode:0o700});
for(const name of ['room.mjs','room-poll.mjs','room-poll-test.mjs','room-host.mjs','room-approval.mjs','room-resume.mjs','room-engine.mjs','room-edit-source.mjs','room-delivery.mjs','workspace-pool.mjs','workspace-commits.mjs','workspace-writer.mjs','workspace-ledger.mjs','workspace-status.mjs','room-access.mjs','room-history.mjs','room-recovery.mjs','source.mjs','workspace-room.mjs','workspace-residency.mjs','workspace-server.mjs','workspace-routes.mjs','workspace-routes-test.mjs','drafts-test.mjs','replay-test.mjs','workspace-retention.mjs','transfer.mjs','workspace-assets.mjs','workspace-releases.mjs','workspace-integrity.mjs','start-workspace.mjs','start-workspace-linux.sh','editor-test.mjs','travel-test.mjs','transaction-test.mjs','command-coverage.mjs','command-parity-test.mjs','parity-test.mjs','model-test.mjs','history-test.mjs','recovery-test.mjs','gateway-test.mjs','runtime-test.mjs','resource-test.mjs','pool-test.mjs','pool-fixture.mjs','README.md'])copyFileSync(join(here,name),join(dest,name));
mkdirSync(join(dest,'qa'));
copyFileSync(join(root,'requirements.txt'),join(dest,'qa','requirements.txt'));
copyFileSync(join(here,'qa','table-fixtures.py'),join(dest,'qa','table-fixtures.py'));
for(const name of ['fixture','session-browser','boundary-browser','fit-fixture','style-fixture','ui-lab','commands-browser','compare-browser','identity-browser','paragraph-browser','selection-browser','concurrent-browser','clipboard-browser','soft-browser','asset-browser','grip-browser','pastepeer-browser'])copyFileSync(join(here,'qa',name+'.mjs'),join(dest,name+'.mjs'));
for(const name of ['meter','scale','crash-test','fault','release-browser'])copyFileSync(join(here,'qa',name+'.mjs'),join(dest,'qa',name+'.mjs'));
for(const name of ['development/core','node_modules/playwright-core'])cpSync(join(root,name),join(dest,'app',name),{recursive:true,dereference:true});
for(const name of ['public','assets','index.html','asset-manifest.json','runtime-files.json','src','development/core/rhwp.js'])cpSync(join(input,name),join(dest,'runtime',name),{recursive:true});
writeFileSync(join(dest,'package.json'),'{"type":"module","private":true}\n');
writeFileSync(join(dest,'runtime.path'),'runtime\n');
