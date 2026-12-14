import type { RhwpAdapter } from "./adapter.js";

/** A private snapshot of the document that started an operation. Keep request,
 * permissions, selection and transient-edit checks with the operation itself.
 * Never put the native handle or these predicates in a public state object. */
export function captureDocumentVersion(adapter: RhwpAdapter) {
  const { doc, documentId, revision } = adapter;
  const sameDocument = (now = adapter) =>
    now === adapter && now.documentId === documentId && now.doc === doc;
  const current = (now = adapter) => sameDocument(now) && now.revision === revision;
  // Only a verified export receipt may acknowledge an older version. A later
  // edit (including a whole-document paste or Undo) can swap the native handle
  // while retaining the logical document and advancing its revision.
  const coversExport = (now = adapter) =>
    current(now) || (now === adapter && now.documentId === documentId && now.revision > revision);
  return { documentId, revision, sameDocument, current, coversExport } as const;
}

export type DocumentVersion = ReturnType<typeof captureDocumentVersion>;
