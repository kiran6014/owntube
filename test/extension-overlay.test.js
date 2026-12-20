import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'extension');
const manifest = JSON.parse(await fs.readFile(path.join(dir, 'manifest.json'), 'utf8'));
const script = await fs.readFile(path.join(dir, 'youtube-clean.js'), 'utf8');

test('manifest: content script only in YouTube embed frames, version bumped', () => {
  assert.equal(manifest.version, '1.3.0');
  const cs = manifest.content_scripts;
  assert.equal(cs.length, 1);
  assert.deepEqual(cs[0].matches, ['https://www.youtube.com/embed/*', 'https://www.youtube-nocookie.com/embed/*']);
  assert.deepEqual(cs[0].js, ['youtube-clean.js']);
  assert.equal(cs[0].all_frames, true);
  assert.equal(manifest.permissions.includes('storage'), true);
  assert.equal(manifest.host_permissions, undefined); // no new access to any site's data
});

/** Runs the content script against a tiny fake document and chrome.storage. */
function run(stored) {
  const styles = new Map();
  const listeners = [];
  const doc = {
    head: { append: (el) => styles.set(el.id, el) },
    documentElement: { append: (el) => styles.set(el.id, el) },
    getElementById: (id) => styles.get(id) || null,
    createElement: () => ({ id: '', textContent: '', remove() { styles.delete(this.id); } }),
  };
  const chrome = {
    storage: { local: { get: async () => stored }, onChanged: { addListener: (f) => listeners.push(f) } },
  };
  vm.runInNewContext(script, { document: doc, chrome });
  return { styles, listeners };
}

test('overlay CSS is injected by default and hides the YouTube overlay boxes', async () => {
  const { styles } = run({});
  await new Promise((r) => setImmediate(r));
  const css = styles.get('owntube-activity-hide-overlay')?.textContent || '';
  for (const sel of ['.ytp-chrome-top', '.ytp-chrome-bottom', '.ytp-gradient-top', '.ytp-gradient-bottom', '.ytp-pause-overlay', '.ytp-pause-overlay-container', '.ytp-endscreen-content', '.ytp-ce-element', '.ytp-bezel']) {
    assert.ok(css.includes(sel), `${sel} is hidden`);
  }
  assert.match(css, /display:\s*none\s*!important/);
});

test('the popup switch (hideOverlay) turns it off and on again', async () => {
  const { styles, listeners } = run({ hideOverlay: false });
  await new Promise((r) => setImmediate(r));
  assert.equal(styles.has('owntube-activity-hide-overlay'), false);
  listeners[0]({ hideOverlay: { newValue: true } }, 'local');
  assert.equal(styles.has('owntube-activity-hide-overlay'), true);
  listeners[0]({ hideOverlay: { newValue: false } }, 'local');
  assert.equal(styles.has('owntube-activity-hide-overlay'), false);
  listeners[0]({ hideOverlay: { newValue: false } }, 'sync'); // other areas are ignored
});

test('the script reads nothing from the page and sends nothing', () => {
  assert.doesNotMatch(script, /fetch\(|XMLHttpRequest|sendMessage|innerText|textContent\s*\)|location\./);
});
