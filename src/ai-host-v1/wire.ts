import {AIError,errorCodes,limits,reportBudget,fitsReportBytes,validateValue,isObject,type Binding,type ErrorBody,type Approval} from '../ai-integration/contract.js';
import type {GridSpec,HostDocumentSpec} from '../ai-integration/document-spec.js';
import {checkedOpenFeature,type FileFormat,type OpenScope,type OpenMetadata,type OpenApproval,type OpenedSource} from './open.js';

export const version={protocol:'onedit-host',transportVersion:2,apiVersion:'1.0'} as const;
export type Destination=Pick<Binding,'documentId'|'workingCopyId'|'hostVersion'>;
export type FileTransfer={bytes:ArrayBuffer;byteLength:number;sha256:string};
export type Scope='read'|'edit'|'save'|'lifecycle'|'targets-v1'|'release-export-v1';
export const methods={
 getCapabilities:['getCapabilities','read'],getState:['getState','read'],openDocument:['openDocument','lifecycle'],
 getLayoutReport:['getLayoutReport','read'],listTemplates:['getCatalog','read'],getStyleCatalog:['getCatalog','read'],
 prepareDocument:['prepareDocument','lifecycle'],commitPreparedDocument:['commitPreparedDocument','lifecycle'],
 listMemos:['listMemos','read'],selectMemo:['selectMemo','read'],editMemo:['editMemo','edit'],
 listTargets:['listTargets','targets-v1'],pinTarget:['pinTarget','targets-v1'],
 captureSelection:['captureSelection','read'],readSelection:['readSelection','read'],previewEdits:['previewEdits','edit'],
 applyProposal:['applyProposal','edit'],discardProposal:['discardProposal','edit'],releaseSnapshot:['releaseSelection','read'],
 getOperation:['getOperation','read'],cancelOperation:['cancelOperation','edit'],undo:['undo','edit'],redo:['redo','edit'],
 exportDocument:['exportDocument','save'],releaseExport:['releaseExport','release-export-v1'],acknowledgeSave:['acknowledgeSaved','save'],
} as const;
export type Method=keyof typeof methods;
const idleStates=['active','away','warning','parked','resuming','full'] as const;
export type LiveState={
 idle?:typeof idleStates[number];
 room:string;documentId:string;actor:string;generation:number;edition:number;revision:number;head:number;
 status:'connecting'|'online'|'reconnecting'|'revoked'|'ended'|'restored'|'error';
 role:'editor'|'viewer';pending:number;sync?:{queued:number;awaitingAck:number;receiving:number;reviewRequired:boolean;recoveryPending:boolean;parked:number};peers:{actor:string;name:string;cursor:boolean}[]
};
export type State={live?:LiveState;binding:Binding;selectionRevision:number;dirty:boolean;pageCount:number;hasSelection:boolean;composition:boolean;readonly:boolean;canUndo:boolean;canRedo:boolean;source?:OpenedSource};
export type CellLocation={section:number;table:number;row:number;column:number;rowSpan:number;columnSpan:number;paragraph:number;paragraphs:number};
export const tableEdits=['merge','split-row','split-col','row-add','col-add','col-add-fit','row-delete','col-delete'] as const;
export type TableEdit=typeof tableEdits[number];
export type CellBoxInfo={row:number;column:number;rowSpan:number;columnSpan:number;group?:number;paragraphStart?:number;paragraphCount?:number};
export type TableStep={from:number;cell:number}&(
 {operation:'split-row'|'split-col'|'row-add'|'col-add'|'col-add-fit'|'replace'}|
 {operation:'merge'|'row-delete'|'col-delete';through:number});
export type Snapshot={tableSteps?:TableStep[];operations?:(TableEdit|null)[];cellBlock?:CellBoxInfo[];excludedCells?:CellBoxInfo[];tableEdit?:TableEdit;cellLocation?:CellLocation;snapshotId:string;targetId:string;binding:Binding;selectionRevision:number;expiresAt:number;
 start:number;end:number;sourceSha256:string;formatDigest:string};
