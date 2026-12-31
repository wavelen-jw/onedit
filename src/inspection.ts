import {OpenWork} from "./open-work.js";
import {analyzeMarkdown,markdownLimits,type MarkdownPlan,type MarkdownRequest} from "./markdown-import.js";
import {AIError,fitsReportBytes} from "./ai-integration/contract.js";
import type {ClipboardInput} from "./clipboard-analysis.js";

export type Inspection =
  | {kind:"clipboard"; input:ClipboardInput}
  | {kind:"markdown"; request:MarkdownRequest; sdk:boolean; report:boolean}
  | {kind:"hwp"|"hwpx"; module:WebAssembly.Module; bytes:Uint8Array; owner:boolean};

function createWorker() {
  return new Worker(new URL("./inspection-worker.js",import.meta.url),{type:"module"});
}

// Warm only the static module graph. An idle worker has never received a
// message, WASM module or bytes. Each claimed worker still serves one job.
let standby: Worker | undefined;
let idle: number | undefined;
let expiry: number | undefined;
function takeStandby() {
  if (idle !== undefined) window.cancelIdleCallback(idle);
  idle=undefined;
  const next=standby;
  standby=undefined;
  if (next) {
    clearTimeout(expiry);
    window.removeEventListener("pagehide",discardStandby);
    document.removeEventListener("visibilitychange",discardStandby);
    next.removeEventListener("error",discardStandby);
  }
  return next;
}
function discardStandby() {
  takeStandby()?.terminate();
}
function prepareStandby() {
  idle=undefined;
  if (standby || document.visibilityState!=="visible") return;
  try {
    standby=createWorker();
    standby.addEventListener("error",discardStandby);
    window.addEventListener("pagehide",discardStandby);
    document.addEventListener("visibilitychange",discardStandby);
    expiry=window.setTimeout(discardStandby,10000);
  } catch {
    // Speculative loading is optional. A real request must still pass inspection.
    discardStandby();
  }
}
function warmNextDocument() {
  if (!standby && idle===undefined && typeof window.requestIdleCallback==="function")
    idle=window.requestIdleCallback(prepareStandby);
}

export async function inspect(input:Inspection,work:OpenWork) {
  work.charge(0);
  const documentJob=input.kind==="hwp" || input.kind==="hwpx";
  const worker=(documentJob && takeStandby()) || createWorker();
  try {
    const result=await work.wait(new Promise<{plan?:MarkdownPlan;html?:string}>((resolve,reject)=>{
      worker.onerror=worker.onmessageerror=()=>reject(Error("문서 검사 작업을 실행할 수 없습니다."));
      worker.onmessage=({data})=>{
        if(data?.ok===true) return resolve({plan:data.plan,html:data.html});
        if(data?.limit) return reject(new AIError("CONTENT_LIMIT_EXCEEDED","Markdown 처리 한도를 넘었습니다."));
        if(input.kind==="markdown" || input.kind==="clipboard") return reject(Error("마크다운 형식과 크기를 확인하세요."));
        const message=data?.cause==="OPEN_RESOURCE_LIMIT"?"압축 해제 크기 또는 그림 처리 한도를 넘었습니다.":
          "문서 구조 또는 형식을 확인할 수 없습니다.";
        reject(Error(message+" 현재 문서는 유지됩니다.",{cause:data?.cause}));
      };
      // Structured cloning keeps original bytes available for repair and download.
      worker.postMessage(input);
    }));
    work.charge(0);
    if (documentJob) warmNextDocument();
    return result;
  } finally { worker.terminate(); }
}

export async function inspectMarkdown(request:MarkdownRequest,sdk=false,report=false,signal?:AbortSignal) {
  if(sdk?!fitsReportBytes(request.source):request.source.length>markdownLimits.characters)
    throw new AIError("CONTENT_LIMIT_EXCEEDED","Markdown 입력 한도를 넘었습니다.");
  if(typeof document==="undefined") return analyzeMarkdown(request,sdk,report);
  const work=new OpenWork(()=>!signal?.aborted,signal,15000);
  const {plan}=await inspect({kind:"markdown",request,sdk,report},work);
  if(!plan)throw Error("마크다운 분석 결과가 없습니다.");
  return plan;
}
