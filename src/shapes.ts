import {hasDrawing,hasTextBox} from './core-model-reads.js';
import { HU_PER_CSS_PX } from "./layout-units.js";
import {objectPointsToHu} from "./object-size-inputs.js";
import {bodyParagraphOwners} from './body-paragraph-owners.js';
import { coreRuntimeHasCapability } from './core-runtime.js';
import type { RhwpAdapter } from './adapter.js';
import { copy, type Selection } from './model.js';

export type ShapeTarget = { sec: number; para: number; control: number; instanceId: number; scInstId?: number };
// Line color is the existing Core COLORREF/BGR integer; width is integer HU.
export type ShapeSize = { target: ShapeTarget; width: number; height: number; borderColor?: number; borderWidth?: number; lineType?: number; roundRate?: number; fillBgColor?: number; layout?: Record<string, string | number | boolean> };
// The existing rectangle renderer and HWPX parser/writer agree on these codes.
// Other stored codes remain readable and are never silently mapped to solid.
export const shapeLineTypes = [[0,'없음'],[1,'실선'],[2,'파선'],[3,'점선'],[4,'일점쇄선'],[5,'이점쇄선']] as const;
export function editableShapeLineType(p: Record<string, any>): boolean {
  return shapeLineTypes.some(([v])=>v===p.lineType) && Number.isInteger(p.borderAttr) &&
    p.borderAttr >= 0 && p.borderAttr <= 0xffffffff && (p.borderAttr & 0x3f) === p.lineType;
}

// The existing rectangle paint consumes radius percent up to the semicircle (50%).
// Larger stored values are not normalized back into the document by the UI.
export function editableShapeRoundRate(p: Record<string, any>) {
  return Number.isInteger(p.roundRate) && p.roundRate >= 0 && p.roundRate <= 50;
}

// getObjects identifies Control::Shape; never probe picture/OLE/table controls
// with a shape setter. Its paragraph index spans all sections.
export function shapeCatalog(a: RhwpAdapter) {
  const body = bodyParagraphOwners(a);
  const controls = a.readModel('getControls');
  return a.readModel('getObjects').filter(o => o.kind === 'shape').map(o => {
    const p = body[o.para];
    if (!p || !Number.isInteger(o.controlIndex)) throw Error('개체 위치를 확인할 수 없습니다.');
    const c = controls.find(c => c.list === 0 && c.para === o.para && c.controlIndex === o.controlIndex);
    if (!c || c.ctrlId !== 'gso') throw Error('개체 종류를 확인할 수 없습니다.');
    const props = a.readModel('getShapeProperties', p.sec, p.para, o.controlIndex);
    const target: ShapeTarget = { ...p, control: o.controlIndex, instanceId: props.instanceId, scInstId: props.scInstId };
    const reason = shapeReason(a, props, !!c.props?.Lock);
    const propertiesReason = shapeReason(a, props, !!c.props?.Lock, true);
    return { target, props, reason, propertiesReason, name: typeof props.tbVerticalAlign === 'string' ? '글상자' : Object.hasOwn(props, 'roundRate') ? '사각형' : '미지원 도형' };
  });
}

export function selectedBodyTextbox(a: RhwpAdapter, s: Selection) {
  if (s.kind !== 'object' || s.focus.kind !== 'body') return;
  return shapeCatalog(a).find(({name,target}) => name === '글상자' &&
    target.sec === s.focus.sec && target.para === s.focus.para && target.control === s.control);
}

export function textboxPaperOffsets(p: Record<string, any>) {
  if (p.treatAsChar || p.horzRelTo !== 'Paper' || p.vertRelTo !== 'Paper' ||
      p.horzAlign !== 'Left' || p.vertAlign !== 'Top' ||
      ![p.horzOffset, p.vertOffset].every(n => Number.isSafeInteger(n) && n >= 0)) return;
  return {horzOffset:p.horzOffset as number, vertOffset:p.vertOffset as number};
}

