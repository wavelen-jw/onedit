// Fixed product vocabulary shared by the browser and the first-party collector.
// Keys not listed here (including ordinary typing) never enter the counters.
type MenuRow = { label?: string; command?: string; children?: MenuRow[] };

const extraLabels: Record<string, string> = {
  "file:new": "새 문서",
  "file:open": "불러오기",
  "file:save": "저장하기",
  "file:save-as": "다른 이름으로 저장",
  "file:export": "HWPX 내보내기",
  "file:print": "인쇄",
  "file:pdf": "PDF로 저장",
  "file:close": "문서 닫기",
  "file:info": "문서 정보",
  "format:bold": "진하게",
  "format:italic": "기울임",
  "format:underline": "밑줄",
  "format:strike": "취소선",
  "format:font-family": "글꼴 변경",
  "format:font-size": "글자 크기",
  "format:text-color": "글자색",
  "format:tracking": "자간",
  "format:line-spacing": "줄 간격",
  "format:align-left": "왼쪽 정렬",
  "format:align-center": "가운데 정렬",
  "format:align-right": "오른쪽 정렬",
  "format:align-justify": "양쪽 정렬",
  "format:align-distribute": "배분 정렬",
  "format:align-split": "나눔 정렬",
  "edit:paste-text": "텍스트만 붙여넣기",
  "table:pagination": "표 쪽 나누기",
  "table:range-size": "선택 범위 크기 조절",
  "table:select-cells": "셀 블록 선택",
  "table:resize": "표 크기 조절",
  "table:row-add": "줄 추가",
  "table:row-delete": "줄 삭제",
  "table:col-add": "칸 추가",
  "table:col-delete": "칸 삭제",
  "format:object-ungroup": "개체 풀기",
};

export function usageLabels(catalog: Record<string, MenuRow[]>) {
  const labels = new Map(Object.entries(extraLabels));
  function add(rows: MenuRow[]) {
    for (const row of rows) {
      if (row.command && row.label) labels.set(row.command, row.label);
      if (row.children) add(row.children);
    }
  }
  for (const group of Object.values(catalog)) add(group);
  return labels;
}

function primary(key: string) {
  return ["Ctrl+" + key, "Meta+" + key];
}
export const shortcuts: Readonly<Record<string, readonly string[]>> = {
  "file:open": [...primary("O"), "Alt+O"],
  "file:save": [...primary("S"), "Alt+S"],
  "file:save-as": [...primary("Shift+S"), "Alt+V"],
  "file:print": [...primary("P"), "Alt+P"],
  "edit:undo": primary("Z"),
  "edit:redo": [...primary("Y"), ...primary("Shift+Z")],
  "edit:copy": [...primary("C"), "Ctrl+Insert"],
  "edit:cut": [...primary("X"), "Shift+Delete"],
  "edit:paste": [...primary("V"), "Shift+Insert"],
  "edit:paste-text": primary("Shift+V"),
  "edit:find": [...primary("F"), "F2"],
  "edit:replace": ["Ctrl+H", "Ctrl+F2", "Meta+Shift+H"],
  "edit:all": primary("A"),
  "edit:format-copy": ["Alt+C", "Ctrl+Alt+C"],
  "edit:goto": ["Alt+G"],
  "format:bold": [...primary("B"), "Alt+Shift+B"],
  "format:italic": [...primary("I"), "Alt+Shift+I"],
  "format:underline": [...primary("U"), "Alt+Shift+U"],
  "format:char-shape": ["Alt+L", "Meta+L"],
  "format:para-shape": ["Alt+T"],
  "page:break": ["Ctrl+Enter", "Ctrl+J"],
  "page:column-break": ["Ctrl+Shift+Enter"],
  "format:align-left": ["Ctrl+Shift+L"],
  "table:create": ["Ctrl+N,T", "Ctrl+N+T", "Alt+N,T"],
  "table:cell-merge": ["M"],
  "table:cell-split": ["S"],
  "table:select-cells": ["F5"],
  "table:cell-height-equal": ["H"],
  "table:cell-width-equal": ["W"],
  "table:resize": [
    "Ctrl",
    "Alt",
    "Meta",
    "Ctrl+Shift",
    "Ctrl+Alt",
    "Ctrl+Alt+Shift",
  ].flatMap((prefix) =>
    ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].map(
      (key) => prefix + "+" + key,
    ),
  ),
  "table:insert-row-col": ["Alt+Insert"],
  "table:delete-row-col": ["Alt+Delete", "Ctrl+E"],
  "insert:symbols": ["Ctrl+F10"],
  "page:setup": ["F7"],
};

export function validUsage(
  labels: Map<string, string>,
  feature: string,
  via: string,
) {
  return (
    labels.has(feature) &&
    (via === "menu" ||
      via === "toolbar" ||
      shortcuts[feature]?.includes(via) === true)
  );
}
