import {checkPasteWork} from "./paste-work.js";
import { clipboardPictures, maxMixedPictures, clipboardPicture, hancomMixedPicture, imageOnly, type HancomMixedPicture } from "./clipboard-image.js";
import { hasHancomClipboardMetadata } from "./external-text-format.js";
import { PasteFormatUnavailable } from "./paste-format-fallback.js";
import type { ClipboardData } from "./clipboard.js";
import { renderedResponseHtml, type ResponseTableSpacing } from "./clipboard-rendered-response.js";
import { CLIPBOARD_MIME, envelopeFromHTML, hasClipboardMarker, MAX_CLIPBOARD_BYTES } from "./clipboard-envelope.js";
import { compactExternalHTML, externalCopyCompressionEnabled } from "./external-copy-images.js";
export const MARKDOWN_FLAVORS = ["text/markdown", "web text/markdown"] as const;
export type ClipboardRead = ClipboardData & { plainAlternative?: string; markdown?: string; mixedPicture?: HancomMixedPicture; responseSpacing?: ResponseTableSpacing[] };
export type NativePastePayload = {files: File[]; advertisedFiles?: boolean; trusted?: boolean; hancomQaPrepared?: boolean; html: string; text: string; structured?: string; markdown?: string};

// The browser can still deliver a user-initiated paste event when its async
// clipboard API is blocked. Leave the notice to the existing paste result UI.
function clipboardReadDenied() {
  const shortcut = /^(Mac|iPhone|iPad|iPod)/i.test(navigator.platform) ? "⌘V" : "Ctrl+V";
  return Error(`클립보드를 읽을 권한이 없습니다. 문서에서 ${shortcut}를 눌러 붙여넣으세요.`);
}

function assertClipboardContext(name: "clipboard-read" | "clipboard-write") {
  if (!document.hasFocus())
    throw Error("편집기에 포커스를 둔 뒤 다시 시도하세요.");
  const policy = (
    document as Document & {
      featurePolicy?: { allowsFeature(name: string): boolean };
    }
  ).featurePolicy;
  if (policy && !policy.allowsFeature(name)) {
    if (name === "clipboard-read") throw clipboardReadDenied();
    throw Error(`iframe 권한 정책에서 ${name} 접근을 차단했습니다.`);
  }
}

async function permission(name: "clipboard-read" | "clipboard-write") {
  assertClipboardContext(name);
  // A query observes an explicit denial; it never requests or changes permission.
  let status: PermissionStatus | undefined;
  try {
    status = await navigator.permissions?.query({
      name: name as PermissionName,
    });
  } catch {
    /* Browser may not expose this descriptor. The actual API still enforces it. */
  }
  if (status?.state === "denied") {
    if (name === "clipboard-read") throw clipboardReadDenied();
    throw Error(`클립보드 권한이 거절되었습니다: ${name}`);
  }
  return status?.state;
}
async function bounded<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              Error(
                "클립보드 응답 시간이 초과되었습니다. 문서는 변경하지 않았습니다.",
              ),
            ),
          10000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer!);
  }
}
function htmlCarriesFragment(data: ClipboardData) {
  if (!hasClipboardMarker(data.html)) return false;
  try {
    return envelopeFromHTML(data.html) === data.structured;
  } catch {
    return false;
  }
}

// A custom flavor is not an escape hatch for an HTML or plain payload
// that the receiving tab cannot accept. Check before writing (also for cut).
// A UTF-16 unit encodes to at most three UTF-8 bytes, so ordinary selections
// need no allocation, even for non-ASCII text.
function requireReadableFlavors(...values: (string | undefined)[]) {
  const limit = MAX_CLIPBOARD_BYTES * 2;
  for (const value of values) {
    if (!value || value.length * 3 <= limit) continue;
    if (value.length > limit || new TextEncoder().encode(value).byteLength > limit)
      throw Error("클립보드 크기 제한을 초과했습니다.");
  }
}

