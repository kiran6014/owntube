// Personal settings: Watch-page keyboard shortcuts, the tap-to-mark offset and
// focus mode (hide or pin the side panes, dim the text). Saved with your
// account on the server (lib/settings.js), so they follow you to every device.
// A copy is kept in this browser so the page looks right before it loads.
import { api } from './api.js';
import { state } from './state.js';
import { prefs } from './ui.js';

/** Every Watch-page action that has a key. keys = the default keys (at most 2);
 *  group = the heading it is listed under in Settings. */
export const ACTIONS = [
  { id: 'playPause', group: 'Playback', label: 'Play or pause', keys: [' ', 'k'] },
  { id: 'back', group: 'Playback', label: 'Back 3 seconds', keys: ['ArrowLeft'] },
  { id: 'forward', group: 'Playback', label: 'Forward 3 seconds', keys: ['ArrowRight'] },
  { id: 'slower', group: 'Playback', label: 'Slower', keys: ['['] },
  { id: 'faster', group: 'Playback', label: 'Faster', keys: [']'] },
  { id: 'setA', group: 'A-B loops', label: 'Set loop start (A)', keys: ['a'] },
  { id: 'setB', group: 'A-B loops', label: 'Set loop end (B)', keys: ['b'] },
  { id: 'aEarlier', group: 'A-B loops', label: 'Move A earlier by 0.5 s', keys: ['-'] },
  { id: 'aLater', group: 'A-B loops', label: 'Move A later by 0.5 s', keys: ['+', '='] },
  { id: 'loop', group: 'A-B loops', label: 'Loop on or off', keys: ['r'] },
  { id: 'clearLoop', group: 'A-B loops', label: 'Clear loop', keys: ['x'] },
  { id: 'saveLoop', group: 'A-B loops', label: 'Save the current A-B as a loop', keys: ['l'] },
  { id: 'prevLoop', group: 'A-B loops', label: 'Previous saved loop', keys: [','] },
  { id: 'nextLoop', group: 'A-B loops', label: 'Next saved loop', keys: ['.'] },
  { id: 'markMode', group: 'Mark sentences', label: 'Mark sentences: start or finish', keys: ['g'] },
  { id: 'markTap', group: 'Mark sentences', label: 'Mark sentences: tap at a sentence start', keys: ['t'] },
  { id: 'markUndo', group: 'Mark sentences', label: 'Mark sentences: undo the last tap', keys: ['Backspace'] },
  { id: 'pip', group: 'Playback', label: 'Picture-in-picture or mini player', keys: ['i'] },
  { id: 'mute', group: 'Playback', label: 'Sound on or off (YouTube)', keys: ['u'] },
  { id: 'subtitles', group: 'Playback', label: 'Subtitles on or off', keys: ['s'] },
  { id: 'snip', group: 'Videos and screen', label: 'Pause and take a note with a picture', keys: ['n'] },
  { id: 'snap', group: 'Videos and screen', label: 'Save a picture without pausing', keys: ['c'] },
  { id: 'note', group: 'Videos and screen', label: 'Pause and write a note at this moment', keys: ['m'] },
  { id: 'next', group: 'Videos and screen', label: 'Next video', keys: ['>'] },
  { id: 'prev', group: 'Videos and screen', label: 'Previous video', keys: ['p'] },
  { id: 'focus', group: 'Videos and screen', label: 'Focus mode: hide or show both side panes', keys: ['f'] },
  { id: 'leftPane', group: 'Videos and screen', label: 'Hide or show the left menu', keys: ['{'] },
  { id: 'rightPane', group: 'Videos and screen', label: 'Hide or show the right panel (tools, notes, loops)', keys: ['}'] },
  { id: 'help', group: 'Videos and screen', label: 'Show the shortcuts', keys: ['?'] },
];

// Keys that can't be a shortcut: they move focus, close dialogs or are modifiers.
export const RESERVED_KEYS = new Set(['Tab', 'Escape', 'Enter', 'Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'ContextMenu', 'OS', 'Dead', 'Unidentified', 'Process']);

const DEFAULTS = { shortcuts: {}, tapOffset: 0.3, focus: { left: 'pinned', right: 'pinned' }, textLevel: 100, noteSize: '480' };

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
  // Keys you chose yourself come first, so a newer default never takes one over.
  const own = settings().shortcuts || {};
  const all = Object.entries(shortcutKeys()).sort(([x], [y]) => Number(y in own) - Number(x in own));
  for (const [id, keys] of all) for (const k of keys) map[k] ??= id;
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
