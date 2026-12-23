// Reads the subtitles that are part of the picture (French across the top,
// English across the bottom) for each loop, as the answers of the loop
// dictation. Everything stays on this computer and is free: you share this
// browser tab once, Owntube plays each loop, takes the two strips of the
// picture and reads them with Tesseract (served by Owntube itself). You check
// the result before it is saved. Needs Chrome or Edge on a computer.
import { api } from './api.js';
import { h, toast, formatTime } from './ui.js';
import { createPlayer } from './player.js';
import { refresh } from './state.js';
import { answerOf } from './test-core.js';

/** Share of the picture's height that holds each subtitle line. */
const STRIP = 0.175;
/** Seconds into a loop when the picture is read (the slide of the loop before can linger). */
const readAt = (loop) => loop.a + Math.min(2, (loop.b - loop.a) * 0.6);

export const canReadScreen = () => Boolean(navigator.mediaDevices?.getDisplayMedia);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Subtitles have no "|": the reader means a capital I.
const clean = (text) => String(text || '').replace(/\|/g, 'I').replace(/\s+/g, ' ').trim().slice(0, 500);

async function makeReader() {
  const { default: Tesseract } = await import('/vendor/ocr/tesseract.esm.min.js');
  const worker = (lang) => Tesseract.createWorker(lang, 1, { workerPath: '/vendor/ocr/worker.min.js', corePath: '/vendor/ocr/core', langPath: '/vendor/ocr/lang', workerBlobURL: false });
  const fr = await worker('fra');
  const en = await worker('eng');
  return { fr, en, close: () => Promise.all([fr.terminate(), en.terminate()]) };
}

/** Cuts the top or bottom strip of the player out of a frame of the shared tab. */
function strip(frame, rect, bottom) {
  const sx = frame.videoWidth / window.innerWidth;
  const sy = frame.videoHeight / window.innerHeight;
  if (Math.abs(sx - sy) / sx > 0.03) throw new Error('Share this Owntube tab (not a window or the whole screen).');
  const height = rect.height * STRIP;
  const c = document.createElement('canvas');
  c.width = Math.round(rect.width * sx * 2);
  c.height = Math.round(height * sy * 2);
  c.getContext('2d').drawImage(frame, rect.left * sx, (bottom ? rect.bottom - height : rect.top) * sy, rect.width * sx, height * sy, 0, 0, c.width, c.height);
  return c;
}

