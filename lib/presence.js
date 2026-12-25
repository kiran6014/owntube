// "Still there?" checks: practice and video time only counts while the child
// is really there. Two checks, both set per child on the Family page:
//   - idle: no mouse, keyboard or touch for `idleMinutes` while time counts;
//   - at random, about every `checkMinutes` (±20 %), one small thing to do
//     (type a word, tap the right button), because a mouse can be jiggled.
// No answer within COUNTDOWN seconds: the video or practice session ends and
// its tab closes. Time earned before the check is kept.
//
// Who asks: the Chrome extension for practice sites (extension/background.js),
// or the Owntube page itself for videos, and for practice sites when that
// extension isn't there (public/js/presence.js).
//
// Storage: DATA_DIR/accounts.json, users[].presence = { on, idleMinutes, checkMinutes }

export const COUNTDOWN = 30; // seconds to answer
export const DEFAULT_PRESENCE = { on: true, idleMinutes: 2, checkMinutes: 10 };
export const PRESENCE_EXTENSION = '1.4.0'; // first extension version that asks

const whole = (v, min, max, fallback) => {
  const n = Math.round(Number(v));
  return v !== null && v !== '' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

/** The parent's form. checkMinutes 0 = no random checks. */
export function cleanPresence(body, current) {
  const cur = { ...DEFAULT_PRESENCE, ...(current || {}) };
  const b = body && typeof body === 'object' ? body : {};
  const check = whole(b.checkMinutes, 0, 60, cur.checkMinutes);
  return {
    on: typeof b.on === 'boolean' ? b.on : cur.on,
    idleMinutes: whole(b.idleMinutes, 1, 30, cur.idleMinutes),
    checkMinutes: check === 0 ? 0 : Math.max(3, check),
  };
}

/** The settings in seconds, for whoever does the asking. Null when the checks are off. */
export function presenceRules(p) {
  const { on, idleMinutes, checkMinutes } = { ...DEFAULT_PRESENCE, ...(p || {}) };
  if (!on) return null;
  return {
    idleSeconds: Math.round(idleMinutes * 60),
    everySeconds: checkMinutes ? [Math.round(checkMinutes * 48), Math.round(checkMinutes * 72)] : null,
    countdown: COUNTDOWN,
  };
}

/** Is version `v` ("1.4.0") at least `min`? */
export function versionAtLeast(v, min) {
  const a = String(v || '').split('.').map(Number);
  const b = min.split('.').map(Number);
  for (let i = 0; i < b.length; i += 1) if ((a[i] || 0) !== b[i]) return (a[i] || 0) > b[i];
  return true;
}
