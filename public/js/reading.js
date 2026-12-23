// Reading: your texts, the reader (tap a word for its meaning), a short
// quiz after each text, and dictation practice with grading and scores per level.
import { api } from './api.js';
import { state, videoById } from './state.js';
import { subtitled } from './test-core.js';
import { createPlayer } from './player.js';
import { playSegment } from './segments.js';
import { h, toast, confirmDialog, openModal, prefs } from './ui.js';
import { splitSentences, words, gradeDictation, makeQuiz, guessLevel } from './grade.js';
import { speak, stop as stopSpeech, availableVoices, voiceSettings, saveVoiceSettings, phrases, canSpeak } from './speech.js';

export const LEVELS = ['A1', 'A2', 'B1', 'B2'];
const LEVEL_HINT = { A1: 'beginner', A2: 'elementary', B1: 'intermediate', B2: 'upper intermediate' };

const rs = { texts: [], results: [], wikis: {}, loaded: false };
let cleanup = null; // stops speech etc. when you leave a reading page

async function load() {
  const data = await api.reading();
  rs.texts = data.texts;
  rs.results = data.results;
  rs.wikis = data.wikis || {};
  rs.loaded = true;
}
const textById = (id) => rs.texts.find((t) => t.id === id);

/** Draws a reading page into `view`. route: { page: 'home'|'new'|'read'|'edit'|'dictation', id } */
export async function renderReading(view, route) {
  cleanup?.();
  cleanup = null;
  stopSpeech();
  if (!rs.loaded || route.page === 'home') {
    try {
      await load();
    } catch (err) {
      put(view, h('div', { class: 'empty' }, h('h2', {}, 'Could not load your reading texts'), h('p', {}, err.message)));
      return;
    }
  }
  if (route.page === 'new') return renderEditor(view, null);
  if (route.page === 'home') return renderHome(view);
  if (route.page === 'video') return renderVideoText(view, route.id);
  const text = textById(route.id);
  if (!text) {
    put(view, h('div', { class: 'empty' }, h('h2', {}, 'Text not found'), h('a', { class: 'btn', href: '#/reading' }, 'Back to reading')));
    return;
  }
  if (route.page === 'edit') return renderEditor(view, text);
  if (route.page === 'dictation') return renderDictation(view, text);
  return renderReader(view, text);
}

/** Called when you leave the reading pages. */
export function leaveReading() {
  cleanup?.();
  cleanup = null;
  stopSpeech();
}

// replaceChildren, but skipping null/false (they would show up as the text "null").
const put = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));

const levelBadge = (level) => (level ? h('span', { class: `level-badge lv-${level.toLowerCase()}`, title: LEVEL_HINT[level] }, level) : null);
const wordCount = (body) => words(body).length;

// ---------- home: texts and scores ----------
function renderHome(view) {
  let level = prefs.get('readingLevel', 'all');
  let query = '';
  const listBox = h('div', { class: 'text-list' });

  const chip = (value, label) =>
    h('button', { class: 'chip', type: 'button', 'aria-pressed': String(level === value), onclick: (e) => { level = value; prefs.set('readingLevel', value); e.currentTarget.parentElement.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c === e.currentTarget))); drawList(); } }, label);

  function drawList() {
    const q = query.trim().toLowerCase();
    const list = rs.texts.filter((t) => (level === 'all' || t.level === level || (level === 'none' && !t.level)) && (!q || `${t.title} ${t.body.slice(0, 2000)}`.toLowerCase().includes(q)));
    if (!rs.texts.length) {
      put(listBox, 
        h('div', { class: 'empty' },
          h('h2', {}, 'No texts yet'),
          h('p', {}, 'Paste a text, read one from a web page, or pick an article from Wikipédia, Vikidia (simpler texts, good for A2–B1) or Wikisource (books and poems).'),
          h('a', { class: 'btn primary', href: '#/reading/new' }, '＋ Add a text'),
        ),
      );
      return;
    }
    put(listBox, 
      ...(list.length
        ? list.map((t) => {
            const done = rs.results.filter((r) => r.textId === t.id);
            const best = (kind) => {
              const s = done.filter((r) => r.kind === kind).map((r) => r.score);
              return s.length ? `${Math.max(...s)}%` : null;
            };
            return h(
              'a',
              { class: 'text-card', href: `#/reading/${t.id}` },
              h('div', { class: 'text-card-head' }, levelBadge(t.level), h('h3', {}, t.title)),
              h('p', { class: 'text-snippet' }, t.body.slice(0, 180) + (t.body.length > 180 ? '…' : '')),
              h('div', { class: 'card-meta' },
                h('span', {}, `${wordCount(t.body)} words`),
                t.sourceName ? h('span', {}, t.sourceName) : null,
                best('quiz') ? h('span', {}, `quiz best ${best('quiz')}`) : null,
                best('dictation') ? h('span', {}, `dictation best ${best('dictation')}`) : null,
              ),
            );
          })
        : [h('p', { class: 'muted' }, 'No text matches.')]),
    );
  }

  put(view, 
    h('div', { class: 'page-header' },
      h('h1', {}, 'Reading'),
      h('a', { class: 'btn primary', href: '#/reading/new' }, '＋ Add a text'),
      h('p', { class: 'sub' }, 'Tap any word for its meaning, take a short quiz after reading, and practise spelling with a dictation.'),
    ),
    videoCards(),
    statsPanel(),
    h('div', { class: 'page-header reading-filters' },
      h('div', { class: 'chips', role: 'group', 'aria-label': 'Filter by level' }, chip('all', 'All'), LEVELS.map((l) => chip(l, l)), chip('none', 'No level')),
      h('input', { type: 'search', class: 'reading-search', placeholder: 'Search texts…', 'aria-label': 'Search texts', oninput: (e) => { query = e.target.value; drawList(); } }),
    ),
    listBox,
  );
  drawList();
}