/** Opens the reading screen over the page. onDone() runs after saving. */
export function readSubtitles(video, onDone) {
  const loops = [...(video.loops || [])].sort((x, y) => x.a - y.a);
  let player = null;
  let stream = null;
  let reader = null;
  let stopped = false;

  const stage = h('div', { class: 'test-player' });
  const box = h('div', { class: 'ocr-frame' }, stage);
  const status = h('p', { role: 'status' }, 'When you press Start, the browser asks what to share: choose this tab. Keep the tab in front until it finishes.');
  const startBtn = h('button', { class: 'btn primary', type: 'button', onclick: () => start() }, '📷 Start');
  const closeBtn = h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Cancel');
  const results = h('ol', { class: 'ocr-results' });
  const actions = h('div', { class: 'controls' }, startBtn, closeBtn);
  const onlyMissing = h('input', { type: 'checkbox' });
  const option = h('label', { class: 'switch' }, onlyMissing, 'Only loops without saved text');
  const screen = h('div', { class: 'ocr-screen', role: 'dialog', 'aria-label': 'Read subtitles from the screen' },
    h('h2', {}, `📷 Read subtitles: ${video.title}`), status, option, actions, box, results);
  document.body.append(screen);

  function stopCapture() {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    player?.destroy();
    player = null;
    reader?.close().catch(() => {});
    reader = null;
  }

  function close() {
    stopped = true;
    stopCapture();
    window.removeEventListener('hashchange', close);
    screen.remove();
  }
  window.addEventListener('hashchange', close);

  async function start() {
    const todo = loops.filter((l) => !onlyMissing.checked || !l.fr);
    if (!todo.length) {
      status.textContent = 'Every loop already has saved text.';
      return;
    }
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include' });
    } catch {
      status.textContent = 'The tab was not shared, so nothing could be read. Press Start to try again.';
      return;
    }
    startBtn.disabled = true;
    option.hidden = true;
    try {
      status.textContent = 'Getting ready…';
      const frame = h('video', { muted: true, playsInline: true });
      frame.srcObject = stream;
      await frame.play();
      reader = await makeReader();
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('The video did not start.')), 20000);
        player = createPlayer(stage, video, {
          startAt: Math.max(0, todo[0].a - 4),
          ownControls: true,
          subtitles: false,
          sound: { muted: true, volume: 100 },
          onReady: () => { clearTimeout(timer); resolve(); },
          onError: (message) => { clearTimeout(timer); reject(new Error(message)); },
        });
      });
      if (player.element) player.element.muted = true;
      const rows = [];
      for (const [i, loop] of todo.entries()) {
        if (stopped) return;
        status.textContent = `Reading loop ${i + 1} of ${todo.length}…`;
        const at = readAt(loop);
        // The first loop gets a longer run-up: YouTube shows the title over the top for a moment.
        player.seek(Math.max(0, at - (i ? 1.2 : 4)));
        player.play();
        const began = Date.now();
        await sleep(300);
        while (!stopped && !(player.getTime() >= at && player.getTime() < at + 2)) {
          if (Date.now() - began > 20000) throw new Error('The video stopped playing. Keep this tab in front and try again.');
          await sleep(80);
        }
        if (stopped) return;
        await sleep(150); // the shared picture arrives a moment late
        box.scrollIntoView({ block: 'nearest' });
        const rect = box.getBoundingClientRect();
        const top = strip(frame, rect, false);
        const bottom = strip(frame, rect, true);
        const fr = (await reader.fr.recognize(top)).data;
        const en = (await reader.en.recognize(bottom)).data;
        rows.push({ loop, top: top.toDataURL('image/png'), bottom: bottom.toDataURL('image/png'), fr: { text: clean(fr.text), sure: fr.confidence }, en: { text: clean(en.text), sure: en.confidence } });
      }
      if (stopped) return;
      stopCapture();
      review(rows);
    } catch (err) {
      stopCapture();
      if (stopped) return;
      status.textContent = err.message;
      startBtn.disabled = false;
      option.hidden = false;
    }
  }

  function review(rows) {
    box.hidden = true;
    option.hidden = true;
    status.textContent = 'Compare each line with its picture and correct mistakes. Yellow boxes are less certain. Nothing is saved until you press Save.';
    const fields = rows.map((r) => {
      const before = answerOf(r.loop);
      const area = (lang, read, was) => {
        const el = h('textarea', { rows: 2, lang, 'aria-label': `${lang === 'fr' ? 'French' : 'English'} at ${formatTime(r.loop.a)}`, class: !read.text || read.sure < 80 ? 'unsure' : '' });
        el.value = read.text || was; // nothing read: keep what there was
        return el;
      };
      const fr = area('fr', r.fr, before.fr);
      const en = area('en', r.en, before.en);
      results.append(h('li', {},
        h('span', { class: 'muted' }, `${formatTime(r.loop.a)}–${formatTime(r.loop.b)}`),
        h('img', { src: r.top, alt: 'Top of the picture' }), fr,
        h('img', { src: r.bottom, alt: 'Bottom of the picture' }), en));
      return { loop: r.loop, fr, en };
    });
    const save = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
      save.disabled = true;
      try {
        for (const f of fields) await api.updateLoop(video.id, f.loop.id, { fr: f.fr.value.trim(), en: f.en.value.trim() });
        await refresh();
        toast(`Saved the text of ${fields.length} loop(s).`);
        close();
        onDone();
      } catch (err) {
        save.disabled = false;
        toast(err.message, 'error');
      }
    } }, 'Save');
    actions.replaceChildren(save, closeBtn);
  }
}
