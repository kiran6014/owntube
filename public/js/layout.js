// Layout modes: Auto, Desktop, iPad (tablet) and Mobile.
// The page's CSS reads <html data-layout="desktop|tablet|mobile">. Auto picks one
// from the screen size and whether it's a touch screen; the other modes force it.
// The choice is remembered in this browser.
import { h, prefs } from './ui.js';

export const LAYOUTS = [
  ['auto', 'Auto'],
  ['desktop', 'Desktop'],
  ['tablet', 'iPad'],
  ['mobile', 'Mobile'],
];

const listeners = new Set();
const viewportMeta = document.querySelector('meta[name="viewport"]');
const defaultViewport = viewportMeta?.getAttribute('content') || 'width=device-width, initial-scale=1';
const coarse = window.matchMedia('(pointer: coarse)');

export function layoutChoice() {
  const v = prefs.get('layout', 'auto');
  return LAYOUTS.some(([k]) => k === v) ? v : 'auto';
}

function autoLayout() {
  const w = Math.min(window.innerWidth, screen.width || window.innerWidth);
  if (w < 700) return 'mobile';
  if (w < 1000 || (coarse.matches && w < 1400)) return 'tablet';
  return 'desktop';
}

export function applyLayout() {
  const choice = layoutChoice();
  const root = document.documentElement;
  const screenW = screen.width || window.innerWidth;

  // "Desktop" or "iPad" on a small screen: ask the browser for a wider page,
  // like a browser's own "Request desktop site".
  let viewport = defaultViewport;
  if (choice === 'desktop' && screenW < 1100) viewport = 'width=1280';
  if (choice === 'tablet' && screenW < 700) viewport = 'width=900';
  if (viewportMeta && viewportMeta.getAttribute('content') !== viewport) viewportMeta.setAttribute('content', viewport);

  const layout = choice === 'auto' ? autoLayout() : choice;
  // "Mobile" or "iPad" on a big screen: show the page at that device's width.
  let frame = '';
  if (choice === 'mobile' && window.innerWidth > 560) frame = 'mobile';
  if (choice === 'tablet' && window.innerWidth > 1100) frame = 'tablet';

  root.dataset.layout = layout;
  root.dataset.layoutChoice = choice;
  if (frame) root.dataset.frame = frame;
  else delete root.dataset.frame;
  for (const fn of listeners) fn(choice, layout);
}

export function setLayout(choice) {
  prefs.set('layout', choice);
  applyLayout();
}

export function onLayoutChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** The Auto / Desktop / iPad / Mobile switch. */
export function layoutSwitch() {
  const buttons = LAYOUTS.map(([key, label]) =>
    h('button', { class: 'chip', type: 'button', dataset: { layout: key }, 'aria-pressed': String(layoutChoice() === key), onclick: () => setLayout(key) }, label),
  );
  const current = h('span', { class: 'muted layout-now' });
  const update = () => {
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.layout === layoutChoice()));
    const shown = LAYOUTS.find(([k]) => k === document.documentElement.dataset.layout)?.[1];
    current.textContent = layoutChoice() === 'auto' ? `(showing ${shown})` : '';
  };
  update();
  const el = h('div', { class: 'layout-switch', role: 'group', 'aria-label': 'Page layout' }, h('span', { class: 'muted' }, 'Layout'), h('div', { class: 'chips' }, buttons), current);
  // Stop listening once the switch is removed from the page.
  const off = onLayoutChange(() => (el.isConnected ? update() : off()));
  return el;
}

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(applyLayout, 150);
});
coarse.addEventListener?.('change', applyLayout);
applyLayout();