function shapeReason(a: RhwpAdapter, p: Record<string, any>, locked: boolean, properties = false) {
  if (locked || p.sizeProtect) return '보호된 개체의 크기는 변경할 수 없습니다.';
  // roundRate is returned only for Rectangle, including its textbox variant.
  // Groups/lines/curves and other unknown shapes retain their original content.
  if (!Object.hasOwn(p, 'roundRate')) return '현재는 본문의 일반 사각형 크기만 지원합니다.';
  if (Object.hasOwn(p, 'tbVerticalAlign')) {
    if (!coreRuntimeHasCapability(a.doc, 'textbox')) return '글상자 내부 폭 보존을 검증한 개발 Core가 아닙니다. 기존 글상자를 유지합니다.';
  }
  if (p.hasCaption && (!properties || !Object.hasOwn(p, 'tbVerticalAlign'))) return '캡션이 있는 개체는 보존만 지원합니다.';
  if (p.rotationAngle || p.horzFlip || p.vertFlip) return '회전·대칭 개체 크기 변경은 미지원입니다.';
  if (![p.instanceId, p.scInstId].every(Number.isSafeInteger) ||
      ![p.width, p.height].every(n => Number.isInteger(n) && n >= 200 && n <= 72000))
    return '개체 식별자 또는 크기가 지원 범위 밖입니다.';
  return '';
}

