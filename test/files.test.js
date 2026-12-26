// Pictures, PDFs and audio in playlists: uploads, Drive links, where they are
// kept, who sees them, and that they never count as tasks or time.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { login } from './helpers.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(200)]);
const DAY = new Date().toISOString().slice(0, 10);

let server;
let base;
let dataDir;
let filesDir;
let parent;
let maya;
let mayaId;

const answer = (status, body = '', headers = {}) => ({ status, ok: status < 300, headers: { get: (k) => headers[k] ?? null }, text: async () => body, json: async () => JSON.parse(body) });
async function fakeFetch(url) {
  const names = { PDFFILE: 'Fiche 3.pdf', VIDEOFILE: 'Film.mp4', NONAME: 'Mystery' };
  if (url.includes('/d/PRIVATE')) return answer(302, '', { location: 'https://accounts.google.com/ServiceLogin' });
  for (const [id, name] of Object.entries(names)) if (url.includes(`/d/${id}`)) return answer(200, `<title>${name} - Google Drive</title>`);
  throw new Error('offline');
}
const drive = (id) => `https://drive.google.com/file/d/${id.padEnd(28, '0')}/view?usp=sharing`;

const call = async (who, method, url, body, headers = {}) => {
  const r = await fetch(base + url, { method, headers: { cookie: who, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
};
const send = async (who, url, name, bytes, fields = {}, headers = {}) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append('file', new Blob([bytes]), name);
  const r = await fetch(base + url, { method: 'POST', headers: { cookie: who, ...headers }, body: form });
  return { status: r.status, body: await r.json() };
};
const list = async (who, name) => (await call(who, 'POST', '/api/playlists', { name })).body.playlist;
const stored = () => fs.readdir(filesDir);
const libraryOf = async (who) => (await call(who, 'GET', '/api/library')).body;

before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-files-'));
  filesDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-files-store-'));
  const { app } = await createApp({ dataDir, filesDir, fetcher: fakeFetch, maxFileMb: 1, log: { log() {}, error() {}, warn() {} } });
  await new Promise((resolve) => (server = app.listen(0, '127.0.0.1', resolve)));
  base = `http://127.0.0.1:${server.address().port}`;
  parent = await login(base);
  const child = { name: 'Maya', email: 'maya@example.com', password: 'maya-pass-1' };
  mayaId = (await call(parent, 'POST', '/api/admin/users', child)).body.user.id;
  maya = await login(base, child);
});
after(async () => {
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
  await fs.rm(filesDir, { recursive: true, force: true });
});

test('uploads a picture, PDF and audio into a playlist, outside the data folder', async () => {
  const p = await list(parent, 'Leçon 1');
  const pic = await send(parent, '/api/files/upload', 'Été à la mer.PNG', PNG, { playlistId: p.id, about: ' Regarde bien ' });
  assert.equal(pic.status, 201);
  assert.equal(pic.body.video.title, 'Été à la mer');
  assert.equal(pic.body.video.kind, 'image');
  assert.equal(pic.body.video.about, 'Regarde bien');
  const pdf = await send(parent, '/api/files/upload', 'fiche.pdf', PDF, { playlistId: p.id });
  const mp3 = await send(parent, '/api/files/upload', 'dialogue.mp3', MP3, { playlistId: p.id, duration: '61.4' });
  assert.equal(mp3.body.video.duration, 61);
  const lib = await libraryOf(parent);
  assert.deepEqual(lib.playlists.find((x) => x.id === p.id).videoIds, [pic, pdf, mp3].map((r) => r.body.video.id));
  assert.equal(lib.maxFileMb, 1);
  assert.equal((await stored()).length, 3);
  assert.deepEqual(await fs.readdir(path.join(dataDir, 'uploads')), []);

  const url = `${base}/media/files/${pdf.body.video.file.storedName}`;
  const got = await fetch(url, { headers: { cookie: parent } });
  assert.equal(got.headers.get('content-type'), 'application/pdf');
  assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await fetch(url)).status, 401, 'only when logged in');
  const loop = await call(parent, 'POST', `/api/videos/${mp3.body.video.id}/loops`, { a: 1, b: 3 });
  assert.equal(loop.status, 201, 'audio has A-B loops');
});

