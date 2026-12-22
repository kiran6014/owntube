// The loop helper window (loop-helper.html). Opened by the "Owntube loops"
// bookmark from a YouTube page (js/loop-bookmarklet.js). It asks that page
// for each waiting video's description and captions, one video at a time,
// and sends them to Owntube, which makes the loops (lib/autoloops.js).
import { h } from './ui.js';

const YOUTUBE = 'https://www.youtube.com';
const VIDEO_TIMEOUT_MS = 150_000; // an advert plus the retries can take a while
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
let playlists = [];
let loadError = null;
// Your choice survives the page redrawing (when the YouTube tab connects, a run ends…).
const chosen = new Set();
let listFilter = ''; // '' = all playlists, '-' = in no playlist, or a playlist id
let onlyNew = true;
let cutGaps = false;

async function load() {
  try {
    let lib;
    [overview, lib] = await Promise.all([call('GET', '/api/admin/auto-loops'), call('GET', '/api/library')]);
    videos = lib.videos.filter((v) => v.source === 'youtube');
    playlists = lib.playlists || [];
    for (const id of [...chosen]) if (!videos.some((v) => v.id === id && !(v.loops || []).length)) chosen.delete(id);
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
function shownVideos() {
  const inList = new Set(playlists.flatMap((p) => p.videoIds || []));
  const pl = playlists.find((p) => p.id === listFilter);
  return videos.filter((v) => {
    if (listFilter === '-' ? inList.has(v.id) : pl ? !(pl.videoIds || []).includes(v.id) : false) return false;
    return !onlyNew || !(v.loops || []).length;
  });
}

function controls() {
  const report = new Map(overview.report.map((r) => [r.videoId, r]));
  const dry = h('input', { type: 'checkbox', checked: !overview.runs.length });
  const start = h('button', { class: 'btn primary', type: 'submit', disabled: !connected || running }, running ? 'Running…' : 'Start');
  const stop = h('button', { class: 'btn', type: 'button', hidden: !running, onclick: () => (stopAsked = true) }, 'Stop after this video');
  const count = h('span', { class: 'muted' });
  const list = h('ul', { class: 'pick-list' });
  const sync = () => {
    count.textContent = `${chosen.size} video(s) chosen`;
    start.textContent = running ? 'Running…' : chosen.size ? `Start (${chosen.size})` : 'Start';
    start.disabled = !connected || running || !chosen.size;
  };
  const draw = () => {
    const shown = shownVideos();
    list.replaceChildren(
      ...shown.map((v) => {
        const has = (v.loops || []).length;
        const r = report.get(v.id);
        const box = h('input', { type: 'checkbox', checked: chosen.has(v.id), disabled: Boolean(has) && !dry.checked });
        box.addEventListener('change', () => {
          if (box.checked) chosen.add(v.id);
          else chosen.delete(v.id);
          sync();
        });
        const note = has ? `has ${has} loops` : r?.status === 'skipped' ? `skipped before: ${r.reason}` : r?.status === 'failed' ? `problem before: ${r.reason}` : '';
        return h('li', {}, h('label', { class: 'switch' }, box, h('span', {}, v.title, note ? h('span', { class: 'muted' }, ` · ${note}`) : null)));
      }),
    );
    if (!shown.length) list.append(h('li', { class: 'muted' }, 'No videos here.'));
  };
  const setAll = (on) => {
    for (const v of shownVideos()) if (!(v.loops || []).length) (on ? chosen.add(v.id) : chosen.delete(v.id));
    draw();
    sync();
  };
  const pick = h(
    'select',
    { 'aria-label': 'Playlist', onchange: () => ((listFilter = pick.value), draw()) },
    h('option', { value: '' }, `All videos (${videos.length})`),
    playlists.map((p) => h('option', { value: p.id, selected: listFilter === p.id }, `Playlist: ${p.name || p.title || 'Untitled'}`)),
    h('option', { value: '-', selected: listFilter === '-' }, 'Not in any playlist'),
  );
  pick.value = listFilter;
  const newOnly = h('input', { type: 'checkbox', checked: onlyNew, onchange: () => ((onlyNew = newOnly.checked), draw()) });
  dry.addEventListener('change', draw);
  form = { dry, chosen };
  draw();
  sync();
  return h(
    'form',
    { class: 'panel', onsubmit: (e) => (e.preventDefault(), runIt()) },
    h('h2', {}, 'Make loops'),
    h('p', { class: 'muted' }, `Choose the videos. Each needs a description with chapters; the chapter whose title contains “${overview.settings.chapterMatch.join('” or “')}” is used, one loop per caption line (${overview.settings.languages.join(', ')} captions). Videos that already have loops are never changed.`),
    h('div', { class: 'controls' }, pick, h('label', { class: 'switch' }, newOnly, h('span', {}, 'Only videos without loops'))),
    h('div', { class: 'controls' }, h('button', { class: 'btn small', type: 'button', onclick: () => setAll(true) }, 'Choose all shown'), h('button', { class: 'btn small', type: 'button', onclick: () => setAll(false) }, 'Clear'), count),
    list,
    h('label', { class: 'switch' }, dry, h('span', {}, h('b', {}, 'Dry run'), ': show the loops, save nothing')),
    h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: cutGaps, onchange: (e) => (cutGaps = e.target.checked) }), h('span', {}, 'If YouTube has no captions for a stretch (a loop would be over 60 s), save the loops around it and leave that stretch for you to fill in')),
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
      ? `${r.loops} loops saved (${clock(r.chapter.start)}–${clock(r.chapter.end)})${r.mode === 'english-track' ? ', from the English captions' : ''}`
      : r.status === 'preview'
        ? `${r.loops} loops (${clock(r.chapter.start)}–${clock(r.chapter.end)})${r.mode === 'english-track' ? ', from the English captions' : ''}, not saved`
        : r.reason;
  const gapNote = r.gaps?.length ? ` No loops yet for ${r.gaps.map((g) => `${clock(g.a)}–${clock(g.b)}`).join(', ')} (no captions there).` : '';
  const list = r.preview?.length
    ? h('details', {}, h('summary', {}, `Show the ${r.preview.length} loops`), h('ol', { class: 'preview' }, r.preview.map((l) => h('li', {}, h('b', {}, `${clock(l.a)}–${clock(l.b)}`), l.label))))
    : null;
  return h('li', {}, h('div', {}, `${icon} `, h('b', {}, video.title)), h('div', { class: 'why muted' }, what, gapNote), list);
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
  const body = { dry: f.dry.checked, videoIds: [...chosen], cutGaps };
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
    // French first; videos with only an English track (YouTube heard English) are then paired by lib/autoloops.js.
    const got = await askYouTube(v, [...new Set([...run.settings.languages, 'en'])]);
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
