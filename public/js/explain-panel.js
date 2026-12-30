// The 💡 Explain panel under the video (parent only): the saved explanation of
// the loop you hear, with edit and delete. When none is saved it asks the one you
// chose. Google AI Mode opens in a window that stays open for the next lines; the
// Chrome extension saves its answers here, and without the extension you paste
// them. Gemini and ReadyServer are asked by the server, and the answer comes back
// here. The last answer of each is kept, so you can compare them and keep the best.
// Learn mode shows the explanation of every loop that plays; Test mode hides each
// one until you ask for it.
// ⧉ moves the panel to a window of its own (explain-window.js).
import { api } from './api.js';
import { h, toast } from './ui.js';
import { askExtension, explainLine, explanationView } from './explain.js';
import { DEFAULT_ENGINE, ENGINES, byName } from './explain-prompt.js';
import { wordPicker } from './vocab-form.js';
import { closeExplainWindow, dropExplainPanel, openExplainWindow, showExplainPanel, wantsExplainWindow } from './explain-window.js';

const LOOK_EVERY_MS = 2000;
const WAIT_MS = 200_000; // the extension gives up after 180 s

/** onChange() is called when the saved explanations were loaded again. */
export function explainPanel(video, { onChange = () => {}, test = false } = {}) {
  let texts = {};
  let online = false; // the extension is there to save the answer
  let trouble = null; // why the extension saved no answer
  let outdated = false; // it is there, but too old to save single lines
  let gemini = false; // the server has a Gemini key
  let engine = DEFAULT_ENGINE; // the one you chose
  let answering = ''; // who is being asked, and since when
  let since = 0;
  let askingId = null; // the loop the server is being asked about, also while you look at another
  let pasteBy; // whose answer you paste: 'google', or nobody's when you correct a saved one
  let filling = false; // you started a run for this video: look for new texts
  let problem = ''; // why the server got no answer
  let loop = null; // { id, text: { fr, en } } the panel is about
  let mode = 'closed'; // closed, view, wait (for the window), asking (the server), failed, edit, remove (sure?)
  let inWindow = false; // the panel is in its own window
  let hidden = false; // guessing, or Test mode: the explanation would give the answer
  let wasSecret = false;
  let timer = null;
  let asked = null; // when the last answer of Google was saved, before it was asked again
  const el = h('section', { class: 'explain-panel', hidden: true, 'aria-label': 'Explanation' });
  const home = h('div', {}); // its place under the video
  const here = () => el.ownerDocument.defaultView || window; // the window you click in
  const say = (message, kind, ms) => toast(message, kind, ms, here().document);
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
    mode = next === 'closed' && inWindow ? 'view' : next; // its window stays open
    draw();
  }

  function draw() {
    el.hidden = !inWindow && (mode === 'closed' || !loop);
    if (el.hidden) return el.replaceChildren();
    const move = inWindow ? btn('⇲ Back under the video', closeExplainWindow) : btn('⧉ Own window', openExplainWindow, 'btn small explain-own', 'Open the explanation in its own window, for example on a second screen');
    if (!loop) return el.replaceChildren(h('header', {}, h('h3', {}, '💡 Explanation'), move), h('p', { class: 'muted' }, 'Play a loop: its explanation shows here. Press 💡 Explain in Owntube to ask for one.'));
    const saved = texts[loop.id];
    const head = h('header', {},
      h('h3', {}, '💡 Explanation'),
      h('span', { class: 'controls' },
        mode === 'view' && saved && !hidden ? [test && btn('🙈 Hide', () => hide(true)), btn('✎ Edit', () => paste()), btn('🗑 Delete', () => show('remove')), btn('↻ Ask again', ask, 'btn small', 'The answers of the others stay, so you can compare them'), chooser(), all()] : null,
        move,
        !inWindow && h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close the explanation', title: 'Close', onclick: () => show('closed') }, '✕')));
    let body;
    const reads = mode === 'view' && saved && !hidden; // the line is part of what you can select
    if (mode === 'edit') body = editor(pasteBy ? '' : saved?.text || '');
    else if (mode === 'remove') body = [h('p', {}, 'Delete this explanation?'), h('span', { class: 'controls' }, btn('Delete', remove, 'btn small danger'), btn('Cancel', () => show('view')))];
    else if (hidden && saved) body = [h('p', { class: 'muted' }, wasSecret ? 'Hidden while you guess.' : 'Test mode: the explanation is hidden.'), btn('👁 Show explanation', () => hide(false), 'btn small primary')];
    else if (mode === 'asking') body = [
      h('p', { role: 'status' }, `⏳ Asking ${ENGINES[answering]}. This can take half a minute, or longer when it is busy. `, h('span', { class: 'explain-secs muted' }, seconds())),
      h('p', { class: 'muted small' }, 'You can go on meanwhile: the answer is saved on this line.'),
      h('span', { class: 'controls' }, btn('Ask in a Google window instead', askWindow))];
    else if (mode === 'failed') body = [h('p', { class: 'notice warn', role: 'status' }, problem), h('span', { class: 'controls' }, btn('Try again', () => (answering === 'google' ? askWindow() : askServer(answering)), 'btn small primary'), answering === 'google' ? btn('Paste one', () => paste('google')) : btn('Ask in a Google window', askWindow), chooser())];
    else if (mode === 'wait') body = [h('p', { role: 'status' }, '⏳ Asked in the Google window. If your line is waiting in its box, press Enter there. The answer is saved here by itself.'), btn('Paste it myself', () => paste('google'))];
    else if (saved) body = [versions(saved), saved.changed ? h('p', { class: 'notice warn' }, 'The French of this loop was changed after this was saved. Press “Ask again” for a new explanation.') : null, readable(saved)];
    else body = [h('p', { class: 'muted' }, 'No explanation is saved for this line yet. Press Explain to ask.'), h('span', { class: 'controls' }, chooser(), btn('Paste one', () => paste('google')), all())];
    // On another screen you don't see the line under the video.
    const line = inWindow && mode !== 'edit' && !hidden && !reads ? lineOf(loop.text) : null;
    el.replaceChildren(...[head, line, body].flat().filter(Boolean));
  }

  const lineOf = ({ fr, en }) => h('div', { class: 'line-text explain-line' }, h('p', { class: 'line-fr', lang: 'fr' }, fr), en ? h('p', { class: 'line-en' }, en) : null);
  /** The explanation, and the button that puts what you select into the vocabulary. */
  function readable(saved) {
    const { id, text } = loop;
    const box = h('div', {}, inWindow ? lineOf(text) : null, explanationView(saved.text));
    const bar = wordPicker(box, () => ({ text: saved.text, line: text, videoId: video.id, loopId: id, at: video.loops.find((l) => l.id === id)?.a || 0 }));
    return h('div', { class: 'explain-read' }, box, bar);
  }

  function hide(on) {
    hidden = on;
    draw();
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
        say(err.message, 'error');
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
        say(err.message, 'error');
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
      say(h('span', {}, `${added} line${added === 1 ? '' : 's'} added${run.via !== 'chrome' ? '. You can close this page meanwhile' : ' to the run of the Chrome extension'}. `, h('a', { href: '#/explanations' }, 'See how it goes')), 'info', 8000);
    } catch (err) {
      say(err.message, 'info', 5000);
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
        say('Explanation saved.', 'info', 2000);
        show('view');
      } catch (err) {
        save.disabled = false;
        say(err.message, 'error');
      }
    }, 'btn small primary');
    return h('div', { class: 'explain-edit' },
      h('p', { class: 'muted small' }, 'For: ', h('span', { lang: 'fr' }, about.text.fr)),
      box,
      h('div', { class: 'controls' }, save, btn('Cancel', () => show(texts[loop.id] ? 'view' : 'closed'))));
  }

  async function remove() {
    const about = loop;
    try {
      await api.explainDelete(video.id, about.id);
      await load();
      show('closed');
    } catch (err) {
      say(err.message, 'error');
    }
  }

  function ask() {
    return engine === 'google' ? askWindow() : askServer(engine);
  }

  function showAsking() {
    stopWaiting();
    timer = setInterval(() => {
      const shown = el.querySelector('.explain-secs');
      if (shown) shown.textContent = seconds();
    }, 1000);
    show('asking');
  }

  async function askServer(who) {
    const about = loop;
    answering = who;
    const mine = (since = Date.now());
    askingId = about.id;
    showAsking();
    let failed = '';
    try {
      await api.explainAsk(video.id, about.id, who);
      await load();
    } catch (err) {
      failed = err.message;
    }
    if (since !== mine) return; // another line was asked in the meantime: the answer is saved all the same
    askingId = null;
    if (mode !== 'asking') { // closed, or the video moved on to another loop
      if (failed) say(failed, 'warn', 7000);
      else if (mode === 'view' && loop.id === about.id) draw();
      return;
    }
    problem = failed;
    show(failed ? 'failed' : 'view');
  }

  function askWindow() {
    const about = loop;
    if (!online) {
      explainLine(about.text, here());
      if (outdated) say('Your Chrome extension is an older version. Install 1.6.0 (⚙ Settings) and it saves the answers for you.', 'warn', 9000);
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
        say('The answer was not saved. Look at the Google window, or paste the answer here.', 'warn', 8000);
        paste('google');
      }
    }, LOOK_EVERY_MS);
    show('wait');
  }

  load().catch(() => {}); // the button works without it
  const panel = {
    el,
    home,
    moved(now) {
      if (now === inWindow) return;
      inWindow = now;
      if (now && mode === 'closed') mode = 'view';
      if (typed()) return; // keep what you were writing; the buttons follow when it is saved
      draw();
    },
  };
  showExplainPanel(panel);
  return {
    el: home,
    has: (id) => Boolean(texts[id]),
    /** The 💡 button: the saved text at once, else the one you chose is asked. */
    async press(id, text) {
      if (mode === 'view' && !hidden && loop?.id === id && texts[id]) return !inWindow ? show('closed') : test ? hide(true) : openExplainWindow();
      // A click may open one window: Google's goes first.
      if (wantsExplainWindow() && (texts[id] || engine !== 'google' || online)) openExplainWindow();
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
      const same = id === loop?.id;
      if (mode === 'closed' || mode === 'wait' || mode === 'remove' || (same && (mode === 'asking' || (!guessAgain && !(hidden && !secret && !test))))) return;
      if (el.querySelector('.vocab-pick:not([hidden])')) return; // you are selecting a word: it goes along after that
      // An empty box goes away; what you typed or pasted stays.
      if (mode === 'edit') return typed() ? undefined : show('closed');
      loop = { id, text };
      hidden = secret || test;
      if (id === askingId) return showAsking();
      show('view');
      // Learn mode: it may have been saved since this page was opened.
      if ((filling || !test) && !texts[id]) load().then(() => { if (mode === 'view' && loop.id === id) draw(); }).catch(() => {});
    },
    /** Test mode on or off (off: Learn mode). */
    setTest(on) {
      test = on;
      hidden = on || wasSecret;
      if (!typed()) draw();
    },
    destroy() {
      stopWaiting();
      dropExplainPanel(panel);
    },
  };
}
