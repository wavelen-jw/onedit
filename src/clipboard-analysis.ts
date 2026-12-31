import { analyzeMarkdown, markdownLimits, boundedMarkdown, type MarkdownPlan } from "./markdown-import.js";
import { PasteFormatUnavailable } from "./paste-format-fallback.js";
import { marked } from "./vendor/marked.js";

const literalNotices = new Set([
  "HEADING_PRESENTATION", "LITERAL_LIST_MARKERS", "CODE_LANGUAGE", "LINK_LITERAL", "IMAGE_LITERAL",
  "ENTITY_LITERAL",
  "REPORT_PRESENTATION", "RULE_LITERAL",
]);

function hasReportHierarchy(blocks: MarkdownPlan["blocks"]): boolean {
  const first = blocks[0];
  if (first?.kind !== "paragraph" || first.role !== "heading") return false;

  let manualSquare = false;
  for (const block of blocks) {
    if (block.kind !== "paragraph") {
      manualSquare = false;
      continue;
    }
    const text = block.runs.map(run => run.text).join("");
    if (block.role === "heading" && (block.level ?? 1) > 1 &&
        /^(?:[IVXLCDM]+[.)]|[\u2160-\u217f]+[.)]?|[□■ㅇ○※])\s+/u.test(text)) return true;
    if (block.role !== "body") {
      manualSquare = false;
      continue;
    }
    // A manual □ heading followed by a ○ subitem expresses the same report
    // hierarchy as Markdown headings with these markers.
    if (manualSquare && /^\s*[ㅇ○◦●]\s+\S/u.test(text)) return true;
    manualSquare = /^\s*[□ㅁ]\s+\S/u.test(text);
  }
  return false;
}

export function clipboardMarkdown(text: string, explicit?: string, readSymbols = true): MarkdownPlan | undefined {
  const source = (explicit || text).replace(/^\uFEFF/u, "").replace(/\r\n?/g, "\n");
  // Some chat copy buttons include a single outer Markdown code fence.
  const probe = source.slice(0, markdownLimits.characters);
  const wrapper = probe === source
    ? /^ {0,3}(`{3,}|~{3,})[ \t]*(?:markdown|gfm|md)[ \t]*\n([\s\S]*?)\n {0,3}\1[ \t]*\n*$/i.exec(source)
    : null;
  const innerClosesWrapper = wrapper && Array.from(wrapper[2].matchAll(/^ {0,3}(`{3,}|~{3,})[ \t]*$/gm))
    .some(([, fence]) => fence[0] === wrapper[1][0] && fence.length >= wrapper[1].length);
  const unwrapped = !!wrapper && !innerClosesWrapper;
  const content = (wrapper && unwrapped ? wrapper[2] : source).replace(
    /^((?:[ \t]*\n)* {0,3}#{1,6})([ \t\u00a0]+)(?=\S[^\n]*(?:\n[ \t]*)*$)/u,
    // A code-view copy can use a nonbreaking space for the heading delimiter.
    // Only normalize the delimiter of an isolated heading. Keep literal code.
    (_, marker: string, space: string) => marker + space.replaceAll("\u00a0", " "),
  );
  if (!explicit && !unwrapped && !hasMarkdownSyntax(probe)) return;
  let plan: MarkdownPlan;
  try {
    plan = analyzeMarkdown({ source: content }, false, false, readSymbols && !unwrapped);
    if (hasReportHierarchy(plan.blocks))
      plan = analyzeMarkdown({ source: content, mode: "report" }, false, false, readSymbols && !unwrapped);
  }
  catch (error) {
    throw new PasteFormatUnavailable(error instanceof Error ? error.message : "마크다운 원문을 해석할 수 없습니다.", explicit || text);
  }
  const invalid = plan.diagnostics.find(d => d.severity === "error");
  if (invalid) throw new PasteFormatUnavailable(invalid.message, explicit || text);
  // The shared parser decides whether the markers actually express Markdown.
  // An incidental candidate marker in plain text should not trigger a dialog.
  if (!explicit && !unwrapped && !plan.blocks.some(block => block.kind === "table" ||
      block.role !== "body" || block.runs.some(run => run.bold || run.italic || run.strikethrough || run.code)) &&
      !plan.diagnostics.some(d => d.code === "LINK_LITERAL" || d.code === "IMAGE_LITERAL")) return;
  const refused = plan.diagnostics.find(d =>
    !(literalNotices.has(d.code) || d.code === "BLOCK_LITERAL" && /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})\n*$/.test(d.source)));
  if (refused) throw new PasteFormatUnavailable(refused.message, explicit || text);
  // Keep the original normalized input with this clipboard plan. A peer
  // parses it again rather than trusting arbitrary runs or a ready flag.
  return { ...plan, ready: true, clipboardSource: source };
}

// Numbers and periods alone are ambiguous in official correspondence.
// Explicit Markdown MIME and fenced GFM still go through the full parser.
export function hasMarkdownSyntax(text: string) {
  return /^ {0,3}(?:#{1,6}[ \t\u00a0]+\S|(?:`{3,}|~{3,})|>[ \t]*\S|[-+*][ \t]+\S)/m.test(text) ||
    /^[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*\|/m.test(text) ||
    /^ {0,3}\S[^\n]*\n {0,3}(?:=+|-+)[ \t]*$/m.test(text) ||
    ["*", "_", "~", "`"].some(marker => {
      const first = text.indexOf(marker);
      return first !== -1 && text.indexOf(marker, first + 1) !== -1;
    }) ||
    /\[[^\]\n]+\]\([^)\n]+\)/u.test(text);
}

export type ClipboardInput = {text:string; explicit?:string; symbols?:boolean; probe?:string};
export function parseClipboardInput({text,explicit,symbols,probe}:ClipboardInput) {
  const html=probe ? marked.parser(boundedMarkdown(probe,{gfm:true})) : undefined;
  return {html,plan:clipboardMarkdown(text,explicit,symbols)};
}
