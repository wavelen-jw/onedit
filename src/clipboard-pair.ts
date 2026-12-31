import { RhwpAdapter } from "./adapter.js";
import { clipboardEnvelope, type PairDestination, type PairMode } from "./clipboard-envelope.js";
import { clipboardPictureSize, maxMixedPictures, mixedPictureBudget, type ClipboardPicture } from "./clipboard-image.js";
import type { PairChoices } from "./paste-format-fallback.js";
import { inputText } from "./command-transaction.js";
import { siblingDocument } from "./core-runtime.js";
import type { Interaction } from "./interaction.js";
import { checkPasteWork } from "./paste-work.js";
import { ordered, paraIndex, sameContainer, type Position, type Selection } from "./model.js";
import { bodyParagraphIndex } from "./body-paragraph-owners.js";

// Text endpoints may surround ordinary runs, never an object, a whole table
// or another editing container. F5 on one physical cell replaces just its text.
export function pairRange(editor: Interaction, s: Selection): [Position, Position] {
  const a = editor.adapter;
  let from: Position, to: Position;
  if (s.kind === "cells" && s.phase !== 3 && sameContainer(s.anchor,s.focus) && editor.cells(s).length === 1) {
    from = {...s.focus, cellPara: 0, offset: 0};
    const last = {...from, cellPara: a.count(from)-1};
    to = {...last, offset: a.length(last)};
  } else if (s.kind === "text" && s.cellParagraphTable === undefined)
    [from, to] = ordered(s.anchor, s.focus);
  else if (s.kind === "caret" && s.afterBodyTable === undefined && s.afterCellTable === undefined &&
      s.tableContinuation === undefined)
    from = to = s.focus;
  else throw Error("본문이나 한 셀의 텍스트를 선택하세요.");
  a.validate(from);
  a.validate(to);
  a.assertTextOnly(from, paraIndex(to));
  if (from.kind === "cell") {
    const host = a.list(from).listId;
    const first = from.cellPara;
    const objects = a.readModel("getControls").filter(c =>
      c.list === host && c.para >= first && c.para <= paraIndex(to));
    if (from.textbox || objects.length && (s.kind !== "caret" || objects.some(c =>
        c.ctrlId !== "gso" || c.userDesc !== "그림" || c.props?.Lock || c.props?.TreatAsChar !== 1)))
      throw Error("기존 개체를 제외한 셀 텍스트 또는 그림 앞뒤에 커서를 놓으세요.");
    if (objects.length && from.offset > 0 && from.offset < a.length(from)) {
      const at = a.readModel("getControlTextPositions",from.sec,from.para,a.path(from));
      if (objects.some(c => at[c.controlIndex] === from.offset))
        throw Error("그림의 앞뒤를 구분할 수 없습니다. 글자 사이에 커서를 놓으세요.");
    }
  } else if (to.kind === "body") {
    const start = bodyParagraphIndex(a, from), end = start + to.para - from.para;
    const controls = a.readModel("getControls").filter(c => c.list === 0 &&
      c.para >= start && c.para <= end && c.ctrlId !== "secd" && c.ctrlId !== "cold");
    if (controls.length && (start !== end ||
        a.textOffset(from, to.offset) - a.textOffset(from) !== to.offset - from.offset ||
        controls.some(c => c.props?.Lock || !["tbl", "gso"].includes(c.ctrlId) ||
          (s.kind === "text" && !c.props?.TreatAsChar))))
      throw Error("개체를 제외한 텍스트만 선택하세요.");
  }
  for (const {p} of editor.targets(s)) a.assertEditable(p);
  return [from, to];
}

export function retainInlineObjects(a:RhwpAdapter, p:Extract<Position,{kind:"cell"}>) {
  return a.readModel("getControlTextPositions",p.sec,p.para,a.path(p)).length ? true : undefined;
}

