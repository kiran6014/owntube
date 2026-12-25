// "Explain" on a subtitle line: Google's AI Mode opens in a small window beside
// the video, asked with your tutor prompt and the line. No key and no server:
// it is an ordinary Google search page.
//
// Google cuts the tie between its page and the one that opened it
// (Cross-Origin-Opener-Policy), so Owntube can't type into that window, bring it
// to the front or even see that it is still open. From the second line on, the
// line is therefore copied, ready to paste into the same conversation.
import { h, toast } from './ui.js';

const PROMPT = `Act as my French tutor for a complete beginner. When I share a French sentence or subtitle, break it down using this exact format:
Full Translation: Natural English meaning.
Word-by-Word Breakdown: Separate each word with its phonetic pronunciation, English meaning, and a crisp, beginner-friendly explanation of its grammar or usage.
How to Use It: 2 short, practical examples showing how I can swap words to make my own sentences.
Keep explanations clear, concise, and easy to digest without overwhelming me with advanced grammar.`;

const linesOf = ({ fr, en }) => [`French: ${fr}`, en ? `English: ${en}` : ''].filter(Boolean).join('\n');

/** A new conversation: the prompt and the first line. */
export const explainUrl = (text) => `https://www.google.com/search?${new URLSearchParams({ udm: '50', q: `${PROMPT}\n\n${linesOf(text)}` })}`;
/** The next line for the same conversation. */
export const nextQuestion = (text) => `Explain this subtitle in the same format:\n${linesOf(text)}`;

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Not there on a plain http address (your home network).
    const box = h('textarea', { 'aria-hidden': 'true', style: 'position:fixed;opacity:0' });
    box.value = text;
    document.body.append(box);
    box.select();
    const done = document.execCommand('copy');
    box.remove();
    return done;
  }
}

let win = null;
let asked = false; // a conversation was started since this page was loaded

function openWindow(text) {
  const width = Math.min(480, screen.availWidth);
  const left = (screen.availLeft || 0) + screen.availWidth - width;
  win = window.open(explainUrl(text), 'owntube-explain', `popup,width=${width},height=${screen.availHeight},left=${left},top=${screen.availTop || 0}`);
  asked = Boolean(win);
  if (!win) toast('The browser blocked the Google window. Allow pop-ups for Owntube, then press Explain again.', 'warn', 7000);
}

/** Explains one line, { fr, en }. Call it from a click. */
export async function explainLine(text) {
  if (!asked) return openWindow(text);
  const copied = await copy(nextQuestion(text));
  if (win && !win.closed) win.focus(); // only while Google has not cut the tie
  toast(
    h('span', {},
      copied ? 'Line copied. In the Google window press Ctrl+V, then Enter (Alt+Tab brings it to the front). ' : 'The line could not be copied. ',
      h('button', { class: 'toast-btn', type: 'button', onclick: (e) => { e.currentTarget.closest('.toast').remove(); openWindow(text); } }, 'Closed it? Open a new one')),
    copied ? 'info' : 'warn',
    9000,
  );
}
