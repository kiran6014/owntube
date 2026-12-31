// The 📘 Grammar pages (parent): the topics (#/grammar), one topic with its
// rules, recommended video and exercises (#/grammar/<id>), and the review of
// missed questions. The lessons come from a file you import once
// (lib/grammar.js); checking and the schedule are in grammar-core.js.
import { api } from './api.js';
import { h, toast } from './ui.js';
import { today } from './tracking.js';
import { opView } from './reading.js';
import { hearButton } from './vocab-form.js';
import { tefRunning } from './tef.js';
import { INTERVALS, GAP, checkItem, dueItems, itemsOf, nextTopic, progressOf, readMarks, readRules, wholeOf } from './grammar-core.js';

const ACCENTS = ['é', 'è', 'ê', 'ë', 'à', 'â', 'ç', 'î', 'ï', 'ô', 'û', 'ù', 'œ', '’'];
const put = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
const questions = (n) => `${n} question${n === 1 ? '' : 's'}`;
const marked = (text) => readMarks(text).map(([t, m]) => (m ? h(m === 'b' ? 'strong' : 'em', {}, t) : t));

let data = null; // { title, topics, answers }
let shown = null; // { host, root, id, look }: the page on screen
const onScreen = () => Boolean(shown?.root.isConnected);

// ---------- the clock: time on these pages counts as grammar ----------

let idleSince = Date.now();
let seconds = 0;
let lastTick = Date.now();
for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll']) window.addEventListener(type, () => { idleSince = Date.now(); }, { passive: true, capture: true });
function saveTime() {
  const n = Math.min(600, Math.round(seconds));
  if (n < 1) return;
  seconds -= n;
  api.grammarTimeAdd(today(), n).catch(() => { seconds += n; });
}
setInterval(() => {
  const now = Date.now();
  const passed = (now - lastTick) / 1000;
  lastTick = now;
  if (!onScreen() || !data?.topics.length) return saveTime();
  // A video plays without a touch of the mouse, reading does not take long. During a TEF task its own clock counts.
  const patience = shown.root.querySelector('iframe') ? 15 * 60_000 : 2 * 60_000;
  if (document.visibilityState !== 'visible' || passed > 90 || now - idleSince > patience || tefRunning()) return;
  seconds += passed;
  if (seconds >= 30) saveTime();
}, 1000);
window.addEventListener('pagehide', saveTime);

// ---------- the file with the lessons ----------

/** Choose the file and import it. Also a panel in Settings. */
export function grammarImport({ onDone = () => {} } = {}) {
  const file = h('input', { type: 'file', accept: '.json,application/json', 'aria-label': 'File with grammar lessons' });
  const button = h('button', { class: 'btn primary', type: 'submit' }, 'Import the lessons');
  const note = h('p', { class: 'hint ok', 'aria-live': 'polite' });
  return h('form', { class: 'import-form', onsubmit: async (e) => {
    e.preventDefault();
    if (!file.files[0]) return toast('Choose the file with the grammar lessons first.', 'warn');
    button.disabled = true;
    try {
      let content;
      try {
        content = JSON.parse(await file.files[0].text());
      } catch {
        throw new Error('That file could not be read. Is it the file with the grammar lessons (.json)?');
      }
      data = await api.grammarContent(content);
      note.textContent = `${data.topics.length} topics with ${questions(data.topics.flatMap(itemsOf).length)} are ready.${data.skipped ? ` ${questions(data.skipped)} in the file could not be used.` : ''}`;
      toast('The grammar lessons are ready.');
      onDone();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      button.disabled = false;
    }
  } }, file, h('div', { class: 'controls' }, button), note);
}
export function grammarPanel() {
  return h('section', { class: 'panel' }, h('h3', {}, 'Grammar lessons'),
    h('p', {}, 'The rules and exercises of the 📘 Grammar page come from a file. It stays in the data folder of your own Owntube.'),
    h('p', { class: 'muted' }, 'A newer file takes the place of the old one. Your answers stay.'),
    grammarImport());
}

// ---------- the pages ----------

