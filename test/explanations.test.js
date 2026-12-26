import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { login } from './helpers.js';

let server;
let base;
let dataDir;
let ctx;
let admin;
let kid;
let token;
let video;

const call = async (cookie, method, url, body, headers = {}) => {
  const r = await fetch(base + url, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const ext = (what, body = {}, t = token) => call(null, 'POST', `/ext/explain/${what}`, { client: 'chrome-1', version: '1.5.0', allowed: true, ...body }, { Authorization: `Bearer ${t}` });
const state = async () => (await call(admin, 'GET', '/api/admin/explain')).body;
const texts = async (v = video) => (await call(admin, 'GET', `/api/admin/explain/videos/${v.id}`)).body.texts;
const addVideo = async (id, lines) => {
  const v = (await call(admin, 'POST', '/api/videos/youtube', { url: `https://www.youtube.com/watch?v=${id}`, title: id })).body.video;
  v.loops = [];
  for (const [i, fr] of lines.entries()) v.loops.push((await call(admin, 'POST', `/api/videos/${v.id}/loops`, { a: i * 5, b: i * 5 + 3, ...(fr ? { fr, en: `English ${i}` } : {}) })).body.loop);
  return v;
};

before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-expl-'));
  ctx = await createApp({ dataDir, verifyLinks: false, accessPin: '2468', log: { log() {} } });
  await new Promise((res) => { server = ctx.app.listen(0, '127.0.0.1', res); });
  base = `http://127.0.0.1:${server.address().port}`;
  admin = await login(base);
  await call(admin, 'POST', '/api/admin/users', { name: 'Maya', email: 'maya@example.com', password: 'maya-pass-1' });
  kid = await login(base, { email: 'maya@example.com', password: 'maya-pass-1' });
  token = (await call(admin, 'POST', '/api/admin/explain/token', {})).body.token;
  video = await addVideo('aaaaaaaaaaa', ['Il fait beau.', 'Je prends mon sac.', '', 'Il fait beau !', 'Il fait  beau.']);
});
after(async () => {
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
});

test('save, edit and delete an explanation; only the parent', async () => {
  const url = `/api/admin/explain/videos/${video.id}`;
  const loop = `${url}/loops/${video.loops[1].id}`;
  assert.equal((await call(admin, 'PUT', loop, { text: '  ' })).status, 400);
  assert.equal((await call(admin, 'PUT', loop, { text: 'I take my bag.\r\n\r\n\r\nJe = I' })).status, 200);
  assert.deepEqual((await texts())[video.loops[1].id].text, 'I take my bag.\n\nJe = I');
  assert.equal((await call(kid, 'GET', url)).status, 403);
  assert.equal((await call(kid, 'PUT', loop, { text: 'x' })).status, 403);
  assert.ok(!JSON.stringify((await call(kid, 'GET', '/api/library')).body).includes('I take my bag'));
  // The French was corrected afterwards: the text is kept, but marked.
  await call(admin, 'PATCH', `/api/videos/${video.id}/loops/${video.loops[1].id}`, { fr: 'Je prends mon livre.' });
  assert.equal((await texts())[video.loops[1].id].changed, true);
  await call(admin, 'PATCH', `/api/videos/${video.id}/loops/${video.loops[1].id}`, { fr: 'Je prends mon sac.' });
  assert.equal((await texts())[video.loops[1].id].changed, false);
  await call(admin, 'DELETE', loop);
  assert.deepEqual(await texts(), {});
});

test('the extension needs the parent\'s token, not a child\'s', async () => {
  assert.equal((await ext('hello', {}, 'otp_wrong')).status, 401);
  const users = (await call(admin, 'GET', '/api/admin/family')).body;
  const child = (users.children || users.users).find((u) => (u.user || u).name === 'Maya');
  const childToken = (await call(admin, 'POST', `/api/admin/extension/${(child.user || child).id}/token`, {})).body.token;
  assert.equal((await ext('next', {}, childToken)).status, 401);
  // The other way round: the parent's token in the child's box says where it belongs.
  const wrong = await call(null, 'POST', '/ext/report', { entries: [] }, { Authorization: `Bearer ${token}` });
  assert.equal(wrong.status, 401);
  assert.match(wrong.body.error, /for your own computer/);
  assert.equal((await ext('hello')).status, 200);
  assert.equal((await state()).extension.online, true);
  assert.ok(!(await fs.readFile(path.join(dataDir, 'explain-run.json'), 'utf8')).includes(token));
});

test('💡 one line: saved on its loop, in any library', async () => {
  assert.equal((await ext('save', { videoId: video.id, loopId: 'nope', text: 'x' })).status, 404);
  assert.equal((await ext('save', { videoId: video.id, loopId: video.loops[1].id, text: 'One line.' })).status, 200);
  assert.equal((await texts())[video.loops[1].id].by, 'google');
});

