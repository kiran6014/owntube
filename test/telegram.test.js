import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { loginAsAdmin } from './helpers.js';
import { telegramConfig, extractLinks, linkKind } from '../lib/telegram.js';

const TOKEN = '123456789:AAEabcdefghijklmnopqrstuvwxyz012345';
const ME = 4242;
const KID_TOKEN = '987654321:BBEabcdefghijklmnopqrstuvwxyz012345';

async function oembed(url) {
  if (url.includes('oembed') && url.includes('dQw4w9WgXcQ')) {
    return { status: 200, ok: true, json: async () => ({ title: 'Leçon 1', author_name: 'Prof' }) };
  }
  if (url.includes('oembed')) return { status: 404, ok: false, json: async () => ({}) };
  throw new Error(`unexpected fetch ${url}`);
}

// A pretend Telegram: hands out queued updates and records replies.
function fakeTelegram() {
  const t = { queue: [], replies: [], calls: [] };
  t.fetch = async (url, init) => {
    const method = url.split('/').pop();
    const body = JSON.parse(init.body);
    t.calls.push({ url, method, body });
    const ok = (result) => ({ status: 200, json: async () => ({ ok: true, result }) });
    if (method === 'getUpdates') {
      const from = body.offset ?? 0;
      return ok(t.queue.filter((u) => u.update_id >= from));
    }
    if (method === 'sendMessage') {
      t.replies.push(body);
      return ok({});
    }
    if (method === 'getMe') return ok({ username: 'owntube_test_bot' });
    throw new Error(`unexpected method ${method}`);
  };
  let id = 100;
  t.send = (text, fromId = ME, extra = {}) => t.queue.push({ update_id: id++, message: { message_id: id, from: { id: fromId }, chat: { id: fromId }, text, ...extra } });
  return t;
}

let ctx;
let dataDir;
let tg;
const lastReply = () => tg.replies.at(-1)?.text;

before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-tg-'));
  tg = fakeTelegram();
  ctx = await createApp({
    dataDir,
    fetcher: oembed,
    telegram: telegramConfig({ TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_USER_ID: String(ME) }),
    telegramFetcher: tg.fetch,
  });
});
after(async () => {
  await fs.rm(dataDir, { recursive: true, force: true });
});

test('reads settings from environment variables', () => {
  assert.deepEqual(telegramConfig({}), { enabled: false });
  assert.match(telegramConfig({ TELEGRAM_BOT_TOKEN: 'nope' }).error, /BotFather/);
  assert.match(telegramConfig({ TELEGRAM_BOT_TOKEN: TOKEN }).error, /TELEGRAM_USER_ID/);
  assert.match(telegramConfig({ TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_USER_ID: '@me' }).error, /numeric/);
  const c = telegramConfig({ TELEGRAM_BOT_TOKEN: ` ${TOKEN} `, TELEGRAM_USER_ID: '42' });
  assert.equal(c.enabled, true);
  assert.equal(c.playlist, 'Tinbox');
  assert.equal(telegramConfig({ TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_USER_ID: '42', TELEGRAM_PLAYLIST: 'French' }).playlist, 'French');
});

test('finds links in messages', () => {
  const text = 'regarde ça https://youtu.be/dQw4w9WgXcQ, et https://www.facebook.com/reel/987654321012345!';
  assert.deepEqual(extractLinks({ text }), ['https://youtu.be/dQw4w9WgXcQ', 'https://www.facebook.com/reel/987654321012345']);
  assert.deepEqual(
    extractLinks({ text: 'this one', entities: [{ type: 'text_link', offset: 0, length: 8, url: 'https://youtu.be/abc' }] }),
    ['https://youtu.be/abc'],
  );
  assert.equal(linkKind('https://youtu.be/dQw4w9WgXcQ'), 'youtube');
  assert.equal(linkKind('https://www.facebook.com/reel/987654321012345'), 'facebook');
  assert.equal(linkKind('https://vimeo.com/123'), null);
});

