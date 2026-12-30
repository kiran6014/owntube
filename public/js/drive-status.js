// Whether the parent's OneDrive works (the pictures of notes are there), and the
// small cloud at the top of the page that shows it. Also used by the phone app.
import { api } from './api.js';
import { h, toast } from './ui.js';
import { isAdmin, state } from './state.js';

const EVERY = 5 * 60_000;
let status = null;
let told = '';
let timer = null;
const listeners = new Set();

export const driveStatus = () => status;
export const driveReady = () => Boolean(status?.connected);
export function onDrive(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Takes the status that came with an answer. quiet: the trouble was already said in words. */
export function setDrive(next, quiet = false) {
  status = next;
  // Said once in words; after that the cloud keeps showing it.
  if (!quiet && status.state === 'problem' && !status.pending && told !== status.message) toast(`☁ ${status.message}`, 'warn', 8000);
  told = status.state === 'problem' ? status.message : '';
  for (const fn of listeners) fn(status);
}

export async function lookAtDrive(now = false, quiet = false) {
  if (!isAdmin()) return;
  try {
    setDrive((await api.onedrive(now)).onedrive, quiet);
  } catch {
    /* Owntube itself is not answering: the page says so elsewhere */
  }
}

/** Looks now, every few minutes, and when you come back to the tab. */
export function watchDrive() {
  if (timer || !state.loaded || !isAdmin()) return;
  lookAtDrive();
  timer = setInterval(() => document.hidden || lookAtDrive(), EVERY);
  document.addEventListener('visibilitychange', () => document.hidden || lookAtDrive());
}

const CLOUD = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18.5a4.3 4.3 0 0 1-.6-8.55 5.8 5.8 0 0 1 11.1 1.2A3.75 3.75 0 0 1 17.2 18.5z"/></svg>';

/** The small cloud: green dot when all is well, a red ! when not. Hidden until OneDrive was set up. */
export function driveIcon({ href = null, onclick = null } = {}) {
  const mark = h('span', { class: 'drive-mark', 'aria-hidden': 'true' });
  const el = h(href ? 'a' : 'button', { class: 'drive-icon', ...(href ? { href } : { type: 'button' }), onclick });
  if (!href && !onclick) el.addEventListener('click', () => toast(el.title, status?.state === 'ok' ? 'info' : 'warn', 6000)); // a phone shows no titles
  el.innerHTML = CLOUD; // only the drawing above
  el.append(mark);
  const draw = () => {
    el.hidden = !isAdmin() || !status || (status.state === 'off' && !status.clientId);
    if (el.hidden) return;
    el.dataset.state = status.state;
    mark.textContent = status.state === 'problem' ? '!' : '';
    const text = status.state === 'ok' ? `OneDrive works. Pictures of notes go to ${status.folder}.` : status.state === 'problem' ? `OneDrive: ${status.message}` : 'OneDrive is not connected.';
    el.title = text;
    el.setAttribute('aria-label', text);
  };
  onDrive(draw);
  draw();
  return el;
}
