import {rootEditorCoreSha256} from "./root-editor-core-binding.js";

// Only curated static bytes enter this cache. It contains no document, local
// font, initialized WASM instance or claim that a browser decoded a font.
const database = 'rhwp.verified-static-bytes.v1';
const store = 'assets';
const storageBudget = 1000;
const unavailable = Symbol();

function openStorage(): Promise<IDBDatabase | undefined> {
  return new Promise(resolve => {
    let done = false;
    const finish = (db?: IDBDatabase) => {
      if (done) { db?.close(); return; }
      done = true; clearTimeout(timer); resolve(db);
    };
    const timer = setTimeout(() => finish(), storageBudget);
    try {
      const request = indexedDB.open(database, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(store);
      request.onsuccess = () => {
        request.result.onversionchange = () => request.result.close();
        finish(request.result);
      };
      request.onerror = request.onblocked = () => finish();
    } catch { finish(); }
  });
}

async function storage(key: string, action: 'get' | 'put' | 'delete', bytes?: ArrayBuffer): Promise<unknown> {
  const db = await openStorage();
  if (!db) return unavailable;
  return new Promise(resolve => {
    let done = false, value: unknown, transaction: IDBTransaction | undefined;
    const finish = (result: unknown = unavailable) => {
      if (done) return;
      done = true; clearTimeout(timer); db.close(); resolve(result);
    };
    const timer = setTimeout(() => {
      try { transaction?.abort(); } catch { /* Already completed. */ }
      finish();
    }, storageBudget);
    try {
      transaction = db.transaction(store, action === 'get' ? 'readonly' : 'readwrite');
      const objects = transaction.objectStore(store);
      const request = action === 'get' ? objects.get(key) : action === 'put' ? objects.put(bytes, key) : objects.delete(key);
      request.onsuccess = () => { value = request.result; };
      transaction.oncomplete = () => finish(value ?? null);
      transaction.onabort = transaction.onerror = () => finish();
    } catch { finish(); }
  });
}

async function matches(bytes: ArrayBuffer, sha256: string) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('') === sha256;
}

// Web Locks scope the cold read/fetch/write to the browser's storage
// partition. A disappearing leader releases the lock. Do not retry a failure
// inside the lock as if the lock API itself were unavailable.
async function coordinateCore(key: string, signal: AbortSignal | undefined,
  load: (reread: boolean) => Promise<Uint8Array<ArrayBuffer>>) {
  let entered = false;
  try {
    const locks = globalThis.navigator?.locks;
    if (locks) {
      const wait = new AbortController();
      const stop = () => wait.abort();
      signal?.addEventListener('abort', stop, {once: true});
      // Bound waiting for a suspended peer, not the actual Core download.
      const timer = setTimeout(stop, 12000);
      try {
        return await locks.request(key, {signal: wait.signal}, () => {
          entered = true;
          clearTimeout(timer);
          return load(true);
        });
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', stop);
      }
    }
  } catch (e) {
    if (entered) throw e;
    signal?.throwIfAborted();
  }
  return load(false);
}

export async function verifiedAssetBytes(url: URL, sha256: string, kind: 'wasm' | 'font', signal?: AbortSignal, persist = true, retry = false,
    observation?: {source?: 'network' | 'cache'}): Promise<Uint8Array<ArrayBuffer>> {
  if (url.origin !== location.origin || !/^https?:$/.test(url.protocol) || !/^[a-f0-9]{64}$/.test(sha256))
    throw Error('검증 자산 주소 또는 SHA가 올바르지 않습니다.');
  signal?.throwIfAborted();
  // Only the build-pinned public Core has a path-independent identity.
  // Preserve URL scoping of static fonts and never persist restricted assets.
  const shared = persist && kind === 'wasm' && sha256 === rootEditorCoreSha256 &&
    url.href === new URL('./' + sha256 + '-rhwp_bg.wasm', import.meta.url).href;
  const cacheable = shared || (persist && kind === 'font');
  const scoped = JSON.stringify([kind, url.href, sha256]);
  const key = shared ? JSON.stringify(['onedit-core', url.origin, sha256]) : scoped;
  const versioned = new URL(url);
  versioned.searchParams.set('rhwp-sha256', sha256);

  async function read(id: string) {
    const bytes = await storage(id, 'get');
    signal?.throwIfAborted();
    if (bytes === unavailable || bytes === null) return bytes;
    if (!(bytes instanceof ArrayBuffer) || !await matches(bytes, sha256)) return false;
    signal?.throwIfAborted();
    return new Uint8Array(bytes);
  }
  if (shared && observation) observation.source = 'cache';
  const first = cacheable ? await read(key) : unavailable;
  if (first instanceof Uint8Array) return first;

  async function load(reread: boolean) {
    signal?.throwIfAborted();
    const cached = reread ? await read(key) : first;
    if (cached instanceof Uint8Array) return cached;
    if (cached === false) await storage(key, 'delete');
    // Migrate only a verified old entry for this exact public asset URL.
    if (shared && cached !== unavailable) {
      const old = await read(scoped);
      if (old instanceof Uint8Array) {
        await storage(key, 'put', old.buffer);
        signal?.throwIfAborted();
        return old;
      }
      if (old === false) await storage(scoped, 'delete');
    }
    // A corrupt HTTP 200 must not trap a subsequent attempt. Only the
    // pinned Core gets one clean retry. Never accept a failing digest.
    let reload = retry || (shared && cached === false);
    for (;;) {
      if (shared && observation) observation.source = 'network';
      const response = await fetch(versioned, cacheable
        ? {signal, cache:reload ? 'reload' : 'default', mode:shared ? 'same-origin' : 'cors'}
        : {signal, cache:'no-store', credentials:'same-origin', redirect:'error'});
      if (!response.ok) throw Error(`${kind === 'font' ? 'font' : 'Core 읽기 실패:'} HTTP ${response.status}`);
      if (kind === 'font' && !persist && response.headers.get('Content-Type') !== (url.pathname.endsWith('.otf')?'font/otf':'font/ttf')) throw Error('font response type mismatch');
      const bytes = await response.arrayBuffer();
      signal?.throwIfAborted();
      if (await matches(bytes, sha256)) {
        signal?.throwIfAborted();
        if (cached !== unavailable) await storage(key, 'put', bytes);
        signal?.throwIfAborted();
        return new Uint8Array(bytes);
      }
      if (!shared || reload) throw Error(kind === 'font' ? 'font source identity mismatch' : '고정 개발 Core와 실제 로드한 WASM이 일치하지 않습니다. 문서를 열지 않습니다.');
      reload = true;
    }
  }
  return shared && first !== unavailable ? coordinateCore(key, signal, load) : load(false);
}
