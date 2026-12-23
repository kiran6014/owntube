// The Test page: dictation on your saved loops. The video's own voice plays a
// loop with the picture covered (the subtitles on it would give the answer
// away); you write what you hear and it is graded like the Reading dictation.
import { api } from './api.js';
import { h, toast, openModal, prefs, formatTime } from './ui.js';
import { gradeDictation } from './grade.js';
import { createPlayer } from './player.js';
import { state, videoById, isAdmin, refresh } from './state.js';
import { TEST_MODES, answerOf, testable, loopSeconds, pickLoops } from './test-core.js';
import { opView } from './reading.js';
import { readSubtitles, canReadScreen } from './ocr.js';

const ACCENTS = ['é', 'è', 'ê', 'ë', 'à', 'â', 'ç', 'î', 'ï', 'ô', 'û', 'ù', 'ü', 'œ', '«', '»'];
const RANDOM_VIDEO = 'random';
const ALL_VIDEOS = 'all';

let run = null; // the player and timers of the test on screen
let ticket = 0;

/** Modes the logged-in account may use (the parent chooses them per child). */
export const myTestModes = () => state.me?.testModes || [];
export const canTest = () => myTestModes().length > 0;

export function leaveTest() {
  ticket += 1;
  if (!run) return;
  clearInterval(run.timer);
  run.player?.destroy();
  run = null;
}

const put = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
const playable = (v) => v.source === 'youtube' || v.source === 'upload';
const poolOf = (v) => (v.loops || []).filter(testable).map((loop) => ({ videoId: v.id, loop }));

/** #/test and #/test/<videoId> */
export async function renderTest(view, route) {
  leaveTest();
  const mine = ticket;
  let results = [];
  try {
    ({ results } = await api.testResults());
  } catch (err) {
    toast(err.message, 'error');
  }
  if (mine !== ticket) return;
  setup(view, route.id || null, results);
}

// ---------- choosing ----------