/** id: a topic, or '' for all of them. */
export function renderGrammar(host, id = '') {
  // The library is loaded again whenever something was saved: that must not end an exercise.
  if (shown?.host === host && shown.id === id && host.contains(shown.root)) return;
  const root = h('div', { class: 'grammar' });
  shown = { host, root, id };
  host.replaceChildren(root);
  if (data) draw(root, id);
  else {
    root.append(h('p', { class: 'muted' }, 'Loading…'));
    load(root, id);
  }
}
async function load(root, id) {
  try {
    data = await api.grammar();
    if (root.isConnected) draw(root, id);
  } catch (err) {
    if (root.isConnected) put(root, h('div', { class: 'empty' }, h('h2', {}, 'Could not load the lessons'), h('p', {}, err.message), h('button', { class: 'btn', type: 'button', onclick: () => load(root, id) }, 'Try again')));
  }
}
function draw(root, id) {
  const topic = id && data.topics.find((t) => t.id === id);
  if (topic) drawTopic(root, topic);
  else drawAll(root);
}

function progressLine(items) {
  const p = progressOf(items, data.answers);
  return { p, bar: h('span', { class: `meter${p.done === p.all ? ' full' : ''}`, role: 'img', 'aria-label': `${p.done} of ${p.all} questions done` }, h('span', { style: `width:${p.all ? (p.done / p.all) * 100 : 0}%` })), text: `${p.done} of ${p.all} done${p.open ? ` · ${p.open} to repeat` : ''}` };
}

