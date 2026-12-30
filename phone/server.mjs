// Owntube Phone: a small server of its own for the iPhone app in this folder.
//
// It keeps no data. It serves the phone pages, and passes logins, API calls and
// media files on to the Owntube you already run (OWNTUBE_URL), which decides
// who may see and change what. Nothing in the existing web app is changed.
//
// Settings (environment): PORT (3020), HOST (127.0.0.1), OWNTUBE_URL (http://127.0.0.1:3000).
import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PAGES = path.join(HERE, 'public');
const SHARED = path.join(HERE, '..', 'public', 'js');

// Modules of the web app that the phone app reads as they are, so the players
// and the loop tests behave the same in both and are fixed in one place.
const SHARED_FILES = new Set(['api.js', 'state.js', 'ui.js', 'player.js', 'tracking.js', 'segments.js', 'grade.js', 'test-core.js', 'loop-half.js', 'explain.js', 'explain-prompt.js', 'test.js', 'reading.js', 'speech.js', 'file-view.js', 'vocab.js', 'vocab-core.js', 'vocab-form.js', 'notes.js', 'drive-status.js']);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};

/** What is passed on to Owntube. Its own pages (/, /login, /setup) are not. */
function isForOwntube(method, pathname) {
  if (pathname.startsWith('/api/') || pathname.startsWith('/media/')) return true;
  if (pathname.startsWith('/vendor/pdf/')) return ['GET', 'HEAD'].includes(method); // the PDF viewer's parts
  return method === 'POST' && ['/login', '/logout', '/pin'].includes(pathname);
}

/** The file for a path, or null. Never outside the two folders. */
function fileFor(pathname) {
  // Owntube's shared code sends you to /login when a session has ended.
  if (pathname === '/' || pathname === '/login') return path.join(PAGES, 'index.html');
  if (pathname.startsWith('/js/')) {
    const name = pathname.slice(4);
    return SHARED_FILES.has(name) ? path.join(SHARED, name) : null;
  }
  const file = path.join(PAGES, pathname);
  return file.startsWith(PAGES + path.sep) && TYPES[path.extname(file)] ? file : null;
}

/** Changes whenever one of the app's files does, so an open app can notice an update. */
function versionOf() {
  const hash = crypto.createHash('sha256');
  const pages = fs.readdirSync(PAGES, { recursive: true }).map((f) => path.join(PAGES, f)).filter((f) => TYPES[path.extname(f)]);
  for (const f of [...pages.sort(), ...[...SHARED_FILES].map((n) => path.join(SHARED, n))]) hash.update(path.basename(f)).update(fs.readFileSync(f));
  return hash.digest('hex').slice(0, 8);
}

export function createPhoneServer({ owntubeUrl = 'http://127.0.0.1:3000', log = console } = {}) {
  const target = new URL(owntubeUrl);
  const version = versionOf();
  const client = target.protocol === 'https:' ? https : http;

  function passOn(req, res) {
    const headers = { ...req.headers };
    // Always say that the request was forwarded, and for whom: Owntube trusts a
    // browser on its own computer (no PIN), and that is never this one.
    headers['x-forwarded-for'] = [req.headers['x-forwarded-for'], req.socket.remoteAddress].filter(Boolean).join(', ');
    headers['x-forwarded-host'] ||= req.headers.host;
    headers['x-forwarded-proto'] ||= 'http';
    delete headers.connection;
    if (target.protocol === 'https:') headers.host = target.host; // TLS sites are chosen by name
    const out = client.request(
      { hostname: target.hostname, port: target.port || (target.protocol === 'https:' ? 443 : 80), method: req.method, path: req.url, headers },
      (answer) => {
        res.writeHead(answer.statusCode, answer.headers);
        answer.pipe(res);
        answer.on('error', () => res.destroy());
      },
    );
    out.on('error', (err) => {
      if (res.headersSent) return res.destroy();
      log.error(`Owntube did not answer: ${err.message}`);
      res.writeHead(502, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: 'Owntube is not answering right now. Try again in a minute.' }));
    });
    res.on('close', () => out.destroy()); // the phone left (or skipped in a video)
    req.pipe(out);
  }

  return http.createServer((req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://phone').pathname);
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (isForOwntube(req.method, pathname)) return passOn(req, res);

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    // YouTube's embedded player needs the page origin as referrer.
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (pathname === '/healthz') return res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }).end('ok');
    if (pathname === '/version') return res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }).end(version);

    const file = ['GET', 'HEAD'].includes(req.method) ? fileFor(pathname) : null;
    fs.stat(file || '', (err, info) => {
      if (err || !info.isFile()) return res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
      const etag = `"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
      // The browser asks every time, so an update shows at the next start.
      const headers = { 'Content-Type': TYPES[path.extname(file)], 'Cache-Control': 'no-cache', ETag: etag };
      if (req.headers['if-none-match'] === etag) return res.writeHead(304, headers).end();
      res.writeHead(200, { ...headers, 'Content-Length': info.size });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number.parseInt(process.env.PORT, 10) || 3020;
  const host = process.env.HOST || '127.0.0.1';
  const owntubeUrl = process.env.OWNTUBE_URL || 'http://127.0.0.1:3000';
  createPhoneServer({ owntubeUrl }).listen(port, host, () => {
    console.log(`Owntube Phone: http://${host === '0.0.0.0' ? 'localhost' : host}:${port} (uses Owntube at ${owntubeUrl})`);
  });
}
