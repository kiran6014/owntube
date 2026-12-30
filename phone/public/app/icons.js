// Line icons (24 × 24), drawn like the ones in Sprout Chores.
const PATHS = {
  play: '<rect x="3" y="5" width="18" height="14" rx="4"/><path d="M10.5 9.3v5.4l4.4-2.7z" fill="currentColor"/>',
  test: '<path d="M9 4h6M10 4v5.5L5 18a2 2 0 0 0 1.8 3h10.4A2 2 0 0 0 19 18l-5-8.5V4"/><path d="M8 15h8"/>',
  words: '<path d="M4 18l4.5-12L13 18M5.6 14h5.8"/><circle cx="17.5" cy="15" r="3"/><path d="M20.5 11.5V18"/>',
  dash: '<path d="M5 20v-6M12 20V5M19 20v-9"/>',
  home: '<path d="M4 11l8-7 8 7"/><path d="M6 9.5V20h12V9.5M10 20v-5.5h4V20"/>',
  sliders: '<path d="M4 8h9M19 8h1M4 16h1M11 16h9"/><circle cx="16" cy="8" r="2.6"/><circle cx="8" cy="16" r="2.6"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  more: '<circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c.8-3.6 3.5-5.4 7-5.4s6.2 1.8 7 5.4"/>',
  prev: '<path d="M18 6v12l-9-6z" fill="currentColor"/><path d="M6 6v12"/>',
  next: '<path d="M6 6v12l9-6z" fill="currentColor"/><path d="M18 6v12"/>',
  start: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
  pause: '<path d="M8.5 6v12M15.5 6v12" stroke-width="4"/>',
  moon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>',
  note: '<path d="M6 3.5h12a1.5 1.5 0 0 1 1.5 1.5v9.5l-6 6H6A1.5 1.5 0 0 1 4.5 19V5A1.5 1.5 0 0 1 6 3.5z"/><path d="M19.5 14.5h-6v6M8.5 8.5h7M8.5 12h4"/>',
  list: '<path d="M4 7h10M4 12h10M4 17h6"/><path d="M17 12.5v6l4-3z" fill="currentColor"/>',
};

export function icon(name, size = 26) {
  const el = document.createElement('span');
  el.className = 'ico';
  // Only the fixed drawings above, never text from the library.
  el.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;
  return el;
}
