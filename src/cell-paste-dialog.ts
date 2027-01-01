import { requestEditorSubmit } from "./local-form-action.js";
import { closeEditorDialog, showDocumentEditingDialog, wrapDialogTab } from "./editor-popup-focus.js";
import { popupForm } from "./popup-form.js";

const directions = [
  ["up", "위쪽", "U"], ["down", "아래쪽", "B"],
  ["left", "왼쪽", "L"], ["right", "오른쪽", "R"],
] as const;
const replacements = [
  ["overwrite", "덮어쓰기", "O", "내용과 셀 서식을 함께 적용합니다."],
  ["content", "내용만 덮어쓰기", "C", "대상 셀의 테두리·배경·여백을 유지합니다."],
  ["nested", "셀 안에 표로 넣기", "T", "복사한 범위를 별도 표로 붙입니다."],
] as const;
export type CellPasteMode = typeof directions[number][0] | typeof replacements[number][0];

const replacementIcons = {
  overwrite: {fill: "M4 4h16v16H4z", lines: "M4 4h16v16H4z M12 4v16 M4 12h16"},
  content: {fill: "", lines: "M4 4h16v16H4z M8 9h8 M8 12h8 M8 15h5"},
  nested: {fill: "M9 9h8v8H9z", lines: "M3.5 3.5h17v17h-17z M9 9h8v8H9z M13 9v8 M9 13h8"},
} as const;
const directionAngles = {up: 0, down: 180, left: -90, right: 90};
const insertIcon = {
  fill: "M4 9h16v4H4z",
  lines: "M4 9h16v12H4z M4 13h16 M4 17h16 M12 13v8 M12 7V2 M9.5 4.5 12 2l2.5 2.5",
};

function pasteIcon(doc: Document, mode: CellPasteMode) {
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.classList.add("cell-paste-icon");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const isDirection = mode === "up" || mode === "down" || mode === "left" || mode === "right";
  const drawing = isDirection ? insertIcon : replacementIcons[mode];
  const graphic = doc.createElementNS(svg.namespaceURI, "g");
  if (isDirection) graphic.setAttribute("transform", `rotate(${directionAngles[mode]} 12 12)`);
  if (drawing.fill) {
    const fill = doc.createElementNS(svg.namespaceURI, "path");
    fill.setAttribute("class", "cell-paste-icon-fill");
    fill.setAttribute("d", drawing.fill);
    graphic.append(fill);
  }
  const lines = doc.createElementNS(svg.namespaceURI, "path");
  lines.setAttribute("d", drawing.lines);
  graphic.append(lines);
  svg.append(graphic);
  return svg;
}

