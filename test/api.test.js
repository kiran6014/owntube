import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { loginAsAdmin } from './helpers.js';

let server;
let base;
let dataDir;

const res = (status, body = '', headers = {}) => ({
  status,
  ok: status >= 200 && status < 300,
  headers: { get: (k) => headers[k.toLowerCase()] ?? null },
  json: async () => JSON.parse(body),
  text: async () => body,
});

// Fake network: one embeddable video, one with embedding disabled, one public and one private Drive file.
async function fakeFetch(url) {
  if (url.includes('oembed')) {
    if (url.includes('playlist')) return res(200, '{"title":"Français facile"}');
    if (url.includes('NoEmbed0000')) return res(401);
    if (url.includes('Private0000') || url.includes('Unsure00000')) return res(403);
    return res(200, '{"title":"Leçon de français","author_name":"Prof"}');
  }
  if (url.includes('/embed/NoEmbed0000')) return res(200, '{\\"previewPlayabilityStatus\\":{\\"status\\":\\"UNPLAYABLE\\",\\"content\\":\\"Playback on other websites has been disabled by the video owner\\"}}');
  if (url.includes('/embed/Private0000')) return res(200, '{\\"previewPlayabilityStatus\\":{\\"status\\":\\"LOGIN_REQUIRED\\",\\"reason\\":\\"This video is private\\"}}');
  if (url.includes('/embed/')) return res(429);
  if (url.includes('drive.google.com/file/d/PRIVATE')) return res(302, '', { location: 'https://accounts.google.com/ServiceLogin' });
  if (url.includes('drive.google.com/file/d/')) return res(200, '<title>Dialogue.mp4 - Google Drive</title>');
  throw new Error(`unexpected fetch ${url}`);
}

const call = async (method, url, body) => {
  const r = await fetch(base + url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
};

before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-test-'));
  const { app } = await createApp({ dataDir, fetcher: fakeFetch, maxUploadMb: 1 });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
  await loginAsAdmin(base);
});

after(async () => {
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
});

test('adds YouTube videos and reports embedding problems', async () => {
  const ok = await call('POST', '/api/videos/youtube', { url: 'https://youtu.be/dQw4w9WgXcQ', language: 'French' });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.video.title, 'Leçon de français');
  assert.equal(ok.body.video.source, 'youtube');
  const bad = await call('POST', '/api/videos/youtube', { url: 'https://youtu.be/NoEmbed0000' });
  assert.equal(bad.status, 422);
  assert.match(bad.body.error, /embedding/);
  const priv = await call('POST', '/api/videos/youtube', { url: 'https://youtu.be/Private0000' });
  assert.equal(priv.status, 422);
  assert.match(priv.body.error, /set to Private/);
  const unsure = await call('POST', '/api/videos/youtube', { url: 'https://youtu.be/Unsure00000' });
  assert.equal(unsure.status, 201, 'an unclear answer does not block the video');
  assert.match(unsure.body.warning, /Unlisted/);
  await call('DELETE', `/api/videos/${unsure.body.video.id}`);
  const notYt = await call('POST', '/api/videos/youtube', { url: 'https://example.com' });
  assert.equal(notYt.status, 400);
});

test('adds public Drive files and refuses private ones', async () => {
  const ok = await call('POST', '/api/videos/drive', { url: 'https://drive.google.com/file/d/PUBLIC1234567890abcdefgh/view?usp=sharing' });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.video.title, 'Dialogue.mp4');
  const priv = await call('POST', '/api/videos/drive', { url: 'https://drive.google.com/file/d/PRIVATE1234567890abcdefg/view' });
  assert.equal(priv.status, 422);
  assert.match(priv.body.error, /Anyone with the link/);
  const folder = await call('POST', '/api/videos/drive', { url: 'https://drive.google.com/drive/folders/PUBLIC1234567890abcdefgh' });
  assert.equal(folder.status, 400);
});

test('uploads video files, validates type and size, serves with range support', async () => {
  const form = new FormData();
  form.append('title', 'Mon clip');
  form.append('video', new Blob([Buffer.alloc(2048, 1)], { type: 'video/mp4' }), 'clip.mp4');
  const r = await fetch(`${base}/api/videos/upload`, { method: 'POST', body: form });
  assert.equal(r.status, 201);
  const { video } = await r.json();
  assert.equal(video.source, 'upload');
  assert.equal(video.file.size, 2048);
  const files = await fs.readdir(path.join(dataDir, 'uploads'));
  assert.ok(files.includes(video.file.storedName));

  const ranged = await fetch(`${base}/media/uploads/${video.file.storedName}`, { headers: { Range: 'bytes=0-99' } });
  assert.equal(ranged.status, 206);

  const badType = new FormData();
  badType.append('video', new Blob(['hello'], { type: 'text/plain' }), 'notes.txt');
  const r2 = await fetch(`${base}/api/videos/upload`, { method: 'POST', body: badType });
  assert.equal(r2.status, 415);

  const big = new FormData();
  big.append('video', new Blob([Buffer.alloc(1024 * 1024 + 10)], { type: 'video/mp4' }), 'big.mp4');
  const r3 = await fetch(`${base}/api/videos/upload`, { method: 'POST', body: big });
  assert.equal(r3.status, 413);
  const after = await fs.readdir(path.join(dataDir, 'uploads'));
  assert.equal(after.length, 1, 'rejected uploads are cleaned up');

  // subtitles
  const sub = new FormData();
  sub.append('subtitle', new Blob(['1\n00:00:01,000 --> 00:00:02,000\nBonjour\n']), 'fr.srt');
  const r4 = await fetch(`${base}/api/videos/${video.id}/subtitles`, { method: 'POST', body: sub });
  assert.equal(r4.status, 201);
  const { subtitle } = await r4.json();
  const vtt = await fetch(`${base}/media/subtitles/${subtitle.storedName}`);
  assert.match(await vtt.text(), /^WEBVTT/);

  // delete removes the file
  await call('DELETE', `/api/videos/${video.id}`);
  assert.deepEqual(await fs.readdir(path.join(dataDir, 'uploads')), []);
  assert.deepEqual(await fs.readdir(path.join(dataDir, 'subtitles')), []);
});

