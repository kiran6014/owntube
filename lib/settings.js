// Personal settings of one account: keyboard shortcuts on the Watch page,
// the tap-to-mark offset and the focus options (side panes, text brightness).
// Kept in that account's library.json under "settings", so they follow the
// person to every browser and device they log in on.

export const TEXT_LEVEL = { min: 40, max: 100 }; // percent of full text brightness
export const TAP_OFFSET = { min: 0, max: 1.5 }; // seconds a tap is moved earlier
const PANE = ['pinned', 'hidden'];
/** Height of the pictures of video notes; 'original' is as it was on the screen. */
export const NOTE_SIZES = ['360', '480', '720', '1080', 'original'];
const ACTION_ID = /^[A-Za-z]{1,24}$/;
const MAX_ACTIONS = 60;
const MAX_KEYS = 2; // a main key and a second key per action

export const DEFAULT_SETTINGS = () => ({
  shortcuts: {}, // only the actions changed from the default: { action: [key, key?] }
  tapOffset: 0.3,
  focus: { left: 'pinned', right: 'pinned' },
  textLevel: 100,
  noteSize: '480',
});

/** One key as the page reports it (KeyboardEvent.key): "a", "ArrowLeft", " ". */
function cleanKey(k) {
  if (typeof k !== 'string' || !k.length || k.length > 16) return null;
  if (k.length === 1) return k.toLowerCase();
  return /^[A-Za-z0-9]+$/.test(k) ? k : null;
}

function cleanShortcuts(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [action, keys] of Object.entries(raw).slice(0, MAX_ACTIONS)) {
    if (!ACTION_ID.test(action) || !Array.isArray(keys)) continue;
    // An empty list is allowed: the action has no key (switched off).
    out[action] = [...new Set(keys.map(cleanKey).filter(Boolean))].slice(0, MAX_KEYS);
  }
  return out;
}

const clamp = (n, { min, max }) => Math.min(max, Math.max(min, n));

/** Whatever is on disk (or missing) → complete, valid settings. */
export function readSettings(raw) {
  const d = DEFAULT_SETTINGS();
  if (!raw || typeof raw !== 'object') return d;
  const tap = Number(raw.tapOffset);
  const level = Number(raw.textLevel);
  return {
    shortcuts: cleanShortcuts(raw.shortcuts),
    tapOffset: Number.isFinite(tap) ? Math.round(clamp(tap, TAP_OFFSET) * 100) / 100 : d.tapOffset,
    focus: {
      left: PANE.includes(raw.focus?.left) ? raw.focus.left : d.focus.left,
      right: PANE.includes(raw.focus?.right) ? raw.focus.right : d.focus.right,
    },
    textLevel: Number.isFinite(level) ? Math.round(clamp(level, TEXT_LEVEL)) : d.textLevel,
    noteSize: NOTE_SIZES.includes(raw.noteSize) ? raw.noteSize : d.noteSize,
  };
}

/**
 * Applies a change sent by the page. Only the fields present change; a bad
 * value is an error (so the page can say so) rather than silently dropped.
 * `shortcuts` replaces the whole set of changed shortcuts.
 */
export function mergeSettings(current, patch) {
  const s = readSettings(current);
  if (!patch || typeof patch !== 'object') return s;
  const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
  if (patch.shortcuts !== undefined) {
    if (!patch.shortcuts || typeof patch.shortcuts !== 'object' || Array.isArray(patch.shortcuts)) throw bad('Shortcuts must be a list of actions and keys.');
    s.shortcuts = cleanShortcuts(patch.shortcuts);
  }
  if (patch.tapOffset !== undefined) {
    const n = Number(patch.tapOffset);
    if (!Number.isFinite(n) || n < TAP_OFFSET.min || n > TAP_OFFSET.max) throw bad(`The tap offset must be between ${TAP_OFFSET.min} and ${TAP_OFFSET.max} seconds.`);
    s.tapOffset = Math.round(n * 100) / 100;
  }
  if (patch.textLevel !== undefined) {
    const n = Number(patch.textLevel);
    if (!Number.isFinite(n) || n < TEXT_LEVEL.min || n > TEXT_LEVEL.max) throw bad(`Text brightness must be between ${TEXT_LEVEL.min}% and ${TEXT_LEVEL.max}%.`);
    s.textLevel = Math.round(n);
  }
  if (patch.noteSize !== undefined) {
    if (!NOTE_SIZES.includes(patch.noteSize)) throw bad(`The picture size must be one of ${NOTE_SIZES.join(', ')}.`);
    s.noteSize = patch.noteSize;
  }
  if (patch.focus !== undefined) {
    for (const side of ['left', 'right']) {
      const v = patch.focus?.[side];
      if (v === undefined) continue;
      if (!PANE.includes(v)) throw bad('A side pane is either "pinned" or "hidden".');
      s.focus[side] = v;
    }
  }
  return s;
}
