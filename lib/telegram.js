// Telegram import: send a YouTube or Facebook link to your own Telegram bot
// and Owntube adds it to your library and to one playlist ("Tinbox" by default).
//
// How it works: Owntube asks Telegram for new messages ("long polling").
// The connection only goes out from this computer to api.telegram.org, so
// nothing is opened to the internet and no web address is needed.
// Only messages from your own Telegram user ID are read; everyone else is
// ignored without an answer. The bot token is never logged or sent to the
// browser.

import fs from 'node:fs/promises';
import path from 'node:path';
import { parseYouTubeUrl } from './sources.js';
import { parseFacebookUrl } from './facebook.js';

export const DEFAULT_PLAYLIST = 'Tinbox';
const MAX_LINKS_PER_MESSAGE = 20;
const POLL_TIMEOUT_S = 50; // Telegram holds the request open this long when there's nothing new
const MAX_BACKOFF_MS = 5 * 60_000;

/**
 * Reads the Telegram settings from environment variables.
 * Result: { enabled: false } when TELEGRAM_BOT_TOKEN is not set,
 * { enabled: false, error } when it is set but something is wrong,
 * or { enabled: true, token, userId, playlist }.
 */
export function telegramConfig(env = process.env) {
  const token = String(env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!token) return { enabled: false };
  if (!/^\d{5,}:[A-Za-z0-9_-]{30,}$/.test(token)) {
    return {
      enabled: false,
      error: 'TELEGRAM_BOT_TOKEN does not look like a bot token (it should look like 123456789:AAE…). Copy it again from @BotFather.',
    };
  }
  const userId = String(env.TELEGRAM_USER_ID || '').trim();
  if (!/^\d{1,20}$/.test(userId)) {
    return {
      enabled: false,
      error: 'TELEGRAM_USER_ID must be your numeric Telegram user ID (for example 123456789). Ask @userinfobot in Telegram for it.',
    };
  }
  const playlist = String(env.TELEGRAM_PLAYLIST || '').trim().slice(0, 200) || DEFAULT_PLAYLIST;
  return { enabled: true, token, userId, playlist };
}

/** All http(s) links in a Telegram message: typed links and links hidden behind text. */
export function extractLinks(message) {
  const text = message?.text ?? message?.caption ?? '';
  const entities = message?.entities ?? message?.caption_entities ?? [];
  const links = [];
  for (const e of entities) {
    if (e.type === 'text_link' && e.url) links.push(e.url);
    // Telegram counts offsets in UTF-16 units, which is what JavaScript strings use too.
    if (e.type === 'url') links.push(text.slice(e.offset, e.offset + e.length));
  }
  // Fallback for messages without entities (or links Telegram didn't mark).
  for (const m of text.matchAll(/\bhttps?:\/\/[^\s<>"]+/gi)) links.push(m[0]);
  const seen = new Set();
  return links
    .map((l) => l.trim().replace(/[).,!?»”’]+$/, ''))
    .filter((l) => l && !seen.has(l) && seen.add(l));
}

/** 'youtube', 'facebook' or null for any other link. */
export function linkKind(url) {
  if (parseYouTubeUrl(url)) return 'youtube';
  if (parseFacebookUrl(url)) return 'facebook';
  return null;
}

const sleep = (ms, signal) =>
  new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      resolve();
    }, { once: true });
  });

export class TelegramImporter {
  /**
   * @param {object} o
   * @param {string} o.token        bot token from @BotFather
   * @param {string} o.userId       the only Telegram user whose messages are read
   * @param {string} o.playlist     playlist name for imported videos
   * @param {string} o.stateFile    where the last-read message number is kept
   * @param {(kind: string, url: string) => Promise<{title: string, existed: boolean, addedToPlaylist: boolean}>} o.importLink
   * @param {Function} [o.fetcher]  fetch replacement for tests
   * @param {object} [o.log]        console replacement
   */
  constructor({ token, userId, playlist, stateFile, importLink, fetcher, log = console }) {
    this.token = token;
    this.userId = String(userId);
    this.playlist = playlist;
    this.stateFile = stateFile;
    this.importLink = importLink;
    this.fetcher = fetcher || fetch;
    this.log = log;
    this.offset = undefined;
    this.controller = null;
    this.running = false;
    this.lastError = null;
    this.botName = null; // @username, once Telegram confirmed the token
    this.lastImportAt = null;
    this.imported = 0;
  }

  /** What the Telegram page shows. Never includes the token. */
  status() {
    return { running: this.running, bot: this.botName, lastError: this.lastError, lastImportAt: this.lastImportAt, imported: this.imported };
  }

  /** Removes the bot token from any text before it is logged. */
  redact(text) {
    return String(text).split(this.token).join('<bot token>');
  }

