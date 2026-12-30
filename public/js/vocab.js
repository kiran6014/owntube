// The 🔤 Vocabulary page (parent), on the website and in the phone app: today's
// words, all words by category, and the test. Words come back after 1, 3, 7, 14,
// 30 and 60 days (vocab-core.js); each answer is saved at once (lib/vocab.js).
import { api } from './api.js';
import { confirmDialog, formDialog, h, prefs, toast } from './ui.js';
import { videoById } from './state.js';
import { today } from './tracking.js';
import { shuffle } from './grade.js';
import { opView } from './reading.js';
import { hearButton, remembered, wordForm } from './vocab-form.js';
import { INTERVALS, NEW_PER_DAY, SIDES, addDays, checkAnswer, fold, inCategory, sidesOf, statusOf, testOrder, todaysWords } from './vocab-core.js';

const ACCENTS = ['é', 'è', 'ê', 'ë', 'à', 'â', 'ç', 'î', 'ï', 'ô', 'û', 'ù', 'œ', '’'];
const DIRECTIONS = { both: 'Both directions', ...SIDES };
const SORTS = { newest: 'Newest first', az: 'A to Z', due: 'Due first' };
const PAGE = 100; // words shown at a time
const PRACTICE = 20;

const put = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
const words = (n) => `${n} word${n === 1 ? '' : 's'}`;
const dayText = (day, now) => (day <= now ? 'today' : day === addDays(now, 1) ? 'tomorrow' : new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }));
const select = (label, options, value, onPick) => h('select', { 'aria-label': label, onchange: (e) => onPick(e.target.value) }, options.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));

/** 👁 shows the pronunciation. shown: at once. */
function sayView(word, shown = false) {
  if (!word.say) return null;
  const text = h('span', { class: 'vocab-say' }, `(${word.say})`);
  if (shown) return text;
  text.hidden = true;
  const eye = h('button', { class: 'icon-btn vocab-eye', type: 'button', title: 'Show the pronunciation', 'aria-label': 'Show the pronunciation', 'aria-pressed': 'false', onclick: () => {
    text.hidden = !text.hidden;
    eye.setAttribute('aria-pressed', String(!text.hidden));
  } }, '👁');
  return h('span', { class: 'vocab-saying' }, eye, text);
}

/** The subtitle it came from, with a link to that moment. */
function usageView({ usage }) {
  if (!usage) return null;
  const { videoId, loopId, at } = usage;
  const there = videoId && videoById(videoId);
  const query = new URLSearchParams({ ...(loopId ? { loop: loopId } : {}), at: String(at || 0) });
  return h('p', { class: 'vocab-use' }, h('span', { lang: 'fr' }, usage.fr), usage.en ? h('span', { class: 'muted' }, ` ${usage.en}`) : null,
    there ? [' ', h('a', { href: `#/${watchRoute}/${encodeURIComponent(videoId)}?${query}`, title: there.title }, '▶ In the video')] : null);
}

let watchRoute = 'watch';
let shown = null; // the page on screen: { host, root, look }

