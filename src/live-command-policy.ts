// Admission is evaluated on both replicas. Never accept a native style ID,
// object address or post-commit witness from an editing socket.
import { validStyle } from './live-styles.js';
import { wholeBodySection } from './body-selection.js';
import { transferable, type TransferIntent } from './command-transfer.js';
import { validPayload } from './live-objects.js';
import type { ChangeRecord } from './edit-entities.js';
import type { RhwpAdapter } from './adapter.js';
import type { Props, Selection } from './model.js';
import { charKeys, paraKeys, metricKeys, validTabStop } from './formatting.js';
import type { Flow } from './live-flow.js';
import { hostText, type Action, type Model, type LiveCommand as Command } from './live-model.js';

export const structural = (record?: ChangeRecord) =>
  !!record && record.added + record.retired + record.moved > 0;
export const cellCommand = (c: TransferIntent) =>
  ['table-edit', 'table-split', 'clear-cells', 'table-object', 'cell', 'resize', 'cell-equal'].includes(
    c.type,
  );
export const enhanced = (op: Action, m: Model) =>
  op.type === 'edit' ||
  (op.type === 'write' ? !!op.format || !!op.members : m.commands.has(op.group) || m.batches.has(op.group));
export const refusal = '공동편집에서 이 명령을 적용할 수 없습니다.';
export const int = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;
export const only = (o: object, names: string[]) =>
  o && Object.getPrototypeOf(o) === Object.prototype && Object.keys(o).every((k) => names.includes(k));
