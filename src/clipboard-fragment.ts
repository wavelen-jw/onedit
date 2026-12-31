import { PasteFormatUnavailable } from "./paste-format-fallback.js";

function checkSourceTree(root: DocumentFragment, plain: string) {
  let count = 0;
  function visit(parent: Node, depth: number) {
    for (let child = parent.firstChild; child; child = child.nextSibling) {
      if (++count > 40_000 || depth > 48)
        throw new PasteFormatUnavailable("복사한 응답의 HTML 구조가 너무 복잡합니다.", plain);
      if (child.firstChild) visit(child, depth + 1);
      // Nested HTML templates own a separate fragment outside childNodes.
      if (child instanceof HTMLTemplateElement) visit(child.content, depth + 1);
    }
  }
  visit(root, 0);
}

// Template contents stay in a separate inert document. This parses markup,
// it does not sanitize it. Do not adopt these nodes into a live document.
// Import rebuilds the supported content. Export uses only Core-owned output.
export function parseClipboardFragment(html: string, plain = ""): DocumentFragment {
  if (html.length > 2_000_000)
    throw new PasteFormatUnavailable("복사한 응답의 HTML 크기 제한을 초과했습니다.", plain);
  const template = document.createElement("template");
  template.innerHTML = html;
  checkSourceTree(template.content, plain);
  return template.content;
}
