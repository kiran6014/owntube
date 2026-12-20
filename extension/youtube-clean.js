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
    .ytp-pause-overlay, .ytp-pause-overlay-container, .ytp-endscreen-content,
    .ytp-ce-element, .ytp-bezel, .ytp-bezel-text-wrapper, .ytp-show-cards-title,
    .ytp-iv-video-content, .ytp-popup, .ytp-contextmenu {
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

  // On by default: only an explicit false turns it off.
  apply(true);
  try {
    chrome.storage.local.get('hideOverlay').then((r) => apply(r.hideOverlay !== false));
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.hideOverlay) apply(changes.hideOverlay.newValue !== false);
    });
  } catch {
    /* storage not available in this frame: stay on */
  }
})();
