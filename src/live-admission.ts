import { AIError } from './ai-integration/contract.js';

// One lease per embedded admission. The timeout for redeeming credentials and
// the budget for opening a verified document are independent. An old host
// that never accepts the latter retains the original nine second deadline.
export function admissionLease(
  controller: AbortController,
  current: () => boolean,
  disconnect: () => void,
) {
  const { signal } = controller;
  let end = performance.now() + 9000;
  let timedOut = false, denied = false, closed = false;
  const timeout = () => {
    timedOut = true;
    controller.abort();
  };
  signal.addEventListener('abort', disconnect, { once: true });
  let timer = setTimeout(timeout, 8000);

  function check() {
    if (signal.aborted || !current()) throw Error('DENIED');
    if (performance.now() >= end) throw new AIError('TIMEOUT', '');
  }

  return {
    check,
    deny() {
      denied = true;
      controller.abort();
    },
    received() {
      clearTimeout(timer);
    },
    verified(offer: (accept: () => void) => void) {
      // An acknowledgement can only accept this fixed deadline. It cannot
      // restart the budget, extend an expired lease or reopen a closed one.
      const loadEnd = performance.now() + 30000;
      timer = setTimeout(timeout, Math.ceil(end - performance.now()));
      offer(() => {
        if (closed || signal.aborted || performance.now() >= end) return;
        end = loadEnd;
        clearTimeout(timer);
        timer = setTimeout(timeout, Math.ceil(end - performance.now()));
      });
    },
    async wait() {
      check();
      await new Promise<void>((resolve) => {
        const finish = () => {
          clearTimeout(tick);
          document.removeEventListener('rhwp:editor-state', finish);
          resolve();
        };
        const tick = setTimeout(finish, 30);
        document.addEventListener('rhwp:editor-state', finish, { once: true });
      });
    },
    failure(error: unknown, revoked: boolean) {
      // Preserve the reason captured before disconnect changes terminal state.
      disconnect();
      if (timedOut) return new AIError('TIMEOUT', '');
      if (denied || revoked) return new AIError('PERMISSION_DENIED', '');
      if (signal.aborted) return new AIError('OPERATION_CANCELLED', '');
      if (error instanceof AIError) return error;
      if (error instanceof Error && error.message === 'DENIED') return new AIError('PERMISSION_DENIED', '');
      if (error instanceof Error && error.message === 'LOCAL_CHANGED') return new AIError('STALE_DOCUMENT', '');
      return new AIError('SESSION_CLOSED', '');
    },
    close() {
      closed = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', disconnect);
    },
  };
}

export function checkRedemption(response: Response) {
  if (response.status === 408 || response.status === 504) throw new AIError('TIMEOUT', '');
  if (response.status === 429 || response.status >= 500) throw new AIError('BUSY', '');
  if (!response.ok) throw Error('DENIED');
}

export function checkedGrant(headers: Headers, edit: boolean) {
  const ticket = headers.get('X-Ticket') ?? '';
  const documentId = headers.get('X-Document');
  const role = headers.get('X-Role');
  if (
    !/^[a-f0-9]{36}$/.test(ticket) ||
    !documentId ||
    (role !== 'editor' && role !== 'viewer') ||
    edit !== (role === 'editor')
  ) throw Error('DENIED');
  return { ticket, documentId, role } as const;
}
