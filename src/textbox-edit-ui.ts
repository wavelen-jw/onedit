import { editorFeedbackText } from "./editor-feedback-text.js";
import type { Interaction } from "./interaction.js";
import { textboxView } from "./textbox-edit.js";

export function mountTextboxEditor(doc: Document, editor: Interaction, actions: {
  busy: () => boolean; changed: () => void; focus: () => void; error: (error: unknown) => void;
}) {
  const host = doc.querySelector<HTMLElement>("#main-menu [data-edit-panel]");
  if (!host) return;
  const launch = doc.createElement("button");
  launch.type = "button";
  launch.id = "textbox-edit-open";
  launch.textContent = "글상자 내용 편집…  Enter";
  launch.setAttribute("role", "menuitem");
  host.append(launch);

  function unavailable() {
    return actions.busy() || !!doc.querySelector("dialog[open]");
  }

  function sync() {
    let reason = "";
    try {
      if (unavailable()) reason = "입력·저장 중에는 사용할 수 없습니다.";
      else textboxView(editor.adapter, editor.selection);
    } catch (error) {
      reason = editorFeedbackText(error);
    }
    launch.disabled = !!reason;
    launch.title = reason || "선택한 글상자 안에 커서를 놓습니다.";
  }

  function open() {
    if (unavailable()) return;
    try {
      const {marker, index, selection} = textboxView(editor.adapter, editor.selection);
      editor.point({kind: "cell", textbox: true, sec: selection.focus.sec,
        para: selection.focus.para, control: selection.control, cell: 0, cellPara: index, offset: marker.offset});
      doc.querySelectorAll("#main-menu details[open]").forEach(menu => menu.removeAttribute("open"));
      actions.changed();
      actions.focus();
    } catch (error) {
      actions.error(error);
    }
  }

  launch.onclick = open;
  doc.addEventListener("rhwp:shortcut-ui", event => {
    if ((event as CustomEvent<string>).detail === "textbox-edit") open();
  });
  host.closest("details")?.addEventListener("rhwp:menu-opening", sync);
  host.closest("details")?.addEventListener("toggle", sync);
  sync();
}
