// Logging in: the first-run Admin setup page, the login page, session cookies,
// and the checks that run before every API request.

import crypto from 'node:crypto';
import express from 'express';
import { AccountError, Throttle, cleanEmail, PAGES } from './accounts.js';

export const SESSION_COOKIE = 'owntube_session';
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/**
 * True only for a browser on this same computer. A request that came through a
 * reverse proxy (Caddy, nginx) also arrives from 127.0.0.1, but carries a
 * forwarding header, so it is NOT treated as local.
 */
export function isLocalRequest(req) {
  if (!LOOPBACK.has(req.socket.remoteAddress)) return false;
  return !(req.headers['x-forwarded-for'] || req.headers.forwarded || req.headers['x-real-ip']);
}

export function readCookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const PAGE_STYLE = `body{font-family:system-ui,sans-serif;background:#0f1115;color:#eef0f4;display:grid;place-items:center;min-height:100vh;margin:0;padding:16px;box-sizing:border-box}
form{background:#181b22;border:1px solid #2e3340;border-radius:16px;padding:24px;width:min(380px,100%);display:grid;gap:12px;box-sizing:border-box}
label{display:grid;gap:4px;color:#9aa3b2;font-size:.9rem}
input,button{font:inherit;padding:10px 12px;border-radius:10px;border:1px solid #2e3340}input{background:#0f1115;color:inherit}
button{background:#ff4d5a;border-color:#ff4d5a;color:#fff;font-weight:600;cursor:pointer}p{margin:0;color:#9aa3b2}.err{color:#ff6b6b}
h1{margin:0;font-size:1.3rem}code{background:#0f1115;padding:2px 6px;border-radius:6px}`;

function page(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)} · Owntube</title><link rel="icon" href="/favicon.svg"><style>${PAGE_STYLE}</style></head>
<body>${body}</body></html>`;
}

export function loginPage(message = '', email = '') {
  return page(
    'Log in',
    `<form method="post" action="/login"><h1>Owntube</h1><p>Log in with your email address and password.</p>
${message ? `<p class="err" role="alert">${esc(message)}</p>` : ''}
<label>Email<input name="email" type="email" autocomplete="username" value="${esc(email)}" required autofocus></label>
<label>Password<input name="password" type="password" autocomplete="current-password" required></label>
<button type="submit">Log in</button>
<p>Forgot your password? Ask the parent (Admin) to set a new one.</p></form>`,
  );
}

export function setupPage({ message = '', needCode = false, values = {} } = {}) {
  return page(
    'Set up',
    `<form method="post" action="/setup"><h1>Welcome to Owntube</h1>
