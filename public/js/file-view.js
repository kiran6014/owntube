// Shows one picture or PDF of a playlist (`kind` 'image' or 'pdf'). Used by the
// website (file-page.js) and by the phone app.
//  - Uploaded picture: fitted to the frame; a tap shows it larger, to move around in.
//  - Uploaded PDF: drawn page by page with pdf.js, which Owntube serves itself, so
//    it works the same on iPhone and iPad (Safari shows only the first page of an
//    embedded PDF). The page you were on is remembered in this browser.
//  - Google Drive: Drive's own preview, which other sites can't control.
import { h, prefs, fileUrl } from './ui.js';

const MISSING = 'This file is not on the server. After restoring a backup, the parent can add it again: in the playlist, press ✎ and choose “Replace the file”.';
const MAX_PIXELS = 16_000_000; // iPhones draw nothing on a larger canvas
const ZOOMS = [1, 1.25, 1.5, 2, 3];

let pdfjs = null;
function loadPdfJs() {
  pdfjs ||= import('/vendor/pdf/pdf.min.mjs').then(
    (lib) => {
      lib.GlobalWorkerOptions.workerSrc = '/vendor/pdf/pdf.worker.min.mjs';
      return lib;
    },
    (err) => {
      pdfjs = null;
      throw err;
    },
  );
  return pdfjs;
}

/** Opens a PDF from { url } or { data }. */
export async function openPdf(source) {
  const lib = await loadPdfJs();
  return lib.getDocument({ ...source, cMapUrl: '/vendor/pdf/cmaps/', cMapPacked: true, standardFontDataUrl: '/vendor/pdf/standard_fonts/', wasmUrl: '/vendor/pdf/wasm/', iccUrl: '/vendor/pdf/iccs/' }).promise;
}

/** Draws a page `width` CSS pixels wide. Resolves when done; cancel() stops it. */
export function drawPage(page, canvas, width, density = window.devicePixelRatio || 1) {
  const base = page.getViewport({ scale: 1 });
  let scale = (width / base.width) * density;
  scale = Math.min(scale, Math.sqrt(MAX_PIXELS / (base.width * base.height)));
  const viewport = page.getViewport({ scale });
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  return page.render({ canvas, viewport });
}

/** → { el, step(±1): did it turn a page?, destroy() } */
export function fileView(item) {
  if (item.source === 'drive') return driveView(item);
  return item.kind === 'pdf' ? pdfView(item) : imageView(item);
}

function driveView(item) {
  const iframe = h('iframe', { src: `https://drive.google.com/file/d/${encodeURIComponent(item.driveId)}/preview`, title: item.title, allow: 'fullscreen', allowfullscreen: true, referrerpolicy: 'strict-origin-when-cross-origin' });
  return { el: h('div', { class: 'file-view drive' }, iframe), step: () => false, destroy: () => iframe.remove() };
}

function imageView(item) {
  const img = h('img', { src: fileUrl(item), alt: item.title });
  const btn = h('button', { class: 'file-image', type: 'button', 'aria-pressed': 'false', title: 'Larger or smaller', 'aria-label': `${item.title}: show larger or smaller`, onclick: () => {
    btn.setAttribute('aria-pressed', String(el.classList.toggle('large')));
  } }, img);
  const el = h('div', { class: 'file-view image' }, btn);
  img.addEventListener('error', () => el.replaceChildren(h('p', { class: 'file-error', role: 'alert' }, MISSING)));
  return { el, step: () => false, destroy() {} };
}

function pdfView(item) {
  const key = `page:${item.id}`;
  let doc = null;
  let at = prefs.get(key, 1);
  let zoom = 1;
  let task = null;
  let turn = 0; // the latest drawing asked for
  let destroyed = false;
  let drawnWidth = 0;

  const canvas = h('canvas', { role: 'img' });
  const sheet = h('div', { class: 'pdf-sheet', tabindex: 0 }, canvas);
  const note = h('p', { class: 'file-error', role: 'status' }, 'Opening…');
  const count = h('span', { class: 'pdf-count', 'aria-live': 'polite' });
  const tool = (text, label, fn) => h('button', { class: 'btn small', type: 'button', title: label, 'aria-label': label, disabled: true, onclick: fn }, text);
  const prev = tool('‹', 'Previous page', () => step(-1));
  const next = tool('›', 'Next page', () => step(1));
  const smaller = tool('−', 'Smaller', () => setZoom(-1));
  const larger = tool('＋', 'Larger', () => setZoom(1));
  const bar = h('div', { class: 'pdf-bar' }, prev, count, next, h('span', { class: 'pdf-gap' }), smaller, larger, h('a', { class: 'btn small', href: fileUrl(item), target: '_blank', rel: 'noopener', title: 'Open the PDF by itself, to print or save it' }, '↗ Open'));
  const el = h('div', { class: 'file-view pdf' }, bar, sheet, note);

  async function draw() {
    if (!doc || destroyed) return;
    const mine = (turn += 1);
    task?.cancel();
    count.textContent = `${at} / ${doc.numPages}`;
    canvas.setAttribute('aria-label', `${item.title}, page ${at} of ${doc.numPages}`);
    prev.disabled = at <= 1;
    next.disabled = at >= doc.numPages;
    smaller.disabled = zoom === ZOOMS[0];
    larger.disabled = zoom === ZOOMS.at(-1);
    drawnWidth = sheet.clientWidth;
    const width = Math.max(200, drawnWidth) * zoom;
    canvas.style.width = `${width}px`;
    try {
      const page = await doc.getPage(at);
      if (mine !== turn || destroyed) return;
      task = drawPage(page, canvas, width);
      await task.promise;
      if (mine === turn) note.hidden = true;
    } catch (err) {
      if (mine !== turn || destroyed || err?.name === 'RenderingCancelledException') return;
      note.hidden = false;
      note.textContent = 'This page could not be shown. Try “Open”.';
    }
  }
  function step(dir) {
    const to = at + dir;
    if (!doc || to < 1 || to > doc.numPages) return false;
    at = to;
    prefs.set(key, at);
    sheet.scrollTo(0, 0);
    draw();
    return true;
  }
  function setZoom(dir) {
    zoom = ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(zoom) + dir))];
    draw();
  }
  let resizing = null;
  const watcher = new ResizeObserver(() => {
    clearTimeout(resizing);
    resizing = setTimeout(() => Math.abs(sheet.clientWidth - drawnWidth) > 1 && draw(), 150);
  });
  watcher.observe(sheet);

  openPdf({ url: fileUrl(item) }).then(
    (d) => {
      if (destroyed) return d.loadingTask.destroy();
      doc = d;
      at = Math.min(Math.max(1, Number(at) || 1), d.numPages);
      return draw();
    },
    (err) => {
      if (destroyed) return;
      note.setAttribute('role', 'alert');
      note.textContent = err?.status === 404 ? MISSING : err?.name === 'PasswordException' ? 'This PDF is locked with a password. Press “Open” to type it.' : 'This PDF could not be opened. Try “Open”, or check your connection.';
    },
  );
  return {
    el,
    step,
    destroy() {
      destroyed = true;
      clearTimeout(resizing);
      watcher.disconnect();
      task?.cancel();
      doc?.loadingTask.destroy();
    },
  };
}
