// The 💡 Explanations page (parent): choose whom 💡 Explain asks, set up the
// Chrome extension or the Gemini key, pick videos, and let every line be asked.
// Shows how the run went.
import { api } from './api.js';
import { h, toast, confirmDialog, openModal, formatTime, prefs } from './ui.js';
import { answerOf } from './test-core.js';
import { state } from './state.js';
import { DEFAULT_ENGINE, ENGINES } from './explain-prompt.js';

const put = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
const when = (iso) => new Date(iso).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });
const lines = (n) => `${n} line${n === 1 ? '' : 's'}`;
const POLL_MS = 5000;
const HEADINGS = { waiting: '⏳ Waiting', running: '▶ Running', finished: '✓ Finished', stopped: '■ Stopped', blocked: '⚠ It could not go on' };
/** Who does a run: the extension (Google window) or the server. */
const VIAS = { chrome: 'the Chrome extension', gemini: 'the Gemini API', readyserver: 'ReadyServer' };

/** The parts of the list, in this order. */
const GROUPS = {
  ready: ['💬 Subtitles ready', 'Marked 💬 on the Subtitles page, and with lines to explain.'],
  notReady: ['Subtitles not ready yet', 'Some lines have text, but the video is not marked 💬. Finish it under 💬 Subtitles first.'],
  done: ['✓ All explained', ''],
};
/** The sort button goes through these. */
const SORTS = { newest: 'Newest first', title: 'Title A–Z', left: 'Most lines to explain' };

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
  const list = h('div', { class: 'explain-list' });
  const filterBox = h('div', { class: 'chips', role: 'group', 'aria-label': 'Which videos to show' });
  const sortBtn = h('button', { class: 'btn small', type: 'button', onclick: () => {
    const all = Object.keys(SORTS);
    sort = all[(all.indexOf(sort) + 1) % all.length];
    prefs.set('explainSort', sort);
    drawList();
  } });
  const startBtn = h('button', { class: 'btn primary', type: 'button', onclick: start });
  const engineBox = h('section', { class: 'panel explain-engines', 'aria-label': 'Whom to ask' });
  const viaBox = h('div', { class: 'explain-via' });
  const keyBox = h('section', { class: 'panel', 'aria-label': 'Gemini API' });
  const listBox = h('section', { class: 'panel' },
    h('h2', {}, 'Explain all loops of a video'),
    h('p', { class: 'muted small' }, 'Only lines without an explanation are asked, each French line once.'),
    h('div', { class: 'explain-filter' }, filterBox, sortBtn),
    list,
    viaBox,
    h('div', { class: 'controls' }, startBtn));
  put(host, root);
  put(root,
    h('div', { class: 'page-header' }, h('h1', {}, '💡 Explanations'), h('p', { class: 'sub' }, 'Explanations saved on your loops. Only you see them, not the children.')),
    runBox, engineBox, listBox, linkBox, keyBox);

  let data = null;
  let drawn = {}; // what each part shows, so it is not drawn again under your mouse
  let via = null; // how the next run asks; at first like 💡 Explain
  let filter = 'all'; // or one of GROUPS
  let sort = SORTS[prefs.get('explainSort', 'newest')] ? prefs.get('explainSort', 'newest') : 'newest';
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
      const r = await api.explainRun(ids, via);
      chosen.clear();
      drawn.list = null;
      return r;
    }, (r) => `${lines(r.added)} added.${r.run.via !== 'chrome' ? '' : data.extension.online ? ' It starts within a minute.' : ''}`);
  }

  function drawRun() {
    const { run, extension } = data;
    runBox.hidden = !run;
    if (!run || !changed('run', [run, extension.online, data.gemini.on])) return;
    const byServer = run.via !== 'chrome';
    const offline = !byServer && run.active && !extension.online;
    const later = run.active && run.waitUntil;
    const others = ways().filter((v) => v !== run.via);
    const btn = (label, fn, cls = 'btn small') => h('button', { class: cls, type: 'button', onclick: () => act(fn) }, label);
    put(runBox,
      h('h2', { role: 'status' }, `${HEADINGS[run.state]}${run.state === 'waiting' && !byServer ? ' for Chrome' : later ? ` for ${run.via === 'gemini' ? 'Google' : 'ReadyServer'}` : ''}`),
      run.reason ? h('p', { class: 'notice warn' }, run.reason, later ? ` It goes on by itself ${when(run.waitUntil)}.` : '', run.state === 'blocked' && !byServer ? ' Owntube does not answer such a page for you. Open Google in Chrome, deal with it there, and wait a while (an hour or more after an “unusual traffic” check) before you press Go on.' : '') : null,
      offline ? h('p', { class: 'notice warn' }, extension.linked ? (extension.allowed ? 'The Chrome extension is not answering. Open Chrome on your computer and leave it open.' : 'The extension may not use google.com yet. Open its settings and press “Allow Google and connect”.') : 'No Chrome extension is connected yet: see below.') : null,
      h('progress', { max: run.total, value: run.done + run.failed, 'aria-label': 'Lines asked' }),
      h('p', {}, h('b', {}, `${run.done} of ${lines(run.total)} saved`), run.failed ? ` · ${run.failed} failed` : '', run.left ? ` · ${run.left} to go` : ''),
      h('p', { class: 'muted small' }, `With ${VIAS[run.via]}. `, run.startedAt ? `Started ${when(run.startedAt)}` : `Added ${when(run.createdAt)}`, run.endedAt ? ` · ended ${when(run.endedAt)}` : ''),
      run.now && run.active ? h('p', { class: 'muted small' }, 'Now: ', h('span', { lang: 'fr' }, run.now.fr)) : null,
      h('ul', { class: 'explain-videos' }, run.videos.map((v) => h('li', {}, h('a', { href: `#/watch/${v.id}` }, v.title), h('span', { class: 'muted small' }, ` ${v.done} of ${v.total}${v.failed ? `, ${v.failed} failed` : ''}`)))),
      run.failures.length ? h('details', { open: !run.active }, h('summary', {}, `${lines(run.failures.length)} failed`), h('ul', { class: 'explain-failures' }, run.failures.map((f) => h('li', {}, h('span', { lang: 'fr' }, f.fr), h('span', { class: 'muted small' }, ` ${f.title}, ${formatTime(f.a)}: ${f.error}`))))) : null,
      h('div', { class: 'controls' },
        run.active ? btn('Stop', () => api.explainStop()) : null,
        later ? btn('Try now', () => api.explainResume(false)) : null,
        !run.active && run.left ? btn(`Go on (${run.left} left)`, () => api.explainResume(false), 'btn small primary') : null,
        run.left && (!run.active || later || offline) ? others.map((v) => btn(`Go on with ${v === 'chrome' ? 'Chrome' : ENGINES[v]}`, () => api.explainResume(false, v))) : null,
        run.failed ? btn(`Try the ${run.failed} failed again`, () => api.explainResume(true)) : null));
  }

  /** Who could do a run now. */
  const ways = () => ['chrome', 'gemini', 'readyserver'].filter((v) => (v === 'chrome' ? data.extension.linked : v !== 'gemini' || data.gemini.on));

  const checkBtn = (engine, label, done) => {
    const check = h('button', { class: 'btn small', type: 'button', onclick: async () => {
      check.disabled = true;
      try {
        await api.explainCheck(engine);
        toast(done);
      } catch (err) {
        toast(err.message, 'error', 9000);
      }
      check.disabled = false;
    } }, label);
    return check;
  };

  function drawEngines() {
    const { engine, gemini, readyserver, extension: x } = data;
    if (!changed('engines', [engine, gemini, readyserver, x.linked, x.online, x.current])) return;
    const choose = (choice, done) => act(() => api.explainEngine(choice), done);
    const about = {
      google: ['Opens beside the video and stays open: the next lines go on in the same conversation, and you can ask your own questions there. ', x.online && !x.current ? 'Your extension is an older version: install 1.6.0 (⚙ Settings) and it saves the answers for you.' : x.linked ? 'The extension saves the answers.' : 'With the Chrome extension the answers are saved for you; without it you paste them.'],
      gemini: ['Owntube asks Google’s API: no window, also on the phone. Often busy with a free key; it then tries again for up to a minute. ', gemini.on ? '' : 'No key is set yet: see below.'],
      readyserver: ['The free AI that comes with a server rented at ReadyServer: no window, no key, no limit per day, also on the phone. Works only when Owntube runs on that server.'],
    };
    const model = h('select', { 'aria-label': 'Model of ReadyServer', onchange: (e) => choose({ readyModel: e.target.value }, 'Saved.') },
      readyserver.models.map((m) => h('option', { value: m, selected: m === readyserver.model }, m === 'qwen3.8-27b' ? `${m} (thinks first, slower)` : m)));
    put(engineBox,
      h('h2', {}, 'Whom does 💡 Explain ask?'),
      h('p', { class: 'muted small' }, 'Try all three on the same line: the last answer of each is kept, and you can switch between them under the video.'),
      Object.entries(ENGINES).map(([id, name]) => h('div', { class: 'explain-engine' },
        h('label', {},
          h('input', { type: 'radio', name: 'explain-engine', value: id, checked: id === engine, disabled: id === 'gemini' && !gemini.on && engine !== id, onchange: () => choose({ engine: id }, `💡 Explain now asks: ${name}.`) }),
          h('span', {}, h('b', {}, name), id === DEFAULT_ENGINE || id === 'google' ? h('span', { class: 'muted small' }, id === 'google' ? ' (backup)' : ' (default)') : null, h('span', { class: 'muted small explain-about' }, about[id]))),
        id === 'readyserver' ? h('div', { class: 'controls' }, h('label', { class: 'explain-with' }, 'Model ', model), checkBtn('readyserver', 'Test the connection', 'ReadyServer’s AI answers and has the model.')) : null)),
      h('p', { class: 'muted small' }, 'Each of them gets only the French and English line and the tutor prompt. ReadyServer says it does not log what is asked or answered.'));
  }

  function drawKey() {
    const { gemini } = data;
    if (!changed('key', gemini)) return;
    const out = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
    const steps = h('ol', { class: 'steps' },
      h('li', {}, 'Open ', out('https://aistudio.google.com/apikey', 'Google AI Studio › API keys'), ' and sign in with your own Google account. Press Create API key and copy it. A card is not needed for the free use.'),
      h('li', {}, 'On the computer or server that runs Owntube, open the file ', h('code', {}, '.env'), ' and add the line ', h('code', {}, 'GEMINI_API_KEY=your-key'), '.'),
      h('li', {}, 'In that folder run ', h('code', {}, 'docker compose up -d'), ', then open this page again.'));
    put(keyBox,
      h('h2', {}, 'Gemini API'),
      gemini.problem ? h('p', { class: 'notice warn' }, gemini.problem) : null,
      gemini.on
        ? h('p', {}, '✓ A key is set (model ', h('code', {}, gemini.model), ').')
        : h('p', {}, 'No key is set. You need one only to use Gemini.'),
      gemini.on ? null : steps,
      h('p', { class: 'muted small' }, 'The free use has a limit per minute and per day; ', out('https://aistudio.google.com/rate-limit', 'AI Studio shows yours'), '. Google may use what is sent for free to improve its products, and people may read it. Owntube sends only the French and English line and the tutor prompt: no names, titles or anything about the children. The key is for you: Google does not allow anyone under 18 to use it.'),
      gemini.on ? h('div', { class: 'controls' }, checkBtn('gemini', 'Check the key', 'The key works, and Google knows the model.')) : null);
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
      h('li', {}, 'On your own computer, install the extension or update it to 1.6.0 or newer: ', h('a', { href: '#/settings' }, 'Settings › Chrome extension'), '.'),
      h('li', {}, 'Press Make a token here and copy it.'),
      h('li', {}, 'In Chrome click the extension’s icon › Settings. Under “On your own computer” (the lower box) paste the address and the token, press Allow Google and connect, and allow google.com.'),
      h('li', {}, 'For a night run: leave Chrome open and the laptop lid open, on the charger. The screen may go dark; the extension keeps the computer awake.'));
    put(linkBox,
      h('h2', {}, 'Your Chrome'),
      h('p', {}, x.online ? `✓ Connected (extension ${x.version}).` : !x.linked ? 'Not connected. Until then you paste Google’s answers yourself.' : x.lastSeenAt ? `Not answering right now. Last seen ${when(x.lastSeenAt)}.` : 'Waiting for the extension to connect.'),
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
    const left = (v) => counts.get(v.id).lines - counts.get(v.id).saved;
    const untold = (v) => v.loops.filter((l) => !answerOf(l).fr).length; // loops without text
    const groupOf = (v) => (left(v) <= 0 ? 'done' : v.textVerified ? 'ready' : 'notReady');
    if (!changed('list', [data.videos, [...inRun], videos.map((v) => [v.title, v.textVerified, untold(v)]), filter, sort])) return;
    const added = (v) => String(v.addedAt || '');
    const order = {
      newest: (x, y) => added(y).localeCompare(added(x)),
      title: (x, y) => x.title.localeCompare(y.title, undefined, { numeric: true }),
      left: (x, y) => left(y) - left(x),
    }[sort];
    const groups = Object.fromEntries(Object.keys(GROUPS).map((g) => [g, videos.filter((v) => groupOf(v) === g).sort(order)]));
    // What you ticked must stay in sight.
    const chip = (id, name, n) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(filter === id), onclick: () => {
      filter = id;
      if (id !== 'all') for (const v of videos) if (groupOf(v) !== id) chosen.delete(v.id);
      drawList();
    } }, `${name} (${n})`);
    put(filterBox, chip('all', 'All', videos.length), Object.entries(GROUPS).map(([id, [name]]) => chip(id, name, groups[id].length)));
    sortBtn.textContent = `⇅ ${SORTS[sort]}`;
    sortBtn.title = 'Change the order';
    const row = (v) => {
      const { lines: all, saved } = counts.get(v.id);
      return h('li', { class: 'subs-row', dataset: { id: v.id } },
        h('label', {},
          h('input', { type: 'checkbox', checked: chosen.has(v.id), disabled: saved >= all || inRun.has(v.id), onchange: (e) => { if (e.target.checked) chosen.add(v.id); else chosen.delete(v.id); label(); } }),
          h('span', { class: 'subs-title' }, v.title)),
        h('span', { class: 'muted small' }, saved >= all ? `✓ all ${lines(all)} explained` : `${saved} of ${lines(all)} explained${inRun.has(v.id) ? ' · in the run' : ''}`, untold(v) ? ` · ${untold(v)} without text` : ''));
    };
    const shown = Object.keys(GROUPS).filter((g) => (filter === 'all' ? groups[g].length : g === filter));
    put(list, !videos.length ? h('p', { class: 'muted' }, 'No loops with French text yet. Read or type them under 💬 Subtitles.') : shown.map((g) => h('section', { dataset: { group: g } },
      h('h3', {}, `${GROUPS[g][0]} `, h('span', { class: 'muted' }, `· ${groups[g].length}`)),
      GROUPS[g][1] ? h('p', { class: 'muted small' }, GROUPS[g][1]) : null,
      groups[g].length ? h('ul', { class: 'subs-list' }, groups[g].map(row)) : h('p', { class: 'muted' }, 'None.'))));
  }

  function drawVia() {
    const can = ways();
    via ||= data.engine === 'google' ? 'chrome' : data.engine;
    if (!can.includes(via)) via = 'chrome'; // the key is gone
    if (!changed('via', [can, via])) return;
    const about = { gemini: 'About ten seconds per line, until the free limit of the day; then it goes on the next day by itself.', readyserver: 'One line after the other; how fast depends on how busy it is.', chrome: 'About half a minute per line, so 100 lines take roughly an hour.' };
    put(viaBox,
      h('label', { class: 'explain-with' }, 'Ask with ', h('select', { onchange: (e) => { via = e.target.value; drawVia(); } },
        [...new Set(['chrome', ...can])].map((v) => h('option', { value: v, selected: via === v }, VIAS[v])))),
      h('p', { class: 'muted small' }, about[via]));
  }

  function draw() {
    drawRun();
    drawEngines();
    drawKey();
    drawVia();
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