test('adds YouTube and Facebook links to the Tinbox playlist and replies', async () => {
  const t = ctx.telegram;
  tg.send('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  tg.send('https://www.facebook.com/FrenchPage/videos/1234567890123/');
  assert.equal(await t.pollOnce(0), 2);

  const data = ctx.store.data;
  const box = data.playlists.find((p) => p.name === 'Tinbox');
  assert.ok(box, 'Tinbox playlist created');
  assert.equal(box.videoIds.length, 2);
  const yt = data.videos.find((v) => v.youtubeId === 'dQw4w9WgXcQ');
  assert.equal(yt.title, 'Leçon 1');
  assert.ok(data.videos.find((v) => v.facebookId === '1234567890123'));
  assert.match(tg.replies[0].text, /Added to Tinbox: Leçon 1/);
  assert.equal(tg.replies[0].chat_id, ME);

  // Progress is saved, so a restart doesn't import the same messages again.
  const saved = JSON.parse(await fs.readFile(path.join(dataDir, 'telegram.json'), 'utf8'));
  assert.equal(saved.offset, tg.queue.at(-1).update_id + 1);
});

test('does not add duplicates', async () => {
  tg.send('again https://youtu.be/dQw4w9WgXcQ');
  await ctx.telegram.pollOnce(0);
  assert.equal(ctx.store.data.videos.filter((v) => v.youtubeId === 'dQw4w9WgXcQ').length, 1);
  assert.equal(ctx.store.data.playlists.find((p) => p.name === 'Tinbox').videoIds.length, 2);
  assert.match(lastReply(), /Already in Tinbox/);
});

test('rejects other links and broken videos with a clear reply', async () => {
  tg.send('https://vimeo.com/12345 https://youtu.be/XXXXXXXXXXX');
  await ctx.telegram.pollOnce(0);
  assert.match(lastReply(), /only YouTube and Facebook/);
  assert.match(lastReply(), /not found/);
  tg.send('bonjour');
  await ctx.telegram.pollOnce(0);
  assert.match(lastReply(), /Send me a YouTube or Facebook/);
});

test('ignores everyone else, without replying', async () => {
  const before = tg.replies.length;
  const videos = ctx.store.data.videos.length;
  tg.send('https://youtu.be/dQw4w9WgXcQ', 999);
  tg.send('https://youtu.be/dQw4w9WgXcQ', ME, { from: { id: 999 } });
  await ctx.telegram.pollOnce(0);
  assert.equal(tg.replies.length, before);
  assert.equal(ctx.store.data.videos.length, videos);
});

test('never shows the bot token to the browser', async () => {
  const server = await new Promise((resolve) => {
    const s = ctx.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    await loginAsAdmin(base);
    const text = await (await fetch(`${base}/api/library`)).text();
    assert.ok(!text.includes(TOKEN.split(':')[1]));
    const body = JSON.parse(text);
    assert.deepEqual(body.telegram, { enabled: true, playlist: 'Tinbox', bot: null });
    const rev = await (await fetch(`${base}/api/library/rev`)).json();
    assert.equal(rev.rev, body.rev);
  } finally {
    server.close();
  }
});

test('keeps the token out of error messages and retries after network errors', async () => {
  const logs = [];
  const log = { log: (m) => logs.push(m), warn: (m) => logs.push(m), error: (m) => logs.push(m) };
  let n = 0;
  const { TelegramImporter } = await import('../lib/telegram.js');
  const t = new TelegramImporter({
    token: TOKEN,
    userId: String(ME),
    playlist: 'Tinbox',
    stateFile: path.join(dataDir, 'tg2.json'),
    importLink: async () => ({}),
    log,
    fetcher: async (url) => {
      n += 1;
      if (n === 1) throw new Error(`connect failed for ${url}`);
      return { status: 401, json: async () => ({ ok: false, error_code: 401, description: 'Unauthorized' }) };
    },
  });
  const origTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...a) => origTimeout(fn, 0, ...a); // skip the backoff wait
  try {
    await t.start();
    await t.loop;
  } finally {
    globalThis.setTimeout = origTimeout;
  }
  assert.equal(n, 2);
  assert.ok(logs.some((m) => /Trying again/.test(m)));
  assert.ok(logs.some((m) => /token was refused/.test(m)));
  assert.ok(logs.every((m) => !m.includes(TOKEN)), logs.join('\n'));
});

test('Telegram page: a bot per child, token never shown, links go to the child', async () => {
  const server = await new Promise((resolve) => {
    const s = ctx.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const json = (method, url, body) =>
    fetch(base + url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, body: await r.json() }));
  try {
    await loginAsAdmin(base);
    const kid = (await json('POST', '/api/admin/users', { name: 'Leo', email: 'leo@example.com', password: 'leo-pass-12' })).body.user;
    const page = await json('GET', '/api/admin/telegram');
    const parent = page.body.accounts.find((a) => a.user.role === 'admin');
    assert.equal(parent.status.source, 'env');
    assert.equal(parent.status.tokenHint, `…${TOKEN.slice(-4)}`);
    assert.ok(!JSON.stringify(page.body).includes(TOKEN.split(':')[1]));
    assert.equal(page.body.accounts.find((a) => a.user.id === kid.id).status.configured, false);

    // The same bot can't be used twice.
    const dup = await json('PUT', `/api/admin/telegram/${kid.id}`, { token: TOKEN, telegramUserId: '777' });
    assert.equal(dup.status, 409);
    const badId = await json('PUT', `/api/admin/telegram/${kid.id}`, { token: KID_TOKEN, telegramUserId: '@leo' });
    assert.equal(badId.status, 400);
    const saved = await json('PUT', `/api/admin/telegram/${kid.id}`, { token: KID_TOKEN, telegramUserId: '777', playlist: 'Leo inbox' });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.status.playlist, 'Leo inbox');
    assert.equal(saved.body.status.source, 'page');
    const onDisk = JSON.parse(await fs.readFile(path.join(dataDir, 'telegram-bots.json'), 'utf8'));
    assert.equal(onDisk.bots[kid.id].token, KID_TOKEN, 'kept on the server only');

    // Saving again without a token keeps the saved token.
    const again = await json('PUT', `/api/admin/telegram/${kid.id}`, { telegramUserId: '777', playlist: 'Tinbox' });
    assert.equal(again.status, 200);
    assert.equal(again.body.status.tokenHint, `…${KID_TOKEN.slice(-4)}`);

    const bot = ctx.bots.importers.get(kid.id);
    const r = await bot.handleUpdate({ update_id: 1, message: { message_id: 1, from: { id: 777 }, chat: { id: 777 }, text: 'https://youtu.be/dQw4w9WgXcQ' } });
    assert.equal(r.results[0].existed, false);
    const kidLib = (await ctx.family.libraryFor(kid.id)).data;
    assert.equal(kidLib.videos[0].youtubeId, 'dQw4w9WgXcQ');
    assert.equal(kidLib.playlists[0].name, 'Tinbox');
    assert.match(ctx.family.store.data.notifications[0].text, /from Telegram/);
    // Someone else writing to Leo's bot is ignored.
    assert.deepEqual(await bot.handleUpdate({ update_id: 2, message: { message_id: 2, from: { id: ME }, chat: { id: ME }, text: 'https://youtu.be/dQw4w9WgXcQ' } }), { ignored: 'not from you' });

    const off = await json('POST', `/api/admin/telegram/${kid.id}/enabled`, { enabled: false });
    assert.equal(off.body.status.enabled, false);
    assert.equal(ctx.bots.importers.has(kid.id), false);
    const test = await json('POST', `/api/admin/telegram/${kid.id}/test`, {});
    assert.deepEqual(test.body, { ok: true, bot: 'owntube_test_bot' });
    const gone = await json('DELETE', `/api/admin/telegram/${kid.id}`);
    assert.equal(gone.body.status.configured, false);
  } finally {
    server.close();
  }
});
