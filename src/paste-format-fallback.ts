import type { PairDestination } from "./clipboard-envelope.js";
import type { ClipboardPicture } from "./clipboard-image.js";
import { bindLocalFormAction } from "./local-form-action.js";
import { closeEditorDialog, showDocumentEditingDialog, wrapDialogTab } from "./editor-popup-focus.js";
/** A refused source format, distinct from a rejected edit or an integrity failure. */
export class PasteFormatUnavailable extends Error {
  constructor(message: string, readonly alternativeText?: string, readonly alternativeImage?: () => Promise<ClipboardPicture>,
    readonly canCombine = false, readonly alternativeImages?: () => Promise<ClipboardPicture[]>) {
    super(message);
    this.name = "PasteFormatUnavailable";
  }
}

/** The clipboard payload stays in the caller. No new read or edit on open. */
type Choice = "text" | "image" | "text-first" | "image-first" | "cancel";
type ImageOptions = false | "image" | "both" | "group";
export type PairChoices = {
  count: number;
  cells?: {value:PairDestination; label:string}[];
  selected?: PairDestination;
};
export async function choosePasteAlternative(doc: Document, reason?: string, fileOption?: {
  open: () => void;
  canPasteText: boolean;
}, includeImage: ImageOptions = false, options?: PairChoices): Promise<Choice> {
  if (includeImage) return offerPasteChoice(doc, "붙여넣기",
    includeImage === "image"
      ? "그림과 텍스트의 배치를 확인할 수 없습니다. 선택한 항목만 붙입니다."
      : (options?.cells ? "선택한 셀에서 붙일 곳을 지정하세요. 기존 내용 뒤에 추가합니다. " : "") +
        (options && options.count > 1 ? `그림 ${options.count}개는 복사된 순서를 유지합니다. ` : "") +
        "텍스트는 서식 없이 붙입니다. 그림과 함께 붙일 순서를 선택하세요.",
    "텍스트만 붙이기", undefined, includeImage, options);
  return offerPasteChoice(doc, "붙여넣기", fileOption
    ? "클립보드에서 한/글 문서의 원본 구성 전체를 확인하지 못했습니다. 한/글에서 HWPX로 저장한 파일을 불러올 수 있습니다."
    : reason ? `${reason} 텍스트만 붙일까요?` : "원본 형식을 적용하기 어렵습니다. 텍스트만 붙일까요?", "텍스트로 붙이기", fileOption);
}


export async function confirmTabularPaste(doc: Document, plan: {height:number; width:number; overwrites:number}) {
  return await offerPasteChoice(doc, "여러 셀에 붙이기",
    `${plan.height}행 ${plan.width}열에 나누어 붙입니다. 기존 값 ${plan.overwrites}개가 바뀝니다. 빈칸도 그대로 반영합니다.`, "나누어 붙이기") === "text";
}

export async function confirmPreviousClipboard(doc: Document) {
  return await offerPasteChoice(doc, "클립보드 확인", "직전 복사나 잘라내기에 실패해 이전 내용이 남아 있을 수 있습니다. 현재 클립보드 내용을 붙일까요?", "현재 내용 붙이기") === "text";
}

async function offerPasteChoice(doc: Document, heading: string, description: string, action: string,
  fileOption?: { open: () => void; canPasteText: boolean }, includeImage: ImageOptions = false,
  options?: PairChoices): Promise<Choice> {
  const dialog = doc.createElement("dialog");
  dialog.id = "paste-format-fallback";
  dialog.className = "manager-dialog";
  dialog.setAttribute("aria-labelledby", "paste-format-fallback-title");
  dialog.setAttribute("aria-describedby", "paste-format-fallback-message");
  const title = doc.createElement("h2"), message = doc.createElement("p");
  title.id = "paste-format-fallback-title";
  title.textContent = heading;
  message.id = "paste-format-fallback-message";
  message.textContent = description;
  const form = doc.createElement("form"), actions = doc.createElement("footer");
  actions.className = "dialog-actions";
  const confirm = doc.createElement("button"), cancel = doc.createElement("button");
  confirm.type = cancel.type = "submit";
  confirm.value = "text";
  confirm.textContent = action;
  confirm.className = "primary";
  confirm.hidden = fileOption?.canPasteText === false || !!options?.cells;
  cancel.value = "cancel";
  cancel.textContent = "취소";
  const initial = !confirm.hidden && !fileOption && !includeImage && heading === "붙여넣기" ? confirm : cancel;
  initial.dataset.dialogInitial = "";
  actions.append(cancel, confirm);
  const imageChoices = new Map<HTMLElement, Choice>();
  if (includeImage) {
    const add = (choice: Choice, label: string) => {
      const button = doc.createElement("button");
      button.type = "submit";
      button.textContent = label;
      actions.append(button);
      imageChoices.set(button, choice);
    };
    if (includeImage !== "group" && !options?.cells) add("image", "그림만 붙이기");
    if (includeImage !== "image") {
      add("text-first", "텍스트 다음 그림");
      add("image-first", "그림 다음 텍스트");
      if (options?.cells) {
        const label = doc.createElement("label"), select = doc.createElement("select");
        label.textContent = "붙일 셀 ";
        for (const cell of [{label:"대상을 선택하세요"}, ...options.cells]) {
          const row = doc.createElement("option");
          row.textContent = cell.label;
          select.append(row);
        }
        label.append(select);
        form.append(label);
        const pick = () => {
          options.selected = options.cells?.[select.selectedIndex-1]?.value;
          for (const button of imageChoices.keys()) (button as HTMLButtonElement).disabled = options.selected === undefined;
        };
        select.addEventListener("change",pick);
        // No cell or repeat option is implicitly accepted by Enter.
        pick();
      }
    }
  }
  let load: HTMLButtonElement | undefined;
  if (fileOption) {
    load = doc.createElement("button");
    load.type = "submit";
    load.textContent = "HWPX 파일 불러오기";
    actions.append(load);
  }
  form.append(actions);
  dialog.append(title, message, form);
  dialog.addEventListener("keydown", e => {
    e.stopPropagation();
    wrapDialogTab(e, dialog);
  });
  const closed = new Promise<Choice>(resolve => {
    const finish = (choice: Choice) => {
      closeEditorDialog(dialog, true, choice);
      resolve(choice);
    };
    bindLocalFormAction(form, submitter => {
      finish(submitter === confirm && !confirm.hidden ? "text" : submitter && imageChoices.get(submitter) || "cancel");
      if (submitter && submitter === load) fileOption?.open();
    });
    dialog.addEventListener("cancel", e => {
      e.preventDefault();
      finish("cancel");
    });
    dialog.addEventListener("close", () => resolve("cancel"), { once: true });
  });
  doc.body.append(dialog);
  try {
    showDocumentEditingDialog(dialog, true);
    return await closed;
  } finally {
    dialog.remove();
  }
}
