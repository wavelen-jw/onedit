// The live UI builds its controls and labels without parsing HTML. Strings
// become text nodes even when a label contains document markup.
type Child = HTMLElement | string;

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, ...children: Child[]) {
  const node = document.createElement(tag);
  if (children.length) node.append(...children);
  return node;
}

export function named<K extends keyof HTMLElementTagNameMap>(tag: K, id: string, ...children: Child[]) {
  const node = element(tag, ...children);
  node.id = id;
  return node;
}
