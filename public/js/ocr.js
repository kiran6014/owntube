// Reads the subtitles that are part of the picture (French across the top,
// English across the bottom). Everything stays on this computer and is free:
// you share this browser tab once, each loop is played muted, the two strips of
// the picture are read with Tesseract (served by Owntube itself). Needs Chrome
// or Edge on a computer.
import { h } from './ui.js';
import { createPlayer } from './player.js';

/** Share of the picture's height that holds each subtitle line. */
const STRIP = 0.175;
/** A line read with less certainty than this is not kept. */
const SURE = 60;
/** Seconds into a loop when the picture is read (the slide of the loop before can linger). */
const readAt = (loop) => loop.a + Math.min(2, (loop.b - loop.a) * 0.6);

export const canReadScreen = () => Boolean(navigator.mediaDevices?.getDisplayMedia);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Subtitles have no "|": the reader means a capital I.
const clean = (text) => String(text || '').replace(/\|/g, 'I').replace(/\s+/g, ' ').trim().slice(0, 500);
const kept = ({ text, confidence }) => (confidence >= SURE && /\p{L}.*\p{L}/u.test(text) ? clean(text) : '');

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

/**
 * Asks for the tab once. Returns { alive(), readVideo(), close() }. Throws when
 * the tab is not shared. Call it from a click.
 */
export async function startCapture() {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include' });
  const frame = h('video', { muted: true, playsInline: true });
  frame.srcObject = stream;
  let player = null;
  let reader = null;
  const alive = () => stream.getTracks().some((t) => t.readyState === 'live');

  function close() {
    stream.getTracks().forEach((t) => t.stop());
    player?.destroy();
    player = null;
    reader?.close().catch(() => {});
    reader = null;
  }

  /**
   * Plays each loop of `video` in `stage` (inside `box`, which is 16:9 and
   * wholly on screen) and returns [{ loop, fr, en }]; a line that could not be
   * read well is ''.
   */
  async function readVideo(video, { box, stage, onProgress, stopped }) {
    const loops = [...(video.loops || [])].sort((x, y) => x.a - y.a);
    await frame.play();
    reader ||= await makeReader();
    player?.destroy();
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('The video did not start.')), 20000);
      player = createPlayer(stage, video, {
        startAt: Math.max(0, loops[0].a - 4),
        ownControls: true,
        subtitles: false,
        sound: { muted: true, volume: 100 },
        onReady: () => { clearTimeout(timer); resolve(); },
        onError: (message) => { clearTimeout(timer); reject(new Error(message)); },
      });
    });
    if (player.element) player.element.muted = true;
    const rows = [];
    for (let i = 0; i < loops.length && !stopped(); ) {
      // A hidden tab is not drawn: wait until you are back.
      if (document.hidden) {
        await sleep(500);
        continue;
      }
      if (!alive()) throw new Error('Sharing was stopped.');
      const loop = loops[i];
      const at = readAt(loop);
      onProgress(i + 1, loops.length);
      // The first loop gets a longer run-up: YouTube shows the title over the top for a moment.
      player.seek(Math.max(0, at - (i ? 1.2 : 4)));
      player.play();
      const began = Date.now();
      await sleep(300);
      while (!stopped() && !document.hidden && !(player.getTime() >= at && player.getTime() < at + 2)) {
        if (Date.now() - began > 20000) throw new Error('The video stopped playing.');
        await sleep(80);
      }
      await sleep(150); // the shared picture arrives a moment late
      if (stopped()) break;
      if (document.hidden) continue; // read this loop again
      const rect = box.getBoundingClientRect();
      const top = strip(frame, rect, false);
      const bottom = strip(frame, rect, true);
      const fr = kept((await reader.fr.recognize(top)).data);
      const en = kept((await reader.en.recognize(bottom)).data);
      rows.push({ loop, fr, en });
      i += 1;
    }
    player?.destroy();
    player = null;
    return rows;
  }

  return { alive, readVideo, close };
}