/** route: where videos open ("watch", or "v" in the phone app). header: shown above the page instead of its own title. */
export function renderVocab(host, { route = 'watch', header = null } = {}) {
  // The library is loaded again whenever something was saved: that must not end a test.
  if (shown?.host === host && host.contains(shown.root)) return shown.look();
  watchRoute = route;
  const root = h('div', { class: 'vocab' });
  shown = { host, root, look };
  host.replaceChildren(root);

  let data = null;
  let testing = false;
  let dir = remembered('vocabDir', 'both', (v) => DIRECTIONS[v]);
  let sort = remembered('vocabSort', 'newest', (v) => SORTS[v]);
  let category = ''; // also of the test: starts with all words each time
  let query = '';
  let limit = PAGE;

  const title = header || h('div', { class: 'page-header' }, h('h1', {}, '🔤 Vocabulary'), h('p', { class: 'sub' }, `Your words come back after ${INTERVALS.slice(0, -1).join(', ')} and ${INTERVALS.at(-1)} days. A miss starts again.`));
  const todayBox = h('section', { class: 'panel vocab-today', 'aria-label': 'Today' });
  const filters = h('div', { class: 'chips', role: 'group', 'aria-label': 'Category' });
  const tools = h('div', { class: 'controls vocab-tools' });
  const list = h('ul', { class: 'vocab-list' });
  const more = h('button', { class: 'btn', type: 'button', onclick: () => { limit += PAGE; drawList(); } }, 'Show more');
  const search = h('input', { type: 'search', placeholder: 'Search your words', 'aria-label': 'Search your words', autocomplete: 'off', oninput: () => { query = search.value; limit = PAGE; drawList(); } });
  const sortSel = select('Order', Object.entries(SORTS), sort, (v) => { sort = v; prefs.set('vocabSort', v); drawList(); });
  const listBox = h('section', { class: 'panel vocab-words', 'aria-label': 'Your words' }, filters, h('div', { class: 'vocab-find' }, search, sortSel), tools, list, more);

  function showPage() {
    testing = false;
    put(root, title, todayBox, listBox);
    draw();
  }

  async function look() {
    if (testing) return;
    try {
      const fresh = await api.vocab();
      if (testing || !root.isConnected) return;
      data = fresh;
      draw();
    } catch (err) {
      if (!data) put(root, title, h('div', { class: 'empty' }, h('h2', {}, 'Could not load your words'), h('p', {}, err.message), h('button', { class: 'btn', type: 'button', onclick: look }, 'Try again')));
      else toast(err.message, 'error');
    }
  }

  async function act(fn, message) {
    try {
      data = await fn();
      if (message) toast(message);
      if (!testing) draw();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  const nameOf = (id) => data.categories.find((c) => c.id === id)?.name || '';
  const sorted = () => [...data.categories].sort((x, y) => x.name.localeCompare(y.name));
  const add = () => wordForm({ onData: (d) => { data = d; } }).then((w) => {
    if (!w) return;
    toast(`“${w.fr}” is in your vocabulary.`);
    draw();
  });

  function draw() {
    if (!data) return;
    if (!todayBox.isConnected) return showPage();
    if (category && category !== 'none' && !nameOf(category)) category = '';
    drawToday();
    drawFilters();
    drawList();
  }

  function drawToday() {
    const day = today();
    const { due, fresh, waiting } = todaysWords(data.words, day, { dir, category });
    const count = (items) => new Set(items.map((i) => i.word.id)).size;
    const items = [...due, ...fresh];
    const next = inCategory(data.words, category).map(statusOf).filter((s) => s.kind === 'due' && s.day > day).map((s) => s.day).sort();
    const waits = waiting ? `${words(waiting)} more ${waiting === 1 ? 'waits' : 'wait'} for the next days: at most ${NEW_PER_DAY} new ones a day.` : '';
    put(todayBox,
      h('h2', {}, category ? `Today: ${category === 'none' ? 'no category' : nameOf(category)}` : 'Today'),
      !data.words.length ? h('p', {}, 'No words yet. Select a word in a 💡 explanation, or add one here.')
        : items.length ? h('p', { class: 'vocab-count' }, h('b', {}, String(count(due))), ' to repeat · ', h('b', {}, String(count(fresh))), ` new · ${items.length} question${items.length === 1 ? '' : 's'}`)
          : h('p', {}, `Nothing to ask today.${next.length ? ` Next: ${words(next.filter((d) => d === next[0]).length)} ${dayText(next[0], day)}.` : ''}`),
      waits ? h('p', { class: 'muted small' }, waits) : null,
      h('div', { class: 'controls' },
        items.length ? h('button', { class: 'btn primary', type: 'button', onclick: () => test(testOrder(items)) }, '▶ Start the test') : null,
        h('button', { class: `btn${items.length ? '' : ' primary'}`, type: 'button', onclick: add }, '＋ Add a word'),
        data.words.length ? select('What is asked', Object.entries(DIRECTIONS), dir, (v) => { dir = v; prefs.set('vocabDir', v); drawToday(); }) : null));
  }

  function drawFilters() {
    const loose = data.words.filter((w) => !w.categories.length).length;
    const chip = (id, name, n) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(category === id), onclick: () => {
      category = id;
      limit = PAGE;
      draw();
    } }, `${name} (${n})`);
    filters.hidden = !data.categories.length;
    put(filters, chip('', 'All', data.words.length), sorted().map((c) => chip(c.id, c.name, inCategory(data.words, c.id).length)), loose || category === 'none' ? chip('none', 'No category', loose) : null);
  }

  function drawList() {
    const day = today();
    const wanted = fold(query);
    const found = inCategory(data.words, category).filter((w) => !wanted || fold(`${w.fr} | ${w.en}`).includes(wanted));
    const rank = (w) => { const s = statusOf(w); return s.kind === 'due' ? s.day : s.kind === 'new' ? '9998' : '9999'; };
    found.sort({
      newest: (x, y) => (x.createdAt < y.createdAt ? 1 : -1),
      az: (x, y) => fold(x.fr.replace(/^(le|la|les|un|une|des) |^l['’]/i, '')).localeCompare(fold(y.fr.replace(/^(le|la|les|un|une|des) |^l['’]/i, ''))),
      due: (x, y) => (rank(x) < rank(y) ? -1 : rank(x) > rank(y) ? 1 : 0),
    }[sort]);
    const real = category && category !== 'none';
    put(tools,
      found.length ? h('button', { class: 'btn small', type: 'button', title: 'Does not change when they come back', onclick: () => test(testOrder(shuffle(found, Math.random).slice(0, PRACTICE).flatMap((word) => sidesOf(dir).map((side) => ({ word, side })))), { counts: false }) }, `Practise ${found.length > PRACTICE ? `${PRACTICE} of ` : ''}${words(found.length)}`) : null,
      real ? [h('button', { class: 'btn small', type: 'button', onclick: rename }, '✎ Rename category'), h('button', { class: 'btn small', type: 'button', onclick: drop }, '🗑 Delete category')] : null);
    put(list, found.length ? found.slice(0, limit).map((w) => row(w, day)) : data.words.length ? h('li', { class: 'muted' }, 'No word matches.') : null);
    more.hidden = found.length <= limit;
    listBox.hidden = !data.words.length && !data.categories.length;
  }

  function row(w, day) {
    const s = statusOf(w);
    const status = s.kind === 'new' ? 'New' : s.kind === 'learnt' ? '✓ Learnt' : s.day <= day ? 'Due today' : `Again ${dayText(s.day, day)}`;
    return h('li', { class: 'vocab-word', dataset: { id: w.id } },
      h('div', { class: 'vocab-main' },
        h('p', { class: 'vocab-line' }, h('b', { lang: 'fr' }, w.fr), hearButton(w.fr), sayView(w)),
        h('p', {}, w.en),
        usageView(w),
        h('p', { class: 'muted small' }, [status, ...w.categories.map(nameOf)].filter(Boolean).join(' · '))),
      h('div', { class: 'vocab-actions' },
        h('button', { class: 'icon-btn', type: 'button', title: 'Change', 'aria-label': `Change ${w.fr}`, onclick: () => wordForm({ word: w, onData: (d) => { data = d; } }).then((x) => x && draw()) }, '✎'),
        h('button', { class: 'icon-btn', type: 'button', title: 'Delete', 'aria-label': `Delete ${w.fr}`, onclick: async () => {
          if (await confirmDialog({ title: 'Delete this word?', message: `“${w.fr}” and its test record are deleted.` })) act(() => api.vocabDelete(w.id));
        } }, '🗑')));
  }

  async function rename() {
    const v = await formDialog({ title: 'Rename the category', fields: [{ name: 'name', label: 'Name', value: nameOf(category), maxlength: 60, required: true }] });
    if (v) act(() => api.vocabRename(category, v.name));
  }
  async function drop() {
    if (await confirmDialog({ title: `Delete “${nameOf(category)}”?`, message: 'Only the category is deleted. Its words stay.' })) act(() => api.vocabDrop(category));
  }

  // ---------- the test ----------

  /** items: [{ word, side }]. counts false: practice, nothing is saved. */
  function test(items, { counts = true } = {}) {
    testing = true;
    const day = today();
    const queue = [...items]; // a missed one is asked once more at the end
    const score = { right: 0, asked: 0 };
    const missed = new Map();
    const unsaved = new Map(); // answer id → what to send
    let sending = Promise.resolve();
    let at = 0;

    function save(id, word, side, ok) {
      if (!counts) return;
      unsaved.set(id, { word, side, ok });
      send();
    }
    /** One after another, so that a correction comes after the answer; what failed is tried again with the next one. */
    function send() {
      sending = sending.then(async () => {
        for (const [id, a] of [...unsaved]) {
          try {
            data = await api.vocabAnswer(a.word.id, day, { id, side: a.side, ok: a.ok });
          } catch (err) {
            if (err.status !== 404) return; // 404: deleted on another device
          }
          if (unsaved.get(id) === a) unsaved.delete(id);
        }
      });
      return sending;
    }

    const heading = h('h2', {});
    const card = h('div', { class: 'vocab-card' });
    const bar = h('span', {});
    put(root,
      h('div', { class: 'page-header' }, h('button', { class: 'btn small', type: 'button', onclick: async () => { await send(); lost(); showPage(); look(); } }, '← Stop'), heading),
      h('section', { class: 'panel test-run vocab-run' }, h('div', { class: 'meter' }, bar), card));
    window.scrollTo(0, 0);
    const lost = () => unsaved.size && toast(`${unsaved.size} answer${unsaved.size === 1 ? ' was' : 's were'} not saved. Those words are asked again.`, 'error');

    function ask() {
      const { word, side, again } = queue[at];
      const french = side === 'en'; // what you write
      const id = `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
      heading.textContent = `${at + 1} of ${queue.length}${counts ? '' : ' · practice'}`;
      bar.style.width = `${(at / queue.length) * 100}%`;
      let done = false;
      const result = h('div', { class: 'test-result', 'aria-live': 'polite' });
      const box = h('input', { type: 'text', lang: french ? 'fr' : 'en', maxlength: 300, 'aria-label': french ? 'Write the French' : 'Write the English', placeholder: french ? 'In French, with its article…' : 'In English…', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off', enterkeyhint: 'done',
        oninput: () => label(),
        onkeydown: (e) => {
          if (e.key !== 'Enter' || e.isComposing) return;
          e.preventDefault();
          check();
        } });
      const checkBtn = h('button', { class: 'btn primary', type: 'button', onclick: () => check() });
      const label = () => { checkBtn.textContent = box.value.trim() ? '✓ Check' : 'I don’t know'; };
      label();
      const typing = h('div', { class: 'test-form' }, box,
        french ? h('div', { class: 'accent-bar' }, ACCENTS.map((c) => h('button', { class: 'btn small', type: 'button', onclick: () => {
          const { selectionStart: a, selectionEnd: b, value } = box;
          box.value = value.slice(0, a) + c + value.slice(b);
          box.focus();
          box.setSelectionRange(a + 1, a + 1);
          label();
        } }, c))) : null,
        h('div', { class: 'controls' }, checkBtn));
      const saying = h('div', { class: 'vocab-hint' }, sayView(word), french ? null : hearButton(word.fr));

      function check() {
        if (done) return;
        done = true;
        const typed = box.value.trim();
        const g = checkAnswer(word, side, typed);
        let ok = g.ok;
        const verdict = h('h3', {});
        const flip = h('button', { class: 'btn', type: 'button', onclick: () => { ok = !ok; settle(); } });
        const settle = () => {
          verdict.textContent = !ok ? '✗ Not yet' : g.accents ? '✓ Right, but look at the accents' : '✓ Right';
          verdict.className = ok ? 'vocab-ok' : 'vocab-no';
          flip.textContent = ok ? 'Count it as missed' : 'I was right';
          if (!again) save(id, word, side, ok);
        };
        const next = h('button', { class: 'btn primary', type: 'button', onclick: () => {
          if (!again) {
            score.asked += 1;
            if (ok) score.right += 1;
            else {
              missed.set(word.id, word);
              queue.push({ word, side, again: true });
            }
          }
          at += 1;
          if (at < queue.length) ask();
          else finish();
        } }, 'Next →');
        const marked = (parts) => parts.map(([text, bad]) => (bad ? h('mark', { class: 'vocab-accent', title: 'Accent' }, text) : text));
        const full = g.right && french ? word.fr : word.en;
        const answer = french && g.marks && g.accents
          ? [h('p', { class: 'vocab-answer', lang: 'fr' }, wholeOf(g.right, g.marks.right, marked)), h('p', { class: 'muted' }, 'You wrote: ', h('span', { lang: 'fr' }, wholeOf(typed, g.marks.typed, marked)))]
          : [h('p', { class: 'vocab-answer', lang: french ? 'fr' : 'en' }, full), !ok && typed ? h('p', { class: 'muted' }, 'You wrote: ', french && g.ops ? g.ops.flatMap((op) => [opView(op), ' ']) : typed) : null];
        const note = { missing: 'The article is part of the word.', wrong: 'The article is not right: it shows the gender.' }[g.article];
        typing.remove();
        saying.remove();
        settle();
        put(result, verdict, answer, note ? h('p', { class: 'notice warn' }, note) : null,
          h('p', { class: 'vocab-line' }, sayView(word, true), hearButton(word.fr)),
          usageView(word),
          again ? h('p', { class: 'muted small' }, 'Asked once more; it comes back tomorrow all the same.') : null,
          h('div', { class: 'controls' }, next, again ? null : flip));
        next.focus();
      }

      put(card,
        h('p', { class: 'muted' }, again ? 'Once more · ' : '', SIDES[side]),
        h('p', { class: 'vocab-ask', lang: french ? 'en' : 'fr' }, french ? word.en : word.fr),
        saying, typing, result);
      box.focus();
    }

    async function finish() {
      await send();
      const percent = score.asked ? Math.round((score.right / score.asked) * 100) : 0;
      put(root,
        h('div', { class: 'page-header' }, h('h1', {}, `${score.right} of ${score.asked} right`), h('p', { class: 'sub' }, counts ? `${percent}%. Right words come back later, missed ones tomorrow.` : `${percent}%. Practice: nothing changes in when they come back.`)),
        h('section', { class: 'panel' },
          missed.size ? [h('h2', {}, 'Missed'), h('ul', { class: 'score-list' }, [...missed.values()].map((w) => h('li', {}, h('b', { lang: 'fr' }, w.fr), w.say ? ` (${w.say})` : '', ` ${w.en}`)))] : h('p', {}, 'No mistakes. Bravo !'),
          h('div', { class: 'controls' }, h('button', { class: 'btn primary', type: 'button', onclick: () => { showPage(); look(); } }, 'Back to my words'))));
      lost();
    }
    ask();
  }

  showPage();
  look();
}

/** The marked letters may leave out the article (it was another right one): put it back in front. */
function wholeOf(text, parts, marked) {
  const body = parts.map(([t]) => t).join('');
  const clean = text.normalize('NFC').replace(/[’ʼ`´‘]/g, "'").replace(/\s+/g, ' ').trim();
  return [clean.endsWith(body) ? clean.slice(0, clean.length - body.length) : '', ...marked(parts)];
}