export function prepareShapeSize(a: RhwpAdapter, s: Selection, change: ShapeSize): (() => Selection) | undefined {
  const t = change.target;
  if (!t || ![t.sec, t.para, t.control, t.instanceId, t.scInstId].every(n => typeof n === "number" && Number.isSafeInteger(n) && n >= 0))
    throw Error('잘못된 개체 대상입니다.');
  if (Object.keys(change).some(k => !['target', 'width', 'height', 'borderColor', 'borderWidth', 'lineType', 'roundRate', 'fillBgColor', 'layout'].includes(k))) throw Error('지원하지 않는 개체 속성입니다.');
  if (!['caret','object'].includes(s.kind) || s.focus.kind !== 'body' || s.focus.sec !== t.sec || s.focus.para !== t.para || (s.kind === 'object' && s.control !== t.control))
    throw Error('본문 개체의 소유 문단에서 다시 선택하세요. 셀·범위 편집은 미지원입니다.');
  a.assertEditable(s.focus);
  const row = shapeCatalog(a).find(r => r.target.sec === t.sec && r.target.para === t.para && r.target.control === t.control);
  if (!row || row.target.instanceId !== t.instanceId || row.target.scInstId !== t.scInstId)
    throw Error('개체 대상이 변경되었습니다. 다시 여세요.');
  if (row.propertiesReason) throw Error(row.propertiesReason);
  if (!hasDrawing(row.props) || row.name === '글상자' && !hasTextBox(row.props))
    throw Error('개체 속성이 불완전합니다. 원본을 유지합니다.');
  const borderAttr = row.props.borderAttr;
  if (row.reason && (change.width !== row.props.width || change.height !== row.props.height))
    throw Error(row.reason);
  for (const n of [change.width, change.height])
    if (!Number.isInteger(n) || n < 200 || n > 72000) throw Error('개체 크기는 2~720pt 범위입니다.');
  if (hasTextBox(row.props) && change.width<=row.props.tbMarginLeft+row.props.tbMarginRight)
    throw Error('안쪽 여백을 제외하고 글을 넣을 공간이 남아야 합니다.');
  const props: Record<string, number | string | boolean> = {};
  if (change.width !== row.props.width) props.width = change.width;
  if (change.height !== row.props.height) props.height = change.height;
  for (const name of ['borderColor','borderWidth'] as const) if (change[name] !== undefined) {
    const value = change[name]!;
    if (row.name !== '글상자' || !Number.isInteger(row.props[name]) || row.props[name] < 0 ||
        row.props[name] > (name === 'borderColor' ? 0xffffff : 7200))
      throw Error('이 개체의 선 속성은 조회·변경 범위가 확인되지 않았습니다. 원본을 유지합니다.');
    if (!Number.isInteger(value) || value < 0 || value > (name === 'borderColor' ? 0xffffff : 7200))
      throw Error(name === 'borderColor' ? '선 색은 #RRGGBB로 입력하세요.' : '선 굵기는 0~25.4mm 범위입니다.');
    if (value !== row.props[name]) props[name] = value;
  }
  if (change.lineType !== undefined) {
    if (row.name !== '글상자' || !editableShapeLineType(row.props))
      throw Error('이 개체의 선 종류는 조회·변경 범위가 확인되지 않았습니다. 원본을 유지합니다.');
    if (!shapeLineTypes.some(([v])=>v===change.lineType)) throw Error('지원하는 선 종류를 선택하세요.');
    if (change.lineType !== row.props.lineType) props.lineType = change.lineType;
  }
  if (change.roundRate !== undefined) {
    if (row.name !== '글상자' || !editableShapeRoundRate(row.props))
      throw Error('이 개체의 곡률은 조회·변경 범위가 확인되지 않았습니다. 원본을 유지합니다.');
    if (!Number.isInteger(change.roundRate) || change.roundRate < 0 || change.roundRate > 50)
      throw Error('곡률은 0~50% 정수로 입력하세요.');
    if (change.roundRate !== row.props.roundRate) props.roundRate = change.roundRate;
  }
  if(change.fillBgColor!==undefined){
    if(row.name!=='글상자'||row.props.fillType!=='solid'||row.props.fillPatType!==-1||row.props.fillBgColor===undefined||!Number.isInteger(row.props.fillBgColor)||row.props.fillBgColor<0||row.props.fillBgColor>0xffffff)throw Error('무늬 없는 단색 글상자 배경만 변경합니다. 나머지 채우기는 원본을 유지합니다.');
    if(!Number.isInteger(change.fillBgColor)||change.fillBgColor<0||change.fillBgColor>0xffffff)throw Error('배경색은 #RRGGBB로 입력하세요.');
    if(change.fillBgColor!==row.props.fillBgColor)props.fillBgColor=change.fillBgColor;
  }
  if (change.layout && Object.keys(change.layout).length) {
    if (!hasTextBox(row.props)) throw Error('글상자의 위치와 여백만 변경할 수 있습니다.');
    const choices: Record<string, readonly string[]> = {
      vertRelTo: ['Paper', 'Page', 'Para'], horzRelTo: ['Paper', 'Page', 'Column', 'Para'],
      vertAlign: ['Top', 'Center', 'Bottom'], horzAlign: ['Left', 'Center', 'Right'],
      textWrap: ['Square','TopAndBottom','BehindText','InFrontOfText','Tight','Through'],
      tbVerticalAlign: ['Top', 'Center', 'Bottom'], captionDirection: ['Top', 'Bottom', 'Left', 'Right'],
    };
    for (const [key, value] of Object.entries(change.layout)) {
      if (key.startsWith('caption') && !row.props.hasCaption)
        throw Error('먼저 글상자에 캡션을 넣으세요.');
      if (Object.hasOwn(choices, key) && typeof value === 'string' && choices[key].includes(value)
        || ['treatAsChar', 'restrictInPage', 'captionIncludeMargin'].includes(key) && typeof value === 'boolean'
        || typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
          && (/^(outerMargin|tbMargin)(Left|Right|Top|Bottom)$/.test(key) || key === 'captionSpacing'
            ? value <= 32767 : ['vertOffset', 'horzOffset', 'captionWidth'].includes(key) && value <= 72000)) {
        if (row.props[key] !== value) props[key] = value;
        continue;
      }
      throw Error('지원 범위의 글상자 위치·여백·캡션 값을 입력하세요.');
    }
    const next = {...row.props, ...props};
    if (['tbMarginLeft', 'tbMarginRight', 'tbMarginTop', 'tbMarginBottom'].some(k => k in props)
        && (next.tbMarginLeft + next.tbMarginRight >= next.width
          || next.tbMarginTop + next.tbMarginBottom >= next.height))
      throw Error('안쪽 여백을 제외하고 글을 넣을 공간이 남아야 합니다.');
    // The existing Core caption setter addresses the current caption via hasCaption.
    if (Object.keys(props).some(key => key.startsWith('caption'))) props.hasCaption = true;
  }
  if (!Object.keys(props).length) return;
  return () => {
    a.call('setShapeProperties', t.sec, t.para, t.control, JSON.stringify(props));
    const after = a.readModel('getShapeProperties', t.sec, t.para, t.control);
    const expected = { ...row.props, ...props };
    // Native reflow may raise the requested frame to fit the measured content.
    const grew = row.name==='글상자' && Number.isSafeInteger(after.height) && after.height>expected.height;
    if(grew) expected.height=after.height;
    // lineType occupies only bits0..5; all cap/arrow/fill bits must stay exact.
    if (props.lineType !== undefined) expected.borderAttr = ((borderAttr & ~0x3f) | Number(props.lineType)) >>> 0;
    if (Object.entries(props).some(([k,v]) => after[k] !== v && !(grew && k==="height")) ||
        Object.keys(expected).some(k => JSON.stringify(expected[k]) !== JSON.stringify(after[k])))
      throw Error('개체 속성 변경 후 재조회 값이 일치하지 않습니다.');
    if (row.name==='글상자' || change.layout && Object.keys(change.layout).length) a.exportChecked();
    return copy(s);
  };
}

