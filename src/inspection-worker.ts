// A one-shot module worker. Handles and mutable Core state never cross threads.
import {HwpDocument,initSync} from "../development/core/rhwp.js";
import {parseClipboardInput} from "./clipboard-analysis.js";
import {analyzeMarkdown} from "./markdown-import.js";
import {AIError} from "./ai-integration/contract.js";
import type {Inspection} from "./inspection.js";

self.onmessage = ({data}: MessageEvent<Inspection>) => {
  try {
    if (data.kind === "clipboard") {
      self.postMessage({ok:true,...parseClipboardInput(data.input)});
      return;
    }
    if (data.kind === "markdown") {
      const plan = analyzeMarkdown(data.request,data.sdk,data.report);
      self.postMessage({ok:true,plan});
      return;
    }
    initSync({module:data.module});
    const doc = data.kind === "hwp" ? HwpDocument.openExternalDocument(data.bytes,"hwp")
      : data.owner ? HwpDocument.openWorkspaceOwnerHwpx(data.bytes)
      : HwpDocument.openWorkspaceHwpx(data.bytes,true);
    try { doc.pageCount(); } finally { doc.free(); }
    self.postMessage({ok:true});
  } catch (error) {
    // Never forward exception text containing input or worker URLs.
    const reason=String(error);
    const cause=["OPEN_INVALID_IMAGE","OPEN_UNSUPPORTED_CONTENT","OPEN_INVALID_XML","OPEN_RESOURCE_LIMIT"]
      .find(code=>code===reason);
    self.postMessage({ok:false,cause,limit:error instanceof AIError && error.code==="CONTENT_LIMIT_EXCEEDED"});
  }
};
