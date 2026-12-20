import {OneditHostClient, OutcomeUnknown, type Approval, type Proposal, type Snapshot} from 'onedit-ai-host-sdk'
// Call once after /ai/live/ has loaded. These callbacks are authenticated Galpi
// endpoints, never the owner's Link Workspace credentials.
export async function join(frame: HTMLIFrameElement, origin: string,
  admission: (sessionId:string)=>Promise<{sessionProof:string,role:'editor'|'viewer'}>) {
  const sessionId=crypto.randomUUID()
  const {sessionProof,role}=await admission(sessionId)
  const {client,connected}=await OneditHostClient.connect(frame,origin,{
    sessionId,sessionProof,permissions:role==='editor'?['read','edit']:['read']})
  const caps=await client.request('getCapabilities',{})
  if(!caps.notes.includes('live-embed-v1')){client.close();throw Error('별도 탭으로 열기')}
  return {client,connected,caps}
}
export async function edit(client:OneditHostClient, model:(text:string,cells?:Snapshot["cellBlock"])=>Promise<string>,
  review:(p:Proposal,sessionId:string,operationId:string,cells?:Snapshot["cellBlock"])=>Promise<Approval|null>,
  saveVersion:(room:string)=>Promise<void>){
  const caps=await client.request('getCapabilities',{})
  if(!['live-selection-v1','live-apply-v1','live-rich-selection-v1','live-paragraph-rebase-v1']
      .every(note=>caps.notes.includes(note)))throw Error('공동편집 1.7.25 키트와 편집 권한 확인')
  // Retain this binding for this selection, including after a peer edit.
  const {binding,live}=await client.request('getState',{})
  if(!live||live.status!=='online'||live.pending||live.role!=='editor')throw Error('동기화 및 권한 확인')
  const {snapshotId,targetId,cellBlock}=await client.request('captureSelection',{includeCellInfo:true},{binding})
  try {
    const {text}=await client.request('readSelection',{snapshotId,context:{before:80,after:80}},{binding})
    const raw=await model(text,cellBlock)
    let replacement=raw
    if(cellBlock){
      const cells:unknown=JSON.parse(raw)
      if(!caps.notes.includes('live-cell-block-v1')||!Array.isArray(cells)||
         cells.length!==cellBlock.length||!cells.every(v=>typeof v==='string'))
        throw Error('선택 셀마다 한 개씩 원래 순서대로 작성하세요.')
      replacement=JSON.stringify(cells)
    }else if(!caps.notes.includes('live-paragraph-edit-v1')&&
      replacement.split('\n').length!==text.split('\n').length)throw Error('문단 수를 유지하세요.')
    if(replacement===text)throw Error('바뀐 내용이 없습니다.')
    const p=await client.request('previewEdits',{snapshotId,targetId,replacement},{binding})
    const operationId=crypto.randomUUID()
    const approval=await review(p,client.sessionId,operationId,cellBlock)
    if(!approval)return client.request('discardProposal',{proposalId:p.proposalId},{binding})
    const result=await client.request('applyProposal',{proposalId:p.proposalId,approval},{binding,operationId})
      .catch(async error=>{
        if(!(error instanceof OutcomeUnknown)||error.operationId!==operationId)throw error
        // Never resubmit. Persist only after a positive receipt for this operation.
        const op=await client.request('getOperation',{operationId}).catch(()=>undefined)
        if(!op||!('status' in op)||op.status!=='committed'||op.operationId!==operationId||
            !op.receipt?.ok||!op.receipt.result.applied)throw error
        return op.receipt.result
      })
    if(result.applied)await saveVersion(live.room) // server status → export → verify → persist
    return result
  } finally { await client.request('releaseSnapshot',{snapshotId},{binding}).catch(()=>{}) }
}

// Call with a fresh F5 selection. The caller owns the handles until releaseSnapshot.
export async function appendCells(client:OneditHostClient, previous?:Snapshot, skipUnavailable=false){
  const caps=await client.request('getCapabilities',{})
  if(!caps.notes.includes('live-multi-block-v1'))throw Error('셀 블록 확장 미지원')
  const {binding}=await client.request('getState',{})
  const o={binding:previous?.binding??binding}
  return client.request('captureSelection',{extendedBlock:true,skipUnavailable,
    ...(previous?{appendSnapshotId:previous.snapshotId}:{})},o)
}

export async function previewStructure(client:OneditHostClient, operation:NonNullable<Snapshot['tableEdit']>){
  const caps=await client.request('getCapabilities',{})
  if(!caps.notes.includes('live-table-edit-v1'))throw Error('표 구조 변경 미지원')
  if(operation==="col-add-fit"&&!caps.notes.includes("live-fit-column-v1"))throw Error("표 폭 유지 미지원")
  const {binding}=await client.request('getState',{})
  const snap=await client.request('captureSelection',{tableEdit:operation},{binding})
  const {snapshotId,targetId}=snap
  try{
    if(snap.tableEdit!==operation||!snap.cellBlock)throw Error('셀 블록과 연산 확인')
    const preview=await client.request('previewEdits',{snapshotId,targetId,
      replacement:JSON.stringify({operation})},{binding})
    return {snap,preview} // Review cells and operation before obtaining a fresh approval.
  }catch(error){
    await client.request('releaseSnapshot',{snapshotId},{binding}).catch(()=>{})
    throw error
  }
}

export async function captureCombined(client:OneditHostClient,tableEdit?:NonNullable<Snapshot['tableEdit']>,previous?:Snapshot,tableSteps?:Snapshot['tableSteps'],scope:{skipUnavailable?:boolean,includeCellTextParts?:boolean}={}){
  const caps=await client.request('getCapabilities',{})
  if(!caps.notes.includes('live-combined-table-v1')||
      (tableSteps&&!caps.notes.includes('live-table-steps-v1'))||
      (tableSteps?.some(s=>s.operation==='row-delete'||s.operation==='col-delete')&&!caps.notes.includes('live-table-step-delete-v1'))||
      (scope.skipUnavailable&&!caps.notes.includes('live-table-safe-scope-v1'))||
      (scope.includeCellTextParts&&(!caps.notes.includes('live-cell-text-parts-v1')||tableEdit))||
      ((tableEdit==='col-add-fit'||tableSteps?.some(s=>s.operation==='col-add-fit'))&&!caps.notes.includes('live-fit-column-v1')))throw Error('복합 표 편집 미지원')
  const binding=previous?.binding??(await client.request('getState',{})).binding
  if(previous?.tableSteps)throw Error('연속 작업은 마지막 선택에서 지정하세요.')
  return client.request('captureSelection',{combined:true,...(scope.skipUnavailable?{skipUnavailable:true}:{}),...(scope.includeCellTextParts?{includeCellTextParts:true}:{}),...(tableSteps?{tableSteps}:{}),...(tableEdit?{tableEdit}:{}),
    ...(previous?{appendSnapshotId:previous.snapshotId}:{})},{binding})
}

export async function previewCombined(client:OneditHostClient,snap:Snapshot,values:string[],stepValues:string[]=[]){
  const {snapshotId,targetId,binding,operations,cellBlock,tableSteps}=snap
  if(!operations||values.length!==cellBlock?.length)throw Error('선택한 셀과 값을 확인하세요.')
  if(stepValues.length!==(tableSteps?.filter(s=>s.operation==='replace').length??0))throw Error('후속 입력값 수를 확인하세요.')
  // Show the exact proposal, cells and operations before requesting approval.
  return client.request('previewEdits',{snapshotId,targetId,replacement:JSON.stringify({operations,values,...(tableSteps?{tableSteps,stepValues}:{})})},{binding})
}
