// Personal settings (shortcuts, tap offset, focus, text brightness) and the
// loops made by ✋ Mark sentences.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { login } from './helpers.js';
import { readSettings, mergeSettings } from '../lib/settings.js';

let server;
let base;
let dataDir;
let admin;
const kid = { name: 'Maya', email: 'maya@example.com', password: 'maya-pass-1' };

const call = async (cookie, method, url, body, headers = {}) => {
  const r = await fetch(base + url, {
    method,
    headers: { cookie, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  return { status: r.status, body: text.startsWith('{') ? JSON.parse(text) : text };
};

before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-settings-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: { log() {} } });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
  admin = await login(base);
  const r = await call(admin, 'POST', '/api/admin/users', kid);
  kid.id = r.body.user.id;
  kid.cookie = await login(base, kid);
});
after(async () => {
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
});

test('settings are cleaned when read and checked when changed', () => {
  assert.deepEqual(readSettings(undefined), { shortcuts: {}, tapOffset: 0.3, focus: { left: 'pinned', right: 'pinned' }, textLevel: 100, noteSize: '480' });
  const odd = readSettings({ shortcuts: { setA: ['Q', 'ArrowUp', 'x'], 'bad id': ['a'], loop: 'r', note: [] }, tapOffset: 9, textLevel: 10, focus: { left: 'gone' } });
  assert.deepEqual(odd.shortcuts, { setA: ['q', 'ArrowUp'], note: [] });
  assert.equal(odd.tapOffset, 1.5);
  assert.equal(odd.textLevel, 40);
  assert.equal(odd.focus.left, 'pinned');

  const s = mergeSettings({}, { tapOffset: 0.45, textLevel: 70, focus: { right: 'hidden' }, shortcuts: { markTap: [' '] } });
  assert.deepEqual(s, { shortcuts: { markTap: [' '] }, tapOffset: 0.45, focus: { left: 'pinned', right: 'hidden' }, textLevel: 70, noteSize: '480' });
  assert.throws(() => mergeSettings({}, { tapOffset: -1 }), /tap offset/);
  assert.throws(() => mergeSettings({}, { textLevel: 20 }), /brightness/);
  assert.equal(mergeSettings({}, { noteSize: 'original' }).noteSize, 'original');
  assert.throws(() => mergeSettings({}, { noteSize: '4k' }), /picture size/i);
  assert.throws(() => mergeSettings({}, { focus: { left: 'away' } }), /pinned/);
  assert.throws(() => mergeSettings({}, { shortcuts: ['a'] }), /Shortcuts/);
});

test('each account keeps its own settings, also while the Admin views a child', async () => {
  const first = await call(admin, 'GET', '/api/library');
  assert.equal(first.body.settings.textLevel, 100);

  const saved = await call(admin, 'PUT', '/api/settings', { textLevel: 65, focus: { left: 'hidden' }, shortcuts: { setA: ['q'] } });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.settings.textLevel, 65);
  assert.equal(saved.body.settings.focus.left, 'hidden');
  assert.equal((await call(admin, 'PUT', '/api/settings', { textLevel: 5 })).status, 400);

  // The child has their own, and changing them doesn't touch the parent's.
  assert.equal((await call(kid.cookie, 'GET', '/api/library')).body.settings.textLevel, 100);
  assert.equal((await call(kid.cookie, 'PUT', '/api/settings', { tapOffset: 0.5 })).status, 200);
  const parent = (await call(admin, 'GET', '/api/library')).body.settings;
  assert.equal(parent.tapOffset, 0.3);
  assert.deepEqual(parent.shortcuts, { setA: ['q'] });

  // Viewing the child's library, the parent still gets (and changes) their own settings.
  const asKid = await call(admin, 'GET', '/api/library', null, { 'X-Owntube-As': kid.id });
  assert.equal(asKid.body.actor.id, kid.id);
  assert.equal(asKid.body.settings.textLevel, 65);
  await call(admin, 'PUT', '/api/settings', { textLevel: 80 }, { 'X-Owntube-As': kid.id });
  assert.equal((await call(kid.cookie, 'GET', '/api/library')).body.settings.textLevel, 100);
  assert.equal((await call(admin, 'GET', '/api/library')).body.settings.textLevel, 80);

  // Stored in the account's library.json, and kept across a restart.
  const onDisk = JSON.parse(await fs.readFile(path.join(dataDir, 'users', kid.id, 'library.json'), 'utf8'));
  assert.equal(onDisk.settings.tapOffset, 0.5);
  const again = await createApp({ dataDir, verifyLinks: false, log: { log() {} } });
  const s2 = again.app.listen(0, '127.0.0.1');
  await new Promise((r) => s2.once('listening', r));
  const r = await fetch(`http://127.0.0.1:${s2.address().port}/api/library`, { headers: { cookie: kid.cookie } });
  assert.equal((await r.json()).settings.tapOffset, 0.5);
  s2.close();
});

test('tap-to-mark loops are saved as auto loops and can be removed together', async () => {
  const { body } = await call(admin, 'POST', '/api/videos/youtube', { url: 'https://youtu.be/dQw4w9WgXcQ' });
  const id = body.video.id;
  const own = await call(admin, 'POST', `/api/videos/${id}/loops`, { a: 1, b: 3 });
  assert.equal(own.body.loop.auto, undefined);
  const s1 = await call(admin, 'POST', `/api/videos/${id}/loops`, { a: 4.2, b: 7.85, label: 'Sentence 1', auto: true });
  const s2 = await call(admin, 'POST', `/api/videos/${id}/loops`, { a: 7.85, b: 10, label: 'Sentence 2', auto: true });
  assert.equal(s1.status, 201);
  assert.equal(s1.body.loop.auto, true);
  assert.equal(s2.body.loop.label, 'Sentence 2');
  // Not "auto" unless it is exactly true.
  assert.equal((await call(admin, 'POST', `/api/videos/${id}/loops`, { a: 20, b: 22, auto: 'yes' })).body.loop.auto, undefined);

  assert.equal((await call(admin, 'DELETE', `/api/videos/${id}/loops`)).status, 400);
  const cleared = await call(admin, 'DELETE', `/api/videos/${id}/loops?auto=1`);
  assert.equal(cleared.status, 200);
  assert.equal(cleared.body.removed, 2);
  assert.deepEqual(cleared.body.loops.map((l) => l.a), [1, 20]);
});
