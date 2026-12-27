// The explanation panel in a browser window of its own, for example on a second
// screen. The window (explanation.html) is empty: the panel itself moves into it,
// so it works the same there and goes along with the loops and with other videos.
// Whether you use it is remembered in this browser until you close it yourself.
import { h, prefs, toast } from './ui.js';
import { onLook } from './settings.js';

let win = null; // the open window
let shown = null; // the panel of the video that is open: { el, home, moved(inWindow) }

const isOpen = () => Boolean(win && !win.closed);

function look() {
  if (!isOpen()) return;
  const from = document.documentElement;
  const to = win.document.documentElement;
  to.style.setProperty('--text-level', from.style.getPropertyValue('--text-level'));
  to.toggleAttribute('data-dim', from.hasAttribute('data-dim'));
}
onLook(look);

function place() {
  if (!shown) return;
  const box = isOpen() && win.document.getElementById('explain-here');
  if (box) {
    box.replaceChildren(shown.el);
    shown.home.replaceChildren(h('p', { class: 'muted small explain-away' }, '💡 The explanation is in its own window. ', h('button', { class: 'btn small', type: 'button', onclick: () => closeExplainWindow() }, 'Show it here again')));
  } else shown.home.replaceChildren(shown.el);
  shown.moved(Boolean(box));
}

/** The window calls this when it is ready, and again after this page was loaded anew. */
function attach(w) {
  win = w;
  look();
  // Links to Owntube's pages open in the Owntube window.
  w.document.addEventListener('click', (e) => {
    const link = e.target.closest('a[href^="#"]');
    if (!link) return;
    e.preventDefault();
    location.hash = link.getAttribute('href');
    window.focus();
  });
  w.addEventListener('pagehide', () => {
    if (win !== w) return;
    win = null;
    place();
    // Closed by you, not reloaded: from now on under the video again.
    setTimeout(() => { if (w.closed && !win) prefs.set('explainWindow', false); }, 1000);
  });
  place();
}
window.owntubeExplain = { attach };

/** Call it from a click, or the browser blocks the window. */
export function openExplainWindow() {
  if (isOpen()) return win.focus();
  const at = prefs.get('explainWindowPlace', null) || { width: 520, height: 760, left: (screen.availLeft || 0) + Math.max(0, screen.availWidth - 540), top: (screen.availTop || 0) + 40 };
  const w = window.open('/explanation.html', 'owntube-explanation', `popup,width=${at.width},height=${at.height},left=${at.left},top=${at.top}`);
  prefs.set('explainWindow', Boolean(w));
  if (!w) toast('The browser blocked the window. Allow pop-ups for Owntube, then try again.', 'warn', 7000);
}

/** The panel goes back under the video. */
export function closeExplainWindow() {
  prefs.set('explainWindow', false);
  const w = win;
  win = null;
  place();
  w?.close();
}

/** You used the window the last time, and it is not open now. */
export const wantsExplainWindow = () => !isOpen() && prefs.get('explainWindow', false) === true;

/** The panel of the video that opens now; it goes to the window when that is open. */
export function showExplainPanel(panel) {
  shown = panel;
  place();
}

export function dropExplainPanel(panel) {
  if (shown !== panel) return;
  shown = null;
  panel.el.remove(); // the window says what to do next
}
