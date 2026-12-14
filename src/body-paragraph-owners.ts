import type { RhwpAdapter } from "./adapter.js";

/** Section prefix for a validated owner. No later sections, cached prefix or
 * cell-list paragraphs. Read the current counts at the point of use. */
export function sectionParagraphStart(a: RhwpAdapter, section: number) {
  let index = 0;
  for (let sec = 0; sec < section; sec++) index += a.readStructural("getParagraphCount", sec);
  return index;
}

export function bodyParagraphIndex(a: RhwpAdapter, owner: {sec:number;para:number}) {
  return sectionParagraphStart(a, owner.sec) + owner.para;
}

export function bodyParagraphCount(a: RhwpAdapter) {
  return sectionParagraphStart(a, a.readStructural("getSectionCount"));
}

export function physicalParagraph(a: RhwpAdapter, global: number) {
  if (!Number.isSafeInteger(global) || global < 0)
    throw Error("구역의 전역 문단 주소를 확인할 수 없습니다.");
  const sections = a.readStructural("getSectionCount");
  let start = 0;
  for (let sec = 0; sec < sections; sec++) {
    const count = a.readStructural("getParagraphCount", sec);
    if (global < start + count) return {sec, para: global - start, start};
    start += count;
  }
  throw Error("구역 경계 문단이 현재 문서에 없습니다.");
}

/** @internal Pure synchronous body-index enumeration for read-only catalogs.
 * The original native section/paragraph counts still establish the range.
 * Reuse existing update-scoped receipts when available; otherwise read each
 * bound once locally. No callbacks/writes/yields occur while enumerating.
 * A fresh array is returned on EVERY call: no cross-event owner/geometry cache.
 * Typed object/anchor/lock/resource validation remains with each caller. */
export function bodyParagraphOwners(a: RhwpAdapter): {sec:number;para:number}[] {
  const body: {sec:number;para:number}[] = [];
  const sections = a.readStructural('getSectionCount');
  for (let sec = 0; sec < sections; sec++) {
    const paragraphs = a.readStructural('getParagraphCount', sec);
    for (let para = 0; para < paragraphs; para++) body.push({sec, para});
  }
  return body;
}
