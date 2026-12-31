// Run from a freshly assembled, isolated workspace. No production URL or user documents.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const load = (name) => import(pathToFileURL(resolve(name)).href);
const { startWorkspace } = await load('workspace-server.mjs');
const { startChrome } = await load('ui-lab.mjs');
const { open, inspectFile } = await load('source.mjs');
const browser = await startChrome();
const dir = mkdtempSync(join(tmpdir(), 'session-browser-'));
const w = await startWorkspace(dir, { workers: 1, browserLibraries: true });
const failures = [];
async function exercise(name, run, prepare) {
  const p = await browser.newPage({ viewport: { width: 1650, height: 900 } });
  p.setDefaultTimeout(12000);
  p.on('pageerror', (e) => failures.push(e.message));
  p.on('console', message => {
    if (/Content Security Policy/i.test(message.text())) failures.push('CSP violation');
  });
  p.on('dialog', (d) => d.accept());
  try {
    // The public top-level library requires an explicit opt-in for loopback.
    await p.addInitScript(() => {
      const watch = new MutationObserver(() => {
        if (!document.head) return;
        watch.disconnect();
        const meta = document.createElement('meta');
        meta.name = 'onedit-browser-workspace';
        document.head.append(meta);
      });
      watch.observe(document, { childList: true, subtree: true });
    });
    await prepare?.(p);
    const response = await p.goto(w.origin + '/');
    assert.equal(response.headers()['referrer-policy'], 'no-referrer');
    assert(response.headers()['content-security-policy'].includes("script-src 'self' 'wasm-unsafe-eval'"));
    await p.waitForFunction(
      () =>
        window.studioNext &&
        document.querySelector('#pages .page') &&
        !document.documentElement.dataset.workspaceStartup,
    );
    await run(p);
    console.log('PASS', name);
  } catch (e) {
    failures.push(name);
    console.log(
      'FAIL',
      name,
      e.message.slice(0, 160),
      await p.evaluate(() => [
        document.querySelector('#co-status')?.textContent,
        document.querySelector('#co-help')?.innerText,
      ]),
    );
  } finally {
    await p.close();
  }
}
const click = (p, k) => p.locator('#co-' + k).click();
const mode = (p, state) =>
  p.waitForFunction((state) => document.querySelector('#co-bar')?.dataset.mode === state, state);