  async call(method, params = {}, timeoutMs = 15_000) {
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = this.controller ? AbortSignal.any([timeout, this.controller.signal]) : timeout;
    let res;
    try {
      res = await this.fetcher(`https://api.telegram.org/bot${this.token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
        signal,
      });
    } catch (err) {
      const e = new Error(`could not reach Telegram (${this.redact(err.cause?.code || err.message)})`);
      e.network = true;
      throw e;
    }
    let body = null;
    try {
      body = await res.json();
    } catch {
      /* not JSON */
    }
    if (!body?.ok) {
      const e = new Error(this.redact(body?.description || `Telegram answered with status ${res.status}`));
      e.status = body?.error_code || res.status;
      e.retryAfter = body?.parameters?.retry_after;
      throw e;
    }
    return body.result;
  }

  async loadOffset() {
    try {
      const saved = JSON.parse(await fs.readFile(this.stateFile, 'utf8'));
      if (Number.isSafeInteger(saved.offset)) this.offset = saved.offset;
    } catch {
      /* first start: Telegram sends everything it still has (up to 24 hours) */
    }
  }

  async saveOffset() {
    await fs.mkdir(path.dirname(this.stateFile), { recursive: true });
    const tmp = `${this.stateFile}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify({ offset: this.offset }));
    await fs.rename(tmp, this.stateFile);
  }

  async reply(chatId, text) {
    try {
      await this.call('sendMessage', {
        chat_id: chatId,
        text,
        link_preview_options: { is_disabled: true },
      });
    } catch (err) {
      this.log.warn(`Telegram: could not send a reply: ${this.redact(err.message)}`);
    }
  }

  /** Handles one update from getUpdates. Returns what happened, for tests. */
  async handleUpdate(update) {
    const msg = update.message;
    if (!msg) return { ignored: 'not a new message' };
    if (String(msg.from?.id) !== this.userId) return { ignored: 'not from you' };
    const chatId = msg.chat.id;
    const text = (msg.text ?? msg.caption ?? '').trim();

    if (/^\/(start|help)\b/.test(text)) {
      await this.reply(
        chatId,
        `Hi! Send me a YouTube or Facebook video link and I'll add it to your Owntube library and to the playlist "${this.playlist}". You can send several links in one message.`,
      );
      return { help: true };
    }

    const links = extractLinks(msg);
    if (!links.length) {
      await this.reply(chatId, 'Send me a YouTube or Facebook video link and I’ll add it to Owntube.');
      return { results: [] };
    }

    const results = [];
    const lines = [];
    for (const url of links.slice(0, MAX_LINKS_PER_MESSAGE)) {
      const kind = linkKind(url);
      if (!kind) {
        results.push({ url, error: 'unsupported' });
        lines.push(`✗ Not added: only YouTube and Facebook video links can be added. (${url})`);
        continue;
      }
      try {
        const r = await this.importLink(kind, url);
        results.push({ url, kind, ...r });
        this.lastImportAt = new Date().toISOString();
        if (!r.existed || r.addedToPlaylist) this.imported += 1;
        if (!r.existed) lines.push(`✓ Added to ${this.playlist}: ${r.title}`);
        else if (r.addedToPlaylist) lines.push(`✓ Already in your library, now added to ${this.playlist}: ${r.title}`);
        else lines.push(`• Already in ${this.playlist}: ${r.title}`);
      } catch (err) {
        const readable = err.status && err.status < 500;
        if (!readable) this.log.error(`Telegram: could not add ${url}: ${this.redact(err.stack || err.message)}`);
        results.push({ url, kind, error: readable ? err.message : 'failed' });
        lines.push(`✗ Not added: ${readable ? err.message : 'something went wrong in Owntube. Check its window for details.'} (${url})`);
      }
    }
    if (links.length > MAX_LINKS_PER_MESSAGE) {
      lines.push(`Only the first ${MAX_LINKS_PER_MESSAGE} links were read. Send the rest in another message.`);
    }
    await this.reply(chatId, lines.join('\n'));
    return { results };
  }

  /** Asks Telegram for new messages once and handles them. */
  async pollOnce(timeoutS = POLL_TIMEOUT_S) {
    const params = { timeout: timeoutS, allowed_updates: ['message'] };
    if (this.offset !== undefined) params.offset = this.offset;
    const updates = await this.call('getUpdates', params, (timeoutS + 15) * 1000);
    for (const u of updates) {
      try {
        await this.handleUpdate(u);
      } catch (err) {
        this.log.error(`Telegram: could not handle a message: ${this.redact(err.message)}`);
      }
      // Remember progress after every message, so nothing is imported twice.
      this.offset = u.update_id + 1;
      await this.saveOffset();
    }
    return updates.length;
  }

  /** Starts reading messages in the background. Call stop() to end. */
  async start() {
    if (this.running) return;
    this.running = true;
    this.controller = new AbortController();
    await this.loadOffset();
    this.loop = this.run();
  }

  async run() {
    const signal = this.controller.signal;
    let backoff = 0;
    let checkedBot = false;
    while (!signal.aborted) {
      try {
        if (!checkedBot) {
          const me = await this.call('getMe');
          this.botName = me.username;
          this.log.log(`Telegram import is on: links you send to @${me.username} go to the playlist "${this.playlist}".`);
          checkedBot = true;
        }
        await this.pollOnce();
        if (backoff) this.log.log('Telegram: connected again.');
        backoff = 0;
        this.lastError = null;
      } catch (err) {
        if (signal.aborted) break;
        if (err.status === 401 || err.status === 404) {
          this.log.error('Telegram: the bot token was refused. Copy it again from @BotFather and restart Owntube. Telegram import is off until then.');
          this.lastError = 'token refused';
          break;
        }
        let wait;
        if (err.status === 409) {
          // Another program (often a second copy of Owntube) is reading the same bot.
          wait = 30_000;
          this.log.warn('Telegram: another program is reading messages for this bot (is Owntube running twice, for example on this PC and in Docker?). Trying again in 30 seconds.');
        } else if (err.status === 429 && err.retryAfter) {
          wait = err.retryAfter * 1000;
        } else {
          backoff = Math.min(backoff ? backoff * 2 : 2_000, MAX_BACKOFF_MS);
          wait = backoff;
          this.log.warn(`Telegram: ${this.redact(err.message)}. Trying again in ${Math.round(wait / 1000)} seconds.`);
        }
        this.lastError = this.redact(err.message);
        await sleep(wait, signal);
      }
    }
    this.running = false;
  }

  async stop() {
    this.controller?.abort();
    await this.loop;
  }
}
