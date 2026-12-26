// Reads the answers on a Google AI Mode page, and puts the next question in its
// box. If Google changes its page, this is the only file to change.
//
// It does not depend on Google's class names: the answer is the smallest box on
// the page that holds the headings your tutor prompt asks for, without the prompt
// itself. Google repeats each question above its answer, so in a conversation with
// several lines the answer to `question` is the first one below that question.
//
// `next`: { before } for a question that you send in an open conversation; `before`
// is the answer to the same question that was there already, if any.
//
// Runs inside the Google page (chrome.scripting.executeScript), so it must not
// use anything from outside itself. Returns one of
//   { blocked }              Google shows a check or a limit instead of an answer
//   { waiting: true }        nothing to read yet
//   { text, whole, ready }   the text so far; whole: all headings are there;
//                            ready: Google says that the answer is complete
export function readGoogleAnswer(question, next = null) {
  const HEADINGS = [/full translation/i, /word[\s-]*by[\s-]*word/i, /how to use it/i];
  const PROMPT = 'Act as my French tutor';
  const SKIP = 'script, style, noscript, template, svg, img, button, textarea, input, [role="button"], [role="status"], [role="alert"], [role="menu"], [role="progressbar"], [aria-hidden="true"]';

  const body = document.body;
  if (!body) return { waiting: true };
  if (/^\/sorry\//.test(location.pathname) || document.querySelector('form#captcha-form')) return { blocked: 'Google showed its “unusual traffic” check.' };
  // Still the page of the line before?
  const flat = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const asked = new URLSearchParams(location.search).get('q');
  if (!next && asked !== null && flat(asked) !== flat(question)) return { waiting: true };

  // The question on the page: the last time it is there, just above its answer.
  const bare = (s) => String(s || '').replace(/\s+/g, '');
  const wanted = bare(question);
  let above = null;
  let around = [body];
  while (around.length) {
    const inside = [];
    for (const el of around) {
      const kids = [...el.children].filter((c) => !c.matches('script, style, textarea, [aria-hidden="true"]') && bare(c.textContent).includes(wanted));
      if (kids.length) inside.push(...kids);
      else if (el !== body && (!above || above.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) above = el;
    }
    around = inside;
  }
  if (!above && next) return { waiting: true }; // not sent yet

  const headings = (el) => HEADINGS.filter((x) => x.test(el.textContent)).length;
  let best = null;
  let most = 1; // one heading alone proves nothing
  for (const el of body.querySelectorAll('div, section, article, main')) {
    if (above && !(above.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
    const n = headings(el);
    if (n < most || (n === most && !best) || el.textContent.includes(PROMPT) || el.closest('[aria-hidden="true"]')) continue;
    if (n === most && !best.contains(el)) continue; // the answer to a later question
    best = el; // as complete, and deeper inside, so smaller
    most = n;
  }
  if (!best) {
    const words = flat(body.innerText);
    if (/unusual traffic|not a robot/i.test(words)) return { blocked: 'Google showed its “unusual traffic” check.' };
    return { waiting: true };
  }

  // The box as text with a little markup: **bold**, *italic*, "- " lists, "| a | b |" rows.
  const out = [];
  let line = '';
  const flush = (prefix = '') => {
    const t = flat(line).replace(/\*\*\s*\*\*/g, '');
    if (t) out.push(prefix + t);
    line = '';
  };
  const mark = (el, sign) => {
    const before = line;
    line = '';
    for (const c of el.childNodes) walk(c, 0);
    const inner = flat(line);
    const space = /\s$/.test(line) ? ' ' : '';
    line = `${before}${inner ? `${sign}${inner}${sign}` : ''}${space}`;
  };
  const walk = (node, depth) => {
    if (node.nodeType === 3) {
      line += node.data;
      return;
    }
    if (node.nodeType !== 1 || node.matches(SKIP)) return;
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') return;
    const tag = node.tagName;
    if (tag === 'BR') return flush();
    if ((tag === 'STRONG' || tag === 'B') && !node.querySelector('div, p, li')) return mark(node, '**');
    if ((tag === 'EM' || tag === 'I') && !node.querySelector('div, p, li')) return mark(node, '*');
    if (/^H[1-6]$/.test(tag)) {
      flush();
      line = node.innerText;
      return flush('### ');
    }
    if (tag === 'TR') {
      flush();
      out.push(`| ${[...node.cells].map((c) => flat(c.innerText).replace(/\|/g, '/')).join(' | ')} |`);
      return;
    }
    if (tag === 'LI') {
      flush();
      const at = out.length;
      for (const c of node.childNodes) walk(c, depth + 1);
      flush();
      if (out.length > at) out[at] = `${'  '.repeat(Math.max(0, depth - 1))}- ${out[at].replace(/^\s*- /, '')}`;
      return;
    }
    const inline = style.display.startsWith('inline');
    if (!inline && style.display !== 'contents') flush();
    for (const c of node.childNodes) walk(c, tag === 'UL' || tag === 'OL' ? Math.max(1, depth) : depth);
    if (!inline && style.display !== 'contents') flush();
  };
  walk(best, 0);
  flush();
  // The examples are the end of the explanation. After them come Google's closing
  // line ("Send over your next sentence…"), adverts and its small print.
  const first = out.findIndex((t) => HEADINGS[0].test(t));
  if (first > 0) out.splice(0, first);
  const extra = /^(sponsored|ads?|ai can make mistakes.*|ai responses may.*)$/i;
  let end = out.findIndex((t) => extra.test(t));
  const examples = out.findIndex((t) => HEADINGS[2].test(t));
  if (examples >= 0) {
    const from = out.findIndex((t, k) => k > examples && /^\s*- /.test(t));
    const after = from < 0 ? -1 : out.findIndex((t, k) => k > from && !/^\s*([-*|#]|\d)/.test(t));
    if (after > 0 && (end < 0 || after < end)) end = after;
  }
  if (end > 0) out.length = end;
  const said = [...body.querySelectorAll('[role="status"], [aria-live]')].some((el) => /response is ready/i.test(el.textContent));
  const text = out.join('\n');
  if (next?.before === text) return { waiting: true };
  // In an open conversation "ready" may still be about the answer before.
  return { text, whole: most === HEADINGS.length, ready: said && !next };
}

/** Puts a question in the box of an open conversation; sending it is up to you. False: there is no such box. */
export function putGoogleQuestion(question) {
  const box = [...document.querySelectorAll('textarea')].filter((el) => el.getClientRects().length && !el.disabled && !el.readOnly).pop();
  if (!box || !new URLSearchParams(location.search).has('q')) return false;
  box.focus();
  box.select(); // a line that was not sent makes room
  document.execCommand('insertText', false, question); // like typing, so Google's page notices
  return box.value.includes(question);
}