export type BlockLines={index:number;lineCount:number|null;firstPage:number|null;lastPage:number|null;reason?:'TABLE'|'UNAVAILABLE'};
export type Layout={pageCount:number;overflow:boolean|null;fontWarnings:string[]};
const fitStatuses=['unchanged','fitted','unsupported','unfit','unstable'] as const;
const fitReasons=['MIXED_SPACING','NON_PERCENT','COMPLEX_STRUCTURE','EXPLICIT_BREAK','MINIMUM_REACHED',
 'LAYOUT_UNSAFE','REOPEN_MISMATCH','PRESERVATION_FAILED'] as const;
export type PageFit={
 status:typeof fitStatuses[number]; adjusted:boolean; reason:typeof fitReasons[number]|null;
 originalPages:number; resultPages:number; originalPercent:number|null; resultPercent:number|null; minPercent:number;
};
export type Prepared={fileName?:string;candidateId:string;previewDigest:string;expiresAt:number;bytesHash:string;layout:Layout&{blockLines?:BlockLines[];pageFit?:PageFit};warnings:string[];
 blocks:({kind:'paragraph';text:string}|{kind:'table';rows:string[][]}|{kind:'table';grid:GridSpec})[];destination:Destination;replaceDirty:boolean};
export type Proposal={proposalId:string;previewDigest:string;expiresAt:number;targetId:string;before:string;after:string;
 sourceSha256:string;formatDigest:string;
 layout:{beforePages:number;afterPages:number;overflow:boolean}};
export type Export=FileTransfer&{thumbnail?:{mime:'image/png';width:480;height:number;base64:string};format:'hwpx';exportId:string;binding:Binding;exportRevision:number;warnings:string[]};
export type ReadSelection={segmentKey:string;text:string;format:{bold:boolean;italic:boolean;underline:boolean;fontSize:number|null};
 context?:{before:string;after:string;readOnly:true;truncatedBefore:boolean;truncatedAfter:boolean}};
export type Receipt={ok:false;error:ErrorBody}|{ok:true;result:{state:State;displayRefreshed:boolean;applied?:boolean}};
export type Operation={operationId:string;status:'pending'|'committed'|'failed'|'cancelled';receipt?:Receipt}|{code:'ALREADY_COMMITTED';receipt:Receipt};
export type Capabilities={methods:Method[];formats:{open:FileFormat[];export:('hwpx')[]};selection:string;limits:typeof limits;notes:string[];
 openPolicy?:{availability:'guarded'|'unavailable';scopes:OpenScope[];editRequiresCheckedExport:true;hwpOverwrite:false}};
export type TargetWindow={kind:'body'|'cell';start:number;count:number;includeCellInfo?:boolean;exactText?:string};
export type TargetEntry={cellLocation?:CellLocation;ordinal:number;page:number|null;cell:{row:number;column:number;rowSpan:number;columnSpan:number}|null}&(
 {supported:true;readState?:'value'|'whitespace';id:string;text:string;format:ReadSelection['format']}|{supported:false;readState?:'empty'|'unavailable';text?:''});
export type MemoEntry={id:string;fieldId:number;section:number;paragraph:number;cell:boolean;quote:string|null;text:string;author:string|null;created:string|null;editable:boolean};
export const selectionReasons=['OK','NO_SELECTION','MIXED_FORMAT','MULTIPLE_PARAGRAPHS','MULTIPLE_CELLS',
 'READ_ONLY','COMPOSING','SYNC_REQUIRED','BUSY','LIMIT','UNSUPPORTED','PERMISSION_DENIED'] as const;
