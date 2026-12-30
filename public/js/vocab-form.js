// Adding a word to the vocabulary: the form, and the button that shows when you
// select text in an explanation. Works in any window or dialog (the explanation
// can be in a window of its own, or in a sheet of the phone app).
import { api } from './api.js';
import { h, prefs, toast } from './ui.js';
import { canSpeak, speak } from './speech.js';
import { splitArticle, suggest, withArticle, withArticleSound } from './vocab-core.js';

const ARTICLES = ['le', 'la', 'un', 'une', 'les', 'des'];
const MAX_SELECTED = 200;

/** 🔊 for a text: `text` is a string or a function. */
export function hearButton(text, doc = document) {
  if (!canSpeak()) return null;
  return h('button', { class: 'icon-btn vocab-hear', type: 'button', title: 'Hear it', 'aria-label': 'Hear it', onclick: () => {
    const t = typeof text === 'function' ? text() : text;
    if (t.trim()) speak(t).catch((err) => toast(err.message, 'error', 4500, doc));
  } }, '🔊');
}

/**
 * The form for a new word, or to change one (`word`). `start` fills it in:
 * { fr, en, say, noun, usage }. Resolves to the saved word, or null.
 */
export async function wordForm({ word = null, start = {}, doc = document, onData = () => {} } = {}) {
  let data = { categories: [], words: [] };
  try {
    data = await api.vocab();
  } catch (err) {
    toast(err.message, 'error', 4500, doc);
    return null;
  }
  const from = word || start;
  const usage = from.usage || null;
  const chosen = new Set(word ? word.categories.map((id) => data.categories.find((c) => c.id === id)?.name).filter(Boolean) : []);
  const names = data.categories.map((c) => c.name);
  let noun = word ? Boolean(splitArticle(word.fr).article) : start.noun ?? null; // null: not said yet

  const TEXT = { autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' };
  const input = (label, value, props = {}) => h('input', { type: 'text', value: value || '', 'aria-label': label, maxlength: 200, ...TEXT, ...props });
  const fr = input('French', from.fr, { lang: 'fr', placeholder: 'e.g. la voiture', oninput: () => { if (splitArticle(fr.value).article) noun = true; else if (noun) noun = null; drawArticles(); } });
  const en = input('English', from.en, { maxlength: 300, placeholder: 'e.g. car; two meanings: start / begin' });
  const say = input('Pronunciation', from.say, { placeholder: 'e.g. lah vwah-toor' });
  const area = (label, value, props) => h('textarea', { rows: 2, maxlength: 500, 'aria-label': label, ...TEXT, ...props }, value || '');
  const useFr = area('Sentence in French', usage?.fr, { lang: 'fr' });
  const useEn = area('Sentence in English', usage?.en, {});
  const field = (label, el, hint) => h('label', { class: 'field' }, h('span', {}, label), el, hint ? h('small', { class: 'hint' }, hint) : null);
  const error = h('p', { class: 'error', role: 'alert', hidden: true });
  const articles = h('div', { class: 'chips vocab-articles', role: 'group', 'aria-label': 'Article' });
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Categories' });
  const fail = (message) => { error.textContent = message; error.hidden = !message; };

  function drawArticles() {
    const now = splitArticle(fr.value).article;
    const chip = (label, on, onclick) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(on), onclick }, label);
    const pick = (article) => {
      fr.value = withArticle(fr.value, article);
      say.value = withArticleSound(say.value, now, article);
      noun = Boolean(article);
      fail('');
      drawArticles();
    };
    articles.replaceChildren(...ARTICLES.map((a) => chip(a, a === now, () => pick(a))), chip('Not a noun', noun === false, () => pick('')));
  }

  const newName = input('New category', '', { maxlength: 60, placeholder: 'New category', autocapitalize: 'sentences', onkeydown: (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    addName();
  } });
  function addName() {
    const name = newName.value.replace(/\s+/g, ' ').trim();
    newName.value = '';
    if (!name) return;
    const known = names.find((n) => n.toLocaleLowerCase() === name.toLocaleLowerCase());
    if (!known) names.push(name);
    chosen.add(known || name);
    drawChips();
  }
  function drawChips() {
    chips.replaceChildren(...[...names].sort((x, y) => x.localeCompare(y)).map((n) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(chosen.has(n)), onclick: () => {
      if (!chosen.delete(n)) chosen.add(n);
      drawChips();
    } }, n)));
    chips.hidden = !names.length;
  }
  drawArticles();
  drawChips();

  const save = h('button', { class: 'btn primary', type: 'submit' }, word ? 'Save' : 'Add word');
  // A dialog of its own: the shared one may be showing the explanation.
  const dialog = h('dialog', { class: `${document.getElementById('modal').className} vocab-dialog`, 'aria-label': word ? 'Change the word' : 'Add a word' });
  return new Promise((resolve) => {
    let saved = null;
    const form = h('form', { class: 'dialog-body', novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      if (save.disabled) return;
      if (newName.value.trim()) addName();
      if (!fr.value.trim()) return fail('Write the French word.');
      if (!splitArticle(fr.value).article && noun === null && !/\s/.test(fr.value.trim())) {
        articles.querySelector('button').focus();
        return fail('Is it a noun? Choose its article, or “Not a noun”.');
      }
      if (!en.value.trim()) {
        en.focus();
        return fail('Write what it means in English.');
      }
      fail('');
      save.disabled = true;
      const body = { fr: fr.value, en: en.value, say: say.value, usage: useFr.value.trim() ? { ...usage, fr: useFr.value, en: useEn.value } : null, categories: [...chosen] };
      try {
        const answer = await (word ? api.vocabChange(word.id, body) : api.vocabAdd(body));
        saved = answer.word;
        onData(answer);
        dialog.close();
      } catch (err) {
        save.disabled = false;
        fail(err.message);
      }
    } },
      h('header', { class: 'dialog-header' }, h('h2', {}, word ? 'Change the word' : 'Add a word')),
      h('div', { class: 'vocab-fr' }, field('French', fr), hearButton(() => fr.value, doc)),
      h('div', { class: 'field' }, h('span', {}, 'Article'), articles, h('small', { class: 'hint' }, 'Nouns are learnt with their article. Before a vowel choose un or une: l’ does not show the gender.')),
      field('English', en),
      field('Pronunciation', say, 'Not asked in tests. It shows after you answer, or with 👁.'),
      h('div', { class: 'field' }, h('span', {}, 'Categories'), chips, h('div', { class: 'vocab-new' }, newName, h('button', { class: 'btn small', type: 'button', onclick: addName }, '＋ Add'))),
      h('details', { class: 'vocab-usage', open: Boolean(usage) }, h('summary', {}, 'Sentence it is used in'), field('French', useFr), field('English', useEn)),
      error,
      h('footer', { class: 'dialog-footer' }, h('button', { class: 'btn', type: 'button', onclick: () => dialog.close() }, 'Cancel'), save));
    dialog.append(form);
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(saved);
    });
    doc.body.append(dialog);
    dialog.showModal();
    const first = !fr.value ? fr : !en.value ? en : null;
    if (first) first.focus();
    else save.focus({ preventScroll: true }); // no keyboard jumps up on a phone, and you see the word first
  });
}

