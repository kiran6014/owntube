// Settings page panels for your own settings: keyboard shortcuts, tap-to-mark
// and focus mode / text brightness. Saved with your account (js/settings.js).
import { h, toast, confirmDialog } from './ui.js';
import { ACTIONS, RESERVED_KEYS, settings, saveSettings, shortcutKeys, duplicateKeys, keyLabel, actionLabel, normKey } from './settings.js';

export { focusPanel };

/** The folded rows of the Settings page about loops and keys. */
export function studyPanels() {
  return [shortcutsPanel(), markPanel()];
}

// Folded rows stay open or closed when the page is drawn again.
const openFolds = new Set();
let scrollTo = null;

/** Opens a folded row the next time Settings is shown, and scrolls to it. */
export function revealSettings(id) {
  openFolds.add(id);
  scrollTo = id;
}

/** A one-line row that opens to show everything when clicked. */
export function foldPanel({ id, icon, title, summary }, ...content) {
  const el = h(
    'details',
    { class: 'panel fold', id, open: openFolds.has(id) },
    h('summary', {}, h('span', { class: 'fold-icon', 'aria-hidden': 'true' }, icon), h('span', { class: 'fold-text' }, h('h3', {}, title), h('span', { class: 'muted' }, summary))),
    h('div', { class: 'fold-body' }, ...content),
  );
  el.addEventListener('toggle', () => openFolds[el.open ? 'add' : 'delete'](id));
  if (scrollTo === id) {
    scrollTo = null;
    requestAnimationFrame(() => el.scrollIntoView({ block: 'start' }));
  }
  return el;
}

/** A titled group of cards and rows. */
export function settingsGroup(title, ...content) {
  return h('section', { class: 'settings-group', 'aria-label': title }, h('h2', {}, title), h('div', { class: 'settings-grid' }, ...content));
}

const save = (patch, done) =>
  saveSettings(patch)
    .then(() => done?.())
    .catch((err) => toast(err.message, 'error'));

// ---------- focus mode and text brightness ----------
function focusPanel() {
  const s = settings();
  const out = h('output', {}, `${s.textLevel}%`);
  const slider = h('input', { type: 'range', min: 40, max: 100, step: 5, value: s.textLevel, 'aria-label': 'Text brightness' });
  let timer = null;
  slider.addEventListener('input', () => {
    out.textContent = `${slider.value}%`;
    // Preview at once; save when you stop moving it.
    document.documentElement.style.setProperty('--text-level', `${slider.value}%`);
    if (Number(slider.value) < 100) document.documentElement.dataset.dim = '';
    else delete document.documentElement.dataset.dim;
    clearTimeout(timer);
    timer = setTimeout(() => save({ textLevel: Number(slider.value) }), 400);
  });
  const pane = (side, label) => {
    const pick = (value) =>
      h('label', { class: 'switch' }, h('input', { type: 'radio', name: `pane-${side}`, value, checked: (s.focus?.[side] || 'pinned') === value, onchange: () => save({ focus: { [side]: value } }) }), value === 'pinned' ? 'Pinned (always shown)' : 'Hidden (open it when you need it)');
    return h('fieldset', { class: 'pane-choice' }, h('legend', {}, label), pick('pinned'), pick('hidden'));
  };
  return h(
    'section',
    { class: 'panel', id: 'focus-settings' },
    h('h3', {}, 'Focus & text brightness'),
    h('p', { class: 'muted' }, 'Saved with your account, so it is the same on every device you log in on.'),
    h('label', { class: 'field' }, h('span', {}, 'Text brightness (all text in Owntube) ', out), slider),
    h('p', { class: 'hint' }, 'Lower it if white text on the dark background is harsh on your eyes. 100% is the normal look. Videos are not dimmed.'),
    pane('left', 'Left menu on the Watch page'),
    pane('right', 'Right panel on the Watch page (previous/next, study tools, notes, loops)'),
    h('p', { class: 'hint' }, 'On the Watch page: ☰ at the top left hides or opens the menu, “Tools” under the video hides or opens the right panel, and “Focus” hides both. A hidden pane opens over the page for a moment; press 📌 Pin in it to keep it.'),
  );
}

// ---------- tap-to-mark ----------
function markPanel() {
  const s = settings();
  const input = h('input', { type: 'number', min: 0, max: 1.5, step: 0.05, value: s.tapOffset, style: 'max-width:7em' });
  input.addEventListener('change', () => {
    const n = Number(input.value);
    if (!Number.isFinite(n) || n < 0 || n > 1.5) return toast('Use a number from 0 to 1.5 seconds.', 'error');
    save({ tapOffset: n }, () => toast(`Taps are moved ${n} s earlier.`, 'info', 2000));
  });
  const keys = shortcutKeys();
  const k = (id) => keys[id].map(keyLabel).join(' or ') || '(no key)';
  return foldPanel(
    { id: 'mark-settings', icon: '✋', title: 'Mark sentences (tap-to-mark loops)', summary: 'How tapping works, and the tap offset' },
    h('p', {}, `On the Watch page press “✋ Mark sentences” (or ${k('markMode')}), play the video, and press ${k('markTap')} each time a sentence starts. Each tap after the first saves a loop from the tap before it, named “Sentence 1”, “Sentence 2”… ${k('markUndo')} undoes the last tap.`),
    h('label', { class: 'field' }, h('span', {}, 'Tap offset: move each tap earlier by (seconds)'), input),
    h('p', { class: 'hint' }, 'You hear a sentence start a moment before your finger presses the key. 0.3 s is a good start; raise it if loops cut off the first sound, lower it if they start with the end of the sentence before.'),
  );
}

