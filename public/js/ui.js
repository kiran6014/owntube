// DOM and formatting helpers. All user text goes in via textContent, never innerHTML.

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key in el && typeof value !== 'string') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '–:––';
  const s = Math.floor(seconds);
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = String(s % 60).padStart(2, '0');
  return hrs ? `${hrs}:${String(mins).padStart(2, '0')}:${secs}` : `${mins}:${secs}`;
}

/** "1:23", "01:02:03", "83" or "83.5" → seconds. Returns null if it can't be read. */
export function parseTime(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  const parts = t.split(':');
  if (parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  return parts.reduce((acc, p) => acc * 60 + Number(p), 0);
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let n = bytes;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i += 1;
  }
  return `${n.toFixed(n < 10 && i > 0 ? 1 : 0)} ${units[i]}`;
}

export const SOURCE_LABEL = { youtube: 'YouTube', drive: 'Google Drive', upload: 'Uploaded', facebook: 'Facebook' };
const SOURCE_ICON = { youtube: '▶', drive: '△', upload: '⬆', facebook: 'f' };
export const OPEN_LABEL = { youtube: 'Open on YouTube', drive: 'Open in Drive', facebook: 'Open on Facebook' };

// Pictures, PDFs and audio in playlists (`kind`; videos have none).
export const KIND_LABEL = { image: 'Picture', pdf: 'PDF', audio: 'Audio' };
export const KIND_ICON = { image: '🖼', pdf: '📄', audio: '🎵' };
/** Opens as a page to look at, not in the player. */
export const isPage = (v) => (v?.kind === 'image' || v?.kind === 'pdf') && !v.locked;
/** Where an uploaded file is served. */
export const fileUrl = (v) => `/media/${v.kind ? 'files' : 'uploads'}/${encodeURIComponent(v.file.storedName)}`;
/** "3 videos", or "5 items" when a playlist also has pictures, PDFs or audio. */
export const countItems = (list) => `${list.length} ${list.some((v) => v.kind) ? 'item' : 'video'}${list.length === 1 ? '' : 's'}`;

/** What it is, and where it comes from. */
export function typeBadges(v) {
  return v.kind ? [h('span', { class: `badge kind ${v.kind}` }, `${KIND_ICON[v.kind]} ${KIND_LABEL[v.kind]}`), v.source === 'drive' ? sourceBadge('drive') : null] : [sourceBadge(v.source)];
}

export function sourceBadge(source) {
  return h('span', { class: `badge ${source}` }, SOURCE_ICON[source] || '', ' ', SOURCE_LABEL[source] || source);
}

