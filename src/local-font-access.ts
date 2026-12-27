import { normalizeFontName } from './font-name.js';
// Local Font Access is opt-in. Cached names are suggestions, never proof of a
// loaded face. Bytes remain in this tab and never enter document/font storage.
import {yieldToBrowser} from './responsive-work.js';
import {readLocalFontNames} from './local-font-names.js';
import {offeredFontFamily} from './font-offerings.js';
export type LocalFace = {family:string;fullName:string;postscriptName:string;style:string;blob?:()=>Promise<Blob>};
type FaceIdentity=Omit<LocalFace,'blob'>&{aliases:string[];koreanFamily?:string};
type Snapshot={version:1;detectedAt:string;names:string[];faces?:FaceIdentity[]};
const key='rhwp-edit-local-fonts-v1',cacheLimit=10000;
let controller:AbortController|undefined;
let installed=new Map<string,LocalFace[]>(),savedIndex:Map<string,FaceIdentity[]>|undefined;
const collator=new Intl.Collator('ko');
const sortNames=(items:Iterable<string>)=>[...items].filter(offeredFontFamily).sort(collator.compare);
let snapshot:Snapshot|undefined,message='',job:Promise<void>|undefined;
let bytes=new WeakMap<LocalFace,Promise<Uint8Array<ArrayBuffer>>>();
let aliases=new WeakMap<LocalFace,readonly string[]>();
// Trust a name-table result only for suggestions in this tab. Never persist
// the marker or the bytes. A new FontData must still pass localFaceBytes.
const inspectedNames=new WeakSet<FaceIdentity>();
let scanRevision=0;
export const validFontName=(n:unknown):n is string=>typeof n==='string'&&!!n.trim()&&n.length<=200&&!/[\x00-\x1f\x7f,'"\\;{}]/.test(n);
const normalize = normalizeFontName;
const changed=()=>document.dispatchEvent(new CustomEvent('rhwp:local-fonts-updated'));
const statusChanged=()=>document.dispatchEvent(new CustomEvent('rhwp:local-font-scan'));
function save(){
  try{
    if(!snapshot){localStorage.removeItem(key);return;}
    const {names,faces=[]}=snapshot;
    const limited=names.length>cacheLimit||faces.length>cacheLimit;
    localStorage.setItem(key,JSON.stringify(limited?
      {...snapshot,names:names.slice(0,cacheLimit),faces:faces.slice(0,cacheLimit)}:snapshot));
    if(limited)message+=' 일부 이름은 이 탭에서만 유지됩니다.';
  }catch{
    try{localStorage.removeItem(key)}catch{/* optional */}
    message+=' 감지 결과를 저장하지 못했지만 이 탭에서는 사용할 수 있습니다.';
  }
}
function validFace(face:LocalFace){return face&&[face.family,face.fullName,face.postscriptName].every(validFontName)&&typeof face.style==='string'&&face.style.length<=200;}
try{
  const value=JSON.parse(localStorage.getItem(key)??'null');
  if(value?.version===1&&typeof value.detectedAt==='string'&&Array.isArray(value.names)&&value.names.length<=cacheLimit&&value.names.every(validFontName)){
    const known=Array.isArray(value.faces)?value.faces.slice(0,cacheLimit).filter((f:FaceIdentity)=>validFace(f)&&
      Array.isArray(f.aliases)&&f.aliases.length<=64&&f.aliases.every(validFontName)&&
      (f.koreanFamily===undefined||validFontName(f.koreanFamily)&&f.aliases.includes(f.koreanFamily))):[];
    snapshot={version:1,detectedAt:value.detectedAt,names:sortNames(new Set<string>(value.names.map(normalize))),faces:known};
  }
}catch{/* Storage is optional. */}
export function localFontNames(){return snapshot?.names.slice()??[];}
export function localFontState(){return{busy:!!job,supported:typeof query()==='function',count:snapshot?.names.length??0,detectedAt:snapshot?.detectedAt,message:message||(snapshot?'이전 감지 목록입니다. 실제 사용 시 설치 글꼴을 다시 확인합니다.':'저장된 감지 결과가 없습니다.')};}
function query(){return(globalThis as typeof globalThis&{queryLocalFonts?:(options?:{postscriptNames:string[]})=>Promise<LocalFace[]>}).queryLocalFonts;}
const nameKey=(n:string)=>normalize(n).toLowerCase();
function indexFace<T extends LocalFace>(index:Map<string,T[]>,face:T,extra:readonly string[]){
  for(const k of new Set([face.family,face.fullName,face.postscriptName,...extra].map(nameKey))){
    const group=index.get(k);
    if(group)group.push(face);else index.set(k,[face]);
  }
}
function savedFace(family:string,weight:string){
  if(!savedIndex){
    savedIndex=new Map();
    for(const f of snapshot?.faces??[])indexFace(savedIndex,f,f.aliases);
  }
  return namedFace(savedIndex.get(nameKey(family))??[],family,weight,false,f=>f.aliases);
}
// Native permission prompts and FontData reads have no cancellation argument.
// Stop awaiting them and publish only a complete scan from the current job.
function interruptible<T>(pending:Promise<T>,signal:AbortSignal){
  return new Promise<T>((resolve,reject)=>{
    const abort=()=>reject(signal.reason);
    if(signal.aborted)abort();else signal.addEventListener('abort',abort,{once:true});
    pending.then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));
  });
}
let indexedSnapshot: Snapshot | undefined;
let aliasFamilies=new Map<string,string|null>();
/** Full/PostScript names stay searchable, while cycling advances by family. */
export function localFontFamily(name:string):string {
  if (indexedSnapshot!==snapshot) {
    const known=snapshot?.faces??[], localized=new Map<string,string|null>();
    for(const face of known)if(face.koreanFamily){
      const key=nameKey(face.family),prior=localized.get(key);
      localized.set(key,prior===undefined||prior===face.koreanFamily ? face.koreanFamily : null);
    }
    aliasFamilies=new Map();
    for(const face of known){
      const family=localized.get(nameKey(face.family))??face.family;
      for(const alias of [face.family,face.fullName,face.postscriptName,...face.aliases]){
        const key=nameKey(alias),prior=aliasFamilies.get(key);
        aliasFamilies.set(key,prior===undefined||prior===family?family:null);
      }
    }
    indexedSnapshot=snapshot;
  }
  return aliasFamilies.get(nameKey(name))??name;
}
const styleMatches=(f:LocalFace,weight:string,italic:boolean)=>/bold|굵게|demi|semi/i.test(f.style)===(weight==='700')&&/italic|oblique|기울임/i.test(f.style)===italic;
function namedFace<T extends LocalFace>(candidates:readonly T[],family:string,weight:string,italic=false,extra:(f:T)=>readonly string[]){
  const name=nameKey(family);
  const matching=candidates.filter(f=>styleMatches(f,weight,italic));
  const exact=candidates.filter(f=>[f.fullName,f.postscriptName].some(n=>nameKey(n)===name)&&
    (styleMatches(f,weight,italic)||(weight==='400'&&!italic&&nameKey(f.family)!==name&&styleMatches(f,'700',false))));
  if(exact.length===1)return exact[0];
  if(exact.length>1)return;
  const named=matching.filter(f=>[f.family,...extra(f)].some(n=>nameKey(n)===name));
  if(named.length===1)return named[0];
  const regular=named.filter(f=>/^(regular|normal|book|보통|표준)$/i.test(f.style));
  if(regular.length===1)return regular[0];
}
export function localFaceFor(family:string,weight:string,italic=false){
  return namedFace(installed.get(nameKey(family))??[],family,weight,italic,f=>aliases.get(f)??[]);
}
export function knownLocalNames(family:string,weight:string){
  const face=savedFace(family,weight);
  return face?[face.fullName,face.postscriptName]:[];
}
export async function restoreLocalFaces(families:readonly string[]){
  const fn=query(), saved=snapshot?.faces??[];
  if(!fn||!saved.length||job)return;
  const current=scanRevision, required=new Map<string,FaceIdentity>();
  for(const family of families)for(const weight of ['400','700']){
    if(localFaceFor(family,weight))continue;
    const face=savedFace(family,weight);
    if(face)required.set(face.postscriptName,face);
  }
  if(!required.size)return;
  try{
    const signal=AbortSignal.timeout(3000);
    if((await interruptible(navigator.permissions.query({name:'local-fonts' as PermissionName}),signal)).state!=='granted'||scanRevision!==current||job)return;
    const restored=await interruptible(fn.call(globalThis,{postscriptNames:[...required.keys()]}),signal);
    if(scanRevision!==current||job)return;
    for(const face of restored){
      const previous=required.get(face.postscriptName);
      if(!previous||!validFace(face)||nameKey(face.family)!==nameKey(previous.family)||nameKey(face.style)!==nameKey(previous.style)||installed.get(nameKey(face.postscriptName))?.some(f=>f.postscriptName===face.postscriptName))continue;
      indexFace(installed,face,previous.aliases);aliases.set(face,previous.aliases);
    }
  }catch{/* Opening can still resolve installed names and service assets. */}
}
/** The browser's FontData blob must identify the very face being registered. */
export function localFaceBytes(face:LocalFace){
  let pending=bytes.get(face);if(!pending){pending=(async()=>{
    if(!face.blob)throw Error('설치 글꼴 바이트를 읽을 수 없습니다.');
    const signal=AbortSignal.timeout(5000);
    const blob=await interruptible(face.blob(),signal);if(blob.size<12||blob.size>32*1024*1024)throw Error('설치 글꼴 파일 크기를 확인할 수 없습니다.');
    const data=new Uint8Array(await interruptible(blob.arrayBuffer(),signal)),view=new DataView(data.buffer),tag=(at:number)=>String.fromCharCode(...data.subarray(at,at+4));
    // A collection needs an independently identified face index. Do not guess 0.
    if(tag(0)==='ttcf')throw Error('글꼴 모음의 정확한 face 주소를 확인하지 못했습니다.');
    if(view.getUint32(0)!==0x00010000&&tag(0)!=='OTTO'&&tag(0)!=='true')throw Error('지원되는 SFNT 글꼴이 아닙니다.');
    const count=view.getUint16(4);if(12+count*16>data.length)throw Error('불완전한 글꼴 디렉터리입니다.');
    const found=new Set<string>();
    for(let i=0;i<count;i++){const at=12+i*16,offset=view.getUint32(at+8),length=view.getUint32(at+12);if(offset+length>data.length)throw Error('불완전한 글꼴 테이블입니다.');if(tag(at)!=='name')continue;
      if(length<6)throw Error('글꼴 이름 테이블이 불완전합니다.');const n=view.getUint16(offset+2),start=offset+view.getUint16(offset+4);if(offset+6+n*12>offset+length)throw Error('글꼴 이름 레코드가 불완전합니다.');
      for(let j=0;j<n;j++){const r=offset+6+j*12,platform=view.getUint16(r),id=view.getUint16(r+6),len=view.getUint16(r+8),from=start+view.getUint16(r+10);if(![1,4,6,16].includes(id)||from+len>offset+length)continue;let value='';
        if(platform===0||platform===3){if(len%2)continue;for(let k=0;k<len;k+=2)value+=String.fromCharCode(view.getUint16(from+k));}
        else if(platform===1&&data.subarray(from,from+len).every(b=>b<128))value=String.fromCharCode(...data.subarray(from,from+len));
        if(validFontName(value))found.add(normalize(value).toLocaleLowerCase('en-US'));
      }
    }
    if(!found.has(normalize(face.postscriptName).toLocaleLowerCase('en-US')))throw Error('설치 이름과 실제 글꼴 파일이 일치하지 않습니다.');
    return data;
  })().catch(error=>{bytes.delete(face);throw error;});bytes.set(face,pending);}return pending;
}
const scanTimeoutMs=15000;
export function cancelLocalFontScan(){
  controller?.abort();
}

