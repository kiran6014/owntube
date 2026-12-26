// Pictures, PDFs and audio files in a playlist: the dialog that adds them (upload
// one or many, or a Google Drive link) and the one that edits them.
import { api, uploadForm } from './api.js';
import { state, refresh, playlistById, isChild } from './state.js';
import { h, toast, openModal, formDialog, formatBytes, KIND_ICON, KIND_LABEL } from './ui.js';
import { openPdf, drawPage } from './file-view.js';

// The server has the final say (lib/files.js).
const KIND_OF = { jpg: 'image', jpeg: 'image', png: 'image', gif: 'image', webp: 'image', pdf: 'pdf', mp3: 'audio', m4a: 'audio', aac: 'audio', wav: 'audio', ogg: 'audio', oga: 'audio', opus: 'audio', flac: 'audio' };
const kindOf = (name) => KIND_OF[(name.match(/\.([^.]+)$/) || [])[1]?.toLowerCase()] || null;
const ACCEPT = Object.keys(KIND_OF).map((e) => `.${e}`).join(',');
const TYPES_TEXT = 'Pictures (JPG, PNG, GIF, WebP), PDF, and audio (MP3, M4A, AAC, WAV, OGG, Opus, FLAC)';

function problemOf(file) {
  if (!kindOf(file.name)) return /\.(heic|heif)$/i.test(file.name) ? 'iPhone HEIC photo: save it as JPG first' : 'Not a picture, PDF or audio file';
  if (!file.size) return 'This file is empty';
  if (file.size > state.maxFileMb * 1024 * 1024) return `${formatBytes(file.size)}: over the ${state.maxFileMb} MB limit`;
  return null;
}

const toJpeg = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));
const THUMB_WIDTH = 480;

