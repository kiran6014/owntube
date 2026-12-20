// Personal settings: Watch-page keyboard shortcuts, the tap-to-mark offset and
// focus mode (hide or pin the side panes, dim the text). Saved with your
// account on the server (lib/settings.js), so they follow you to every device.
// A copy is kept in this browser so the page looks right before it loads.
import { api } from './api.js';
import { state } from './state.js';
import { prefs } from './ui.js';

/** Every Watch-page action that has a key. keys = the default keys (at most 2). */
export const ACTIONS = [
  { id: 'playPause', label: 'Play or pause', keys: [' ', 'k'] },
  { id: 'back', label: 'Back 3 seconds', keys: ['ArrowLeft'] },
  { id: 'forward', label: 'Forward 3 seconds', keys: ['ArrowRight'] },
  { id: 'slower', label: 'Slower', keys: ['['] },
  { id: 'faster', label: 'Faster', keys: [']'] },
  { id: 'setA', label: 'Set loop start (A)', keys: ['a'] },
  { id: 'setB', label: 'Set loop end (B)', keys: ['b'] },
  { id: 'loop', label: 'Loop on or off', keys: ['r'] },
  { id: 'clearLoop', label: 'Clear loop', keys: ['x'] },
  { id: 'saveLoop', label: 'Save the current A-B as a loop', keys: ['l'] },
  { id: 'prevLoop', label: 'Previous saved loop', keys: [','] },
  { id: 'nextLoop', label: 'Next saved loop', keys: ['.'] },
  { id: 'markMode', label: 'Mark sentences: start or finish', keys: ['g'] },
  { id: 'markTap', label: 'Mark sentences: tap at a sentence start', keys: ['t'] },
  { id: 'markUndo', label: 'Mark sentences: undo the last tap', keys: ['Backspace'] },
  { id: 'pip', label: 'Picture-in-picture or mini player', keys: ['i'] },
  { id: 'mute', label: 'Sound on or off (YouTube)', keys: ['u'] },
  { id: 'subtitles', label: 'Subtitles on or off', keys: ['s'] },
  { id: 'note', label: 'Pause and write a note at this moment', keys: ['m'] },
  { id: 'next', label: 'Next video', keys: ['n'] },
  { id: 'prev', label: 'Previous video', keys: ['p'] },
  { id: 'focus', label: 'Focus mode: hide or show both side panes', keys: ['f'] },
  { id: 'leftPane', label: 'Hide or show the left menu', keys: ['{'] },
  { id: 'rightPane', label: 'Hide or show the right panel (tools, notes, loops)', keys: ['}'] },
  { id: 'help', label: 'Show the shortcuts', keys: ['?'] },
];

// Keys that can't be a shortcut: they move focus, close dialogs or are modifiers.
export const RESERVED_KEYS = new Set(['Tab', 'Escape', 'Enter', 'Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'ContextMenu', 'OS', 'Dead', 'Unidentified', 'Process']);

const DEFAULTS = { shortcuts: {}, tapOffset: 0.3, focus: { left: 'pinned', right: 'pinned' }, textLevel: 100 };

/** The settings in use: from the server once loaded, else this browser's copy. */
export function settings() {
  return state.settings || prefs.get('settings', null) || DEFAULTS;
}

/** A key as the page reports it → the form we store ("A" and "a" are the same key). */
export function normKey(k) {
  return k.length === 1 ? k.toLowerCase() : k;
}

/** action id → its keys, with your changes over the defaults. */
export function shortcutKeys() {
  const own = settings().shortcuts || {};
  const out = {};
  for (const a of ACTIONS) out[a.id] = Array.isArray(own[a.id]) ? own[a.id] : a.keys;
  return out;
}

/** key → action id. Where two actions share a key, the first in the list wins. */
export function keyMap() {
  const map = {};
  for (const [id, keys] of Object.entries(shortcutKeys())) for (const k of keys) map[k] ??= id;
  return map;
}

/** Keys used by more than one action: [{ key, actions: [id, id] }]. */
export function duplicateKeys(keysById = shortcutKeys()) {
  const by = {};
  for (const [id, keys] of Object.entries(keysById)) for (const k of keys) (by[k] ||= []).push(id);
  return Object.entries(by)
    .filter(([, ids]) => ids.length > 1)
    .map(([key, actions]) => ({ key, actions }));
}

const NAMES = { ' ': 'Space', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Backspace: 'Backspace', Delete: 'Delete', PageUp: 'Page Up', PageDown: 'Page Down' };
/** How a key is shown on screen. */
export function keyLabel(k) {
  return NAMES[k] || (k.length === 1 ? k.toUpperCase() : k);
}
export const actionLabel = (id) => ACTIONS.find((a) => a.id === id)?.label || id;

/** Saves a change (only the fields given) and applies it right away. */
export async function saveSettings(patch) {
  // Show it at once; the server's answer then replaces it.
  const optimistic = { ...settings(), ...patch, focus: { ...settings().focus, ...(patch.focus || {}) } };
  remember(optimistic);
  const { settings: saved } = await api.saveSettings(patch);
  remember(saved);
  return saved;
}

/** Takes the server's settings (on every library load). */
export function useSettings(s) {
  if (s) remember(s);
}

function remember(s) {
  state.settings = s;
  prefs.set('settings', s);
  applyLook();
}

// ---------- the look: text brightness and the side panes ----------
// html[data-dim] + --text-level dim every text colour (see style.css);
// html[data-left] / [data-right] = 'hidden' hide the panes on the Watch page.
export function applyLook() {
  const s = settings();
  const root = document.documentElement;
  const level = Number(s.textLevel) || 100;
  if (level < 100) {
    root.style.setProperty('--text-level', `${level}%`);
    root.dataset.dim = '';
  } else {
    root.style.removeProperty('--text-level');
    delete root.dataset.dim;
  }
  root.dataset.left = s.focus?.left === 'hidden' ? 'hidden' : 'pinned';
  root.dataset.right = s.focus?.right === 'hidden' ? 'hidden' : 'pinned';
  for (const fn of lookListeners) fn(s);
}
const lookListeners = new Set();
export function onLook(fn) {
  lookListeners.add(fn);
  return () => lookListeners.delete(fn);
}

// A hidden pane can be opened for a moment as a drawer over the page.
export function setDrawer(side, open) {
  document.documentElement.classList.toggle(`${side}-open`, open);
  for (const fn of lookListeners) fn(settings());
}
export const drawerOpen = (side) => document.documentElement.classList.contains(`${side}-open`);

/** Hide or pin one side pane (saved). Errors are shown by the caller. */
export function setPane(side, value) {
  setDrawer(side, false);
  return saveSettings({ focus: { [side]: value } });
}
/** Focus mode: hide both panes, or pin both again when both are hidden. */
export function toggleFocus() {
  const f = settings().focus || {};
  const value = f.left === 'hidden' && f.right === 'hidden' ? 'pinned' : 'hidden';
  setDrawer('left', false);
  setDrawer('right', false);
  return saveSettings({ focus: { left: value, right: value } });
}