export async function chooseCellPaste(doc: Document, canNest: boolean): Promise<CellPasteMode | undefined> {
  const dialog = doc.createElement("dialog");
  dialog.id = "cell-paste-dialog";
  dialog.className = "compact-dialog popup-choice-task";
  dialog.setAttribute("aria-labelledby", "cell-paste-title");
  const title = doc.createElement("h2");
  title.id = "cell-paste-title";
  title.textContent = "셀 붙이기";
  const form = doc.createElement("form");
  const cancel = doc.createElement("button"), confirm = doc.createElement("button");
  cancel.type = "button";
  cancel.textContent = "취소";
  confirm.type = "submit";
  confirm.textContent = "붙이기";
  confirm.className = "primary";
  confirm.setAttribute("aria-keyshortcuts", "Alt+D");
  const layout = popupForm(doc, title, cancel, confirm);
  const choices = doc.createElement("div");
  choices.className = "cell-paste-choices";
  layout.body.append(choices);
  const byKey = new Map<string, HTMLInputElement>();
  const byInput = new Map<HTMLInputElement, CellPasteMode>();
  const edgeNoteId = "cell-paste-edge-note";
  const notes = [
    ["overwrite", "표 밖은 제외하고, 경계에 걸친 병합 셀은 표 안에 맞춰 붙입니다."],
    ["insert", "기존 셀을 유지하고 선택한 방향으로 표를 확장합니다."],
    ["nested", "대상 셀의 기존 내용은 유지합니다."],
  ] as const;
  function group(label: string, className: string) {
    const field = doc.createElement("fieldset");
    field.className = className;
    const legend = doc.createElement("legend");
    legend.textContent = label;
    field.append(legend);
    choices.append(field);
    return field;
  }
  function option(parent: HTMLElement, mode: CellPasteMode, label: string, key: string, details?: string) {
    const item = doc.createElement("label"), radio = doc.createElement("input");
    const text = doc.createElement("span");
    item.dataset.option = mode;
    radio.type = "radio";
    radio.name = "cell-paste-mode";
    radio.checked = mode === "overwrite";
    if (radio.checked) radio.dataset.dialogInitial = "";
    radio.disabled = mode === "nested" && !canNest;
    radio.setAttribute("aria-label", label);
    radio.setAttribute("aria-keyshortcuts", "Alt+" + key);
    text.className = "cell-paste-label";
    text.textContent = label;
    if (details) {
      const description = doc.createElement("small");
      description.id = "cell-paste-help-" + mode;
      description.textContent = radio.disabled ? "대상 셀 하나를 선택하면 사용할 수 있습니다." : details;
      const noteId = mode === "nested" ? "cell-paste-nested-note" : edgeNoteId;
      radio.setAttribute("aria-describedby", canNest ? description.id + " " + noteId : description.id);
      text.append(description);
    } else {
      if (canNest) radio.setAttribute("aria-describedby", "cell-paste-insert-note");
    }
    const icon = doc.createElement("span");
    icon.className = "cell-paste-preview";
    icon.append(pasteIcon(doc, mode));
    item.append(radio, icon, text);
    parent.append(item);
    byKey.set("Key" + key, radio);
    byInput.set(radio, mode);
  }
  const apply = group("대상 셀에 붙이기", "cell-paste-replacements");
  const replacementOptions = doc.createElement("div");
  replacementOptions.className = "cell-paste-replacement-options";
  for (const [mode, label, key, description] of replacements)
    option(replacementOptions, mode, label, key, description);
  apply.append(replacementOptions);
  const insert = group("줄·칸으로 삽입", "cell-paste-directions");
  const directionOptions = doc.createElement("div");
  directionOptions.className = "cell-paste-direction-options";
  for (const [mode, label, key] of directions) option(directionOptions, mode, label, key);
  insert.append(directionOptions);
  if (canNest) {
    const help = doc.createElement("div");
    help.className = "cell-paste-help";
    help.setAttribute("aria-live", "polite");
    for (const [kind, text] of notes) {
      const note = doc.createElement("p");
      note.id = kind === "overwrite" ? edgeNoteId : `cell-paste-${kind}-note`;
      note.textContent = text;
      help.append(note);
    }
    layout.body.append(help);
  }
  form.append(layout.header, layout.body, layout.footer);
  dialog.append(form);
  const result = new Promise<CellPasteMode | undefined>(resolve => {
    const finish = (mode?: CellPasteMode) => {
      resolve(mode);
      closeEditorDialog(dialog, true);
    };
    cancel.addEventListener("click", () => finish());
    form.addEventListener("submit", event => {
      event.preventDefault();
      const selected = [...byInput.keys()].find(radio => radio.checked && !radio.disabled);
      if (selected) finish(byInput.get(selected));
    });
    dialog.addEventListener("cancel", event => {
      event.preventDefault();
      finish();
    });
    dialog.addEventListener("close", () => resolve(undefined), { once: true });
    dialog.addEventListener("keydown", event => {
      event.stopPropagation();
      wrapDialogTab(event, dialog);
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.isComposing || event.keyCode === 229) return;
      if (event.key === "Enter" && !event.altKey && byInput.has(event.target as HTMLInputElement)) {
        event.preventDefault();
        requestEditorSubmit(form, confirm);
        return;
      }
      if (!event.altKey) return;
      const radio = byKey.get(event.code);
      if (event.code === "KeyD") {
        event.preventDefault();
        requestEditorSubmit(form, confirm);
      } else if (radio && !radio.disabled) {
        event.preventDefault();
        radio.checked = true;
        radio.focus();
      }
    });
  });
  doc.body.append(dialog);
  try {
    showDocumentEditingDialog(dialog, true);
    return await result;
  } finally {
    dialog.remove();
  }
}