// ---------- keyboard shortcuts ----------
function shortcutsPanel() {
  const body = h('div', {});
  const panel = foldPanel(
    { id: 'shortcuts', icon: '⌨', title: 'Keyboard shortcuts', summary: 'See and change every key on the Watch page' },
    h('p', { class: 'muted' }, 'Click a key to change it, then press the new key. Each action can have two keys. Saved with your account.'),
    body,
  );
  let capturing = null; // { id, slot, btn }

  function draw() {
    const keys = shortcutKeys();
    const dups = duplicateKeys(keys);
    const dupKeys = new Set(dups.map((d) => d.key));
    const warn = dups.length
      ? h('p', { class: 'notice', role: 'alert' }, '⚠ Used twice: ', dups.map((d, i) => [i ? '; ' : '', h('kbd', {}, keyLabel(d.key)), ` for “${d.actions.map(actionLabel).join('” and “')}”`]), '. Only the first one works. Change one of them.')
      : null;
    const rows = ACTIONS.map((a) => {
      const list = keys[a.id];
      const keyBtn = (k, slot) =>
        h(
          'button',
          { class: `btn small key-btn${dupKeys.has(k) ? ' dup' : ''}`, type: 'button', title: 'Click, then press the new key', onclick: (e) => startCapture(a.id, slot, e.currentTarget) },
          h('kbd', {}, keyLabel(k)),
        );
      const row = h(
        'tr',
        {},
        h('td', {}, a.label),
        h(
          'td',
          { class: 'key-cell' },
          list.map((k, i) => [keyBtn(k, i), h('button', { class: 'icon-btn small', type: 'button', title: 'Remove this key', 'aria-label': `Remove ${keyLabel(k)} from ${a.label}`, onclick: () => setKeys(a.id, list.filter((_, j) => j !== i)) }, '✕')]),
          list.length < 2 ? h('button', { class: 'btn small add-key', type: 'button', title: list.length ? 'Add a second key' : 'Add a key', 'aria-label': `Add a key for ${a.label}`, onclick: (e) => startCapture(a.id, list.length, e.currentTarget) }, '＋') : null,
        ),
      );
      return [a.group, row];
    });
    const groups = [...new Set(ACTIONS.map((a) => a.group))];
    body.replaceChildren(
      warn || '',
      h(
        'div',
        { class: 'shortcut-groups' },
        groups.map((g) => h('table', { class: 'shortcut-table' }, h('caption', {}, g), h('tbody', {}, rows.filter(([x]) => x === g).map(([, row]) => row)))),
      ),
      h('div', { class: 'controls' }, h('button', { class: 'btn', type: 'button', onclick: resetAll }, 'Reset all to the defaults')),
      h('p', { class: 'hint' }, 'Tab, Enter and Esc can’t be shortcuts, and keys pressed with Ctrl, Alt or ⌘ are left to the browser. Shortcuts don’t work while you type in a box, or after clicking inside the YouTube, Drive or Facebook player (click outside it first).'),
    );
  }

  function startCapture(id, slot, btn) {
    stopCapture();
    capturing = { id, slot, btn };
    btn.classList.add('capturing');
    btn.replaceChildren('Press a key… (Esc cancels)');
    window.addEventListener('keydown', onCaptureKey, true);
  }
  function stopCapture() {
    window.removeEventListener('keydown', onCaptureKey, true);
    capturing = null;
  }
  async function onCaptureKey(e) {
    if (!capturing) return;
    if (['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock'].includes(e.key)) return; // wait for the real key
    e.preventDefault();
    e.stopPropagation();
    const { id, slot } = capturing;
    stopCapture();
    if (e.key === 'Escape') return draw();
    if (e.ctrlKey || e.metaKey || e.altKey) {
      toast('Keys with Ctrl, Alt or ⌘ can’t be shortcuts. Press the key on its own.', 'warn');
      return draw();
    }
    if (RESERVED_KEYS.has(e.key)) {
      toast(`${e.key} can’t be a shortcut: the page needs it.`, 'warn');
      return draw();
    }
    const key = normKey(e.key);
    const keys = shortcutKeys();
    const list = [...keys[id]];
    if (list.includes(key) && list.indexOf(key) !== slot) return draw();
    // Warn when another action already uses that key, and offer to move it.
    const other = Object.keys(keys).find((x) => x !== id && keys[x].includes(key));
    const change = { [id]: (list[slot] = key, list) };
    if (other) {
      const move = await confirmDialog({
        title: `${keyLabel(key)} is already used`,
        message: `${keyLabel(key)} is the key for “${actionLabel(other)}”. Move it to “${actionLabel(id)}”? “${actionLabel(other)}” then keeps only its other key, if it has one.`,
        confirm: 'Move the key',
        danger: false,
      });
      if (!move) return draw();
      change[other] = keys[other].filter((k) => k !== key);
    }
    setKeys(null, null, change);
  }

  /** Saves new keys for one action (or several, in `many`). Only changes from the defaults are stored. */
  function setKeys(id, list, many = { [id]: list }) {
    const keys = { ...shortcutKeys(), ...many };
    const own = {};
    for (const a of ACTIONS) if (keys[a.id].join('\n') !== a.keys.join('\n')) own[a.id] = keys[a.id];
    save({ shortcuts: own }, draw);
    draw(); // shows the change at once (saveSettings already applied it)
  }
  async function resetAll() {
    const ok = await confirmDialog({ title: 'Reset all shortcuts?', message: 'Every Watch-page shortcut goes back to its default key.', confirm: 'Reset', danger: false });
    if (ok) save({ shortcuts: {} }, () => {
      draw();
      toast('Shortcuts reset to the defaults.');
    });
  }
  draw();
  return panel;
}