export type SelectionReason=typeof selectionReasons[number];
export type SelectionStatus={canAsk:boolean;canEdit:boolean;askReason:SelectionReason;editReason:SelectionReason};
export type SavedComparison={binding:Binding}&({exportId:string;hostVersion:string;sha256:string}|{clear:true});
export type Input={
 listMemos:{start?:number};selectMemo:{id:string};
 editMemo:{action:'create';selectionRevision:number;text:string}|{action:'update';id:string;text:string}|{action:'delete';id:string};
 listTargets:TargetWindow;pinTarget:{id:string;includeCellInfo?:boolean};
 getCapabilities:{};getState:{selectionStatus?:true;compareSaved?:SavedComparison;handoff?:{binding:Binding;version:string;sha256:string;token?:string}};openDocument:FileTransfer&OpenMetadata&{approval:OpenApproval};
 getLayoutReport:{};listTemplates:{};getStyleCatalog:{templateId:'public-report';templateVersion:'1'};
 prepareDocument:({spec:HostDocumentSpec;fitPage?:never}|{markdown:string;reportMode?:'public-report-v1';supersedesPreparedId?:string;fitPage?:never}|
  {markdown:string;reportMode:'public-report-v1';supersedesPreparedId?:string;fitPage:'uniform-line-spacing'})&{destination:Destination;replaceDirty?:boolean;fileName?:string};
 commitPreparedDocument:{candidateId:string;approval?:Approval};captureSelection:{selectionRevision?:number;purpose?:'question';includeCellTextParts?:boolean;tableSteps?:TableStep[];combined?:boolean;includeCellInfo?:boolean;appendSnapshotId?:string;skipUnavailable?:boolean;extendedBlock?:boolean;tableEdit?:TableEdit};
 readSelection:{snapshotId:string;context?:{before:number;after:number}};
 previewEdits:{snapshotId:string;targetId:string;replacement:string};applyProposal:{proposalId:string;approval?:Approval};
 discardProposal:{proposalId:string};releaseSnapshot:{snapshotId:string};getOperation:{operationId:string};
 cancelOperation:{operationId:string};undo:{operationId?:string};redo:{};exportDocument:{format:'hwpx';thumbnail?:'first-page-top'};releaseExport:{exportId:string};
 acknowledgeSave:{fileName?:string;exportId:string;sha256:string;hostVersion:string;proof:string};
};
export type Output={
 listMemos:{binding:Binding;entries:MemoEntry[];more:boolean};selectMemo:{state:State};editMemo:{state:State};
 listTargets:{binding:Binding;expiresAt:number;entries:TargetEntry[];more:boolean};pinTarget:Snapshot;
 getCapabilities:Capabilities;getState:State&{selectionStatus?:SelectionStatus;matchesSaved?:boolean;handoff?:{token:string}|{restored:boolean}};openDocument:{state:State;displayRefreshed:boolean};getLayoutReport:Layout;
 listTemplates:{templates:DestinationTemplate[]};getStyleCatalog:DestinationTemplate&{styles:('title'|'subtitle'|'body'|'bullet'|'table')[]};
 prepareDocument:Prepared;commitPreparedDocument:{state:State;displayRefreshed:boolean};captureSelection:Snapshot;
 readSelection:ReadSelection;previewEdits:Proposal;applyProposal:{applied:boolean;state:State;displayRefreshed:boolean};
 discardProposal:{discarded:boolean};releaseSnapshot:{released:boolean};getOperation:Operation;cancelOperation:Operation;
 undo:{changed:boolean;state:State;displayRefreshed:boolean};redo:Output['undo'];exportDocument:Export;releaseExport:{released:boolean};
 acknowledgeSave:{state:State;savedRevision:number;displayRefreshed:boolean};
};
type DestinationTemplate={templateId:'public-report';templateVersion:'1'};
type Schema={type?:string;const?:unknown;enum?:readonly unknown[];anyOf?:readonly Schema[];pattern?:string;minimum?:number;maximum?:number;
 minLength?:number;maxLength?:number;items?:Schema;minItems?:number;maxItems?:number;properties?:Record<string,Schema>;required?:string[];additionalProperties?:false;not?:Schema;'x-transferable'?:true};
