import type { DiagnosticReason, DiagnosticSummary } from './ai-host-v1/diagnostics.js';

// Counts, not samples. Millisecond bins through 60s; keep the actual maximum.
class Histogram {
  private bins=new Map<number,number>();
  private count=0;
  private max=0;
  slow=0;
  add(ms:number){
    if(!Number.isFinite(ms)||ms<0)return;
    const rounded=Math.round(ms),bin=Math.min(60000,rounded);
    this.bins.set(bin,(this.bins.get(bin)??0)+1);
    this.count++;this.max=Math.max(this.max,rounded);
    if(ms>2000)this.slow++;
  }
  stats(){
    const sorted=[...this.bins.keys()].sort((a,b)=>a-b);
    const rank=(p:number)=>{
      let left=Math.ceil(this.count*p/100);
      for(const k of sorted)if((left-=this.bins.get(k)!)<=0)return k;
      return 0;
    };
    return {count:this.count,p50:rank(50),p95:rank(95),max:this.max};
  }
}
function windowStats(){
  return {load:new Histogram(),render:new Histogram(),queue:new Histogram(),ack:new Histogram(),
    receiveToFrame:new Histogram(),reconnects:0,holds:0,conflicts:0,failures:0,disconnects:0};
}
export class EditorDiagnostics {
  metrics=windowStats();
  private start=performance.now();
  private missing=0;
  private gap?:number;
  private current=1;
  private peak=1;
  private sent?:number;
  private arrival?:number;
  private frame?:number;
  private paintStart?:number;
  // Weak references to outstanding operations only. Never copy their fields.
  private queued=new WeakMap<object,number>();
  private timer:number;
  constructor(private mode:DiagnosticSummary['mode'],private emit:(value:DiagnosticSummary)=>void){
    this.timer=window.setInterval(()=>this.flush('interval'),30000);
  }
  participants(n:number){this.current=n;this.peak=Math.max(this.peak,n)}
  cursor(missing:boolean){
    if(missing)this.gap??=performance.now();
    else if(this.gap!==undefined){this.missing+=performance.now()-this.gap;this.gap=undefined}
  }
  merge(previous:object,next:object){
    const at=this.queued.get(previous);
    if(at!==undefined)this.queued.set(next,at);
    this.queued.delete(previous);
  }
  enqueue(op:object){if(!this.queued.has(op))this.queued.set(op,performance.now())}
  send(op:object){
    const at=this.queued.get(op);
    this.sent=performance.now();
    if(at!==undefined)this.metrics.queue.add(this.sent-at);
    this.queued.delete(op);
  }
  ack(){if(this.sent!==undefined)this.metrics.ack.add(performance.now()-this.sent);this.sent=undefined}
  offline(){this.metrics.disconnects++;this.sent=this.arrival=undefined;this.cursor(false);this.participants(0)}
  received(){if(!document.hidden)this.arrival??=performance.now()}
  painted(){
    const arrival=this.arrival;this.arrival=undefined;
    if(arrival===undefined||document.hidden||this.frame!==undefined)return;
    this.paintStart=arrival;
    this.frame=requestAnimationFrame(()=>{
      this.frame=undefined;
      if(!document.hidden&&this.paintStart!==undefined)this.metrics.receiveToFrame.add(performance.now()-this.paintStart);
      this.paintStart=undefined;
    });
  }
  hidden(){
    this.cursor(false);this.arrival=this.paintStart=undefined;
    if(this.frame!==undefined)cancelAnimationFrame(this.frame);
    this.frame=undefined;
  }
  flush(reason:DiagnosticReason){
    const at=performance.now(),m=this.metrics;
    if(this.gap!==undefined){this.missing+=at-this.gap;this.gap=at}
    const detail={loadSlow:m.load.slow,renderSlow:m.render.slow,queueSlow:m.queue.slow,
      ackSlow:m.ack.slow,receiveSlow:m.receiveToFrame.slow,disconnects:m.disconnects};
    const result:DiagnosticSummary={mode:this.mode,reason,durationMs:Math.round(at-this.start),
      participantsMax:this.peak,load:m.load.stats(),render:m.render.stats(),queue:m.queue.stats(),
      ack:m.ack.stats(),receiveToFrame:m.receiveToFrame.stats(),cursorMissingMs:Math.round(this.missing),
      reconnects:m.reconnects,holds:m.holds,conflicts:m.conflicts,failures:m.failures,
      ...(m.failures||m.conflicts||m.holds||Object.values(detail).some(Boolean)?{detail}:{})};
    this.start=at;this.missing=0;this.peak=this.current;this.metrics=windowStats();
    try{this.emit(result)}catch{/* A closing host cannot block editing. */}
  }
  close(reason:DiagnosticReason){clearInterval(this.timer);this.hidden();this.flush(reason)}
}
// One authenticated host channel per editor iframe.
export let diagnostics:EditorDiagnostics|undefined;
export function attachDiagnostics(d:EditorDiagnostics|undefined){
  diagnostics=d;
  if(d)document.addEventListener('visibilitychange',visibility);
  else document.removeEventListener('visibilitychange',visibility);
}
function visibility(){if(document.hidden)diagnostics?.hidden()}
