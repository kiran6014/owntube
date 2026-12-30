import { DISCLOSURE, getConfig, cleanServer } from './shared.js';
import { GOOGLE } from './explain.js';
import { PICTURES, picturesFor } from './pictures.js';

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

// ---------- the parent's own computer: pictures for video notes ----------
const pServer = document.getElementById('pictures-server');
const pResult = document.getElementById('pictures-result');
const pOff = document.getElementById('pictures-off');
const sayP = (kind, text) => {
  pResult.className = kind;
  pResult.textContent = text;
};
document.getElementById('pictures-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  // Asked first, while Chrome still counts this as your click.
  const allowed = await chrome.permissions.request(PICTURES).catch(() => false);
  if (!allowed) return sayP('err', 'Not switched on: Chrome was not allowed to take pictures. Owntube asks to share the tab instead.');
  await chrome.storage.local.set({ picturesServer: cleanServer(pServer.value) });
  const r = await chrome.runtime.sendMessage({ type: 'pictures-on' });
  if (!r?.ok) return sayP('err', `Not switched on: ${r?.error || 'check the address.'}`);
  pOff.hidden = false;
  sayP('ok', 'Switched on. Note and Snapshot in Owntube now take their picture here.');
});
pOff.addEventListener('click', async () => {
  await chrome.storage.local.remove('picturesServer');
  await chrome.permissions.remove(PICTURES).catch(() => {});
  pOff.hidden = true;
  sayP('muted', 'Switched off. Owntube asks to share the tab again.');
});
Promise.all([chrome.storage.local.get(['picturesServer', 'explainServer']), getConfig(), picturesFor()]).then(([s, c, on]) => {
  // A child's Chrome is never asked for this.
  document.getElementById('pictures').hidden = Boolean(c.managed || (c.token && !isExplain(c.token)));
  pServer.value ||= s.picturesServer || s.explainServer || '';
  pOff.hidden = !s.picturesServer;
  if (s.picturesServer) sayP(on ? 'ok' : 'err', on ? 'Switched on.' : 'Chrome no longer allows it. Press Allow and switch on.');
});
