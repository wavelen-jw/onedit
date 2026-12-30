import type { Interaction } from "./interaction.js";
import { assertSlashStart } from "./slash-commands.js";

/** Screen chrome only; never a page descendant or a document/clipboard node. */
export function mountEmptyParagraphHint(doc: Document, editor: Interaction, busy: () => boolean) {
  const viewport = doc.getElementById("viewport")!, host = viewport.parentElement!;
  const pages = doc.getElementById("pages")!, input = doc.getElementById("input")!;
  const previous = input.getAttribute("aria-description");
  input.setAttribute("aria-description",
    [previous, "빈 문단에서 /를 입력하면 빠른 삽입 메뉴를 엽니다."].filter(Boolean).join(" "));

  const hint = doc.createElement("div");
  hint.id = "empty-paragraph-hint";
  hint.textContent = "/를 입력해 제목·표 등을 넣어보세요.";
  hint.setAttribute("aria-hidden", "true");
  hint.hidden = true;
  host.append(hint);

  const life = new AbortController(), signal = life.signal;
  let composing = false, frame = 0;
  const hide = () => { if (!hint.hidden) hint.hidden = true; };
  function sync() {
    const { kind, focus } = editor.selection;
    if (kind !== "caret" || focus.kind !== "body" || focus.offset !== 0 ||
        composing || doc.activeElement !== input || busy() ||
        doc.querySelector("dialog[open],#selection-tools:not([hidden])")) return hide();
    try {
      if (editor.adapter.text(focus) !== "") return hide();
      // Use the editor's painted caret so the hint follows the same zoom,
      // alignment and scroll geometry without asking Core to lay out again.
      const caret = pages.querySelector(".page:not([data-render-pending]) > .overlay > .caret");
      if (!caret) return hide();
      const rect = caret.getBoundingClientRect(), visible = viewport.getBoundingClientRect();
      const x = rect.right, y = rect.top + rect.height / 2;
      if (rect.height <= 0 || x < visible.left || x > visible.right || y < visible.top || y > visible.bottom)
        return hide();
      assertSlashStart(editor);
      const origin = host.getBoundingClientRect();
      hint.style.maxWidth = Math.max(0, visible.right - x - 20) + "px";
      hint.style.left = (x + 12 - origin.left) + "px";
      hint.style.top = (y - origin.top) + "px";
      hint.hidden = false;
    } catch {
      hide();
    }
  }
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; sync(); });
  };
  for (const name of ["focusin", "focusout", "rhwp:editor-state", "rhwp:reveal-selection"])
    doc.addEventListener(name, schedule, { signal });
  input.addEventListener("compositionstart", () => { composing = true; hide(); }, { signal });
  input.addEventListener("compositionend", () => { composing = false; schedule(); }, { signal });
  input.addEventListener("beforeinput", hide, { signal });
  doc.addEventListener("scroll", schedule, { capture: true, passive: true, signal });
  const observer = new MutationObserver(schedule);
  observer.observe(doc.body, { subtree: true, attributes: true, attributeFilter: ["open"] });
  // Text deletion and page reflow can replace the caret after the state event.
  const caretPaint = new MutationObserver(() => { if (!hint.hidden) schedule(); });
  caretPaint.observe(pages, { subtree:true, childList:true });
  signal.addEventListener("abort",()=>caretPaint.disconnect(),{once:true});
  const size = new ResizeObserver(schedule);
  size.observe(viewport);
  schedule();
  return {
    sync: schedule,
    dispose() {
      life.abort();
      observer.disconnect();
      size.disconnect();
      if (frame) cancelAnimationFrame(frame);
      if (previous === null) input.removeAttribute("aria-description");
      else input.setAttribute("aria-description", previous);
      hint.remove();
    },
  };
}
