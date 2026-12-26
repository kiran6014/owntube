// The 💡 Explanations page (parent): connect the Chrome extension, pick videos,
// and let it ask Google for every line overnight. Shows how the run went.
import { api } from './api.js';
import { h, toast, confirmDialog, openModal, formatTime } from './ui.js';
import { state } from './state.js';

const put = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
const when = (iso) => new Date(iso).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });
const lines = (n) => `${n} line${n === 1 ? '' : 's'}`;
const POLL_MS = 5000;
const HEADINGS = { waiting: '⏳ Waiting for Chrome', running: '▶ Running', finished: '✓ Finished', stopped: '■ Stopped', blocked: '⚠ Google stopped it' };

let view = null;
let timer = null;

/** `picked`: a video to tick at first (from its watch page). */
export function renderExplanations(host, picked) {
  // The library is loaded again whenever something was saved: keep what is on the page.
  if (view?.host === host && host.contains(view.root)) return;
  clearInterval(timer);
  const root = h('div', {});
  view = { host, root };
  const runBox = h('section', { class: 'panel explain-run', 'aria-label': 'The run', hidden: true });
  const linkBox = h('section', { class: 'panel' });
  const list = h('ul', { class: 'subs-list' });
  const startBtn = h('button', { class: 'btn primary', type: 'button', onclick: start });
  const listBox = h('section', { class: 'panel' },
    h('h2', {}, 'Explain all loops of a video'),
    h('p', { class: 'muted small' }, 'Only lines without an explanation are asked, each French line once. About half a minute per line, so 100 lines take roughly an hour.'),
    list,
    h('div', { class: 'controls' }, startBtn));
  put(host, root);
  put(root,
    h('div', { class: 'page-header' }, h('h1', {}, '💡 Explanations'), h('p', { class: 'sub' }, 'Google’s explanations, saved on your loops. Only you see them, not the children.')),
    runBox, linkBox, listBox);

  let data = null;
  let drawn = {}; // what each part shows, so it is not drawn again under your mouse
  const chosen = new Set(picked ? [picked] : []);
  const changed = (part, value) => {
    const key = JSON.stringify(value);
    if (drawn[part] === key) return false;
    drawn[part] = key;
    return true;
  };

  async function act(fn, done) {
    try {
      const r = await fn();
      data = { ...data, ...r };
      if (done) toast(typeof done === 'function' ? done(r) : done);
      draw();
    } catch (err) {
      toast(err.message, 'error');
    }
  }
  function start() {
    const ids = [...chosen];
    act(async () => {
      const r = await api.explainRun(ids);
      chosen.clear();
      drawn.list = null;
      return r;
    }, (r) => `${lines(r.added)} added.${data.extension.online ? ' It starts within a minute.' : ''}`);
  }

  function drawRun() {
    const { run, extension } = data;
    runBox.hidden = !run;
    if (!run || !changed('run', [run, extension.online])) return;
    const offline = run.active && !extension.online;
    const btn = (label, fn, cls = 'btn small') => h('button', { class: cls, type: 'button', onclick: () => act(fn) }, label);
    put(runBox,
      h('h2', { role: 'status' }, HEADINGS[run.state]),
      run.reason ? h('p', { class: 'notice warn' }, run.reason, run.state === 'blocked' ? ' Owntube does not answer such a page for you. Open Google in Chrome, deal with it there, and wait a while (an hour or more after an “unusual traffic” check) before you press Go on.' : '') : null,
      offline ? h('p', { class: 'notice warn' }, extension.linked ? (extension.allowed ? 'The Chrome extension is not answering. Open Chrome on your computer and leave it open.' : 'The extension may not use google.com yet. Open its settings and press “Allow Google and connect”.') : 'No Chrome extension is connected yet: see below.') : null,
      h('progress', { max: run.total, value: run.done + run.failed, 'aria-label': 'Lines asked' }),
      h('p', {}, h('b', {}, `${run.done} of ${lines(run.total)} saved`), run.failed ? ` · ${run.failed} failed` : '', run.left ? ` · ${run.left} to go` : ''),
      h('p', { class: 'muted small' }, run.startedAt ? `Started ${when(run.startedAt)}` : `Added ${when(run.createdAt)}`, run.endedAt ? ` · ended ${when(run.endedAt)}` : ''),
      run.now && run.active ? h('p', { class: 'muted small' }, 'Now: ', h('span', { lang: 'fr' }, run.now.fr)) : null,
      h('ul', { class: 'explain-videos' }, run.videos.map((v) => h('li', {}, h('a', { href: `#/watch/${v.id}` }, v.title), h('span', { class: 'muted small' }, ` ${v.done} of ${v.total}${v.failed ? `, ${v.failed} failed` : ''}`)))),
      run.failures.length ? h('details', { open: !run.active }, h('summary', {}, `${lines(run.failures.length)} failed`), h('ul', { class: 'explain-failures' }, run.failures.map((f) => h('li', {}, h('span', { lang: 'fr' }, f.fr), h('span', { class: 'muted small' }, ` ${f.title}, ${formatTime(f.a)}: ${f.error}`))))) : null,
      h('div', { class: 'controls' },
        run.active ? btn('Stop', () => api.explainStop()) : null,
        !run.active && run.left ? btn(`Go on (${run.left} left)`, () => api.explainResume(false), 'btn small primary') : null,
        run.failed ? btn(`Try the ${run.failed} failed again`, () => api.explainResume(true)) : null));
  }

  function drawLink() {
    const { extension: x } = data;
    if (!changed('link', [x.linked, x.online, x.allowed, x.version])) return;
    const make = h('button', { class: `btn small${x.linked ? '' : ' primary'}`, type: 'button', onclick: async () => {
      if (x.linked && !(await confirmDialog({ title: 'Make a new token?', message: 'The extension stops saving until you paste the new token into it.', confirm: 'Make new' }))) return;
      act(async () => {
        const { token, ...rest } = await api.explainToken();
        showToken(token);
        return rest;
      });
    } }, x.linked ? 'New token' : 'Make a token');
    const steps = h('ol', { class: 'steps' },
      h('li', {}, 'On your own computer, install the extension or update it to 1.5.0 or newer: ', h('a', { href: '#/settings' }, 'Settings › Chrome extension'), '.'),
      h('li', {}, 'Press Make a token here and copy it.'),
      h('li', {}, 'In Chrome click the extension’s icon › Settings. Under “On your own computer” (the lower box) paste the address and the token, press Allow Google and connect, and allow google.com.'),
      h('li', {}, 'For a night run: leave Chrome open and the laptop lid open, on the charger. The screen may go dark; the extension keeps the computer awake.'));
    put(linkBox,
      h('h2', {}, 'Your Chrome'),
      h('p', {}, x.online ? `✓ Connected (extension ${x.version}).` : !x.linked ? 'Not connected. Until then 💡 Explain opens Google and you paste the answer yourself.' : x.lastSeenAt ? `Not answering right now. Last seen ${when(x.lastSeenAt)}.` : 'Waiting for the extension to connect.'),
      x.online ? h('details', {}, h('summary', {}, 'How to set it up'), steps) : steps,
      h('p', { class: 'muted small' }, 'Google does not allow automated use of its search pages. Lines are asked one at a time with a random pause of 1 to 10 seconds, but Google can still notice and may show a check or pause AI Mode for you for a while. If it does, the run stops and tells you here.'),
      h('div', { class: 'controls' }, make, x.linked ? h('button', { class: 'btn small', type: 'button', onclick: () => act(() => api.explainUnlink(), 'Disconnected.') }, 'Disconnect') : null));
  }

  function showToken(token) {
    const field = h('input', { type: 'text', readonly: true, value: token, 'aria-label': 'Token', onfocus: (e) => e.target.select() });
    openModal((close) => h('div', { class: 'dialog-body' },
      h('header', { class: 'dialog-header' }, h('h2', {}, 'Explanations token')),
      h('p', {}, 'Paste this into the extension’s settings in your own Chrome, not on a child’s computer. It is shown only now.'),
      field,
      h('p', { class: 'muted small' }, 'Owntube address: ', h('code', {}, location.origin)),
      h('footer', { class: 'dialog-footer' }, h('button', { class: 'btn primary', type: 'button', onclick: () => close() }, 'Done'))));
  }

  function drawList() {
    const counts = new Map(data.videos.map((v) => [v.id, v]));
    const inRun = new Set(data.run?.active ? data.run.videos.filter((v) => v.done + v.failed < v.total).map((v) => v.id) : []);
    const videos = state.videos.filter((v) => counts.get(v.id)?.lines);
    for (const id of chosen) if (!counts.get(id) || counts.get(id).saved >= counts.get(id).lines) chosen.delete(id);
    const label = () => {
      const n = videos.filter((v) => chosen.has(v.id)).reduce((sum, v) => sum + counts.get(v.id).lines - counts.get(v.id).saved, 0);
      startBtn.textContent = n ? `💡 Explain ${lines(n)}` : '💡 Explain';
      startBtn.disabled = !n;
    };
    label();
    if (!changed('list', [data.videos, [...inRun], videos.map((v) => v.title)])) return;
    put(list, videos.length ? videos.map((v) => {
      const { lines: all, saved } = counts.get(v.id);
      return h('li', { class: 'subs-row', dataset: { id: v.id } },
        h('label', {},
          h('input', { type: 'checkbox', checked: chosen.has(v.id), disabled: saved >= all || inRun.has(v.id), onchange: (e) => { if (e.target.checked) chosen.add(v.id); else chosen.delete(v.id); label(); } }),
          h('span', { class: 'subs-title' }, v.title)),
        h('span', { class: 'muted small' }, saved >= all ? `✓ all ${lines(all)} explained` : `${saved} of ${lines(all)} explained${inRun.has(v.id) ? ' · in the run' : ''}`));
    }) : h('li', { class: 'muted' }, 'No loops with French text yet. Read or type them under 💬 Subtitles.'));
  }

  function draw() {
    drawRun();
    drawLink();
    drawList();
  }
  async function look() {
    if (!host.contains(root)) {
      clearInterval(timer);
      return;
    }
    try {
      data = await api.explain();
      draw();
    } catch (err) {
      if (!data) put(runBox, h('p', { class: 'notice warn' }, err.message));
      runBox.hidden = false;
    }
  }
  look();
  timer = setInterval(() => !document.hidden && look(), POLL_MS);
}