async function facesToInspect(next:readonly LocalFace[],wanted:ReadonlySet<string>,signal:AbortSignal){
  // For discovery only, match PostScript forms without separators. Never
  // register a name on this heuristic. The name table must validate the face.
  const inspectKey=(name:string)=>nameKey(name).replace(/[ _-]/g,'');
  const inspectNames=new Set([...wanted].map(inspectKey));
  // Plan by metadata before opening files. A family can include hundreds
  // of styles. Resolve the same identities we can use for display, including
  // an explicitly named variant. A compact key only discovers candidate
  // spellings, never authorizes a face or resolves an ambiguous family.
  let deadline=performance.now()+10;
  const matches=new Map<string,LocalFace[]>(),inspect=new Set<LocalFace>();
  const prior=new Set<string>();
  for(const family of wanted)for(const weight of ['400','700']){
    const f=savedFace(family,weight);
    if(f)prior.add(f.postscriptName);
  }
  for(const face of next){
    if(performance.now()>=deadline){await yieldToBrowser();deadline=performance.now()+10}
    signal.throwIfAborted();
    if(!validFace(face))continue;
    if(prior.has(face.postscriptName))inspect.add(face);
    for(const name of new Set([face.family,face.fullName,face.postscriptName].map(nameKey))){
      if(!inspectNames.has(inspectKey(name)))continue;
      const group=matches.get(name);
      if(group)group.push(face);else matches.set(name,[face]);
    }
  }
  for(const [name,group] of matches){
    if(performance.now()>=deadline){await yieldToBrowser();deadline=performance.now()+10}
    signal.throwIfAborted();
    for(const weight of ['400','700'])for(const italic of [false,true]){
      const face=namedFace(group,name,weight,italic,()=>[]);
      if(face)inspect.add(face);
    }
  }
  return inspect;
}

