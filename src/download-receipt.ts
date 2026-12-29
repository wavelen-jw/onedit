import type { RhwpAdapter } from "./adapter.js";
import type { DocumentVersion } from "./document-version.js";
import { hwpxName } from "./document-filename.js";
import { verifySavedHwpxMetadata, verifySavedHwpxBytes } from "./saved-hwpx-verification.js";

export type Download = {
  requestId: string;
  sequence: number;
  filename: string;
  confirmedFilename?: string;
  failure?: "export" | "download";
  allowRename: boolean;
  documentId: string;
  revision: number;
  status:
    | "preparing"
    | "awaiting-file"
    | "canceled"
    | "failed"
    | "completed"
    | "superseded";
};

type ExportProof = { bytes: Uint8Array; version: DocumentVersion; contentRevision: number };

/** One attempt owns both the public request and the private export. A request
 * snapshot never exposes bytes, the native handle, or a confirmation callback. */
export class DownloadReceipt {
  private readonly request: Download;
  private proof?: ExportProof;

  constructor({ documentId, revision }: RhwpAdapter, sequence: number, filename: string, allowRename: boolean) {
    this.request = {
      requestId: `${documentId}:${sequence}`, sequence, filename, documentId, revision,
      status: "preparing", allowRename,
    };
  }

  get requestId() { return this.request.requestId; }
  get preparing() { return this.request.status === "preparing"; }
  get awaitingFile() { return this.request.status === "awaiting-file"; }
  snapshot() { return { ...this.request }; }
  get pending() { return this.awaitingFile ? this.snapshot() : null; }

  matchesVersion(documentId: string, revision: number) {
    return this.request.documentId === documentId && this.request.revision === revision;
  }

  matchesContent(documentId: string, revision: number) {
    return this.awaitingFile && this.request.documentId === documentId && this.proof?.contentRevision === revision;
  }

  canRetryDownload(documentId: string) {
    return this.request.documentId === documentId && this.request.status === "failed" && this.request.failure === "download";
  }

  dispatched(name: string, proof?: ExportProof) {
    if (!this.preparing) throw Error("저장 요청이 변경되었습니다.");
    this.proof = proof && { ...proof, bytes: new Uint8Array(proof.bytes) };
    this.request.filename = name;
    this.request.status = "awaiting-file";
  }

  private finish(status: "canceled" | "superseded" | "completed" | "failed") {
    this.proof = undefined;
    this.request.status = status;
    return true;
  }

  supersede() {
    if (this.awaitingFile) this.finish("superseded");
  }

  cancel(id: string) {
    return this.requestId === id && (this.preparing || this.awaitingFile) && this.finish("canceled");
  }

  fail(phase: "export" | "download") {
    if (!this.preparing && !this.awaitingFile) return false;
    this.request.failure = phase;
    return this.finish("failed");
  }

  /** Recheck ownership across chooser I/O. A later edit may remain dirty,
   * but a canceled, replaced or already acknowledged export cannot commit. */
  confirmation(id: string | undefined, adapter: RhwpAdapter, owns: () => boolean) {
    const { request, proof } = this;
    if (!proof || id !== this.requestId) return;
    const current = () => owns() && this.proof === proof && this.awaitingFile &&
      this.matchesVersion(proof.version.documentId, proof.version.revision) &&
      proof.version.coversExport(adapter) && request.revision >= adapter.savedRevision;
    if (!current()) return;
    return {
      current,
      prepare: (name: string, size: number) => {
        const expected = request.allowRename ? hwpxName(name) : request.filename;
        verifySavedHwpxMetadata(expected, name, proof.bytes.length, size);
        return (bytes: Uint8Array) => {
          if (!current()) return;
          verifySavedHwpxBytes(proof.bytes, bytes);
          request.confirmedFilename = name;
          this.finish("completed");
          return { documentId: request.documentId, revision: request.revision, contentRevision: proof.contentRevision };
        };
      },
    };
  }
}
