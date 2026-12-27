// Test-only. A case only contributes after ordinary and shared results agree.
// No document content or selection coordinates in the receipt.
import { appendFileSync } from 'node:fs';
import { basename } from 'node:path';
export function cover(command,status='applied') {
  if (!process.env.ONEDIT_PARITY_LOG) return;
  appendFileSync(process.env.ONEDIT_PARITY_LOG, JSON.stringify({
    command, status, suite: basename(process.argv[1]),
  }) + '\n');
}