function setup(view, chosenId, results) {
  leaveTest();
  const videos = state.videos.filter((v) => playable(v) && (v.loops || []).length);
  const ready = videos.filter((v) => poolOf(v).length);
  const modes = myTestModes();
  const saved = prefs.get('testMode', modes[0]);
  let mode = modes.includes(saved) ? saved : modes[0];
  let source = videos.some((v) => v.id === chosenId) ? chosenId : RANDOM_VIDEO;
  let length = 'third';
  let ownCount = prefs.get('testCount', 10);

  const last = new Map();
  for (const r of results) for (const i of r.items || []) last.set(`${i.videoId}/${i.loopId}`, i.score);

  const header = h('div', { class: 'page-header' }, h('h1', {}, '🧪 Test'), h('p', { class: 'sub' }, 'Listen to a loop with the picture hidden and write what you hear.'));
  if (!videos.length) {
    put(view, header, h('div', { class: 'empty' }, h('h2', {}, 'No loops to test yet'), h('p', {}, 'Save some loops on a YouTube or uploaded video first.')));
    return;
  }

  const poolFor = () => (source === ALL_VIDEOS || source === RANDOM_VIDEO ? ready.flatMap(poolOf) : poolOf(videoById(source)));
  const info = h('p', { class: 'muted', role: 'status' });
  const startBtn = h('button', { class: 'btn primary', type: 'button', onclick: () => start() }, '▶ Start the test');
  const editBox = h('span', {});
  const countInput = h('input', { type: 'number', min: 1, max: 500, value: ownCount, 'aria-label': 'Number of loops', oninput: (e) => { ownCount = Number(e.target.value) || 1; prefs.set('testCount', ownCount); draw(); } });
  const countField = h('label', { class: 'field narrow' }, h('span', {}, 'Loops'), countInput);

  const lengthValue = () => (length === 'own' ? { count: ownCount } : length === 'third' || length === 'all' ? length : { minutes: Number(length) });

  function draw() {
    countField.hidden = length !== 'own';
    const video = source === ALL_VIDEOS || source === RANDOM_VIDEO ? null : videoById(source);
    const again = () => setup(view, video.id, results);
    put(editBox, video && isAdmin()
      ? [
          h('button', { class: 'btn', type: 'button', onclick: () => editTexts(video, again) }, '✎ Test texts'),
          ' ',
          canReadScreen() ? h('button', { class: 'btn', type: 'button', title: 'French from the top of the picture, English from the bottom', onclick: () => readSubtitles(video, again) }, '📷 Read subtitles') : null,
        ]
      : null);
    const pool = poolFor();
    startBtn.disabled = !pool.length;
    if (!pool.length) {
      info.textContent = video ? 'No loop of this video has its French text yet.' + (isAdmin() ? ' Add it with ✎ Test texts.' : ' Ask your parent to add it.') : 'No loop has its French text yet. Pick a video and add it with ✎ Test texts.';
      return;
    }
    // A random video: the size is worked out once the video is picked.
    if (source === RANDOM_VIDEO) {
      info.textContent = `One of ${ready.length} video(s) is picked when you start.`;
      return;
    }
    const picked = pickLoops(pool, { length: lengthValue(), mode, last });
    const minutes = Math.max(1, Math.round(picked.reduce((n, p) => n + loopSeconds(p.loop, mode), 0) / 60));
    const missing = video ? (video.loops || []).length - pool.length : 0;
    info.textContent = `${picked.length} of ${pool.length} loops · about ${minutes} min${missing ? ` · ${missing} loop(s) have no text yet` : ''}`;
  }

  const sourceSel = h('select', { 'aria-label': 'What to test', onchange: (e) => { source = e.target.value; draw(); } },
    h('option', { value: RANDOM_VIDEO, selected: source === RANDOM_VIDEO }, '🎲 A random video'),
    h('option', { value: ALL_VIDEOS, selected: source === ALL_VIDEOS }, '🎲 Random loops from all videos'),
    videos.map((v) => h('option', { value: v.id, selected: source === v.id }, `${v.title} (${poolOf(v).length} of ${v.loops.length} loops)`)));
  const modeSel = h('select', { 'aria-label': 'Mode', onchange: (e) => { mode = e.target.value; prefs.set('testMode', mode); draw(); } },
    modes.map((m) => h('option', { value: m, selected: m === mode }, TEST_MODES[m])));
  const lengthSel = h('select', { 'aria-label': 'Length', onchange: (e) => { length = e.target.value; draw(); } },
    [['third', 'A third of the loops'], ['5', 'About 5 minutes'], ['10', 'About 10 minutes'], ['20', 'About 20 minutes'], ['all', 'All loops'], ['own', 'My own number']].map(([v, t]) => h('option', { value: v }, t)));

  function start() {
    let pool = poolFor();
    if (source === RANDOM_VIDEO) {
      const v = ready[Math.floor(Math.random() * ready.length)];
      pool = poolOf(v);
    }
    let items = pickLoops(pool, { length: lengthValue(), mode, last });
    // One video: ask in the video's order. Several: keep them mixed.
    if (source !== ALL_VIDEOS) items = items.sort((x, y) => x.loop.a - y.loop.a);
    if (items.length) play(view, items, mode, () => renderTest(view, { id: chosenId }));
  }

  const recent = results.slice(-8).reverse();
  put(view, header,
    h('section', { class: 'panel test-setup' },
      h('label', { class: 'field grow' }, h('span', {}, 'What to test'), sourceSel),
      h('label', { class: 'field' }, h('span', {}, 'Mode'), modeSel),
      h('label', { class: 'field' }, h('span', {}, 'Length'), lengthSel),
      countField,
      info,
      h('div', { class: 'controls' }, startBtn, editBox),
    ),
    recent.length ? h('section', { class: 'panel' }, h('h2', {}, 'Recent tests'), h('ul', { class: 'score-list' }, recent.map((r) => h('li', {}, `${r.title || 'Test'}: ${r.score}%`, h('span', { class: 'muted' }, ` · ${r.items.length} loop(s) · ${new Date(r.date).toLocaleDateString()}`))))) : null,
  );
  draw();
}

// ---------- the test ----------

