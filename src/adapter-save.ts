import { writeTextboxCaret } from "./textbox-caret.js";
import type { Position } from "./model.js";
import type { RhwpAdapter } from "./adapter.js";
import { result } from "./adapter-core.js";
import { projectSemanticParts } from "./adapter-semantic.js";
import { finishResponsiveWork } from "./responsive-work.js";
import { captureDocumentVersion } from "./document-version.js";

// The synchronous verification and file export both require a lossless Core snapshot.
function exportLosslessHwpx(this: RhwpAdapter) {
    if (this.transientEdit) throw Error("한글 조합을 확정하거나 취소한 뒤 저장하세요.");
    if (this.viewerOnlyReason)
      throw Error(`${this.viewerOnlyReason} 원본 보존을 위해 이 읽기 전용 문서의 저장은 지원하지 않습니다.`);
    this.completeLocalBodyFlow();
    const out = this.doc.exportHwpxWithReport();
    let bytes: Uint8Array;
    try {
      const loss = result<{count:number}>(out.contentLoss());
      if (loss.count !== 0)
        throw Error(
          "Core가 저장 시 내용 손실을 보고했습니다. 저장을 중단합니다.",
        );
      bytes = out.takeBytes();
    } finally {
      out.free();
    }
    return bytes;
}

function* verifyCheckedReopen(a: RhwpAdapter, bytes: Uint8Array) {
    const reopened = a.openVerificationSibling(bytes);
    yield* verifyReopenedDocument(a,reopened);
}

// Also used on the exact desktop-checked bytes returned by a live room.
// Both the participant export and the shared export must independently
// match the current content and formatting. Always free the detached handle.
export function* verifyReopenedDocument(a: RhwpAdapter, reopened: RhwpAdapter) {
    try {
      if (a.doc.macroPreservationProof?.() !== reopened.doc.macroPreservationProof?.())
        throw Error("매크로 원본 데이터가 달라 저장을 중단했습니다. 원본을 보관하세요.");
      if (typeof a.doc.workspaceAttachmentProof === "function" &&
          a.doc.workspaceAttachmentProof() !== reopened.doc.workspaceAttachmentProof())
        throw Error("내장 개체가 달라 저장을 중단했습니다.");
      if (typeof a.doc.listEditorMemos === "function" &&
          a.doc.listEditorMemos() !== reopened.doc.listEditorMemos())
        throw Error("메모 위치·내용·작성 정보가 달라 저장을 중단했습니다. 원본을 보관하세요.");
      const actual = yield* projectSemanticParts.call(reopened);
      const expected = yield* projectSemanticParts.call(a);
      if (!(yield* compareSemanticRows(actual, expected)))
        throw Error("HWPX 재열기 내용·서식 검사 실패");
    } finally {
      reopened.doc.free();
    }
}

// Synchronous round-trip for command validation and detached in-memory documents.
export function exportCheckedCoreHwpx(this: RhwpAdapter) {
    const bytes = exportLosslessHwpx.call(this);
    const verification = verifyCheckedReopen(this, bytes);
    while (!verification.next().done) { /* Synchronous command verification. */ }
    return {bytes, documentId: this.documentId, revision: this.revision};
}

/** Prepare the final bytes delivered by file save, working-copy recovery or Host. */
export async function exportDocumentHwpx(a: RhwpAdapter, current: () => boolean, caret?: Position) {
    const {documentId, revision, current: atSource} = captureDocumentVersion(a);
    const sameDocument = () => current() && atSource() && !a.transientEdit && !a.viewerOnlyReason;
    const requireCurrent = () => {
      if (!sameDocument()) throw Error("문서 작업 대상이 변경되었습니다. 다시 시도하세요.");
    };
    // Verify the exact bytes that will be downloaded, including any local caret update.
    requireCurrent();
    const raw = exportLosslessHwpx.call(a);
    const bytes = caret?.kind === "cell" && caret.textbox ? await writeTextboxCaret(a, raw, caret) : raw;
    requireCurrent();
    const verification = verifyCheckedReopen(a, bytes);
    try {
      await finishResponsiveWork(verification, sameDocument);
      requireCurrent();
      return {bytes, documentId, revision};
    } finally {
      verification.return(undefined);
    }
}

function* compareSemanticRows(actual: Record<string, unknown>, expected: Record<string, unknown>) {
    // Character runs deliberately share their projected properties. Compare
    // each exact pair once within this verification, preserving JSON's ordering
    // and values without expanding the same property object for every letter.
    const equalPairs = new WeakMap<object, object>();
    const omitted = (value: unknown) =>
      value === undefined || typeof value === "function" || typeof value === "symbol";
    const ownKeys = (value: Record<string, unknown>) =>
      Object.keys(value).filter(key => !omitted(value[key]));
    const sameKeys = (x: readonly string[], y: readonly string[]) =>
      x.length === y.length && x.every((key, i) => key === y[i]);
    const equal = (x: unknown, y: unknown): boolean => {
      if (x === y) return true;
      if (x === null || y === null || typeof x !== "object" || typeof y !== "object")
        return JSON.stringify(x) === JSON.stringify(y);
      if (equalPairs.get(x) === y) return true;
      const xx = x as Record<string, unknown>, yy = y as Record<string, unknown>;
      // Semantic projections contain plain JSON values. Preserve legacy JSON
      // behavior if a caller supplies an exotic object or a custom serializer.
      const plain = (o: object) => Object.getPrototypeOf(o) === Object.prototype || Object.getPrototypeOf(o) === null;
      const xArray = Array.isArray(x), yArray = Array.isArray(y);
      if (typeof xx.toJSON === "function" || typeof yy.toJSON === "function" ||
          (!xArray && !plain(x)) || (!yArray && !plain(y)))
        return JSON.stringify(x) === JSON.stringify(y);
      if (xArray !== yArray) return false;
      if (xArray && yArray) {
        if (x.length !== y.length) return false;
        for (let i = 0; i < x.length; i++)
          if (!equal(omitted(x[i]) ? null : x[i], omitted(y[i]) ? null : y[i])) return false;
      } else {
        const keys = ownKeys(xx);
        if (!sameKeys(keys, ownKeys(yy)) || !keys.every(key => equal(xx[key], yy[key]))) return false;
      }
      equalPairs.set(x, y);
      return true;
    };
    const keys = ownKeys(expected);
    if (!sameKeys(ownKeys(actual), keys)) return false;
    for (const key of keys) {
      const x = actual[key], y = expected[key];
      if (Array.isArray(x) && Array.isArray(y) && typeof (x as {toJSON?:unknown}).toJSON !== "function" &&
          typeof (y as {toJSON?:unknown}).toJSON !== "function") {
        if (x.length !== y.length) return false;
        for (let i = 0; i < x.length; i++) {
          if (!equal(omitted(x[i]) ? null : x[i], omitted(y[i]) ? null : y[i])) return false;
          yield;
        }
      } else if (!equal(x, y)) return false;
    }
    return true;
}