const obj=(props:Record<string,Schema>,opt:readonly string[]=[]):Schema=>({type:'object',properties:props,required:Object.keys(props).filter(k=>!opt.includes(k)),additionalProperties:false});
const str=(maxLength:number,minLength=0):Schema=>({type:'string',maxLength,minLength});
const int=(maximum=Number.MAX_SAFE_INTEGER):Schema=>({type:'integer',minimum:0,maximum});
const literal=(value:unknown):Schema=>({const:value});
const pick=(...v:unknown[]):Schema=>({enum:v});
const one=(...v:Schema[]):Schema=>({anyOf:v});
const arr=(items:Schema,maxItems:number,minItems=0):Schema=>({type:'array',items,maxItems,minItems});
const b:Schema={type:'boolean'},none=obj({}),id:Schema={...str(128,1),pattern:'^[A-Za-z0-9_.:-]+$'},sha:Schema={...str(64,64),pattern:'^[a-f0-9]{64}$'};
const template={templateId:literal('public-report'),templateVersion:literal('1')},styles=pick('title','subtitle','body','bullet','table');
const dest={documentId:id,workingCopyId:id,hostVersion:id};
const binding=obj({...dest,documentInstanceId:id,mutationRevision:int()});
const approval=obj({subjectId:id,digest:sha,kind:pick('create','edit'),binding,sessionId:id,expiresAt:int(),proof:str(2048,1)});
const format=pick('hwp','hwpx'),openScope=pick('edit','readonly');
const fileName=str(255,5);
const source=obj({format,scope:openScope,exportFormats:arr(literal('hwpx'),1),conversionRequired:b,fileName},['fileName']);
const live=obj({idle:pick(...idleStates),room:id,documentId:id,actor:id,generation:int(),edition:int(),revision:int(),head:int(),
 status:pick('connecting','online','reconnecting','revoked','ended','restored','error'),
 role:pick('editor','viewer'),pending:int(),peers:arr(obj({actor:id,name:str(32),cursor:b}),10),
 sync:obj({queued:int(),awaitingAck:int(),receiving:int(),reviewRequired:b,recoveryPending:b,parked:int()})},['sync','idle']);
const state=obj({live,binding,selectionRevision:int(),dirty:b,pageCount:int(),hasSelection:b,composition:b,readonly:b,canUndo:b,canRedo:b,source},['source','live']);
const openApproval=obj({digest:sha,sessionId:id,expiresAt:int(),proof:str(2048,1)});
const openPolicy=obj({availability:pick('guarded','unavailable'),scopes:arr(openScope,2),editRequiresCheckedExport:literal(true),hwpOverwrite:literal(false)});
const warning=arr(str(256),32),layout=obj({pageCount:int(),overflow:one(b,literal(null)),fontWarnings:warning});
const error=obj({code:pick(...errorCodes,'OUTCOME_UNKNOWN'),message:str(512),retryable:b,recovery:pick('none','resync','recapture','check-operation','reopen-copy')});
const scope=pick('read','edit','save','lifecycle','targets-v1','release-export-v1');
const limitsSchema=obj(Object.fromEntries(Object.entries(limits).map(([k,v])=>[k,literal(v)])));
const transfer={bytes:{'x-transferable':true} as Schema,byteLength:{...int(limits.fileBytes),minimum:1},sha256:sha};
const documentText=str(reportBudget.utf8Bytes);
const positive=(maximum:number):Schema=>({...int(maximum),minimum:1});
// Exact shape at the transport; B's branded validator proves coverage, non-overlap and actual spans.
const grid=obj({rowCount:positive(limits.cells),colCount:positive(limits.columns),cells:arr(obj({
 row:int(limits.cells-1),col:int(limits.columns-1),rowSpan:positive(limits.cells),colSpan:positive(limits.columns),text:documentText,
}),limits.cells,1)});
const spec=obj({...template,blocks:arr(one(
 obj({kind:literal('heading'),styleId:pick('title','subtitle'),text:documentText}),
 obj({kind:literal('paragraph'),styleId:literal('body'),text:documentText}),
 obj({kind:literal('list'),styleId:literal('bullet'),items:arr(documentText,reportBudget.blocks,1)}),
 obj({kind:literal('table'),styleId:literal('table'),rows:arr(arr(documentText,limits.columns,1),limits.cells,1),alignment:pick('left','center','right')},['alignment']),
 obj({kind:literal('table'),styleId:literal('table'),grid,alignment:pick('left','center','right')},['alignment']),
),reportBudget.blocks,1)});
const pageOrNull=one({...int(),minimum:1},literal(null));
const blockLines=arr(obj({index:int(reportBudget.markdownBlocks-1),lineCount:pageOrNull,
 firstPage:pageOrNull,lastPage:pageOrNull,reason:pick('TABLE','UNAVAILABLE')},['reason']),reportBudget.markdownBlocks);
