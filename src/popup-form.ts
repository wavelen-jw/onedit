/** Shared layout for a file task. The caller keeps its own form and edit handlers. */
export function popupForm(doc: Document, title: HTMLElement, cancel: HTMLButtonElement, submit: HTMLButtonElement) {
  const header = doc.createElement("header");
  header.className = "popup-heading";
  const close = doc.createElement("button");
  close.type = "button";
  close.className = "popup-close";
  close.setAttribute("aria-label", title.textContent + " 닫기");
  close.textContent = "×";
  close.onclick = () => cancel.click();
  header.append(title, close);
  const body = doc.createElement("div");
  body.className = "popup-body";
  const footer = doc.createElement("footer");
  footer.className = "popup-actions";
  footer.append(cancel, submit);
  return {header, body, footer, close};
}
