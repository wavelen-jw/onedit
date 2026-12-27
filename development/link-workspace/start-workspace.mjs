#!/usr/bin/env node
import {fileURLToPath} from 'node:url';
import {dirname,join,basename} from 'node:path';
import {mkdirSync,mkdtempSync,readFileSync,existsSync,lstatSync} from 'node:fs';
import {fileDigest} from './workspace-integrity.mjs';
import assert from 'node:assert/strict';
process.chdir(dirname(fileURLToPath(import.meta.url)));
process.umask(0o077);
const [action='--new',name,...other]=process.argv.slice(2);
if(other.length||!(action==='--new'&&!name||action==='--resume'&&/^work-[a-zA-Z0-9]{6}$/.test(name||''))){
 console.error('node start-workspace.mjs --new  또는  node start-workspace.mjs --resume work-XXXXXX');process.exit(2)
}
assert(Number(process.versions.node.split('.')[0])>=22,'Node.js 22.23.1 이상이 필요합니다.');
if(existsSync('SHA256SUMS')){
 const scratch=Buffer.allocUnsafe(64*1024);
 for(const rec of readFileSync('SHA256SUMS','utf8').trim().split(/\r?\n/)){
   const [sum,file]=rec.split('  ');assert.match(sum,/^[a-f0-9]{64}$/);
   assert(file&&!file.includes('..')&&!file.startsWith('/')&&!file.includes('\\')&&lstatSync(file).isFile());
   assert.equal(fileDigest(file,scratch),sum,'파일을 확인하세요. '+file);
 }
}
const {pin}=await import('./workspace-assets.mjs');
const {startWorkspace}=await import('./workspace-server.mjs');
const parent='local-runs';
mkdirSync(parent,{mode:0o700,recursive:true});
assert(lstatSync(parent).isDirectory());
const resume=action==='--resume';
const root=resume?join(parent,name):mkdtempSync(join(parent,'work-'));
if(resume)assert(lstatSync(root).isDirectory(),'같은 실행본과 작업 폴더를 사용해 주세요.');
const port=Number(process.env.ONEDIT_LOCAL_PORT||(resume?JSON.parse(readFileSync(join(root,'private.json'),'utf8')).port:0));
const hours=Number(process.env.ONEDIT_LINK_HOURS||24);
assert(Number.isSafeInteger(port)&&port>=0&&port<65536);
assert(Number.isFinite(hours)&&hours>0&&Number.isSafeInteger(hours*3600000));
const publicOrigin=process.env.ONEDIT_PUBLIC_ORIGIN||'';
const {ONEDIT_TLS_CERT_FILE:cert,ONEDIT_TLS_KEY_FILE:key,ONEDIT_BIND_IP:listenHost}=process.env;
assert(!!cert===!!key&&(!cert||publicOrigin),'HTTPS requires origin, certificate and key');
const tls=cert?{cert:readFileSync(cert),key:readFileSync(key)}:undefined;
const workers=process.env.ONEDIT_WORKERS?Number(process.env.ONEDIT_WORKERS):undefined;
const maxDocs=Number(process.env.ONEDIT_RESIDENT_DOCS||512);
const cacheMiB=process.env.ONEDIT_WORKER_CACHE_MIB?Number(process.env.ONEDIT_WORKER_CACHE_MIB):undefined;
const roomLimit=process.env.ONEDIT_ROOM_LIMIT?Number(process.env.ONEDIT_ROOM_LIMIT):undefined;
const service=await startWorkspace(root,{resume,port,ttlMs:hours*3600000,publicOrigin,tls,listenHost,
  workers,maxDocs,residentTarget:Number(process.env.ONEDIT_RESIDENT_TARGET||maxDocs),cacheMiB,roomLimit,reserveMiB:Number(process.env.ONEDIT_RESERVE_MIB||64),
  warmIdleMs:Number(process.env.ONEDIT_WARM_IDLE_MS||0),warmReserveMiB:Number(process.env.ONEDIT_WARM_RESERVE_MIB||256),
  warmRssMiB:Number(process.env.ONEDIT_WARM_RSS_MIB||768),pruneArchived:process.env.ONEDIT_PRUNE_ARCHIVED==='1'});
console.log('온편집 공동편집 개발본   '+pin.app.slice(0,12));
console.log('저장 폴더  '+root);
console.log('다시 열기  node start-workspace.mjs --resume '+basename(root));
if(process.env.ONEDIT_HIDE_OWNER_URL!=='1') console.log('소유자 전용 주소  '+service.launcher);
if(process.env.ONEDIT_HIDE_OWNER_URL!=='1') console.log('위 주소는 본인만 사용하세요. 다른 사람에게는 편집기에서 복사한 문서별 공유 링크만 보내세요.');
console.log('서버의 작업 폴더에는 원본 사본과 변경 이력이 포함됩니다. 종료해도 폴더는 남습니다.');
console.log(tls?'전용 HTTPS에서 실행하고 있습니다. 인증서와 워크스페이스는 소유자만 관리하세요.':publicOrigin?'신뢰할 수 있는 전용 HTTPS 프록시에서만 연결하세요.':'이 컴퓨터에서만 연결됩니다. Chrome 프로필을 나누어 참여할 수 있습니다.');
console.log('편집기에서 Ctrl+S로 HWPX를 저장합니다. 서버를 멈추려면 Ctrl+C를 누르세요.');
let shutdown=false;
async function stop(){
 if(shutdown)return;shutdown=true;
 await service.close();
 console.log('연결을 종료했습니다. 마지막으로 반영된 변경까지 작업 폴더에 보관했습니다.');
}
process.on('SIGINT',stop);process.on('SIGTERM',stop);

