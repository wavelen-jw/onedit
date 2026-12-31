// Account for the detached candidate only. Cache and comparison work on
// already adopted documents must not consume a subsequent open's budget.
export class OpenWork {
  private remaining = 256 * 1024 * 1024;
  // Cooperative deadline for detached document inspection, including font waits.
  private readonly deadline: number;
  private expired=false;
  private readonly current: () => boolean;
  private readonly signal?: AbortSignal;
  constructor(current: () => boolean, signal?: AbortSignal, timeoutMs=120_000) {
    this.deadline=performance.now()+timeoutMs;
    this.current = current;
    this.signal = signal;
  }
  // Only race independent operations. Never abandon a task holding a Core handle.
  async wait<T>(operation: Promise<T>, cancel?: () => void): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let abort: () => void = () => {};
    const stop = new Promise<never>((_, reject) => {
      abort = () => {
        reject(Error("문서 작업 대상이 변경되었습니다."));
        cancel?.();
      };
      if (this.signal?.aborted) return abort();
      this.signal?.addEventListener("abort", abort, {once:true});
      timer = setTimeout(() => {
        this.expired=true;
        reject(Error("문서 검사 시간을 초과했습니다. 현재 문서는 유지됩니다."));
        cancel?.();
      }, Math.max(0, this.deadline - performance.now()));
    });
    try { return await Promise.race([operation, stop]); }
    finally {
      clearTimeout(timer);
      this.signal?.removeEventListener("abort", abort);
    }
  }
  read(file: {arrayBuffer(): Promise<ArrayBuffer>}) {
    this.charge(0);
    if (typeof FileReader === "undefined" || !(file instanceof Blob))
      return this.wait(file.arrayBuffer());
    const reader = new FileReader();
    return this.wait(new Promise<ArrayBuffer>((resolve, reject) => {
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.onabort = () => reject(Error("파일 읽기가 취소되었습니다."));
      reader.readAsArrayBuffer(file);
    }), () => reader.abort());
  }
  charge(estimatedBytes:number) {
    if (this.signal?.aborted || !this.current()) throw Error("문서 작업 대상이 변경되었습니다.");
    if (this.expired || performance.now() > this.deadline)
      throw Error("문서 검사 시간을 초과했습니다. 현재 문서는 유지됩니다.");
    if (!Number.isSafeInteger(estimatedBytes) || estimatedBytes < 0 ||
        (this.remaining -= estimatedBytes) < 0)
      throw Error("문서 표시와 구조 검사의 처리 한도를 넘었습니다. 현재 문서는 유지됩니다.");
  }
}
