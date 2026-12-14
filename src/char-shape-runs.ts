import type { RhwpAdapter } from "./adapter.js";
import type { Position } from "./model.js";

export type ShapeRun = { startOffset: number; endOffset: number; charShapeId: number };

export function shapeRuns(a: RhwpAdapter, p: Position, from: number, to: number): ShapeRun[] {
  return p.kind === "body"
    ? a.readModel("getCharShapeRuns", p.sec, p.para, from, to)
    : a.readModel("getCharShapeRunsInCellByPath", p.sec, p.para, a.path(p), from, to);
}

export function restoreShapeRuns(a: RhwpAdapter, p: Position, runs: ShapeRun[]) {
  const from = runs[0].startOffset, to = runs.at(-1)!.endOffset;
  if (JSON.stringify(shapeRuns(a, p, from, to)) === JSON.stringify(runs)) return;
  const json = JSON.stringify(runs);
  if (p.kind === "body")
    a.call("setCharShapeRuns", p.sec, p.para, from, to, json);
  else
    a.call("setCharShapeRunsInCellByPath", p.sec, p.para, a.path(p), from, to, json);
  if (JSON.stringify(shapeRuns(a, p, from, to)) !== json)
    throw Error("글자 서식 복원 결과를 확인할 수 없습니다.");
}
