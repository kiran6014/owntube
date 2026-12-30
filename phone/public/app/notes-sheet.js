// The notes of the video in the player: a sheet to add one at this moment and to read them.
import { api } from '/js/api.js';
import { h, formatTime } from '/js/ui.js';
import { noteRow, sortNotes } from '/js/notes.js';

/**
 * time: this moment, or null when the player can't tell it (Google Drive);
 * line: { fr, en, loopId } said now, or null; jump(time); onChange() after the notes changed.
 */
export function notesSheet(video, { time, line, jump, onChange }) {
  const dialog = h('dialog', { class: 'sheet notes-sheet', 'aria-label': 'Notes of this video', onclick: (e) => e.target === dialog && dialog.close() });
  const text = h('textarea', { rows: 2, maxlength: 2000, placeholder: 'Write something (optional)…', 'aria-label': 'Note' });
  const error = h('p', { class: 'error', role: 'alert', hidden: true });
  const add = h('button', { class: 'btn primary wide', type: 'submit' }, time === null ? 'Add note' : `Add note at ${formatTime(time)}`);
  const list = h('ul', { class: 'notes' });
  const form = h('form', { class: 'note-new', onsubmit: async (e) => {
    e.preventDefault();
    const said = text.value.trim();
    error.hidden = said || time !== null;
    error.textContent = 'Write something first.';
    if (!error.hidden || add.disabled) return;
    add.disabled = true;
    try {
      video.notes = sortNotes([...(video.notes || []), (await api.addNote(video.id, { text: said, time, line })).note]);
      text.value = '';
      text.blur(); // the keyboard goes, and you see the list
      draw();
      onChange();
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
    }
    add.disabled = false;
  } }, text, error, add);

  function draw() {
    const notes = video.notes || [];
    list.replaceChildren(...(notes.length ? notes.map((n) => noteRow(video, n, {
      jump: time === null ? null : (t) => { dialog.close(); jump(t); },
      onChange: (x) => {
        if (!x) video.notes = video.notes.filter((y) => y !== n);
        draw();
        onChange();
      },
    })) : [h('li', { class: 'muted' }, 'No notes for this video yet.')]));
  }
  draw();
  dialog.append(h('div', { class: 'sheet-body' },
    h('h2', {}, 'Notes'),
    line ? h('p', { class: 'note-line' }, h('span', { lang: 'fr' }, line.fr), line.fr && line.en ? ' ' : '', h('span', { class: 'muted' }, line.en)) : null,
    form, list,
    h('button', { class: 'btn wide', type: 'button', autofocus: true, onclick: () => dialog.close() }, 'Close')));
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}