async function start(p) {
  await click(p, 'join');
  await click(p, 'confirm');
  await mode(p, 'live');
}
const type = async (p, text) => {
  await p.locator('#input').focus();
  await p.keyboard.insertText(text);
};
const content = (p) => p.evaluate(() => studioNext.inspect().semantic.body[0].text);
try {
  await exercise('empty room, same browser restart', async (p) => {
    await start(p);
    await type(p, '시작');
    await p.waitForFunction(() => document.querySelector('#co-status')?.textContent.includes('저장됨'));
    await p.reload();
    await mode(p, 'live');
    assert.equal(await content(p), '시작');
  });
  let denied = 0, uploads = 0;
  await exercise(
    'permission denial stops automatic retries, explicit retry reuses the copy',
    async (p) => {
      await type(p, '개인문서');
      await click(p, 'join');
      await click(p, 'confirm');
      await mode(p, 'stop');
      await p.waitForTimeout(900);
      assert.equal(denied, 1);
      assert.equal(await content(p), '개인문서');
      assert.equal(await p.locator('#co-retry').isVisible(), false);
      assert.equal(new URL(p.url()).search, '');
      await start(p);
      assert.equal(denied, 2);
      assert.equal(uploads, 1);
      assert.equal(await content(p), '개인문서');
    },
    (p) => {
      p.on('request', (r) => {
        if (r.url().endsWith('/shared/start')) uploads++;
      });
      return p.routeWebSocket('**/live', (ws) => {
        if (!denied++) return ws.close({ code: 4003, reason: 'revoked' });
        ws.connectToServer();
      });
    },
  );
  const rooms = [];
  let release, firstReady;
  const waiting = new Promise((resolve) => { firstReady = resolve; });
  await exercise(
    'edits during admission cancel the old room and require fresh consent',
    async (p) => {
      await type(p, '첫사본');
      await click(p, 'join');
      await click(p, 'confirm');
      await Promise.race([waiting, p.waitForTimeout(6000)]);
      assert(release, 'first admission never reached ready');
      await type(p, '수정');
      const edited = await content(p);
      assert(edited.includes('수정'));
      await mode(p, 'stop');
      assert.equal(rooms.length, 1);
      assert.equal(new URL(p.url()).search, '');
      await start(p);
      assert.equal(rooms.length, 2);
      assert.notEqual(rooms[0], rooms[1]);
      release();
      await p.waitForTimeout(250);
      assert.equal(await p.locator('#co-bar').getAttribute('data-mode'), 'live');
      assert.equal(await content(p), edited);
      await p.reload();
      await mode(p, 'live');
      assert.equal(await content(p), edited);
    },
    (p) => p.routeWebSocket('**/live', (ws) => {
      rooms.push(new URL(ws.url()).pathname);
      const server = ws.connectToServer();
      if (rooms.length === 1) server.onMessage((data) => {
        if (JSON.parse(data).type !== 'ready') return;
        release = () => ws.send(data);
        firstReady();
      });
    }),
  );
  let attempts = 0,
    starts = 0;
  await exercise(
    'temporary initial disconnect',
    async (p) => {
      await type(p, '첫접속');
      await start(p);
      assert.equal(attempts, 2);
      assert.equal(starts, 1);
      assert.equal(await content(p), '첫접속');
    },
    async (p) => {
      p.on('request', (r) => {
        if (r.url().endsWith('/shared/start')) starts++;
      });
      await p.routeWebSocket('**/live', (ws) => {
        if (!attempts++) return ws.close({ code: 1012, reason: 'restart' });
        ws.connectToServer();
      });
    },
  );
  await exercise('offline undo backup', async (p) => {
    await type(p, '시작');
    await start(p);
    await p.keyboard.press('Control+End');
    await p.context().setOffline(true);
    await mode(p, 'wait');
    await type(p, '유지');
    await p.keyboard.press('Home');
    await type(p, '취소');
    assert.equal(await content(p), '취소시작유지');
    await p.keyboard.press('Control+z');
    assert.equal(await content(p), '시작유지');
    const dl = p.waitForEvent('download');
    await click(p, 'unsent');
    const text = readFileSync(await (await dl).path(), 'utf8');
    assert.equal(text.split('\n').at(-1), '시작유지');
    await p.context().setOffline(false);
    await mode(p, 'live');
    await p.waitForFunction(() => document.querySelector('#co-status')?.textContent.includes('저장됨'));
    await p.reload();
    await mode(p, 'live');
    assert.equal(await content(p), '시작유지');
  });
  await exercise('return to private after reload', async (p) => {
    await type(p, '개인초안');
    await start(p);
    await p.reload();
    await mode(p, 'live');
    await type(p, '공동');
    await p.waitForFunction(() => document.querySelector('#co-status')?.textContent.includes('저장됨'));
    await p.evaluate(() => {
      const remove = Storage.prototype.removeItem;
      Storage.prototype.removeItem = function (key) {
        if (this === sessionStorage) throw new DOMException('blocked', 'SecurityError');
        return remove.call(this, key);
      };
    });
    await click(p, 'copy');
    await click(p, 'close');
    await mode(p, 'local');
    assert.equal(new URL(p.url()).search, '');
    assert.equal(await p.locator('#co-unsent').isVisible(), false);
    const since = await p.evaluate(() => Date.now());
    await p.keyboard.press('Control+Home');
    await type(p, '개인');
    const expected = await content(p);
    assert(expected.includes('개인'));
    const readCopy = () =>
      p.evaluate(async (since) => {
        if (!(await indexedDB.databases()).some((d) => d.name === 'onedit.working-copies.v1')) return false;
        return new Promise((resolve, reject) => {
          const req = indexedDB.open('onedit.working-copies.v1');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result,
              tx = db.transaction(['copies', 'contents']),
              r = tx.objectStore('copies').getAll();
            r.onsuccess = () => {
              const copy = r.result.find((c) => c.updatedAt >= since);
              if (!copy) return resolve(false);
              const data = tx.objectStore('contents').get(copy.id);
              data.onsuccess = () => resolve(Array.from(data.result));
            };
            tx.oncomplete = () => db.close();
          };
        });
      }, since);
    let saved;
    for (let i = 0; i < 24 && !saved; i++) {
      await p.waitForTimeout(250);
      const copy = await readCopy();
      if (copy) saved = Buffer.from(copy);
    }
    assert(saved, 'missing new private checkpoint');
    const doc = open(saved);
    try {
      assert(JSON.stringify(inspectFile(saved).texts(doc)).includes(expected));
    } finally {
      doc.free();
    }
    await p.reload();
    await p.locator('#co-join').waitFor();
    assert.equal(await p.locator('#co-enter').isVisible(), false);
  });
  await exercise('blocked history update cannot rejoin a closed room', async (p) => {
    await start(p);
    assert(new URL(p.url()).searchParams.has('room'));
    await p.evaluate(() => {
      history.replaceState = () => { throw new DOMException('blocked', 'SecurityError'); };
    });
    await click(p, 'copy');
    await click(p, 'close');
    await mode(p, 'local');
    await type(p, '전환');
    assert.equal(await content(p), '전환');
    let joins = 0;
    p.on('request', (r) => {
      if (r.url().endsWith('/shared/document')) joins++;
    });
    await p.reload();
    await p.waitForFunction(() => window.studioNext && !document.documentElement.dataset.workspaceStartup);
    await p.waitForTimeout(500);
    assert.equal(joins, 0);
  });
} finally {
  await browser.close();
  await w.close();
  rmSync(dir, { recursive: true, force: true });
}
assert.deepEqual(failures, []);
