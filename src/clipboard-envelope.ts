export const CLIPBOARD_MIME = "web application/vnd.rhwp-next.body+json";
export const MAX_CLIPBOARD_BYTES = 8 * 1024 * 1024;
const marker = "data-rhwp-next-clipboard";
const markerAttribute = new RegExp(`${marker}="([A-Za-z0-9+/=]+)"`, "g");
const chunkSize = 4096;
const chunkStart = `<!--${marker}:chunks-->`;
const chunkEnd = `<!--/${marker}:chunks-->`;
const chunkTag = new RegExp(`<!--${marker}:([A-Za-z0-9+/=]{1,${chunkSize}})-->\\s*`, "y");
const header = { format: "rhwp-next-body", version: 1, encoding: "hwpx-fragment" } as const;

export function hasClipboardMarker(html: string) {
  return html.includes(marker);
}

export const encodeClipboardBytes = (bytes: Uint8Array) => {
  const native=(bytes as Uint8Array & {toBase64?:()=>string}).toBase64;
  if(native)return native.call(bytes);
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192)
    text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
};
export type PairMode = "pair-text-first" | "pair-image-first";
// A number is a row-major ordinal *within* the selected physical cells.
// No wire value can name an arbitrary document cell.
export type PairDestination = number | "repeat" | "split";
function checkedDestination(value:unknown):PairDestination | undefined {
  if (value === undefined || value === "repeat" || value === "split" ||
      typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return value;
  throw Error("혼합 붙여넣기의 대상 셀을 확인할 수 없습니다.");
}
export function pairDestination(wire: string) {
  return checkedDestination(JSON.parse(wire).pairDestination);
}
const isPairMode = (mode: unknown): mode is PairMode => mode === "pair-text-first" || mode === "pair-image-first";
// This is routing metadata only. The native fragment and actual text/picture
// order are validated independently on the author, server and each replica.
export function pairMode(wire: unknown): PairMode | undefined {
  if (typeof wire !== "string" || wire.length > MAX_CLIPBOARD_BYTES * 1.4 || !wire.includes('"pair-')) return;
  const mode = JSON.parse(wire)?.paragraphMode;
  return isPairMode(mode) ? mode : undefined;
}
export type ClipboardParagraphMode = PairMode | "retain-target-for-inline-text" |
  "retain-target-at-body-end" | "retain-target-for-native-range";

export type ClipboardFragmentMetadata = { scope: "nested"; tableGrid?: true; cellGrid?: true } |
  { paragraphMode: ClipboardParagraphMode; completeParagraph?: true; pairDestination?: PairDestination } | { tableGrid: true };

export function clipboardEnvelope(
  bytes: Uint8Array,
  metadata?: ClipboardFragmentMetadata,
) {
  if (bytes.length > MAX_CLIPBOARD_BYTES)
    throw Error("클립보드 크기 제한은 8 MiB입니다.");
  return { ...header, ...metadata, payload: encodeClipboardBytes(bytes) };
}

function clipboardHTMLPrefix(wire: string) {
  const encoded = encodeClipboardBytes(new TextEncoder().encode(wire));
  if (encoded.length <= chunkSize) return `<div ${marker}="${encoded}">`;
  // Large attributes make external HTML readers parse megabytes of Onedit
  // data. Comments carry the same fragment without changing the visible HTML.
  const chunks = [chunkStart];
  for (let i = 0; i < encoded.length; i += chunkSize)
    chunks.push(`<!--${marker}:${encoded.slice(i, i + chunkSize)}-->`);
  chunks.push(chunkEnd, "<div>");
  return chunks.join("\n");
}

export function wrapClipboardHTML(wire: string, content: string) {
  return `${clipboardHTMLPrefix(wire)}${content}</div>`;
}

export function replaceClipboardHTMLWire(html: string, previous: string, next: string) {
  const prefix = clipboardHTMLPrefix(previous);
  if (!html.startsWith(prefix)) throw Error("셀 클립보드 wrapper 갱신 실패");
  return clipboardHTMLPrefix(next) + html.slice(prefix.length);
}

const decode = (text: string, limit = MAX_CLIPBOARD_BYTES) => {
  if (text.length > limit * 1.4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text))
    throw Error("클립보드 데이터 크기 또는 인코딩이 올바르지 않습니다.");
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  // atob returns one byte per UTF-16 code unit. Fill directly rather than
  // allocating an iterable conversion and calling a mapper for every byte.
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
};
export function decodeEnvelope(wire: string, nativeHancomRange = false) {
  if (wire.length > MAX_CLIPBOARD_BYTES * 1.4)
    throw Error("클립보드 크기 제한을 초과했습니다.");
  const data = JSON.parse(wire);
  if (
    data?.format !== header.format ||
    data.version !== header.version ||
    data.encoding !== header.encoding ||
    typeof data.payload !== "string"
  )
    throw Error("지원하지 않거나 손상된 RHWP 클립보드 형식입니다.");
  if (checkedDestination(data.pairDestination) !== undefined && !isPairMode(data.paragraphMode))
    throw Error("혼합 붙여넣기 외에는 대상 셀을 지정할 수 없습니다.");
  if (isPairMode(data.paragraphMode) && Object.keys(data).some(key =>
      !["format","version","encoding","paragraphMode","payload","pairDestination"].includes(key)))
    throw Error("텍스트와 그림을 함께 붙일 조각에 다른 형식이 포함되어 있습니다.");
  if (data.paragraphMode !== undefined && !isPairMode(data.paragraphMode) &&
      data.paragraphMode !== "retain-target-at-body-end" && data.paragraphMode !== "retain-target-for-inline-text" && (data.paragraphMode !== "retain-target-for-native-range" || !nativeHancomRange))
    throw Error("지원하지 않는 클립보드 문단 결합 방식입니다.");
  if (data.completeParagraph !== undefined && (data.completeParagraph !== true ||
      data.scope !== undefined || data.paragraphMode !== "retain-target-for-inline-text"))
    throw Error("클립보드의 전체 문단 범위를 확인할 수 없습니다.");
  if (data.tableGrid !== undefined && (data.tableGrid !== true ||
      data.paragraphMode !== undefined || data.cellBlock !== undefined))
    throw Error("지원하지 않는 표 클립보드 형식입니다.");
  if (data.cellGrid !== undefined &&
      (data.cellGrid !== true || data.tableGrid !== true || data.scope !== "nested"))
    throw Error("지원하지 않는 셀 범위 클립보드 형식입니다.");
  if (data.cellBlock !== undefined && (data.cellBlock !== "single-content" ||
      data.scope !== undefined || data.paragraphMode !== undefined))
    throw Error("지원하지 않는 셀 블록 클립보드 형식입니다.");
  if (data.cellBlockContent !== undefined &&
      (data.scope !== "nested" || data.cellBlock !== undefined || data.paragraphMode !== undefined ||
       typeof data.cellBlockContent !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(data.cellBlockContent)))
    throw Error("지원하지 않는 한 셀 클립보드 형식입니다.");
  const bytes = decode(data.payload);
  if (bytes.length > MAX_CLIPBOARD_BYTES)
    throw Error("클립보드 크기 제한을 초과했습니다.");
  return bytes;
}

