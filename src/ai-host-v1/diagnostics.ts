export type DiagnosticEnd = 'close'|'switch'|'disconnect'|'unsubscribe';
export type DiagnosticReason = DiagnosticEnd|'interval'|'pagehide'|'replaced';
export type Stats = {count:number;p50:number;p95:number;max:number};
export type DiagnosticSummary = {
  mode:'personal'|'shared'; reason:DiagnosticReason; durationMs:number; participantsMax:number;
  load:Stats; render:Stats; queue:Stats; ack:Stats; receiveToFrame:Stats;
  cursorMissingMs:number; reconnects:number; holds:number; conflicts:number; failures:number;
  detail?:{loadSlow:number;renderSlow:number;queueSlow:number;ackSlow:number;receiveSlow:number;disconnects:number};
};
export function diagnosticEnd(x:unknown):x is DiagnosticEnd {
  return x==='close'||x==='switch'||x==='disconnect'||x==='unsubscribe';
}
function counts(x:unknown, names:string[]) {
  return !!x && typeof x==='object' && !Array.isArray(x) && Object.keys(x).length===names.length &&
    names.every(k=>Object.hasOwn(x,k)&&Number.isSafeInteger(Reflect.get(x,k))&&Reflect.get(x,k)>=0);
}
// Reject unknown fields at every depth, even inside detail.
export function isDiagnostic(x:unknown):x is DiagnosticSummary {
  if(!x||typeof x!=='object'||Array.isArray(x))return false;
  const {mode,reason,load,render,queue,ack,receiveToFrame,detail,...rest}=x as DiagnosticSummary;
  return (mode==='personal'||mode==='shared') &&
    (diagnosticEnd(reason)||reason==='interval'||reason==='pagehide'||reason==='replaced') &&
    [load,render,queue,ack,receiveToFrame].every(s=>counts(s,['count','p50','p95','max'])&&s.p50<=s.p95&&s.p95<=s.max) &&
    counts(rest,['durationMs','participantsMax','cursorMissingMs','reconnects','holds','conflicts','failures']) &&
    (detail===undefined||counts(detail,['loadSlow','renderSlow','queueSlow','ackSlow','receiveSlow','disconnects']));
}
