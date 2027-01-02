// Native-runtime integration example for a trusted local caller. Never expose
// the editor handle or pass model-generated coordinates. No working-copy writes.
// A section requires a ZIP entry. Only rule out impossible packages early.
// Native checked open measures the actual archive (including shared images).
const maxEntries = 256;
const requiredParts = 3; // mimetype, content.hpf, header.xml
const reasons = new Map([
  ["OPEN_CORRUPT_CONTAINER", "HWPX 압축 구조를 확인할 수 없습니다. 원본을 다시 저장해 주세요."],
  ["OPEN_UNSAFE_ENTRY", "압축파일 내부 경로가 안전하지 않습니다."],
  ["OPEN_DUPLICATE_ENTRY", "압축파일에 중복 항목이 있습니다."],
  ["OPEN_INVALID_IMAGE", "문서에 포함된 그림을 확인해 주세요."],
  ["OPEN_INVALID_XML", "문서의 XML 구조를 확인해 주세요."],
  ["OPEN_RESOURCE_LIMIT", "처리 한도를 초과했습니다. 문서를 나누어 주세요."],
  ["OPEN_UNSUPPORTED_CONTENT", "지원하지 않는 문서 구성입니다."],
]);
function displayName(name) {
  if (typeof name !== "string") return "";
  return name.split(/[\\/]/).at(-1).replace(/[\x00-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g,"").trim();
}
function mergeFailure(index, name, stage, cause, reason, scope="input") {
  const code = typeof cause === "string" ? cause : cause?.message;
  const info = reason ?? reasons.get(code);
  const label = index == null ? "취합본 전체" : (index+1)+"번째 파일"+(name ? " 「"+name+"」" : "");
  const context = scope === "comparison" ? "원본 대조 대상 " : scope === "combined" && index != null ? "취합 한도 도달 시점 " : "";
  const error = new Error(stage+" 실패 — "+context+label+(info ? " — "+info : ""), {cause});
  error.stage = stage;
  error.scope = scope;
  if (index != null) error.inputIndex = index;
  if (name) error.fileName = name;
  if (reasons.has(code)) error.code = code;
  return error;
}
export async function appendCheckedHwpx(HwpDocument, inputs) {
  if (!Array.isArray(inputs) || inputs.length < 2) throw Error("두 개 이상의 HWPX가 필요합니다.");
  const open = bytes => HwpDocument.openExternalDocument(bytes, "hwpx");
  const digest = async value => {
    const bytes = new TextEncoder().encode(value);
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("");
  };
  // Empty boundary heads create invisible caret runs and can renumber SVG
  // clip paths. Preserve the id-to-reference bijection, every clip rectangle,
  // glyph, style and position. Do not rewrite text or image data.
  function canonicalClips(svg) {
    const ids = new Map();
    return svg.replace(/(<clipPath id="|clip-path="url\(#)((?:body|cell)-clip-)(\d+)(?="|\)")/g,
      (_, prefix, type, id) => {
        const key = type + id;
        if (!ids.has(key)) ids.set(key, ids.size);
        return prefix + type + ids.get(key);
      });
  }
  async function page(doc, i, sectionBase, content) {
    const svg = doc.renderPageSvg(i);
    const raw = doc.getPageTextLayout(i);
    const layout = JSON.parse(raw);
    layout.runs = layout.runs.filter(r => r.text !== "" || r.secIdx != null);
    for (const run of layout.runs) {
      if (run.secIdx != null) run.secIdx += sectionBase;
      // Style indices are local to a file. Compare resolved run formatting
      // and actual SVG instead of comparing indices in different palettes.
      delete run.charShapeId;
      delete run.paraShapeId;
    }
    // Compare the ordered styled text independently of line/page boundaries.
    // Keep section, paragraph and cell addresses, resolve file-local style IDs above.
    for (const {text,x,y,w,h,charX,charStart,...style} of layout.runs) {
      if (!text) continue;
      const key = JSON.stringify(style);
      const prev = content.runs.at(-1);
      if (prev?.key === key) prev.text += text;
      else content.runs.push({key,text});
    }
    for (const [image] of svg.matchAll(/<image\b[^>]*>/g))
      content.images.push(await digest(image.replace(/ (?:x|y)="[^"]*"/g,"")));
    const pageText = doc.getPageText(i);
    content.text += pageText.replace(/[\r\n]/g,"");
    const canonical = canonicalClips(svg);
    const originalHash = await digest(svg);
    return {
      text: await digest(pageText), svg: originalHash,
      visual: canonical === svg ? originalHash : await digest(canonical), layout: await digest(JSON.stringify(layout)),
      rawLayout: await digest(raw),
    };
  }
  let dest, reopened;
  const pages = [];
  // A visual match alone cannot detect an unused margin or binding change.
  function sectionSignature(doc, index) {
    const def = JSON.parse(doc.getPageDef(index));
    if (!def || !['width','height','marginLeft','marginRight','marginTop','marginBottom',
        'marginHeader','marginFooter','marginGutter'].every(k => Number.isSafeInteger(def[k])))
      throw Error("구역의 용지 또는 여백 확인 실패");
    return JSON.stringify([doc.getParagraphCount(index), Object.entries(def).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)]);
  }
  const sections = [], owners = [];
  const names = inputs.map(input => displayName(input?.name));
  // Compare underlying paragraphs independently of the visible runs. A
  // hidden cell or trailing space must not disappear even on a reflow.
  function paragraphStyle(raw) {
    const {paraShapeId,borderFillId,numberingId,...style} = JSON.parse(raw);
    return style;
  }
  async function structure(doc, base) {
    const bodies = [], cells = [], tables = new Map();
    for (let s=0; s<doc.getSectionCount(); s++) {
      const paragraphs = [];
      for (let p=0; p<doc.getParagraphCount(s); p++)
        paragraphs.push([doc.getTextRange(s,p,0,doc.getParagraphLength(s,p)),
          paragraphStyle(doc.getParaPropertiesAt(s,p))]);
      bodies.push(await digest(JSON.stringify(paragraphs)));
    }
    const paths = JSON.parse(doc.getCellParagraphPaths());
    if (!paths.ok) throw Error("셀 구조 확인 실패");
    for (const {sectionIndex:s,parentParaIndex:p,path,targetId,charLength} of paths.targets) {
      const address = JSON.stringify(path);
      const table = JSON.stringify([base+s,p,path.slice(0,-1),path.at(-1).controlIndex]);
      if (!tables.has(table)) {
        const grid = JSON.parse(doc.getTableStructureByPath(s,p,address,targetId));
        if (!grid.ok) throw Error("표 구조 확인 실패");
        tables.set(table,grid.table.cells.map(({cellId,...cell})=>cell));
      }
      const {borderFillId,...props} = JSON.parse(doc.getCellOwnPropertiesByPath(s,p,address));
      cells.push([base+s,p,path,props,paragraphStyle(doc.getCellParaPropertiesByPath(s,p,address)),
        doc.getTextInCellByPath(s,p,address,0,charLength)]);
    }
    return {bodies,cells,tables:[...tables]};
  }
  const expected = {text:"",runs:[],images:[],bodies:[],cells:[],tables:[]};
  const warnings = [], imageOwners = [];
  let savedPages;
  async function verify(doc, stage) {
    if (doc.getSectionCount() !== sections.length)
      throw mergeFailure(null, "", stage, undefined, "구역 수 불일치", "combined");
    for (const [i, signature] of sections.entries()) {
      const owner = owners[i];
      try {
        if (sectionSignature(doc, i) === signature) continue;
      } catch (cause) {
        throw mergeFailure(owner, names[owner], stage, cause, "용지 또는 여백 확인 실패", "comparison");
      }
      throw mergeFailure(owner, names[owner], stage, undefined, "구역, 용지 또는 여백 불일치", "comparison");
    }
    const actual = {text:"",runs:[],images:[],...await structure(doc,0)};
    const measured = [];
    for (let i=0; i<doc.pageCount(); i++)
      measured.push(await page(doc, i, 0, actual));
    for (const key of ["bodies","tables","cells","runs","images","text"]) {
      const before = expected[key], after = actual[key];
      if (JSON.stringify(after) === JSON.stringify(before)) continue;
      // Name only the input whose original range first differs. Reflow
      // makes page numbers unreliable for identifying a submission.
      let owner;
      if (Array.isArray(before)) {
        const i = before.findIndex((item,i)=>JSON.stringify(item)!==JSON.stringify(after[i]));
        if (i >= 0) {
          if (key === "bodies") owner = owners[i];
          if (key === "cells") owner = owners[before[i][0]];
          if (key === "tables") owner = owners[JSON.parse(before[i][0])[0]];
          if (key === "runs") owner = owners[JSON.parse(before[i].key).secIdx];
          if (key === "images") owner = imageOwners[i];
        }
      }
      const detail = {bodies:"본문 또는 문단 서식",tables:"표 구조",cells:"셀 원문 또는 서식",
        runs:"글자 또는 서식",images:"그림",text:"쪽 원문"}[key];
      throw mergeFailure(owner,names[owner],stage,undefined,detail+" 불일치",owner==null?"combined":"comparison");
    }
    const changed = measured.findIndex((got,i) => {
      const ref = pages[i];
      return !ref || ref.visual !== got.visual || ref.text !== got.text || ref.layout !== got.layout;
    });
    if (changed !== -1 || measured.length !== pages.length)
      warnings.push({stage,code:"LAYOUT_REFLOW",originalPages:pages.length,
        resultPages:measured.length,firstPage:changed<0 ? measured.length+1 : changed+1});
    savedPages = measured;
  }
  try {
    for (const [index, input] of inputs.entries()) {
      let source, limitReason, stage = "파일 열기";
      try {
        const file = typeof Blob !== "undefined" && input instanceof Blob;
        if (file && input.size > 30 * 1024 * 1024) throw Error("OPEN_RESOURCE_LIMIT");
        const bytes = file ? new Uint8Array(await input.arrayBuffer()) : input?.bytes ?? input;
        source = open(bytes);
        stage = "원본 검사";
        const count = source.getSectionCount(), base = sections.length;
        if (base + count + requiredParts > maxEntries) {
          limitReason = `누적 ${base+count}구역으로 필수 파일을 포함하면 ZIP 항목 ${maxEntries}개를 초과합니다. 취합 대상을 나누어 주세요. (OPEN_RESOURCE_LIMIT)`;
          throw new Error("OPEN_RESOURCE_LIMIT");
        }
        if (!count) throw Error("구역이 없습니다.");
        for (let s = 0; s < count; s++) {
          owners.push(index);
          sections.push(sectionSignature(source, s));
        }
        const original = await structure(source,base);
        for (const key of Object.keys(original))
          for (const item of original[key]) expected[key].push(item);
        for (let i = 0; i < source.pageCount(); i++)
          pages.push({input:index+1, page:i+1, ...await page(source, i, base, expected)});
        while (imageOwners.length < expected.images.length) imageOwners.push(index);
        stage = "문서 추가";
        if (!dest) { dest = source; source = undefined; continue; }
        const targetSection = dest.getSectionCount()-1;
        const request = {sourceSection:0, sourceStart:0, sourceEnd:source.getParagraphCount(0),
          targetSection, insertBefore:dest.getParagraphCount(targetSection), count:1};
        // An exact count opts into the whole submission. Core stages
        // all sections and remaps their dependencies before committing.
        dest.importParagraphBlock(source, JSON.stringify({request, appendDocumentSections:count}));
      } catch (cause) {
        throw mergeFailure(index, names[index], stage, cause, limitReason, limitReason ? "combined" : "input");
      } finally { source?.free(); }
    }
    let stage = "취합 직후";
    try {
      await verify(dest, stage);
      stage = "취합본 저장";
      const bytes = dest.exportHwpx();
      stage = "재열기";
      reopened = open(bytes);
      await verify(reopened, stage);
      return {bytes, pages, savedPages, warnings};
    } catch (cause) {
      if (cause?.scope) throw cause;
      throw mergeFailure(null, "", stage, cause, undefined, "combined");
    }
  } finally { reopened?.free(); dest?.free(); }
}
