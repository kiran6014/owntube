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
  assert.equal(manifest.version, '1.7.0');
  const cs = manifest.content_scripts;
  assert.equal(cs.length, 1);
  assert.deepEqual(cs[0].matches, ['https://www.youtube.com/embed/*', 'https://www.youtube-nocookie.com/embed/*']);
  assert.deepEqual(cs[0].js, ['youtube-clean.js']);
  assert.equal(cs[0].all_frames, true);
  assert.equal(manifest.permissions.includes('storage'), true);
  assert.equal(manifest.host_permissions, undefined); // no new access to any site's data
  assert.deepEqual(manifest.optional_host_permissions, ['https://www.google.com/*', '<all_urls>']); // asked only on the parent's own Chrome
});

const css = await fs.readFile(path.join(dir, 'youtube-clean.css'), 'utf8');

test('manifest also injects the CSS file, so the page\'s own security policy cannot block it', () => {
  assert.deepEqual(manifest.content_scripts[0].css, ['youtube-clean.css']);
});

test('CSS: structural rule keeps only the video and the captions; known boxes hidden by name', () => {
  assert.match(css, /\.html5-video-player > :not\(\.html5-video-container\):not\(\.caption-window\):not\(\.ytp-caption-window-container\)/);
  assert.ok(css.includes(':not(.ytp-error)'), 'error messages stay visible');
  for (const sel of ['.ytp-chrome-top', '.ytp-chrome-bottom', '.ytp-gradient-top', '.ytp-gradient-bottom', '.ytp-pause-overlay', '.ytp-pause-overlay-container', '.ytp-endscreen-content', '.ytp-ce-element', '.ytp-bezel', '.ytp-title', '.ytp-suggested-action', '.ytp-cards-teaser', '.ytp-watermark', '.ytp-videowall-still', '.ytp-impression-link', '.ytp-youtube-button', '[class*="ytp-ce-"]', '[class*="ytp-endscreen"]']) {
    assert.ok(css.includes(sel), `${sel} is hidden`);
  }
  // Every rule is tied to the switch on <html>, so the popup checkbox can turn it all off.
  const blocks = css.replace(/\/\*[\s\S]*?\*\//g, '').split('}').map((b) => b.trim()).filter(Boolean);
  for (const b of blocks) assert.ok(b.split('{')[0].split(',').every((x) => x.trim().startsWith('html[data-owntube-hide="1"]')), `gated: ${b.slice(0, 60)}`);
  assert.match(css, /display:\s*none\s*!important/);
});

/** Runs the content script against a tiny fake document and chrome. */
function run(stored) {
  const attrs = new Map();
  const listeners = [];
  const messages = [];
  const root = { setAttribute: (k, v) => attrs.set(k, v), removeAttribute: (k) => attrs.delete(k), getAttribute: (k) => attrs.get(k) ?? null };
  const doc = { documentElement: root, querySelector: () => null, getElementById: () => null };
  const written = {};
  const chrome = {
    storage: { local: { get: async () => stored, set: async (o) => Object.assign(written, o) }, onChanged: { addListener: (f) => listeners.push(f) } },
    runtime: { onMessage: { addListener: (f) => messages.push(f) } },
  };
  class MutationObserver {
    observe() {}
  }
  vm.runInNewContext(script, { document: doc, chrome, MutationObserver, location: { origin: 'https://www.youtube-nocookie.com', pathname: '/embed/x' }, getComputedStyle: () => ({}) });
  return { attrs, listeners, written, messages };
}

test('the switch is set on <html> by default and follows the popup checkbox (hideOverlay)', async () => {
  const { attrs, listeners } = run({});
  assert.equal(attrs.get('data-owntube-hide'), '1', 'on from the first moment');
  await new Promise((r) => setImmediate(r));
  assert.equal(attrs.get('data-owntube-hide'), '1');
  const off = run({ hideOverlay: false });
  await new Promise((r) => setImmediate(r));
  assert.equal(off.attrs.has('data-owntube-hide'), false);
  off.listeners[0]({ hideOverlay: { newValue: true } }, 'local');
  assert.equal(off.attrs.get('data-owntube-hide'), '1');
  off.listeners[0]({ hideOverlay: { newValue: false } }, 'local');
  assert.equal(off.attrs.has('data-owntube-hide'), false);
  off.listeners[0]({ hideOverlay: { newValue: true } }, 'sync'); // other areas are ignored
  assert.equal(off.attrs.has('data-owntube-hide'), false);
  assert.ok(listeners.length);
});

test('each frame it starts in is counted for the popup diagnostic', async () => {
  const { written } = run({ overlayFrames: 4 });
  await new Promise((r) => setImmediate(r));
  assert.equal(written.overlayFrames, 5);
  assert.ok(Date.now() - written.overlayAt < 5000);
});

test('frames without a player stay silent when the popup asks what the player contains', () => {
  const { messages } = run({});
  let answered = false;
  messages[0]({ type: 'owntube-inspect' }, {}, () => (answered = true));
  assert.equal(answered, false);
});

test('the script sends nothing anywhere and reads no text from the page', () => {
  assert.doesNotMatch(script, /fetch\(|XMLHttpRequest|sendMessage|WebSocket|sendBeacon|innerText|textContent|innerHTML|outerHTML|cookie/);
});
