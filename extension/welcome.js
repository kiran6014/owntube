import { DISCLOSURE, getConfig } from './shared.js';

const box = document.getElementById('disclosure');
for (const line of DISCLOSURE) {
  const p = document.createElement('p');
  p.textContent = line;
  box.append(p);
}
const status = document.getElementById('status');
const btn = document.getElementById('ack');

async function show() {
  const [{ acknowledged }, cfg] = await Promise.all([chrome.storage.local.get('acknowledged'), getConfig()]);
  if (cfg.serverUrl) document.getElementById('server').textContent = new URL(cfg.serverUrl).host;
  btn.hidden = Boolean(acknowledged);
  status.textContent = acknowledged
    ? cfg.token
      ? 'You have read this. The extension is on.'
      : 'You have read this. The extension starts once your parent connects it to Owntube.'
    : '';
}
btn.addEventListener('click', async () => {
  await chrome.storage.local.set({ acknowledged: new Date().toISOString() });
  show();
});
show();