const percentOrNull=one(positive(1000),literal(null));
const pageFit=obj({status:pick(...fitStatuses),adjusted:b,reason:pick(...fitReasons,null),
 originalPages:positive(Number.MAX_SAFE_INTEGER),resultPages:positive(Number.MAX_SAFE_INTEGER),
 originalPercent:percentOrNull,resultPercent:percentOrNull,minPercent:positive(1000)});
const preparedLayout=obj({...layout.properties!,blockLines,pageFit},['blockLines','pageFit']);
const prepareBase={destination:obj(dest),replaceDirty:b,fileName};
const stepRef={from:int(256),cell:positive(256)};
const tableSteps=arr(one(
 obj({...stepRef,operation:pick('split-row','split-col','row-add','col-add','col-add-fit','replace')}),
 obj({...stepRef,operation:pick('merge','row-delete','col-delete'),through:positive(256)})),256,1);
const methodFields:Record<Method,Schema>={
 listMemos:obj({start:int()},['start']),selectMemo:obj({id}),
 editMemo:one(obj({action:literal('create'),selectionRevision:int(),text:str(4000,1)}),obj({action:literal('update'),id,text:str(4000,1)}),obj({action:literal('delete'),id})),
 listTargets:obj({kind:pick('body','cell'),start:positive(100000),count:positive(8),includeCellInfo:b,exactText:str(2*limits.selection,1)},['includeCellInfo','exactText']),pinTarget:obj({id,includeCellInfo:b},['includeCellInfo']),
 getCapabilities:none,getState:one(none,obj({selectionStatus:literal(true)}),obj({compareSaved:one(obj({binding,exportId:id,hostVersion:id,sha256:sha}),obj({binding,clear:literal(true)}))}),obj({handoff:obj({binding,version:id,sha256:sha,token:id},['token'])})),openDocument:obj({format,scope:openScope,destination:obj(dest),approval:openApproval,fileName,...transfer},['fileName']),getLayoutReport:none,
 listTemplates:none,getStyleCatalog:obj(template),
 prepareDocument:one(obj({...prepareBase,spec},['fileName','replaceDirty']),obj({...prepareBase,markdown:str(reportBudget.utf8Bytes,1),reportMode:literal('public-report-v1')},['fileName','replaceDirty','reportMode']),
  obj({...prepareBase,markdown:str(reportBudget.utf8Bytes,1),reportMode:literal('public-report-v1'),supersedesPreparedId:id},['fileName','replaceDirty']),
  obj({...prepareBase,markdown:str(reportBudget.utf8Bytes,1),reportMode:literal('public-report-v1'),fitPage:literal('uniform-line-spacing'),supersedesPreparedId:id},['fileName','replaceDirty','supersedesPreparedId'])),
 commitPreparedDocument:obj({candidateId:id,approval},['approval']),captureSelection:obj({selectionRevision:int(),purpose:literal('question'),includeCellTextParts:b,tableSteps,combined:b,includeCellInfo:b,appendSnapshotId:id,skipUnavailable:b,extendedBlock:b,tableEdit:pick(...tableEdits)},['selectionRevision','purpose','includeCellTextParts','tableSteps','combined','includeCellInfo','appendSnapshotId','skipUnavailable','extendedBlock','tableEdit']),
 readSelection:obj({snapshotId:id,context:obj({before:int(limits.context),after:int(limits.context)})},['context']),
 previewEdits:obj({snapshotId:id,targetId:id,replacement:str(2*16384)}),
 applyProposal:obj({proposalId:id,approval},['approval']),discardProposal:obj({proposalId:id}),releaseSnapshot:obj({snapshotId:id}),
 getOperation:obj({operationId:id}),cancelOperation:obj({operationId:id}),undo:obj({operationId:id},['operationId']),redo:none,
 exportDocument:obj({format:literal('hwpx'),thumbnail:literal('first-page-top')},['thumbnail']),releaseExport:obj({exportId:id}),acknowledgeSave:obj({fileName,exportId:id,sha256:sha,hostVersion:id,proof:str(2048,1)},['fileName']),
};
const adopt=obj({state,displayRefreshed:b}),apply=obj({state,displayRefreshed:b,applied:b});
const receipt=one(obj({ok:literal(true),result:one(adopt,apply)}),obj({ok:literal(false),error}));
const op=one(obj({operationId:id,status:pick('pending','committed','failed','cancelled'),receipt},['receipt']),obj({code:literal('ALREADY_COMMITTED'),receipt}));
const coordinate=positive(Number.MAX_SAFE_INTEGER);
const cellLocation=obj({section:coordinate,table:coordinate,row:coordinate,column:coordinate,rowSpan:coordinate,columnSpan:coordinate,paragraph:coordinate,paragraphs:coordinate});
const boxes=arr(obj({row:coordinate,column:coordinate,rowSpan:coordinate,columnSpan:coordinate,group:positive(256),paragraphStart:positive(256),paragraphCount:positive(256)},['group','paragraphStart','paragraphCount']),256,1);
const snapshot=obj({tableSteps,operations:arr(one(pick(...tableEdits),literal(null)),256,1),cellBlock:boxes,excludedCells:boxes,tableEdit:pick(...tableEdits),cellLocation,snapshotId:id,targetId:id,binding,selectionRevision:int(),expiresAt:int(),start:int(),end:int(),sourceSha256:sha,formatDigest:sha},['cellLocation','cellBlock','excludedCells','tableEdit','operations','tableSteps']);
const character=obj({bold:b,italic:b,underline:b,fontSize:one({type:'number'},literal(null))});
const position={ordinal:int(),page:one(int(),literal(null)),cell:one(obj({row:int(),column:int(),rowSpan:int(),columnSpan:int()}),literal(null))};
const resultFields:Record<Method,Schema>={
 listMemos:obj({binding,more:b,entries:arr(obj({id,fieldId:int(),section:int(),paragraph:int(),cell:b,quote:one(str(8192),literal(null)),text:str(16384),author:one(str(512),literal(null)),created:one(str(256),literal(null)),editable:b}),16)}),
 selectMemo:obj({state}),editMemo:obj({state}),
 listTargets:obj({binding,expiresAt:int(),more:b,entries:arr(one(obj({...position,supported:literal(false)}),
  obj({...position,supported:literal(false),cellLocation,readState:literal('unavailable')}),
  obj({...position,supported:literal(false),cellLocation,readState:literal('empty'),text:literal('')}),
  obj({...position,supported:literal(true),id,text:str(2*limits.selection,1),format:character,cellLocation,readState:pick('value','whitespace')},['cellLocation','readState'])),8)}),pinTarget:snapshot,
 getCapabilities:obj({methods:arr(pick(...Object.keys(methods)),26),formats:obj({open:arr(format,2),export:arr(literal('hwpx'),1)}),
  selection:str(256),limits:limitsSchema,notes:warning,openPolicy},['openPolicy']),getState:obj({...state.properties,
  selectionStatus:obj({canAsk:b,canEdit:b,askReason:pick(...selectionReasons),editReason:pick(...selectionReasons)}),matchesSaved:b,handoff:one(obj({token:id}),obj({restored:b}))},['source','live','handoff','matchesSaved','selectionStatus']),openDocument:adopt,getLayoutReport:layout,
 listTemplates:obj({templates:arr(obj(template),16)}),getStyleCatalog:obj({...template,styles:arr(styles,16)}),
 prepareDocument:obj({fileName,candidateId:id,previewDigest:sha,expiresAt:int(),bytesHash:sha,layout:preparedLayout,warnings:warning,blocks:arr(one(
  obj({kind:literal('paragraph'),text:documentText}),obj({kind:literal('table'),rows:arr(arr(documentText,limits.columns,1),limits.cells,1)}),
  obj({kind:literal('table'),grid})),reportBudget.markdownBlocks),destination:obj(dest),replaceDirty:b},['fileName']),
 commitPreparedDocument:adopt,captureSelection:snapshot,
 readSelection:obj({segmentKey:id,text:str(2*16384),format:character,
  context:obj({before:str(2*limits.context),after:str(2*limits.context),readOnly:literal(true),truncatedBefore:b,truncatedAfter:b})},['context']),
 previewEdits:obj({proposalId:id,previewDigest:sha,expiresAt:int(),targetId:id,before:str(2*16384),after:str(2*16384),
  sourceSha256:sha,formatDigest:sha,
  layout:obj({beforePages:int(),afterPages:int(),overflow:b})}),
 applyProposal:apply,discardProposal:obj({discarded:b}),releaseSnapshot:obj({released:b}),getOperation:op,cancelOperation:op,
 undo:obj({changed:b,state,displayRefreshed:b}),redo:obj({changed:b,state,displayRefreshed:b}),
 exportDocument:obj({...transfer,format:literal('hwpx'),exportId:id,binding,exportRevision:int(),warnings:warning,thumbnail:obj({mime:literal('image/png'),width:literal(480),height:{...int(240),minimum:1},base64:str(349528,1)})},['thumbnail']),
 releaseExport:obj({released:b}),acknowledgeSave:obj({state,savedRevision:int(),displayRefreshed:b}),
};
const header=Object.fromEntries(Object.entries(version).map(([k,v])=>[k,literal(v)]));
const ids={sessionId:id,requestId:id};
export const connectSchema=obj({...header,...ids,type:literal('connect'),permissions:arr(scope,6),sessionProof:str(2048,1),feature:literal(checkedOpenFeature),liveSync:b,liveIdle:b,print:b,memos:b,memoAuthor:str(64,1)},['feature','liveSync','liveIdle','print','memos','memoAuthor']);
export const disconnectSchema=obj({...header,sessionId:id,type:literal('disconnect')});
const connected=obj({permissions:arr(scope,6),state},['state']);
export const connectedSchema=one(obj({...header,...ids,type:literal('connected'),ok:literal(true),result:connected}),
 obj({...header,...ids,type:literal('connected'),ok:literal(false),error}));
