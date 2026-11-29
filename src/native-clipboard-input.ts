import { materializeHancomQaClipboard } from "./hancom-native-qa.js";
import { CLIPBOARD_MIME } from "./clipboard-envelope.js";
import { pasteFiles } from "./clipboard-image.js";
import { MARKDOWN_FLAVORS, type NativePastePayload } from "./clipboard-transport.js";

type ClipboardAction = (
  kind: "copy" | "cut" | "paste" | "paste-text", native?: NativePastePayload, nativeCopy?: DataTransfer,
) => Promise<void>;

// Registered once at the existing UI bootstrap position for the document lifetime.
export function mountNativeClipboardInput(input: HTMLTextAreaElement, clipboardAction: ClipboardAction) {
  const doc = input.ownerDocument;
  let menuCopy: { received: boolean } | undefined;
  input.addEventListener("rhwp:paste-text",()=>{void clipboardAction("paste-text");});
  // Native context-menu actions share the same semantic route. preventDefault also
  // prevents browser textarea edits from racing an asynchronous Core transaction.
  for (const kind of ["copy", "cut", "paste"] as const)
    input.addEventListener(kind, (e) => {
      e.preventDefault();
      if (kind === "copy") {
        if (e.isTrusted) {
          if (menuCopy) menuCopy.received = true;
          void clipboardAction("copy", undefined, e.clipboardData ?? undefined);
          return;
        }
        // An explicit menu click can request the same browser copy event.
        // Keep the existing API route if the browser does not dispatch it.
        if (!menuCopy && doc.activeElement === input && doc.defaultView?.navigator.userActivation?.isActive) {
          const request = { received: false };
          menuCopy = request;
          try {
            doc.execCommand("copy");
          } catch {
            // The browser may no longer implement the command.
          } finally {
            menuCopy = undefined;
          }
          if (request.received) return;
        }
        void clipboardAction("copy");
        return;
      }
      const data = kind === "paste" ? e.clipboardData : null;
      const html = data?.getData("text/html") ?? "";
      const hasFiles = !!data && (data.types.includes("Files") || Array.from(data.items).some(i=>i.kind === "file"));
      // Snapshot the native event payload while it exists. A menu-generated paste
      // has no DataTransfer and retains the explicit Clipboard API path.
      const native = data ? {files:pasteFiles(data),advertisedFiles:hasFiles,trusted:e.isTrusted,hancomQaPrepared:materializeHancomQaClipboard(data, html, e.isTrusted),html,text:data.getData("text/plain"),structured:data.getData(CLIPBOARD_MIME)||undefined,
        markdown:data.getData(MARKDOWN_FLAVORS[0])||data.getData(MARKDOWN_FLAVORS[1])||undefined} : undefined;
      void clipboardAction(kind, native);
    });
}
