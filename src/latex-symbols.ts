// Text import only. A complete inline command is one ordinary Unicode symbol.
// No TeX evaluation, argument parsing, unit inference or formula objects.
const symbols = new Map(Object.entries({
  rightarrow: "→", leftarrow: "←", leftrightarrow: "↔", uparrow: "↑", downarrow: "↓",
  Rightarrow: "⇒", Leftarrow: "⇐", Leftrightarrow: "⇔",
  times: "×", div: "÷", cdot: "⋅", pm: "±", mp: "∓",
  le: "≤", leq: "≤", ge: "≥", geq: "≥", ne: "≠", neq: "≠", approx: "≈", infty: "∞",
}));

export function hasMathNotation(text: string) {
  return text.includes("$") || /\\(?:\(|\[)[^\\\n]*\\/.test(text);
}

// Consume unsupported and escaped math as an opaque span as well. Otherwise
// an inner marker could be interpreted as Markdown, or paired with a later $.
export function mathSpan(source: string, start: number) {
  let open = start;
  while (source[open] === "\\") open++;
  const dollars = source[open] === "$";
  const pair = !dollars && open > start && (source[open] === "(" || source[open] === "[");
  if (!dollars && !pair) return;
  const display = dollars && source[open + 1] === "$";
  const from = open + (display ? 2 : 1);
  const close = pair ? (source[open] === "(" ? "\\)" : "\\]") : display ? "$$" : "$";
  let end = from, depth = 0;
  while (end < source.length) {
    if (!depth && source.startsWith(close, end)) break;
    const c = source[end];
    if (!display && !pair && (c === "\r" || c === "\n")) break;
    // Nested text and escaped dollars belong to the same opaque formula.
    if (c === "\\" && (source[end + 1] === "{" || source[end + 1] === "}" ||
        (source[end + 1] === "$" && open === start))) end++;
    else if (c === "{") depth++;
    else if (c === "}" && depth) depth--;
    end++;
  }
  const closed = source.startsWith(close, end);
  const body = source.slice(from, end);
  // Leave an ordinary currency prefix and unrelated Markdown punctuation
  // to the caller. A formula starting later can still be recognized.
  if (!depth && !pair && !display && !body.includes("\\") &&
      (!closed || !/[{}_^*]/.test(body) || /^\d/.test(body) && /\s$/.test(body))) return;
  if (pair && !closed && !/[\\$]/.test(body)) return;
  const raw = source.slice(start, end + (closed ? close.length : 0));
  // Two adjacent complete inline commands share no delimiters. A stray
  // second closing dollar is ambiguous and must stay literal.
  const command = dollars && !display && open === start && closed &&
    (source[end + 1] !== "$" || /^ *\\[a-zA-Z]+ *\$/.test(source.slice(end + 2))) &&
    /^ *\\([a-zA-Z]+) *$/.exec(body);
  const text = command && symbols.get(command[1]) || raw;
  return { raw, text };
}

// Non-Markdown inputs (clipboard text, DocumentSpec) never pass through a
// Markdown renderer. Leave code, URLs, escapes and unclosed spans literal.
export function latexSymbols(text: string, accept?: (start: number, end: number, symbol: string) => boolean): string {
  if (!hasMathNotation(text)) return text;
  const starts = /\]\(|\/\/|www\.|mailto:|~{3,}|\x60+|\\+|\$/gi;
  const parts: string[] = [];
  let last = 0;
  for (let match; (match = starts.exec(text));) {
    const marker = match[0], at = match.index;
    // Plain-text fields can contain Markdown destinations, including
    // relative ones. Keep the destination literal even with nested parens.
    if (marker === "](") {
      let depth = 1;
      while (starts.lastIndex < text.length && depth) {
        const c = text[starts.lastIndex++];
        if (c === "\r" || c === "\n") break;
        if (c === "\\" && /[()\\]/.test(text[starts.lastIndex])) starts.lastIndex++;
        else if (c === "(") depth++;
        else if (c === ")") depth--;
      }
      continue;
    }
    if (marker === "//" || /^[a-z]/i.test(marker)) {
      while (starts.lastIndex < text.length && !/[\s<>"']/.test(text[starts.lastIndex])) starts.lastIndex++;
      continue;
    }
    if (marker[0] === "\x60" || marker[0] === "~") {
      const close = text.indexOf(marker, starts.lastIndex);
      if (close < 0) break;
      starts.lastIndex = close + marker.length;
      continue;
    }
    const span = mathSpan(text, at);
    if (!span) continue;
    starts.lastIndex = at + span.raw.length;
    if (span.raw === span.text || (accept && !accept(at, starts.lastIndex, span.text))) continue;
    parts.push(text.slice(last, at), span.text);
    last = starts.lastIndex;
  }
  return last ? parts.join("") + text.slice(last) : text;
}