function drawAll(root) {
  const title = h('div', { class: 'page-header' }, h('h1', {}, '📘 Grammar'), h('p', { class: 'sub' }, `Rules, then exercises. What you miss comes back after ${INTERVALS.slice(0, -1).join(', ')} and ${INTERVALS.at(-1)} days.`));
  if (!data.topics.length) {
    return put(root, title, h('section', { class: 'panel' }, h('h2', {}, 'Import your lessons'), h('p', {}, 'The rules and exercises are in a file that is not part of Owntube. Import it once, here or in Settings.'), grammarImport({ onDone: () => draw(root, '') })));
  }
  const day = today();
  const due = dueItems(data.topics, data.answers, day);
  const next = nextTopic(data.topics, data.answers);
  const all = progressLine(data.topics.flatMap(itemsOf));
  const waiting = Object.values(data.answers).map((r) => r.due).filter((d) => d > day).sort()[0];
  const groups = [...new Set(data.topics.map((t) => t.group))];
  put(root, title,
    h('section', { class: 'panel grammar-today', 'aria-label': 'Today' },
      h('p', { class: 'vocab-count' }, due.length ? [h('b', {}, questions(due.length)), ' you missed before, to repeat today.'] : `Nothing to repeat today.${waiting ? ` The next is on ${new Date(`${waiting}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}.` : ''}`),
      h('div', { class: 'controls' },
        due.length ? h('button', { class: 'btn primary', type: 'button', onclick: () => run(root, due, { title: 'Repeat', back: '' }) }, '▶ Repeat them') : null,
        next ? h('a', { class: `btn${due.length ? '' : ' primary'}`, href: `#/grammar/${next.id}` }, `${progressOf(itemsOf(next), data.answers).done ? 'Go on with' : 'Next'}: ${next.title}`) : h('span', {}, 'You did every exercise. Bravo !')),
      all.bar, h('p', { class: 'muted small' }, all.text)),
    groups.map((g) => h('section', { class: 'panel' }, h('h2', {}, g), h('ol', { class: 'grammar-topics' }, data.topics.filter((t) => t.group === g).map((t) => {
      const { bar, text, p } = progressLine(itemsOf(t));
      return h('li', {}, h('a', { href: `#/grammar/${t.id}`, class: t === next ? 'next' : '' }, h('span', { class: 'grammar-mark', 'aria-hidden': 'true' }, p.done === p.all ? '✓' : ''), h('span', { class: 'grammar-name' }, h('b', {}, t.title), h('span', { class: 'muted small' }, text)), bar));
    })))));
}

function drawTopic(root, topic) {
  const at = data.topics.indexOf(topic);
  const link = (t, text) => (t ? h('a', { class: 'btn small', href: `#/grammar/${t.id}`, title: t.title }, text) : null);
  put(root,
    h('div', { class: 'page-header' }, h('a', { class: 'btn small', href: '#/grammar' }, '← All topics'), h('h1', {}, topic.title), h('p', { class: 'sub' }, `Topic ${at + 1} of ${data.topics.length}`)),
    topic.video ? videoPanel(topic.video) : null,
    h('section', { class: 'panel grammar-rules', 'aria-label': 'Rules' }, rulesView(topic.rules)),
    h('section', { class: 'panel' }, h('h2', {}, 'Exercises'), h('ol', { class: 'grammar-exercises' }, topic.exercises.map((e, i) => exerciseRow(root, topic, e, i)))),
    h('div', { class: 'controls' }, link(data.topics[at - 1], '‹ Topic before'), link(data.topics[at + 1], 'Next topic ›')));
}

/** Not loaded from YouTube before you ask for it. */
function videoPanel({ youtubeId, title }) {
  const box = h('div', { class: 'grammar-video' });
  const play = h('button', { class: 'btn', type: 'button', 'aria-expanded': 'false', onclick: () => {
    const open = !box.firstChild;
    put(box, open ? h('iframe', { src: `https://www.youtube-nocookie.com/embed/${youtubeId}?autoplay=1&rel=0&playsinline=1`, title, allow: 'autoplay; fullscreen; encrypted-media; picture-in-picture', allowfullscreen: true, referrerpolicy: 'strict-origin-when-cross-origin' }) : null);
    play.textContent = open ? '✕ Close the video' : '▶ Watch it here';
    play.setAttribute('aria-expanded', String(open));
  } }, '▶ Watch it here');
  return h('section', { class: 'panel grammar-tip' }, h('p', {}, h('span', { class: 'muted' }, 'Recommended video, if you like: '), h('b', {}, title)), h('div', { class: 'controls' }, play, h('a', { class: 'btn small', href: `https://www.youtube.com/watch?v=${youtubeId}`, target: '_blank', rel: 'noopener noreferrer' }, 'On YouTube ↗')), box);
}

function rulesView(text) {
  return readRules(text).map((b) => {
    if (b.type === 'heading') return h('h2', {}, marked(b.text));
    if (b.type === 'tip') return h('p', { class: 'notice' }, marked(b.text));
    if (b.type === 'text') return h('p', {}, marked(b.text));
    if (b.type === 'example') return h('p', { class: 'grammar-example' }, h('span', { lang: 'fr' }, marked(b.fr)), hearButton(b.fr.replace(/\*/g, '')), b.en ? h('span', { class: 'muted' }, marked(b.en)) : null);
    return h('div', { class: 'tef-scroll' }, h('table', {}, b.head ? h('thead', {}, h('tr', {}, b.head.map((c) => h('th', {}, marked(c))))) : null, h('tbody', {}, b.rows.map((r) => h('tr', {}, r.map((c) => h('td', {}, marked(c))))))));
  });
}

function exerciseRow(root, topic, exercise, i) {
  const items = exercise.items.map((item) => ({ topic, exercise, item }));
  const { p, text, bar } = progressLine(items);
  const open = items.filter(({ item }) => !data.answers[item.id]);
  const go = (list) => run(root, list, { title: `Exercise ${i + 1}`, back: topic.id });
  return h('li', {}, h('div', { class: 'grammar-name' }, h('b', {}, `${i + 1}. ${exercise.how}`), h('span', { class: 'muted small' }, exercise.source), h('span', { class: 'muted small' }, text), bar),
    h('div', { class: 'controls' }, open.length ? h('button', { class: 'btn small primary', type: 'button', onclick: () => go(open) }, p.done ? '▶ Go on' : '▶ Start') : null, p.done ? h('button', { class: 'btn small', type: 'button', onclick: () => go(items) }, '↺ All again') : null));
}

// ---------- an exercise ----------

/** entries: [{ topic, exercise, item }]. back: the topic to go back to, '' for all topics. */
function run(root, entries, { title, back }) {
  const day = today();
  const queue = [...entries]; // a missed one is asked once more at the end
  const score = { right: 0, asked: 0 };
  const missed = new Map();
  const unsaved = new Map(); // answer id → what to send
  let sending = Promise.resolve();
  let at = 0;

  /** One after another, so that a correction comes after the answer; what failed is tried again with the next one. */
  function send() {
    sending = sending.then(async () => {
      for (const [id, a] of [...unsaved]) {
        try {
          data.answers = (await api.grammarAnswer(a.item, day, { id, ok: a.ok })).answers;
        } catch (err) {
          if (err.status !== 404) return; // 404: another file was imported meanwhile
        }
        if (unsaved.get(id) === a) unsaved.delete(id);
      }
    });
    return sending;
  }
  const leave = async () => {
    await send();
    if (unsaved.size) toast(`${questions(unsaved.size)} could not be saved. Answer ${unsaved.size === 1 ? 'it' : 'them'} again later.`, 'error');
  };
  const goBack = () => { draw(root, back); window.scrollTo(0, 0); };

  const heading = h('h2', {});
  const bar = h('span', {});
  const card = h('div', { class: 'vocab-card' });
  put(root,
    h('div', { class: 'page-header' }, h('button', { class: 'btn small', type: 'button', onclick: async () => { await leave(); goBack(); } }, '← Stop'), heading),
    h('section', { class: 'panel test-run vocab-run' }, h('div', { class: 'meter' }, bar), card));
  window.scrollTo(0, 0);

  function ask() {
    const { topic, exercise, item, again } = queue[at];
    const id = `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    heading.textContent = `${title} · ${at + 1} of ${queue.length}`;
    bar.style.width = `${(at / queue.length) * 100}%`;
    let done = false;
    const result = h('div', { class: 'test-result', 'aria-live': 'polite' });
    const gap = exercise.kind === 'gap';
    const typing = exercise.kind === 'match' ? choices() : form();

    function choices() {
      return h('div', { class: 'grammar-choices', role: 'group', 'aria-label': 'Choose' }, exercise.options.map((o) => h('button', { class: 'btn', type: 'button', lang: 'fr', onclick: () => check(o) }, o)), h('button', { class: 'btn small', type: 'button', onclick: () => check('') }, 'I don’t know'));
    }
    function form() {
      const box = h('input', { type: 'text', lang: 'fr', maxlength: 300, 'aria-label': 'Your answer', placeholder: gap ? 'The missing words…' : 'In French…', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off', enterkeyhint: 'done',
        oninput: () => label(),
        onkeydown: (e) => {
          if (e.key !== 'Enter' || e.isComposing) return;
          e.preventDefault();
          check(box.value);
        } });
      const button = h('button', { class: 'btn primary', type: 'button', onclick: () => check(box.value) });
      const label = () => { button.textContent = box.value.trim() ? '✓ Check' : 'I don’t know'; };
      label();
      return h('div', { class: 'test-form' }, box,
        h('div', { class: 'accent-bar' }, ACCENTS.map((c) => h('button', { class: 'btn small', type: 'button', onclick: () => {
          const { selectionStart: a, selectionEnd: b, value } = box;
          box.value = value.slice(0, a) + c + value.slice(b);
          box.focus();
          box.setSelectionRange(a + 1, a + 1);
          label();
        } }, c))),
        h('div', { class: 'controls' }, button));
    }

    function check(value) {
      if (done) return;
      done = true;
      const typed = value.trim();
      const g = checkItem(item, typed, { strict: exercise.strict });
      let ok = g.ok;
      const verdict = h('h3', {});
      const flip = h('button', { class: 'btn', type: 'button', onclick: () => { ok = !ok; settle(); } });
      const settle = () => {
        verdict.textContent = !ok ? (g.accents ? '✗ Look at the accents' : '✗ Not yet') : g.accents ? '✓ Right, but look at the accents' : '✓ Right';
        verdict.className = ok ? 'vocab-ok' : 'vocab-no';
        flip.textContent = ok ? 'Count it as missed' : 'I was right';
        if (again) return;
        unsaved.set(id, { item: item.id, ok });
        send();
      };
      const next = h('button', { class: 'btn primary', type: 'button', onclick: () => {
        if (!again) {
          score.asked += 1;
          if (ok) score.right += 1;
          else {
            missed.set(item.id, item);
            queue.push({ topic, exercise, item, again: true });
          }
        }
        at += 1;
        if (at < queue.length) ask();
        else finish();
      } }, 'Next →');
      const colour = (parts) => parts.map(([text, bad]) => (bad ? h('mark', { class: 'vocab-accent', title: 'Accent' }, text) : text));
      const whole = exercise.kind === 'match' ? fullMatch(item, item.a[0]) : wholeOf(item, g.right);
      const others = ok ? [] : item.a.filter((a) => a !== g.right).slice(0, 3);
      typing.remove();
      settle();
      put(result, verdict,
        gap ? h('p', { class: 'vocab-answer', lang: 'fr' }, g.marks ? colour(g.marks.right) : g.right) : null,
        h('p', { class: gap ? 'grammar-whole' : 'vocab-answer', lang: 'fr' }, !gap && g.marks ? colour(g.marks.right) : whole, ' ', hearButton(whole)),
        typed && (!ok || g.accents) ? h('p', { class: 'muted' }, 'You wrote: ', h('span', { lang: 'fr' }, g.marks ? colour(g.marks.typed) : g.ops ? g.ops.flatMap((op) => [opView(op), ' ']) : typed)) : null,
        others.length ? h('p', { class: 'muted' }, 'Also right: ', h('span', { lang: 'fr' }, others.join(' / '))) : null,
        item.en ? h('p', { class: 'muted' }, item.en) : null,
        again ? h('p', { class: 'muted small' }, 'Asked once more; it comes back tomorrow all the same.') : null,
        h('div', { class: 'controls' }, next, again ? null : flip, ok ? null : h('details', { class: 'grammar-look' }, h('summary', {}, 'Look at the rules'), rulesView(topic.rules))));
      next.focus();
    }

    const [before, after] = item.q.split(GAP);
    const english = h('span', { class: 'muted', hidden: true }, item.en || '');
    put(card,
      h('p', { class: 'muted' }, again ? 'Once more · ' : '', back ? '' : `${topic.title} · `, exercise.how),
      h('p', { class: 'vocab-ask grammar-ask' }, gap ? [before, h('span', { class: 'grammar-gap', role: 'img', 'aria-label': 'gap' }), after] : item.q),
      item.hint ? h('p', {}, h('span', { class: 'muted' }, 'Use: '), h('span', { lang: 'fr' }, item.hint)) : null,
      item.en ? h('p', { class: 'grammar-en' }, h('button', { class: 'icon-btn', type: 'button', title: 'Show the English', 'aria-label': 'Show the English', onclick: () => { english.hidden = !english.hidden; } }, '👁'), english) : null,
      typing, result);
    typing.querySelector('input')?.focus();
  }

  async function finish() {
    await leave();
    const percent = score.asked ? Math.round((score.right / score.asked) * 100) : 0;
    put(root,
      h('div', { class: 'page-header' }, h('h1', {}, `${score.right} of ${score.asked} right`), h('p', { class: 'sub' }, `${percent}%. ${missed.size ? 'The missed ones come back tomorrow.' : 'Nothing to repeat.'}`)),
      h('section', { class: 'panel' },
        missed.size ? [h('h2', {}, 'Missed'), h('ul', { class: 'score-list' }, [...missed.values()].map((i) => h('li', {}, h('b', { lang: 'fr' }, i.q.includes(GAP) ? wholeOf(i) : i.a[0]), i.q.includes(GAP) ? '' : h('span', { class: 'muted' }, ` ${i.q}`))))] : h('p', {}, 'No mistakes. Bravo !'),
        h('div', { class: 'controls' }, h('button', { class: 'btn primary', type: 'button', onclick: goBack }, back ? 'Back to the topic' : 'Back to all topics'))));
  }
  ask();
}
/** Both halves of a sentence; a whole sentence as the answer stands alone. */
const fullMatch = (item, answer) => (/[.!?]$/.test(item.q) ? answer : `${item.q} ${answer}`);
