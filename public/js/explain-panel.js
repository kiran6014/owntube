// The 💡 Explain panel under the video (parent only): the saved explanation of
// the loop you hear, with edit and delete. When none is saved it asks Google;
// the Chrome extension then saves the answer here by itself, and without the
// extension you can paste it.
import { api } from './api.js';
import { h, toast, confirmDialog } from './ui.js';
import { askAndSave, explainLine, explanationView } from './explain.js';

const LOOK_EVERY_MS = 2000;
const WAIT_MS = 150_000; // the extension gives up after 120 s

/** onChange() is called when the saved explanations were loaded again. */
export function explainPanel(video, { onChange = () => {} } = {}) {
  let texts = {};
  let online = false; // the extension is there to save the answer
  let loop = null; // { id, text: { fr, en } } the panel is about
  let mode = 'closed'; // closed, view, wait, edit
  let hidden = false; // guessing: the explanation would give the answer
  let wasSecret = false;
  let timer = null;
  let asked = null; // what was saved before Google was asked again
  const el = h('section', { class: 'explain-panel', hidden: true, 'aria-label': 'Explanation' });
  const btn = (label, onclick, cls = 'btn small', title) => h('button', { class: cls, type: 'button', title, onclick }, label);

  async function load() {
    const r = await api.explainOf(video.id);
    texts = r.texts;
    online = r.extension.online;
    onChange();
  }

  const typed = () => {
    const box = el.querySelector('textarea');
    return Boolean(box) && box.value !== box.defaultValue;
  };

  function stopWaiting() {
    clearInterval(timer);
    timer = null;
  }
  function show(next) {
    if (next !== 'wait') stopWaiting();
    mode = next;
    draw();
  }

  function draw() {
    el.hidden = mode === 'closed' || !loop;
    if (el.hidden) return el.replaceChildren();
    const saved = texts[loop.id];
    const head = h('header', {},
      h('h3', {}, '💡 Explanation'),
      h('span', { class: 'controls' },
        mode === 'view' && saved && !hidden ? [btn('✎ Edit', () => show('edit')), btn('🗑 Delete', remove), btn('↻ Ask again', ask, 'btn small', 'Ask Google again; the new answer replaces this one'), all()] : null,
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close the explanation', title: 'Close', onclick: () => show('closed') }, '✕')));
    let body;
    if (mode === 'edit') body = editor(saved?.text || '');
    else if (hidden) body = h('p', { class: 'muted' }, 'Hidden while you guess. Press Explain to see it anyway.');
    else if (mode === 'wait') body = [h('p', { role: 'status' }, '⏳ Google is answering in the other window. The answer is saved here by itself, usually within half a minute.'), btn('Paste it myself', () => show('edit'))];
    else if (saved) body = [saved.changed ? h('p', { class: 'notice warn' }, 'The French of this loop was changed after this was saved. Press “Ask again” for a new explanation.') : null, explanationView(saved.text)];
    else body = [h('p', { class: 'muted' }, 'No explanation is saved for this line yet. Press Explain to ask Google.'), h('span', { class: 'controls' }, btn('Paste one', () => show('edit')), all())];
    el.replaceChildren(head, ...[body].flat().filter(Boolean));
  }

  const all = () => h('a', { class: 'btn small', href: `#/explanations?video=${video.id}` }, 'Explain all loops…');

  /** For a pasted answer, or to correct a saved one. */
  function editor(text) {
    const about = loop; // the video may play on while you type
    const box = h('textarea', { rows: 10, 'aria-label': 'Explanation', placeholder: 'Copy Google’s answer and paste it here (Ctrl+V)…' });
    box.value = text;
    box.defaultValue = text;
    const save = btn('Save', async () => {
      save.disabled = true;
      try {
        await api.explainSave(video.id, about.id, box.value);
        await load();
        toast('Explanation saved.', 'info', 2000);
        show('view');
      } catch (err) {
        save.disabled = false;
        toast(err.message, 'error');
      }
    }, 'btn small primary');
    return h('div', { class: 'explain-edit' },
      h('p', { class: 'muted small' }, 'For: ', h('span', { lang: 'fr' }, about.text.fr)),
      box,
      h('div', { class: 'controls' }, save, btn('Cancel', () => show(texts[loop.id] ? 'view' : 'closed'))));
  }

  async function remove() {
    const about = loop;
    if (!(await confirmDialog({ title: 'Delete this explanation?', message: about.text.fr }))) return;
    try {
      await api.explainDelete(video.id, about.id);
      await load();
      show('closed');
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function ask() {
    const about = loop;
    if (!online) {
      explainLine(about.text);
      return show('edit');
    }
    if (!askAndSave(about.text, video.id, about.id)) return;
    asked = texts[about.id]?.at || null;
    stopWaiting();
    const until = Date.now() + WAIT_MS;
    timer = setInterval(async () => {
      await load().catch(() => {});
      if (mode !== 'wait' || loop !== about) return;
      if ((texts[about.id]?.at || null) !== asked) show('view');
      else if (Date.now() > until) {
        toast('The answer was not saved. Look at the Google window, or paste the answer here.', 'warn', 8000);
        show('edit');
      }
    }, LOOK_EVERY_MS);
    show('wait');
  }

  load().catch(() => {}); // the button works without it
  return {
    el,
    has: (id) => Boolean(texts[id]),
    /** The 💡 button: the saved text at once, else Google. */
    async press(id, text) {
      if (mode === 'view' && !hidden && loop?.id === id && texts[id]) return show('closed');
      stopWaiting();
      loop = { id, text };
      hidden = false;
      if (!texts[id]) await load().catch(() => {}); // saved overnight, or the extension was started just now
      if (texts[id]) show('view');
      else ask();
    },
    /** The video moved on to another loop: the open panel goes along. */
    follow(id, text, secret) {
      const guessAgain = secret && !wasSecret;
      wasSecret = secret;
      if (mode === 'closed' || mode === 'wait' || (id === loop?.id && !guessAgain && !(hidden && !secret))) return;
      // An empty box goes away; what you typed or pasted stays.
      if (mode === 'edit') return typed() ? undefined : show('closed');
      loop = { id, text };
      hidden = secret;
      draw();
    },
    destroy: stopWaiting,
  };
}
