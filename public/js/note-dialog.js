// The window for a new note: the picture of the video, where you drag over the part
// to keep, the text, and Save picture or Time only. It works over a full-screen video.
import { formatTime, h } from './ui.js';
import { SIZES, savedSize } from './capture.js';

/**
 * canvas: the picture, or null (then `why` says why there is none; it may be an element).
 * save({ text, part, size, picture }) keeps the note; when it fails the window stays open.
 * Resolves when the window closes.
 */
export function noteDialog({ canvas, why = null, time, line, size, save }) {
  const whole = { x: 0, y: 0, w: 1, h: 1 };
  let part = whole;
  const text = h('textarea', { rows: 2, maxlength: 2000, placeholder: 'Write something (optional)…', 'aria-label': 'Note' });
  const error = h('p', { class: 'error', role: 'alert', hidden: true });
  const info = h('span', { class: 'muted small snip-info', role: 'status' });
  const sizes = h('select', { 'aria-label': 'Picture size', onchange: () => drawPart() }, SIZES.map(([v, t]) => h('option', { value: v, selected: v === size }, t)));
  const frame = h('div', { class: 'snip-part', hidden: true });
  const stage = canvas && h('div', { class: 'snip-stage', title: 'Drag over the part you want' }, canvas, frame);

  function drawPart() {
    if (!canvas) return;
    frame.hidden = part === whole;
    Object.assign(frame.style, { left: `${part.x * 100}%`, top: `${part.y * 100}%`, width: `${part.w * 100}%`, height: `${part.h * 100}%` });
    const s = savedSize(canvas, sizes.value, part);
    info.textContent = `${part === whole ? 'Whole picture. Drag over it to keep only a part' : 'Selected part'} · ${s.width} × ${s.height}`;
  }
  if (stage) {
    let from = null;
    const at = (e) => {
      const r = canvas.getBoundingClientRect();
      const share = (v) => Math.min(1, Math.max(0, v));
      return { x: share((e.clientX - r.left) / r.width), y: share((e.clientY - r.top) / r.height) };
    };
    stage.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault(); // the text box keeps the cursor
      from = at(e);
      stage.setPointerCapture(e.pointerId);
    });
    stage.addEventListener('pointermove', (e) => {
      if (!from) return;
      const to = at(e);
      const next = { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), w: Math.abs(to.x - from.x), h: Math.abs(to.y - from.y) };
      part = next.w < 0.02 || next.h < 0.02 ? whole : next; // a click takes the whole picture again
      drawPart();
    });
    const end = (e) => {
      if (from && e.type === 'pointerup') {
        const to = at(e);
        if (Math.abs(to.x - from.x) < 0.02 || Math.abs(to.y - from.y) < 0.02) part = whole;
        drawPart();
      }
      from = null;
    };
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);
  }

  const dialog = h('dialog', { class: 'dialog snip', 'aria-label': 'New note' });
  const main = h('button', { class: 'btn primary', type: 'submit' }, canvas ? 'Save picture' : 'Save note');
  const only = canvas ? h('button', { class: 'btn', type: 'button', onclick: () => keep(false) }, time === null ? 'Text only' : '⏱ Time only') : null;
  async function keep(picture) {
    if (main.disabled) return;
    if (!picture && time === null && !text.value.trim()) {
      error.textContent = 'Write something first.';
      error.hidden = false;
      return text.focus();
    }
    main.disabled = true;
    if (only) only.disabled = true;
    error.hidden = true;
    main.textContent = picture ? 'Saving to OneDrive…' : 'Saving…';
    try {
      await save({ text: text.value.trim(), part, size: sizes.value, picture });
      dialog.close();
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
      main.disabled = false;
      if (only) only.disabled = false;
      main.textContent = canvas ? 'Try again' : 'Save note';
    }
  }
  text.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    keep(Boolean(canvas));
  });
  dialog.append(h('form', { class: 'dialog-body', onsubmit: (e) => { e.preventDefault(); keep(Boolean(canvas)); } },
    h('header', { class: 'dialog-header' }, h('h2', {}, time === null ? 'New note' : `Note at ${formatTime(time)}`), h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: () => dialog.close() }, '✕')),
    stage, canvas ? h('div', { class: 'snip-row' }, info, sizes) : why ? h('p', { class: 'notice' }, why) : null,
    line ? h('p', { class: 'note-line' }, h('span', { lang: 'fr' }, line.fr), ' ', h('span', { class: 'muted' }, line.en)) : null,
    text, error,
    h('footer', { class: 'dialog-footer' }, h('button', { class: 'btn', type: 'button', onclick: () => dialog.close() }, 'Cancel'), only, main)));
  drawPart();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve();
    });
    document.body.append(dialog);
    dialog.showModal();
    text.focus();
  });
}
