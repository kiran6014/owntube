// Telegram bots per account, managed from the Telegram page (Admin only).
//
// Each account (the parent and every child) can have its own bot: links sent
// to it go into that account's library and into one of its playlists
// ("Tinbox" by default). The settings are kept in DATA_DIR/telegram-bots.json.
// The bot token is a password: it is stored only in that file, never sent back
// to the browser and never logged.
//
// The older environment settings (TELEGRAM_BOT_TOKEN, TELEGRAM_USER_ID,
// TELEGRAM_PLAYLIST) still work: they are the parent's bot unless one is saved
// on the Telegram page.

import path from 'node:path';
import { Store } from './store.js';
import { TelegramImporter, telegramConfig, DEFAULT_PLAYLIST } from './telegram.js';

export class BotError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export class BotManager {
  /**
   * @param {object} o
   * @param {string} o.dataDir
   * @param {object} o.envSettings      telegramConfig() of the environment (the parent's bot)
   * @param {string} o.adminId          the Admin account's id
   * @param {(accountId: string, cfg: object) => Function} o.importerFor  importLink for an account
   * @param {Function} [o.fetcher]      fetch replacement for tests
   * @param {boolean} [o.autoStart]     start bots when they are saved (off in tests)
   */
  constructor({ dataDir, envSettings, adminId, importerFor, fetcher, autoStart = false, log = console }) {
    this.dataDir = dataDir;
    this.env = envSettings || { enabled: false };
    this.adminId = adminId;
    this.importerFor = importerFor;
    this.fetcher = fetcher;
    this.autoStart = autoStart;
    this.log = log;
    this.importers = new Map(); // account id -> TelegramImporter
    this.store = new Store(path.join(dataDir, 'telegram-bots.json'), () => ({ version: 1, bots: {} }), (d) => ({ version: 1, bots: d?.bots && typeof d.bots === 'object' ? d.bots : {} }));
  }

  async load() {
    await this.store.load();
    return this;
  }

  /** The settings in use for an account: saved on the page, else (parent only) from the environment. */
  configFor(accountId) {
    const saved = this.store.data.bots[accountId];
    if (saved) return { ...saved, source: 'page' };
    if (accountId === this.adminId && this.env.enabled) {
      return { token: this.env.token, telegramUserId: this.env.userId, playlist: this.env.playlist, enabled: true, source: 'env' };
    }
    return null;
  }

  /** Creates the importers (not started yet). */
  prepare(accountIds) {
    for (const id of accountIds) this.#build(id);
  }

  #build(accountId) {
    const cfg = this.configFor(accountId);
    if (!cfg?.enabled || !cfg.token) return null;
    const importer = new TelegramImporter({
      token: cfg.token,
      userId: cfg.telegramUserId,
      playlist: cfg.playlist || DEFAULT_PLAYLIST,
      // The parent's environment bot keeps its old place; page bots get their own file.
      stateFile: cfg.source === 'env' ? path.join(this.dataDir, 'telegram.json') : path.join(this.dataDir, 'telegram', `${accountId}.json`),
      fetcher: this.fetcher,
      log: this.log,
      importLink: this.importerFor(accountId, cfg),
    });
    this.importers.set(accountId, importer);
    return importer;
  }

  async startAll() {
    for (const importer of this.importers.values()) await importer.start();
  }

  async stopAll() {
    await Promise.all([...this.importers.values()].map((i) => i.stop()));
  }

  /** Stops the account's bot and starts it again with its current settings. */
  async restart(accountId) {
    const old = this.importers.get(accountId);
    this.importers.delete(accountId);
    if (old) await old.stop();
    const next = this.#build(accountId);
    if (next && this.autoStart) await next.start();
    return next;
  }

  /** What the Telegram page shows for an account. */
  status(accountId) {
    const cfg = this.configFor(accountId);
    const importer = this.importers.get(accountId);
    return {
      configured: Boolean(cfg),
      source: cfg?.source || null,
      enabled: Boolean(cfg?.enabled),
      telegramUserId: cfg?.telegramUserId || '',
      playlist: cfg?.playlist || DEFAULT_PLAYLIST,
      tokenHint: cfg?.token ? `…${cfg.token.slice(-4)}` : '',
      ...(importer ? importer.status() : { running: false, bot: null, lastError: null, lastImportAt: null, imported: 0 }),
      envAvailable: accountId === this.adminId && this.env.enabled,
    };
  }

  /** Saves the settings of an account's bot. An empty token keeps the saved one. */
  async save(accountId, body) {
    if (!SAFE_ID.test(accountId)) throw new BotError('Unknown account.');
    const current = this.configFor(accountId);
    const token = String(body.token || '').trim() || current?.token || '';
    const checked = telegramConfig({ TELEGRAM_BOT_TOKEN: token, TELEGRAM_USER_ID: String(body.telegramUserId ?? '').trim(), TELEGRAM_PLAYLIST: body.playlist });
    if (!token) throw new BotError('Paste the bot token from @BotFather.');
    if (checked.error) throw new BotError(checked.error);
    // Telegram lets only one program read a bot's messages.
    for (const [id, b] of Object.entries(this.store.data.bots)) {
      if (id !== accountId && b.token === checked.token) throw new BotError('Another account already uses this bot. Make a separate bot for each person with @BotFather.', 409);
    }
    if (accountId !== this.adminId && this.env.enabled && this.env.token === checked.token && !this.store.data.bots[this.adminId]) {
      throw new BotError('The parent’s bot (from TELEGRAM_BOT_TOKEN) already uses this token. Make a separate bot for each person.', 409);
    }
    await this.store.update((d) => {
      d.bots[accountId] = {
        token: checked.token,
        telegramUserId: checked.userId,
        playlist: checked.playlist,
        enabled: body.enabled !== false,
        updatedAt: new Date().toISOString(),
      };
    });
    await this.restart(accountId);
    return this.status(accountId);
  }

  async setEnabled(accountId, enabled) {
    if (!this.store.data.bots[accountId]) {
      const cfg = this.configFor(accountId);
      if (cfg?.source !== 'env') throw new BotError('Set this bot up first.', 404);
      // Turning off the environment bot from the page: save it as a page bot that is off.
      await this.store.update((d) => {
        d.bots[accountId] = { token: cfg.token, telegramUserId: cfg.telegramUserId, playlist: cfg.playlist, enabled: false, updatedAt: new Date().toISOString() };
      });
    } else {
      await this.store.update((d) => {
        d.bots[accountId].enabled = Boolean(enabled);
      });
    }
    await this.restart(accountId);
    return this.status(accountId);
  }

  /** Forgets the bot saved on the page (the parent falls back to the environment settings, if any). */
  async remove(accountId) {
    await this.store.update((d) => {
      delete d.bots[accountId];
    });
    await this.restart(accountId);
    return this.status(accountId);
  }

  /** Asks Telegram whether a token works, without saving it. */
  async test(accountId, token) {
    const t = String(token || '').trim() || this.configFor(accountId)?.token;
    if (!t) throw new BotError('Paste the bot token first.');
    const probe = new TelegramImporter({ token: t, userId: '0', playlist: '', stateFile: '', importLink: async () => ({}), fetcher: this.fetcher, log: this.log });
    try {
      const me = await probe.call('getMe');
      return { ok: true, bot: me.username };
    } catch (err) {
      return { ok: false, error: err.status === 401 || err.status === 404 ? 'Telegram refused this token. Copy it again from @BotFather.' : err.message };
    }
  }
}
