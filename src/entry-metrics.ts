import {validOrigin} from './host-origins.js';
import {hostRoom} from './live-host.js';
import {initialCoreTiming} from './core-module-loading.js';

const round = (ms?:number) => ms === undefined ? null : Math.round(ms / 5) * 5;
let reported = false;

// Optional, one-way diagnostic. No session binding, document data, resource
// names or arbitrary error strings cross the frame boundary.
export function reportFrameEntry(phase:'ready'|'failed') {
  if (!hostRoom || reported) return;
  reported = true;
  try {
    const tags = (name:string) => document.head.querySelectorAll<HTMLMetaElement>('meta[name="'+name+'"]');
    const optIn = tags('onedit-entry-metrics');
    const origins = tags('onedit-host-origins');
    if (optIn.length !== 1 || optIn[0].content !== 'timing-v1' || origins.length !== 1) return;
    const target = origins[0].content.trim();
    if (!validOrigin(target)) return;
    const {engine, started, verified, compiled} = initialCoreTiming();
    window.parent.postMessage({
      type: 'onedit-entry-metrics-v1', phase, engine,
      coreStartMs: round(started), verifiedMs: round(verified),
      compileMs: round(compiled), elapsedMs: round(performance.now()),
    }, target);
  } catch { /* Diagnostics cannot prevent startup or recovery. */ }
}
