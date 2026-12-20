// Content script for YouTube's embedded player (the frame Owntube shows its
// YouTube videos in). The hiding itself is youtube-clean.css (injected by
// Chrome through the manifest); this script only switches it on or off by
// setting data-owntube-hide="1" on <html>, according to the checkbox in the
// extension's toolbar popup (stored as `hideOverlay`, on unless false).
// It reads nothing from the video or the page's content and sends nothing
// anywhere. It also answers the popup's "Copy what the player contains"
// button with the shape of the player's HTML (tag names, class names and
// whether each box is shown), never any text.
(() => {
  const ATTR = 'data-owntube-hide';
  const root = document.documentElement;

  function apply(on) {
    if (on) root.setAttribute(ATTR, '1');
    else root.removeAttribute(ATTR);
  }
  let wanted = true; // on by default: only an explicit false turns it off
  apply(true);
  // If the page ever drops the attribute, put it back.
  new MutationObserver(() => {
    if (wanted && root.getAttribute(ATTR) !== '1') apply(true);
  }).observe(root, { attributes: true, attributeFilter: [ATTR] });

  try {
    chrome.storage.local.get(['hideOverlay', 'overlayFrames']).then((r) => {
      wanted = r.hideOverlay !== false;
      apply(wanted);
      // The popup shows these two numbers so you can see the script is running.
      chrome.storage.local.set({ overlayFrames: (Number(r.overlayFrames) || 0) + 1, overlayAt: Date.now() });
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.hideOverlay) {
        wanted = changes.hideOverlay.newValue !== false;
        apply(wanted);
      }
    });
  } catch {
    /* storage not available in this frame: stay on */
  }

  /** One line per element: indentation, tag.classes, whether it is shown, and its size. No text. */
  function describe(el, depth, lines) {
    if (lines.length > 250 || depth > 3) return;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const cls = String(el.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean).join('.');
    lines.push(`${'  '.repeat(depth)}${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${cls ? `.${cls}` : ''} [${cs.display === 'none' ? 'hidden' : 'shown'}] ${Math.round(r.width)}x${Math.round(r.height)}`);
    for (const child of el.children) describe(child, depth + 1, lines);
  }

  try {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (msg?.type !== 'owntube-inspect') return false;
      const player = document.querySelector('.html5-video-player') || document.getElementById('movie_player');
      if (!player) return false; // not the player's frame: stay silent so that frame can answer
      const lines = [`frame: ${location.origin}${location.pathname.replace(/\/embed\/[^/]+/, '/embed/…')}`, `hiding: ${root.getAttribute(ATTR) === '1' ? 'on' : 'off'}`];
      describe(player, 0, lines);
      sendResponse({ report: lines.join('\n') });
      return false;
    });
  } catch {
    /* no messaging in this frame */
  }
})();
