// Settings page panel (Admin): auto loops from YouTube captions. Shows the
// "Owntube loops" bookmark to drag to the bookmarks bar, the chapter words and
// caption languages, and what the last runs did (lib/autoloops-runner.js).
import { api } from './api.js';
import { h, toast } from './ui.js';
import { loopBookmarklet } from './loop-bookmarklet.js';
import { foldPanel } from './settings-page.js';

const STATUS = { done: '✅ loops saved', skipped: '⏭ skipped', failed: '⚠️ problem' };
const when = (iso) => (iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '');
const clock = (sec) => {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function captionLoopsPanel() {
  const body = h('div', {}, h('p', { class: 'muted' }, 'Loading…'));
  const panel = foldPanel(
    { id: 'caption-loops', icon: '⚡', title: 'Auto loops from YouTube captions', summary: 'Make loops for many videos at once with a bookmark' },
    h(
      'p',
      {},
      'For YouTube videos whose description lists chapters, Owntube takes the chapter whose title contains the words below (like “03:33 Listen and practice French with English Translation”) and saves one loop per caption line: from the line’s start to the next line’s start, so each loop holds one slide with the French and its English. Videos that already have loops are never changed.',
    ),
    body,
  );
  fill(body);
  return panel;
}

async function fill(body) {
  let o;
  try {
    o = await api.captionLoops();
  } catch (err) {
    body.replaceChildren(h('p', { class: 'hint' }, err.message));
    return;
  }
  const link = h('a', { class: 'bookmarklet', href: loopBookmarklet(), title: 'Drag me to your bookmarks bar', onclick: (e) => (e.preventDefault(), toast('Drag this button to your bookmarks bar, then click it on a YouTube video page.', 'info')) }, '🔁 Owntube loops');
  const match = h('input', { type: 'text', value: o.settings.chapterMatch.join(', '), 'aria-label': 'Chapter title words' });
  const langs = h('input', { type: 'text', value: o.settings.languages.join(', '), 'aria-label': 'Caption languages', style: 'max-width:10em' });
  const shift = h('input', { type: 'number', step: 0.1, min: -5, max: 5, value: o.settings.shiftSeconds, style: 'max-width:7em', 'aria-label': 'Shift in seconds' });
  const save = async (e) => {
    e.preventDefault();
    try {
      const { settings } = await api.saveCaptionLoopSettings({ chapterMatch: match.value.split(','), languages: langs.value.split(','), shiftSeconds: Number(shift.value) || 0 });
      match.value = settings.chapterMatch.join(', ');
      langs.value = settings.languages.join(', ');
      shift.value = settings.shiftSeconds;
      toast('Saved.');
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  const last = o.runs[0];
  body.replaceChildren(
    ...[
    h(
      'ol',
      {},
      h('li', {}, 'Drag this to your bookmarks bar (once, in Chrome or Edge on your computer): ', link),
      h('li', {}, 'Open any video on www.youtube.com and click the bookmark. A small Owntube window opens.'),
      h('li', {}, 'Try a ', h('b', {}, 'Dry run'), ' first: it shows the loops without saving. Then choose the videos you want (by playlist or one by one) and press Start, and leave both windows open. Each video takes about 10 seconds.'),
    ),
    h(
      'p',
      { class: 'muted' },
      'Why the bookmark: YouTube now gives captions only to its own player, so Owntube’s server can’t fetch them. The bookmark has the YouTube page in your browser read them (muted, video by video) and send only the caption text and description to Owntube. Nothing is downloaded. A copy of your library is saved in data/backups/auto-loops before each run, and a log is kept in data/logs/auto-loops.log.',
    ),
    h(
      'form',
      { class: 'import-form', onsubmit: save },
      h('label', { class: 'field' }, h('span', {}, 'Chapter title contains (comma between choices)'), match),
      h('label', { class: 'field' }, h('span', {}, 'Caption language(s)'), langs),
      h('label', { class: 'field' }, h('span', {}, 'Move every loop boundary by (seconds, + later, − earlier; 0 = as the captions say)'), shift),
      h('div', { class: 'controls' }, h('button', { class: 'btn', type: 'submit' }, 'Save')),
    ),
    h('p', {}, h('b', {}, `${o.waiting} YouTube video(s) waiting`), ' (no loops yet, not done or skipped before).', last ? ` Last run ${when(last.endedAt)}${last.dry ? ' (dry run)' : ''}: ${last.done} with loops, ${last.skipped} skipped, ${last.failed} with a problem.` : ' No run yet.'),
    o.report.length
      ? h(
          'details',
          {},
          h('summary', {}, `What each video got (${o.report.length})`),
          h(
            'ul',
            { class: 'auto-loops-report' },
            o.report.map((r) =>
              h(
                'li',
                {},
                h('span', {}, STATUS[r.status] || r.status),
                h('b', {}, r.title),
                h('span', { class: 'muted' }, r.status === 'done' ? `${r.loops} loops, ${clock(r.chapter?.start)}–${clock(r.chapter?.end)}${r.mode === 'english-track' ? ' (English captions)' : ''}${r.gaps?.length ? `; no loops for ${r.gaps.map((g) => `${clock(g.a)}–${clock(g.b)}`).join(', ')}` : ''}` : r.reason, ' · ', when(r.at)),
              ),
            ),
          ),
        )
      : null,
    h('p', {}, h('a', { href: '/api/admin/auto-loops/log', target: '_blank', rel: 'noopener' }, 'Open the log')),
    ].filter(Boolean),
  );
}
