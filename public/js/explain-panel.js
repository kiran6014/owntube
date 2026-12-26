// The 💡 Explain panel under the video (parent only): the saved explanation of
// the loop you hear, with edit and delete. When none is saved it asks the one you
// chose. Google AI Mode opens in a window that stays open for the next lines; the
// Chrome extension saves its answers here, and without the extension you paste
// them. Gemini and ReadyServer are asked by the server, and the answer comes back
// here. The last answer of each is kept, so you can compare them and keep the best.
import { api } from './api.js';
import { h, toast, confirmDialog } from './ui.js';
import { askExtension, explainLine, explanationView } from './explain.js';
import { ENGINES, byName } from './explain-prompt.js';

const LOOK_EVERY_MS = 2000;
const WAIT_MS = 200_000; // the extension gives up after 180 s

/** onChange() is called when the saved explanations were loaded again. */
export function explainPanel(video, { onChange = () => {} } = {}) {
  let texts = {};
  let online = false; // the extension is there to save the answer
  let trouble = null; // why the extension saved no answer
  let outdated = false; // it is there, but too old to save single lines
  let gemini = false; // the server has a Gemini key
  let engine = 'google'; // the one you chose
  let answering = ''; // who is being asked, and since when
  let since = 0;
  let pasteBy; // whose answer you paste: 'google', or nobody's when you correct a saved one
  let filling = false; // you started a run for this video: look for new texts
  let problem = ''; // why the server got no answer
  let loop = null; // { id, text: { fr, en } } the panel is about
  let mode = 'closed'; // closed, view, wait (for the window), asking (the server), failed, edit
  let hidden = false; // guessing: the explanation would give the answer
  let wasSecret = false;
  let timer = null;
  let asked = null; // when the last answer of Google was saved, before it was asked again
  const el = h('section', { class: 'explain-panel', hidden: true, 'aria-label': 'Explanation' });
  const btn = (label, onclick, cls = 'btn small', title) => h('button', { class: cls, type: 'button', title, onclick }, label);

  async function load() {
    const r = await api.explainOf(video.id);
    texts = r.texts;
    online = r.extension.online && r.extension.current;
    outdated = r.extension.online && !r.extension.current;
    gemini = r.gemini.on;
    engine = r.engine;
    trouble = r.trouble;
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
    if (next !== 'wait' && next !== 'asking') stopWaiting();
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
        mode === 'view' && saved && !hidden ? [btn('✎ Edit', () => paste()), btn('🗑 Delete', remove), btn('↻ Ask again', ask, 'btn small', 'The answers of the others stay, so you can compare them'), chooser(), all()] : null,
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close the explanation', title: 'Close', onclick: () => show('closed') }, '✕')));
    let body;
    if (mode === 'edit') body = editor(pasteBy ? '' : saved?.text || '');
    else if (hidden) body = h('p', { class: 'muted' }, 'Hidden while you guess. Press Explain to see it anyway.');
    else if (mode === 'asking') body = [
      h('p', { role: 'status' }, `⏳ Asking ${ENGINES[answering]}. This can take half a minute, or longer when it is busy. `, h('span', { class: 'explain-secs muted' }, seconds())),
      h('p', { class: 'muted small' }, 'You can go on meanwhile: the answer is saved on this line.'),
      h('span', { class: 'controls' }, btn('Ask in a Google window instead', askWindow))];
    else if (mode === 'failed') body = [h('p', { class: 'notice warn', role: 'status' }, problem), h('span', { class: 'controls' }, btn('Try again', () => (answering === 'google' ? askWindow() : askServer(answering)), 'btn small primary'), answering === 'google' ? btn('Paste one', () => paste('google')) : btn('Ask in a Google window', askWindow), chooser())];
    else if (mode === 'wait') body = [h('p', { role: 'status' }, '⏳ Asked in the Google window. If your line is waiting in its box, press Enter there. The answer is saved here by itself.'), btn('Paste it myself', () => paste('google'))];
    else if (saved) body = [versions(saved), saved.changed ? h('p', { class: 'notice warn' }, 'The French of this loop was changed after this was saved. Press “Ask again” for a new explanation.') : null, explanationView(saved.text)];
    else body = [h('p', { class: 'muted' }, 'No explanation is saved for this line yet. Press Explain to ask.'), h('span', { class: 'controls' }, chooser(), btn('Paste one', () => paste('google')), all())];
    el.replaceChildren(head, ...[body].flat().filter(Boolean));
  }

  const seconds = () => `${Math.round((Date.now() - since) / 1000)} s`;
  function paste(by) {
    pasteBy = by;
    show('edit');
  }

  /** Whom to ask from now on. */
  function chooser() {
    const box = h('select', { onchange: async () => {
      try {
        engine = (await api.explainEngine({ engine: box.value })).engine;
      } catch (err) {
        toast(err.message, 'error');
      }
      if (box.isConnected) draw();
    } }, Object.entries(ENGINES).map(([id, name]) => h('option', { value: id, selected: id === engine, disabled: id === 'gemini' && !gemini && engine !== id }, id === 'gemini' && !gemini ? `${name} (no key)` : name)));
    return h('label', { class: 'explain-with' }, 'Ask with ', box);
  }

  /** Who wrote it, and the answers of the others to the same line. */
  function versions(saved) {
    const about = loop;
    const pick = async (by, only) => {
      try {
        texts[about.id] = (await api.explainPick(video.id, about.id, by, only)).explanation;
        if (loop === about && mode === 'view') draw();
      } catch (err) {
        toast(err.message, 'error');
      }
    };
    const label = (v) => `${byName(v.by)}${v.secs ? ` · ${v.secs} s` : ''}`;
    const others = saved.others || [];
    if (!others.length) return h('p', { class: 'muted small explain-by' }, `From: ${label(saved)}`);
    const names = [...Object.keys(ENGINES), 'you'];
    return h('div', { class: 'explain-versions', role: 'group', 'aria-label': 'Compare the answers' },
      [saved, ...others].sort((a, b) => names.indexOf(a.by) - names.indexOf(b.by)).map((v) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(v.by === saved.by), onclick: () => v.by !== saved.by && pick(v.by) }, label(v))),
      btn('✓ Keep only this one', () => pick(saved.by, true)));
  }

  const all = () => (engine !== 'google'
    ? btn('Explain all loops', askAll, 'btn small', `Ask ${ENGINES[engine]} for every line of this video that has no explanation yet`)
    : h('a', { class: 'btn small', href: `#/explanations?video=${video.id}` }, 'Explain all loops…'));

  async function askAll(e) {
    const button = e.currentTarget;
    button.disabled = true;
    try {
      const { added, run } = await api.explainRun([video.id], engine);
      filling = true;
      toast(h('span', {}, `${added} line${added === 1 ? '' : 's'} added${run.via !== 'chrome' ? '. You can close this page meanwhile' : ' to the run of the Chrome extension'}. `, h('a', { href: '#/explanations' }, 'See how it goes')), 'info', 8000);
    } catch (err) {
      toast(err.message, 'info', 5000);
    }
    button.disabled = false;
  }

  /** For a pasted answer, or to correct a saved one. */
  function editor(text) {
    const about = loop; // the video may play on while you type
    const by = pasteBy;
    const box = h('textarea', { rows: by ? 5 : 10, 'aria-label': 'Explanation', placeholder: 'Copy Google’s answer and paste it here (Ctrl+V)…' });
    box.value = text;
    box.defaultValue = text;
    const save = btn('Save', async () => {
      save.disabled = true;
      try {
        await api.explainSave(video.id, about.id, box.value, by);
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
    return engine === 'google' ? askWindow() : askServer(engine);
  }

  async function askServer(who) {
    const about = loop;
    answering = who;
    const mine = (since = Date.now());
    stopWaiting();
    timer = setInterval(() => { 
      const shown = el.querySelector('.explain-secs');
      if (shown) shown.textContent = seconds();
    }, 1000);
    show('asking');
    let failed = '';
    try {
      await api.explainAsk(video.id, about.id, who);
      await load();
    } catch (err) {
      failed = err.message;
    }
    // Closed, or another line was asked in the meantime: the answer is saved all the same.
    if (mode !== 'asking' || loop !== about || since !== mine) return;
    problem = failed;
    show(failed ? 'failed' : 'view');
  }

  function askWindow() {
    const about = loop;
    if (!online) {
      explainLine(about.text);
      if (outdated) toast('Your Chrome extension is an older version. Install 1.6.0 (⚙ Settings) and it saves the answers for you.', 'warn', 9000);
      return paste('google');
    }
    const fromGoogle = () => [texts[about.id], ...(texts[about.id]?.others || [])].find((x) => x?.by === 'google')?.at || null;
    asked = fromGoogle();
    const oldTrouble = trouble?.at;
    askExtension(video.id, about.id);
    stopWaiting();
    const until = Date.now() + WAIT_MS;
    timer = setInterval(async () => {
      await load().catch(() => {});
      if (mode !== 'wait' || loop !== about) return;
      if (fromGoogle() !== asked) show('view');
      else if (trouble && trouble.at !== oldTrouble && trouble.loopId === about.id) {
        problem = trouble.error;
        answering = 'google';
        show('failed');
      }
      else if (Date.now() > until) {
        toast('The answer was not saved. Look at the Google window, or paste the answer here.', 'warn', 8000);
        paste('google');
      }
    }, LOOK_EVERY_MS);
    show('wait');
  }

  load().catch(() => {}); // the button works without it
  return {
    el,
    has: (id) => Boolean(texts[id]),
    /** The 💡 button: the saved text at once, else the one you chose is asked. */
    async press(id, text) {
      if (mode === 'view' && !hidden && loop?.id === id && texts[id]) return show('closed');
      if (mode === 'asking' && loop?.id === id) return; // on its way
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
      if (mode === 'closed' || mode === 'wait' || mode === 'asking' || (id === loop?.id && !guessAgain && !(hidden && !secret))) return;
      // An empty box goes away; what you typed or pasted stays.
      if (mode === 'edit') return typed() ? undefined : show('closed');
      if (mode === 'failed') mode = 'view';
      loop = { id, text };
      hidden = secret;
      draw();
      if (filling && !texts[id]) load().then(() => { if (mode === 'view' && loop.id === id) draw(); }).catch(() => {});
    },
    destroy: stopWaiting,
  };
}
