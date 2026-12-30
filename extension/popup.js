import { picturesFor } from './pictures.js';
import { DISCLOSURE, getConfig, localDay, minutes } from './shared.js';

const box = document.getElementById('disclosure');
for (const line of DISCLOSURE.slice(0, 2)) {
  const p = document.createElement('p');
  p.textContent = line;
  box.append(p);
}
const [{ acknowledged, today, lastOkAt, lastError, child }, cfg] = await Promise.all([
  chrome.storage.local.get(['acknowledged', 'today', 'lastOkAt', 'lastError', 'child']),
  getConfig(),
]);
const state = document.getElementById('state');
if (!acknowledged) state.innerHTML = '<span class="err">Off:</span> the notice about this extension hasn’t been read yet.';
else if (!cfg.serverUrl || !cfg.token) state.innerHTML = '<span class="err">Off:</span> not connected to Owntube yet.';
else {
  state.innerHTML = '<span class="ok">On</span> ';
  state.append(`· sends to ${new URL(cfg.serverUrl).host}${child ? ` for ${child}` : ''}`);
  if (lastError) state.append(` · last try failed: ${lastError}`);
  else if (lastOkAt) state.append(` · last sent ${new Date(lastOkAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
}
const { explainServer, explainToken, explainError } = await chrome.storage.local.get(['explainServer', 'explainToken', 'explainError']);
if (explainServer && explainToken) {
  const p = document.createElement('p');
  p.textContent = `💡 Saves Google’s explanations in ${new URL(explainServer).host}${explainError ? ` · last try failed: ${explainError}` : ''}`;
  state.after(p);
}
const pictures = await picturesFor();
if (pictures) {
  const p = document.createElement('p');
  p.textContent = `📸 Takes the pictures for video notes in ${new URL(pictures).host}`;
  state.after(p);
}
const table = document.getElementById('today');
const rows = today?.day === localDay() ? Object.entries(today.domains || {}).sort((a, b) => b[1] - a[1]).slice(0, 10) : [];
if (!rows.length) table.outerHTML = '<p class="muted">Nothing yet today.</p>';
for (const [domain, s] of rows) {
  const tr = table.insertRow();
  tr.insertCell().textContent = domain;
  const td = tr.insertCell();
  td.className = 'num';
  td.textContent = minutes(s);
}

// Hiding YouTube's overlay (content script youtube-clean.js): on unless switched off here.
const hide = document.getElementById('hide');
hide.checked = (await chrome.storage.local.get('hideOverlay')).hideOverlay !== false;
hide.addEventListener('change', () => chrome.storage.local.set({ hideOverlay: hide.checked }));

// Proof that the content script runs: it counts every YouTube video frame it starts in.
const ov = document.getElementById('overlay-state');
const { overlayFrames, overlayAt } = await chrome.storage.local.get(['overlayFrames', 'overlayAt']);
if (!hide.checked) ov.textContent = 'Hiding is switched off.';
else if (!overlayFrames) ov.textContent = 'Not seen yet: open a YouTube video in Owntube (reload that page) and look here again. If it stays empty, Chrome may have switched the extension off after the update: check chrome://extensions.';
else ov.textContent = `Running: it started in ${overlayFrames} YouTube video frame${overlayFrames === 1 ? '' : 's'}, last at ${new Date(overlayAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`;

// For troubleshooting: copy the shape (tags, class names, shown/hidden, sizes; no text) of the
// YouTube player on the current tab, so it can be pasted back to whoever maintains Owntube.
document.getElementById('inspect').addEventListener('click', async () => {
  const out = document.getElementById('inspect-result');
  out.textContent = '';
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const r = await chrome.tabs.sendMessage(tab.id, { type: 'owntube-inspect' });
    await navigator.clipboard.writeText(r.report);
    out.textContent = `Copied (${r.report.split('\n').length} lines). Paste it into the chat.`;
  } catch {
    out.textContent = 'No YouTube video found on this tab. Open Owntube, play a video, then try again.';
  }
});
