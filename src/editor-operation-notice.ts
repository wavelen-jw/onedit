/** Keep transient progress separate from document/clipboard admission. */
export function operationNotice(doc: Document, message: string) {
  const output = doc.getElementById("editor-operation-notice");
  if (output) {
    output.textContent = message;
    doc.dispatchEvent(new CustomEvent("rhwp:transient-notice", { detail: output }));
  }
  return () => {
    if (output && output.textContent === message) output.hidden = true;
  };
}