const paragraphEdge = /^border(Left|Right|Top|Bottom)\.(color|width|type)$/;
const characterEdge = /^charBorder(Left|Right|Top|Bottom)\.(color|width|type)$/;
export function propsOk(props: Props, para = false) {
  if (!props || Object.getPrototypeOf(props) !== Object.prototype || !Object.keys(props).length) return false;
  return Object.entries(props).every(([key, v]) => {
    if (para && key === 'tabStops') return Array.isArray(v) && v.length <= 128 && v.every(validTabStop);
    if (para && /^borderGap[0-3]$/.test(key)) return int(v, 0, 32767);
    if (key === (para ? 'paragraphBackground' : 'characterBackground')) return color(v);
    if ((para ? paragraphEdge : characterEdge).test(key)) return edgeValue(key, v);
    if (!para && /^(ratios|spacings|relativeSizes|charOffsets)Language[0-6]$/.test(key))
      return /^(ratios|relativeSizes)/.test(key) ? int(v, 1, 200) : int(v, -100, 100);
    if (!para && metricKeys.some((k) => k === key))
      return (
        Array.isArray(v) &&
        v.length === 7 &&
        v.every((n) => (key === 'ratios' || key === 'relativeSizes' ? int(n, 1, 200) : int(n, -100, 100)))
      );
    if (!para && /^(fontFamily|fontLanguage[0-6])$/.test(key))
      return typeof v === 'string' && v.length > 0 && v.length <= 128 && !/[\u0000-\u001f<>"\\]/.test(v);
    if (para && key === 'spacingUnitScale') return v === 1;
    if (!(para ? paraKeys : charKeys).includes(key)) return false;
    if (key === 'alignment')
      return (
        typeof v === 'string' &&
        ['left', 'center', 'right', 'justify', 'distribute', 'split'].includes(String(v))
      );
    if (key === 'lineSpacingType')
      return typeof v === 'string' && ['Percent', 'Fixed', 'Minimum', 'SpaceOnly'].includes(String(v));
    if (key === 'lineSpacing')
      return int(v, 1, props.lineSpacingType && props.lineSpacingType !== 'Percent' ? 200000 : 1000);
    if (key === 'fontSize') return int(v, 100, 20000);
    if (key === 'underlineType')
      return typeof v === 'string' && ['None', 'Top', 'Bottom'].includes(String(v));
    if (key.endsWith('Color')) return typeof v === 'string' && /^(#[0-9a-f]{6}|none)$/i.test(v);
    if (['marginLeft', 'marginRight', 'indent', 'spacingBefore', 'spacingAfter'].includes(key))
      return int(v, -200000, 200000);
    if (['headType', 'numberingId', 'paraLevel', 'tabStops'].includes(key)) return false;
    if (['koreanBreakUnit', 'englishBreakUnit', 'verticalAlign'].includes(key)) {
      // The paragraph dialog sends numeric enums. Preserve older named values
      // and keep cell vertical alignment on its separate, narrower domain.
      if (!para) return false;
      if (typeof v === 'string') return /^[a-zA-Z]{1,24}$/.test(v);
      // This Core silently restores numeric English modes 1 and 2 to 0
      // on reopen. Never publish a command that breaks subsequent saves.
      if (key === 'englishBreakUnit') return v === 0;
      return int(v, 0, key === 'koreanBreakUnit' ? 1 : 3);
    }
    if (
      [
        'underlineShape',
        'strikeShape',
        'outlineType',
        'shadowType',
        'shadowOffsetX',
        'shadowOffsetY',
        'emphasisDot',
      ].includes(key)
    )
      return int(v, -100, 255);
    return typeof v === 'boolean';
  });
}

const color = (v: unknown) => typeof v === 'string' && /^(#[0-9a-f]{6}|none)$/i.test(v);
const edgeValue = (k: string, v: unknown) =>
  k.endsWith('color') ? v !== 'none' && color(v) : int(v, 0, k.endsWith('width') ? 15 : 3);
function cellStyle(c: Extract<Command, { type: 'cell' }>) {
  if (
    c.mergedVertical !== undefined &&
    (c.mergedVertical !== true ||
      c.cellScope ||
      c.borders ||
      !only(c.props, ['verticalAlign']) ||
      !int(c.props.verticalAlign, 0, 2))
  )
    return false;
  if (c.placement !== undefined && !only(c.placement, ['treatAsChar', 'pageBreak', 'textWrap'])) return false;
  if (c.cellScope !== undefined && c.cellScope !== 'block' && c.cellScope !== 'physical') return false;
  const b = c.borders;
  if (
    b &&
    (!only(b, ['edges', 'style', 'preset']) ||
      !Array.isArray(b.edges) ||
      b.edges.length > 6 ||
      !only(b.style, ['type', 'width', 'color']) ||
      !Object.entries(b.style).every(([k, v]) => edgeValue(k, v)))
  )
    return false;
  return (
    c.props &&
    Object.getPrototypeOf(c.props) === Object.prototype &&
    Object.entries(c.props).every(([k, v]) => {
      if (k === 'background') return color(v);
      if (k === 'applyInnerMargin') return typeof v === 'boolean';
      if (k === 'verticalAlign') return int(v, 0, 2);
      if (/^padding(Left|Right|Top|Bottom)$/.test(k)) return int(v, 0, 32767);
      return /^border(Left|Right|Top|Bottom|InsideH|InsideV)\.(type|color|width)$/.test(k) && edgeValue(k, v);
    })
  );
}
export function allowed(c: TransferIntent) {
  if (!transferable(c) || !validPayload(c)) return false;
  // Unlike the root/field grammar, these are the actual shared resource
  // limits and constraints on open-ended property dictionaries.
  switch (c.type) {
    case 'style':
    case 'style-manage':
      return validStyle(c,propsOk);
    case 'cell':
      return cellStyle(c);
    case 'paragraph-list':
      return !c.props || propsOk(c.props, true);
    case 'char':
    case 'paragraph':
      return propsOk(c.props, c.type === 'paragraph');
    case 'table-edit':
      return c.count === undefined || int(c.count, 1, 100);
    case 'table-split':
      return int(c.rows, 1, 16) && int(c.cols, 1, 16) && c.rows * c.cols > 1;
    case 'insert-table':
      return (
        int(c.rows, 1, 20) &&
        int(c.cols, 1, 20) &&
        c.rows * c.cols <= 100 &&
        (c.widthHu === undefined || int(c.widthHu, 1, 1000000))
      );
    case 'resize':
      return int(c.width, -1000000, 1000000) && int(c.height, -1000000, 1000000);
    default:
      return true;
  }
}
// A text splice can only operate inside one admitted flow. The ordinary
// editor owns page/column boundaries, whole-body deletion and longer ranges.
// This predicate is evaluated on both the sending and replaying documents.
export function requiresTransaction(
  a: RhwpAdapter,
  flow: Flow,
  c: Pick<TransferIntent, 'type'> & { backward?: boolean; text?: string },
  s: Selection,
) {
  const name = flow.name(s.focus),
    field = name && flow.byName.get(name);
  if (field && field.fragment && s.focus.kind === 'cell') {
    if (c.type === 'break' || (c.text && /[\r\n]/.test(c.text))) return true;
    if (s.kind === 'text' && s.anchor.kind === 'cell' && s.anchor.cellPara !== s.focus.cellPara) return true;
    if (c.type === 'delete' && s.kind === 'caret') {
      const index = flow.index(name!, s.focus);
      return c.backward
        ? s.focus.offset === 0 && index > 0
        : s.focus.offset === field.lengths[index] && index + 1 < field.starts.length;
    }
  }
  if (s.kind === 'text') {
    if (c.type === 'delete' && wholeBodySection(a, s)) return true;
    const key = flow.name(s.focus);
    return (
      !key ||
      key !== flow.name(s.anchor) ||
      Math.abs(flow.offset(key, s.focus) - flow.offset(key, s.anchor)) > 1024
    );
  }
  if (s.kind !== 'caret' || s.focus.kind !== 'body') return false;
  if (!name && hostText(c)) return true;
  if (c.type !== 'delete') return false;
  const p = s.focus;
  if (c.backward ? p.offset !== 0 : p.offset !== a.length(p)) return false;
  const adjacent = { ...p, para: p.para + (c.backward ? -1 : 1), offset: 0 };
  return flow.name(p) !== flow.name(adjacent);
}
// A structural replacement replays in separate native documents. Only the
// author knows their pending character style, just like an ordinary write.
export const usesTyping = (type: string) => type === 'insert' || type === 'break' || type === 'paste';