function emptyCarrier(a: RhwpAdapter, p: Position) {
  if (p.kind === "body") return a.doc.captureBodyClipboard(p.sec,p.para,p.offset,p.para,p.offset);
  const t = a.clipboardTarget(p);
  return a.doc.captureNestedClipboard(t.sectionIndex,t.parentParaIndex,JSON.stringify(t.path),t.expectedTargetId,
    JSON.stringify({kind:"paragraphs",retainInlineObjects:retainInlineObjects(a,p),startParagraph:p.cellPara,endParagraph:p.cellPara,
      startOffset:p.offset,endOffset:p.offset}));
}


// Resolve physical cells afresh on each replica, including one occurrence
// per merged cell regardless of drag direction and page split.
function selectedCells(editor:Interaction, s:Selection) {
  return s.kind === "cells" ? editor.cells(s).sort((x,y) => x.row-y.row || x.col-y.col) : [];
}

export function pairChoices(editor: Interaction, text:string, images:ClipboardPicture[]): PairChoices {
  const cells = selectedCells(editor, editor.selection), count=images.length;
  if (cells.length < 2) return {count};
  const choices: NonNullable<PairChoices["cells"]> = cells.map(({row,col},value) =>
    ({value,label:`${row+1}행 ${col+1}열에만`}));
  if (cells.length*count <= maxMixedPictures)
    choices.push({value:"repeat",label:`선택한 ${cells.length}개 셀마다 전체 내용 반복`});
  if (count===cells.length && !/[\r\n]/.test(text))
    choices.push({value:"split",label:"같은 글과 그림 한 개씩 (왼쪽부터 행 순서)"});
  return {count,cells:choices};
}

export function pairRanges(editor:Interaction,s:Selection,destination?:PairDestination) {
  if (destination === undefined) return [pairRange(editor,s)];
  const cells = selectedCells(editor,s);
  if (s.kind!=="cells" || cells.length<2 ||
      (typeof destination==="number" ? !cells[destination] : cells.length>maxMixedPictures))
    throw Error("셀 선택과 붙여넣기 대상을 다시 확인하세요.");
  const focus = s.focus;
  return (typeof destination==="number" ? [cells[destination]] : cells).map(cell=>{
    const p = {...focus,cell:cell.cellIdx,cellPara:0,offset:0};
    p.cellPara = editor.adapter.count(p)-1;
    p.offset = editor.adapter.length(p);
    if (p.offset===0 && retainInlineObjects(editor.adapter,p))
      throw Error("그림만 있는 셀의 끝을 구분할 수 없습니다. 한 셀에 커서를 놓아 붙이세요.");
    return pairRange(editor,{kind:"caret",focus:p});
  });
}

function pairText(text:string,copies:number) {
  checkPasteWork({text});
  if (!text.trim() || copies>1 && (text.length*copies>2_000_000 ||
      (inputText(text).split("\n").length*copies)>2000))
    throw Error("셀에 반복할 텍스트가 비었거나 붙여넣기 한도를 넘습니다.");
  if (copies>1) checkPasteWork({text:(text+"\n").repeat(copies).slice(0,-1)});
  return inputText(text);
}

