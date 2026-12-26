import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseYouTubeUrl, parseDriveUrl, parseYouTubePlaylistUrl, checkYouTube, checkDrive } from '../lib/sources.js';
import { toWebVtt } from '../lib/subtitles.js';

test('parses YouTube video links', () => {
  const id = 'dQw4w9WgXcQ';
  for (const url of [
    `https://www.youtube.com/watch?v=${id}`,
    `https://youtube.com/watch?v=${id}&list=PL1234567890`,
    `https://m.youtube.com/watch?v=${id}`,
    `https://youtu.be/${id}`,
    `youtu.be/${id}?si=abc`,
    `https://www.youtube.com/shorts/${id}`,
    `https://www.youtube.com/embed/${id}`,
    `https://www.youtube.com/live/${id}`,
    `https://www.youtube-nocookie.com/embed/${id}`,
  ]) {
    assert.equal(parseYouTubeUrl(url)?.id, id, url);
  }
  assert.equal(parseYouTubeUrl(`https://youtu.be/${id}?t=1m30s`).start, 90);
  assert.equal(parseYouTubeUrl(`https://youtu.be/${id}?t=42`).start, 42);
});

test('rejects non-video YouTube and other links', () => {
  for (const url of ['https://www.youtube.com/@channel', 'https://www.youtube.com/watch?v=short', 'https://vimeo.com/123', 'not a url', '', null]) {
    assert.equal(parseYouTubeUrl(url), null, String(url));
  }
});

