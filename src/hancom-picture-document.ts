import type { HwpDocument } from "../development/core/rhwp.js";
import { MAX_CLIPBOARD_BYTES } from "./clipboard-envelope.js";
import { hasHancomClipboardMetadata, normalizeHancomClipboardText } from "./external-text-format.js";
import { decodePictureBytes } from "./pictures.js";
import { rewriteHwpxXmlMember } from "./clipboard-section-zip.js";

const SECTION = 0x73656364, COLUMNS = 0x636f6c64, TABLE = 0x74626c20, SHAPE = 0x67736f20;
const PAGE_NUMBER = 0x70676e70, MAIL_START = 0x25686c6b, MAIL_END = 0x00686c6b;
const HEAD = 0x68656164, FOOT = 0x666f6f74, OVERLAP = 0x74637073;
const MEMO_START = 0x25256d65, MEMO_END = 0x00256d65;
const CLICK_START = 0x25636c6b, CLICK_END = 0x09636c6b;
const PICTURE = 611346787;
const paragraphNamespace = "http://www.hancom.co.kr/hwpml/2011/paragraph";
const mailAddress = /^mailto:[A-Za-z0-9.!#$%&'*+/=?^_{`|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;
const fields = new Set("documentPr dh bf cp tp nu bu pp st mp ro sl cs bi bidt".split(" "));
type ModelObject = Record<string, unknown>;
type CellPath = { controlIndex: number; cellIndex: number; cellParaIndex: number };
type Location = { section: number; para: number; path: CellPath[] };
type Picture = Location & {
  control: number; ref: string; width: number; height: number; inline: boolean;
  crop: [number, number, number, number]; cropped: boolean;
};
type Table = Location & { control: number; rows: number; columns: number; cells: number };
type Mail = Location & { uri: string; text: string; start: number; end: number };

function check(test: unknown): asserts test {
  if (!test) throw Error("한/글 표·그림의 위치 또는 내장 원본을 확인하지 못했습니다.");
}
function record(value: unknown): ModelObject {
  check(value && typeof value === "object" && !Array.isArray(value));
  return value as ModelObject;
}
function array(value: unknown): unknown[] {
  check(Array.isArray(value));
  return value;
}
function reference(value: unknown): string {
  check(typeof value === "string" && /^[a-f0-9]{24}$/i.test(value));
  return value;
}
function dimension(value: unknown): number {
  check(typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 72000);
  return value;
}
function readGraph(model: ModelObject) {
  const body = record(model.ro), cells = record(model.sl), controls = record(model.cs);
  const seenBody = new Set<string>(), seenCells = new Set<string>(), seenControls = new Set<string>();
  const pictures: Picture[] = [], tables: Table[] = [];
  const sections: number[] = [];
  const sectionStarts = new Set<number>();
  const columnStarts = new Set<number>();
  let columnCount = 0;
  const mail: Mail[] = [];
  const allText: string[] = [], decoratedText: string[] = [], bodyAndCellText: string[] = [], captions: string[] = [];
  const bands: { name: "header" | "footer"; apply: number; text: string }[] = [];
  const overlaps: { width: number; border: number; mode: number; text: string; count: number }[] = [];
  const memos: { command: string; text: string }[] = [];
  const memoAnchors = new Set<string>();
  const memoLists = new Map<string, ModelObject>();
  const sectionOwners = new Set<string>();
  const inputFields: string[] = [];
  const inputAnchors = new Map<string, number>();
  const paragraphProperties = record(model.pp), bulletDefinitions = record(model.bu);
  let pageNumbers = 0, fixedSpaces = 0;
  check(Object.keys(body).length <= 1000 && Object.keys(cells).length <= 8192 && Object.keys(controls).length <= 256);

  function visit(pool: ModelObject, next: unknown, owner?: Location, sublist?: "caption" | "nonBody") {
    const seen = owner || sublist ? seenCells : seenBody;
    const content: string[] = [];
    for (let para = 0; next !== ""; para++) {
      const id = reference(next);
      check(!seen.has(id));
      seen.add(id);
      const paragraph = record(pool[id]);
      next = paragraph.np;
      const bodyParagraph = !owner && !sublist;
      if (bodyParagraph) {
        check(typeof paragraph.bf === "number" && Number.isInteger(paragraph.bf) && paragraph.bf >= 0);
        if (paragraph.bf & 1) {
          check(sections.length < 16 && !memoAnchors.size && !inputAnchors.size);
          sections.push(0);
        }
        check(sections.length);
      }
      const section = owner?.section ?? sections.length - 1;
      const localPara = bodyParagraph ? sections[section]++ : para;
      const properties = record(paragraphProperties[reference(paragraph.pp)]);
      if (properties.ht === 3 && sublist !== "nonBody") {
        const bullet = record(bulletDefinitions[reference(properties.hi)]);
        check(typeof bullet.ch === "string" && Array.from(bullet.ch).length === 1 &&
          !/\p{C}/u.test(bullet.ch) && bullet.ui === false && Object.keys(record(bullet.im)).length === 0);
        decoratedText.push(bullet.ch);
      }
      const location: Location = owner ? {
        section,
        para: owner.para,
        path: owner.path.map((hop, i) => i === owner.path.length - 1 ? { ...hop, cellParaIndex: para } : hop),
      } : { section, para: localPara, path: [] };
      let index = 0, offset = 0;
      let field: { id: string; uri: string; start: number; text: string } | undefined;
      for (const run of array(paragraph.ru)) for (const chunk of array(record(run).ch)) {
        const inline = record(chunk);
        if (typeof inline.t === "string") {
          check(Object.keys(inline).length === 1 && !/[\u0000-\u0008\u000b-\u001e]/.test(inline.t));
          fixedSpaces += inline.t.match(/\u001f/g)?.length ?? 0;
          if (sublist === "nonBody") {
            content.push(inline.t);
            continue;
          }
          allText.push(inline.t);
          decoratedText.push(inline.t);
          if (sublist !== "caption") bodyAndCellText.push(inline.t);
          offset += Array.from(inline.t).length;
          if (field) field.text += inline.t;
          continue;
        }
        if (inline.cc === 9) {
          check(sublist !== "nonBody" && !field && Object.keys(inline).length === 4 && typeof inline.wi === "number" &&
            Number.isSafeInteger(inline.wi) && inline.wi >= 0 && inline.wi <= 2147483647 &&
            typeof inline.le === "number" && Number.isSafeInteger(inline.le) && inline.le >= 0 && inline.le <= 255 &&
            typeof inline.ty === "number" && Number.isSafeInteger(inline.ty) && inline.ty >= 0 && inline.ty <= 3);
          offset++;
          continue;
        }
        check(!sublist);
        const cid = reference(inline.co);
        const control = record(controls[cid]);
        check(!seenControls.has(cid) && Object.keys(inline).length === 3 &&
          inline.ci === control.ci && inline.cc === control.cc);
        seenControls.add(cid);
        if (control.ci === MAIL_START) {
          check(control.cc === 3 && !field && mail.length === 0);
          const data = record(control.fb), params = record(data.pa);
          check(typeof params.co === "string" && params.co.length <= 256 && params.pr === 0 && params.fi === false);
          const [uri, ...flags] = params.co.split(";");
          check(mailAddress.test(uri) && flags.join(";") === "2;0;0");
          field = { id: cid, uri, start: offset, text: "" };
        } else if (control.ci === MAIL_END) {
          check(control.cc === 4 && field && control.fo === field.id && field.text === field.uri.slice(7));
          mail.push({ ...location, uri: field.uri, text: field.text, start: field.start, end: offset });
          field = undefined;
        } else if (control.ci === SECTION) {
          check(!field && bodyParagraph && localPara === 0 && control.cc === 2 && !sectionStarts.has(section));
          sectionStarts.add(section);
          sectionOwners.add(cid);
          index++;
        } else if (control.ci === COLUMNS) {
          check(!field && control.cc === 2 && localPara === 0 &&
            (owner || !columnStarts.has(section)));
          if (!owner) columnStarts.add(section);
          columnCount++;
          index++;
        } else if (control.ci === PAGE_NUMBER) {
          check(!field && !owner && control.cc === 21 && pageNumbers < 32);
          const number = record(control.pn);
          check(typeof number.po === "number" && Number.isInteger(number.po) && number.po >= 0 && number.po <= 8 &&
            typeof number.ft === "number" && Number.isInteger(number.ft) && number.ft >= 0 &&
            typeof number.sc === "string" && Array.from(number.sc).length <= 1);
          pageNumbers++;
          index++;
        } else if (control.ci === HEAD || control.ci === FOOT) {
          const name = control.ci === HEAD ? "header" : "footer";
          check(!field && !owner && control.cc === (name === "header" ? 16 : 17));
          const band = record(control[name === "header" ? "he" : "fo"]);
          const apply = band.ap;
          check(typeof apply === "number" && Number.isInteger(apply) && apply >= 0 && apply <= 2);
          bands.push({ name, apply, text: readNonBodyList(band.so) });
          index++;
        } else if (control.ci === OVERLAP) {
          const overlap = record(control.co), {c1: border, cs: width, c2: mode} = overlap;
          check(!field && control.cc === 23 &&
            typeof border === "number" && Number.isInteger(border) && border >= 0 && border <= 6 &&
            typeof width === "number" && Number.isInteger(width) && width >= -128 && width <= 127 &&
            (mode === 0 || mode === 1));
          const text = overlap.c3, styles = array(overlap.cp);
          check(typeof text === "string" && Array.from(text).length > 0 && Array.from(text).length <= 10 &&
            !/\p{C}/u.test(text) && styles.length <= 10 && overlap.pc === styles.length);
          for (const item of styles) {
            const key = record(item).pi;
            if (key !== "") check(Object.hasOwn(record(model.cp), reference(key)));
          }
          overlaps.push({ border, width, mode, count: styles.length, text });
          // The Core importer consumes the overlap as Unicode scalar entries.
          overlap.c3 = Array.from(text);
          decoratedText.push(text);
          index++;
          offset++;
        } else if (control.ci === MEMO_START) {
          check(!owner && !field && control.cc === 3 && memoAnchors.size < 32);
          const memo = record(control.fb), params = record(memo.pa), command = params.co;
          check(typeof command === "string" && command.length <= 1024 && params.pr === 0 && params.fi === false &&
            /^MEMO\/\d+\/\d+\/\d+\/\d+\/[^/\p{C}]*\/\\;;$/u.test(command));
          memoAnchors.add(cid);
          memoLists.set(cid, record(cells[reference(memo.so)]));
          memos.push({ command, text: readNonBodyList(memo.so) });
          index++;
        } else if (control.ci === MEMO_END) {
          check(!owner && !field && control.cc === 4 && memoAnchors.delete(reference(control.fo)));
        } else if (control.ci === CLICK_START) {
          const input = record(control.fb), params = record(input.pa), command = params.co;
          check(bodyParagraph && !field && control.cc === 3 && inputAnchors.size < 32 &&
            typeof command === "string" && command.length <= 2048 &&
            /^Clickhere:set:\d+:Direction:wstring:\d+:/.test(command) && !/\p{C}/u.test(command) &&
            params.pr === 9 && params.fi === false);
          inputAnchors.set(cid, section);
          inputFields.push(command);
          index++;
        } else if (control.ci === CLICK_END) {
          const begin = reference(control.fo);
          check(bodyParagraph && !field && control.cc === 4 && inputAnchors.get(begin) === section);
          inputAnchors.delete(begin);
        } else if (control.ci === TABLE) {
          check(!field && control.cc === 11 && location.path.length < 4);
          const slot = index++;
          const captionRef = record(control.ca).so;
          let captionHead: ModelObject | undefined;
          let captionIndex = 0;
          if (captionRef !== undefined) {
            const key = reference(captionRef);
            check(!seenCells.has(key));
            seenCells.add(key);
            const head = record(cells[key]), placement = record(head.ca);
            check(typeof placement.si === "number" && Number.isInteger(placement.si) && placement.si >= 0 &&
              placement.si <= 3 && typeof placement.fs === "boolean" &&
              [placement.wi, placement.ga].every(value => typeof value === "number" && Number.isSafeInteger(value) &&
                value >= 0 && value <= 2147483647) &&
              typeof placement.lw === "number" && Number.isSafeInteger(placement.lw) &&
              placement.lw >= -1 && placement.lw <= 2147483647);
            captionHead = head;
            captionIndex = captions.length;
            captions.push("");
          }
          let cell = 0;
          for (const row of array(control.tr)) for (const entry of array(row)) {
            const key = reference(record(entry).so);
            check(!seenCells.has(key));
            seenCells.add(key);
            const path = [...location.path, { controlIndex: slot, cellIndex: cell++, cellParaIndex: 0 }];
            visit(cells, record(cells[key]).hp, { section, para: location.para, path });
          }
          // Clipboard plain text lists cell contents before the table caption.
          if (captionHead) {
            const start = allText.length;
            visit(cells, captionHead.hp, undefined, "caption");
            captions[captionIndex] = allText.slice(start).join("");
          }
          tables.push({ ...location, control: slot, rows: dimension(control.rc), columns: dimension(control.cco), cells: cell });
        } else {
          check(!field);
          const slot = index++;
          const shape = record(control.rc), image = record(shape.img);
          const [left, top, right, bottom, imageWidth, imageHeight] =
            ["il", "it", "ir", "ib", "iw", "ih"].map(key => shape[key] as number);
          check(control.ci === SHAPE && control.cc === 11 && shape.ci === PICTURE && typeof control.pta === "boolean" &&
            Object.keys(record(control.ca)).length === 0 && Object.keys(record(shape.ls)).length === 0 &&
            Object.values(record(shape.ef)).every(effect => Object.keys(record(effect)).length === 0) &&
            shape.gl === 0 && shape.ra === 0 && shape.fh === false && shape.fv === false &&
            [left, top, right, bottom, imageWidth, imageHeight].every(Number.isSafeInteger) &&
            left >= 0 && top >= 0 && right > left && bottom > top && right <= imageWidth && bottom <= imageHeight &&
            image.ie === true && image.br === 0 && image.co === 0 && image.ef === 0 && image.al === 0 &&
            typeof image.bi === "string");
          pictures.push({
            ...location, control: slot, ref: image.bi, width: dimension(control.swi), height: dimension(control.she), inline: control.pta,
            crop: [left, top, right, bottom], cropped: left !== 0 || top !== 0 || right !== imageWidth || bottom !== imageHeight,
          });
        }
      }
      check(!field);
    }
    return content.join("");
  }

  function readNonBodyList(next: unknown) {
    const id = reference(next);
    check(!seenCells.has(id));
    seenCells.add(id);
    return visit(cells, record(cells[id]).hp, undefined, "nonBody");
  }

  visit(body, body.hp);
  // Hancom also emits memo list aliases and an unused empty master list.
  // An alias must point to the same owner/paragraph with the same list options.
  for (const [id, value] of Object.entries(cells)) {
    if (seenCells.has(id)) continue;
    const list = record(value);
    const canonical = typeof list.co === "string" ? memoLists.get(list.co) : undefined;
    if (canonical && Object.keys(canonical).length === Object.keys(list).length &&
        Object.entries(list).every(([key, entry]) => key === "id" || entry === canonical[key])) {
      seenCells.add(id);
    } else if (typeof list.co === "string" && sectionOwners.has(list.co) && list.id === 1 && list.td === 0 && list.lw === 0 &&
        list.va === 0 && list.ll === "" && list.ln === "" && typeof list.hp === "string" &&
        !seenCells.has(list.hp)) {
      const paragraph = record(cells[reference(list.hp)]);
      check(Object.keys(list).length === 8 && paragraph.np === "" && paragraph.bf === 0 &&
        array(paragraph.ru).every(run => array(record(run).ch).every(chunk => {
          const data = record(chunk);
          return Object.keys(data).length === 1 && data.t === "";
        })));
      seenCells.add(id);
      seenCells.add(list.hp);
    }
  }
  check(!memoAnchors.size && !inputAnchors.size && sections.length > 0 &&
    sectionStarts.size === sections.length && columnStarts.size === sections.length &&
    seenBody.size === Object.keys(body).length - 1 &&
    seenCells.size === Object.keys(cells).length && seenControls.size === Object.keys(controls).length);
  return { pictures, tables, mail, pageNumbers, allText, decoratedText, bodyAndCellText, captions,
    bands, overlaps, memos, fixedSpaces, sections, columnCount, inputFields };
}

async function validateBitmap(bytes: Uint8Array<ArrayBuffer>) {
  check(bytes.length >= 54 && bytes[0] === 0x42 && bytes[1] === 0x4d);
  const bmp = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const start = bmp.getUint32(10, true), header = bmp.getUint32(14, true);
  const width = bmp.getInt32(18, true), height = Math.abs(bmp.getInt32(22, true)), depth = bmp.getUint16(28, true);
  check(bmp.getUint32(2, true) === bytes.length && header === 40 && start >= 14 + header &&
    bmp.getUint16(26, true) === 1 && bmp.getUint32(30, true) === 0 && (depth === 24 || depth === 32) &&
    width > 0 && height > 0 && width <= 20000 && height <= 20000 && width * height <= 40000000 &&
    start + Math.ceil(width * depth / 32) * 4 * height === bytes.length);
  const bitmap = await createImageBitmap(new Blob([bytes], {type: "image/bmp"}));
  try { check(bitmap.width === width && bitmap.height === height); }
  finally { bitmap.close(); }
}

async function readPictures(model: ModelObject, pictures: Picture[]) {
  const refs = new Set(pictures.map(picture => picture.ref));
  const source = record(model.bidt), descriptors = array(model.bi);
  check(refs.size === descriptors.length && refs.size === Object.keys(source).length);
  const images = new Map<string, Uint8Array>();
  let total = 0;
  for (const item of descriptors) {
    const {sr, ty} = record(item);
    check(typeof sr === "string" && refs.has(sr) && !images.has(sr) && /^[A-Za-z0-9_.-]{1,128}$/.test(sr));
    const extension = ty === "image/png" ? "png" : ty === "image/jpeg" || ty === "image/jpg" ? "jpg" : ty === "image/bmp" ? "bmp" : undefined;
    const raw = source[sr];
    check(extension && typeof raw === "string" && raw.length <= MAX_CLIPBOARD_BYTES * 1.4 &&
      /^[A-Za-z0-9+/]+={0,2}$/.test(raw));
    const bytes = Uint8Array.from(atob(raw), char => char.charCodeAt(0));
    total += bytes.length;
    check(total <= MAX_CLIPBOARD_BYTES);
    if (extension === "bmp") await validateBitmap(bytes);
    else check((await decodePictureBytes(bytes)).extension === extension);
    images.set(sr, bytes);
  }
  return images;
}

/** Prepare a self-contained document on a fresh destination.
 * HTML image URLs are ignored. Layout owners and image bytes come from the graph. */
export async function prepareHancomPictureDocument(
  html: string,
  plain: string,
  createScratch: (bytes?: Uint8Array) => HwpDocument,
) {
  if (!hasHancomClipboardMetadata(html) || html.length > MAX_CLIPBOARD_BYTES * 2) return;
  const visible = html.replace(/<!--[\s\S]*?-->/g, "");
  const slots = visible.match(/<img\b/gi)?.length ?? 0;
  const tableSlots = visible.match(/<table\b/gi)?.length ?? 0;
  if (!slots && /<a\b/i.test(visible)) return;
  check(slots <= 128);
  const comments = [...html.matchAll(/<!--\s*\[data-hwpjson\]([\s\S]*?)-->/gi)];
  if (!slots && tableSlots < 2 &&
      (comments.length !== 1 || !/"ci"\s*:\s*1952673907\b/.test(comments[0][1]))) return;
  if (slots === 1 && tableSlots < 2 &&
      (comments.length !== 1 || !/"ty"\s*:\s*"image\/bmp"/.test(comments[0][1]))) return;
  check(comments.length === 1);
  const wire = comments[0][1];
  const model = record(JSON.parse(wire));
  check(Object.keys(model).every(key => fields.has(key)));
  const controlsInModel = Object.values(record(model.cs)).map(record);
  const sectionControls = controlsInModel.filter(control => control.ci === SECTION);
  const hasPageControls = controlsInModel.some(control =>
    control.ci === PAGE_NUMBER || control.ci === HEAD || control.ci === FOOT);
  // A range with a synthetic paper definition must retain the receiving paper.
  // Actual page controls or multiple section boundaries identify document scope
  // even when neither optional style reference is present.
  if (sectionControls.length === 1 && sectionControls[0].ms === "" && sectionControls[0].os === "" &&
      !hasPageControls) return;
  const {pictures, tables, mail, pageNumbers, allText, decoratedText, bodyAndCellText, captions,
    bands, overlaps, memos, fixedSpaces, sections, columnCount, inputFields} = readGraph(model);
  const visibleLinks = [...visible.matchAll(/<a\s+href=(["'])([^"'<>]+)\1\s*>([\s\S]*?)<\/a\s*>/gi)];
  const commentsAsAnchors = memos.length
    ? (visible.match(/<a\s+style=(["'])mso-comment-reference:[\w-]+;mso-comment-date:\d{8}T\d{4}\1>/gi)?.length ?? 0)
    : 0;
  check(visibleLinks.length === mail.length && (visible.match(/<a\b/gi)?.length ?? 0) === mail.length + commentsAsAnchors &&
    mail.every((link,i) => visibleLinks[i][2] === link.uri &&
      visibleLinks[i][3].replace(/<\/?(?:span|u)\b[^<>]*>/gi, "") === link.text));
  check(pictures.length === slots && tables.length === tableSlots);
  const images = await readPictures(model, pictures);

  // U+001F is a fixed-width space. Plain text can also include the display
  // bullet generated by a paragraph's list definition.
  const compact = (text: string) => normalizeHancomClipboardText(text).replace(/[\s\u001f]/gu, "");
  const visibleText = compact(plain);
  check(visibleText === compact(allText.join("")) || visibleText === compact(decoratedText.join("")));

  const scratch = createScratch();
  let bytes: Uint8Array;
  try {
    bytes = scratch.buildHancomClipboardHwpx(overlaps.length ? JSON.stringify(model) : wire);
  } finally {
    scratch.free();
  }
  const doc = createScratch(bytes);
  try {
    check(doc.getSectionCount() === sections.length &&
      sections.every((count, section) => doc.getParagraphCount(section) === count));
    const importedText = JSON.parse(doc.getTextFileUnicode()) as string;
    // Plain-text export from Core omits table captions. Compare the part it
    // does export, and check the captions separately in the HWPX below.
    const compactImported = compact(importedText);
    check(compactImported === compact(bodyAndCellText.join("")) ||
      (overlaps.length && !captions.length && compactImported === compact(decoratedText.join(""))));
    for (const table of tables) {
      const result = JSON.parse(table.path.length ? doc.getTableDimensionsByPath(table.section, table.para, JSON.stringify([
        ...table.path, { controlIndex: table.control, cellIndex: 0, cellParaIndex: 0 },
      ])) : doc.getTableDimensions(table.section, table.para, table.control));
      check(result.rowCount === table.rows && result.colCount === table.columns && result.cellCount === table.cells);
    }
    const controls = JSON.parse(doc.getControls()) as {ctrlId: string}[];
    const nonPictures = controls.filter(control => control.ctrlId !== "gso");
    check(nonPictures.filter(control => control.ctrlId === "pgnp").length === pageNumbers &&
      nonPictures.length === tables.length + pageNumbers + mail.length +
        bands.length + overlaps.length + memos.length + inputFields.length + sections.length + columnCount);
    for (const link of mail) {
      const cellPath = link.path.map(hop => [hop.controlIndex, hop.cellIndex, hop.cellParaIndex]);
      const { links } = JSON.parse(doc.getHyperlinkContext(JSON.stringify({section: link.section, para: link.para, cellPath})));
      check(links.length === 1 && links[0].uri === link.uri && links[0].text === link.text &&
        links[0].start === link.start && links[0].end === link.end);
    }
    for (const picture of pictures) {
      const bytes = doc.getControlImageData(picture.section, picture.para, JSON.stringify(picture.path), picture.control);
      const expected = images.get(picture.ref);
      check(expected && bytes.length === expected.length && bytes.every((byte, index) => byte === expected[index]));
    }
    if (captions.length || bands.length || overlaps.length || memos.length || inputFields.length ||
        fixedSpaces || pictures.length) {
      const documents: Document[] = [];
      for (let section = 0; section < sections.length; section++) {
        await rewriteHwpxXmlMember(bytes, `Contents/section${section}.xml`, xml => {
          documents.push(xml);
          return false;
        });
      }
      const elements = (name: string, parent?: Element) => (parent ? [parent] : documents)
        .flatMap(root => [...root.getElementsByTagNameNS(paragraphNamespace, name)]);
      const pictureFrames = elements("pic");
      check(pictureFrames.length === pictures.length && pictureFrames.every((frame, index) => {
        const expected = pictures[index];
        const children = [...frame.children].filter(child => child.namespaceURI === paragraphNamespace);
        const size = children.find(child => child.localName === "sz");
        const position = children.find(child => child.localName === "pos");
        return frame.ownerDocument === documents[expected.section] &&
          size?.getAttribute("width") === String(expected.width) && size.getAttribute("height") === String(expected.height) &&
          position?.getAttribute("treatAsChar") === String(Number(expected.inline));
      }));
      const text = (parent: Element) => elements("t", parent).map(element => element.textContent ?? "").join("");
      const actual = elements("caption");
      check(actual.length === captions.length && actual.every((caption, index) => {
        return compact(text(caption)) === compact(captions[index]);
      }));
      const actualBands = documents.flatMap(xml => [...xml.querySelectorAll("*")]).filter(element =>
        element.namespaceURI === paragraphNamespace && (element.localName === "header" || element.localName === "footer"));
      check(actualBands.length === bands.length && actualBands.every((band, index) => {
        const expected = bands[index];
        return band.localName === expected.name && band.getAttribute("applyPageType") === ["BOTH", "EVEN", "ODD"][expected.apply] &&
          compact(text(band)) === compact(expected.text);
      }));
      const actualOverlaps = elements("compose");
      check(actualOverlaps.length === overlaps.length && actualOverlaps.every((overlap, index) => {
        const expected = overlaps[index];
        const borders = ["CHAR", "SHAPE_CIRCLE", "SHAPE_REVERSAL_CIRCLE", "SHAPE_RECTANGLE",
          "SHAPE_REVERSAL_RECTANGLE", "SHAPE_TRIANGLE", "SHAPE_REVERSAL_TIRANGLE"];
        return overlap.getAttribute("composeText") === expected.text &&
          overlap.getAttribute("circleType") === borders[expected.border] &&
          Number(overlap.getAttribute("charSz")) === expected.width &&
          overlap.getAttribute("composeType") === (expected.mode === 1 ? "OVERLAP" : "SPREAD") &&
          elements("charPr", overlap).length === expected.count;
      }));
      const actualMemos = elements("fieldBegin").filter(el => el.getAttribute("type") === "MEMO");
      const ends = elements("fieldEnd");
      const hasMatchingEnd = (field: Element) =>
        ends.filter(end => end.getAttribute("beginIDRef") === field.getAttribute("id") &&
          end.ownerDocument === field.ownerDocument).length === 1;
      const commandOf = (field: Element) => elements("stringParam", field)
        .find(value => value.getAttribute("name") === "Command")?.textContent;
      check(actualMemos.length === memos.length && actualMemos.every((memo, index) => {
        return commandOf(memo) === memos[index].command && compact(text(memo)) === compact(memos[index].text) &&
          hasMatchingEnd(memo);
      }));
      const actualInputs = elements("fieldBegin").filter(el => el.getAttribute("type") === "CLICK_HERE");
      check(actualInputs.length === inputFields.length && actualInputs.every((input, index) =>
        commandOf(input) === inputFields[index] && hasMatchingEnd(input)));
      if (pictures.some(picture => picture.cropped)) {
        const clips = elements("imgClip");
        check(clips.length === pictures.length && clips.every((clip, index) =>
          ["left", "top", "right", "bottom"].every((key, i) => Number(clip.getAttribute(key)) === pictures[index].crop[i])));
      }
      check(elements("fwSpace").length === fixedSpaces);
    }
    return { bytes, sections: sections.length };
  } finally {
    doc.free();
  }
}