export type TextboxInsert = {
  width: number; height: number; inline?: true;
  paper?: { page: number; x: number; y: number };
};

function textboxHost(a: RhwpAdapter, s: Selection) {
  if (!coreRuntimeHasCapability(a.doc, 'textbox')) throw Error('글상자 저장 보존을 검증한 개발 Core가 아닙니다.');
  if (s.kind === 'table') {
    a.validate(s.focus);
    const position = {kind:'body', sec:s.focus.sec, para:s.focus.para, offset:0} as const;
    a.assertEditable(position);
    return position;
  }
  if (s.kind !== 'caret' || s.focus.kind !== 'body')
    throw Error('본문 입력 위치 또는 본문 표 개체를 선택하세요.');
  a.validate(s.focus);
  a.assertEditable(s.focus);
  return s.focus;
}

export function textboxInsertReason(a: RhwpAdapter, s: Selection): string {
  try {
    textboxHost(a,s);
    return '';
  } catch(error) { return String(error).replace(/^Error: /,''); }
}
export function shapeSizeHu(text: string): number {
  if (!/^(0|[1-9]\d*)(\.\d{1,2})?$/.test(text)) throw Error('크기는 소수 둘째 자리까지 pt 단위로 입력하세요.');
  const [whole, fraction=''] = text.split('.'), hu=Number(whole)*100+Number(fraction.padEnd(2,'0'));
  if (!Number.isSafeInteger(hu) || hu<200 || hu>72000) throw Error('개체 크기는 2~720pt 범위입니다.');
  return hu;
}
export function prepareTextboxInsert(a: RhwpAdapter, s: Selection, change: TextboxInsert): ()=>Selection {
  const selectedHost=copy(textboxHost(a,s));
  let p=selectedHost;
  if (!change || Object.keys(change).some(k=>!['width','height','inline','paper'].includes(k)) ||
      ![change.width,change.height].every(n=>Number.isSafeInteger(n)&&n>=200&&n<=72000) || change.width<=1020)
    throw Error('빈 글상자의 너비는 10.2pt 초과, 높이는 2~720pt로 입력하세요.');
  if(change.inline!==undefined&&change.inline!==true)throw Error('글상자의 글자처럼 취급 값이 올바르지 않습니다.');
  const paper=change.paper;
  const originalTable=s.kind==='table'?s.focus:undefined;
  if ((originalTable && !paper) || (paper && change.inline))
    throw Error('표 개체에서 글상자를 놓을 용지 위치를 선택하세요.');
  if (paper) {
    if (![paper.page,paper.x,paper.y].every(n=>Number.isSafeInteger(n)&&n>=0) ||
        Object.keys(paper).some(key=>!['page','x','y'].includes(key)) || paper.page >= a.pageCount)
      throw Error('글상자를 놓을 용지를 확인할 수 없습니다.');
    const dimensions=a.readLayout('getPageInfo',paper.page);
    if (paper.x+change.width>Math.round(dimensions.width*HU_PER_CSS_PX) ||
        paper.y+change.height>Math.round(dimensions.height*HU_PER_CSS_PX))
      throw Error('글상자 전체가 용지 안에 들어오게 놓으세요.');
    p=a.paperBodyAnchor(paper.page,paper.x/HU_PER_CSS_PX,paper.y/HU_PER_CSS_PX);
  }
  const before=shapeCatalog(a);
  const rootControl=originalTable && (originalTable.ancestors?.[0]?.controlIndex ?? originalTable.control);
  const tableProperties=rootControl === undefined ? undefined
    : a.readModel('getTableProperties', selectedHost.sec, selectedHost.para, rootControl);
  const nestedDimensions=originalTable?.ancestors?.length
    ? a.readLayout('getTableDimensionsByPath', selectedHost.sec, selectedHost.para, a.path(originalTable)) : undefined;
  return ()=>{
    const r=a.call('createShapeControl',JSON.stringify({sectionIdx:p.sec,paraIdx:p.para,charOffset:a.textOffset(p),shapeType:'textbox',width:change.width,height:change.height,treatAsChar:change.inline===true,textWrap:change.inline?'Square':'InFrontOfText',
      ...(paper?{paperTextbox:true,horzOffset:paper.x,vertOffset:paper.y}:{})}));
    if(r.ok!==true || r.paraIdx!==p.para || !Number.isSafeInteger(r.controlIdx)) throw Error('글상자 삽입 대상을 확인할 수 없습니다.');
    const rows=shapeCatalog(a), row=rows.find(v=>v.target.sec===p.sec&&v.target.para===r.paraIdx&&v.target.control===r.controlIdx);
    if(rows.length!==before.length+1 || !row || (!change.inline&&row.reason) || row.name!=='글상자' || row.props.width!==change.width || row.props.height!==change.height || row.props.treatAsChar!==(change.inline===true) || row.props.textWrap!==(change.inline?'Square':'InFrontOfText'))
      throw Error('삽입한 글상자의 종류·크기 재조회가 일치하지 않습니다.');
    if (paper && !originalTable) {
      if (row.props.horzOffset!==paper.x || row.props.vertOffset!==paper.y || a.rect(p).pageIndex!==paper.page)
        throw Error('글상자를 커서가 있는 쪽에 배치하지 못했습니다.');
    }
    if (paper && originalTable && rootControl !== undefined) {
      const sharesHost=p.sec===selectedHost.sec && p.para===selectedHost.para;
      const tableControl=rootControl+(sharesHost && r.controlIdx<=rootControl?1:0);
      const afterTable=a.readModel('getTableProperties',selectedHost.sec,selectedHost.para,tableControl);
      if (nestedDimensions !== undefined && originalTable.ancestors) {
        const target={...originalTable,
          ancestors:originalTable.ancestors.map((entry,i)=>i===0?{...entry,controlIndex:tableControl}:entry)};
        const dimensions=a.readLayout('getTableDimensionsByPath',selectedHost.sec,selectedHost.para,a.path(target));
        if (JSON.stringify(nestedDimensions)!==JSON.stringify(dimensions))
          throw Error('선택한 중첩 표의 구조를 보존할 수 없습니다.');
      }
      const ownerPage=a.rect(p).pageIndex;
      const ownerPaper=a.readLayout('getPageInfo',ownerPage);
      if (paper.x+change.width>Math.round(ownerPaper.width*HU_PER_CSS_PX) ||
          paper.y+change.height>Math.round(ownerPaper.height*HU_PER_CSS_PX))
        throw Error('본문이 속한 용지 안에 글상자 전체가 들어오게 놓으세요.');
      const controls=a.readModel('getPageControlLayout',ownerPage).controls??[];
      if (JSON.stringify(tableProperties)!==JSON.stringify(afterTable) || !row.props.allowOverlap ||
          row.props.horzOffset!==paper.x || row.props.vertOffset!==paper.y ||
          !controls.some((control:any)=>control.type==='shape'&&control.secIdx===p.sec&&
            control.paraIdx===p.para&&control.controlIdx===r.controlIdx))
        throw Error('삽입한 글상자 또는 기존 표의 배치가 일치하지 않습니다.');
    }
    // Only new user-placed frames receive padding. A small dragged frame
    // retains the native defaults so its usable size cannot collapse.
    if (paper && change.width >= 3600 && change.height >= 3000) {
      const padding={tbMarginLeft:800,tbMarginRight:800,tbMarginTop:500,tbMarginBottom:500};
      a.call('setShapeProperties',p.sec,p.para,r.controlIdx,JSON.stringify(padding));
      const actual=a.readModel('getShapeProperties',p.sec,p.para,r.controlIdx);
      if(Object.entries(padding).some(([key,value])=>actual[key]!==value) ||
         actual.width!==row.props.width || actual.horzOffset!==paper.x || actual.vertOffset!==paper.y)
        throw Error('글상자의 크기와 안쪽 여백을 확인할 수 없습니다.');
    }
    if (paper) return {kind:'caret',focus:{kind:'cell',textbox:true,sec:p.sec,para:p.para,
      control:r.controlIdx,cell:0,cellPara:0,offset:0}};
    return copy(s);
  };
}