// Write to the browser's trusted copy event before it returns. Cut still waits
// for the separate OS write acknowledgment before changing the document.
export async function writeClipboard(
  data: ClipboardData, operation: "copy" | "cut", nativeCopy?: DataTransfer,
): Promise<string> {
  requireReadableFlavors(data.html, data.text, data.structured);
  // Avoid requesting a second, custom clipboard flavor when the standard
  // HTML already carries the exact fragment. Cut still awaits write() below.
  const standard = !data.structured || htmlCarriesFragment(data);
  const format = data.html ? "HTML 클립보드 (RHWP fragment 포함)" : "텍스트 클립보드 (서식 제외)";
  if (operation === "copy" && data.structured && standard && externalCopyCompressionEnabled() &&
      typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
    assertClipboardContext("clipboard-write");
    const compact = compactExternalHTML(data.html);
    if (compact) {
      // Reserve a single clipboard write during the gesture. Only its external
      // HTML image representation changes; the embedded fragment stays intact.
      await navigator.clipboard.write([new ClipboardItem({
        "text/plain": new Blob([data.text], {type:"text/plain"}),
        "text/html": compact.then(html => new Blob([html], {type:"text/html"})),
      })]);
      return format;
    }
  }
  if (operation === "copy" && nativeCopy && standard) {
    assertClipboardContext("clipboard-write");
    nativeCopy.setData("text/plain", data.text);
    if (data.html) nativeCopy.setData("text/html", data.html);
    return format;
  }
  if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined")
    throw Error("이 브라우저는 확인 가능한 클립보드 쓰기를 지원하지 않습니다.");
  await permission("clipboard-write");
  const types: Record<string, Blob> = {
    "text/plain": new Blob([data.text], { type: "text/plain" }),
  };
  if (data.html)
    types["text/html"] = new Blob([data.html], { type: "text/html" });
  const custom = !standard && ClipboardItem.supports?.(CLIPBOARD_MIME);
  if (custom)
    types[CLIPBOARD_MIME] = new Blob([data.structured!], {
      type: "application/vnd.rhwp-next.body+json",
    });
  await bounded(navigator.clipboard.write([new ClipboardItem(types)]));
  return custom ? "구조화된 OS 클립보드" : format;
}
function validateImageOnly(html: string, text: string, image: Blob, fileName?: string) {
  try { imageOnly(html, text, fileName); }
  catch (e) {
    // A companion raster has no reliable insertion point. Let the user
    // choose it explicitly, without ever resolving an HTML source or
    // reading the system clipboard again after the dialog.
    const offerImage = text.trim() && !hasHancomClipboardMetadata(html) &&
      !/<\s*img\b/i.test(html) && /^image\/(png|jpeg)$/i.test(image.type) &&
      image.size > 0 && image.size <= 20 * 1024 * 1024;
    throw new PasteFormatUnavailable(e instanceof Error ? e.message : String(e), text,
      offerImage ? () => bounded(clipboardPicture(image)) : undefined,
      !!offerImage && !html.trim() && image.size <= MAX_CLIPBOARD_BYTES);
  }
}
async function readHancomMixed(html: string, text: string, images: readonly Blob[], fileName?: string): Promise<ClipboardRead | undefined> {
  if (!hasHancomClipboardMetadata(html) || !/<img\b/i.test(html)) return;
  try {
    if (images.length > 1) throw Error("한/글 본문과 함께 복사된 그림 파일이 여러 개입니다.");
    const mixedPicture = await bounded(hancomMixedPicture(html, text, images[0], fileName));
    if (mixedPicture && mixedPicture.file.bytes.length > MAX_CLIPBOARD_BYTES)
      throw Error("혼합 붙여넣기의 그림 크기 제한은 8 MiB입니다.");
    if (mixedPicture) return { html, text, mixedPicture };
  } catch (error) {
    throw new PasteFormatUnavailable(error instanceof Error ? error.message : "한/글 그림 원본을 확인할 수 없습니다.", text);
  }
}
async function choosePasteFormat(
  html: string,
  text: string,
  readImages: () => readonly Blob[] | Promise<readonly Blob[]>,
  readMarkdown: () => string | undefined | Promise<string | undefined>,
  missingImageReason?: string,
): Promise<ClipboardRead> {
  checkPasteWork({html,text});
  // An RHWP envelope is the authoritative fragment even when the browser
  // supplies an alternate thumbnail. The paste command validates the envelope.
  if (hasClipboardMarker(html)) return { html, text };

  const images = await readImages();
  const image = images[0];
  const fileName = image instanceof File ? image.name : undefined;
  const mixed = await readHancomMixed(html, text, images, fileName);
  if (mixed) return mixed;
  if (image) {
    if (images.length !== 1) {
      // Only independent plain text and actual raster files have a user-
      // selectable ordering. HTML slots or file paths do not establish one.
      const multiple = text.trim() && !html.trim() && images.length <= maxMixedPictures &&
        images.every(b => b.size && /^image\/(png|jpeg)$/i.test(b.type)) &&
        images.reduce((sum,b) => sum+b.size,0) <= MAX_CLIPBOARD_BYTES;
      throw new PasteFormatUnavailable("텍스트와 함께 붙일 그림 원본을 모두 확인할 수 없습니다.", text,
        undefined, !!multiple, multiple ? () => bounded(clipboardPictures(images)) : undefined);
    }
    validateImageOnly(html, text, image, fileName);
    return { text: "", html: "", image: await bounded(clipboardPicture(image, html)) };
  }
  if (missingImageReason) throw new PasteFormatUnavailable(missingImageReason, text);

  const markdown = await readMarkdown();
  if(markdown)checkPasteWork({text:markdown});
  if (!html && !text && !markdown)
    throw new PasteFormatUnavailable("붙일 수 있는 클립보드 내용이 없습니다.");
  const responseSpacing: ResponseTableSpacing[] = [];
  let content: string;
  try {
    content = renderedResponseHtml(html, text, responseSpacing) ?? html;
  } catch (error) {
    // A separate Markdown flavor has its own limits and takes precedence.
    if (!(error instanceof PasteFormatUnavailable) || !markdown) throw error;
    return { text: text || markdown, html: "", markdown };
  }
  return { text: text || markdown || "", html: content, markdown, ...(responseSpacing.length ? { responseSpacing } : {}) };
}