<p>Create the <b>Admin</b> account (the parent). You can add accounts for your children afterwards. Everything already in your library becomes the Admin's.</p>
${message ? `<p class="err" role="alert">${esc(message)}</p>` : ''}
<label>Your name<input name="name" maxlength="60" value="${esc(values.name)}" required autofocus></label>
<label>Email<input name="email" type="email" autocomplete="username" value="${esc(values.email)}" required></label>
<label>Password (at least 8 characters)<input name="password" type="password" autocomplete="new-password" minlength="8" required></label>
<label>Password again<input name="password2" type="password" autocomplete="new-password" minlength="8" required></label>
${
  needCode
    ? `<label>Setup code<input name="code" autocomplete="off" required></label>
<p>You are not on the computer that runs Owntube, so enter the setup code shown in its terminal (or <code>docker compose logs owntube</code>).</p>`
    : ''
}
<button type="submit">Create Admin account</button></form>`,
  );
}

/**
 * Adds the login routes and the checks that protect the API and the media files.
 * After this runs, API handlers get:
 *   req.user   the logged-in account
 *   req.actor  whose library is being used: req.user, or the child the Admin is viewing
 *   req.store  that library's Store
 */
export function installAuth(app, { accounts, family, setupCode, cookieSecure = false, log = console }) {
  const ipThrottle = new Throttle({ max: 20, windowMs: 10 * 60_000 });
  const emailThrottle = new Throttle({ max: 10, windowMs: 15 * 60_000 });
  const form = express.urlencoded({ extended: false, limit: '4kb' });

  const setCookie = (req, res, token, maxAge) => {
    const secure = cookieSecure || req.secure ? '; Secure' : '';
    res.append('Set-Cookie', `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`);
  };

  // Changes may only come from Owntube's own pages (protects against other
  // websites posting to it in your browser).
  app.use((req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.headers.origin;
    if (!origin || origin === 'null') return next();
    let host = '';
    try {
      host = new URL(origin).host;
    } catch {
      /* bad origin */
    }
    const allowed = [req.headers.host, req.headers['x-forwarded-host']].filter(Boolean).flatMap((h) => String(h).split(',').map((x) => x.trim()));
    if (host && allowed.includes(host)) return next();
    res.status(403).json({ error: 'This request came from another website and was blocked.' });
  });

  // Who is logged in?
  app.use((req, res, next) => {
    req.user = accounts.userForToken(readCookie(req, SESSION_COOKIE));
    next();
  });

  // ---------- first run: create the Admin ----------
  app.get('/setup', (req, res) => {
    if (accounts.hasAdmin()) return res.redirect(303, '/');
    res.type('html').send(setupPage({ needCode: !isLocalRequest(req) }));
  });
  app.post('/setup', form, async (req, res) => {
    if (accounts.hasAdmin()) return res.redirect(303, '/login');
    const needCode = !isLocalRequest(req);
    const b = req.body || {};
    const again = (message, status = 400) => res.status(status).type('html').send(setupPage({ message, needCode, values: b }));
    const ip = req.ip;
    if (ipThrottle.blocked(ip)) return again('Too many tries. Wait a few minutes and try again.', 429);
    if (needCode) {
      const given = Buffer.from(String(b.code || '').trim().toUpperCase());
      const want = Buffer.from(setupCode);
      if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
        ipThrottle.fail(ip);
        return again('That setup code is not right. It is shown in the terminal where Owntube runs.', 401);
      }
    }
    if (b.password !== b.password2) return again('The two passwords are not the same.');
    try {
      const admin = await accounts.createAdmin({ name: b.name, email: b.email, password: b.password });
      log.log(`Admin account created for ${admin.email}.`);
      setCookie(req, res, await accounts.createSession(admin.id), 30 * 86400);
      res.redirect(303, '/');
    } catch (e) {
      if (e instanceof AccountError) return again(e.message, e.status);
      throw e;
    }
  });

  // ---------- login / logout ----------
  app.get('/login', (req, res) => {
    if (!accounts.hasAdmin()) return res.redirect(303, '/setup');
    if (req.user) return res.redirect(303, '/');
    res.type('html').send(loginPage());
  });
  app.post('/login', form, async (req, res) => {
    const email = cleanEmail(req.body?.email);
    const ip = req.ip;
    if (ipThrottle.blocked(ip) || emailThrottle.blocked(email)) {
      return res.status(429).type('html').send(loginPage('Too many tries. Wait a few minutes and try again.', email));
    }
    try {
      const user = await accounts.authenticate(email, req.body?.password);
      if (!user) {
        ipThrottle.fail(ip);
        emailThrottle.fail(email);
        return res.status(401).type('html').send(loginPage('That email and password don’t match.', email));
      }
      ipThrottle.clear(ip);
      emailThrottle.clear(email);
      setCookie(req, res, await accounts.createSession(user.id), 30 * 86400);
      res.redirect(303, '/');
    } catch (e) {
      if (e instanceof AccountError) return res.status(e.status).type('html').send(loginPage(e.message, email));
      throw e;
    }
  });
  app.post('/logout', async (req, res) => {
    await accounts.endSession(readCookie(req, SESSION_COOKIE));
    setCookie(req, res, '', 0);
    res.redirect(303, '/login');
  });

  // ---------- the gate ----------
  app.use(async (req, res, next) => {
    const isApi = req.path.startsWith('/api/');
    const isMedia = req.path.startsWith('/media/');
    const isPage = req.path === '/' || req.path === '/index.html';
    if (!isApi && !isMedia && !isPage) return next(); // scripts, styles, icons: no personal data
    if (!req.user) {
      if (isPage) return res.redirect(303, accounts.hasAdmin() ? '/login' : '/setup');
      return res.status(401).json({ error: 'Please log in again.', login: true });
    }
    if (!isApi) return next();
    // The Admin can open a child's library ("View as") to manage it.
    req.actor = req.user;
    const as = req.headers['x-owntube-as'];
    if (as && as !== req.user.id) {
      const target = req.user.role === 'admin' ? accounts.byId(String(as)) : null;
      if (!target) return res.status(403).json({ error: 'You can only open your own library.' });
      req.actor = target;
    }
    try {
      req.store = await family.libraryFor(req.actor.id);
    } catch (e) {
      return next(e);
    }
    next();
  });
}

/** Express middleware: only the Admin may use this route. */
export const adminOnly = (req, res, next) =>
  req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Only the parent (Admin) can do this.' });

/** Express middleware: children may not upload files (they add links only). */
export const noChildUploads = (req, res, next) =>
  req.user?.role === 'child' ? res.status(403).json({ error: 'Children can add links but not upload files. Ask your parent to upload it.' }) : next();

/** Express middleware: the page must be switched on for this child. */
export const pageAllowed = (key) => (req, res, next) =>
  req.user?.role !== 'child' || (req.user.pages || []).includes(key)
    ? next()
    : res.status(403).json({ error: `The ${PAGES[key]} page is turned off for your account.` });

/** Express middleware: the parent must have given this child a test mode. */
export const testAllowed = (req, res, next) =>
  req.user?.role !== 'child' || (req.user.testModes || []).length
    ? next()
    : res.status(403).json({ error: 'Testing is turned off for your account.' });
