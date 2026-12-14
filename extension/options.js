import { DISCLOSURE, getConfig, cleanServer } from './shared.js';

const box = document.getElementById('disclosure');
for (const line of DISCLOSURE) {
  const p = document.createElement('p');
  p.textContent = line;
  box.append(p);
}
const server = document.getElementById('server');
const token = document.getElementById('token');
const result = document.getElementById('result');

let cfg = { managed: false };
document.getElementById('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!cfg.managed) await chrome.storage.local.set({ serverUrl: cleanServer(server.value), token: token.value.trim() });
  result.className = 'muted';
  result.textContent = 'Testing…';
  const { acknowledged } = await chrome.storage.local.get('acknowledged');
  const r = await chrome.runtime.sendMessage({ type: 'report-now' });
  if (r?.lastError) {
    result.className = 'err';
    result.textContent = `Could not reach Owntube: ${r.lastError}`;
  } else {
    result.className = 'ok';
    result.textContent = `Connected${r?.child ? ` for ${r.child}` : ''}.${acknowledged ? '' : ' It starts counting once the notice has been read (it opens again when Chrome starts).'}`;
  }
});

getConfig().then((c) => {
  cfg = c;
  server.value ||= c.serverUrl;
  token.value ||= c.token;
  if (c.managed) {
    server.value = c.serverUrl;
    token.value = c.token;
    server.readOnly = true;
    token.readOnly = true;
    document.getElementById('managed').hidden = false;
  }
});
