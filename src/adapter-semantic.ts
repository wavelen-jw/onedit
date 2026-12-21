import { editorFeedbackText } from "./editor-feedback-text.js";
import type { RhwpAdapter } from "./adapter.js";
import { UnsupportedTableOwner } from "./adapter-core.js";
import { type Position, cellPath, withPara } from "./model.js";
import { captionCatalog } from "./caption-preservation.js";
import { noteCatalog } from "./notes.js";
import { fragmentClipboardObjects, captureFragmentObject } from "./object-clipboard.js";

// Internal responsibility only; no state ownership or policy changes.
export function projectSemantic(this: RhwpAdapter) {
    const parts = projectSemanticParts.call(this);
    let part = parts.next();
    while (!part.done) part = parts.next();
    return part.value;
}

export function* projectSemanticParts(this: RhwpAdapter, use: "compare" | "validate-open" = "compare", work?:import("./open-work.js").OpenWork) {
    if (this.viewerOnlyReason) {
      // Explicitly a READ-ONLY DISPLAY projection, not full editable semantics.
      // No export/serialization fallback and no invented cell address. Saving is
      // rejected below; the original file remains the preservation authority.
      const pages: string[] = [];
      for (let page = 0; page < this.pageCount; page++) {
        const svg=this.doc.renderPageSvg(page);
        work?.charge(svg.length*2);
        if(use==="compare")pages.push(svg);
        yield;
      }
      return {
        projection: "readonly-rendering-not-editable-semantics",
        reason: this.viewerOnlyReason,
        pages,
        cursorModel: this.readModel("getCursorModel"),
      };
    }
    const strip = (o: any) => {
      // Core properties are decoded JSON objects. Preserve every enumerable
      // property except the three transient definition IDs, without allocating
      // an entries array, pair arrays and a filtered array for every character.
      const { charShapeId, paraShapeId, borderFillId, ...properties } = o;
      return properties;
    };
    // One synchronous projection, one immutable Core definition pool. A source
    // shape and its language slot have identical properties across
    // paragraphs/owners (build_char_properties_json depends only on shape+lang).
    // Never share across documents, edits, or a second semantic() invocation.
    const propertiesByShape = new Map<number, Map<string, ReturnType<typeof strip>>>();
    const paragraph = (p: Position) => {
      const text = this.text(p);
      work?.charge(1024+text.length*24);
      // A paragraph entirely in one of these two BMP ranges has one scalar per
      // code unit, and all its characters select the same native language slot.
      const uniformKey = !/[^가-힣]/u.test(text) ? "hangul-syllable" :
        !/[^A-Za-z0-9]/u.test(text) ? "ascii-letter-or-digit" : undefined;
      const letters = uniformKey ? text : Array.from(text);
      const compare = use === "compare";
      const chars: ReturnType<typeof strip>[] = compare ? new Array(letters.length) : [];
      if (!letters.length) {
        chars.push(strip(this.charPropsAtTextOffset(p, 0)));
      } else {
        const runs: { startOffset: number; endOffset: number; charShapeId: number }[] =
          p.kind === "body"
            ? this.readModel("getCharShapeRuns", p.sec, p.para, 0, letters.length)
            : this.readModel("getCharShapeRunsInCellByPath", p.sec, p.para, this.path(p), 0, letters.length);
        // One paragraph in this synchronous projection only. Core properties
        // depend on shape AND character language, so a shape-only cache would
        // lose mixed-language source fonts. Reuse only an identical character
        // or a proven single-slot group; retain every character in the comparison.
        let next = 0;
        for (const run of runs) {
          if (run.startOffset !== next || !Number.isSafeInteger(run.endOffset) ||
              run.endOffset <= next || run.endOffset > letters.length)
            throw Error("의미 검사 글자 모양 구간이 일치하지 않습니다.");
          let properties = propertiesByShape.get(run.charShapeId);
          if (!properties) {
            properties = new Map<string, ReturnType<typeof strip>>();
            propertiesByShape.set(run.charShapeId, properties);
          }
          while (next < run.endOffset) {
            const letter = letters[next];
            // All modern precomposed Hangul syllables use Core slot 0. All ASCII
            // letters and digits use slot 1. Keep every other character exact.
            const cp = letter.codePointAt(0)!;
            const propertyKey = uniformKey ?? (cp >= 0xAC00 && cp <= 0xD7A3 ? "hangul-syllable" :
              /[A-Za-z0-9]/u.test(letter) ? "ascii-letter-or-digit" : letter);
            let props = properties.get(propertyKey);
            // Keep the independent shape-reference check at EVERY run boundary,
            // even if its first character was already projected elsewhere.
            if (next === run.startOffset || !props) {
              const raw = this.charPropsAtTextOffset(p, next);
              if (raw.charShapeId !== run.charShapeId)
                throw Error("의미 검사 글자 모양 참조가 일치하지 않습니다.");
              props = compare ? strip(raw) : raw;
              properties.set(propertyKey, props);
            }
            if (uniformKey) {
              if (compare) chars.fill(props, next, run.endOffset);
              next = run.endOffset;
            } else {
              if (compare) chars[next] = props;
              next++;
            }
          }
        }
        if (next !== letters.length)
          throw Error("의미 검사 글자 모양 범위가 일치하지 않습니다.");
      }
      return { text, properties: strip(this.paraProps(p)), chars };
    };
    const objects = this.readModel("getObjects");
    work?.charge(objects.length*4096);
    // Core lists every root table and sets anchored from treat_as_char.
    // Only those paragraphs can own the inline offsets queried below.
    const inlineTableParagraphs = new Set(objects.filter(o => o.kind === "table" && !o.anchored).map(o => o.para));
    const inlineOffsets = (sec: number, para: number): {controlIndex: number; offset: number}[] =>
      typeof this.doc.getBodyInlineTableOffsets === "function"
        ? JSON.parse(this.doc.getBodyInlineTableOffsets(sec, para))
        : this.inline({kind: "body", sec, para, offset: 0});
    const body = [];
    let bodyIndex = 0;
    for (let sec = 0; sec < this.doc.getSectionCount(); sec++)
      for (let para = 0; para < this.doc.getParagraphCount(sec); para++) {
        const row = {
          sec,
          para,
          ...paragraph({ kind: "body", sec, para, offset: 0 }),
          inlineTables: inlineTableParagraphs.has(bodyIndex++)
            ? inlineOffsets(sec, para).map(t => ({control: t.controlIndex, offset: t.offset}))
            : [],
        };
        // Validation still resolves every shape and owner, but only needs
        // inline addresses until ordinal() is available below.
        if (use === "compare") body.push(row);
        else if (row.inlineTables.length) body.push({sec, para, inlineTables: row.inlineTables});
        yield;
      }
    const model = this.readModel("getCursorModel");
    work?.charge(model.lists.length*1024);
    const unaddressable=new Set<number>(), requiredOwners=new Map<string,any>();
    const listById = new Map<number, any>();
    for (const entry of model.lists) {
      if (!listById.has(entry.listId)) listById.set(entry.listId, entry);
    }
    const tableLists = model.lists.filter((l: any) => l.isCell && l.row !== undefined);
    for(const entry of tableLists){
      let owner=entry;const seen=new Set<number>(),chain=[entry];
      while(owner.hostListId!==0){
        work?.charge(128);
        if(seen.has(owner.hostListId))throw Error('의미 검사 소유 경로가 순환합니다.');
        seen.add(owner.hostListId);owner=listById.get(owner.hostListId);
        if(!owner)throw Error('의미 검사 소유 문단이 없습니다.');
        chain.push(owner);
      }
      const opaque=chain.reverse().find(e=>!e.isCell||e.row===undefined);
      if(opaque){unaddressable.add(entry.listId);requiredOwners.set(JSON.stringify([opaque.sectionIndex,opaque.hostListId,opaque.hostPara,opaque.controlIndex]),opaque);}
    }
    const cells = [];
    for (const l of model.lists.filter((l: any) => l.isCell && l.hostListId === 0)) {
      work?.charge(1024+l.paraCount*8);
      const cell = {
        sec: l.sectionIndex,
        para: l.hostPara,
        control: l.controlIndex,
        cell: l.cellIndex,
        row: l.row,
        col: l.col,
        rowSpan: l.rowSpan,
        colSpan: l.colSpan,
        properties: strip(
          this.readModel(
            "getCellOwnProperties",
            l.sectionIndex,
            l.hostPara,
            l.controlIndex,
            l.cellIndex,
          ),
        ),
        paragraphs: Array.from({ length: l.paraCount }, (_, cellPara) =>
          paragraph({
            kind: "cell",
            sec: l.sectionIndex,
            para: l.hostPara,
            control: l.controlIndex,
            cell: l.cellIndex,
            cellPara,
            offset: 0,
          }),
        ),
      };
      cells.push(use === "compare" ? cell : {sec:cell.sec,para:cell.para,control:cell.control});
      yield;
    }
    const tables = [];
    const tableKeys = new Set<string>();
    for (const {sec, para, control} of cells) {
      const key = `${sec}/${para}/${control}`;
      if (tableKeys.has(key)) continue;
      tableKeys.add(key);
      tables.push({ sec, para, control, properties: strip(this.readModel("getTableProperties", sec, para, control)) });
      yield;
    }
    const nestedCells = [];
    for (const l of tableLists.filter((l: any) => l.hostListId !== 0 && !unaddressable.has(l.listId))) {
        const p = this.listPosition(l, model.lists);
        work?.charge(1024+this.count(p)*8);
        const nested = {
          position: p,
          row: l.row,
          col: l.col,
          rowSpan: l.rowSpan,
          colSpan: l.colSpan,
          dimensions: this.readLayout(
            "getTableDimensionsByPath",
            p.sec,
            p.para,
            this.path(p),
          ),
          paragraphs: Array.from({ length: this.count(p) }, (_, n) =>
            paragraph(withPara(p, n)),
          ),
        };
        nestedCells.push(use === "compare" ? nested : {position:p});
        yield;
    }
    // Control array indices are transient addresses: export may prepend
    // SectionDef/ColDef to the first paragraph. Compare table order/ownership,
    // retaining every table/cell/text/style/geometry value in the projection.
    const controlGroups = new Map<string, number[]>();
    for (const entry of tableLists) {
      const key = JSON.stringify([entry.sectionIndex, entry.hostListId, entry.hostPara]);
      const controls = controlGroups.get(key) ?? [];
      if (!controls.includes(entry.controlIndex)) controls.push(entry.controlIndex);
      controlGroups.set(key, controls);
    }
    for (const controls of controlGroups.values()) controls.sort((a, b) => a - b);
    const ordinal = (sec: number, host: number, para: number, control: number) => {
      const controls = controlGroups.get(JSON.stringify([sec, host, para])) ?? [];
      const index = controls.indexOf(control);
      if (index < 0) {
        // Non-table cell-like containers keep their existing strict address.
        if (
          model.lists.some(
            (l: any) =>
              l.isCell &&
              l.row === undefined &&
              l.sectionIndex === sec &&
              l.hostListId === host &&
              l.hostPara === para &&
              l.controlIndex === control,
          )
        )
          return control;
        throw Error("의미 검사 표 소유 경로가 없습니다.");
      }
      return index;
    };
    const semanticPosition = (p: Position): Position => {
      if (p.kind !== "cell") return p;
      let host = 0,
        para = p.para;
      const path = cellPath(p).map((step) => {
        const controlIndex = ordinal(p.sec, host, para, step.controlIndex);
        const cell = model.lists.find(
          (l: any) =>
            l.isCell &&
            l.row !== undefined &&
            l.sectionIndex === p.sec &&
            l.hostListId === host &&
            l.hostPara === para &&
            l.controlIndex === step.controlIndex &&
            l.cellIndex === step.cellIndex,
        );
        if (!cell) throw Error("의미 검사 셀 소유 경로가 없습니다.");
        host = cell.listId;
        para = step.cellParaIndex;
        return { ...step, controlIndex };
      });
      return {
        ...p,
        control: path.at(-1)!.controlIndex,
        ...(p.ancestors?.length ? { ancestors: path.slice(0, -1) } : {}),
      };
    };
    // A nonportable shape may still be losslessly writable. Prefer the
    // closed fragment. For known clipboard constraints on top-level text
    // boxes, compare the complete native graph and definition/asset pools.
    // Never substitute visible text or a screenshot for the owned graph.
    let ownedGraphs:unknown[]|undefined;
    if(unaddressable.size){
      try{
        const rows=fragmentClipboardObjects(this),selected=new Set<(typeof rows)[number]>();
        for(const owner of requiredOwners.values()){
          const row=rows.find(r=>r.sec===owner.sectionIndex&&r.control===owner.controlIndex&&
            (owner.hostListId===0?r.focus.kind==='body'&&r.para===owner.hostPara:
              r.focus.kind==='cell'&&r.focus.cellPara===owner.hostPara&&this.list(r.focus).listId===owner.hostListId));
          if(!row)throw Error('표를 소유한 전체 개체 그래프를 정확히 연결할 수 없습니다.');
          selected.add(row);
        }
        const opaqueBoxes: [number, number, number][] = [];
        ownedGraphs=[...selected].map(row=>{
          const owner=semanticPosition(row.focus);
          try {
            const clip=captureFragmentObject(this,row);
            try{const bytes=clip.toFragmentBytes();work?.charge(bytes.length);return {owner,fragment:use==="compare"?Array.from(bytes):[]};}
            finally{clip.free();}
          } catch (error) {
            if (row.focus.kind !== "body" ||
                !/(?:^|: )(?:unsupported-fragment-control|unsupported-table-properties)$/.test(String(error)) ||
                typeof this.doc.ownedTextBoxProof !== "function") throw error;
            opaqueBoxes.push([row.sec,row.para,row.control]);
            return {owner,control:row.control};
          }
        });
        if (opaqueBoxes.length) {
          const digest=this.doc.ownedTextBoxProof(JSON.stringify(opaqueBoxes));
          if (!/^[0-9a-f]{64}$/.test(digest)) throw Error("글상자 보존 검사에 실패했습니다.");
          ownedGraphs.push({opaqueBoxes,digest});
        }
        if(!ownedGraphs.length)throw Error('닫힌 개체 그래프가 없습니다.');
      }
      catch (error) {
        throw new UnsupportedTableOwner(
          `복합 개체의 전체 보존 검사를 수행할 수 없습니다. ${editorFeedbackText(error)}`,
          { cause: error },
        );
      }
    }
    const captions=captionCatalog(this,objects).map(v=>({...v,paragraphs:v.paragraphs.map(p=>({...p,properties:strip(p.properties),chars:p.chars.map(strip)}))}));
    const notes=noteCatalog(this).map(v=>({...v,properties:v.properties.map(strip)}));
    if (use === "validate-open") {
      for (const row of body) for (const t of row.inlineTables) ordinal(row.sec,0,row.para,t.control);
      for (const t of tables) ordinal(t.sec,0,t.para,t.control);
      for (const cell of nestedCells) semanticPosition(cell.position);
      return {body:[],tables:[],cells:[]};
    }
    return {
      ...(notes.length?{notes}:{}),
      ...(captions.length?{captions}:{}),
      ...(ownedGraphs?{ownedGraphs}:{}),
      body: body.map((p: any) => ({
        ...p,
        inlineTables: p.inlineTables.map((t: any) => ({
          ...t,
          control: ordinal(p.sec, 0, p.para, t.control),
        })),
      })),
      cells: cells.map((c: any) => ({
        ...c,
        control: ordinal(c.sec, 0, c.para, c.control),
      })),
      tables: tables.map((t: any) => ({
        ...t,
        control: ordinal(t.sec, 0, t.para, t.control),
      })),
      ...(nestedCells.length
        ? {
            nestedCells: nestedCells.map((c: any) => ({
              ...c,
              position: semanticPosition(c.position),
            })),
          }
        : {}),
    };
  }
