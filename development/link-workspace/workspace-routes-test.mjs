import assert from 'node:assert/strict';
import { test } from 'node:test';
import { freshCredentials, invitation, memberToken, initialLink, ended } from './room-access.mjs';
import {
  parseRoomRoute,
  isHostRequest,
  admissionStatus,
  libraryScope,
  listedIn,
} from './workspace-routes.mjs';

const credentials = freshCredentials(2),
  owner = credentials.tickets[0];
const link = { generation: 1, closed: false, expires: Date.now() + 60000 };
const invite = invitation(credentials, link),
  member = memberToken(credentials, link, 1);
const info = { credentials, link };
const status = (name, key, options = {}) =>
  admissionStatus('shared/' + name, {
    info,
    browserLibraries: true,
    auth: 'Bearer ' + key,
    len: 0,
    loadLink: () => link,
    ...options,
  });

test('browser libraries exclude other owners, Host rooms and legacy credentials', () => {
  const auth = { authorization: 'Bearer ' + 'a'.repeat(64) },
    host = { 'x-onedit-mode': 'host-only-v1' };
  const scope = libraryScope(auth, true, owner);
  assert(scope.library && !scope.hostOnly);
  assert(listedIn({ ...scope }, scope));
  assert(!listedIn({ ...scope, hostOnly: true }, scope));
  assert(!listedIn({ library: 'other' }, scope));
  assert(!listedIn({}, scope));
  assert.equal(libraryScope({ ...auth, ...host }, true, owner), null);
  assert.equal(libraryScope(auth, false, owner), null);
  const legacy = { authorization: 'Bearer ' + owner };
  assert.equal(libraryScope(legacy, true, owner), null);
  assert(listedIn({}, libraryScope(legacy, false, owner)));
  assert(libraryScope({ ...legacy, ...host }, false, owner).hostOnly);
});

test('owner, invitation and participant actions stay distinct across rotation and expiry', () => {
  for (const name of ['close', 'renew', 'history', 'version', 'restore', 'save', 'document']) {
    assert.equal(status(name, owner), 200);
    assert.equal(status(name, owner, { len: 1 }), 400);
    assert.equal(status(name, member), name === 'save' ? 200 : 403);
    assert.equal(status(name, invite), name === 'document' ? 200 : 403);
  }
  assert.equal(status('start', owner, { len: 1 }), 200);
  assert.equal(status('start', owner), 403);
  assert.equal(status('start', member, { len: 1 }), 403);
  for (const [name, key] of [
    ['document', invite],
    ['save', member],
  ]) {
    assert.equal(status(name, key, { loadLink: () => ({ ...link, closed: true }) }), 410);
    assert.equal(status(name, key, { loadLink: () => ({ ...link, generation: 2 }) }), 403);
    assert.equal(
      status(name, key, { info: { credentials }, loadLink: () => assert.fail('no upload yet') }),
      403,
    );
  }
});

test('Host operations never reach the browser service, require a full Bearer credential', () => {
  const base = '/r/' + credentials.room + '/';
  const grant = 'valid',
    session = { hasGrant: (key) => key === grant };
  for (const name of [
    'status',
    'admit',
    'refresh',
    'revoke',
    'approve',
    'lookup',
    'export',
    'finish',
    'redeem',
    'preview',
    'apply',
    'operation',
  ]) {
    const path = 'shared/' + name;
    assert.equal(parseRoomRoute(base + path).path, path);
    assert(isHostRequest(path));
    const requiresGrant = ['redeem', 'preview', 'apply', 'operation'].includes(name);
    const key = requiresGrant ? grant : owner;
    assert.equal(status(name, key, { session, len: 1 }), 403);
    const host = { session, len: 1, browserLibraries: false };
    assert.equal(status(name, key, host), 200);
    assert.equal(status(name, requiresGrant ? owner : grant, host), 403);
    assert.equal(status(name, key, { ...host, auth: 'invalid' + key }), 403);
  }
  assert.equal(parseRoomRoute(base + 'live').path, 'live');
  for (const path of ['shared/apply?x', 'shared/unknown', 'shared/live', 'live/', 'shared/../save'])
    assert.equal(parseRoomRoute(base + path), null);
});

test('a finite reservation becomes non-expiring only for opted-in Host rooms', () => {
  const expires = Date.now() - 1000;
  const lifetime = 'explicit-close-v1';
  for (const hostOnly of [true, false]) {
    const finite = initialLink({ hostOnly, expires });
    assert.deepEqual(finite, { generation: 0, closed: false, expires });
    assert(ended(finite));
  }
  assert.throws(() => initialLink({ hostOnly: false, expires, lifetime }), /INVALID_ROOM_LIFETIME/);
  assert.throws(() => initialLink({ hostOnly: true, expires, lifetime: 'unknown' }), /INVALID_ROOM_LIFETIME/);
  const active = initialLink({ hostOnly: true, expires, lifetime });
  assert.equal(active.expires, 0);
  assert.equal(active.lifetime, lifetime);
  assert(!ended(active));
  assert(ended({ ...active, closed: true }));
});
