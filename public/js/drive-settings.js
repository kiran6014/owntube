// Settings › Video notes and OneDrive (parent): the one-time setup, the folder and
// the size of the pictures.
import { api } from './api.js';
import { formDialog, formatBytes, h, openModal, toast } from './ui.js';
import { foldPanel } from './settings-page.js';
import { saveSettings, settings } from './settings.js';
import { SIZES, byExtension, canShareTab } from './capture.js';
import { driveStatus, lookAtDrive, onDrive, setDrive } from './drive-status.js';

const out = (href, text) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);

const steps = () => h('ol', { class: 'drive-steps' },
  h('li', {}, 'Microsoft lets apps in only through a free Azure account. If you have none, ', out('https://azure.microsoft.com/free', 'make one'), ' with the Microsoft account of your OneDrive. It asks for a phone number and a card to check who you are; what Owntube uses costs nothing.'),
  h('li', {}, 'Open ', out('https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade', 'App registrations'), ' and press ', h('b', {}, 'New registration'), '. Name: ', h('b', {}, 'Owntube'), '. Supported account types: ', h('b', {}, 'Personal Microsoft accounts only'), '. Leave the redirect URI empty. Press ', h('b', {}, 'Register'), '.'),
  h('li', {}, 'In the app’s menu open ', h('b', {}, 'Authentication'), '. Under Settings (or Advanced settings) switch ', h('b', {}, 'Allow public client flows'), ' on and save.'),
  h('li', {}, 'On the app’s ', h('b', {}, 'Overview'), ' copy the ', h('b', {}, 'Application (client) ID'), ' and paste it here.'));

