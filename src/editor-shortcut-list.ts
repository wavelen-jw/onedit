import { relativeCharacterMenuItems } from "./character-increments.js";
import { sequenceHint } from "./editor-key-sequence.js";
import { hancomColorKeys } from "./hancom-key-links.js";
import type { ShortcutResultRow } from "./shortcut-reference-data.js";

type CurrentShortcut = {
  id: string;
  name: string;
  group: string;
  keys: string;
  context: string;
  note?: string;
  macKeys?: string;
  windowsOnly?: boolean;
  state?: "브라우저 제한" | "사용 중지";
  references?: string[];
};
const sequence = sequenceHint;
const browserNewWindow = "일반 Chrome 탭은 Ctrl+N을 새 창에 사용합니다. 표시된 Alt 또는 Ctrl+; 조합을 사용하세요.";
const browserSearch = "브라우저가 Ctrl+K를 주소창 검색에 사용하면 Alt+K 조합을 사용하세요.";
const tableCreation = sequence("Ctrl+N", "T") + " / Alt+N+T";
const tableCreationNote = "Chrome에서 Ctrl+N이 새 창을 열면 Alt와 N을 누른 채 T를 누르세요.";
const bodyCaret = "본문 커서";
const cellCaret = "셀 텍스트 커서";
const cellBlock = "F5 셀 블록";
const tableObject = "표 전체 선택";
const text = "본문 또는 셀 텍스트";

const colorNames = ["검정", "빨강", "파랑", "자주", "초록", "노랑", "청록", "흰색"];
const colors = hancomColorKeys.map(([key], index): CurrentShortcut => ({
  id: "color-" + key.toLowerCase(), name: colorNames[index] + " 글자색", group: "서식",
  keys: sequence("Ctrl+M", key), context: text,
  references: ["HK" + (191 + index), "W" + (110 + index)],
}));

