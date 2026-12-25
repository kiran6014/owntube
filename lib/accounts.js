// Accounts: one Admin (the parent) and any number of child accounts, all with
// an email address and a password.
//
// - Passwords are stored only as scrypt hashes (salted, never in plain text).
// - A login creates a random session token. The browser keeps the token in an
//   HttpOnly cookie; this file keeps only a SHA-256 hash of it, so a copy of
//   accounts.json can't be used to log in.
// - Everything is kept in DATA_DIR/accounts.json, written the same safe way as
//   the library (see store.js).

import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { Store, newId } from './store.js';
import { cleanPresence, presenceRules } from './presence.js';

const scrypt = promisify(crypto.scrypt);

export const ROLES = ['admin', 'child'];
/** Pages the Admin can switch on or off for each child. Admin always sees all. */
export const PAGES = {
  library: 'Library',
  playlists: 'Playlists',
  reading: 'Reading',
  practice: 'Practice',
  settings: 'Settings',
};
/** Loop test modes (names in public/js/test-core.js): dictation, French + English, fill the gap, meaning, order. */
export const TEST_MODE_KEYS = ['fr', 'both', 'gap', 'meaning', 'order'];
const cleanTestModes = (list) => TEST_MODE_KEYS.filter((k) => Array.isArray(list) && list.includes(k));
export const DEFAULT_CHILD_PAGES = ['library', 'playlists', 'reading', 'practice', 'settings'];
export const MIN_PASSWORD = 8;
const MAX_PASSWORD = 200;
const SESSION_DAYS = 30;
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

export class AccountError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const cleanEmail = (e) => (typeof e === 'string' ? e.trim().toLowerCase().slice(0, 200) : '');
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const cleanName = (n) => (typeof n === 'string' ? n.trim().slice(0, 60) : '');
const tokenHash = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(String(password), salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, N, r, p, salt, hash] = parts;
  const expected = Buffer.from(hash, 'base64');
  const key = await scrypt(String(password), Buffer.from(salt, 'base64'), expected.length, {
    N: Number(N),
    r: Number(r),
    p: Number(p),
    maxmem: 64 * 1024 * 1024,
  });
  return crypto.timingSafeEqual(key, expected);
}

function checkPassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
    throw new AccountError(400, `The password needs at least ${MIN_PASSWORD} characters.`);
  }
  if (password.length > MAX_PASSWORD) throw new AccountError(400, 'That password is too long.');
}

export function cleanPages(list) {
  if (!Array.isArray(list)) return [...DEFAULT_CHILD_PAGES];
  return Object.keys(PAGES).filter((k) => list.includes(k));
}

/** What the browser may see about a user: never the password hash. */
export function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    disabled: Boolean(u.disabled),
    pages: u.role === 'admin' ? Object.keys(PAGES) : u.pages,
    testModes: u.role === 'admin' ? [...TEST_MODE_KEYS] : u.testModes || [],
    // "Still there?" checks (presence.js): the settings, and the same in seconds (null = off).
    ...(u.role === 'child' ? { presence: cleanPresence({}, u.presence), presenceRules: presenceRules(u.presence) } : {}),
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt || null,
  };
}

export class Accounts {
  constructor(file) {
    this.store = new Store(file, () => ({ version: 1, users: [], sessions: [] }), (d) => ({
      version: 1,
      users: Array.isArray(d?.users) ? d.users : [],
      sessions: Array.isArray(d?.sessions) ? d.sessions : [],
    }));
  }

  async load() {
    await this.store.load();
    return this;
  }

  get users() {
    return this.store.data.users;
  }
  get admin() {
    return this.users.find((u) => u.role === 'admin') || null;
  }
  get children() {
    return this.users.filter((u) => u.role === 'child');
  }
  hasAdmin() {
    return Boolean(this.admin);
  }
  byId(id) {
    return this.users.find((u) => u.id === id) || null;
  }
  byEmail(email) {
    const e = cleanEmail(email);
    return this.users.find((u) => u.email === e) || null;
  }