// ---------- the lines of your videos (read off the picture, 💬) ----------
function videoCards() {
  const videos = state.videos.filter((v) => subtitled(v).length);
  if (!videos.length) return null;
  return h('section', { class: 'panel' },
    h('h2', {}, '🎬 From your videos'),
    h('p', { class: 'muted small' }, 'Read the lines and hear them spoken in the video.'),
    h('ul', { class: 'video-texts' }, videos.map((v) => h('li', {}, h('a', { href: `#/reading/video/${v.id}` }, v.title), h('span', { class: 'muted small' }, ` · ${subtitled(v).length} lines`)))));
}

function renderVideoText(view, id) {
  const video = videoById(id);
  const loops = video ? [...subtitled(video)].sort((x, y) => x.a - y.a) : [];
  if (!loops.length) {
    put(view, h('div', { class: 'empty' }, h('h2', {}, 'No lines for this video'), h('a', { class: 'btn', href: '#/reading' }, 'Back to reading')));
    return;
  }
  let player = null;
  let ready = false;
  let stop = null;
  let pending = null;
  let all = false; // playing every line, one after the other
  let slow = false;
  let showEnglish = prefs.get('readingEnglish', true);

  const stage = h('div', { class: 'test-player' });
  const panel = h('aside', { class: 'word-panel', hidden: true, 'aria-live': 'polite' });
  const allBtn = h('button', { class: 'btn primary', type: 'button', onclick: () => (all ? halt() : play(0, true)) }, '▶ Play all');
  const list = h('ol', { class: 'video-lines' }, loops.map((l, i) =>
    h('li', {},
      h('button', { class: 'btn small', type: 'button', 'aria-label': `Play line ${i + 1}`, onclick: () => play(i, false) }, '▶'),
      h('div', {}, h('div', { lang: 'fr', class: 'line-fr' }, wordSpans(l.fr)), l.en ? h('div', { class: 'line-en muted' }, l.en) : null))));
  list.classList.toggle('no-english', !showEnglish);
  list.addEventListener('click', (e) => {
    const w = e.target.closest('.w');
    if (w) showMeaning(panel, w.dataset.w, w.closest('.sent').textContent);
  });

  function halt() {
    all = false;
    allBtn.textContent = '▶ Play all';
    stop?.();
    player?.pause();
  }

  function run() {
    const { i } = pending;
    stop?.();
    [...list.children].forEach((li, k) => li.classList.toggle('speaking', k === i));
    list.children[i].scrollIntoView({ block: 'nearest' });
    stop = playSegment(player, loops[i], slow ? 0.75 : 1, () => {
      if (all && i + 1 < loops.length) play(i + 1, true);
      else halt();
    });
  }

  function play(i, every) {
    all = every;
    allBtn.textContent = all ? '⏹ Stop' : '▶ Play all';
    pending = { i };
    if (!player) {
      player = createPlayer(stage, video, { startAt: loops[i].a, ownControls: true, subtitles: false, onReady: () => { ready = true; run(); }, onError: (m) => toast(m, 'error') });
    } else if (ready) run();
  }

  cleanup = () => {
    stop?.();
    player?.destroy();
    player = null;
  };

  put(view,
    h('div', { class: 'page-header' }, h('a', { class: 'btn small', href: '#/reading' }, '← Reading'), h('h1', {}, video.title)),
    h('div', { class: 'video-reading' },
      h('div', { class: 'video-reading-top' },
        h('div', { class: 'test-frame' }, stage),
        h('div', { class: 'controls' }, allBtn,
          h('label', { class: 'switch' }, h('input', { type: 'checkbox', onchange: (e) => { slow = e.target.checked; } }), '🐢 Slow'),
          h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: showEnglish, onchange: (e) => { showEnglish = e.target.checked; prefs.set('readingEnglish', showEnglish); list.classList.toggle('no-english', !showEnglish); } }), 'Show English'))),
      list),
    panel,
  );
}

