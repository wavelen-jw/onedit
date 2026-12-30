import { sectionParagraphStart } from "./body-paragraph-owners.js";
import type { RhwpAdapter } from './adapter.js';
import { nested, paraIndex, type Position, type Props, type Command } from './model.js';
import type { FormatState } from './formatting.js';

export const horizontalParagraphBoundsPt = { min: -200, max: 1000 } as const;

export const paragraphAdjustmentGroup = '여백·들여쓰기 증감';
// Existing Ctrl+Shift+Backquote behavior: a fixed value, not a relative step.
export function hangingIndentCommand(): Command {
  return { type: 'paragraph', props: { indent: -2000 } };
}

export const paragraphAlignments = ['left', 'center', 'right', 'justify', 'distribute', 'split'] as const;
export function paragraphAlignmentCommand(alignment: typeof paragraphAlignments[number]): Command {
  return { type: 'paragraph', props: { alignment } };
}
export type ParagraphAdjustment = { metric: 'indent' | 'marginLeft' | 'marginRight'; direction: 1 | -1; steps?: number };
export function paragraphAdjustmentCommand(change: ParagraphAdjustment): Command {
  return { type: 'paragraph-relative', change: { ...change } };
}

const marginShortcuts = [
  { letter: 'e', functionKey: 'f5', change: { metric: 'marginLeft', direction: -1 } },
  { letter: 'g', functionKey: 'f6', change: { metric: 'marginLeft', direction: 1 } },
  { letter: 'd', functionKey: 'f7', change: { metric: 'marginRight', direction: 1 } },
  { letter: 'f', functionKey: 'f8', change: { metric: 'marginRight', direction: -1 } },
] as const;

export function paragraphMarginShortcut(binding: 'letter' | 'functionKey', key: string) {
  const match = marginShortcuts.find(row => row[binding] === key);
  return match && paragraphAdjustmentCommand(match.change);
}

export const paragraphAdjustmentItems = (['indent', 'marginLeft', 'marginRight'] as const).flatMap((metric, index) =>
  ([1, -1] as const).map(direction => ({ metric, direction,
    label: `${['첫 줄 들여쓰기', '왼쪽 여백', '오른쪽 여백'][index]} ${direction === 1 ? '늘리기 (+1pt)' : '줄이기 (−1pt)'}` })));

// getParaPropertiesAt rounds to 0.1px. The existing ParaShape parameter set
// exposes exact native values; never reconstruct a mixed paragraph from that display.
export function paragraphAdjustmentRaw(a: RhwpAdapter, p: Position): Props {
  a.validate(p);
  if(typeof a.doc.getParaShapeSet !== "function") throw Error("NOT_SUPPORTED: 정확한 문단 여백 조회 API가 없습니다.");
  if (nested(p)) throw Error('중첩 셀의 상대 여백 조절은 미검증입니다. 기존 문단 모양을 사용하세요.');
  let list = 0, para = p.para;
  if (p.kind === 'body') {
    para += sectionParagraphStart(a, p.sec);
  } else { list = a.list(p).listId; para = paraIndex(p); }
  return a.call('getParaShapeSet', list, para);
}

export function prepareParagraphAdjustment(a: RhwpAdapter, targets: {p: Position}[], change: ParagraphAdjustment,
  checkEditable: (p:Position)=>void = p=>a.assertEditable(p)) {
  if (!change || Object.keys(change).some(k => !['metric','direction','steps'].includes(k)) ||
      (change.steps !== undefined && (!Number.isSafeInteger(change.steps) || change.steps < 1 || change.steps > 1200)) ||
      !['indent','marginLeft','marginRight'].includes(change.metric) || ![1,-1].includes(change.direction))
    throw Error('문단 여백 증감 요청을 확인하세요.');
  const key = { indent: 'Indentation', marginLeft: 'LeftMargin', marginRight: 'RightMargin' }[change.metric];
  return targets.map(({p}) => {
    checkEditable(p);
    const old = paragraphAdjustmentRaw(a, p)[key];
    const min = horizontalParagraphBoundsPt.min * 200, max = horizontalParagraphBoundsPt.max * 200;
    const next = Number(old) + change.direction * (change.steps ?? 1) * 200; // Existing paragraph IR: 200 units/pt.
    if (typeof old !== 'number' || !Number.isSafeInteger(old) || old < min || old > max || next < min || next > max)
      throw Error('문단 여백 범위를 벗어나 선택 전체의 증감을 취소했습니다. 여백과 첫 줄 범위는 −200~1000pt입니다.');
    return { p, props: { [change.metric]: next }, key, expected: next };
  });
}