test('refuses other types, disguised files, files over the limit and a missing playlist, and keeps nothing', async () => {
  const p = await list(parent, 'Refused');
  const n = (await stored()).length;
  const refused = async (name, bytes, status, text, playlistId = p.id) => {
    const r = await send(parent, '/api/files/upload', name, bytes, { playlistId });
    assert.equal(r.status, status, name);
    assert.match(r.body.error, text);
  };
  await refused('page.html', Buffer.from('<script>1</script>'), 415, /not a supported file/);
  await refused('drawing.svg', Buffer.from('<svg/>'), 415, /not a supported file/);
  await refused('IMG_1.HEIC', PNG, 415, /HEIC/);
  await refused('page.png', Buffer.from('<!doctype html><script>1</script>'), 415, /not really a \.png/);
  await refused('empty.mp3', Buffer.alloc(0), 415, /empty/);
  await refused('big.mp3', Buffer.concat([MP3, Buffer.alloc(1024 * 1024)]), 413, /1 MB limit/);
  await refused('ok.png', PNG, 404, /playlist/, 'nope');
  assert.equal((await stored()).length, n);
  assert.ok(!(await libraryOf(parent)).videos.some((v) => v.title === 'ok'));
});

test('Google Drive links: the kind comes from the file name, or from you', async () => {
  const p = await list(parent, 'Drive');
  const add = (body) => call(parent, 'POST', '/api/files/drive', { playlistId: p.id, ...body });
  const pdf = await add({ url: drive('PDFFILE'), kind: 'audio' });
  assert.equal(pdf.status, 201);
  assert.equal(pdf.body.video.kind, 'pdf');
  assert.equal(pdf.body.video.title, 'Fiche 3');
  assert.match((await add({ url: drive('NONAME') })).body.error, /Choose Picture, PDF or Audio/);
  assert.equal((await add({ url: drive('NONAME'), kind: 'image' })).body.video.kind, 'image');
  assert.match((await add({ url: drive('VIDEOFILE') })).body.error, /is a video/);
  assert.match((await add({ url: drive('PRIVATE'), kind: 'pdf' })).body.error, /Anyone with the link/);
  const offline = await add({ url: drive('OFFLINE'), kind: 'audio' });
  assert.equal(offline.status, 201);
  assert.match(offline.body.warning, /added anyway/);
  assert.equal((await add({ url: 'https://example.com/a.pdf' })).status, 400);
});

test('a file goes with the last playlist that has it', async () => {
  const [a, b] = [await list(parent, 'A'), await list(parent, 'B')];
  const { video } = (await send(parent, '/api/files/upload', 'x.png', PNG, { playlistId: a.id })).body;
  await call(parent, 'POST', `/api/playlists/${b.id}/videos`, { videoIds: [video.id] });
  await call(parent, 'DELETE', `/api/playlists/${a.id}/videos/${video.id}`);
  assert.ok((await stored()).includes(video.file.storedName), 'still in B');
  await call(parent, 'DELETE', `/api/playlists/${b.id}`);
  assert.ok(!(await stored()).includes(video.file.storedName));
  assert.ok(!(await libraryOf(parent)).videos.some((v) => v.id === video.id));
  // Videos stay in the library, as before.
  const yt = (await call(parent, 'POST', '/api/videos/drive', { url: drive('VIDEOFILE') })).body.video;
  await call(parent, 'POST', `/api/playlists/${a.id}/videos`, { videoIds: [yt.id] });
  await call(parent, 'PATCH', `/api/playlists/${a.id}`, { videoIds: [] });
  assert.ok((await libraryOf(parent)).videos.some((v) => v.id === yt.id));
});