export function assertPairContent(a: RhwpAdapter, text: string, mode: PairMode, copies=1, split=false,
    originals?:ClipboardPicture[]) {
  const lines = pairText(text,copies).split("\n"), last = lines.length - 1;
  const anchor = mode === "pair-image-first" ? 0 : last;
  const offset = mode === "pair-image-first" ? 0 : Array.from(lines[last]).length;
  const controls = a.readModel("getControls").filter(c => c.ctrlId !== "secd" && c.ctrlId !== "cold");
  const paragraphs = split ? copies : lines.length;
  const fail = () => { throw Error("텍스트와 그림의 위치를 확인할 수 없어 붙여넣기를 취소했습니다."); };
  if (a.doc.getSectionCount() !== 1 || a.doc.getParagraphCount(0) !== paragraphs ||
      (split && (lines.length!==1 || controls.length!==copies)) ||
      controls.length===0 || controls.length>maxMixedPictures ||
      (originals && originals.length!==controls.length)) fail();
  for (let para=0;para<paragraphs;para++)
    if (a.text({kind:"body",sec:0,para,offset:0}) !== lines[split?0:para]) fail();
  const charge=mixedPictureBudget(split?1:copies);
  const positions = a.readModel("getControlTextPositions",0,anchor);
  controls.forEach((picture,index)=>{
    const para=split?index:anchor;
    if (picture.list !== 0 || picture.ctrlId !== "gso" || picture.userDesc !== "그림" ||
        picture.props?.TreatAsChar !== 1 || picture.para !== para ||
        (para===anchor?positions:a.readModel("getControlTextPositions",0,para))[picture.controlIndex] !== offset)
      fail();
    const bytes = a.doc.getControlImageData(0,para,"[]",picture.controlIndex);
    charge(bytes);
    const original=originals?.[index].bytes;
    if (original && (bytes.length!==original.length || bytes.some((value,i)=>value!==original[i]))) fail();
  });
  return paragraphs-1;
}

// Build a bounded fragment in a detached editor. For one-to-one distribution
// each source paragraph carries the same confirmed text and one ordered image.
export function clipboardPair(source: Interaction, text: string, image: ClipboardPicture | ClipboardPicture[],
  order: "text-first" | "image-first", destination?:PairDestination) {
  const {selection, adapter} = source;
  const ranges=pairRanges(source,selection,destination);
  const [from]=ranges[0], split=destination==="split";
  const files = Array.isArray(image)?image:[image];
  const plain=pairText(text,ranges.length);
  if (!files.length || split && (files.length!==ranges.length || plain.includes("\n")))
    throw Error("한 줄 텍스트 및 선택한 셀 수와 같은 수의 그림이 필요합니다.");
  const charge=mixedPictureBudget(split?1:ranges.length);
  for(const file of files) charge(file.bytes);
  const carrier = emptyCarrier(adapter, from);
  let doc;
  try { doc = siblingDocument(adapter.doc, carrier.toFragmentBytes()); }
  finally { carrier.free(); }
  try {
    const a = new RhwpAdapter(doc);
    if (doc.getSectionCount() !== 1 || doc.getParagraphCount(0) !== 1 || doc.getLogicalLength(0, 0) !== 0 ||
        a.readModel("getControls").some(c => c.ctrlId !== "secd" && c.ctrlId !== "cold"))
      throw Error("붙여넣을 문단의 서식을 안전하게 복사할 수 없습니다.");
    const draft = source.createDraftEditor(a);
    try {
      draft.execute({type: "paste", text:split?files.map(()=>plain).join("\n"):text, html: ""}, draft.capture());
      for (const [index,file] of files.entries()) {
        const para=split?index:order==="text-first"?doc.getParagraphCount(0)-1:0;
        const offset=order==="text-first"?doc.getLogicalLength(0,para):split?0:index;
        draft.point({kind:"body",sec:0,para,offset});
        draft.execute({type:"picture",change:{action:"insert",file,...clipboardPictureSize(file),placement:"inline"}},draft.capture());
        // The detached carrier is never undoable. Release each temporary
        // snapshot instead of retaining all previous picture collections.
        draft.history.clear();
      }
      const paragraphMode = order === "text-first" ? "pair-text-first" : "pair-image-first";
      const last = assertPairContent(a, text, paragraphMode,ranges.length,split,files);
      const clip = doc.captureBodyClipboard(0, 0, 0, last, doc.getLogicalLength(0, last));
      try {
        return JSON.stringify(clipboardEnvelope(clip.toFragmentBytes(), {paragraphMode,pairDestination:destination}));
      } finally { clip.free(); }
    } finally { draft.history.clear(); }
  } finally { doc.free(); }
}
