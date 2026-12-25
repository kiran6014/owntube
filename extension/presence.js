// The "Still there?" window over a practice site (opened by background.js).
// It shows the question and its countdown and sends the answer back.
const { presence } = await chrome.storage.local.get('presence');
const ask = presence?.ask;
const box = document.getElementById('challenge');
const el = (tag, text, props = {}) => Object.assign(document.createElement(tag), { textContent: text }, props);

let sent = false;
function answer(here) {
  if (sent) return;
  sent = true;
  box.replaceChildren(el('p', here ? 'Thanks, carry on!' : 'Nobody answered.'));
  chrome.runtime.sendMessage({ type: 'presence', here }).finally(() => window.close());
}

if (!ask) window.close();
else {
  document.getElementById('name').textContent = ask.name;
  if (ask.type === 'button') {
    const b = el('button', 'I’m here', { type: 'button', onclick: () => answer(true) });
    box.append(b);
    b.focus();
  } else {
    const p = el('p', ask.type === 'type' ? 'Type this word: ' : 'Tap the word: ');
    p.append(el('b', ask.word, { className: 'word' }));
    box.append(p);
    if (ask.type === 'type') {
      const input = el('input', '', { type: 'text', autocomplete: 'off', spellcheck: false, oninput: () => input.value.trim().toLowerCase() === ask.word && answer(true) });
      input.setAttribute('aria-label', `Type ${ask.word}`);
      box.append(input);
      input.focus();
    } else {
      for (const w of ask.words) {
        const b = el('button', w, { type: 'button', className: 'plain', onclick: () => (w === ask.word ? answer(true) : (b.disabled = true)) });
        box.append(b, ' ');
      }
    }
  }
  const left = document.getElementById('left');
  const paint = () => {
    const s = Math.max(0, Math.ceil((ask.until - Date.now()) / 1000));
    left.textContent = `${s} s`;
    if (!s) answer(false);
  };
  paint();
  setInterval(paint, 250);
}