export function drivePanel() {
  const body = h('div', { class: 'drive-body' });
  const panel = foldPanel({ id: 'onedrive', icon: '📝', title: 'Video notes and OneDrive', summary: 'Where the pictures of your notes go, and their size' }, body);
  let busy = false;
  let poll = null;

  async function run(fn) {
    if (busy) return;
    busy = true;
    try {
      const r = await fn();
      setDrive(r.onedrive);
      return r;
    } catch (err) {
      toast(err.message, 'error', 7000);
    } finally {
      busy = false;
    }
  }

  const sizePick = () => h('label', { class: 'field narrow' }, h('span', {}, 'Picture size'), h('select', { onchange: (e) => saveSettings({ noteSize: e.target.value }).then(() => toast('Picture size saved.', 'info', 1800)).catch((err) => toast(err.message, 'error')) }, SIZES.map(([v, t]) => h('option', { value: v, selected: v === settings().noteSize }, t))),
    h('small', { class: 'hint' }, 'Pictures are compressed, and never made larger than they are on the screen.'));

  // Only where a tab can be shared (a computer): elsewhere the extension doesn't exist either.
  const how = () => (byExtension()
    ? h('p', { class: 'muted small' }, '✓ The Owntube extension takes the pictures: no question, and no sharing bar.')
    : canShareTab()
      ? h('p', { class: 'muted small' }, 'Chrome shows a bar while this tab is shared for pictures. To be rid of it, get the extension 1.7.0 or newer (under ', h('b', {}, 'Chrome extension'), ' on this page), open its Settings, and switch on ', h('b', {}, 'Pictures for video notes'), '.')
      : null);

  let drawn = '';
  function draw() {
    const s = driveStatus();
    // What you are typing stays: only a real change is drawn.
    const now = JSON.stringify(s);
    if (now === drawn) return;
    drawn = now;
    clearTimeout(poll);
    if (!s) return body.replaceChildren(h('p', { class: 'muted' }, 'Looking…'));
    if (s.pending) {
      poll = setTimeout(function again() {
        if (!body.isConnected) return;
        lookAtDrive().then(() => { if (driveStatus()?.pending) poll = setTimeout(again, 2500); });
      }, 2500);
      return body.replaceChildren(
        h('p', {}, 'Open ', out(s.pending.url, s.pending.url.replace(/^https:\/\/(www\.)?/, '')), ', type this code, sign in and accept:'),
        h('p', { class: 'drive-code' }, s.pending.code),
        h('p', { class: 'muted', role: 'status' }, 'Waiting for Microsoft… This page goes on by itself.'),
        h('div', { class: 'controls' }, h('button', { class: 'btn', type: 'button', onclick: () => run(api.onedriveCancel) }, 'Cancel')));
    }
    const problem = s.state === 'problem' ? h('p', { class: 'notice warn', role: 'alert' }, s.message) : null;
    if (s.connected && s.kind !== 'signin') {
      return body.replaceChildren(...[
        problem || h('p', {}, '✓ Connected', s.account ? [' as ', h('b', {}, s.account)] : '', '.'),
        h('p', {}, 'Folder: ', h('b', {}, s.folder || 'none')),
        s.space ? h('p', { class: 'muted small' }, `${formatBytes(s.space.used)} of ${formatBytes(s.space.total)} used in your OneDrive.`) : null,
        h('div', { class: 'controls' },
          h('button', { class: 'btn', type: 'button', onclick: chooseFolder }, '📁 Choose a folder'),
          h('button', { class: 'btn', type: 'button', onclick: () => run(() => api.onedrive(true)).then((r) => r?.onedrive.state === 'ok' && toast('OneDrive works.')) }, '↻ Check now'),
          h('button', { class: 'btn', type: 'button', title: 'Your notes and the pictures in OneDrive stay', onclick: () => run(api.onedriveDisconnect) }, 'Disconnect')),
        sizePick(),
        how(),
      ].filter(Boolean));
    }
    const id = h('input', { type: 'text', value: s.clientId, placeholder: '1a2b3c4d-…', maxlength: 60, autocomplete: 'off', spellcheck: 'false' });
    const go = h('button', { class: 'btn primary', type: 'submit' }, 'Connect');
    body.replaceChildren(...[
      problem,
      h('p', {}, 'The pictures of your notes are saved in your own OneDrive. Owntube keeps only where each one is, and shows it on every device you log in on. Notes with text and time work without OneDrive.'),
      h('details', { class: 'help', open: !s.clientId }, h('summary', {}, 'Set up once, about 10 minutes'), steps()),
      h('form', { class: 'drive-connect', onsubmit: (e) => { e.preventDefault(); go.disabled = true; run(() => api.onedriveConnect(id.value.trim())).finally(() => { go.disabled = false; }); } },
        h('label', { class: 'field' }, h('span', {}, 'Application (client) ID'), id), go),
      sizePick(),
      how(),
    ].filter(Boolean));
  }

  async function chooseFolder() {
    const first = await run(() => api.onedriveFolders(''));
    if (!first) return;
    let here = first.here;
    const chosen = await openModal((close) => {
      const box = h('div', { class: 'dialog-body' });
      const open = async (fn) => {
        const r = await run(fn);
        if (!r) return;
        here = r.here;
        show();
      };
      function show() {
        box.replaceChildren(
          h('header', { class: 'dialog-header' }, h('h2', {}, 'Folder for the pictures'), h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: () => close() }, '✕')),
          h('p', {}, h('b', {}, here.path)),
          h('ul', { class: 'drive-folders' },
            here.up === null ? null : h('li', {}, h('button', { class: 'btn small', type: 'button', onclick: () => open(() => api.onedriveFolders(here.up)) }, '↑ Up')),
            here.folders.map((f) => h('li', {}, h('button', { class: 'btn small', type: 'button', onclick: () => open(() => api.onedriveFolders(f.id)) }, `📁 ${f.name}`))),
            here.folders.length ? null : h('li', { class: 'muted' }, 'No folders in here.')),
          h('footer', { class: 'dialog-footer' },
            h('button', { class: 'btn dialog-extra', type: 'button', onclick: () => close('new') }, '＋ New folder here'),
            h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Cancel'),
            h('button', { class: 'btn primary', type: 'button', onclick: () => close('here') }, 'Use this folder')));
      }
      show();
      return box;
    });
    if (chosen === 'new') {
      const v = await formDialog({ title: `New folder in ${here.path}`, submit: 'Create and use', fields: [{ name: 'name', label: 'Name', required: true, maxlength: 100 }] });
      if (!v) return;
      const made = await run(() => api.onedriveMakeFolder(here.id, v.name));
      if (!made) return;
      here = made.here;
    }
    if (!chosen) return;
    const r = await run(() => api.onedriveFolder(here.id));
    if (r) toast(`New pictures go to ${r.onedrive.folder}. The ones you have stay where they are.`);
  }

  const stop = onDrive(() => (body.isConnected || !drawn ? draw() : stop()));
  draw();
  if (!driveStatus()) lookAtDrive();
  return panel;
}
