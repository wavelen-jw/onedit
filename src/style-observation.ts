import type { RhwpAdapter } from "./adapter.js";
import { type Position } from "./model.js";

// Callers own selection admission. Style commands and outline steps have
// different selection scopes but share the same paragraph owner checks.
function target(a: RhwpAdapter, p: Position) {
  a.validate(p);
  if (p.kind === "cell" && p.textbox) throw Error("글상자에는 문단 스타일을 적용할 수 없습니다.");
}
export function styleAt(
  a: RhwpAdapter,
  p: Position,
): { id: number; name: string } {
  target(a, p);
  return p.kind === "body"
    ? a.call("getStyleAt", p.sec, p.para)
    : a.call("getCellStyleAtByPath", p.sec, p.para, a.path(p));
}
export function observeStyle(a: RhwpAdapter, p: Position) {
  const binding = { documentId: a.documentId, revision: a.revision };
  const style = styleAt(a, p),
    detail = a.call("getStyleDetail", style.id);
  const paragraph = a.paraProps(p);
  const length = Array.from(a.text(p)).length;
  const runs: {
    startOffset: number;
    endOffset: number;
    charShapeId: number;
  }[] =
    p.kind === "body"
      ? a.readModel("getCharShapeRuns", p.sec, p.para, 0, length)
      : a.readModel(
          "getCharShapeRunsInCellByPath",
          p.sec,
          p.para,
          a.path(p),
          0,
          length,
        );
  // Empty paragraphs still have a typing/paragraph character reference.
  const characters = (runs.length ? runs : [{ startOffset: 0 }]).map((run) => {
    const at = {
      ...p,
      offset:
        p.kind === "body" ? a.logical(p, run.startOffset) : run.startOffset,
    };
    return { offset: run.startOffset, properties: a.charProps(at) };
  });
  const ids = [
    detail.paraProps.paraShapeId,
    detail.charProps.charShapeId,
    paragraph.paraShapeId,
    ...characters.map((c) => c.properties.charShapeId),
  ];
  if (
    !Number.isSafeInteger(style.id) ||
    style.id < 0 ||
    !ids.every((id) => Number.isSafeInteger(id) && Number(id) >= 0)
  )
    throw Error("스타일 실제 서식 참조를 확인할 수 없습니다.");
  if (
    runs.some(
      (run) =>
        characters.find((c) => c.offset === run.startOffset)?.properties
          .charShapeId !== run.charShapeId,
    )
  )
    throw Error("스타일 글자 서식 조회가 일치하지 않습니다.");
  if (binding.documentId !== a.documentId || binding.revision !== a.revision)
    throw Error("스타일 조회 대상 문서 또는 리비전이 변경되었습니다.");
  return {
    ...binding,
    target: structuredClone(p),
    style,
    paragraph,
    characters,
    defaults: { paragraph: detail.paraProps, character: detail.charProps },
    paragraphMatchesDefault:
      paragraph.paraShapeId === detail.paraProps.paraShapeId,
    characterReferences: [
      ...new Set(characters.map((c) => c.properties.charShapeId)),
    ],
    differingCharacterRuns: characters.filter(
      (c) => c.properties.charShapeId !== detail.charProps.charShapeId,
    ).length,
  };
}
export function applyStyleAt(
  a: RhwpAdapter,
  p: Position,
  id: number,
  resetDirect = false,
) {
  target(a, p);
  a.assertEditable(p);
  if (p.kind === "body") a.call("applyStyle", p.sec, p.para, id);
  else a.call("applyCellStyleByPath", p.sec, p.para, a.path(p), id, resetDirect);
  let actual = observeStyle(a, p);
  if (resetDirect) {
    // Body reset uses existing definition IDs. Cell reset is part of the
    // same Core operation as assignment to avoid reflowing the cell twice.
    if (p.kind === "body") {
      if (!actual.paragraphMatchesDefault)
        a.call("setParaShapeId", p.sec, p.para, actual.defaults.paragraph.paraShapeId);
      if (actual.differingCharacterRuns)
        a.call("setCharShapeId", p.sec, p.para, 0, Array.from(a.text(p)).length, actual.defaults.character.charShapeId);
    }
    actual = observeStyle(a, p);
    if (!actual.paragraphMatchesDefault || actual.differingCharacterRuns)
      throw Error("스타일 기본값 초기화가 실제 문단·글자 참조에 반영되지 않았습니다.");
  }
  if (actual.style.id !== id)
    throw Error("선택한 스타일 ID가 실제 문단에 반영되지 않았습니다.");
  return actual;
}

// HWPX runs refer to charPr, not to the name of a character style. Never
// relabel a paragraph or rewrite other runs that happen to share these IDs.
export function prepareCharacterStyle(a:RhwpAdapter, targets:{p:Position;end:number}[], id:number) {
  const shape = a.call("getStyleDetail",id).charProps.charShapeId;
  if (!Number.isSafeInteger(shape) || shape < 0) throw Error("잘못된 글자 스타일입니다.");
  const ranges = targets.flatMap(({p,end})=>{
    target(a,p);
    a.assertEditable(p);
    const start=a.textOffset(p), stop=a.textOffset(p,end);
    if (start >= stop) return [];
    const matches=()=>{
      const runs = p.kind==="body" ? a.readModel("getCharShapeRuns", p.sec, p.para, start, stop) :
        a.readModel("getCharShapeRunsInCellByPath", p.sec, p.para, a.path(p), start, stop);
      let next=start;
      for (const r of runs) {
        if (next!==r.startOffset || r.endOffset<=next || r.endOffset>stop)
          throw Error("글자 스타일 적용 범위 확인 실패");
        next=r.endOffset;
      }
      if (next!==stop) throw Error("글자 스타일 적용 범위 누락");
      return runs.every(r=>r.charShapeId===shape);
    };
    return [{p,start,stop,matches}];
  });
  if (!ranges.length) throw Error("스타일을 적용할 글자를 먼저 선택하세요.");
  const changed=ranges.filter(r=>!r.matches());
  if (!changed.length) return;
  return ()=>{
    for (const {p,start,stop,matches} of changed) {
      if (p.kind==="body") a.call("setCharShapeId",p.sec,p.para,start,stop,shape);
      else a.call("setCharShapeIdInCellByPath",p.sec,p.para,a.path(p),start,stop,shape);
      if (!matches()) throw Error("선택한 글자 서식이 적용되지 않았습니다.");
    }
  };
}