/** A small preview (picture, first PDF page) or the length (audio), made in the browser. Best effort. */
async function readMeta(file) {
  const kind = kindOf(file.name);
  const canvas = document.createElement('canvas');
  const url = URL.createObjectURL(file);
  const work = async () => {
    if (kind === 'audio') {
      const el = new Audio();
      el.preload = 'metadata';
      await new Promise((resolve, reject) => Object.assign(el, { onloadedmetadata: resolve, onerror: reject, src: url }));
      return { duration: Number.isFinite(el.duration) ? el.duration : null };
    }
    if (kind === 'image') {
      const img = new Image();
      img.src = url;
      await img.decode();
      canvas.width = Math.min(THUMB_WIDTH, img.naturalWidth);
      canvas.height = Math.max(1, Math.round((canvas.width * img.naturalHeight) / img.naturalWidth));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; // see-through pictures
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    } else {
      const doc = await openPdf({ url });
      try {
        await drawPage(await doc.getPage(1), canvas, THUMB_WIDTH, 1).promise;
      } finally {
        doc.loadingTask.destroy();
      }
    }
    return { thumbnail: await toJpeg(canvas) };
  };
  try {
    return await Promise.race([work(), new Promise((resolve) => setTimeout(() => resolve({}), 10000))]);
  } catch {
    return {}; // the server checks the file; without a preview an icon is shown
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function formOf(file, fields) {
  const meta = await readMeta(file);
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  if (meta.duration) form.append('duration', String(meta.duration));
  if (meta.thumbnail) form.append('thumbnail', meta.thumbnail, 'thumbnail.jpg');
  form.append('file', file);
  return form;
}

/** Adds pictures, PDFs or audio to a playlist. `files`: already chosen (dropped on the page). */
export async function addFilesDialog(playlistId, files = []) {
  const canUpload = !isChild(); // children add links only
  let tab = canUpload ? 'upload' : 'drive';
  let rows = []; // { file, el, problem, done }
  let closed = false;
  let busy = false;
  let xhr = null;
  let added = 0;

  const picker = h('input', { type: 'file', multiple: true, accept: ACCEPT, onchange: () => { choose([...picker.files]); picker.value = ''; } });
  const drop = h('label', { class: 'drop-zone' }, h('b', {}, 'Choose files'), h('span', {}, ' or drop them here'), picker);
  const list = h('ul', { class: 'file-list' });
  const url = h('input', { type: 'url', inputmode: 'url', placeholder: 'https://drive.google.com/file/d/…', maxlength: 1000 });
  const kind = h('select', {}, h('option', { value: '' }, 'Find out from the file name'), Object.entries(KIND_LABEL).map(([v, l]) => h('option', { value: v }, `${KIND_ICON[v]} ${l}`)));
  const title = h('input', { type: 'text', maxlength: 200, placeholder: 'The file’s name' });
  const about = h('textarea', { rows: 2, maxlength: 2000, placeholder: 'e.g. Read page 3, then answer the questions' });
  const error = h('p', { class: 'error', role: 'alert', hidden: true });
  const submit = h('button', { class: 'btn primary', type: 'submit' }, 'Add to playlist');
  const tabs = h('div', { class: 'tabs', role: 'tablist', hidden: !canUpload });
  const panels = {
    upload: h('section', { class: 'tab-panel' }, drop, h('p', { class: 'hint' }, `${TYPES_TEXT}. Up to ${state.maxFileMb} MB each.`), list),
    drive: h(
      'section',
      { class: 'tab-panel' },
      h('label', { class: 'field' }, h('span', {}, 'Google Drive link'), url),
      h('p', { class: 'hint' }, 'In Drive: right-click the file › Share › General access › ', h('b', {}, 'Anyone with the link'), ' › Copy link. Audio from Drive plays in Drive’s own player, without speed or loops; upload the file to get those.'),
      h('div', { class: 'field-row' }, h('label', { class: 'field' }, h('span', {}, 'Title ', h('small', {}, '(optional)')), title), h('label', { class: 'field' }, h('span', {}, 'What it is'), kind)),
    ),
  };

  const fail = (message) => {
    error.hidden = !message;
    error.textContent = message || '';
  };
  function draw() {
    tabs.replaceChildren(...[['upload', 'Upload files'], ['drive', 'Google Drive link']].map(([k, label]) => h('button', { class: 'tab', type: 'button', role: 'tab', 'aria-selected': String(k === tab), disabled: busy, onclick: () => { tab = k; fail(); draw(); } }, label)));
    for (const [k, el] of Object.entries(panels)) el.hidden = k !== tab;
    for (const el of [picker, submit]) el.disabled = busy;
    submit.textContent = busy ? 'Adding…' : 'Add to playlist';
  }
  function choose(chosen) {
    if (busy) return;
    fail();
    for (const file of chosen) {
      if (rows.some((r) => r.file.name === file.name && r.file.size === file.size)) continue;
      const row = { file, problem: problemOf(file), status: h('span', { class: 'file-status' }) };
      row.status.textContent = row.problem || formatBytes(file.size);
      row.el = h('li', { class: row.problem ? 'bad' : '' }, h('span', { 'aria-hidden': 'true' }, KIND_ICON[kindOf(file.name)] || '⚠'), h('span', { class: 'file-name' }, file.name), row.status, h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Take ${file.name} off the list`, onclick: () => { if (busy) return; rows = rows.filter((r) => r !== row); row.el.remove(); } }, '✕'));
      rows.push(row);
      list.append(row.el);
    }
  }
  for (const type of ['dragover', 'dragleave', 'drop']) {
    drop.addEventListener(type, (e) => {
      e.preventDefault();
      e.stopPropagation();
      drop.classList.toggle('over', type === 'dragover');
      if (type === 'drop') choose([...e.dataTransfer.files]);
    });
  }

  async function upload() {
    const todo = rows.filter((r) => !r.done && !r.problem);
    if (!todo.length) return fail(rows.length ? 'None of these files can be added.' : 'Choose one or more files first.');
    for (const row of todo) {
      if (closed) return;
      try {
        row.status.textContent = 'Preparing…';
        const form = await formOf(row.file, { playlistId, about: about.value });
        if (closed) return;
        await uploadForm('/api/files/upload', form, (now, total) => { row.status.textContent = now < total ? `${Math.round((now / total) * 100)} %` : 'Checking…'; }, (x) => (xhr = x));
        row.done = true;
        added += 1;
        row.el.className = 'ok';
        row.status.textContent = '✓ Added';
      } catch (err) {
        if (closed) return;
        row.el.className = 'bad';
        row.status.textContent = err.message;
      }
    }
    return rows.every((r) => r.done) || fail(`${added} added. The files marked in red were not.`);
  }
  async function link() {
    if (!url.value.trim()) return fail('Paste a Google Drive link first.');
    try {
      const r = await api.addDriveFile({ playlistId, url: url.value.trim(), kind: kind.value, title: title.value.trim(), about: about.value });
      added += 1;
      if (r.warning) toast(r.warning, 'warn', 8000);
      return true;
    } catch (err) {
      return fail(err.message);
    }
  }

  const done = openModal((close) =>
    h(
      'form',
      {
        class: 'dialog-body files-dialog',
        novalidate: true,
        onsubmit: async (e) => {
          e.preventDefault();
          if (busy) return;
          fail();
          busy = true;
          draw();
          const ok = await (tab === 'upload' ? upload() : link());
          busy = false;
          draw();
          if (ok && !closed) close();
        },
      },
      h('header', { class: 'dialog-header' }, h('h2', {}, 'Add pictures, PDFs or audio'), h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: () => close() }, '✕')),
      tabs,
      panels.upload,
      panels.drive,
      h('label', { class: 'field' }, h('span', {}, 'Note ', h('small', {}, '(optional, shown with the file)')), about),
      error,
      h('footer', { class: 'dialog-footer' }, h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Close'), submit),
    ),
  );
  draw();
  choose(files);
  await done;
  closed = true;
  if (busy) xhr?.abort();
  if (!added) return;
  await refresh();
  toast(`${added} ${added === 1 ? 'file' : 'files'} added to “${playlistById(playlistId)?.name || 'the playlist'}”.`);
}

/** Title and note of a picture, PDF or audio file; the parent can also put a new file in its place. Resolves to the updated item or null. */
export async function editFileDialog(item) {
  const replaceable = item.source === 'upload' && !isChild();
  const values = await formDialog({
    title: `Edit ${KIND_LABEL[item.kind] === 'PDF' ? 'PDF' : KIND_LABEL[item.kind].toLowerCase()}`,
    fields: [
      { name: 'title', label: 'Title', value: item.title, required: true, selectAll: true },
      { name: 'about', label: 'Note (shown with the file)', value: item.about || '', multiline: true, maxlength: 2000 },
    ],
    extra: replaceable ? { label: 'Replace the file…', value: 'replace' } : null,
  });
  if (!values) return null;
  try {
    let video;
    if (values === 'replace') {
      const file = await pickFile(item.kind);
      if (!file) return null;
      const problem = problemOf(file);
      if (problem) throw new Error(`${file.name}: ${problem}`);
      toast('Uploading…', 'info', 2000);
      ({ video } = await uploadForm(`/api/files/${item.id}/replace`, await formOf(file, {})));
      state.forceRender = true;
    } else {
      if (!values.title.trim()) return null;
      ({ video } = await api.updateVideo(item.id, { title: values.title, about: values.about }));
    }
    await refresh();
    toast(values === 'replace' ? 'The file was replaced.' : 'Saved.');
    return video;
  } catch (err) {
    toast(err.message, 'error');
    return null;
  }
}

function pickFile(kind) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept: Object.keys(KIND_OF).filter((e) => KIND_OF[e] === kind).map((e) => `.${e}`).join(',') });
    input.addEventListener('change', () => resolve(input.files[0] || null));
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}
