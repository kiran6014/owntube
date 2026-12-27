// Sections of the playlist menu (lib/sections.js) and their routes.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { mergeLibrary, readExport } from '../lib/backup.js';
import { normalize } from '../lib/store.js';

let dataDir, server, base, parent, leo;

const call = async (cookie, method, url, body, headers = {}) => {
  const res = await fetch(`${base}${url}`, { method, headers: { cookie, 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const cookieOf = (res) => res.headers.get('set-cookie').split(';')[0];
const form = (url, fields) => fetch(`${base}${url}`, { method: 'POST', body: new URLSearchParams(fields), redirect: 'manual' });
const library = async (cookie) => (await call(cookie, 'GET', '/api/library')).body;

before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-sections-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: { log() {} } });
  server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
  parent = cookieOf(await form('/setup', { name: 'P', email: 'p@example.com', password: 'parent-pass-1', password2: 'parent-pass-1' }));
  const made = await call(parent, 'POST', '/api/admin/users', { name: 'Leo', email: 'leo@example.com', password: 'leo-pass-1234' });
  assert.ok(made.status < 300, JSON.stringify(made.body));
  leo = cookieOf(await form('/login', { email: 'leo@example.com', password: 'leo-pass-1234' }));
});
after(async () => {
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
});

test('sections: make, name, order, fill and delete; playlists are never lost', async () => {
  const french = (await call(parent, 'POST', '/api/playlists/sections', { name: '  French ' })).body.section;
  const maths = (await call(parent, 'POST', '/api/playlists/sections', { name: 'Maths' })).body.section;
  assert.equal(french.name, 'French');
  assert.equal((await call(parent, 'POST', '/api/playlists/sections', { name: 'french' })).status, 409);
  assert.equal((await call(parent, 'POST', '/api/playlists/sections', { name: ' ' })).status, 400);
  assert.equal((await call(parent, 'PATCH', `/api/playlists/sections/${maths.id}`, { name: 'FRENCH' })).status, 409);
  assert.equal((await call(parent, 'PATCH', `/api/playlists/sections/${french.id}`, { name: 'Français' })).body.section.name, 'Français');

  const a = (await call(parent, 'POST', '/api/playlists', { name: 'A', sectionId: french.id })).body.playlist;
  const b = (await call(parent, 'POST', '/api/playlists', { name: 'B' })).body.playlist;
  const c = (await call(parent, 'POST', '/api/playlists', { name: 'C' })).body.playlist;
  assert.equal(a.sectionId, french.id);
  assert.equal((await call(parent, 'PATCH', `/api/playlists/${b.id}`, { sectionId: 'nope' })).status, 404);
  assert.equal((await call(parent, 'PATCH', `/api/playlists/${b.id}`, { sectionId: french.id })).body.playlist.sectionId, french.id);

  // One drag: B before A in French, C to Maths. An unknown section changes nothing.
  assert.equal((await call(parent, 'PUT', '/api/playlists/order', { ids: [c.id], sections: { [c.id]: maths.id, [a.id]: 'nope' } })).status, 404);
  assert.equal((await library(parent)).playlists.find((p) => p.id === c.id).sectionId, undefined);
  await call(parent, 'PUT', '/api/playlists/order', { ids: [b.id, a.id, c.id], sections: { [b.id]: french.id, [a.id]: french.id, [c.id]: maths.id } });
  await call(parent, 'PUT', '/api/playlists/sections/order', { ids: [maths.id, french.id] });
  const lib = await library(parent);
  assert.deepEqual(lib.sections.map((s) => s.name), ['Maths', 'Français']);
  assert.deepEqual(lib.playlists.map((p) => [p.name, p.sectionId]), [['B', french.id], ['A', french.id], ['C', maths.id]]);

  // Leo sees the shared playlist under its section, and none of the others.
  await call(parent, 'PATCH', `/api/playlists/${a.id}`, { shared: true });
  const kid = await library(leo);
  assert.deepEqual(kid.shared.map((s) => [s.playlist.name, s.playlist.section]), [['A', { id: french.id, name: 'Français' }]]);
  assert.deepEqual(kid.sections, []);
  // His sections are his own, and he can't touch the parent's.
  assert.equal((await call(leo, 'POST', '/api/playlists/sections', { name: 'Français' })).status, 201);
  assert.equal((await call(leo, 'DELETE', `/api/playlists/sections/${french.id}`)).status, 404);

  // Export and import bring them back.
  const file = (await call(parent, 'GET', '/api/export')).body;
  assert.deepEqual(file.sections.map((s) => s.name), ['Maths', 'Français']);
  assert.equal(file.family[0].sections.length, 1);

  await call(parent, 'DELETE', `/api/playlists/sections/${french.id}`);
  const after = await library(parent);
  assert.deepEqual(after.sections.map((s) => s.name), ['Maths']);
  assert.deepEqual(after.playlists.map((p) => [p.name, p.sectionId]), [['B', undefined], ['A', undefined], ['C', maths.id]]);

  assert.equal((await call(parent, 'POST', '/api/import?mode=replace', file)).status, 200);
  const back = await library(parent);
  assert.deepEqual(back.sections.map((s) => s.name), ['Maths', 'Français']);
  assert.equal(back.playlists.find((p) => p.name === 'A').sectionId, french.id);
});

test('sections: older files, broken links and merging by name', () => {
  // A library from before sections, and one naming a section that is gone.
  assert.deepEqual(normalize({ videos: [], playlists: [{ id: 'p', name: 'P' }] }).sections, []);
  const fixed = normalize({ videos: [], sections: [{ id: 's', name: 'S' }, { id: 's', name: 'twice' }, { name: 'no id' }], playlists: [{ id: 'p', sectionId: 's' }, { id: 'q', sectionId: 'gone' }] });
  assert.deepEqual(fixed.sections, [{ id: 's', name: 'S' }]);
  assert.deepEqual(fixed.playlists.map((p) => p.sectionId), ['s', undefined]);

  const current = { videos: [], sections: [{ id: 'mine', name: 'French' }], playlists: [{ id: 'old', name: 'Old', videoIds: [] }] };
  const incoming = readExport({ app: 'owntube', videos: [], sections: [{ id: 'theirs', name: 'french' }, { id: 'm', name: 'Maths' }], playlists: [{ id: 'old', name: 'Old', sectionId: 'm' }, { id: 'new', name: 'New', sectionId: 'theirs' }] });
  mergeLibrary(current, incoming);
  assert.deepEqual(current.sections, [{ id: 'mine', name: 'French' }, { id: 'm', name: 'Maths' }]);
  assert.equal(current.playlists.find((p) => p.id === 'old').sectionId, undefined, 'what you have stays where it is');
  assert.equal(current.playlists.find((p) => p.id === 'new').sectionId, 'mine');
});
