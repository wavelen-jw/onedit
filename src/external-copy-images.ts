import { encodeClipboardBytes, MAX_CLIPBOARD_BYTES } from "./clipboard-envelope.js";
import { decodePictureBytes } from "./pictures.js";

const preference = "onedit.clipboard.compressExternalImages";
let tabPreference: boolean | undefined;
const minimumBytes = 256 * 1024;
const pngPrefix = "data:image/png;base64,";

export function externalCopyCompressionEnabled(): boolean {
  if (tabPreference !== undefined) return tabPreference;
  try { return localStorage.getItem(preference) !== "0"; }
  catch { return true; }
}

export function externalCopySetting(doc: Document) {
  const section = doc.createElement("section");
  const heading = doc.createElement("h3");
  heading.textContent = "복사하기";
  const label = doc.createElement("label");
  const checkbox = doc.createElement("input");
  checkbox.id = "compress-external-copy-images";
  checkbox.type = "checkbox";
  label.append(checkbox, " 외부 앱에 복사할 때 큰 그림 압축");
  const hint = doc.createElement("p");
  hint.className = "manager-note";
  hint.id = "external-copy-images-help";
  hint.textContent = "큰 불투명 PNG를 JPEG로 복사합니다. 작은 글씨나 선이 흐려질 수 있습니다. 온편집끼리는 원본을 사용합니다.";
  checkbox.setAttribute("aria-describedby", hint.id);
  checkbox.onchange = () => {
    try {
      localStorage.setItem(preference, checkbox.checked ? "1" : "0");
      tabPreference = undefined;
    } catch {
      tabPreference = checkbox.checked;
      hint.textContent = "이 탭에서만 설정이 유지됩니다. 외부 복사 시 JPEG 압축으로 작은 글씨나 선이 흐려질 수 있습니다.";
    }
  };
  section.append(heading, label, hint);
  return {section, refresh: () => { checkbox.checked = externalCopyCompressionEnabled(); }};
}

// Limit decoding before allocating a canvas. Keep potentially transparent and
// animated PNGs intact, including RGB images with a transparent color key.
function canConvert(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 33 || view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a ||
      view.getUint32(12) !== 0x49484452 || ![0, 2, 3].includes(bytes[25]) ||
      view.getUint32(16) * view.getUint32(20) > 8_000_000) return false;
  for (let at = 8; at + 12 <= bytes.length;) {
    const kind = view.getUint32(at + 4);
    at += view.getUint32(at) + 12;
    // tRNS, acTL and eXIf may affect transparency, animation or orientation.
    if (at > bytes.length || kind === 0x74524e53 || kind === 0x6163544c || kind === 0x65584966) return false;
    if (kind === 0x49454e44) return at === bytes.length;
  }
  return false;
}

async function compactPNG(url: string): Promise<string> {
  try {
    const binary = atob(url.slice(pngPrefix.length));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
    if (!canConvert(bytes)) return url;
    const canvas = document.createElement("canvas");
    await decodePictureBytes(bytes, undefined, bitmap => {
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw Error("Canvas unavailable");
      ctx.drawImage(bitmap, 0, 0);
    });
    const jpeg = await new Promise<Blob | null>(done => canvas.toBlob(done, "image/jpeg", 0.8));
    if (!jpeg || jpeg.type !== "image/jpeg" || jpeg.size >= bytes.length) return url;
    return "data:image/jpeg;base64," + encodeClipboardBytes(new Uint8Array(await jpeg.arrayBuffer()));
  } catch { return url; }
}

// Only replace image sources in the editor's generated HTML. Never load an
// external URL or reserialize the wrapper carrying the original HWPX bytes.
export function compactExternalHTML(html: string): Promise<string> | undefined {
  if (!html.includes(pngPrefix)) return;
  const images = [...html.matchAll(/<img\b[^>]*?\ssrc="(data:image\/png;base64,[A-Za-z0-9+/=]+)"/gi)]
    .filter(([,url]) => url.length - pngPrefix.length >= 4 * Math.ceil(minimumBytes / 3) &&
      url.length - pngPrefix.length <= 4 * Math.ceil(MAX_CLIPBOARD_BYTES / 3));
  if (!images.length) return;
  return (async () => {
    const cache = new Map<string, string>();
    const parts: string[] = [];
    let from = 0;
    for (const match of images) {
      const url = match[1];
      const start = match.index + match[0].length - 1 - url.length;
      if (!cache.has(url)) cache.set(url, await compactPNG(url));
      parts.push(html.slice(from, start), cache.get(url)!);
      from = start + url.length;
    }
    return parts.join("") + html.slice(from);
  })();
}
