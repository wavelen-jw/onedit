// Admission and speculative socket creation must agree. Only the loopback
// workspace used by the local lab supports HTTP.
export function socketProtocol() {
  if (location.protocol === 'https:') return 'wss:';
  if (location.protocol === 'http:' && location.hostname === '127.0.0.1') return 'ws:';
  return '';
}
export function liveSocketUrl(path: string) {
  const protocol = socketProtocol();
  if (!protocol) throw Error('DENIED');
  const url = new URL(path, location.origin);
  url.protocol = protocol;
  return url.href;
}