function statsPanel() {
  if (!rs.results.length) return null;
  const rows = [...LEVELS, ''].map((lv) => {
    const of = (kind) => rs.results.filter((r) => r.kind === kind && r.level === lv);
    const d = of('dictation');
    const q = of('quiz');
    if (!d.length && !q.length) return null;
    const avg = (list) => (list.length ? `${Math.round(list.slice(-10).reduce((s, r) => s + r.score, 0) / Math.min(list.length, 10))}%` : '–');
    const best = (list) => (list.length ? `${Math.max(...list.map((r) => r.score))}%` : '–');
    return h('tr', {},
      h('th', { scope: 'row' }, lv ? levelBadge(lv) : h('span', { class: 'muted' }, 'No level')),
      h('td', {}, String(d.length)), h('td', {}, avg(d)), h('td', {}, best(d)),
      h('td', {}, String(q.length)), h('td', {}, avg(q)),
    );
  }).filter(Boolean);
  const accents = rs.results.filter((r) => r.kind === 'dictation').slice(-10);
  const accentErrors = accents.reduce((s, r) => s + (r.accents || 0), 0);
  const spellErrors = accents.reduce((s, r) => s + (r.spelling || 0) + (r.wrong || 0), 0);
  return h('section', { class: 'panel stats-panel' },
    h('h2', {}, 'Your scores'),
    h('div', { class: 'table-scroll' },
      h('table', { class: 'stats' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Level'), h('th', {}, 'Dictations'), h('th', {}, 'Average*'), h('th', {}, 'Best'), h('th', {}, 'Quizzes'), h('th', {}, 'Average*'))),
        h('tbody', {}, rows),
      ),
    ),
    h('p', { class: 'muted small' }, `* average of the last 10.${accents.length ? ` In your last ${accents.length} dictation(s): ${accentErrors} accent mistake(s), ${spellErrors} spelling mistake(s).` : ''}`),
  );
}

// ---------- add / edit a text ----------
function renderEditor(view, text) {
  const editing = Boolean(text);
  const titleInput = h('input', { type: 'text', maxlength: 200, value: text?.title || '', placeholder: 'e.g. Le petit déjeuner', required: true });
  const levelSelect = h('select', {}, h('option', { value: '' }, '— no level —'), LEVELS.map((l) => h('option', { value: l, selected: text?.level === l }, `${l} · ${LEVEL_HINT[l]}`)));
  const guessHint = h('span', { class: 'hint inline' });
  const body = h('textarea', { class: 'text-body-input', rows: 14, lang: 'fr', spellcheck: 'false', placeholder: 'Paste the text here. Leave a blank line between paragraphs.' }, text?.body || '');
  const sourceInput = h('input', { type: 'url', inputmode: 'url', value: text?.sourceUrl || '', placeholder: 'https://… (optional: where the text comes from)' });
  let sourceName = text?.sourceName || '';
  const error = h('p', { class: 'error', role: 'alert', hidden: true });
  const status = h('p', { class: 'hint', 'aria-live': 'polite' });

  const updateGuess = () => {
    const g = guessLevel(body.value);
    guessHint.textContent = g ? `Rough guess from sentence length: ${g}` : '';
  };
  body.addEventListener('input', updateGuess);
  updateGuess();

  function fill(page) {
    body.value = page.body;
    if (page.title) titleInput.value = page.title;
    sourceInput.value = page.sourceUrl || '';
    sourceName = page.sourceName || '';
    if (!levelSelect.value && page.levelGuess) levelSelect.value = page.levelGuess;
    updateGuess();
    status.textContent = `Got ${wordCount(page.body)} words from ${page.sourceName}.${page.clipped ? ' The page was long, so only the first part was kept.' : ''} Trim it to the part you want to study, then save.`;
    error.hidden = true;
  }
  async function busy(btn, fn) {
    btn.disabled = true;
    error.hidden = true;
    status.textContent = 'Getting the text…';
    try {
      await fn();
    } catch (err) {
      status.textContent = '';
      error.textContent = err.message;
      error.hidden = false;
    } finally {
      btn.disabled = false;
    }
  }

  // web page
  const urlInput = h('input', { type: 'url', inputmode: 'url', placeholder: 'https://… a page with the text' });
  const urlBtn = h('button', { class: 'btn', type: 'button', onclick: () => busy(urlBtn, async () => fill(await api.readUrl(urlInput.value))) }, 'Get text');

  // wikis
  const siteSelect = h('select', { 'aria-label': 'Site' }, Object.entries(rs.wikis).map(([k, name]) => h('option', { value: k, selected: k === prefs.get('wikiSite', 'vikidia') }, name)));
  siteSelect.addEventListener('change', () => prefs.set('wikiSite', siteSelect.value));
  const wikiQuery = h('input', { type: 'search', placeholder: 'Search, e.g. chat, Paris, Victor Hugo', 'aria-label': 'Search the site' });
  const wikiResults = h('ul', { class: 'wiki-results' });
  const searchBtn = h('button', { class: 'btn', type: 'submit' }, 'Search');
  const randomBtn = h('button', { class: 'btn', type: 'button', title: 'A random article', onclick: () => busy(randomBtn, async () => fill(await api.wikiRandom(siteSelect.value))) }, '🎲 Random');
  const wikiForm = h('form', {
    class: 'wiki-form',
    onsubmit: (e) => {
      e.preventDefault();
      busy(searchBtn, async () => {
        const { results } = await api.wikiSearch(siteSelect.value, wikiQuery.value);
        status.textContent = results.length ? 'Pick a page:' : 'Nothing found. Try other words.';
        put(wikiResults, 
          ...results.map((r) =>
            h('li', {}, h('button', { type: 'button', class: 'wiki-result', onclick: (ev) => busy(ev.currentTarget, async () => { fill(await api.wikiPage(siteSelect.value, r.title)); put(wikiResults); }) }, h('b', {}, r.title), r.snippet ? h('small', {}, r.snippet) : null)),
          ),
        );
      });
    },
  }, siteSelect, wikiQuery, searchBtn, randomBtn);

  async function save(e) {
    e.preventDefault();
    error.hidden = true;
    const payload = { title: titleInput.value.trim(), level: levelSelect.value, body: body.value, sourceUrl: sourceInput.value.trim(), sourceName: sourceInput.value.trim() ? sourceName || hostOf(sourceInput.value) : '' };
    if (!payload.body.trim()) {
      error.textContent = 'Paste or fetch some text first.';
      error.hidden = false;
      return;
    }
    if (!payload.title) payload.title = splitSentences(payload.body)[0]?.slice(0, 60) || 'Untitled text';
    try {
      const { text: saved } = editing ? await api.updateText(text.id, payload) : await api.createText(payload);
      await load();
      location.hash = `#/reading/${saved.id}`;
      toast(editing ? 'Text saved.' : 'Text added.');
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
    }
  }

  put(view, 
    h('div', { class: 'page-header' }, h('h1', {}, editing ? 'Edit text' : 'Add a text'), h('a', { class: 'btn', href: editing ? `#/reading/${text.id}` : '#/reading' }, 'Cancel')),
    editing
      ? null
      : h('section', { class: 'panel import-panel' },
          h('h2', {}, 'Get a text (optional)'),
          h('div', { class: 'import-row' }, h('label', { class: 'field grow' }, h('span', {}, 'From Wikipédia, Vikidia or Wikisource'), wikiForm)),
          wikiResults,
          h('div', { class: 'import-row' }, h('label', { class: 'field grow' }, h('span', {}, 'From a web page'), h('div', { class: 'inline-form' }, urlInput, urlBtn))),
          h('details', { class: 'help' },
            h('summary', {}, 'Which pages work?'),
            h('ul', {},
              h('li', {}, 'Most news and blog pages: Owntube keeps the article text and drops menus and ads. Pages that need a login, or build their text with scripts, don’t work: copy and paste the text instead.'),
              h('li', {}, 'Lingua.com and TV5Monde don’t allow their lessons to be copied, so they aren’t fetched. Open the lesson, copy the text you want to study, paste it below and put the lesson’s address in “Source link”.'),
              h('li', {}, 'Vikidia is an encyclopedia for young readers: shorter sentences, good for A2–B1. Wikisource has books, tales and poems that are free to use.'),
            ),
          ),
          status,
        ),
    h('form', { class: 'panel text-form', onsubmit: save },
      h('div', { class: 'field-row' },
        h('label', { class: 'field grow' }, h('span', {}, 'Title'), titleInput),
        h('label', { class: 'field narrow' }, h('span', {}, 'Level'), levelSelect),
      ),
      guessHint,
      h('label', { class: 'field' }, h('span', {}, 'Text'), body),
      h('label', { class: 'field' }, h('span', {}, 'Source link ', h('small', {}, '(optional)')), sourceInput),
      error,
      h('div', { class: 'controls' }, h('button', { class: 'btn primary', type: 'submit' }, editing ? 'Save' : 'Save text')),
    ),
  );
  (editing ? titleInput : wikiQuery).focus();
}

const hostOf = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

// ---------- reader ----------
// l', d', qu' … are looked up as the full word.
const ELISION = { "c'": 'ce', "d'": 'de', "j'": 'je', "l'": 'le', "m'": 'me', "n'": 'ne', "s'": 'se', "t'": 'te', "qu'": 'que', "jusqu'": 'jusque', "lorsqu'": 'lorsque', "puisqu'": 'puisque' };

/** A sentence with every word tappable. */
function wordSpans(s) {
  const span = h('span', { class: 'sent' });
  for (const part of s.split(/([\p{L}\p{N}]+(?:[-’'][\p{L}\p{N}]+)*)/u)) {
    if (!part) continue;
    if (/^[\p{L}]/u.test(part)) {
      // l'homme, qu'il, d'accord: look up the word after the apostrophe
      const m = part.match(/^([cdjlmnst]|qu|jusqu|lorsqu|puisqu)['’](.+)$/i);
      if (m) {
        span.append(h('span', { class: 'w', dataset: { w: `${m[1]}'` } }, part.slice(0, m[1].length + 1)), h('span', { class: 'w', dataset: { w: m[2] } }, m[2]));
      } else span.append(h('span', { class: 'w', dataset: { w: part } }, part));
    } else span.append(part.includes('\n') ? part.split('\n').flatMap((x, i) => (i ? [h('br'), x] : [x])) : part);
  }
  return span;
}

/** The meaning of a tapped word, in `panel`. keep(lookup, meaning) may add a button. */
async function showMeaning(panel, word, sentence, { keep, onClose } = {}) {
  const lookup = ELISION[word.toLowerCase().replace('’', "'")] || word.replace(/['’]$/, '');
  const meaning = h('div', { class: 'word-meaning' }, h('p', { class: 'muted' }, 'Looking it up…'));
  let firstMeaning = '';
  const saveBtn = keep?.(lookup, () => firstMeaning) || null;
  const enc = encodeURIComponent(lookup.toLowerCase());
  put(panel, 
    h('div', { class: 'word-head' },
      h('strong', { lang: 'fr' }, lookup),
      canSpeak() ? h('button', { class: 'icon-btn', type: 'button', title: 'Hear it', 'aria-label': `Hear ${lookup}`, onclick: () => speak(lookup).catch((err) => toast(err.message, 'error')) }, '🔊') : null,
      sentence && canSpeak() ? h('button', { class: 'btn small', type: 'button', title: 'Hear the whole sentence', onclick: () => speak(sentence).catch((err) => toast(err.message, 'error')) }, '🔊 Sentence') : null,
      saveBtn,
    ),
    h('button', { class: 'icon-btn word-close', type: 'button', 'aria-label': 'Close', onclick: () => { panel.hidden = true; onClose?.(); } }, '✕'),
    meaning,
    h('div', { class: 'word-links' },
      h('a', { href: `https://www.wordreference.com/fren/${enc}`, target: '_blank', rel: 'noopener noreferrer' }, 'WordReference ↗'),
      h('a', { href: `https://www.larousse.fr/dictionnaires/francais-anglais/${enc}`, target: '_blank', rel: 'noopener noreferrer' }, 'Larousse ↗'),
      h('a', { href: `https://en.wiktionary.org/wiki/${enc}#French`, target: '_blank', rel: 'noopener noreferrer' }, 'Wiktionary ↗'),
      sentence ? h('a', { href: `https://translate.google.com/?sl=fr&tl=en&text=${encodeURIComponent(sentence)}&op=translate`, target: '_blank', rel: 'noopener noreferrer' }, 'Translate sentence ↗') : null,
    ),
  );
  panel.hidden = false;
  try {
    const { entries } = await api.lookupWord(lookup);
    if (!panel.contains(meaning)) return; // another word was tapped meanwhile
    if (!entries.length) {
      put(meaning, h('p', { class: 'muted' }, 'No meaning found on Wiktionary. Try the dictionary links.'));
      return;
    }
    firstMeaning = entries[0].definitions[0].slice(0, 300);
    put(meaning, 
      ...entries.map((e) => h('div', {}, h('em', {}, e.partOfSpeech), h('ol', {}, e.definitions.map((d) => h('li', {}, d))))),
      h('p', { class: 'muted small' }, 'Meanings in English from Wiktionary.'),
    );
  } catch (err) {
    if (panel.contains(meaning)) put(meaning, h('p', { class: 'muted' }, err.message));
  }
}

function renderReader(view, text) {
  let fontSize = prefs.get('readingFont', 1.15);
  const article = h('article', { class: 'reader', lang: 'fr', style: `font-size:${fontSize}rem` });
  const sentenceEls = [];
  // Paragraphs → sentences → tappable words.
  for (const para of text.body.split(/\n{2,}/)) {
    const p = h('p', {});
    const sentences = splitSentences(para);
    sentences.forEach((s, k) => {
      const span = wordSpans(s);
      p.append(span, k < sentences.length - 1 ? ' ' : '');
      sentenceEls.push(span);
    });
    article.append(p);
  }

  // word panel
  const panel = h('aside', { class: 'word-panel', hidden: true, 'aria-live': 'polite' });
  let selected = null;
  article.addEventListener('click', (e) => {
    const w = e.target.closest('.w');
    if (!w) return;
    selected?.classList.remove('selected');
    selected = w;
    w.classList.add('selected');
    showWord(w.dataset.w, w.closest('.sent').textContent);
  });

  const wordsBox = h('section', { class: 'panel words-box' });
  function drawWords() {
    if (!text.words.length) {
      wordsBox.hidden = true;
      return;
    }
    wordsBox.hidden = false;
    put(wordsBox, 
      h('h2', {}, `My words from this text (${text.words.length})`),
      h('ul', { class: 'word-list' }, text.words.map((w) => h('li', {}, h('button', { class: 'link-btn', type: 'button', onclick: () => showWord(w.word) }, w.word), w.meaning ? h('span', { class: 'muted' }, ` – ${w.meaning}`) : null, h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Remove ${w.word}`, title: 'Remove', onclick: () => saveWords(text.words.filter((x) => x !== w)) }, '✕')))),
    );
  }
  async function saveWords(list) {
    try {
      const { text: t } = await api.updateText(text.id, { words: list });
      text.words = t.words;
      drawWords();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function showWord(word, sentence = '') {
    showMeaning(panel, word, sentence, {
      onClose: () => selected?.classList.remove('selected'),
      keep: (lookup, firstMeaning) => {
        const saved = text.words.find((w) => w.word.toLowerCase() === lookup.toLowerCase());
        const saveBtn = h('button', { class: 'btn small', type: 'button', 'aria-pressed': String(Boolean(saved)), title: 'Keep this word in a short list under the text (optional)', onclick: () => {
          const has = text.words.some((w) => w.word.toLowerCase() === lookup.toLowerCase());
          saveBtn.setAttribute('aria-pressed', String(!has));
          saveWords(has ? text.words.filter((w) => w.word.toLowerCase() !== lookup.toLowerCase()) : [...text.words, { word: lookup, meaning: firstMeaning() }]);
        } }, '☆ Keep word');
        return saveBtn;
      },
    });
  }

  // listen (sentence by sentence, with the sentence highlighted)
  let listening = false;
  const listenBtn = h('button', { class: 'btn', type: 'button', 'aria-pressed': 'false', title: 'Read the text aloud', onclick: () => (listening ? stopListening() : listen()) }, '🔊 Listen');
  async function listen() {
    listening = true;
    listenBtn.setAttribute('aria-pressed', 'true');
    listenBtn.textContent = '■ Stop';
    const from = Math.max(0, sentenceEls.indexOf(selected?.closest('.sent')));
    for (let i = from; i < sentenceEls.length && listening; i += 1) {
      sentenceEls.forEach((s) => s.classList.remove('speaking'));
      sentenceEls[i].classList.add('speaking');
      sentenceEls[i].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      try {
        await speak(sentenceEls[i].textContent);
      } catch (err) {
        toast(err.message, 'error');
        break;
      }
    }
    stopListening();
  }
  function stopListening() {
    listening = false;
    stopSpeech();
    sentenceEls.forEach((s) => s.classList.remove('speaking'));
    listenBtn.setAttribute('aria-pressed', 'false');
    listenBtn.textContent = '🔊 Listen';
  }
  cleanup = () => {
    listening = false;
  };

  const setFont = (d) => {
    fontSize = Math.min(2, Math.max(0.9, Math.round((fontSize + d) * 100) / 100));
    prefs.set('readingFont', fontSize);
    article.style.fontSize = `${fontSize}rem`;
  };

  const quizBox = h('section', { class: 'panel quiz', hidden: true });
  const startQuiz = () => {
    quizBox.hidden = false;
    renderQuiz(quizBox, text);
    quizBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const past = rs.results.filter((r) => r.textId === text.id).slice(-5).reverse();

  put(view, 
    h('div', { class: 'page-header reader-header' },
      h('a', { class: 'btn small', href: '#/reading' }, '← Texts'),
      h('h1', { class: 'reader-title' }, levelBadge(text.level), text.title),
      h('p', { class: 'sub' },
        `${wordCount(text.body)} words · tap a word for its meaning`,
        text.sourceUrl ? [' · ', h('a', { href: text.sourceUrl, target: '_blank', rel: 'noopener noreferrer' }, `${text.sourceName || 'Source'} ↗`)] : null,
      ),
    ),
    h('div', { class: 'controls reader-tools' },
      canSpeak() ? listenBtn : null,
      h('button', { class: 'btn', type: 'button', onclick: startQuiz }, '❓ Quiz'),
      h('a', { class: 'btn primary', href: `#/reading/${text.id}/dictation` }, '✍ Dictation'),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn small', type: 'button', title: 'Smaller text', 'aria-label': 'Smaller text', onclick: () => setFont(-0.1) }, 'A−'),
      h('button', { class: 'btn small', type: 'button', title: 'Bigger text', 'aria-label': 'Bigger text', onclick: () => setFont(0.1) }, 'A+'),
      h('a', { class: 'btn small', href: `#/reading/${text.id}/edit` }, '✎ Edit'),
      h('button', { class: 'btn small danger', type: 'button', onclick: () => deleteText(text) }, 'Delete'),
    ),
    article,
    h('div', { class: 'controls after-reading' }, h('button', { class: 'btn', type: 'button', onclick: startQuiz }, '❓ Quiz on this text'), h('a', { class: 'btn primary', href: `#/reading/${text.id}/dictation` }, '✍ Dictation')),
    quizBox,
    wordsBox,
    past.length ? h('section', { class: 'panel' }, h('h2', {}, 'Recent scores on this text'), h('ul', { class: 'score-list' }, past.map((r) => h('li', {}, `${r.kind === 'quiz' ? 'Quiz' : 'Dictation'}: ${r.score}%`, h('span', { class: 'muted' }, ` · ${new Date(r.date).toLocaleDateString()}`))))) : null,
    panel,
  );
  drawWords();
}

async function deleteText(text) {
  const ok = await confirmDialog({ title: 'Delete text?', message: `“${text.title}” and its word list will be deleted. Your scores stay in the level totals.` });
  if (!ok) return;
  try {
    await api.deleteText(text.id);
    await load();
    location.hash = '#/reading';
    toast('Text deleted.');
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ---------- quiz ----------
function renderQuiz(box, text) {
  const questions = makeQuiz(text.body, { count: 5 });
  if (questions.length < 2) {
    put(box, h('h2', {}, 'Quiz'), h('p', { class: 'muted' }, 'This text is too short for a quiz. Add a few more sentences.'));
    return;
  }
  let answered = 0;
  let right = 0;
  const result = h('div', { class: 'quiz-result', 'aria-live': 'polite' });
  put(box, 
    h('h2', {}, 'Quiz: which word is missing?'),
    h('ol', { class: 'quiz-list', lang: 'fr' },
      questions.map((q) => {
        const gap = h('span', { class: 'gap' }, '_____');
        const buttons = q.choices.map((c) =>
          h('button', { class: 'btn small', type: 'button', onclick: () => {
            buttons.forEach((b) => (b.disabled = true));
            const ok = c === q.answer;
            gap.textContent = q.answer;
            gap.classList.add(ok ? 'right' : 'wrong-answer');
            buttons.forEach((b) => {
              if (b.textContent === q.answer) b.classList.add('right');
              else if (b.textContent === c) b.classList.add('wrong-answer');
            });
            answered += 1;
            if (ok) right += 1;
            if (answered === questions.length) finish();
          } }, c),
        );
        return h('li', {}, h('p', {}, q.before, gap, q.after), h('div', { class: 'choices' }, buttons));
      }),
    ),
    result,
  );
  async function finish() {
    const score = Math.round((right / questions.length) * 100);
    put(result, h('p', {}, h('strong', {}, `${right} of ${questions.length} right (${score}%).`)), h('button', { class: 'btn', type: 'button', onclick: () => renderQuiz(box, text) }, '↻ New quiz'), ' ', h('a', { class: 'btn primary', href: `#/reading/${text.id}/dictation` }, '✍ Now a dictation'));
    try {
      const { result: r } = await api.saveResult({ kind: 'quiz', textId: text.id, level: text.level, score, total: questions.length, correct: right });
      rs.results.push(r);
    } catch (err) {
      toast(`The score was not saved: ${err.message}`, 'error');
    }
  }
}

// ---------- dictation ----------
const ACCENTS = ['é', 'è', 'ê', 'ë', 'à', 'â', 'ç', 'î', 'ï', 'ô', 'û', 'ù', 'ü', 'œ', 'æ', '«', '»'];

function renderDictation(view, text) {
  const all = splitSentences(text.body);
  let count = prefs.get('dictationCount', 5);
  let start = text.dictationPos < all.length ? text.dictationPos : 0;
  let gradeCase = prefs.get('dictationCase', false);
  let checked = false;
  let lastBox = null;
  let playing = 0; // bumps on each play, so an older phrase loop stops

  const voiceBox = h('div', { class: 'voice-box' });
  const passageBox = h('div', { class: 'passage-box' });
  const rowsBox = h('ol', { class: 'dictation-rows', lang: 'fr' });
  const resultBox = h('section', { class: 'panel dictation-result', hidden: true, 'aria-live': 'polite' });
  const checkBtn = h('button', { class: 'btn primary', type: 'button', onclick: () => check() }, '✓ Check my dictation');
  let boxes = [];

  async function drawVoices() {
    const s = voiceSettings();
    const providers = await availableVoices();
    const all = providers.flatMap((p) => p.voices.map((v) => ({ ...v, provider: p.id, label: providers.length > 1 ? `${p.label}: ${v.label}` : v.label })));
    if (!all.length) {
      put(voiceBox, 
        h('p', { class: 'warn-box' }, 'No French voice was found in this browser, so the dictation can’t be read aloud. ',
          h('b', {}, 'Windows: '), 'Settings → Time & language → Speech → Add voices → Français, then restart the browser (Edge has the best free French voices). ',
          h('b', {}, 'iPad/iPhone: '), 'Settings → Accessibility → Spoken Content → Voices → French.'),
      );
      return;
    }
    const select = h('select', { 'aria-label': 'Voice', onchange: (e) => { const v = all[e.target.selectedIndex]; saveVoiceSettings({ provider: v.provider, voiceId: v.id }); } },
      all.map((v) => h('option', { value: v.id, selected: v.id === s.voiceId && v.provider === s.provider }, v.label)));
    const speed = h('select', { 'aria-label': 'Speed', onchange: (e) => saveVoiceSettings({ speed: e.target.value }) },
      h('option', { value: 'normal', selected: s.speed === 'normal' }, 'Normal speed'),
      h('option', { value: 'slow', selected: s.speed === 'slow' }, 'Slow'));
    put(voiceBox, h('label', { class: 'field grow' }, h('span', {}, 'Voice'), select), h('label', { class: 'field narrow' }, h('span', {}, 'Speed'), speed));
  }

  async function play(i, mode) {
    const id = ++playing;
    const s = passage()[i];
    try {
      if (mode === 'phrases') {
        for (const part of phrases(s)) {
          if (id !== playing) return;
          await speak(part, { slow: true });
          // time to write: about half a second per word
          await new Promise((r) => setTimeout(r, 600 + part.split(/\s+/).length * 450));
        }
      } else await speak(s, { slow: mode === 'slow' });
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  const passage = () => all.slice(start, start + count);

  function drawPassage() {
    const startSel = h('select', { 'aria-label': 'Start at sentence', onchange: (e) => { start = Number(e.target.value); drawRows(); } },
      all.map((s, i) => h('option', { value: i, selected: i === start }, `${i + 1}. ${s.slice(0, 40)}${s.length > 40 ? '…' : ''}`)));
    const countSel = h('select', { 'aria-label': 'Number of sentences', onchange: (e) => { count = Number(e.target.value); prefs.set('dictationCount', count); drawRows(); } },
      [1, 3, 5, 8, 10, 15].map((n) => h('option', { value: n, selected: n === count }, `${n} sentence${n > 1 ? 's' : ''}`)));
    const caseBox = h('input', { type: 'checkbox', checked: gradeCase, onchange: (e) => { gradeCase = e.target.checked; prefs.set('dictationCase', gradeCase); } });
    put(passageBox, 
      h('label', { class: 'field grow' }, h('span', {}, `Start at (${all.length} sentences in this text)`), startSel),
      h('label', { class: 'field narrow' }, h('span', {}, 'Length'), countSel),
      h('label', { class: 'switch' }, caseBox, 'Grade capital letters'),
    );
  }

  function drawRows() {
    checked = false;
    resultBox.hidden = true;
    checkBtn.disabled = false;
    boxes = passage().map((s, i) => {
      const box = h('textarea', { rows: 2, lang: 'fr', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off', 'aria-label': `Sentence ${i + 1}`, placeholder: 'Type what you hear…' });
      box.addEventListener('focus', () => (lastBox = box));
      box.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          play(i, e.shiftKey ? 'slow' : 'normal');
        }
      });
      return box;
    });
    put(rowsBox, 
      ...passage().map((s, i) =>
        h('li', { class: 'dictation-row' },
          h('div', { class: 'dictation-play' },
            h('span', { class: 'muted' }, `${start + i + 1}.`),
            h('button', { class: 'btn small', type: 'button', title: 'Play this sentence (Ctrl+Enter in the box)', onclick: () => play(i, 'normal') }, '▶ Play'),
            h('button', { class: 'btn small', type: 'button', title: 'Play slowly (Ctrl+Shift+Enter)', onclick: () => play(i, 'slow') }, '🐢 Slow'),
            h('button', { class: 'btn small', type: 'button', title: 'Read in short groups of words with pauses, like a real dictation', onclick: () => play(i, 'phrases') }, '⋯ By phrases'),
          ),
          boxes[i],
          h('div', { class: 'graded', hidden: true }),
        ),
      ),
    );
    if (!passage().length) put(rowsBox, h('p', { class: 'muted' }, 'This text has no sentences to dictate.'));
  }

  function insertChar(c) {
    const box = lastBox || boxes[0];
    if (!box || box.readOnly) return;
    const { selectionStart: a, selectionEnd: b, value } = box;
    box.value = value.slice(0, a) + c + value.slice(b);
    box.focus();
    box.setSelectionRange(a + c.length, a + c.length);
  }

  async function check() {
    if (checked) return;
    const sentences = passage();
    if (!boxes.some((b) => b.value.trim())) {
      toast('Type at least one sentence first.', 'warn');
      return;
    }
    let keep = sentences.map((_, i) => i);
    const empty = boxes.filter((b) => !b.value.trim()).length;
    if (empty) {
      const choice = await openModal((close) =>
        h('div', { class: 'dialog-body' },
          h('header', { class: 'dialog-header' }, h('h2', {}, `${empty} sentence${empty > 1 ? 's are' : ' is'} empty`)),
          h('p', {}, 'Grade only the sentences you typed, or count the empty ones as missing words?'),
          h('footer', { class: 'dialog-footer' },
            h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Cancel'),
            h('button', { class: 'btn', type: 'button', onclick: () => close('all') }, 'Count as missing'),
            h('button', { class: 'btn primary', type: 'button', onclick: () => close('typed') }, 'Only what I typed'),
          ),
        ),
      );
      if (!choice) return;
      if (choice === 'typed') keep = keep.filter((i) => boxes[i].value.trim());
    }
    checked = true;
    checkBtn.disabled = true;
    const g = gradeDictation(keep.map((i) => sentences[i]), keep.map((i) => boxes[i].value), { ignoreCase: !gradeCase });
    boxes.forEach((b) => (b.readOnly = true));
    g.sentences.forEach((sg, k) => {
      const i = keep[k];
      const out = rowsBox.children[i].querySelector('.graded');
      out.hidden = false;
      put(out, ...sg.ops.flatMap((op) => [opView(op), ' ']), h('div', { class: 'muted small' }, 'Right: ', sentences[i]));
    });
    const c = g.counts;
    const next = Math.min(start + count, all.length);
    resultBox.hidden = false;
    put(resultBox, 
      h('h2', {}, `Score: ${g.score}%`),
      h('ul', { class: 'result-counts' },
        h('li', { class: 'ok' }, `${c.ok} right of ${g.total} words`),
        c.accent ? h('li', { class: 'accent' }, `${c.accent} accent mistake(s) (half a point each)`) : null,
        c.spelling ? h('li', { class: 'spelling' }, `${c.spelling} spelling mistake(s)`) : null,
        c.wrong ? h('li', { class: 'wrong' }, `${c.wrong} wrong word(s)`) : null,
        c.missing ? h('li', { class: 'missing' }, `${c.missing} missing word(s)`) : null,
        c.extra ? h('li', { class: 'extra' }, `${c.extra} extra word(s) (minus half a point each)`) : null,
      ),
      h('p', { class: 'muted small' }, gradeCase ? 'Punctuation is not graded.' : 'Punctuation and capital letters are not graded.'),
      h('div', { class: 'controls' },
        h('button', { class: 'btn', type: 'button', onclick: () => drawRows() }, '↻ Try these sentences again'),
        next < all.length ? h('button', { class: 'btn primary', type: 'button', onclick: () => { start = next; drawPassage(); drawRows(); window.scrollTo({ top: 0, behavior: 'smooth' }); } }, 'Next sentences →') : h('a', { class: 'btn primary', href: `#/reading/${text.id}` }, 'Back to the text'),
      ),
    );
    resultBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
    try {
      const { result } = await api.saveResult({ kind: 'dictation', textId: text.id, level: text.level, score: g.score, total: g.total, correct: c.ok, accents: c.accent, spelling: c.spelling, wrong: c.wrong, missing: c.missing, extra: c.extra });
      rs.results.push(result);
      const { text: t } = await api.updateText(text.id, { dictationPos: next >= all.length ? 0 : next });
      text.dictationPos = t.dictationPos;
    } catch (err) {
      toast(`The score was not saved: ${err.message}`, 'error');
    }
  }

  cleanup = () => {
    playing += 1;
  };

  put(view, 
    h('div', { class: 'page-header' },
      h('a', { class: 'btn small', href: `#/reading/${text.id}` }, '← Back to the text'),
      h('h1', {}, 'Dictation: ', levelBadge(text.level), ' ', text.title),
      h('p', { class: 'sub' }, 'Listen to each sentence, type it, then check. The text stays hidden until you check.'),
    ),
    h('section', { class: 'panel dictation-setup' }, voiceBox, passageBox),
    h('div', { class: 'accent-bar', role: 'toolbar', 'aria-label': 'Insert accented letters' },
      ACCENTS.map((c) => h('button', { class: 'accent-key', type: 'button', tabindex: '-1', onmousedown: (e) => e.preventDefault(), onclick: () => insertChar(c) }, c)),
    ),
    rowsBox,
    h('div', { class: 'controls' }, checkBtn),
    resultBox,
  );
  drawVoices();
  drawPassage();
  drawRows();
}

export function opView(op) {
  const titles = { accent: 'Accent mistake', spelling: 'Spelling mistake', wrong: 'Wrong word', missing: 'Missing word', extra: 'Extra word' };
  if (op.type === 'ok') return h('span', { class: 'g ok' }, op.ref);
  if (op.type === 'missing') return h('span', { class: 'g missing', title: titles.missing }, op.ref);
  if (op.type === 'extra') return h('span', { class: 'g extra', title: titles.extra }, h('s', {}, op.typed));
  return h('span', { class: `g ${op.type}`, title: titles[op.type] }, h('s', {}, op.typed), ' ', h('b', {}, op.ref));
}

/** Reading routes: #/reading, #/reading/new, #/reading/<id>, #/reading/<id>/edit, #/reading/<id>/dictation */
export function readingRouteOf(parts) {
  if (parts[0] !== 'reading') return null;
  if (!parts[1]) return { name: 'reading', page: 'home' };
  if (parts[1] === 'new') return { name: 'reading', page: 'new' };
  if (parts[1] === 'video') return { name: 'reading', page: 'video', id: parts[2] };
  if (parts[2] === 'edit') return { name: 'reading', page: 'edit', id: parts[1] };
  if (parts[2] === 'dictation') return { name: 'reading', page: 'dictation', id: parts[1] };
  return { name: 'reading', page: 'read', id: parts[1] };
}