export const editorShortcutList: readonly CurrentShortcut[] = [
  {id:"open", name:"열기", group:"파일", keys:"Ctrl+O / Alt+O", macKeys:"Command+O / Option+O", context:"편집 화면", references:["HK036"]},
  {id:"save", name:"저장", group:"파일", keys:"Ctrl+S / Alt+S", macKeys:"Command+S / Option+S", context:"편집 화면", references:["HK037","W031"]},
  {id:"save-as", name:"다른 이름으로 저장", group:"파일", keys:"Ctrl+Shift+S / Alt+V", macKeys:"Command+Shift+S / Option+V", context:"편집 화면", note:"셀 블록에서는 Alt+V로 엽니다.", references:["HK038"]},
  {id:"print", name:"인쇄", group:"파일", keys:"Ctrl+P / Alt+P", macKeys:"Command+P / Option+P", context:"편집 화면", note:"브라우저 인쇄 창", references:["HK040","HK275","W033"]},
  {id:"document-info", name:"문서 정보", group:"파일", keys:[sequence("Ctrl+Q","I"),sequence("Ctrl+Q","D")].join(" / "), context:"편집 화면", references:["HK039"]},
  {id:"screen-start", name:"화면 첫 줄로", group:"편집", keys:"Ctrl+Home", context:"Windows · "+text, windowsOnly:true, references:["HK019","W017"]},
  {id:"screen-end", name:"화면 끝줄로", group:"편집", keys:"Ctrl+End", context:"Windows · "+text, windowsOnly:true, references:["HK020","W018"]},
  {id:"undo", name:"되돌리기", group:"편집", keys:"Ctrl+Z", macKeys:"Command+Z", context:"편집 화면", references:["HK054","W034"]},
  {id:"redo", name:"다시 실행", group:"편집", keys:"Ctrl+Y / Ctrl+Shift+Z", macKeys:"Command+Y / Command+Shift+Z", context:"편집 화면", references:["HK055","W035"]},
  {id:"copy", name:"복사", group:"편집", keys:"Ctrl+C", macKeys:"Command+C", context:"텍스트·셀 블록·개체 선택", references:["HK057","HK126","HK252","HK305","W037","W081","W148"]},
  {id:"copy-block", name:"셀 블록·개체 복사", group:"편집", keys:"Ctrl+Insert", context:"셀 블록·개체 선택", note:"텍스트에서는 개요 번호 적용·해제"},
  {id:"cut", name:"잘라내기", group:"편집", keys:"Ctrl+X / Shift+Delete", macKeys:"Command+X / Shift+Delete", context:"텍스트·셀 블록·개체 선택", references:["HK056","HK125","HK251","W036","W080","W147"]},
  {id:"paste", name:"붙여넣기", group:"편집", keys:"Ctrl+V / Shift+Insert", macKeys:"Command+V / Shift+Insert", context:"본문 또는 셀", references:["HK058","HK273","W038","W082","W149"]},
  {id:"paste-text", name:"텍스트만 붙여넣기", group:"편집", keys:"Ctrl+Shift+V", macKeys:"Command+Shift+V", context:"본문 또는 셀 블록", note:"셀 커서에서는 우클릭의 텍스트만 붙이기를 사용하세요."},
  {id:"paste-special", name:"골라 붙이기", group:"편집", keys:"Ctrl+Alt+V", context:"편집 화면", references:["HK059"]},
  {id:"all", name:"전체 선택", group:"편집", keys:"Ctrl+A", macKeys:"Command+A", context:"편집 화면", references:["HK064","W049"]},
  {id:"block", name:"본문 블록 선택", group:"편집", keys:"F3", context:"본문", note:"반복해서 누르면 낱말·문단·문서 전체를 차례로 선택합니다.", references:["HK065","W050"]},
  {id:"find", name:"찾기", group:"편집", keys:"Ctrl+F / F2 / "+sequence("Ctrl+Q","F"), macKeys:"Command+F / F2 / "+sequence("Ctrl+Q","F"), context:"편집 화면", references:["HK073","W041"]},
  {id:"replace", name:"찾아 바꾸기", group:"편집", keys:"Ctrl+H / Ctrl+F2 / "+sequence("Ctrl+Q","A"), macKeys:"Command+Shift+H / Ctrl+F2 / "+sequence("Ctrl+Q","A"), context:"편집 화면", references:["HK074","W042"]},
  {id:"find-previous", name:"거꾸로 찾기", group:"편집", keys:sequence("Ctrl+Q","L"), context:"편집 화면", note:"이전 검색어가 없으면 찾기 창을 엽니다.", references:["HK076","W044"]},
  {id:"goto", name:"쪽 찾아가기", group:"편집", keys:"Alt+G", context:"편집 화면", references:["HK077"]},
  {id:"paragraph-marks", name:"문단 부호 표시·숨기기", group:"보기", keys:sequence("Ctrl+G","T"), context:"편집 화면", state:"브라우저 제한", note:"Chrome에서 Ctrl+G+T는 새 탭을 엽니다. Ctrl+G를 뗀 뒤 T를 누르세요.", references:["HK081","W067"]},
  {id:"control-codes", name:"조판 부호 표시·숨기기", group:"보기", keys:sequence("Ctrl+G","C"), context:"편집 화면", references:["HK082","W066"]},
  {id:"fit-page", name:"쪽 맞춤", group:"보기", keys:sequence("Ctrl+G","P"), context:"편집 화면", references:["HK083","W063"]},
  {id:"fit-width", name:"폭 맞춤", group:"보기", keys:sequence("Ctrl+G","B")+" / "+sequence("Ctrl+G","W"), macKeys:sequence("Ctrl+G","W"), context:"편집 화면", references:["HK084","W064"]},
  {id:"actual-size", name:"화면 100%", group:"보기", keys:sequence("Ctrl+G","Q"), context:"편집 화면", references:["HK085","W065"]},
  {id:"full-screen", name:"전체 화면", group:"보기", keys:sequence("Ctrl+G","Z"), context:"편집 화면", note:"브라우저가 전체 화면 진입을 허용할 때 동작합니다.", references:["HK088"]},
  {id:"textbox", name:"글상자 넣기", group:"입력", keys:[sequence("Ctrl+;","B"),sequence("Alt+N","B"),sequence("Ctrl+N","B")].join(" / "), context:bodyCaret, state:"브라우저 제한", note:browserNewWindow, references:["HK109","W073"]},
  {id:"picture", name:"그림 넣기", group:"입력", keys:[sequence("Ctrl+;","I"),sequence("Alt+N","I"),sequence("Ctrl+N","I")].join(" / "), context:bodyCaret, state:"브라우저 제한", note:browserNewWindow, references:["HK108","W072"]},
  {id:"footnote", name:"각주 넣기", group:"입력", keys:sequence("Alt+N","N")+" / "+sequence("Ctrl+N","N"), context:bodyCaret, state:"브라우저 제한", note:browserNewWindow, references:["HK106","W069"]},
  {id:"endnote", name:"미주 넣기", group:"입력", keys:sequence("Alt+N","E")+" / "+sequence("Ctrl+N","E"), context:bodyCaret, state:"브라우저 제한", note:browserNewWindow, references:["HK107","W070"]},
  {id:"character-map", name:"문자표", group:"입력", keys:"Ctrl+F10", macKeys:"Command+F10", context:text, references:["HK274","W068"]},
  {id:"fixed-space", name:"고정폭 빈칸", group:"입력", keys:sequence("Ctrl+;","Space"), context:text, references:["HK326"]},
  {id:"equation", name:"수식 편집기", group:"입력", keys:"Ctrl+N,M / Alt+N,M", context:bodyCaret, state:"사용 중지", note:"새 수식 편집기 진입은 사용 중지 상태입니다.", references:["HK110"]},
  {id:"character-format", name:"글자 모양", group:"서식", keys:"Alt+L", macKeys:"Command+L / Option+L", context:text, references:["HK276","HK307","W090"]},
  {id:"paragraph-format", name:"문단 모양", group:"서식", keys:"Alt+T", context:text, references:["HK277","HK308","W091"]},
  {id:"format-copy", name:"모양 복사·붙이기", group:"서식", keys:"Ctrl+Alt+C / Alt+C", macKeys:"Option+C / Ctrl+Alt+C", context:"원본 커서 / 대상 텍스트·셀 블록", references:["HK060","W039"]},
  {id:"bold", name:"진하게", group:"서식", keys:"Ctrl+B / Alt+Shift+B", macKeys:"Command+B / Option+Shift+B", context:text},
  {id:"italic", name:"기울임", group:"서식", keys:"Ctrl+I / Alt+Shift+I", macKeys:"Command+I", context:text},
  {id:"underline", name:"밑줄", group:"서식", keys:"Ctrl+U / Alt+Shift+U", macKeys:"Command+U", context:text},
  ...relativeCharacterMenuItems.map(({id, label, shortcut, command}) => {
    const {metric, direction} = command.change;
    const alternate = metric === "fontSize" ? (direction > 0 ? "Ctrl+]" : "Ctrl+[") : undefined;
    return {id, name:label, group:"서식", context:text,
      keys:alternate ? shortcut + " / " + alternate : shortcut};
  }),
  {id:"number-pattern", name:"문단 번호 모양", group:"서식", keys:[sequence("Alt+K","N"),sequence("Ctrl+;","N"),sequence("Ctrl+K","N")].join(" / "), context:text, state:"브라우저 제한", note:browserSearch, references:["HK163","HK279","W092"]},
  {id:"outline-pattern", name:"개요 번호 모양", group:"서식", keys:sequence("Alt+K","O")+" / "+sequence("Ctrl+K","O"), context:text, state:"브라우저 제한", note:browserSearch, references:["HK170"]},
  {id:"indent", name:"빠른 내어쓰기", group:"서식", keys:"Shift+Tab / Ctrl+Shift+`", macKeys:"Shift+Tab / Command+Shift+`", context:text, note:"커서 위치를 기준으로 다음 줄을 맞춥니다.", references:["HK269","W164"]},
  ...colors,
  {id:"paper", name:"편집 용지", group:"쪽", keys:"F7", context:bodyCaret, note:"F5 셀 블록에서 F7은 칸 전체 선택", references:["HK045","W032"]},
  {id:"header-footer", name:"머리말·꼬리말", group:"쪽", keys:[sequence("Ctrl+;","H"),sequence("Alt+N","H"),sequence("Ctrl+N","H")].join(" / "), context:bodyCaret, state:"브라우저 제한", note:browserNewWindow, references:["HK216"]},
  {id:"hide-page", name:"현재 쪽 감추기", group:"쪽", keys:sequence("Alt+N","S")+" / "+sequence("Ctrl+N","S"), context:bodyCaret, state:"브라우저 제한", note:browserNewWindow, references:["HK218","W140"]},
  {id:"page-break", name:"쪽 나누기", group:"쪽", keys:"Ctrl+Enter / Ctrl+J", context:bodyCaret, note:"셀에서는 Ctrl+Enter가 줄 추가", references:["W141"]},
  {id:"column-break", name:"단 나누기", group:"쪽", keys:"Ctrl+Shift+Enter", context:bodyCaret, references:["W142"]},
  {id:"table-create", name:"표 만들기", group:"표", keys:tableCreation, context:"본문·셀 커서 또는 셀 블록", state:"브라우저 제한", note:tableCreationNote, references:["HK247","HK270","HK301","W144"]},
  {id:"select-cell", name:"현재 셀 선택", group:"표", keys:"F5", context:cellCaret, note:"한 셀을 선택한 뒤 방향키로 선택을 옮깁니다.", references:["HK261","W145","W155"]},
  {id:"first-cell", name:"표 전체에서 셀 선택으로 전환", group:"표", keys:"F5", context:tableObject, note:"표 안에서 현재 포커스가 있는 셀을 선택합니다.", references:["HK248"]},
  {id:"extend-cells", name:"셀 블록 확장", group:"표", keys:"F5 두 번 + 방향키 / Shift+F5", context:cellCaret, state:"브라우저 제한", note:"Shift+F5가 브라우저 새로고침에 쓰이면 F5를 두 번 누른 뒤 방향키를 사용하세요.", references:["HK262","W156"]},
  {id:"toggle-extension", name:"기존 셀 블록 확장 전환", group:"표", keys:"F3 / F5", context:cellBlock, references:["HK289","W165"]},
  {id:"select-table", name:"표 전체 선택", group:"표", keys:"F5 세 번", context:cellCaret, note:"표 왼쪽의 :: 핸들로도 전체를 선택할 수 있습니다.", references:["W154"]},
  {id:"select-columns", name:"칸 전체 선택", group:"표", keys:"F7", context:cellBlock, references:["HK290","W166"]},
  {id:"select-rows", name:"줄 전체 선택", group:"표", keys:"F8", context:cellBlock, references:["HK291","W167"]},
  {id:"next-cell", name:"다음 셀로 이동", group:"표", keys:"Tab", context:cellCaret, note:"Shift+Tab은 빠른 내어쓰기입니다.", references:["HK266","HK296","W161","W171"]},
  {id:"previous-selected-cell", name:"이전 셀 선택", group:"표", keys:"Shift+Tab", context:"셀 블록", note:"셀 하나를 선택한 상태에서는 이전 셀로 이동합니다. 블록 확장 중에는 시작 셀을 유지하고 끝 셀을 옮깁니다.", references:["HK297","W172"]},
  {id:"cell-neighbour", name:"방향에 따라 다른 셀로 이동", group:"표", keys:"Alt+방향키", context:cellCaret, references:["HK263"]},
  {id:"leave-table", name:"표 빠져나가기", group:"표", keys:"Shift+Esc", context:"일반 표의 셀", references:["HK300","W173"]},
  {id:"track-size", name:"줄 높이·칸 너비 조절", group:"표", keys:"Ctrl+방향키", macKeys:"Ctrl+방향키 / Ctrl+Option+방향키", context:cellBlock, note:"글자와 병합 경계를 보존할 수 있는 범위에서 조절합니다.", references:["HK293","W169"]},
  {id:"track-space", name:"표 크기를 유지하며 줄·칸 조절", group:"표", keys:"Alt+방향키", context:cellBlock, note:"선택 경계 양쪽의 크기를 재분배합니다.", references:["HK294","W170"]},
  {id:"cell-resize", name:"선택한 셀의 경계 조절", group:"표", keys:"Shift+방향키", context:cellBlock, note:"현재 셀 경계를 조절할 수 있는 선택에서 실행합니다.", references:["HK292","W168"]},
  {id:"row-add", name:"줄 추가", group:"표", keys:"Ctrl+Enter", context:"셀 안", references:["HK264","HK298","W157","W174"]},
  {id:"row-delete", name:"선택한 줄 삭제", group:"표", keys:"Ctrl+Backspace", context:cellBlock, references:["HK265","HK299","W158","W175"]},
  {id:"track-add", name:"줄·칸 추가 창", group:"표", keys:"Alt+Insert", macKeys:"Option+Insert / Ctrl+I(칸 추가)", context:"셀 커서 또는 셀 하나 선택", references:["HK280","HK302","W159","W176"]},
  {id:"track-delete", name:"줄·칸 삭제 창", group:"표", keys:"Alt+Delete", macKeys:"Option+Delete / Ctrl+D(칸 삭제)", context:"셀 커서 또는 셀 하나 선택", references:["HK281","HK303","W160","W177"]},
  {id:"table-properties", name:"표/셀 속성", group:"표", keys:"P", context:"F5 셀 블록 또는 표 전체", references:["HK250","HK310","W146"]},
  {id:"cell-border", name:"각 셀 테두리", group:"표", keys:"L", context:cellBlock, references:["HK311"]},
  {id:"cell-fill", name:"각 셀 배경", group:"표", keys:"C", context:cellBlock, references:["HK312"]},
  {id:"block-border", name:"블록 테두리 · 하나의 셀처럼 적용", group:"표", keys:"B", context:cellBlock, references:["HK313"]},
  {id:"block-fill", name:"블록 배경 · 하나의 셀처럼 적용", group:"표", keys:"F", context:cellBlock, references:["HK314"]},
  {id:"table-border", name:"표 개체 테두리", group:"표", keys:"L", context:tableObject, references:["HK259","W152"]},
  {id:"table-fill", name:"표 개체 채우기", group:"표", keys:"C", context:tableObject, references:["HK260","W153"]},
  {id:"table-transpose", name:"표 줄·칸 전치", group:"표", keys:"T", context:tableObject, note:"표 뒤집기 중 줄·칸 전치를 지원합니다.", references:["HK249"]},
  {id:"equal-height", name:"줄 높이를 같게", group:"표", keys:"H", context:cellBlock, references:["HK316","W179"]},
  {id:"equal-width", name:"칸 너비를 같게", group:"표", keys:"W", context:cellBlock, references:["HK317","W180"]},
  {id:"merge-cells", name:"셀 합치기", group:"표", keys:"M", context:"직사각형 셀 블록", note:"병합할 수 있는 표 구조에서 실행합니다.", references:["HK318","W181"]},
  {id:"split-cell", name:"셀 나누기", group:"표", keys:"S", context:cellBlock, references:["HK319","W182"]},
  {id:"clear-cells", name:"셀 내용 또는 선택한 줄·칸 지우기", group:"표", keys:"Ctrl+E / Delete", macKeys:"Command+E / Delete", context:cellBlock, note:"Ctrl+E로 완전한 줄·칸을 선택한 경우에는 삭제 창을 엽니다.", references:["HK306","HK315","W178"]},
  {id:"autofill", name:"표 자동 채우기", group:"표", keys:"A", context:cellBlock, state:"사용 중지", note:"자동 채우기 메뉴와 단축키는 사용 중지 상태입니다.", references:["HK123"]},
  {id:"table-split", name:"표 나누기", group:"표", keys:"Ctrl+N,A / Alt+N,A", context:"표", state:"사용 중지", note:"표 나누기 단축키는 사용 중지 상태입니다.", references:["HK271"]},
  {id:"table-join", name:"표 붙이기", group:"표", keys:"Ctrl+N,Z / Alt+N,Z", context:"표", state:"사용 중지", note:"표 붙이기 단축키는 사용 중지 상태입니다.", references:["HK272"]},
  {id:"table-formula", name:"표 계산식", group:"표", keys:"Ctrl+N,F / Alt+N,F", context:"셀", state:"사용 중지", note:"새 계산식 입력은 사용 중지 상태입니다.", references:["HK288"]},
  {id:"table-calculations", name:"표 합계·평균·곱 단축키", group:"표", keys:"한/글 단축키는 비교 목록 참고", context:"셀 또는 셀 블록", state:"사용 중지", note:"계산 단축키는 사용 중지 상태입니다.", references:["HK282","HK283","HK284","HK285","HK286","HK287","HK320","HK321","HK322","W183","W184","W185"]},
  {id:"caption", name:"캡션 넣기", group:"개체", keys:sequence("Alt+N","C")+" / "+sequence("Ctrl+N","C"), context:"표·그림·글상자 선택", state:"브라우저 제한", note:"개체 우클릭의 캡션 넣기도 사용할 수 있습니다.", references:["HK112","HK134","HK258","W075","W151"]},
  {id:"object-properties", name:"개체 속성", group:"개체", keys:"P", context:"본문 그림·글상자 선택", references:["HK124","W094"]},
  {id:"edit-textbox", name:"글상자 편집", group:"개체", keys:"Enter", context:"글상자 선택", references:["HK144","W089"]},
  {id:"group-objects", name:"개체 묶기", group:"개체", keys:"G", context:"여러 개체 선택", references:["HK130"]},
  {id:"ungroup-objects", name:"개체 묶기 풀기", group:"개체", keys:"U", context:"묶인 개체 선택", references:["HK131"]},
  {id:"stack-objects", name:"개체 순서·본문 앞뒤 배치", group:"개체", keys:"Shift+PageUp / Shift+PageDown / Shift+Home / Shift+End", context:"표 또는 본문 개체 선택"},
  {id:"main-menu", name:"메뉴 열기", group:"메뉴", keys:"F10 / Alt 단독으로 눌렀다 떼기", context:"편집 화면", note:"화살표로 메뉴를 이동하고 Enter로 실행합니다.", references:["HK324"]},
  {id:"context-menu", name:"우클릭 메뉴 열기", group:"메뉴", keys:"Shift+F10 / 메뉴 키", context:"본문·셀·개체", references:["HK325"]},
];

