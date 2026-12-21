// The loop helper window (loop-helper.html). Opened by the "Owntube loops"
// bookmark from a YouTube page (js/loop-bookmarklet.js). It asks that page
// for each waiting video's description and captions, one video at a time,
// and sends them to Owntube, which makes the loops (lib/autoloops.js).
import { h } from './ui.js';

const YOUTUBE = 'https://www.youtube.com';
const VIDEO_TIMEOUT_MS = 60_000;
const PAUSE_BETWEEN_MS = 1500;
const root = document.getElementById('helper');
const opener = window.opener;

let connected = false;
let running = false;
let stopAsked = false;
let pending = null; // { id, resolve, timer }

const clock = (sec) => {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const hh = Math.floor(m / 60);
  const ss = String(s % 60).padStart(2, '0');
  return hh ? `${hh}:${String(m % 60).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};

async function call(method, url, body) {
  const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* not JSON */
  }
  if (res.status === 401) throw Object.assign(new Error(data?.error || 'Please log in to Owntube in this window.'), { login: true });
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status}).`);
  return data;
}

// ---------- messages from the YouTube page ----------
window.addEventListener('message', (e) => {
  if (e.origin !== YOUTUBE || !opener || e.source !== opener) return;
  const m = e.data || {};
  if (m.owntube === 'hello') {
    connected = true;
    render();
  } else if (m.owntube === 'captions' && pending && m.id === pending.id) {
    clearTimeout(pending.timer);
    const done = pending.resolve;
    pending = null;
    done(m);
  }
});

function askYouTube(video, languages) {
  return new Promise((resolve) => {
    if (!opener || opener.closed) return resolve({ error: 'The YouTube tab was closed.' });
    const timer = setTimeout(() => {
      pending = null;
      resolve({ error: 'The YouTube tab did not answer in time.', noAnswer: true });
    }, VIDEO_TIMEOUT_MS);
    pending = { id: video.id, resolve, timer };
    opener.postMessage({ owntube: 'fetch', id: video.id, youtubeId: video.youtubeId, title: video.title, languages }, YOUTUBE);
  });
}

// ---------- page ----------
let overview = null;
let videos = [];
let loadError = null;

async function load() {
  try {
    [overview, { videos }] = await Promise.all([call('GET', '/api/admin/auto-loops'), call('GET', '/api/library')]);
    videos = videos.filter((v) => v.source === 'youtube');
    loadError = null;
  } catch (err) {
    loadError = err;
  }
  render();
}

function connectPanel() {
  if (connected) return h('p', { class: 'hint ok' }, '✓ Connected to your YouTube tab. Leave that tab open while this runs.');
  if (opener)
    return h('p', { class: 'muted' }, 'Connecting to the YouTube tab… If nothing happens, close this window and click the “Owntube loops” bookmark again on a youtube.com/watch page.');
  return h(
    'section',
    { class: 'panel' },
    h('h2', {}, 'Open this from YouTube'),
    h(
      'ol',
      {},
      h('li', {}, 'Add the “Owntube loops” bookmark from Owntube’s Settings page (Auto loops from YouTube captions).'),
      h('li', {}, 'Open any YouTube video on www.youtube.com in this browser.'),
      h('li', {}, 'Click the bookmark there. This window opens again, connected to that tab.'),
    ),
  );
}

let form = null;
function controls() {
  const waiting = overview.waiting;
  const all = h('input', { type: 'radio', name: 'which', value: 'all', checked: true });
  const one = h('input', { type: 'radio', name: 'which', value: 'one' });
  const pick = h(
    'select',
    { 'aria-label': 'Video', onchange: () => (one.checked = true) },
    videos.map((v) => h('option', { value: v.id }, `${v.title}${(v.loops || []).length ? ` (has ${v.loops.length} loops)` : ''}`)),
  );
  const dry = h('input', { type: 'checkbox', checked: !overview.runs.length });
  const skipped = h('input', { type: 'checkbox' });
  const start = h('button', { class: 'btn primary', type: 'submit', disabled: !connected || running }, running ? 'Running…' : 'Start');
  const stop = h('button', { class: 'btn', type: 'button', hidden: !running, onclick: () => (stopAsked = true) }, 'Stop after this video');
  form = { all, one, pick, dry, skipped, start, stop };
  return h(
    'form',
    { class: 'panel', onsubmit: (e) => (e.preventDefault(), runIt()) },
    h('h2', {}, 'Make loops'),
    h('p', { class: 'muted' }, `Uses the chapter whose title contains “${overview.settings.chapterMatch.join('” or “')}”, one loop per caption line (${overview.settings.languages.join(', ')} captions). Videos that already have loops are never changed.`),
    h('label', { class: 'switch' }, all, h('span', {}, `All waiting YouTube videos (${waiting})`)),
    h('label', { class: 'switch' }, one, h('span', {}, 'One video: '), pick),
    h('label', { class: 'switch' }, dry, h('span', {}, h('b', {}, 'Dry run'), ': show the loops, save nothing')),
    h('label', { class: 'switch' }, skipped, h('span', {}, `Also try videos skipped before (${overview.waitingWithSkipped - waiting})`)),
    h('div', { class: 'controls' }, start, stop),
  );
}

const results = h('ul', { class: 'runlist' });
const summary = h('p', { class: 'hint' });

