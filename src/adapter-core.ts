import type { HwpDocument } from "../development/core/rhwp.js";
import type { CoreModelReads } from "./core-model-reads.js";
import type { CoreEditorReads } from "./core-editor-reads.js";
import type { CoreEditReplies } from "./core-edit-replies.js";

export class UnsupportedTableOwner extends Error {}

type PageArea = { x: number; y: number; width: number; height: number };
type TableDimensions = { rowCount: number; colCount: number; cellCount: number };

/** The native JSON fields used by the read-only layout commands. */
export type CoreLayoutResults = {
  getObjectCycle: {para:number; controlIndex:number; page:number; z:number}[];
  getPageInfo: {
    pageIndex: number; pageNumber: number; sectionIndex: number;
    width: number; height: number;
    marginLeft: number; marginRight: number; marginTop: number; marginBottom: number;
    marginHeader: number; marginFooter: number; marginGutter: number;
    headerArea: PageArea; footerArea: PageArea;
    bodyLeft: number; bodyRight: number; bindingMirrored: boolean;
    pageBorderLeft: number; pageBorderRight: number; pageBorderTop: number; pageBorderBottom: number;
    columns: { x: number; width: number }[];
  };
  getPageSizeRuns: [end: number, width: number, height: number][];
  getTableDimensions: TableDimensions;
  getTableDimensionsByPath: TableDimensions;
};

type CoreReplies = CoreModelReads & CoreLayoutResults & CoreEditorReads & CoreEditReplies;
type NativeReplyMap = { [M in keyof HwpDocument]: M extends keyof CoreReplies ? CoreReplies[M] : unknown };
export type CoreReply<M extends keyof HwpDocument> = NativeReplyMap[M];

export function result<T = unknown>(raw: string): T {
  const v = JSON.parse(raw);
  if (v?.ok === false || v?.error) throw Error(v.error ?? "Core 명령 실패");
  return v;
}

/** Raw dispatch only. The existing Adapter call owns its synchronous projection cache. */
export function invokeCore(doc: HwpDocument, method: keyof HwpDocument, args: unknown[]): string {
  const raw = (doc[method] as Function).apply(doc, args);
  return method === 'getQuickIndentAdvance' ? String(raw) : raw;
}
