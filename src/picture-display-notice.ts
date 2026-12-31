import type { RhwpAdapter } from "./adapter.js";
import { reviewPictureLocations } from "./picture-display-locations.js";
import type { Selection } from "./model.js";
import { editorChanged } from "./editor-state-adapter.js";

// Read only the counts from the live Core. A 32×32 image in an SVG may be an
// entirely normal picture, and multiple controls can share the same resource.
export function pictureDisplayMessage(adapter: RhwpAdapter): string {
  const source = adapter.doc as {
    referencedPictureDisplaySummary?: () => string; pictureDisplaySummary?: () => string;
  };
  if (!source.pictureDisplaySummary) return "";
  try {
    const { unavailable, sampled } = JSON.parse(source.referencedPictureDisplaySummary?.() ?? source.pictureDisplaySummary());
    if (![unavailable, sampled].every(v => Number.isSafeInteger(v) && v >= 0)) return "";
    const parts: string[] = [];
    if (unavailable) parts.push(`${unavailable}개는 가위표로`);
    if (sampled) parts.push(`${sampled}개는 낮은 해상도로`);
    return parts.length ? `손상 또는 표시 한도로 그림 파일 ${parts.join(", ")} 표시합니다.` : "";
  } catch {
    // An optional presentation hint must never prevent opening or editing.
    return "";
  }
}

export function mountPictureDisplayNotice(doc: Document, adapter: RhwpAdapter, visit: (s: Selection) => void, done: () => void) {
  const note = doc.createElement("span");
  note.id = "picture-display-notice";
  note.setAttribute("role", "status");
  note.hidden = true;
  const button = doc.createElement("button");
  button.type = "button";
  button.id = "picture-review-button";
  button.setAttribute("aria-haspopup", "dialog");
  button.textContent = "그림 확인";
  button.hidden = true;
  let dialog: HTMLDialogElement | undefined;
  button.onclick = () => {
    const message = pictureDisplayMessage(adapter);
    if (!message) { button.hidden = true; return; }
    note.hidden = true;
    dialog = reviewPictureLocations(doc, adapter, message, visit, () => {
      if (!dialog?.isConnected) dialog = undefined;
      done();
    });
  };
  let owner: string | undefined;
  let revision: number | undefined;
  let lastMessage = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let refresh: ReturnType<typeof setTimeout> | undefined;
  const render = (opening: boolean) => {
    refresh = undefined;
    const message = pictureDisplayMessage(adapter);
    if (!opening && lastMessage === message && button.hidden === !message) return;
    lastMessage = message;
    clearTimeout(timer);
    button.hidden = note.hidden = !message;
    button.title = message;
    if (message && !button.isConnected) doc.getElementById("workspace-status-line")?.prepend(button);
    if (!message) {
      note.textContent = "";
      return;
    }
    if (!note.isConnected) doc.getElementById("workspace-status-notice-body")?.append(note);
    note.textContent = message + " 삭제·교체하지 않은 그림은 HWPX에 원본 데이터로 저장됩니다.";
    timer = setTimeout(() => { note.hidden = true; }, 8000);
  };
  const sync = (event: Event) => {
    if (!editorChanged(event, "document")) return;
    const opening = owner !== adapter.documentId;
    if (!opening && revision === adapter.revision) return;
    dialog?.close();
    owner = adapter.documentId;
    revision = adapter.revision;
    // Count live references after a committed revision, not on selection
    // changes. Coalesce bursts and never dereference an old document.
    clearTimeout(refresh);
    if (opening) render(true);
    else refresh = setTimeout(() => render(false), 120);
  };
  doc.addEventListener("rhwp:editor-state", sync);
  return () => {
    clearTimeout(timer);
    doc.removeEventListener("rhwp:editor-state", sync);
    clearTimeout(refresh);
    dialog?.remove();
    button.remove();
    note.remove();
  };
}
