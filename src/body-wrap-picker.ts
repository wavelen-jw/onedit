/** The native select remains the property draft; every object uses the same icon controls. */
export function bodyWrapPicker(source: HTMLSelectElement, signal: AbortSignal) {
  const caption = "본문과의 배치";
  const doc = source.ownerDocument;
  const group = doc.createElement("div");
  group.className = "body-wrap-picker";
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", caption);
  const label = doc.createElement("span");
  label.className = "body-wrap-caption";
  label.textContent = caption;
  group.append(label);
  const buttons = [...source.options].filter(option => option.value !== "inline").map(option => {
    const button = doc.createElement("button"), diagram = doc.createElement("span");
    button.type = "button";
    button.dataset.objectWrap = option.value;
    button.title = option.text;
    diagram.className = "body-wrap-diagram";
    diagram.setAttribute("aria-hidden", "true");
    diagram.append(doc.createElement("i"));
    button.append(diagram, option.text);
    button.onclick = () => {
      source.value = option.value;
      source.dispatchEvent(new Event("change", {bubbles: true}));
    };
    group.append(button);
    return button;
  });
  const sync = (disabled = source.disabled) => {
    for (const button of buttons) {
      button.disabled = disabled;
      button.setAttribute("aria-pressed", String(source.value === button.dataset.objectWrap));
    }
  };
  source.addEventListener("change", () => sync(), {signal});
  source.closest("label")?.classList.add("body-wrap-backing");
  sync();
  return {group, sync};
}