export const events=['ready','document-changed','selection-changed','dirty-changed','operation-progress','proposal-ready','saved','session-closed'] as const;
export const eventSchema=obj({...header,sessionId:id,type:literal('event'),event:pick(...events),sequence:{...int(),minimum:1},state},['state']);
const sessionOnly=new Set<Method>(['getCapabilities','getState','listTemplates','getStyleCatalog','getOperation','cancelOperation']);
export const mutatingReceipt=(m:Method)=>m==='commitPreparedDocument'||m==='applyProposal'||m==='openDocument';
export const requests=Object.fromEntries((Object.keys(methods) as Method[]).map(m=>[m,obj({...header,...ids,type:literal('request'),method:literal(m),params:methodFields[m],
 ...(sessionOnly.has(m)?{}:{binding}),...(mutatingReceipt(m)?{operationId:id}:{})})])) as Record<Method,Schema>;
export const replies=Object.fromEntries((Object.keys(methods) as Method[]).map(m=>[m,one(
 obj({...header,...ids,type:literal('reply'),method:literal(m),ok:literal(true),result:resultFields[m]}),
 obj({...header,...ids,type:literal('reply'),method:literal(m),ok:literal(false),error}))])) as Record<Method,Schema>;
const unsupportedReply=obj({...header,...ids,type:literal('reply'),method:literal('unsupported'),ok:literal(false),error});

