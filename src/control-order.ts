import type { RhwpAdapter } from "./adapter.js";
import type { CoreLayoutResults } from "./adapter-core.js";
import { bodyParagraphOwners } from "./body-paragraph-owners.js";

type CycleEntry = CoreLayoutResults["getObjectCycle"][number];
type Drawing = Pick<CycleEntry, "para" | "controlIndex" | "z">;
export type OrderPlan = { moved: boolean; changes: Drawing[] };
const commands = {
  stepForward: ["planStepForward", "stepForward"],
  stepBackward: ["planStepBackward", "stepBackward"],
  front: ["planMoveFront", "moveFront"],
  back: ["planMoveBack", "moveBack"],
} as const;
export type OrderAction = keyof typeof commands;

const ownerKey = (item: Drawing) => `${item.para}:${item.controlIndex}`;
const readCycle = (adapter: RhwpAdapter) => adapter.readLayout("getObjectCycle");

/** The native cycle uses document-global body paragraphs. The caret and the
 * destination use section-local coordinates, even for tables. Only navigation
 * uses this sorted view. Never reorder the native snapshot used for readback. */
export function adjacentBodyControl(
  adapter: RhwpAdapter,
  focus: { sec: number; para: number },
  control: number,
  backward: boolean,
) {
  const positions = bodyParagraphOwners(adapter);
  const current = positions.findIndex((p) => p.sec === focus.sec && p.para === focus.para);
  const rows = readCycle(adapter)
    .slice()
    .sort((a, b) => a.page - b.page || a.z - b.z || a.para - b.para || a.controlIndex - b.controlIndex);
  const at = rows.findIndex((row) => row.para === current && row.controlIndex === control);
  if (at < 0) throw Error("현재 본문 개체의 소유 경로를 확인할 수 없습니다.");
  const row = rows[(at + (backward ? -1 : 1) + rows.length) % rows.length];
  const owner = positions[row.para];
  if (!owner) throw Error("다음 개체의 본문 소유자가 없습니다.");
  return { row, owner };
}

/** Imported objects can tie. Project the Core plan onto the exact owners, not
 * onto a sorting rank. Keep the original order, page and peer properties. */
export function projectObjectOrder(cycle: readonly CycleEntry[], changes: readonly Drawing[]) {
  const replacements = new Map(changes.map((item) => [ownerKey(item), item.z]));
  const seen = new Set<string>();
  const invalid = () => Error("개체의 순서 변경 대상을 확인할 수 없습니다.");
  if (replacements.size !== changes.length) throw invalid();
  const desired = cycle.map((item) => {
    const key = ownerKey(item);
    if (!replacements.has(key)) return item;
    if (seen.has(key)) throw invalid();
    seen.add(key);
    return { ...item, z: replacements.get(key)! };
  });
  if (seen.size !== replacements.size) throw invalid();
  return desired;
}

/** Planning is read-only. The returned mutation and its readback run in the
 * caller's existing transaction, before checking all other control properties. */
export function prepareObjectOrder(adapter: RhwpAdapter, root: number, control: number, action: OrderAction) {
  const [planAction, moveAction] = commands[action];
  const plan = adapter.call("setControlZOrderAt", root, control, planAction);
  if (!plan.moved) return;
  const desired = projectObjectOrder(readCycle(adapter), plan.changes);
  return () => {
    adapter.call("setControlZOrderAt", root, control, moveAction);
    if (JSON.stringify(readCycle(adapter)) !== JSON.stringify(desired))
      throw Error("개체 순서 재조회가 요청과 다릅니다.");
  };
}
