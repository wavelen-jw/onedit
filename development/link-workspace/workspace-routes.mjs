// Keep admission cheap: no session creation, document loading or engine calls.
// The room still validates the current generation, role and revision in its queue.
import { ended, invitation, matches, memberIndex } from './room-access.mjs';
import { sha } from './workspace-integrity.mjs';

// Every HTTP operation has exactly one admission rule. Only Host operations
// accept JSON, only start accepts an HWPX, and live is upgrade-only.
const routes = new Map([
  ['shared/document', 'invite'],
  ['shared/save', 'member'],
  ['shared/start', 'upload'],
  ...['close', 'renew', 'history', 'version', 'restore'].map((name) => ['shared/' + name, 'owner']),
  ...['status', 'admit', 'refresh', 'revoke', 'approve', 'lookup', 'export', 'finish'].map((name) => [
    'shared/' + name,
    'host',
  ]),
  ...['redeem', 'preview', 'apply', 'operation'].map((name) => ['shared/' + name, 'grant']),
]);
export function isHostRequest(path) {
  const rule = routes.get(path);
  return rule === 'host' || rule === 'grant';
}
export function parseRoomRoute(url) {
  const m = /^\/r\/([0-9a-f]{36})\/(live|shared\/[a-z]+)$/.exec(url);
  if (!m || (m[2] !== 'live' && !routes.has(m[2]))) return null;
  return { id: m[1], path: m[2] };
}

export function admissionStatus(path, { browserLibraries, auth, info, len, session, loadLink }) {
  const rule = routes.get(path);
  if (!rule) return 404;
  if (!info || (browserLibraries && (info.hostOnly || isHostRequest(path)))) return 403;
  if (!auth?.startsWith('Bearer ')) return 403;
  const credential = auth.slice(7);
  if (rule === 'grant') {
    if (!session?.hasGrant(credential)) return 403;
  } else if (!matches(credential, info.credentials.tickets[0])) {
    if (info.hostOnly || !info.link || !['invite', 'member'].includes(rule)) return 403;
    const link = loadLink();
    if (ended(link)) return 410;
    if (
      rule === 'invite'
        ? !matches(credential, invitation(info.credentials, link))
        : !memberIndex(info.credentials, link, credential)
    )
      return 403;
  }
  if (rule === 'upload') return len ? 200 : 403;
  return len && !isHostRequest(path) ? 400 : 200;
}

// Legacy single-owner and Host workspaces use the workspace credential.
// A public browser receives access only to its own hashed library.
export function libraryScope(headers, browserLibraries, token) {
  const auth = headers.authorization;
  if (browserLibraries) {
    if (headers['x-onedit-mode'] || !/^Bearer [a-f0-9]{64}$/.test(auth || '')) return null;
    return { library: sha('browser-library-v1:' + auth), hostOnly: false };
  }
  if (!matches(auth, 'Bearer ' + token)) return null;
  return { library: undefined, hostOnly: headers['x-onedit-mode'] === 'host-only-v1' };
}
export function listedIn(info, scope) {
  return !info.hostOnly && info.library === scope.library;
}
export function libraryFull(known, library) {
  if (known.size >= 4096) return true;
  let count = 0;
  const now = Date.now();
  for (const item of known.values()) {
    if (item.library !== library) continue;
    // Not yet uploaded: charge a slot until expiry without reading link.json.
    if (item.link ? ended(item.link) : item.expires <= now) continue;
    if (++count >= 32) return true;
  }
  return false;
}