test('a run: one line at a time, each French line once, goes on after an interruption', async () => {
  const start = await call(admin, 'POST', '/api/admin/explain/run', { videoIds: [video.id] });
  assert.equal(start.body.added, 2, 'no text, already saved and the same line again are left out');
  assert.equal((await ext('next', { allowed: false })).body.item, null);
  assert.equal((await state()).extension.online, false, 'google.com is not allowed yet');
  const one = (await ext('next')).body.item;
  assert.match(new URL(one.url).searchParams.get('q'), /^Act as my French tutor[^]*French: Il fait beau\.\nEnglish: English 0$/);
  assert.deepEqual(one.pauseSeconds, [1, 10]);
  assert.equal((await ext('next', { client: 'chrome-2' })).body.item, null, 'a second Chrome waits');
  // Chrome was closed before the answer came: the same line again.
  assert.equal((await ext('next')).body.item.id, one.id);
  assert.equal((await ext('result', { id: one.id, text: 'Nice weather.' })).body.more, true);
  const saved = await texts();
  assert.equal(saved[video.loops[0].id].text, 'Nice weather.');
  assert.equal(saved[video.loops[4].id].text, 'Nice weather.', 'the same line elsewhere in the video');
  const two = (await ext('next')).body.item;
  assert.equal((await ext('result', { id: two.id, error: 'No answer.' })).body.more, false);
  let { run } = await state();
  assert.deepEqual([run.state, run.done, run.failed, run.failures[0].fr], ['finished', 1, 1, 'Il fait beau !']);
  await call(admin, 'POST', '/api/admin/explain/run/resume', { retry: true });
  const again = (await ext('next')).body.item;
  assert.equal(again.id, two.id);
  await ext('result', { id: again.id, text: 'Nice!' });
  ({ run } = await state());
  assert.deepEqual([run.state, run.done, run.failed], ['finished', 2, 0]);
  assert.equal((await call(admin, 'POST', '/api/admin/explain/run', { videoIds: [video.id] })).status, 400, 'nothing left');
});

test('a run stops at a Google check, at five failures in a row, and when you stop it', async () => {
  const v = await addVideo('bbbbbbbbbbb', ['Un.', 'Deux.', 'Trois.', 'Quatre.', 'Cinq.', 'Six.', 'Sept.']);
  await call(admin, 'POST', '/api/admin/explain/run', { videoIds: [v.id] });
  let item = (await ext('next')).body.item;
  assert.equal((await ext('result', { id: item.id, blocked: 'Google asked you to sign in.' })).body.more, false);
  let { run } = await state();
  assert.deepEqual([run.state, run.reason, run.left, run.failed], ['blocked', 'Google asked you to sign in.', 7, 0]);
  assert.equal((await ext('next')).body.item, null, 'it does not go on by itself');
  await call(admin, 'POST', '/api/admin/explain/run/resume', {});
  for (let i = 0; i < 5; i += 1) {
    item = (await ext('next')).body.item;
    assert.equal((await ext('result', { id: item.id, error: 'No answer.' })).body.more, i < 4);
  }
  ({ run } = await state());
  assert.deepEqual([run.state, run.failed, run.left], ['stopped', 5, 2]);
  await call(admin, 'POST', '/api/admin/explain/run/resume', {});
  item = (await ext('next')).body.item;
  await call(admin, 'POST', '/api/admin/explain/run/stop', {});
  // The answer that was on its way is not thrown away.
  assert.equal((await ext('result', { id: item.id, text: 'Six.' })).body.more, false);
  assert.equal((await texts(v))[v.loops[5].id].text, 'Six.');
  assert.equal((await state()).run.left, 1);

  // Loops made again have new ids but keep their explanation; deleting the video removes it.
  await call(admin, 'DELETE', `/api/videos/${v.id}/loops/${v.loops[5].id}`);
  const { loop } = (await call(admin, 'POST', `/api/videos/${v.id}/loops`, { a: 60, b: 63, fr: 'Six.' })).body;
  assert.equal((await texts(v))[loop.id].text, 'Six.');
  await call(admin, 'DELETE', `/api/videos/${v.id}`);
  assert.ok(!(await fs.readFile(path.join(dataDir, 'explanations.json'), 'utf8')).includes(v.id));
});

test('what is saved and what is left survive a restart', async () => {
  const again = await createApp({ dataDir, verifyLinks: false, log: { log() {} } });
  assert.ok(again.explanations.isToken(token));
  assert.equal(again.explanations.run().left, 1);
  assert.equal(again.explanations.forVideo(video)[video.loops[0].id].text, 'Nice weather.');
});
