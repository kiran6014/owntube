import { DISCLOSURE, getConfig, cleanServer } from './shared.js';
import { GOOGLE } from './explain.js';

const box = document.getElementById('disclosure');
for (const line of DISCLOSURE) {
  const p = document.createElement('p');
  p.textContent = line;
  box.append(p);
}
const server = document.getElementById('server');
const token = document.getElementById('token');
const result = document.getElementById('result');
const isExplain = (t) => /^otp_/.test(String(t).trim());

let cfg = { managed: false };
document.getElementById('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  // The parent's own token in the child's box: it belongs in the one below.
  if (!cfg.managed && isExplain(token.value)) {
    eServer.value = server.value;
    eToken.value = token.value.trim();
    token.value = '';
    result.className = 'muted';
    result.textContent = 'This token is for your own computer, so it was moved to the box below.';
    document.getElementById('explain-form').requestSubmit();
    eResult.scrollIntoView({ block: 'center' });
    return;
  }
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

getConfig().then(async (c) => {
  cfg = c;
  // Version 1.5.0 kept the parent's own token as a child's: move it.
  if (!c.managed && isExplain(c.token)) {
    await chrome.storage.local.remove(['serverUrl', 'token', 'lastError', 'lastErrorAt']);
    eServer.value ||= c.serverUrl;
    eToken.value ||= c.token;
    const { explainToken } = await chrome.storage.local.get('explainToken');
    if (!explainToken) say('err', 'Your token was in the wrong box. It is here now: press Allow Google and connect.');
    return;
  }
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

// ---------- the parent's own computer: explanations from Google ----------
const eServer = document.getElementById('explain-server');
const eToken = document.getElementById('explain-token');
const eResult = document.getElementById('explain-result');
const eOff = document.getElementById('explain-off');
const say = (kind, text) => {
  eResult.className = kind;
  eResult.textContent = text;
};

document.getElementById('explain-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  // Asked first, while Chrome still counts this as your click.
  const allowed = (await chrome.permissions.contains(GOOGLE)) || (await chrome.permissions.request(GOOGLE).catch(() => false));
  if (!allowed) return say('err', 'Not connected: Chrome was not allowed to use google.com.');
  if (/^otx_/.test(eToken.value.trim())) return say('err', 'This token is for a child’s computer. For your own, make one on Owntube’s 💡 Explanations page; it starts with otp_.');
  if (!isExplain(eToken.value)) return say('err', 'This is not an explanations token. Make one on Owntube’s 💡 Explanations page; it starts with otp_.');
  await chrome.storage.local.set({ explainServer: cleanServer(eServer.value), explainToken: eToken.value.trim() });
  say('muted', 'Testing…');
  const r = await chrome.runtime.sendMessage({ type: 'explain-test' });
  if (r?.ok) say('ok', 'Connected. 💡 Explain in Owntube now saves the answers.');
  else say('err', `Could not reach Owntube: ${r?.error || 'no answer'}`);
  eOff.hidden = false;
});
eOff.addEventListener('click', async () => {
  await chrome.storage.local.remove(['explainServer', 'explainToken', 'explainUnsent', 'explainError']);
  await chrome.permissions.remove(GOOGLE).catch(() => {});
  eToken.value = '';
  eOff.hidden = true;
  say('muted', 'Disconnected. The extension can no longer use google.com.');
});
chrome.storage.local.get(['explainServer', 'explainToken', 'explainError']).then((s) => {
  eServer.value ||= s.explainServer || '';
  eToken.value ||= s.explainToken || '';
  eOff.hidden = !s.explainToken;
  if (s.explainToken) say(s.explainError ? 'err' : 'ok', s.explainError ? `Connected, but the last try failed: ${s.explainError}` : 'Connected.');
});