// A draft only. The shared dialog commits the chosen operation once, or discards it.
export function mountParagraphAdjustments(container: HTMLElement, state: FormatState) {
  const panel = document.createElement('div');
  panel.dataset.paragraphAdjustments = "";
  const note = document.createElement("p");
  note.textContent = "한 번 누르면 1pt씩 바뀝니다. 적용을 눌러야 문서에 반영됩니다.";
  panel.append(note);
  const controls = (["indent","marginLeft","marginRight"] as const).map((metric,i) => {
    const title = ["첫 줄","왼쪽 여백","오른쪽 여백"][i];
    const source = container.querySelector<HTMLInputElement>(`[name="${metric}"]`)!;
    const row = document.createElement("div"), caption = document.createElement("span");
    caption.textContent = title;
    const value = document.createElement("output"); value.dataset.adjustmentValue = metric;
    value.setAttribute("aria-label",title);
    const button = (delta:1|-1) => {
      const b = document.createElement("button"); b.type = "button";
      b.setAttribute("aria-label", title + (delta===1 ? " 늘리기" : " 줄이기"));
      b.textContent = delta === 1 ? "+" : "−";
      b.onclick = () => step(metric,source,delta);
      return b;
    };
    const less = button(-1), more = button(1);
    row.append(caption, less, value, more); panel.append(row);
    return {metric,source,value,less,more};
  });
  let mixed:ParagraphAdjustment["metric"]|undefined, offset = 0;
  function update() {
    for(const {metric,source,value,less,more} of controls){
      const blank = source.value === "";
      const delta = metric === mixed ? offset : 0;
      const pt = Number(source.value);
      value.value = blank ? (delta ? `각각 ${delta>0?"+":""}${delta}pt` : "각각 유지") : `${pt}pt`;
      const held = source.disabled || source.readOnly || source.validity.badInput ||
        !!mixed && mixed !== metric || blank && state[metric] !== undefined;
      less.disabled = held || (blank ? delta<=-1200 : pt-1<horizontalParagraphBoundsPt.min);
      more.disabled = held || (blank ? delta>=1200 : pt+1>horizontalParagraphBoundsPt.max);
    }
  }
  function step(metric:ParagraphAdjustment["metric"],source:HTMLInputElement,delta:1|-1) {
    if(!source.value) {
      offset += delta; mixed = offset ? metric : undefined;
      note.textContent = offset
        ? "값이 서로 달라 각 문단의 원래 값에서 조절합니다. 다른 설정은 적용 후 바꿀 수 있습니다."
        : "적용을 눌러야 문서에 반영됩니다.";
    } else {
      const next = Number((Number(source.value)+delta).toFixed(6));
      if(metric==="indent") {
        const mode=container.querySelector<HTMLSelectElement>("[name=firstLineKind]")!;
        const amount=container.querySelector<HTMLInputElement>("[name=firstLineAmount]")!;
        amount.value = String(Math.abs(next));
        mode.value = next < 0 ? "hanging" : next === 0 ? "normal" : "indent";
        mode.dispatchEvent(new Event("change",{bubbles:true}));
      } else {
        source.value = String(next); source.dispatchEvent(new Event("input",{bubbles:true}));
      }
    }
    update();
  }
  function bind() {
    for(const field of container.querySelectorAll<HTMLInputElement|HTMLSelectElement>(
      "[name=firstLineKind],[name=firstLineAmount],[name=marginLeft],[name=marginRight]")) {
      field.addEventListener("input",update);
      field.addEventListener("change",update);
    }
    update();
  }
  container.append(panel);
  return {panel, bind, read:():ParagraphAdjustment|undefined => {
    if (!offset || !mixed) return;
    return {metric:mixed, direction:offset>0?1:-1, steps:Math.abs(offset)};
  }};
}
