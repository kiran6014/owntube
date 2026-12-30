import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { login } from './helpers.js';
import { CLIENT, fakeOneDrive } from './fake-onedrive.js';
import { fileName } from '../lib/onedrive.js';

const quiet = { log() {}, warn() {}, error() {} };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function setup(t) {
  const fake = await fakeOneDrive();
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-notes-'));
  const made = await createApp({ dataDir, verifyLinks: false, log: quiet, onedrive: fake.options });
  const server = await new Promise((r) => { const s = made.app.listen(0, '127.0.0.1', () => r(s)); });
  t.after(() => { server.closeAllConnections(); server.close(); fake.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const admin = await login(base);
  const call = async (method, url, body, cookie = admin, extra = {}) => {
    const form = body instanceof FormData;
    const r = await fetch(base + url, { method, headers: { cookie, ...(form ? {} : { 'Content-Type': 'application/json' }), ...extra }, body: form ? body : body && JSON.stringify(body) });
    return { status: r.status, type: r.headers.get('content-type'), body: r.headers.get('content-type')?.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
  };
  const { video } = (await call('POST', '/api/videos/youtube', { url: 'https://www.youtube.com/watch?v=abcdefghijk', title: 'Leçon 1: le café?' })).body;
  const until = async (ok) => {
    for (let i = 0; i < 100; i += 1) {
      const s = (await call('GET', '/api/admin/onedrive')).body.onedrive;
      if (ok(s)) return s;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('did not happen');
  };
  const connect = async () => {
    await call('POST', '/api/admin/onedrive/connect', { clientId: CLIENT });
    fake.approved = true;
    return until((s) => s.connected && !s.pending);
  };
  const picture = (fields = {}, bytes = PNG, type = 'image/png') => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.append(k, v);
    f.append('picture', new Blob([bytes], { type }), 'picture');
    return call('POST', `/api/admin/videos/${video.id}/picture-notes`, f);
  };
  return { fake, dataDir, made, base, admin, call, video, until, connect, picture };
}

test('notes: a time alone is enough, the subtitle line is kept, the text can change', async (t) => {
  const { call, video } = await setup(t);
  const url = `/api/videos/${video.id}/notes`;
  assert.equal((await call('POST', url, { text: ' ' })).status, 400);
  assert.equal((await call('POST', url, { text: '', time: null })).status, 400);
  const { note } = (await call('POST', url, { time: 12.34, line: { fr: ' Je  conduis. ', en: 'I drive.', loopId: 'l1', x: 1 } })).body;
  assert.deepEqual({ ...note, id: '', createdAt: '' }, { id: '', time: 12.3, text: '', line: { fr: 'Je conduis.', en: 'I drive.', loopId: 'l1' }, createdAt: '' });
  assert.equal((await call('PATCH', `${url}/${note.id}`, { text: 'conduire' })).body.note.text, 'conduire');
  const later = (await call('POST', url, { text: 'no time' })).body.note;
  assert.equal((await call('PATCH', `${url}/${later.id}`, { text: '' })).status, 400);
  const exported = (await call('GET', '/api/export')).body;
  assert.deepEqual(exported.videos[0].notes[0].line, note.line);
});

test('OneDrive: connect with a code, default folder, no token leaves the server', async (t) => {
  const { fake, call, until, made } = await setup(t);
  assert.equal((await until(() => true)).state, 'off');
  assert.equal((await call('POST', '/api/admin/onedrive/connect', { clientId: 'nope' })).status, 400);
  const started = (await call('POST', '/api/admin/onedrive/connect', { clientId: CLIENT })).body.onedrive;
  assert.deepEqual(started.pending, { code: 'ABCD1234', url: 'https://www.microsoft.com/link' });
  fake.approved = true;
  const s = await until((x) => x.connected && !x.pending && x.space);
  assert.equal(s.state, 'ok');
  assert.equal(s.folder, '/Owntube notes');
  assert.equal(s.account, 'someone@example.com');
  assert.ok(!JSON.stringify(s).includes(made.onedrive.data.refreshToken));
  assert.ok(!JSON.stringify((await call('GET', '/api/export')).body).includes('refreshToken'));
});

test('OneDrive: says it when public client flows are off', async (t) => {
  const { fake, call, until } = await setup(t);
  fake.publicFlows = false;
  await call('POST', '/api/admin/onedrive/connect', { clientId: CLIENT });
  assert.match((await until((s) => s.state === 'problem')).message, /Allow public client flows/);
});

test('a picture goes to the chosen folder, comes back, and is binned with its note', async (t) => {
  const { fake, call, connect, picture, video, dataDir } = await setup(t);
  await connect();
  const top = (await call('GET', '/api/admin/onedrive/folders?id=')).body.here;
  assert.equal(top.up, null);
  const made = (await call('POST', '/api/admin/onedrive/folders', { parent: top.id, name: 'Étude' })).body.here;
  assert.equal(made.path, '/Étude');
  assert.equal((await call('POST', '/api/admin/onedrive/folders', { parent: top.id, name: 'Étude' })).status, 409);
  assert.equal((await call('PUT', '/api/admin/onedrive/folder', { id: made.id })).body.onedrive.folder, '/Étude');
  const { status, body } = await picture({ text: 'look', time: '754.2', line: JSON.stringify({ fr: 'Un café', en: '' }) });
  assert.equal(status, 201);
  assert.match(body.note.picture.path, /^\/Étude\/Leçon 1 le café 12m34s [0-9a-f]{6}\.png$/);
  assert.equal(body.note.line.fr, 'Un café');
  const got = await call('GET', `/api/admin/notes/${body.note.id}/picture`);
  assert.equal(got.type, 'image/png');
  assert.ok(got.body.equals(PNG));
  const saved = await fs.readFile(path.join(dataDir, 'library.json'));
  assert.ok(saved.length < 5000 && saved.includes(body.note.picture.id));
  assert.equal((await picture({}, Buffer.from('<svg onload=alert(1)>...'), 'image/png')).status, 415);
  assert.deepEqual((await call('DELETE', `/api/videos/${video.id}/notes/${body.note.id}`)).body, { ok: true, left: '' });
  assert.ok(!fake.items.has(body.note.picture.id));
});

test('trouble shows in the status, and nothing is saved half', async (t) => {
  const { fake, call, connect, picture, video, made, until } = await setup(t);
  assert.equal((await picture()).status, 409); // not connected
  await connect();
  const notes = () => made.store.data.videos.find((v) => v.id === video.id).notes.length;
  const ok = (await picture({ time: '1' })).body.note;

  fake.down = true;
  assert.equal((await picture()).status, 502);
  assert.equal((await until((s) => s.state === 'problem')).kind, 'offline');
  fake.down = false;
  assert.equal((await call('GET', '/api/admin/onedrive?now=1')).body.onedrive.state, 'ok');

  fake.full = true;
  assert.equal((await picture()).status, 507);
  assert.equal((await call('GET', '/api/admin/onedrive?now=1')).body.onedrive.kind, 'full');
  fake.full = false;

  // The access token ran out: renewed once, for several requests together.
  fake.access = 'expired';
  const before = fake.renewals;
  const got = await Promise.all([1, 2, 3].map(() => call('GET', `/api/admin/notes/${ok.id}/picture`)));
  assert.deepEqual(got.map((x) => x.status), [200, 200, 200]);
  assert.ok(fake.renewals - before <= 3);

  fake.items.delete(made.onedrive.data.folder.id);
  assert.equal((await picture()).status, 409);
  assert.equal((await until(() => true)).kind, 'folder');

  fake.signedOut = true;
  fake.access = 'x';
  assert.equal((await call('GET', '/api/admin/onedrive?now=1')).body.onedrive.kind, 'signin');
  assert.equal(notes(), 1);

  // Deleting the note works all the same, and says that the picture stayed.
  const del = (await call('DELETE', `/api/videos/${video.id}/notes/${ok.id}`)).body;
  assert.match(del.left, /still in OneDrive/);
  assert.equal(notes(), 0);
});

test('children have notes of their own but not the parent’s pictures', async (t) => {
  const { call, connect, picture, base } = await setup(t);
  await connect();
  const { note } = (await picture({ time: '3' })).body;
  await call('POST', '/api/admin/users', { name: 'Kid', email: 'kid@example.com', password: 'kid-pass-123' });
  const kid = await login(base, { email: 'kid@example.com', password: 'kid-pass-123' });
  assert.equal((await call('GET', `/api/admin/notes/${note.id}/picture`, null, kid)).status, 403);
  assert.equal((await call('GET', '/api/admin/onedrive', null, kid)).status, 403);
  const { video } = (await call('POST', '/api/videos/youtube', { url: 'https://youtu.be/bcdefghijkl', title: 'Kid' }, kid)).body;
  assert.equal((await call('POST', `/api/videos/${video.id}/notes`, { time: 5 }, kid)).status, 201);
});

test('picture places survive export and import; file names are safe', async (t) => {
  const { call, connect, picture } = await setup(t);
  await connect();
  const { note } = (await picture({ time: '3' })).body;
  const file = (await call('GET', '/api/export')).body;
  file.videos[0].notes.push({ id: 'bad', time: null, text: '', picture: { id: '../../me', path: 'x' } });
  assert.equal((await call('POST', '/api/import?mode=replace', file)).status, 200);
  const back = (await call('GET', '/api/library')).body.videos[0].notes;
  assert.deepEqual(back.map((n) => n.picture), [note.picture]);
  assert.equal(fileName(' ..a/b\\c:*?"<>|#%  d. '), 'a b c d');
});