/** A 16:9 thumbnail that falls back to an icon when the image can't load. */
export function thumbnail(video, { badge = true, tag = 'div', ...props } = {}) {
  const fallback = h('span', { class: 'placeholder', 'aria-hidden': 'true' }, KIND_ICON[video.kind] || SOURCE_ICON[video.source] || '▶');
  const wrap = h(tag, { class: 'thumb', ...props });
  if (video.thumbnail) {
    const img = h('img', { src: video.thumbnail, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
    img.addEventListener('error', () => img.replaceWith(fallback));
    wrap.append(img);
  } else {
    wrap.append(fallback);
  }
  if (badge) wrap.append(sourceBadge(video.source));
  if (video.duration) wrap.append(h('span', { class: 'duration' }, formatTime(video.duration)));
  // Marks videos that have saved loops, so they stand out from plain playlist videos.
  const loops = video.loops?.length || 0;
  if (loops) {
    const ok = !!video.loopsVerified;
    wrap.append(h('span', { class: `loops-badge${ok ? ' verified' : ''}`, title: `${loops} saved loop${loops > 1 ? 's' : ''}${ok ? ', checked by you' : ', not checked yet'}` }, `🔁 ${loops}${ok ? ' ✓' : ''}`, video.textVerified ? h('span', { title: 'Subtitles read: ready to test and read' }, ' 💬') : null, video.testEligible ? h('span', { title: 'Test eligible' }, ' 🎓') : null));
  }
  return wrap;
}

/** `doc`: the page it shows on, when that is not this one (the explanation's own window). */
export function toast(message, kind = 'info', ms = 4500, doc = document) {
  const el = h('div', { class: `toast ${kind}`, role: kind === 'error' ? 'alert' : 'status' }, message);
  doc.getElementById('toasts').append(el);
  setTimeout(() => el.remove(), kind === 'error' ? ms * 2 : ms);
}

// ---------- modal dialogs (built on the single #modal <dialog>) ----------
const modal = () => document.getElementById('modal');

/** Opens the shared dialog with the given content. Resolves with what close() is called with. */
export function openModal(build) {
  const dlg = modal();
  return new Promise((resolve) => {
    let settled = false;
    const close = (value) => {
      if (settled) return;
      settled = true;
      dlg.close();
      resolve(value);
    };
    dlg.replaceChildren(build(close));
    // The dialog element is shared: a late close event of the dialog before must not shut this one.
    dlg.onclose = () => dlg.open || close(undefined);
    dlg.onclick = (e) => {
      if (e.target === dlg) close(undefined);
    };
    dlg.showModal();
    const first = dlg.querySelector('[autofocus], input, textarea, select');
    if (first) first.focus();
  });
}

export function confirmDialog({ title, message, confirm = 'Delete', danger = true }) {
  return openModal((close) =>
    h(
      'div',
      { class: 'dialog-body' },
      h('header', { class: 'dialog-header' }, h('h2', {}, title)),
      h('p', {}, message),
      h(
        'footer',
        { class: 'dialog-footer' },
        h('button', { class: 'btn', type: 'button', onclick: () => close(false) }, 'Cancel'),
        h('button', { class: `btn ${danger ? 'danger' : 'primary'}`, type: 'button', autofocus: true, onclick: () => close(true) }, confirm),
      ),
    ),
  ).then(Boolean);
}

/**
 * Selects all of an input's text when it gets focus or is first clicked, so
 * typing replaces it straight away (a second click places the cursor as usual).
 */
export function selectAllOnFocus(input) {
  let fresh = false;
  const selectAll = () => {
    try {
      input.setSelectionRange(0, input.value.length);
    } catch {
      input.select();
    }
  };
  input.addEventListener('focus', () => {
    fresh = true;
    selectAll();
    // iPad Safari drops a selection made during focus; set it again a moment later.
    setTimeout(() => document.activeElement === input && fresh && selectAll(), 0);
  });
  // The mouse-up of the click that focused the field would clear the selection.
  input.addEventListener('mouseup', (e) => {
    if (fresh) e.preventDefault();
    fresh = false;
  });
  input.addEventListener('blur', () => (fresh = false));
  return input;
}

/**
 * A form dialog → resolves to the values, or undefined when cancelled.
 * fields: [{ name, label, value, placeholder, list, maxlength, type, minlength, selectAll, hint }]
 * A field with `options: [{ value, label }]` is a drop-down, one with `multiline` a text area.
 */
/** Resolves to the values by name, undefined when cancelled, or extra.value when the extra button is pressed. */
export function formDialog({ title, fields, submit = 'Save', extra = null }) {
  return openModal((close) => {
    const inputs = {};
    const form = h(
      'form',
      {
        class: 'dialog-body',
        onsubmit: (e) => {
          e.preventDefault();
          const values = {};
          for (const [k, input] of Object.entries(inputs)) values[k] = input.value;
          close(values);
        },
      },
      h('header', { class: 'dialog-header' }, h('h2', {}, title)),
      fields.map((f) => {
        if (f.options) {
          inputs[f.name] = h('select', {}, f.options.map((o) => h('option', { value: o.value, selected: o.value === f.value }, o.label)));
        } else if (f.multiline) {
          inputs[f.name] = h('textarea', { rows: 3, maxlength: f.maxlength || 200, placeholder: f.placeholder || '' }, f.value || '');
        } else {
          inputs[f.name] = h('input', {
            type: f.type || 'text',
            value: f.value || '',
            minlength: f.minlength,
            autocomplete: f.autocomplete,
            placeholder: f.placeholder || '',
            maxlength: f.maxlength || 200,
            list: f.list,
            required: f.required,
          });
          if (f.selectAll) selectAllOnFocus(inputs[f.name]);
        }
        return h('label', { class: 'field' }, h('span', {}, f.label), inputs[f.name], f.hint ? h('small', { class: 'hint' }, f.hint) : null);
      }),
      h(
        'footer',
        { class: 'dialog-footer' },
        extra ? h('button', { class: 'btn dialog-extra', type: 'button', onclick: () => close(extra.value) }, extra.label) : null,
        h('button', { class: 'btn', type: 'button', onclick: () => close(undefined) }, 'Cancel'),
        h('button', { class: 'btn primary', type: 'submit' }, submit),
      ),
    );
    return form;
  });
}

export function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

export const prefs = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem(`owntube:${key}`);
      return v === null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(`owntube:${key}`, JSON.stringify(value));
    } catch {
      /* storage full or disabled: preferences just won't persist */
    }
  },
};