export const shortcutByReference = new Map(
  editorShortcutList.flatMap(item => item.references?.map(id => [id, item] as const) ?? []),
);

const previousCellFromCaret = "글자 커서가 셀 안에 있을 때 Alt+방향키로 인접 셀로 이동합니다.";
export const previousCellAlternatives = new Map([
  ["HK267", previousCellFromCaret], ["W162", previousCellFromCaret],
]);

export function withCurrentShortcut(row: ShortcutResultRow): ShortcutResultRow {
  const item = shortcutByReference.get(row.id);
  if (!item) {
    const proposal = previousCellAlternatives.get(row.id);
    if (proposal) return {
      ...row, reason:"셀의 글자 커서에서 Shift+Tab은 빠른 내어쓰기를 적용합니다.",
      edit:"이전 셀 이동 단축키 없음", ...(row.macNative ? {macEdit:"이전 셀 이동 단축키 없음"} : {}),
      proposal,
    };
    return row;
  }
  const status = item.state ?? (["HK249","HK292"].includes(row.id) ? "일부 지원" : "구현");
  const edit = item.state === "사용 중지" ? "사용 중지" : item.keys;
  return {
    ...row,
    edit,
    status,
    ...(row.macNative && !item.windowsOnly ? {macEdit: item.state === "사용 중지" ? "사용 중지" : item.macKeys ?? edit,
      macStatus: item.state ?? (row.macStatus === "미검증" ? row.macStatus : status)} : {}),
    reason: [item.context, item.note].filter(Boolean).join(" · "),
    proposal: item.note ?? "표시된 조합을 해당 편집 문맥에서 사용하세요.",
  };
}
