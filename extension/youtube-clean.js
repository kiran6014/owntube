// Content script for YouTube's embedded player (the frame Owntube shows its
// YouTube videos in). It only hides boxes YouTube draws on top of the video:
// the title strip, the dimmed gradients, the control bar, the "More videos"
// panel that appears on pause, end-screen cards and the centre flash. It
// reads nothing from the page and sends nothing anywhere. Turn it off with the
// checkbox in the extension's toolbar popup (stored as `hideOverlay`).
(() => {
  const STYLE_ID = 'owntube-activity-hide-overlay';
  const CSS = `
    .ytp-chrome-top, .ytp-chrome-bottom, .ytp-gradient-top, .ytp-gradient-bottom,
    .ytp-pause-overlay, .ytp-pause-overlay-container, .ytp-endscreen-content, [class*="ytp-endscreen"],
    .ytp-ce-element, [class*="ytp-ce-"], .ytp-suggested-action, .ytp-cards-teaser, .ytp-cards-button,
    .ytp-title, .ytp-title-channel, .ytp-title-beacon, .ytp-show-cards-title, .ytp-player-content,
    .ytp-iv-video-content, .ytp-impression-link, .ytp-watermark, .ytp-videowall-still,
    .ytp-bezel, .ytp-bezel-text-wrapper, .ytp-large-play-button, .ytp-popup, .ytp-contextmenu,
    .ytp-share-button, .ytp-watch-later-button, .ytp-copylink-button, .ytp-pause-overlay-controls {
      display: none !important;
    }
    .html5-video-player { cursor: default !important; }
  `;

  function apply(on) {
    const existing = document.getElementById(STYLE_ID);
    if (on && !existing) {
      const el = document.createElement('style');
      el.id = STYLE_ID;
      el.textContent = CSS;
      (document.head || document.documentElement).append(el);
    } else if (!on && existing) {
      existing.remove();
    }
  }

  // YouTube builds its player after the page loads; keep the style in place if it
  // ever drops it (it is only ever removed by the popup switch).
  let wanted = true;
  new MutationObserver(() => {
    if (wanted && !document.getElementById(STYLE_ID)) apply(true);
  }).observe(document.documentElement, { childList: true, subtree: true });

  // On by default: only an explicit false turns it off.
  apply(true);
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
})();
