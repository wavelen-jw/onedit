import type { RhwpAdapter } from "./adapter.js";
import type { Selection } from "./model.js";

type Location = {
  resource: number; sampled: boolean; sec: number; para: number; control: number;
  path: [number, number, number, number, number][];
};
type Page = { rows: Location[]; more: boolean };
type Visit = (selection: Selection) => void;

function selectionFor(row: Location): Selection {
  const {sec, para, control} = row;
  const ancestors = row.path.map(([controlIndex, cellIndex, cellParaIndex]) =>
    ({controlIndex, cellIndex, cellParaIndex}));
  const leaf = ancestors.pop();
  const focus = leaf
    ? {kind: "cell" as const, sec, para, control: leaf.controlIndex, cell: leaf.cellIndex,
        cellPara: leaf.cellParaIndex, ...(ancestors.length ? {ancestors} : {}), offset: 0}
    : {kind: "body" as const, sec, para, offset: 0};
  return {kind: "object", control, focus};
}

// Resolve placements only on demand. A BinData item can be used by several
// controls, by an unsupported owner, or retained after removing its last use.
export function reviewPictureLocations(doc: Document, adapter: RhwpAdapter, message: string,
    visit: Visit, done: () => void) {
  const source = adapter.doc as {pictureDisplayLocations?: (start: number) => string};
  const id = adapter.documentId, revision = adapter.revision;
  const current = () => source === adapter.doc && id === adapter.documentId && revision === adapter.revision;
  const dialog = doc.createElement("dialog");
  dialog.id = "picture-display-review";
  dialog.setAttribute("aria-labelledby", "picture-review-heading");
  const title = doc.createElement("h2");
  title.id = "picture-review-heading";
  title.textContent = "그림 표시 확인";
  const summary = doc.createElement("p");
  summary.textContent = message + " 삭제하거나 교체하지 않은 그림의 원본 데이터는 HWPX에 보존됩니다.";
  const detail = doc.createElement("p");
  detail.textContent = "본문과 표 안의 그림 위치로 이동할 수 있습니다. 같은 파일이 여러 곳에 쓰이거나 문서에 파일만 남아 있을 수 있습니다.";
  const list = doc.createElement("div");
  list.className = "picture-locations";
  const controls = doc.createElement("div");
  const button = (label: string, click: () => void) => {
    const b = doc.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.onclick = click;
    return b;
  };
  const check = () => {
    if (current()) return true;
    list.textContent = "문서가 바뀌었습니다. 닫고 다시 확인하세요.";
    previous.hidden = next.hidden = true;
    return false;
  };
  const offsets = [0];
  let count = 0;
  const previous = button("이전", () => { offsets.pop(); render(); });
  const next = button("다음", () => { offsets.push(offsets.at(-1)! + count); render(); });
  const close = button("닫기", () => dialog.close());
  controls.append(previous, next, close);
  function render() {
    if (!check()) return;
    previous.hidden = offsets.length === 1;
    next.hidden = true;
    list.replaceChildren();
    try {
      const page: Page = JSON.parse(source.pictureDisplayLocations!(offsets.at(-1)!));
      for (const row of page.rows) {
        const path = row.path.map(([, , , r, c]) => (r+1)+"행 "+(c+1)+"열").join(" › ");
        const label = "그림 "+row.resource+" · "+(row.sampled ? "해상도 제한" : "표시 불가")+
          " · "+(row.sec+1)+"구역 "+(row.para+1)+"문단"+(path ? " › "+path : "");
        list.append(button(label, () => {
          if (!check()) return;
          dialog.close();
          visit(selectionFor(row));
        }));
      }
      count = page.rows.length;
      next.hidden = !page.more;
      if (!count) list.textContent = "본문이나 표에서 이동 가능한 그림 위치를 찾지 못했습니다.";
    } catch {
      list.textContent = "이 문서에서는 그림 위치를 확인할 수 없습니다.";
    }
    list.scrollTop = 0;
  }
  dialog.append(title, summary, detail, list, controls);
  dialog.addEventListener("close", () => { dialog.remove(); done(); }, {once:true});
  render();
  doc.body.append(dialog);
  dialog.showModal();
  return dialog;
}