test('children see shared files, add Drive links but no uploads; files never count', async () => {
  const p = await list(parent, 'For the kids');
  const { video } = (await send(parent, '/api/files/upload', 'song.mp3', MP3, { playlistId: p.id, about: 'Sing along' })).body;
  await call(parent, 'PATCH', `/api/playlists/${p.id}`, { shared: true });
  const seen = (await libraryOf(maya)).shared.find((s) => s.playlist.id === p.id);
  assert.equal(seen.videos[0].about, 'Sing along');
  assert.equal((await fetch(`${base}/media/files/${video.file.storedName}`, { headers: { cookie: maya } })).status, 200);

  const own = await list(maya, 'Mine');
  assert.equal((await send(maya, '/api/files/upload', 'x.png', PNG, { playlistId: own.id })).status, 403);
  assert.equal((await send(maya, `/api/files/${video.id}/replace`, 'x.mp3', MP3)).status, 403);
  assert.equal((await call(maya, 'POST', '/api/files/drive', { url: drive('PDFFILE'), playlistId: own.id })).status, 201);

  // Time on it is not recorded, and it is not a task.
  await call(maya, 'POST', '/api/progress', { videoId: video.id, title: 'song', day: DAY, duration: 60, segments: [[0, 60]], seconds: 60, loops: 0 });
  const activity = JSON.parse(await fs.readFile(path.join(dataDir, 'activity', `${mayaId}.json`), 'utf8').catch(() => '{"days":{}}'));
  assert.equal(activity.days[DAY]?.seconds || 0, 0);
  const only = await call(parent, 'POST', '/api/admin/assignments', { userId: mayaId, kind: 'playlist', targetId: p.id, schedule: 'daily' });
  assert.equal(only.status, 400);
  const clip = (await call(parent, 'POST', '/api/videos/drive', { url: drive('VIDEOFILE'), title: 'Clip' })).body.video;
  await call(parent, 'POST', `/api/playlists/${p.id}/videos`, { videoIds: [clip.id] });
  await call(parent, 'POST', '/api/admin/assignments', { userId: mayaId, kind: 'playlist', targetId: p.id, schedule: 'daily' });
  const tasks = (await call(maya, 'GET', `/api/home?day=${DAY}`)).body;
  assert.deepEqual(tasks.assignments[0].items.map((i) => i.title), ['Clip']);

  // A loop on it gives the child a copy of their own; deleting the original takes that along.
  assert.equal((await call(maya, 'POST', `/api/videos/${video.id}/loops`, { a: 1, b: 2 })).status, 201);
  await call(parent, 'DELETE', `/api/playlists/${p.id}/videos/${video.id}`);
  assert.ok(!(await stored()).includes(video.file.storedName));
  assert.ok(!(await libraryOf(maya)).videos.some((v) => v.id === video.id));
});

test('files in a fun-time playlist stay open and cost no minutes', async () => {
  const p = await list(parent, 'Fun');
  await call(parent, 'PATCH', `/api/playlists/${p.id}`, { shared: true });
  const { video } = (await send(parent, '/api/files/upload', 'fun.mp3', MP3, { playlistId: p.id })).body;
  const clip = (await call(parent, 'POST', '/api/videos/drive', { url: drive('FUNCLIP'), title: 'Fun clip' })).body.video;
  await call(parent, 'POST', `/api/playlists/${p.id}/videos`, { videoIds: [clip.id] });
  assert.equal((await call(parent, 'PUT', `/api/admin/fun/${mayaId}`, { playlistIds: [p.id] })).status, 200);
  const { videos } = (await libraryOf(maya)).shared.find((s) => s.playlist.id === p.id);
  assert.equal(videos.find((v) => v.id === clip.id).locked, true);
  assert.equal(videos.find((v) => v.id === video.id).locked, undefined);
});

test('the export lists files with their paths; a missing file can be put back', async () => {
  const p = await list(parent, 'Backup');
  const { video } = (await send(parent, '/api/files/upload', 'plan.pdf', PDF, { playlistId: p.id, about: 'Page 2' })).body;
  await call(parent, 'POST', `/api/videos/${video.id}/notes`, { text: 'mot' });
  const { body: data } = await call(parent, 'GET', '/api/export');
  const entry = data.videos.find((v) => v.id === video.id);
  assert.equal(entry.file.path, `files/${video.file.storedName}`);
  assert.equal(entry.file.originalName, 'plan.pdf');
  assert.ok(!JSON.stringify(data).includes('%PDF'));

  await fs.unlink(path.join(filesDir, video.file.storedName));
  const back = await call(parent, 'POST', '/api/import?mode=replace', data);
  assert.equal(back.status, 200);
  assert.equal(back.body.skipped, 0);
  assert.equal(back.body.missingFiles, 1);
  const restored = (await libraryOf(parent)).videos.find((v) => v.id === video.id);
  assert.equal(restored.kind, 'pdf');
  assert.equal(restored.about, 'Page 2');
  assert.equal((await fetch(`${base}/media/files/${video.file.storedName}`, { headers: { cookie: parent } })).status, 404);

  assert.equal((await send(parent, `/api/files/${video.id}/replace`, 'x.png', PNG)).status, 415);
  const again = await send(parent, `/api/files/${video.id}/replace`, 'plan.pdf', PDF);
  assert.equal(again.status, 200);
  assert.equal(again.body.video.about, 'Page 2');
  assert.equal(again.body.video.notes.length, 1);
  assert.ok((await stored()).includes(again.body.video.file.storedName));

  // A made-up entry can't point a picture at another kind of file.
  const bad = { app: 'owntube', format: 3, videos: [{ ...entry, id: 'bad1', kind: 'image' }], playlists: [] };
  assert.equal((await call(parent, 'POST', '/api/import', bad)).body.skipped, 1);
});

test('the PDF viewer is served by Owntube', async () => {
  for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
    const r = await fetch(`${base}/vendor/pdf/${f}`);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /javascript/);
  }
});
