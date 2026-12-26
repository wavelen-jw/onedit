// One lane, no document contents. maxDocs is a hard bound, target is
// optional: use spare capacity only while the worker has measured headroom.
// The ordinary byte budget and the absolute idle timeout are independent.
export function residency({target,limit,maxBytes}){
  let spare=false;
  // A newly loaded miss gets one trial slot under pressure. A hit from
  // editing promotes it; opening or inspecting the room does not. This
  // prevents a stream of one-off misses rotating out the entire hot set.
  let trial,misses=0;
  return {
    ceiling(weight,wasm,heap){
      if(target===limit)return limit;
      // This intentionally double-counts some retained bytes. Keep room for
      // the next checked open and scratch handles. Use hysteresis to avoid
      // cycling on V8's allocation/collection boundary.
      const used=weight+wasm+heap;
      if(used>=maxBytes*0.75)spare=false;
      else if(used<=maxBytes*0.5)spare=true;
      return spare?limit:target;
    },
    victim(documents){
      // Bound protection if the working set has moved to other rooms.
      // Periodically age out one old resident even on an all-miss scan.
      if(documents.has(trial)&&++misses<limit)return trial;
      misses=0;
      return documents.keys().next().value;
    },
    loaded(id,underPressure){if(underPressure)trial=id},
    forget(id){if(id===trial)trial=undefined},
    reused(id){if(id===trial){trial=undefined;misses=0}},
  };
}
