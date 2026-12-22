// Map the replacement to the original graphemes, once for both native preview
// and shared replay. A client never supplies a style or a native run number.
const segments=new Intl.Segmenter('und',{granularity:'grapheme'});
export function styleSources(source:string,replacement:string):number[]{
  if(source===replacement)return Array.from(source,(_,i)=>i);
  const a=Array.from(segments.segment(source),g=>g.segment);
  const b=Array.from(segments.segment(replacement),g=>g.segment);
  if(!a.length||a.length>4000||b.length>4000)throw Error('INVALID_RANGE');
  const offsets:number[]=[];
  let n=0;
  for(const s of a){offsets.push(n);n+=[...s].length}
  // Preserve matching islands, even when the surrounding words change
  // length. One byte per pair, at most 16 MB for a wholly mixed selection.
  const at:number[]=[],width=b.length;
  const steps=new Uint8Array(a.length*width),row=new Uint16Array(width+1);
  for(let i=a.length-1;i>=0;i--){
    let diagonal=0;
    for(let j=width-1;j>=0;j--){
      const down=row[j],right=row[j+1];
      if(a[i]===b[j]){row[j]=diagonal+1;steps[i*width+j]=1}
      else if(right>down){row[j]=right;steps[i*width+j]=2}
      diagonal=down;
    }
  }
  let left=0,start=0;
  const gap=(i:number,j:number)=>{
    // Replacement graphemes follow the relative source runs between anchors.
    // Pure insertions inherit the preceding run, or the first at the start.
    for(let k=start;k<j;k++)
      at[k]=i===left?Math.max(0,left-1):left+Math.floor((k-start)*(i-left)/(j-start));
  };
  for(let i=0,j=0;i<a.length&&j<width;){
    const step=steps[i*width+j];
    if(step===1){gap(i,j);at[j]=i;left=++i;start=++j}
    else if(step===2)j++;else i++;
  }
  gap(a.length,width);
  return b.flatMap((s,j)=>Array.from(s,(_,k)=>offsets[at[j]]+(s===a[at[j]]?k:0)));
}

// A memo encloses a bounded phrase. A moved suffix (KEEP|WORD → WORK|NOTE)
// can make a longest-match projection inherit just one of its style runs.
// Retain normal anchors unless they would erase a run. In that case use
// proportional grapheme boundaries, reserving one cluster per surviving run.
export function memoStyles(source:string,replacement:string,shapes:readonly number[]):number[]{
  const mapped=styleSources(source,replacement);
  if(shapes.length!==Array.from(source).length)throw Error('INVALID_RANGE');
  const marks:number[]=[],owners:number[]=[];
  const clusters=Array.from(segments.segment(source),g=>g.segment);
  let index=0;
  for(const segment of clusters){
    if(!marks.length||shapes[index]!==shapes[marks[marks.length-1]])marks.push(index);
    for(const _ of segment)owners[index++]=marks.length-1;
  }
  if(new Set(mapped.map(i=>owners[i])).size===marks.length)return mapped.map(i=>shapes[i]);
  const next=Array.from(segments.segment(replacement),g=>g.segment);
  // If the replacement is shorter than the run count, not all styles can
  // survive. Keep the existing match for a deletion or one-letter edit.
  if(next.length<marks.length)return mapped.map(i=>shapes[i]);
  const result:number[]=[];
  let scalar=0,used=0,run=0;
  for(let i=0;i<clusters.length;i++){
    scalar+=Array.from(clusters[i]).length;
    if(scalar<owners.length&&owners[scalar]===run)continue;
    const bound=Math.round((i+1)*next.length/clusters.length);
    const end=Math.min(next.length-(marks.length-run-1),Math.max(used+1,bound));
    while(used<end){
      for(const _ of next[used])result.push(shapes[marks[run]]);
      used++;
    }
    run++;
  }
  return result;
}
