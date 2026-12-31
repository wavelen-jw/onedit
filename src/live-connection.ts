import { socketProtocol } from './live-origin.js';
export const baseKey = 'onedit.link.v3';
export let memberPath = location.search.match(/^\?room=([a-f0-9]{36})$/)?.[1] ?? '';
export const sessionKey = () => baseKey + '/' + (memberPath || 'local');
export function channel(path: string, room = memberPath) {
  if (room && !/^[a-f0-9]{36}$/.test(room)) throw Error('DENIED');
  return (room ? '/r/' + room : '') + path;
}
export function setRoom(id: string) {
  if (id && !/^[a-f0-9]{36}$/.test(id)) throw Error('DENIED');
  memberPath = id;
}
export const pageUrl = () => location.origin + '/' + (memberPath ? '?room=' + memberPath : '');
const isLoopback = location.hostname === '127.0.0.1' && !!socketProtocol();
// Only the direct editor has a browser-owned workspace. Never import its
// library credential from a URL, an invitation or a tab's launch parameters.
export const directWorkspace =
  window === window.parent &&
  location.pathname === '/' &&
  (location.origin === 'https://edit.govpress.cloud' ||
    (isLoopback && document.querySelector('meta[name=onedit-browser-workspace]') !== null));
export function workspaceSession() {
  if (directWorkspace && !memberPath) return '';
  if (window !== window.parent || !socketProtocol()) return '';
  if (location.search && !memberPath) return '';
  const ticket = location.hash.match(/^#((?:lab|start|share|workspace)=[a-f0-9]{36})$/)?.[1];
  if (ticket) {
    if (memberPath && ticket.startsWith('workspace=')) return '';
    sessionStorage.setItem(sessionKey(), ticket);
    if (ticket.startsWith('workspace=')) sessionStorage.setItem(baseKey + '/launcher', ticket);
    return ticket;
  }
  return sessionStorage.getItem(sessionKey()) ?? '';
}

// The browser library and each invited member have distinct credentials.
// Lock only first use so two new tabs in a profile cannot overwrite a key.
const hex = (b: ArrayBuffer) =>
  Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
export const hash = async (b: Uint8Array) => hex(await crypto.subtle.digest('SHA-256', new Uint8Array(b)));
async function profileKey(key: string, bytes: number) {
  const get = () => {
    const existing = localStorage.getItem(key);
    if (existing) {
      if (existing.length !== bytes * 2 || !/^[a-f0-9]+$/.test(existing)) throw Error('STORAGE');
      return existing;
    }
    const generated = hex(crypto.getRandomValues(new Uint8Array(bytes)).buffer);
    localStorage.setItem(key, generated);
    if (localStorage.getItem(key) !== generated) throw Error('STORAGE');
    return generated;
  };
  return navigator.locks ? navigator.locks.request(key, get) : get();
}
export async function memberKey(credential: string) {
  return profileKey(baseKey + '/profile/' + (await hash(new TextEncoder().encode(credential))), 24);
}

type RoomOperation =
  | 'document'
  | 'start'
  | 'redeem'
  | 'save'
  | 'renew'
  | 'close'
  | 'history'
  | 'version'
  | 'restore'
  | 'preview'
  | 'operation'
  | 'apply';
type RequestOptions = { headers?: Record<string, string>; body?: BodyInit; timeout?: number; signal?: AbortSignal };
function post(url: string, key: string, { headers, body, timeout, signal }: RequestOptions) {
  return fetch(url, {
    method: 'POST',
    redirect: 'error',
    cache: 'no-store',
    body,
    headers: { ...headers, 'X-Onedit-Room': '1', Authorization: 'Bearer ' + key },
    signal: timeout ? AbortSignal.timeout(timeout) : signal,
  });
}
export function roomPost(
  action: RoomOperation,
  key: string,
  { room, ...options }: RequestOptions & { room?: string } = {},
) {
  return post(channel('/shared/' + action, room), key, options);
}
export async function workspacePost(action: 'new' | 'rooms', launcher: string) {
  const key = directWorkspace ? await profileKey(baseKey + '/browser-library', 32) : launcher.slice(10);
  return post('/workspace/' + action, key, {});
}