async function scan(candidates:readonly string[],requested:readonly string[],signal:AbortSignal){
  const fn=query();
  const next=fn?await interruptible(fn.call(globalThis),signal):[];
  // Chrome can return [] for a denied permission. Keep an existing list, and
  // do not represent a name-only CSS probe as a granted file permission.
  if(fn&&!next.length&&snapshot)throw new DOMException('','NotAllowedError');
  const wanted=new Set(requested.filter(validFontName).map(nameKey));
  const inspect=await facesToInspect(next,wanted,signal);
  let deadline=performance.now()+10;
  const previous=new Map(snapshot?.faces?.map(f=>[f.postscriptName,f]));
  const detected=new Set<string>(),index=new Map<string,LocalFace[]>();
  const localized=new WeakMap<LocalFace,readonly string[]>(),identities:FaceIdentity[]=[];
  for(const face of next){
    if(performance.now()>=deadline){await yieldToBrowser();deadline=performance.now()+10}
    signal.throwIfAborted();
    if(!validFace(face))continue;
    const {family,fullName,postscriptName,style}=face;
    const metadata=[family,fullName,postscriptName];
    // A slice of a FontData blob can still materialize the entire font in
    // Chrome. Only open a name table for a face relevant to this document.
    const relevant=inspect.has(face);
    const saved=previous.get(postscriptName);
    const same=saved&&saved.family===family&&saved.style===style&&saved.fullName===fullName;
    const reuse=same&&inspectedNames.has(saved);
    const extra=relevant&&!reuse
      ?await interruptible(readLocalFontNames(face,validFontName,signal),signal)
      :same?saved:undefined;
    const koreanFamily=extra?.koreanFamily;
    const names=[...new Set([...(koreanFamily?[koreanFamily]:[]),...(extra?.aliases??[])])].slice(0,64);
    for(const n of [...metadata,...names])detected.add(normalize(n));
    localized.set(face,names);
    indexFace(index,face,names);
    const identity={family,fullName,postscriptName,style,aliases:names,koreanFamily};
    if(reuse||(relevant&&extra?.aliases.length))inspectedNames.add(identity);
    identities.push(identity);
  }
  let probed=0;
  const listed=new Set([...detected].map(nameKey));
  for(const name of new Set(candidates.filter(validFontName).map(normalize))){
    signal.throwIfAborted();
    if(listed.has(nameKey(name)))continue;
    try{
      const probe=new FontFace('rhwp-local-name-probe',`local(${JSON.stringify(name)})`);
      await interruptible(probe.load(),signal);
      detected.add(name);listed.add(nameKey(name));probed++;
    }catch{signal.throwIfAborted();}
  }
  return {index,localized,identities,probed,detected:sortNames(detected),nameOnly:!next.length};
}

