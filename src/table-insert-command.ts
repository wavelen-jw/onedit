import {htmlCellPaddingHu} from "./html-table-width.js";
import {insertCellTable} from "./cell-table-insert.js";
import {cellBlockTableInsertion, planTableInsertionBeforeObject} from "./table-insert-target.js";
import {paragraphAdjustmentRaw} from "./paragraph-adjustments.js";
import {RhwpAdapter} from "./adapter.js";
import {type Selection, type Position, type Command} from "./model.js";
export function applyTableInsertion(
  a: RhwpAdapter, command: Extract<Command, {type:"insert-table"}>, s: Selection, position: Position,
): Selection {
  const collapse = (focus: Position): Selection => ({kind:"caret", focus});
  let p = position;
  p = cellBlockTableInsertion(s) ?? p;
  const useEmptyBodyHost = command.useEmptyBodyHost === true;
  if (useEmptyBodyHost && (!command.inline || s.kind !== "caret" || p.kind !== "body" ||
      p.offset !== 0 || a.text(p) !== "" || p.para !== a.count(p) - 1))
    throw Error("생성할 표의 빈 본문 위치를 확인할 수 없습니다.");
  const object = s.kind === "table" ? planTableInsertionBeforeObject(a, s) : undefined;
  if (object) p = object.body;
  const width = command.widthHu;
  const tracks = command.htmlColumnWidthsHu;
  if (tracks && (!useEmptyBodyHost || tracks.length !== command.cols ||
      tracks.some(w => !Number.isSafeInteger(w) || w <= 2 * htmlCellPaddingHu) || tracks.reduce((sum,w)=>sum+w,0) !== width))
    throw Error("표의 열 너비와 전체 너비가 일치하지 않습니다.");
  if (width !== undefined && (!command.inline || p.kind !== "body" || !Number.isSafeInteger(width) || width <= 0))
    throw Error("본문의 글자처럼 취급하는 표에 유효한 너비를 지정하세요.");
  if(p.kind==='cell')return collapse(insertCellTable(a,p,command.rows,command.cols));
  if (p.kind !== "body") throw Error("새 표는 본문에 삽입하세요.");
  // Both local and shared insertion use the same rollback boundary. Check
  // the actual text left on both sides of a new, plain body host here, not
  // in a collaboration-only reconstruction of the paragraph list.
  const original = !object && !useEmptyBodyHost && a.textOffset(p) === p.offset ? a.text(p) : undefined;
  const count = a.count(p);
  let host: Position = p;
  let colWidths: number[] | undefined;
  let frameWidth = 0;
  if (command.inline) {
    const sectionStart = Array.from({length:p.sec},
      (_,sec) => a.readStructural("getParagraphCount",sec)).reduce((sum,count) => sum+count,0);
    const controls = a.readModel("getControls");
    const hasObjectOrField = controls.some(c => c.list===0 && c.para===sectionStart+p.para && c.ctrlId!=="secd" && c.ctrlId!=="cold");
    if (useEmptyBodyHost && hasObjectOrField)
      throw Error("개체나 필드가 있는 문단에는 생성할 표를 넣을 수 없습니다.");
    if (width !== undefined) {
      const sectionEnd = sectionStart + a.readStructural("getParagraphCount",p.sec);
      const columnDefinitions = controls.filter(c => c.list===0 && c.para>=sectionStart && c.para<sectionEnd && c.ctrlId==="cold");
      const page = a.readModel("getPageDef",p.sec), columns = a.call("getColumnDef",p.sec);
      const para = paragraphAdjustmentRaw(a,p);
      const [left,right,indent] = [para.LeftMargin,para.RightMargin,para.Indentation];
      if (columnDefinitions.length>1 || !columns.sameWidth || columns.columnType!==0 ||
          !Number.isSafeInteger(columns.columnCount) || columns.columnCount<1 ||
          ![page.width,page.marginLeft,page.marginRight,page.marginGutter,columns.spacing,left,right]
            .every(value => typeof value==="number" && Number.isSafeInteger(value) && value>=0) ||
          typeof indent!=="number" || !Number.isSafeInteger(indent) || typeof left!=="number" || typeof right!=="number")
        throw Error("현재 단 또는 문단의 가용 너비를 확인할 수 없습니다. 기본 너비를 사용하세요.");
      const textWidth = page.width-page.marginLeft-page.marginRight-page.marginGutter;
      const columnWidth = Math.floor((textWidth-(columns.columnCount-1)*columns.spacing)/columns.columnCount);
      frameWidth = columnWidth-Math.ceil((left+right+Math.max(0,indent))/2);
      if (width>frameWidth || width<command.cols)
        throw Error("지정한 표 너비가 현재 문단에 맞지 않습니다.");
      const each = Math.floor(width/command.cols), remainder = width%command.cols;
      colWidths = tracks ?? Array.from({length:command.cols},(_,i)=>each+(i<remainder?1:0));
    }
    if (object) {
      host = object.makeHost();
    } else if (!hasObjectOrField && !useEmptyBodyHost) {
      // The table owns its own paragraph. Split at the caret to keep the
      // text on each side, including the empty side at a paragraph edge.
      host = a.split(p);
      a.split(host);
    }
  }
  const r = command.inline
    ? a.call(
        "createTableEx",
        JSON.stringify({
          sectionIdx: p.sec,
          paraIdx: host.para,
          charOffset: a.textOffset(host),
          rowCount: command.rows,
          colCount: command.cols,
          treatAsChar: true,
          colWidths,
        }),
      )
    : a.call(
        "createTable",
        p.sec,
        p.para,
        p.offset,
        command.rows,
        command.cols,
      );
  if (original !== undefined && a.count(p) === count + 2 && r.paraIdx === p.para + 1) {
    const prefix=a.text({...p,offset:0}),suffix=a.text({...p,para:p.para+2,offset:0});
    if (prefix+suffix !== original || [...prefix].length !== p.offset)
      throw Error("표 앞뒤의 원문을 보존할 수 없습니다.");
  }
  if (colWidths) {
    const table = a.readModel("getTableProperties",p.sec,r.paraIdx,r.controlIdx);
    if (table.tableWidth!==width ||
        ![table.outerLeft,table.outerRight].every(value=>Number.isSafeInteger(value)&&value>=0) ||
        table.tableWidth+table.outerLeft+table.outerRight>frameWidth)
      throw Error("표의 바깥 여백을 포함한 너비가 현재 문단에 맞지 않습니다.");
    if (tracks) {
      const padding = JSON.stringify({applyInnerMargin:true, paddingLeft:htmlCellPaddingHu,
        paddingRight:htmlCellPaddingHu, paddingTop:htmlCellPaddingHu, paddingBottom:htmlCellPaddingHu});
      for (let cell=0;cell<command.rows*command.cols;cell++)
        a.call("setCellProperties",p.sec,r.paraIdx,r.controlIdx,cell,padding);
    }
    for (let col=0;col<colWidths.length;col++) {
      const cell = a.readModel("getCellProperties",p.sec,r.paraIdx,r.controlIdx,col);
      if (cell.width!==colWidths[col] ||
          ![cell.paddingLeft,cell.paddingRight].every(value=>Number.isSafeInteger(value)&&value>=0) ||
          cell.width<=cell.paddingLeft+cell.paddingRight)
        throw Error("지정한 너비가 셀의 안쪽 여백보다 작습니다.");
    }
  }
  return collapse({
    kind: "cell",
    sec: p.sec,
    para: r.paraIdx,
    control: r.controlIdx,
    cell: 0,
    cellPara: 0,
    offset: 0,
  });
}
