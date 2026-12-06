import { displayed, toCoreParagraph } from './formatting.js';
import { lineSpacingBounds, lineSpacingMode } from './line-spacing.js';
import type { RhwpAdapter } from './adapter.js';
import { nested, paraIndex, withPara, samePosition, type Position, type Props, type Selection } from './model.js';
import { wordPosition } from './word-navigation.js';
import { paragraphPosition } from './paragraph-navigation.js';
import { listPlan } from './paragraph-lists.js';
import type { StyleRow } from './style-definitions.js';
import { styleAt } from './style-observation.js';

// Existing list/caret queries only; no virtual scalar or cross-owner fallback.
export function wordAcrossPosition(a: RhwpAdapter,p: Position,direction: -1|1,
    boundary: 'paragraph'|'skip-breaks'|'stop-at-breaks'='paragraph'): Position {
  const local=wordPosition(a,p,direction,boundary==='stop-at-breaks');
  const skipParagraphEnd=boundary==='skip-breaks';
  const skipsEnd=skipParagraphEnd&&direction>0&&local.offset===a.length(p);
  if(!samePosition(local,p)&&!skipsEnd)return local;
  const at=paraIndex(p)+direction;
  if(at<0||at>=a.count(p))return local;
  const start=paragraphPosition(a,p,direction);
  const target=direction>0?start:{...withPara(p,at),offset:a.length(start)};
  // Validate the preceding paragraph through the same Core word oracle.
  const word=wordPosition(a,target,direction);
  a.validate(target);
  return skipParagraphEnd&&direction<0?word:target;
}
type ParagraphStep = { p: Position; props: Props } | { p: Position; styleId: number; paragraphShapeId: number };

function outlineStyle(rows: StyleRow[], level: number): StyleRow | undefined {
  const name = level < 0 ? '바탕글' : `개요 ${level + 1}`;
  const englishName = level < 0 ? 'Normal' : `Outline ${level + 1}`;
  const matches = rows.filter(row => row.type === 0 && (row.name === name || row.englishName === englishName));
  return matches.length === 1 ? matches[0] : undefined;
}

export function paragraphStepPlan(a:RhwpAdapter,targets:{p:Position}[],type:'list-level'|'line-spacing-step',direction:-1|1,
  checkEditable:(p:Position)=>void=p=>a.assertEditable(p)) {
  const catalog=type==='list-level'?a.paragraphListCatalog():undefined;
  let styles: StyleRow[] | undefined;
  const rows=targets.map(({p}) => {
    checkEditable(p);
    return {p, raw:a.paraProps(p)};
  });
  const containsList=type==='list-level' && rows.some(({raw}) => raw.headType !== 'None');
  const plan: ParagraphStep[] = [];
  for (const {p,raw} of rows) {
    if (type==='list-level') {
      const childCell = nested(p);
      if (childCell && (direction !== 1 || (raw.headType !== 'None' && raw.headType !== 'Outline')))
        throw Error('중첩 셀에서는 한 수준 감소로만 개요를 변경할 수 있습니다.');
      if (raw.headType === 'Bullet' ||
          (raw.headType === 'None' && (direction < 0 || containsList))) continue;
      if (!['None', 'Number', 'Outline'].includes(String(raw.headType)))
        throw Error('문단 번호 수준을 조회할 수 없습니다.');
      const level = raw.headType === 'None' ? -1 : Number(raw.paraLevel);
      if (rows.length > 1 && level === 0 && direction < 0) continue;
      if (!Number.isSafeInteger(level)) throw Error('문단 번호 수준을 조회할 수 없습니다.');
      const next = level + direction;
      if (next < -1 || next > 6) continue;
      // A named outline style supplies the full paragraph shape, not just the level.
      if (!childCell && (raw.headType === 'None' || (raw.headType === 'Outline' && raw.numberingId === 0))) {
        styles ??= a.call<StyleRow[]>('getStyleList');
        if (level < 0 || outlineStyle(styles, level)?.id === styleAt(a, p).id) {
          const style = outlineStyle(styles, next);
          if (!style) throw Error('변경할 개요 스타일을 문서에서 하나로 확인할 수 없습니다.');
          const {paraProps} = a.call<{paraProps: Props}>('getStyleDetail', style.id);
          if (paraProps.paraShapeId !== style.paraShapeId ||
              paraProps.headType !== (next < 0 ? 'None' : 'Outline') ||
              (next >= 0 && (paraProps.paraLevel !== next || paraProps.numberingId !== 0)))
            throw Error('문서의 개요 스타일과 수준 정의가 일치하지 않습니다.');
          plan.push({p, styleId: style.id, paragraphShapeId: style.paraShapeId});
          continue;
        }
      }
      if (next < 0) continue;
      const change = childCell && level === -1 ? {mode: 'Outline' as const, level: next} : {level: next};
      const {props} = listPlan(raw, change, catalog!);
      if (Object.keys(props).length) plan.push({p, props});
      continue;
    }
    const mode = lineSpacingMode(raw.lineSpacingType);
    if (!mode) throw Error('줄 간격 방식을 확인할 수 없습니다.');
    const [spacingType, , unit] = mode;
    if (unit === 'pt' && !Number.isSafeInteger(raw.lineSpacingUnits))
      throw Error('줄 간격의 원본 값을 확인할 수 없습니다.');
    const current = displayed('paragraph', raw).lineSpacing;
    if (typeof current !== 'number' || !Number.isFinite(current))
      throw Error('현재 줄 간격 값을 확인할 수 없습니다.');
    const next = current + direction * (unit === '%' ? 10 : 1);
    const maximum = unit === '%' ? 500 : lineSpacingBounds.max;
    if (next < lineSpacingBounds.min || next > maximum)
      throw Error('줄 간격 범위를 벗어나 선택 전체의 변경을 취소했습니다.');
    plan.push({p, props: toCoreParagraph({lineSpacingType: spacingType, lineSpacing: next})});
  }
  return plan;
}
export function textSelection(s:Selection) {
  if(s.kind!=='caret'&&s.kind!=='text')throw Error('본문·셀 텍스트 커서/선택에서 사용하세요. 기존 선택은 유지합니다.');
  return s;
}