test('playlists: create, add, reorder, remove; data persists in library.json', async () => {
  const lib = (await call('GET', '/api/library')).body;
  const ids = lib.videos.map((v) => v.id);
  assert.ok(ids.length >= 2);
  const { playlist } = (await call('POST', '/api/playlists', { name: 'Écoute' })).body;
  await call('POST', `/api/playlists/${playlist.id}/videos`, { videoIds: ids });
  const reordered = await call('PATCH', `/api/playlists/${playlist.id}`, { videoIds: [...ids].reverse() });
  assert.deepEqual(reordered.body.playlist.videoIds, [...ids].reverse());
  const badOrder = await call('PATCH', `/api/playlists/${playlist.id}`, { videoIds: ['nope'] });
  assert.equal(badOrder.status, 400);

  const note = await call('POST', `/api/videos/${ids[0]}/notes`, { text: 'il fait beau', time: 12.34 });
  assert.equal(note.status, 201);
  assert.equal(note.body.note.time, 12.3);

  const saved = JSON.parse(await fs.readFile(path.join(dataDir, 'library.json'), 'utf8'));
  assert.deepEqual(saved.playlists[0].videoIds, [...ids].reverse());
  assert.equal(saved.videos.find((v) => v.id === ids[0]).notes[0].text, 'il fait beau');

  // A fresh server on the same folder sees the same data.
  const { store } = await createApp({ dataDir, fetcher: fakeFetch });
  assert.equal(store.data.playlists[0].name, 'Écoute');
});

test('imports a YouTube playlist with skipped videos and re-syncs', async () => {
  const info = await call('POST', '/api/youtube/playlist-url', { url: 'https://www.youtube.com/playlist?list=PLfrench12345' });
  assert.deepEqual(info.body, { listId: 'PLfrench12345', title: 'Français facile' });
  const look = await call('POST', '/api/youtube/lookup', { ids: ['aaaaaaaaaaa', 'NoEmbed0000', 'bad'] });
  assert.equal(look.body.videos.length, 2);
  assert.ok(look.body.videos[1].error);

  const imp = await call('POST', '/api/playlists/import-youtube', {
    listId: 'PLfrench12345',
    name: 'Français facile',
    language: 'French',
    include: [{ youtubeId: 'aaaaaaaaaaa', title: 'A' }, { youtubeId: 'dQw4w9WgXcQ', title: 'existing' }],
    skip: ['ccccccccccc'],
  });
  assert.equal(imp.body.added, 2);
  assert.equal(imp.body.created, 1, 'reuses a video already in the library');
  assert.deepEqual(imp.body.playlist.skipped, ['ccccccccccc']);

  // removing a video from a linked playlist remembers it as skipped
  const p = imp.body.playlist;
  await call('DELETE', `/api/playlists/${p.id}/videos/${p.videoIds[0]}`);
  const lib = (await call('GET', '/api/library')).body;
  const after = lib.playlists.find((x) => x.id === p.id);
  assert.deepEqual(after.skipped.sort(), ['aaaaaaaaaaa', 'ccccccccccc']);

  // re-sync can restore a skipped video
  const sync = await call('POST', '/api/playlists/import-youtube', { listId: 'PLfrench12345', playlistId: p.id, include: [{ youtubeId: 'ccccccccccc' }], skip: [] });
  assert.deepEqual(sync.body.playlist.skipped, ['aaaaaaaaaaa']);
});

test('playlists can be dragged into a new order and the order persists', async () => {
  const mk = async (name) => (await (await fetch(`${base}/api/playlists`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) })).json()).playlist.id;
  const [a, b, c] = [await mk('Order A'), await mk('Order B'), await mk('Order C')];
  const put = (ids) => fetch(`${base}/api/playlists/order`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) });
  const r = await put([c, a, 'unknown-id']);
  assert.equal(r.status, 200);
  const names = async () => (await (await fetch(`${base}/api/library`)).json()).playlists.map((p) => p.id).filter((id) => [a, b, c].includes(id));
  assert.deepEqual(await names(), [c, a, b]); // B was not mentioned: it stays after the listed ones
  assert.equal((await put('nope')).status, 400);
  const disk = JSON.parse(await fs.readFile(path.join(dataDir, 'library.json'), 'utf8'));
  assert.deepEqual(disk.playlists.map((p) => p.id).filter((id) => [a, b, c].includes(id)), [c, a, b]);
});