function play(view, items, mode, back) {
  leaveTest();
  const done = [];
  let index = 0;
  run = { player: null, timer: null, videoId: null, ready: false, pending: null };
  const mine = run;

  const stage = h('div', { class: 'test-player' });
  const cover = h('div', { class: 'test-cover' }, h('span', {}, '🙈 Picture hidden while you write'));
  const frame = h('div', { class: 'test-frame' }, stage, cover);
  const heading = h('h2', {});
  const hint = h('p', { class: 'muted small' }, 'If nothing plays, press Replay (on a phone, tap the hidden picture once).');
  const form = h('div', { class: 'test-form' });

  function segment(rate = 1) {
    const { videoId, loop } = items[index];
    const video = videoById(videoId);
    if (!video) return;
    mine.pending = { loop, rate };
    if (mine.videoId !== videoId) {
      mine.player?.destroy();
      mine.videoId = videoId;
      mine.ready = false;
      mine.player = createPlayer(stage, video, {
        startAt: loop.a,
        ownControls: true,
        subtitles: false,
        onReady: () => {
          if (run !== mine) return;
          mine.ready = true;
          start();
        },
        onError: (message) => toast(message, 'error'),
      });
    } else if (mine.ready) start();
  }

  function start() {
    const { loop, rate } = mine.pending;
    const p = mine.player;
    let inside = false; // the time has reached the loop (a seek takes a moment)
    clearInterval(mine.timer);
    p.setRate(rate);
    p.seek(loop.a);
    p.play();
    mine.timer = setInterval(() => {
      const t = p.getTime();
      if (t >= loop.a - 1 && t < loop.b) inside = true;
      else if (inside && t >= loop.b) {
        p.pause();
        clearInterval(mine.timer);
      }
    }, 100);
  }

  function ask() {
    const { loop } = items[index];
    const answer = answerOf(loop);
    const wantsEnglish = mode === 'both' && Boolean(answer.en);
    cover.hidden = false;
    heading.textContent = `Loop ${index + 1} of ${items.length}`;
    let lastBox = null;
    const box = (label, lang, placeholder) => {
      const el = h('textarea', { rows: 2, lang, spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off', 'aria-label': label, placeholder });
      el.addEventListener('focus', () => (lastBox = el));
      el.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          segment(e.shiftKey ? 0.75 : 1);
        } else if (!e.shiftKey) {
          e.preventDefault();
          if (!checked) check();
        }
      });
      return el;
    };
    const fr = box('French', 'fr', 'Write the French you hear…');
    const en = wantsEnglish ? box('English', 'en', 'Now what it means in English…') : null;
    const result = h('div', { class: 'test-result', 'aria-live': 'polite' });
    let checked = false;

    const insert = (c) => {
      const el = lastBox || fr;
      if (el.readOnly) return;
      const { selectionStart: a, selectionEnd: b, value } = el;
      el.value = value.slice(0, a) + c + value.slice(b);
      el.focus();
      el.setSelectionRange(a + c.length, a + c.length);
    };

    const checkBtn = h('button', { class: 'btn primary', type: 'button', onclick: () => check() }, '✓ Check (Enter)');

    function check() {
      checked = true;
      checkBtn.disabled = true;
      fr.readOnly = true;
      if (en) en.readOnly = true;
      cover.hidden = true;
      const g = gradeDictation(wantsEnglish ? [answer.fr, answer.en] : [answer.fr], wantsEnglish ? [fr.value, en.value] : [fr.value]);
      done[index] = { ...items[index], score: g.score, total: g.total, correct: g.counts.ok, counts: g.counts };
      const line = (name, i, right) => h('div', { class: 'graded' }, h('strong', {}, `${name}: `), g.sentences[i].ops.flatMap((op) => [opView(op), ' ']), h('div', { class: 'muted small' }, 'Right: ', right));
      const next = index + 1 < items.length;
      const nextBtn = h('button', { class: 'btn primary', type: 'button', onclick: () => { if (next) { index += 1; ask(); } else finish(); } }, next ? 'Next loop →' : 'Finish');
      put(result,
        h('h3', {}, `${g.score}%`),
        line('French', 0, answer.fr),
        wantsEnglish ? line('English', 1, answer.en) : answer.en ? h('p', {}, h('strong', {}, 'English: '), answer.en) : null,
        h('div', { class: 'controls' }, nextBtn, h('button', { class: 'btn', type: 'button', onclick: () => segment(1) }, '▶ Watch it now')),
      );
      nextBtn.focus();
    }

    put(form,
      h('div', { class: 'controls' },
        h('button', { class: 'btn', type: 'button', title: 'Ctrl+Enter in the box', onclick: () => segment(1) }, '▶ Replay'),
        h('button', { class: 'btn', type: 'button', title: 'Ctrl+Shift+Enter', onclick: () => segment(0.75) }, '🐢 Slow'),
        h('span', { class: 'muted' }, `${Math.round(loop.b - loop.a)} s`),
      ),
      fr,
      en,
      h('div', { class: 'accent-bar' }, ACCENTS.map((c) => h('button', { class: 'btn small', type: 'button', onclick: () => insert(c) }, c))),
      h('div', { class: 'controls' }, checkBtn),
      result,
    );
    segment(1);
    fr.focus();
  }

  async function finish() {
    clearInterval(mine.timer);
    mine.player?.destroy();
    mine.player = null;
    const total = done.reduce((n, d) => n + d.total, 0);
    const score = total ? Math.round(done.reduce((n, d) => n + d.score * d.total, 0) / total) : 0;
    const ids = new Set(done.map((d) => d.videoId));
    const title = ids.size === 1 ? videoById(done[0].videoId)?.title || 'Test' : 'Random loops';
    const missed = done.filter((d) => d.score < 80);
    put(view,
      h('div', { class: 'page-header' }, h('h1', {}, `Score: ${score}%`), h('p', { class: 'sub' }, `${title} · ${done.length - missed.length} of ${done.length} loops at 80% or better`)),
      h('section', { class: 'panel' },
        missed.length ? [h('h2', {}, 'To practise again'), h('ul', { class: 'score-list' }, missed.map((d) => h('li', {}, `${d.score}% · ${answerOf(d.loop).fr}`, h('span', { class: 'muted' }, ` · ${formatTime(d.loop.a)}`))))] : h('p', {}, 'Nothing to repeat. Bravo !'),
        h('div', { class: 'controls' },
          missed.length ? h('button', { class: 'btn primary', type: 'button', onclick: () => play(view, missed.map(({ videoId, loop }) => ({ videoId, loop })), mode, back) }, '↻ Try the missed ones') : null,
          h('button', { class: 'btn', type: 'button', onclick: () => back() }, 'New test'),
        ),
      ),
    );
    try {
      await api.saveTestResult({ title, mode, score, total, correct: done.reduce((n, d) => n + d.correct, 0), items: done.map((d) => ({ videoId: d.videoId, loopId: d.loop.id, score: d.score })) });
    } catch (err) {
      toast(`The score was not saved: ${err.message}`, 'error');
    }
  }

  put(view,
    h('div', { class: 'page-header' }, h('button', { class: 'btn small', type: 'button', onclick: () => back() }, '← Stop the test'), heading),
    h('section', { class: 'panel test-run' }, frame, hint, form),
  );
  ask();
}

