import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { loginAsAdmin } from './helpers.js';
import { parseStamp, parseSubtitles, parseTranscript, sentenceLoops, lineLoops } from '../lib/transcript.js';

const SRT = `1
00:00:01,000 --> 00:00:02,000
Bonjour

2
00:00:02,000 --> 00:00:04,500
à tous.

3
00:00:05,000 --> 00:00:09,000
Aujourd'hui, nous allons
parler du <i>marché</i>.

4
00:00:09,500 --> 00:00:10,000
Oui !
`;

// How YouTube's "Show transcript" panel copies: time on one line, text on the next.
const YT = `0:01
Bonjour à tous.
0:04
Aujourd'hui on parle
0:06
du marché.
1:02:03
Fin.`;

test('reads times', () => {
  assert.equal(parseStamp('00:00:01,500'), 1.5);
  assert.equal(parseStamp('1:02:03'), 3723);
  assert.equal(parseStamp('0:05'), 5);
  assert.equal(parseStamp('hello'), null);
});

test('SRT/VTT: one loop per sentence, short lines merged', () => {
  const cues = parseSubtitles(SRT);
  assert.equal(cues.length, 4);
  assert.equal(cues[2].text, "Aujourd'hui, nous allons parler du marché.");
  const loops = sentenceLoops(cues);
  assert.deepEqual(loops.map((l) => [l.a, l.b]), [[1, 4.5], [5, 10]]); // "Oui !" is too short: joins the sentence before
  assert.equal(loops[0].label, 'Bonjour à tous.');
  const vtt = parseSubtitles('WEBVTT\n\n00:01.000 --> 00:03.000\nSalut.\n\n00:03.000 --> 00:05.000\nSalut.\n');
  assert.equal(vtt.length, 1, 'rolling caption repeats are dropped');
});

test('pasted transcript: times on their own line or at the start of a line', () => {
  const cues = parseTranscript(YT, 4000);
  assert.deepEqual(cues.map((c) => c.a), [1, 4, 6, 3723]);
  assert.equal(cues[0].b, 4);
  const loops = sentenceLoops(cues);
  assert.deepEqual(loops.map((l) => l.label), ['Bonjour à tous.', "Aujourd'hui on parle du marché.", 'Fin.']);
  const inline = parseTranscript('[00:10] Un.\n(0:12) Deux trois quatre.\n0:15 - Cinq.');
  assert.deepEqual(inline.map((c) => [c.a, c.text]), [[10, 'Un.'], [12, 'Deux trois quatre.'], [15, 'Cinq.']]);
});

let server;
let base;
let dataDir;
before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-tr-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: { log() {} } });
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
const call = async (method, url, body) => {
  const r = await fetch(base + url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
};

test('auto loops on a video: added, kept apart from your own, replaced on request', async () => {
  const v = (await call('POST', '/api/videos/youtube', { url: 'https://youtu.be/aaaaaaaaaaa' })).body.video;
  await call('POST', `/api/videos/${v.id}/loops`, { a: 30, b: 32, label: 'mine' });
  const none = await call('POST', `/api/videos/${v.id}/loops/auto`, { text: 'no times here' });
  assert.equal(none.status, 422);
  const r = await call('POST', `/api/videos/${v.id}/loops/auto`, { text: SRT, mode: 'sentences' });
  assert.equal(r.status, 201);
  assert.equal(r.body.added, 2);
  assert.equal(r.body.loops.length, 3);
  assert.ok(r.body.loops.filter((l) => l.auto).length === 2);
  const again = await call('POST', `/api/videos/${v.id}/loops/auto`, { text: SRT, mode: 'sentences' });
  assert.equal(again.body.added, 0, 'no duplicates');
  const replaced = await call('POST', `/api/videos/${v.id}/loops/auto`, { text: YT, duration: 4000, replace: true, mode: 'sentences' });
  assert.equal(replaced.body.added, 3);
  assert.deepEqual(replaced.body.loops.map((l) => l.label), ['Bonjour à tous.', "Aujourd'hui on parle du marché.", 'mine', 'Fin.']);
  // Kept through export/import.
  const exp = (await call('GET', '/api/export')).body;
  assert.equal(exp.videos[0].loops.filter((l) => l.auto).length, 3);
});

// The user's example: lines of 8 to 14 seconds, sentences running over several lines.
const DENTIST = `1
00:04:20,000 --> 00:04:29,000
Définitivement, j'ai peur du dentiste. Je n'ai pas bien dormi la nuit

2
00:04:29,000 --> 00:04:41,000
dernière parce que ma dent me fait

3
00:04:41,000 --> 00:04:55,000
mal. Ça fait très mal. Je sais que je dois aller chez le

4
00:04:55,000 --> 00:05:03,000
dentiste, mais j'ai très peur de lui.

5
00:05:03,000 --> 00:05:16,000
Je me lève le matin et essaie de prendre le petit

6
00:05:16,000 --> 00:05:27,000
déjeuner, mais c'est difficile de mâcher. Ma dent me fait encore plus mal
`;

test('one loop per subtitle line keeps every line apart; joining makes sentences', async () => {
  const cues = parseSubtitles(DENTIST);
  assert.deepEqual(lineLoops(cues).map((l) => [l.a, l.b]), [[260, 269], [269, 281], [281, 295], [295, 303], [303, 316], [316, 327]]);
  assert.ok(sentenceLoops(cues).length < 6, 'joining merges lines without a full stop');
  const v = (await call('POST', '/api/videos/youtube', { url: 'https://youtu.be/bbbbbbbbbbb' })).body.video;
  const byLine = await call('POST', `/api/videos/${v.id}/loops/auto`, { text: DENTIST });
  assert.equal(byLine.body.mode, 'lines', 'one loop per line unless asked to join');
  assert.equal(byLine.body.added, 6);
  assert.equal(byLine.body.loops[1].label, 'dernière parce que ma dent me fait');
  const joined = await call('POST', `/api/videos/${v.id}/loops/auto`, { text: DENTIST, mode: 'sentences', replace: true });
  assert.equal(joined.body.mode, 'sentences');
  assert.ok(joined.body.added < 6);
});
