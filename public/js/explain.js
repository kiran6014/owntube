// "Explain" on a subtitle line: Google's AI Mode opens in a small window beside
// the video, asked with your tutor prompt and the line. No key and no server:
// it is an ordinary Google search page.
//
// Google cuts the tie between its page and the one that opened it
// (Cross-Origin-Opener-Policy), so Owntube can't type into that window, bring it
// to the front or even see that it is still open. From the second line on, the
// line is therefore copied, ready to paste into the same conversation.
//
// With the Chrome extension connected (extension/explain.js) that is not needed:
// it opens the window, brings it to the front, puts the next line in the box of
// the same conversation, and saves each answer on its loop.
import { h, toast } from './ui.js';
import { explainUrl, nextQuestion } from './explain-prompt.js';

export { explainUrl, nextQuestion };

async function copy(text, w) {
  try {
    await w.navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Not there on a plain http address (your home network).
    const box = h('textarea', { 'aria-hidden': 'true', style: 'position:fixed;opacity:0' });
    box.value = text;
    w.document.body.append(box);
    box.select();
    const done = w.document.execCommand('copy');
    box.remove();
    return done;
  }
}

let win = null;
let asked = false; // a conversation was started since this page was loaded

function openWindow(text, w) {
  const { screen } = w;
  const width = Math.min(480, screen.availWidth);
  const left = (screen.availLeft || 0) + screen.availWidth - width;
  win = w.open(explainUrl(text), 'owntube-explain', `popup,width=${width},height=${screen.availHeight},left=${left},top=${screen.availTop || 0}`);
  asked = Boolean(win);
  if (!win) toast('The browser blocked the Google window. Allow pop-ups for Owntube, then press Explain again.', 'warn', 7000, w.document);
}

/** Tells the extension which line to ask: it sees the address of this page, so the address says so for a moment. */
export function askExtension(videoId, loopId) {
  const address = location.href;
  const mark = `ask=${videoId}.${loopId}.${Date.now()}`;
  history.replaceState(history.state, '', `${address}${location.hash.includes('?') ? '&' : '?'}${mark}`);
  setTimeout(() => {
    if (location.href.endsWith(mark)) history.replaceState(history.state, '', address);
  }, 500);
}

/** Explains one line, { fr, en }. Call it from a click; `w` is the window that was clicked in. */
export async function explainLine(text, w = window) {
  if (!asked) return openWindow(text, w);
  const copied = await copy(nextQuestion(text), w);
  if (win && !win.closed) win.focus(); // only while Google has not cut the tie
  toast(
    h('span', {},
      copied ? 'Line copied. In the Google window press Ctrl+V, then Enter (Alt+Tab brings it to the front). ' : 'The line could not be copied. ',
      h('button', { class: 'toast-btn', type: 'button', onclick: (e) => { e.currentTarget.closest('.toast').remove(); openWindow(text, w); } }, 'Closed it? Open a new one')),
    copied ? 'info' : 'warn',
    9000,
    w.document,
  );
}

// ---------- a saved explanation as page elements ----------

/** **bold** and *italic* in a line; everything else is plain text. */
function inline(text) {
  return text.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/).filter(Boolean).map((part) => {
    if (/^\*\*[^*]+\*\*$/.test(part)) return h('strong', {}, part.slice(2, -2));
    if (/^\*[^*]+\*$/.test(part)) return h('em', {}, part.slice(1, -1));
    return part;
  });
}

/** Lines, "- " (or "* ") lists, "### " headings and "| a | b |" tables. */
export function explanationView(text) {
  const box = h('div', { class: 'explanation' });
  let list = null;
  let table = null;
  for (const line of String(text).split('\n')) {
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) continue; // a dividing line
    const item = /^(\s*)[-•*]\s+(.*)$/.exec(line);
    const row = /^\|(.*)\|$/.exec(line.trim());
    if (!item) list = null;
    if (!row) table = null;
    if (item) {
      if (!list) box.append((list = h('ul', {})));
      const li = h('li', {}, inline(item[2]));
      const above = item[1].length > 1 && list.lastElementChild; // a point under the one before
      if (!above) list.append(li);
      else {
        if (above.lastElementChild?.tagName !== 'UL') above.append(h('ul', {}));
        above.lastElementChild.append(li);
      }
    } else if (row) {
      if (/^[\s|:-]+$/.test(row[1])) continue;
      if (!table) box.append(h('div', { class: 'explanation-table' }, (table = h('table', {}))));
      table.append(h('tr', {}, row[1].split('|').map((c) => h('td', {}, inline(c.trim())))));
    } else if (line.trim()) {
      const head = /^#{1,6} (.*)$/.exec(line.trim());
      box.append(head ? h('h4', {}, inline(head[1])) : h('p', {}, inline(line.trim())));
    }
  }
  return box;
}