  async #newUser({ name, email, password, role, pages, testModes, presence }) {
    const e = cleanEmail(email);
    if (!validEmail(e)) throw new AccountError(400, 'Enter a valid email address.');
    const n = cleanName(name);
    if (!n) throw new AccountError(400, 'Enter a name.');
    checkPassword(password);
    if (this.byEmail(e)) throw new AccountError(409, 'There is already an account with that email address.');
    return {
      id: role === 'admin' ? 'admin' : newId(),
      name: n,
      email: e,
      role,
      passwordHash: await hashPassword(password),
      pages: role === 'admin' ? [] : cleanPages(pages),
      testModes: role === 'admin' ? [] : cleanTestModes(testModes),
      ...(role === 'child' ? { presence: cleanPresence(presence) } : {}),
      disabled: false,
      createdAt: new Date().toISOString(),
    };
  }

  /** First run: creates the one Admin account. */
  async createAdmin(fields) {
    if (this.hasAdmin()) throw new AccountError(409, 'The Admin account already exists. Log in instead.');
    const user = await this.#newUser({ ...fields, role: 'admin' });
    return this.store.update((d) => {
      if (d.users.some((u) => u.role === 'admin')) throw new AccountError(409, 'The Admin account already exists.');
      d.users.push(user);
      return user;
    });
  }

  async createChild(fields) {
    const user = await this.#newUser({ ...fields, role: 'child' });
    return this.store.update((d) => {
      if (d.users.some((u) => u.email === user.email)) throw new AccountError(409, 'There is already an account with that email address.');
      d.users.push(user);
      return user;
    });
  }

  async updateUser(id, changes) {
    const hash = changes.password !== undefined ? (checkPassword(changes.password), await hashPassword(changes.password)) : null;
    return this.store.update((d) => {
      const u = d.users.find((x) => x.id === id);
      if (!u) throw new AccountError(404, 'That account no longer exists.');
      if (changes.name !== undefined) {
        const n = cleanName(changes.name);
        if (!n) throw new AccountError(400, 'The name cannot be empty.');
        u.name = n;
      }
      if (changes.email !== undefined) {
        const e = cleanEmail(changes.email);
        if (!validEmail(e)) throw new AccountError(400, 'Enter a valid email address.');
        if (d.users.some((x) => x.email === e && x.id !== u.id)) throw new AccountError(409, 'There is already an account with that email address.');
        u.email = e;
      }
      if (u.role === 'child') {
        if (changes.pages !== undefined) u.pages = cleanPages(changes.pages);
        if (changes.testModes !== undefined) u.testModes = cleanTestModes(changes.testModes);
        if (changes.presence !== undefined) u.presence = cleanPresence(changes.presence, u.presence);
        if (changes.disabled !== undefined) u.disabled = Boolean(changes.disabled);
      }
      if (hash) u.passwordHash = hash;
      // A new password or a disabled account logs out everywhere.
      if (hash || u.disabled) d.sessions = d.sessions.filter((s) => s.userId !== u.id);
      return u;
    });
  }

  /** Checks an email and password. Returns the user or null. Always takes about the same time. */
  async authenticate(email, password) {
    const u = this.byEmail(email);
    if (!u) {
      // Hash anyway so a wrong email takes as long as a wrong password.
      await hashPassword(String(password || 'x'));
      return null;
    }
    const ok = await verifyPassword(String(password || ''), u.passwordHash).catch(() => false);
    if (!ok) return null;
    if (u.disabled) throw new AccountError(403, 'This account is turned off. Ask your parent to turn it back on.');
    return u;
  }

  /** Creates a session and returns its token (only the browser keeps the token itself). */
  async createSession(userId) {
    const token = crypto.randomBytes(32).toString('base64url');
    const now = Date.now();
    await this.store.update((d) => {
      d.sessions = d.sessions.filter((s) => s.expiresAt > now);
      d.sessions.push({ hash: tokenHash(token), userId, createdAt: now, expiresAt: now + SESSION_DAYS * 864e5 });
      const u = d.users.find((x) => x.id === userId);
      if (u) u.lastLoginAt = new Date(now).toISOString();
    });
    return token;
  }

  /** The user a session token belongs to, or null. Sessions slide: use keeps them alive. */
  userForToken(token) {
    if (!token) return null;
    const h = tokenHash(token);
    const now = Date.now();
    const s = this.store.data.sessions.find((x) => x.hash === h);
    if (!s || s.expiresAt <= now) return null;
    const u = this.byId(s.userId);
    if (!u || u.disabled) return null;
    // Extend at most once a day, so normal use doesn't rewrite the file on every request.
    if (s.expiresAt - now < (SESSION_DAYS - 1) * 864e5) {
      this.store.update(() => {
        s.expiresAt = now + SESSION_DAYS * 864e5;
      }).catch(() => {});
    }
    return u;
  }

  async endSession(token) {
    if (!token) return;
    const h = tokenHash(token);
    await this.store.update((d) => {
      d.sessions = d.sessions.filter((s) => s.hash !== h);
    });
  }
}

/** Remembers recent failed attempts per key (IP address or email) to slow down guessing. */
export class Throttle {
  constructor({ max, windowMs }) {
    this.max = max;
    this.windowMs = windowMs;
    this.hits = new Map();
  }
  #recent(key) {
    const now = Date.now();
    const list = (this.hits.get(key) || []).filter((t) => now - t < this.windowMs);
    this.hits.set(key, list);
    return list;
  }
  blocked(key) {
    return this.#recent(key).length >= this.max;
  }
  fail(key) {
    this.#recent(key).push(Date.now());
    if (this.hits.size > 10000) this.hits.clear();
  }
  clear(key) {
    this.hits.delete(key);
  }
}