/**
 * Lets you add words from an explanation: select text in `box`, and a button for
 * it shows at the bottom. about() tells what is shown there:
 * { text (the explanation), line: { fr, en }, videoId, loopId, at }.
 * Returns the bar with the button; put it after the explanation.
 */
export function wordPicker(box, about) {
  let selected = '';
  let context = null; // kept, because the video may play on to the next line
  const button = h('button', { class: 'btn primary vocab-pick', type: 'button' });
  const hint = h('span', { class: 'muted small' }, 'Select a word above to add it to your vocabulary.');
  const plain = h('button', { class: 'btn small', type: 'button', title: 'Add a word yourself; this line is saved with it' }, '＋ Word');
  const bar = h('div', { class: 'vocab-bar' }, button, hint, plain);
  const draw = () => {
    button.hidden = !selected;
    hint.hidden = plain.hidden = Boolean(selected);
    button.textContent = `＋ Add “${selected.length > 40 ? `${selected.slice(0, 38)}…` : selected}”`;
  };
  let clearing = null;
  function look() {
    clearTimeout(clearing);
    const doc = box.ownerDocument;
    const s = doc.getSelection();
    const inside = s && s.rangeCount && !s.isCollapsed && box.contains(s.getRangeAt(0).commonAncestorContainer);
    const text = inside ? s.toString().replace(/\s+/g, ' ').trim().slice(0, MAX_SELECTED) : '';
    if (text === selected) return;
    const show = () => {
      selected = text;
      draw();
    };
    // An iPhone drops the selection when you tap the button: it stays a moment longer.
    if (!text) return void (clearing = setTimeout(show, 400));
    context = about();
    show();
  }
  // The panel can move to another window, so the page is asked for each time.
  let watched = null;
  function watch() {
    const doc = box.ownerDocument;
    if (watched === doc) return;
    watched?.removeEventListener('selectionchange', changed);
    watched = doc;
    doc.addEventListener('selectionchange', changed);
  }
  function changed() {
    if (box.isConnected && box.ownerDocument === watched) return look();
    watched?.removeEventListener('selectionchange', changed);
    watched = null;
  }
  box.addEventListener('selectstart', watch);
  box.addEventListener('pointerdown', watch);

  async function add(start, at) {
    const doc = box.ownerDocument;
    clearTimeout(clearing);
    const usage = at.line.fr ? { fr: at.line.fr, en: at.line.en || '', videoId: at.videoId, loopId: at.loopId, at: at.at } : null;
    const word = await wordForm({ start: { ...start, usage }, doc });
    if (!word) return;
    doc.getSelection()?.removeAllRanges();
    selected = '';
    draw();
    hint.textContent = `✓ “${word.fr}” is in your vocabulary.`;
  }
  button.addEventListener('pointerdown', (e) => e.preventDefault()); // keeps the selection
  button.addEventListener('click', () => add(suggest(selected, context.text, context.line), context));
  plain.addEventListener('click', () => add({}, about()));
  draw();
  return bar;
}

/** What was chosen the last time in a list of the page. */
export const remembered = (key, value, ok) => (ok(prefs.get(key, value)) ? prefs.get(key, value) : value);