function render() {
  if (loadError) {
    root.replaceChildren(
      h('h1', {}, 'Owntube loop helper'),
      h('p', {}, loadError.message),
      loadError.login ? h('p', {}, h('a', { class: 'btn primary', href: '/login', target: '_blank', rel: 'opener' }, 'Log in'), ' then ', h('button', { class: 'btn', type: 'button', onclick: load }, 'Try again')) : null,
    );
    return;
  }
  if (!overview) return;
  root.replaceChildren(h('h1', {}, 'Owntube loop helper'), connectPanel(), controls(), summary, results);
}

function resultRow(video, r) {
  const icon = { done: '✅', preview: '👀', skipped: '⏭', failed: '⚠️' }[r.status] || '•';
  const what =
    r.status === 'done'
      ? `${r.loops} loops saved (${clock(r.chapter.start)}–${clock(r.chapter.end)})`
      : r.status === 'preview'
        ? `${r.loops} loops (${clock(r.chapter.start)}–${clock(r.chapter.end)}), not saved`
        : r.reason;
  const list = r.preview?.length
    ? h('details', {}, h('summary', {}, `Show the ${r.preview.length} loops`), h('ol', { class: 'preview' }, r.preview.map((l) => h('li', {}, h('b', {}, `${clock(l.a)}–${clock(l.b)}`), l.label))))
    : null;
  return h('li', {}, h('div', {}, `${icon} `, h('b', {}, video.title)), h('div', { class: 'why muted' }, what), list);
}

async function runIt() {
  if (running || !connected) return;
  const f = form;
  // The YouTube tab went away (closed, or left YouTube): say so before anything starts.
  if (!opener || opener.closed) {
    connected = false;
    render();
    summary.textContent = 'This window is no longer connected to a YouTube tab. Open a video on youtube.com, click the “Owntube loops” bookmark there again, then press Start.';
    return;
  }
  const body = { dry: f.dry.checked, includeSkipped: f.skipped.checked, ...(f.one.checked ? { videoId: f.pick.value } : {}) };
  let run;
  try {
    run = await call('POST', '/api/admin/auto-loops/runs', body);
  } catch (err) {
    summary.textContent = err.message;
    return;
  }
  running = true;
  stopAsked = false;
  results.replaceChildren();
  render();
  summary.textContent = run.videos.length ? `${run.dry ? 'Dry run' : 'Run'}: ${run.videos.length} video(s).${run.backup ? ` A copy of your library was saved first (${run.backup}).` : ''}` : 'No videos are waiting.';
  const counts = { done: 0, preview: 0, skipped: 0, failed: 0 };
  let note = '';
  let silent = 0; // videos in a row the YouTube tab didn't answer for
  for (const [i, v] of run.videos.entries()) {
    if (stopAsked) break;
    if (!opener || opener.closed) {
      note = 'the YouTube tab was closed or left YouTube; click the bookmark on a YouTube page again';
      break;
    }
    const row = h('li', {}, `⏳ ${v.title}`);
    results.append(row);
    row.scrollIntoView({ block: 'nearest' });
    const got = await askYouTube(v, run.settings.languages);
    silent = got.noAnswer ? silent + 1 : 0;
    if (silent >= 2) {
      // Reloaded or moved to another page: the bookmark's part is gone. Don't wait a minute per video.
      row.remove();
      note = 'the YouTube tab stopped answering; click the bookmark there again';
      break;
    }
    let r;
    try {
      r = await call('POST', `/api/admin/auto-loops/runs/${run.runId}/videos/${v.id}`, {
        description: got.description || '',
        duration: got.duration || null,
        cues: got.cues || [],
        track: got.track,
        error: got.error || '',
      });
    } catch (err) {
      r = { status: 'failed', reason: err.message };
    }
    counts[r.status] = (counts[r.status] || 0) + 1;
    row.replaceWith(resultRow(v, r));
    summary.textContent = `${i + 1} of ${run.videos.length} done…`;
    if (i + 1 < run.videos.length) await new Promise((res) => setTimeout(res, PAUSE_BETWEEN_MS));
  }
  const stopped = stopAsked || Boolean(note);
  await call('POST', `/api/admin/auto-loops/runs/${run.runId}/finish`, { stopped, note }).catch(() => {});
  running = false;
  const text = run.dry
    ? `Dry run finished: ${counts.preview} video(s) would get loops, ${counts.skipped} skipped, ${counts.failed} with a problem. Nothing was saved.`
    : `Finished: ${counts.done} video(s) got loops, ${counts.skipped} skipped, ${counts.failed} with a problem.${stopped ? ` Stopped early${note ? ` (${note})` : ''}.` : ''}${run.backup ? ` Your library from before the run is saved in data/${run.backup}.` : ''}`;
  if (opener && !opener.closed) opener.postMessage({ owntube: 'done', text }, YOUTUBE);
  await load();
  summary.textContent = text;
}

// Say hello to the YouTube tab that opened this window.
if (opener) {
  const hello = () => {
    if (!connected && !opener.closed) opener.postMessage({ owntube: 'ready' }, YOUTUBE);
  };
  hello();
  const t = setInterval(() => (connected || opener.closed ? clearInterval(t) : hello()), 1000);
}
load();
