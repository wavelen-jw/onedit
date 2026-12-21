// Account for the detached candidate only. Cache and comparison work on
// already adopted documents must not consume a subsequent open's budget.
export class OpenWork {
  private remaining = 256 * 1024 * 1024;
  private readonly current: () => boolean;
  constructor(current: () => boolean) { this.current = current; }
  charge(estimatedBytes:number) {
    if (!this.current()) throw Error("문서 작업 대상이 변경되었습니다.");
    if (!Number.isSafeInteger(estimatedBytes) || estimatedBytes < 0 ||
        (this.remaining -= estimatedBytes) < 0)
      throw Error("문서 표시와 구조 검사의 처리 한도를 넘었습니다. 현재 문서는 유지됩니다.");
  }
}