export function singleCellBlockContent(wire: string): string | undefined {
  const data = JSON.parse(wire);
  if (data?.cellBlock !== "single-content" && data?.cellBlockContent === undefined) return;
  decodeEnvelope(wire);
  if (data.cellBlock === "single-content") return wire;
  return JSON.stringify({ ...header, cellBlock: "single-content", payload: data.cellBlockContent });
}
export function envelopeFromHTML(html: string): string | undefined {
  if (html.length > MAX_CLIPBOARD_BYTES * 2)
    throw Error("HTML 클립보드 크기 제한을 초과했습니다.");
  if (!hasClipboardMarker(html)) return undefined;
  const invalid = () => Error("손상되거나 중복된 RHWP HTML 클립보드입니다.");
  const matches = [...html.matchAll(markerAttribute)];
  const start = html.indexOf(chunkStart), end = html.indexOf(chunkEnd);
  let encoded: string;
  if (start === -1 && end === -1) {
    if (matches.length !== 1 || html.includes(`<!--${marker}:`)) throw invalid();
    encoded = matches[0][1];
  } else {
    if (matches.length || start === -1 || end <= start ||
        html.indexOf(chunkStart, start + 1) !== -1 ||
        html.indexOf(chunkEnd, end + 1) !== -1) throw invalid();
    const chunks: string[] = [];
    const first = start + chunkStart.length;
    const before = html.indexOf(`<!--${marker}:`);
    if (before !== start || html.indexOf(`<!--${marker}:`, end + chunkEnd.length) !== -1) throw invalid();
    let cursor = first + (/^\s*/.exec(html.slice(first))?.[0].length ?? 0);
    while (cursor < end) {
      chunkTag.lastIndex = cursor;
      const match = chunkTag.exec(html);
      if (!match || chunkTag.lastIndex > end ||
          (chunkTag.lastIndex < end && match[1].length !== chunkSize)) throw invalid();
      chunks.push(match[1]);
      cursor = chunkTag.lastIndex;
    }
    if (cursor !== end || !chunks.length) throw invalid();
    encoded = chunks.join("");
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(
    decode(encoded, MAX_CLIPBOARD_BYTES * 1.5),
  );
}