function matches(s:Schema,x:unknown):boolean{
 if(s.not&&matches(s.not,x))return false;
 if(s.anyOf&&!s.anyOf.some(y=>matches(y,x)))return false;
 if(Object.hasOwn(s,'const')&&x!==s.const||s.enum&&!s.enum.includes(x))return false;
 if(s['x-transferable'])return x instanceof ArrayBuffer&&x.byteLength>0&&x.byteLength<=limits.fileBytes;
 if(s.type==='string')return typeof x==='string'&&[...x].length>=(s.minLength??0)&&[...x].length<=(s.maxLength??Infinity)&&(!s.pattern||new RegExp(s.pattern,'u').test(x));
 if(s.type==='boolean')return typeof x==='boolean';
 if(s.type==='integer'||s.type==='number')return typeof x==='number'&&Number.isFinite(x)&&(s.type!=='integer'||Number.isSafeInteger(x))&&x>=(s.minimum??-Infinity)&&x<=(s.maximum??Infinity);
 if(s.type==='array')return Array.isArray(x)&&x.length>=(s.minItems??0)&&x.length<=(s.maxItems??Infinity)&&x.every(v=>matches(s.items!,v));
 if(s.type==='object')return isObject(x)&&s.required!.every(k=>Object.hasOwn(x,k))&&Object.entries(x).every(([k,v])=>Object.hasOwn(s.properties!,k)&&matches(s.properties![k],v));
 return true;
}
export function check(s:Schema,x:unknown,bytes?:ArrayBuffer){
 // Only a successful prepare reply may carry the complete Markdown preview.
 const previewBlocks=s===replies.prepareDocument&&isObject(x)&&x.ok===true&&isObject(x.result)&&
   Array.isArray(x.result.blocks)?x.result.blocks:undefined;
 const lines=previewBlocks&&isObject(x)&&isObject(x.result)&&isObject(x.result.layout)?x.result.layout.blockLines:undefined;
 validateValue(x,bytes,previewBlocks,Array.isArray(lines)?lines:undefined);
 if(s===requests.prepareDocument&&isObject(x)&&isObject(x.params)&&
   typeof x.params.markdown==='string'&&!fitsReportBytes(x.params.markdown))
  throw new AIError('CONTENT_LIMIT_EXCEEDED','Markdown의 UTF-8 전송 크기 한도를 넘었습니다.');

 if(!matches(s,x))throw new AIError('INVALID_REQUEST','요청이나 응답 형식이 올바르지 않습니다.');
}
export function methodOf(x:unknown):Method|undefined{
 return typeof x==='string'&&Object.hasOwn(methods,x)?x as Method:undefined;
}
export function versionMatches(x:unknown){
 return isObject(x)&&Object.entries(version).every(([k,v])=>x[k]===v);
}
export function schemaDocument(kind:'request'|'response'){
 return {$schema:'https://json-schema.org/draft/2020-12/schema',title:'Onedit Host 1.0 '+kind,
  description:'Structured clone wire. x-transferable requires an owned, nonempty ArrayBuffer; length and SHA-256 are checked at the SDK boundary.',
  anyOf:kind==='request'?[connectSchema,disconnectSchema,...Object.values(requests)]:[connectedSchema,eventSchema,unsupportedReply,...Object.values(replies)]};
}