// ---------- the answer texts (parent only) ----------

/** Type or correct the French and English of each loop of a video. */
function editTexts(video, onDone) {
  return openModal((close) => {
    const rows = (video.loops || []).map((loop) => {
      const answer = answerOf(loop);
      const fr = h('textarea', { rows: 2, lang: 'fr', 'aria-label': `French at ${formatTime(loop.a)}` });
      const en = h('textarea', { rows: 2, lang: 'en', 'aria-label': `English at ${formatTime(loop.a)}` });
      // A cut-off name is shown as a start, to be completed.
      fr.value = answer.fr || (answer.en ? '' : String(loop.label || '').split(' — ')[0]);
      en.value = answer.en;
      return { loop, fr, en, was: { fr: answer.fr, en: answer.en } };
    });
    const save = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
      save.disabled = true;
      try {
        for (const r of rows) {
          const fr = r.fr.value.trim();
          const en = r.en.value.trim();
          if (fr === r.was.fr && en === r.was.en) continue;
          if (fr === (r.loop.fr || '') && en === (r.loop.en || '')) continue;
          await api.updateLoop(video.id, r.loop.id, { fr, en });
        }
        await refresh();
        close();
        onDone();
      } catch (err) {
        save.disabled = false;
        toast(err.message, 'error');
      }
    } }, 'Save');
    return h('div', { class: 'dialog-body test-texts' },
      h('header', { class: 'dialog-header' }, h('h2', {}, 'Test texts')),
      h('p', { class: 'muted small' }, 'These are the right answers. Check them: a mistake here would teach the wrong spelling.'),
      h('ol', {}, rows.map((r) => h('li', {}, h('span', { class: 'muted' }, `${formatTime(r.loop.a)}–${formatTime(r.loop.b)}`), r.loop.label ? h('span', { class: 'muted small' }, ` ${r.loop.label}`) : null, r.fr, r.en))),
      h('footer', { class: 'dialog-footer' }, h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Cancel'), save),
    );
  });
}
