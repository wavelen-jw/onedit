import { bindEditorDialogFormSubmit, bindModalNavigation, closeEditorDialog, showEditorDialog } from "./editor-popup-focus.js";
import { hwpxName, type NativeSaveTarget } from "./file-lifecycle.js";

type SavePickerWindow = Window & {
  showDirectoryPicker?: (options: { mode: "readwrite"; id: string }) => Promise<FileSystemDirectoryHandle>;
};

function pickLocation(host: SavePickerWindow, suggestedName: string) {
  const doc = host.document;
  return new Promise<{directory: FileSystemDirectoryHandle; name: string} | null>((resolve, reject) => {
    const dialog = doc.createElement("dialog");
    const title = doc.createElement("h2");
    const form = doc.createElement("form");
    const label = doc.createElement("label");
    const filename = doc.createElement("input");
    const message = doc.createElement("p");
    const choose = doc.createElement("button");
    const cancel = doc.createElement("button");
    dialog.id = "save-hwpx-location";
    dialog.setAttribute("aria-labelledby", "save-hwpx-location-title");
    title.id = "save-hwpx-location-title";
    title.textContent = "HWPX 저장";
    label.textContent = "파일 이름 ";
    filename.type = "text";
    filename.value = suggestedName;
    filename.autofocus = true;
    filename.required = true;
    label.append(filename);
    message.setAttribute("role", "alert");
    filename.oninput = () => { message.textContent = ""; };
    choose.type = "submit";
    choose.textContent = "폴더 선택";
    cancel.type = "button";
    cancel.textContent = "취소";
    form.append(label, message, choose, cancel);
    dialog.append(title, form);
    doc.body.append(dialog);

    let selecting = false;
    const remove = (returnToEditor: boolean) => {
      closeEditorDialog(dialog, returnToEditor);
      dialog.remove();
    };
    const cancelDraft = () => {
      if (selecting) return;
      remove(true);
      resolve(null);
    };
    cancel.onclick = cancelDraft;
    dialog.addEventListener("close", cancelDraft);
    form.onsubmit = event => {
      event.preventDefault();
      if (selecting) return;
      let name: string;
      try {
        if (/\.hwp$/i.test(filename.value.trim()))
          throw Error("파일 이름 끝에 .hwpx를 사용하세요.");
        name = hwpxName(filename.value);
      } catch (error) {
        message.textContent = (error as Error).message;
        filename.focus();
        return;
      }
      selecting = true;
      // Only the folder is picked here. The browser never gets an editable
      // filename that can create a wrong-extension entry before validation.
      remove(false);
      void (async () => {
        try {
          const directory = await host.showDirectoryPicker!({ mode: "readwrite", id: "onedit-hwpx-save" });
          resolve({directory, name});
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") resolve(null);
          else reject(error);
        }
      })();
    };
    bindModalNavigation(form, dialog);
    bindEditorDialogFormSubmit(form);
    try {
      showEditorDialog(dialog);
      filename.setSelectionRange(0, suggestedName.length - ".hwpx".length);
    } catch (error) {
      dialog.remove();
      reject(error);
    }
  });
}

async function findFile(directory: FileSystemDirectoryHandle, name: string) {
  try {
    return await directory.getFileHandle(name);
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotFoundError") return null;
    throw error;
  }
}

/** New selections can only create the approved HWPX name, after export validation. */
export function nativeSavePicker(window: Window) {
  const host = window as SavePickerWindow;
  if (!host.isSecureContext || typeof host.showDirectoryPicker !== "function") return undefined;
  return async (suggestedName: string): Promise<NativeSaveTarget | null> => {
    const location = await pickLocation(host, suggestedName);
    if (!location) return null;
    const {directory, name} = location;
    let handle = await findFile(directory, name);
    let expected = handle ? await handle.getFile() : null;
    if (handle && !host.confirm(`“${name}” 파일이 이미 있습니다. 덮어쓰시겠습니까?`)) return null;

    return {
      name,
      async createWritable() {
        const current = await findFile(directory, name);
        if (handle && expected) {
          // Reuse only the confirmed entry and reject a common external-change
          // race. An existing destination is never recreated after removal.
          if (!current || !await handle.isSameEntry(current)) throw Error("저장 대상 파일이 바뀌었습니다.");
          const latest = await current.getFile();
          if (latest.size !== expected.size || latest.lastModified !== expected.lastModified)
            throw Error("저장 대상 파일이 외부에서 변경됐습니다.");
        } else {
          if (current) throw Error("같은 이름의 파일이 생겼습니다. 저장을 다시 시작하세요.");
          handle = await directory.getFileHandle(name, {create: true});
          expected = await handle.getFile();
          if (expected.size !== 0) throw Error("같은 이름의 파일이 생겼습니다. 저장을 다시 시작하세요.");
        }
        if (!handle || expected?.name !== name) throw Error("저장 대상 파일 이름이 바뀌었습니다.");
        const options: FileSystemCreateWritableOptions & {mode: "exclusive"} = {
          keepExistingData: false,
          mode: "exclusive",
        };
        return handle.createWritable(options);
      },
      async getFile() {
        if (!handle) throw Error("저장 대상 파일을 확인할 수 없습니다.");
        expected = await handle.getFile();
        return expected;
      },
    };
  };
}