/** Must be called directly from the explicit button, before any await. */
export function redetectLocalFonts(candidates:readonly string[]=[],requested:readonly string[]=candidates){
  if(job)return job;
  scanRevision++;
  const active=controller=new AbortController();
  const timer=setTimeout(()=>active.abort(new DOMException('','TimeoutError')),scanTimeoutMs);
  job=scan(candidates,requested,active.signal).then(result=>{
    active.signal.throwIfAborted();
    installed=result.index;aliases=result.localized;
    bytes=new WeakMap();savedIndex=undefined;
    snapshot={version:1,detectedAt:new Date().toISOString(),names:result.detected,faces:result.identities};
    message=result.nameOnly
      ? '설치 목록에 접근하지 못했습니다. 이름으로만 확인한 글꼴 '+result.probed+'개입니다. 브라우저 권한을 확인한 뒤 다시 시도하세요.'
      : result.detected.length+'개 설치 글꼴 이름을 감지했습니다. 문서에 필요한 글꼴만 불러옵니다.'+
        (result.probed?' 이름으로만 확인한 글꼴 '+result.probed+'개가 포함돼 있습니다.':'');
    save();changed();
  }).catch(error=>{
    const reason=active.signal.aborted?active.signal.reason:error;
    message=(reason?.name==='TimeoutError'?'글꼴 확인 시간이 초과되었습니다. 권한을 확인한 뒤 다시 시도하세요.':
      reason?.name==='AbortError'?'글꼴 확인을 취소했습니다. 다시 시도할 수 있습니다.':
      ['NotAllowedError','SecurityError'].includes(reason?.name)?'글꼴 접근이 허용되지 않았습니다. 브라우저 권한을 확인한 뒤 다시 감지하세요.':
      '로컬 글꼴을 감지하지 못했습니다. 다시 시도할 수 있습니다.')+' 기존 목록과 문서는 유지했습니다.';
  }).finally(()=>{
    clearTimeout(timer);controller=undefined;job=undefined;statusChanged();
  });
  statusChanged();
  return job;
}

export function clearLocalFontNames(){
  if(job)return;
  scanRevision++;installed.clear();savedIndex=undefined;aliases=new WeakMap();
  bytes=new WeakMap();snapshot=undefined;
  message='감지 목록을 초기화했습니다. 현재 문서와 이미 사용 중인 글꼴은 유지합니다.';
  save();changed();statusChanged();
}
