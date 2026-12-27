// Runs in the separate explanation window (explanation.html). It reports to the
// Owntube page that opened it, again after that page was reloaded, and closes with it.
import { prefs } from './ui.js';

const LOOK_EVERY_MS = 400;
const opened = Boolean(window.opener); // by Owntube, not from its address
let owner; // what the Owntube page offers (js/explain-window.js)

/** null: that window shows something else now, for example the sign-in page. */
function ownerNow() {
  try {
    return window.opener?.owntubeExplain || null;
  } catch {
    return null; // another website
  }
}

function look() {
  if (opened && (!window.opener || window.opener.closed)) return window.close(); // a closed page is null
  const now = ownerNow();
  if (now === owner) return;
  owner = now;
  document.getElementById('explain-here').replaceChildren(); // nothing in it works without its page
  owner?.attach(window);
}
look();
setInterval(look, LOOK_EVERY_MS);

// Its own text brightness, whatever the main page is set to (style.css, "focus").
const slider = document.getElementById('explain-dim');
function brightness(level) {
  slider.value = level;
  document.getElementById('explain-dim-out').textContent = `${slider.value}%`;
  document.documentElement.style.setProperty('--text-level', `${slider.value}%`);
  document.documentElement.dataset.dim = '';
}
slider.addEventListener('input', () => {
  brightness(slider.value);
  prefs.set('explainLevel', Number(slider.value));
});
brightness(prefs.get('explainLevel', 100));

// The next time it opens where you left it.
window.addEventListener('pagehide', () => {
  prefs.set('explainWindowPlace', { left: window.screenX, top: window.screenY, width: window.innerWidth, height: window.innerHeight });
});