async function readItemText(item: ClipboardItem, type: string) {
  if (!item.types.includes(type)) return "";
  const blob = await bounded(item.getType(type));
  if (blob.size > MAX_CLIPBOARD_BYTES * 2)
    throw Error("클립보드 크기 제한을 초과했습니다.");
  return blob.text();
}

// Chrome can hide web custom formats from the paste event. Only supplement a
// trusted event with an already permitted clipboard item that matches it.
async function matchingMarkdown(data: NativePastePayload) {
  if (!data.trusted || !data.text || hasHancomClipboardMetadata(data.html) || !navigator.clipboard?.read) return;
  try {
    if (await permission("clipboard-read") !== "granted") return;
    const items = await bounded(navigator.clipboard.read());
    if (items.length !== 1) return;
    const [item] = items;
    const flavor = MARKDOWN_FLAVORS.find(type => item.types.includes(type));
    if (!flavor || item.types.includes(CLIPBOARD_MIME)) return;
    if (await readItemText(item, "text/plain") !== data.text ||
        await readItemText(item, "text/html") !== data.html) return;
    return await readItemText(item, flavor);
  } catch {
    // The original paste event is usable even if the supplementary read fails.
  }
}

// The browser paste event owns these synchronously captured strings and files.
export async function readNativePaste(data: NativePastePayload, plainOnly = false): Promise<ClipboardRead> {
  checkPasteWork(data);
  requireReadableFlavors(data.html, data.text, data.structured, data.markdown);
  if (plainOnly) return plainPaste(data.text || data.markdown);
  if (data.structured) return { text: data.text, html: data.html, structured: data.structured };
  return choosePasteFormat(
    data.html, data.text, () => data.files, () => data.markdown || matchingMarkdown(data),
    data.advertisedFiles ? "브라우저에서 클립보드 파일 데이터를 읽을 수 없습니다." : undefined,
  );
}
function plainPaste(text?: string): ClipboardRead {
  if (!text) throw Error("클립보드에 붙일 일반 텍스트가 없습니다.");
  checkPasteWork({text});
  return { text, html: "" };
}

export async function readClipboard(plainOnly = false): Promise<ClipboardRead> {
  try {
    return await readClipboardContents(plainOnly);
  } catch (error) {
    if (error instanceof Error && (error.name === "NotAllowedError" || error.name === "SecurityError"))
      throw clipboardReadDenied();
    throw error;
  }
}

async function readClipboardContents(plainOnly: boolean): Promise<ClipboardRead> {
  if (!navigator.clipboard?.read)
    throw Error("이 브라우저는 클립보드 읽기를 지원하지 않습니다.");
  await permission("clipboard-read");
  const items = await bounded(navigator.clipboard.read());
  if (items.length !== 1) {
    // Separate ClipboardItems can be separate files. Different image MIME
    // representations of the *same* item must never become extra pictures.
    const textItems = items.filter(item=>item.types.includes("text/plain"));
    if (items.length > maxMixedPictures+1 || textItems.length!==1 ||
        items.some(item=>item.types.some(t=>!["text/plain","image/png","image/jpeg"].includes(t))))
      throw Error("클립보드에서 한 가지 일반 텍스트와 그림 파일을 선택하세요.");
    const text = await readItemText(textItems[0],"text/plain");
    if (plainOnly) return plainPaste(text);
    return choosePasteFormat("", text, async()=>{
      const images:Blob[]=[];
      let remaining=MAX_CLIPBOARD_BYTES;
      for (const item of items) {
        const type=item.types.find(t=>t.startsWith("image/"));
        if (!type) continue;
        const image=await bounded(item.getType(type));
        if ((remaining-=image.size)<0 || images.length>=maxMixedPictures)
          throw new PasteFormatUnavailable("혼합 붙여넣기의 그림 크기 제한을 초과했습니다.",text);
        images.push(image);
      }
      return images;
    },()=>undefined);
  }
  const item = items[0];
  const read = (type: string) => readItemText(item, type);
  if (plainOnly) {
    const text = await read("text/plain") || await read("text/markdown") || await read("web text/markdown");
    return plainPaste(text);
  }
  if (item.types.includes(CLIPBOARD_MIME)) {
    const structured = await read(CLIPBOARD_MIME);
    // An optional plain flavor must not change the established rich import.
    const plainAlternative = await read("text/plain").catch(() => "");
    return { text: "", html: "", structured, plainAlternative };
  }
  const html = await read("text/html"), text = await read("text/plain");
  return choosePasteFormat(
    html,
    text,
    async () => {
      const raster = ["image/png", "image/jpeg"].find(type => item.types.includes(type));
      return raster ? [await bounded(item.getType(raster))] : [];
    },
    async () => await read("text/markdown") || await read("web text/markdown"),
    item.types.some(type => type.startsWith("image/"))
      ? "브라우저가 제공한 그림 형식을 지원하지 않습니다. PNG/JPEG 데이터가 필요합니다."
      : undefined,
  );
}
