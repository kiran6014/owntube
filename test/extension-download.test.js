import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server.js';
import { login } from './helpers.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Reads a .zip through its directory at the end, as unzip programs do. */
function unzip(buf) {
  const end = buf.lastIndexOf('PK\x05\x06', undefined, 'latin1');
  const files = new Map();
  let at = buf.readUInt32LE(end + 16);
  for (let i = 0; i < buf.readUInt16LE(end + 10); i += 1) {
    assert.equal(buf.toString('latin1', at, at + 4), 'PK\x01\x02');
    const size = buf.readUInt32LE(at + 20);
    const nameLength = buf.readUInt16LE(at + 28);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLength);
    assert.equal(buf.toString('latin1', local, local + 4), 'PK\x03\x04');
    const from = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    files.set(name, inflateRawSync(buf.subarray(from, from + size)));
    at += 46 + nameLength;
  }
  return files;
}

test('Settings › Download extension: the whole folder as a zip, for the parent only', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-zip-'));
  const { app } = await createApp({ dataDir: dir, verifyLinks: false, log: { log() {} } });
  const server = await new Promise((res) => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const cookie = await login(base);
    const J = { cookie, 'Content-Type': 'application/json' };
    const { version } = JSON.parse(await fs.readFile(path.join(root, 'extension', 'manifest.json'), 'utf8'));
    assert.deepEqual(await (await fetch(`${base}/api/admin/extension/version`, { headers: { cookie } })).json(), { version });
    const r = await fetch(`${base}/api/admin/extension/download`, { headers: { cookie } });
    assert.equal(r.headers.get('content-type'), 'application/zip');
    assert.match(r.headers.get('content-disposition'), new RegExp(`owntube-extension-${version}\\.zip`));
    const files = unzip(Buffer.from(await r.arrayBuffer()));
    const wanted = (await fs.readdir(path.join(root, 'extension'), { recursive: true, withFileTypes: true })).filter((f) => f.isFile());
    assert.equal(files.size, wanted.length);
    for (const name of ['manifest.json', 'background.js', 'presence.html', 'icons/icon128.png']) {
      assert.ok(files.get(`owntube-extension/${name}`)?.equals(await fs.readFile(path.join(root, 'extension', name))), name);
    }

    await fetch(`${base}/api/admin/users`, { method: 'POST', headers: J, body: JSON.stringify({ name: 'Maya', email: 'maya@example.com', password: 'maya-pass-1' }) });
    const kid = await login(base, { email: 'maya@example.com', password: 'maya-pass-1' });
    assert.equal((await fetch(`${base}/api/admin/extension/download`, { headers: { cookie: kid } })).status, 403);
    assert.equal((await fetch(`${base}/api/admin/extension/download`, { redirect: 'manual' })).ok, false);
  } finally {
    server.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('the container image holds the extension folder, so the download works there too', async () => {
  assert.match(await fs.readFile(path.join(root, 'Dockerfile'), 'utf8'), /^COPY extension \.\/extension$/m);
});