test('parses YouTube playlist links', () => {
  assert.deepEqual(parseYouTubePlaylistUrl('https://www.youtube.com/playlist?list=PLabcdefghij123'), { listId: 'PLabcdefghij123' });
  assert.deepEqual(parseYouTubePlaylistUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabcdefghij123'), { listId: 'PLabcdefghij123' });
  assert.ok(parseYouTubePlaylistUrl('https://www.youtube.com/playlist?list=WL').error);
  assert.ok(parseYouTubePlaylistUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=RDdQw4w9WgXcQ').error);
  assert.equal(parseYouTubePlaylistUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), null);
});

test('parses Google Drive file links and explains bad ones', () => {
  const id = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345';
  for (const url of [
    `https://drive.google.com/file/d/${id}/view?usp=sharing`,
    `https://drive.google.com/file/d/${id}/preview`,
    `https://drive.google.com/file/u/0/d/${id}/view`,
    `https://drive.google.com/open?id=${id}`,
    `https://drive.google.com/uc?id=${id}&export=download`,
  ]) {
    assert.equal(parseDriveUrl(url)?.id, id, url);
  }
  assert.match(parseDriveUrl(`https://drive.google.com/drive/folders/${id}`).error, /folder/);
  assert.match(parseDriveUrl('https://docs.google.com/document/d/abc/edit').error, /Docs/);
  assert.equal(parseDriveUrl('https://example.com/file/d/x'), null);
});

const fakeResponse = (status, body = '', headers = {}) => ({
  status,
  ok: status >= 200 && status < 300,
  headers: { get: (k) => headers[k.toLowerCase()] ?? null },
  json: async () => JSON.parse(body),
  text: async () => body,
});

test('checkYouTube maps oEmbed answers to friendly results', async () => {
  assert.deepEqual(await checkYouTube('dQw4w9WgXcQ', async () => fakeResponse(200, '{"title":"Bonjour","author_name":"Prof"}')), { ok: true, title: 'Bonjour', author: 'Prof' });
  assert.match((await checkYouTube('dQw4w9WgXcQ', async () => fakeResponse(404))).error, /not found/);
  assert.equal((await checkYouTube('dQw4w9WgXcQ', async () => { throw new Error('offline'); })).ok, null);
});

// Trimmed from real youtube.com/embed/… pages (December 2026): JSON inside a JSON string.
const embedPage = (status) => `<script>ytcfg.set({"PLAYER_VARS":{"embedded_player_response":${JSON.stringify(JSON.stringify({ previewPlayabilityStatus: status }))}}});</script>`;
const interstitial = (title, description) => ({ playerInterstitialRenderer: { content: { interstitialViewModel: { title: { content: title }, description: { content: description } } } } });
const EMBED = {
  ok: embedPage({ status: 'OK', playableInEmbed: true, contextParams: 'Q0FFU0FnZ0I=' }),
  private: embedPage({ status: 'LOGIN_REQUIRED', reason: 'This video is private', messages: ['This is a private video. Please sign in to verify that you may see it.'], errorScreen: interstitial('This video is private', 'If the owner of this video has granted you access, please sign in.') }),
  noEmbed: embedPage({ status: 'UNPLAYABLE', reason: 'Video unavailable', errorScreen: interstitial('Video unavailable', 'Playback on other websites has been disabled by the video owner') }),
  bot: embedPage({ status: 'LOGIN_REQUIRED', reason: 'Sign in to confirm you’re not a bot' }),
};

test('checkYouTube tells private from embedding turned off, and never blocks on a guess', async () => {
  const check = (oembed, embed) =>
    checkYouTube('dQw4w9WgXcQ', async (url, options) => {
      if (url.includes('oembed')) return fakeResponse(oembed);
      const referer = options?.headers?.Referer;
      assert.ok(referer && !referer.includes('youtube.com'), 'YouTube answers "error 152" to every video otherwise');
      if (!embed) throw new Error('offline');
      return fakeResponse(200, embed);
    });
  const priv = await check(403, EMBED.private);
  assert.equal(priv.ok, false);
  assert.match(priv.error, /set to Private/);
  assert.match(priv.error, /Unlisted/);
  assert.doesNotMatch(priv.error, /embedding/);
  const off = await check(401, EMBED.noEmbed);
  assert.equal(off.ok, false);
  assert.match(off.error, /turned off embedding/);
  // The player page has the last word.
  assert.match((await check(401, EMBED.private)).error, /set to Private/);
  assert.match((await check(403, EMBED.ok)).warning, /title/);
  for (const status of [401, 403]) {
    for (const page of [EMBED.ok, EMBED.bot, '<html></html>', null]) {
      const r = await check(status, page);
      assert.equal(r.ok, null);
      assert.match(r.warning, /was added/);
    }
  }
});

test('checkDrive detects private files', async () => {
  const priv = await checkDrive('x'.repeat(25), async () => fakeResponse(302, '', { location: 'https://accounts.google.com/ServiceLogin?continue=...' }));
  assert.equal(priv.ok, false);
  assert.match(priv.error, /Anyone with the link/);
  const pub = await checkDrive('x'.repeat(25), async () => fakeResponse(200, '<meta property="og:title" content="Leçon 1.mp4"><title>Leçon 1.mp4 - Google Drive</title>'));
  assert.deepEqual(pub, { ok: true, title: 'Leçon 1.mp4' });
  assert.equal((await checkDrive('x'.repeat(25), async () => fakeResponse(404))).ok, false);
});

test('converts SRT to WebVTT', () => {
  const vtt = toWebVtt('﻿1\r\n00:00:01,000 --> 00:00:02,500\r\nBonjour\r\n\r\n2\r\n0:00:03,5 --> 0:00:04,000\r\nÇa va ?\r\n');
  assert.match(vtt, /^WEBVTT\n/);
  assert.match(vtt, /00:00:01\.000 --> 00:00:02\.500/);
  assert.match(vtt, /00:00:03\.500 --> 00:00:04\.000/);
  assert.throws(() => toWebVtt('hello'), /subtitle/);
  assert.equal(toWebVtt('WEBVTT\n\n00:01.000 --> 00:02.000\nSalut'), 'WEBVTT\n\n00:01.000 --> 00:02.000\nSalut\n');
});
