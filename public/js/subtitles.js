// The 💬 Subtitles page (parent): pick videos whose loops you checked (✓), and
// Owntube reads each loop's French and English off the picture and saves them by
// itself. A video that was read is marked 💬 and can be tested and read.
import { api } from './api.js';
import { h, toast, openModal, formatTime } from './ui.js';
import { state, refresh } from './state.js';
import { startCapture, canReadScreen, readAt } from './ocr.js';
import { createPlayer } from './player.js';
import { playSegment } from './segments.js';

/** Loops a read video still lacks a line for. */
const missingOf = (v) => (v.textVerified ? (v.loops || []).filter((l) => !l.fr || !l.en) : []);

const candidate = (v) => (v.source === 'youtube' || v.source === 'upload') && v.loopsVerified && (v.loops || []).length;
const put = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));

export function renderSubtitles(view) {
  const videos = state.videos.filter((v) => candidate(v) || v.textVerified || (v.testEligible && v.loops?.length));
  const chosen = new Set(videos.filter((v) => !v.textVerified && candidate(v)).map((v) => v.id));
  const startBtn = h('button', { class: 'btn primary', type: 'button', onclick: () => start() });
  const count = () => {
    startBtn.textContent = `📷 Read ${chosen.size} video${chosen.size === 1 ? '' : 's'}`;
    startBtn.disabled = !chosen.size || !canReadScreen();
  };

  async function mark(v, on) {
    try {
      await api.setTextVerified(v.id, on);
      await refresh();
      renderSubtitles(view);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  const row = (v) => {
    const saved = (v.loops || []).filter((l) => l.fr).length;
    const missing = missingOf(v).length;
    return h('li', { class: 'subs-row', dataset: { id: v.id } },
      h('label', {},
        h('input', { type: 'checkbox', checked: chosen.has(v.id), disabled: !candidate(v), onchange: (e) => { if (e.target.checked) chosen.add(v.id); else chosen.delete(v.id); count(); } }),
        h('span', { class: 'subs-title' }, v.title)),
      h('span', { class: 'muted small' }, v.textVerified ? `💬 subtitles read ${new Date(v.textVerified).toLocaleDateString()} · ${saved} of ${v.loops.length} loops have text` : `${v.loops.length} loops · ${candidate(v) ? 'not read yet' : 'check the loops (✓) to read them, or type the texts'}`),
      h('span', { class: 'controls' },
        missing ? h('button', { class: 'btn small', type: 'button', title: 'Add the lines that could not be read', onclick: () => editTexts(v, () => renderSubtitles(view), missingOf(v)) }, `✎ ${missing} missing`) : null,
        saved || v.testEligible ? h('button', { class: 'btn small', type: 'button', onclick: () => editTexts(v, () => renderSubtitles(view)) }, '✎ Texts') : null,
        v.textVerified ? h('button', { class: 'btn small', type: 'button', title: 'Leave this video out of Test and Reading', onclick: () => mark(v, false) }, 'Remove 💬') : saved ? h('button', { class: 'btn small', type: 'button', title: 'The saved texts are right: use them', onclick: () => mark(v, true) }, 'Mark 💬') : null),
    );
  };

  async function start() {
    const todo = videos.filter((v) => chosen.has(v.id));
    let capture;
    try {
      capture = await startCapture();
    } catch {
      toast('The tab was not shared, so nothing could be read.', 'warn');
      return;
    }
    let stopped = false;
    const gaps = []; // lines that could not be read, filled in at the end
    const gapsBox = h('div', { class: 'ocr-gaps' });
    const stage = h('div', { class: 'test-player' });
    const box = h('div', { class: 'ocr-frame' }, stage);
    const status = h('p', { role: 'status' }, 'Getting ready…');
    const log = h('ul', { class: 'ocr-log' });
    const stopBtn = h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Stop');
    const screen = h('div', { class: 'ocr-screen', role: 'dialog', 'aria-label': 'Reading subtitles' },
      h('h2', {}, '📷 Reading subtitles'), status, h('p', { class: 'muted small' }, 'Keep this tab in front. It saves by itself; you can leave it running.'), h('div', { class: 'controls' }, stopBtn), box, log, gapsBox);
    document.body.append(screen);
    function close() {
      stopped = true;
      capture.close();
      window.removeEventListener('hashchange', close);
      screen.remove();
      refresh().then(() => location.hash === '#/subtitles' && renderSubtitles(view)).catch((err) => toast(err.message, 'error'));
    }
    window.addEventListener('hashchange', close);

    for (const [n, video] of todo.entries()) {
      if (stopped) return;
      try {
        const rows = await capture.readVideo(video, {
          box,
          stage,
          stopped: () => stopped,
          onProgress: (i, of) => (status.textContent = `Video ${n + 1} of ${todo.length}, loop ${i} of ${of}: ${video.title}`),
        });
        if (stopped) return;
        const good = rows.filter((r) => r.fr);
        // Mostly unreadable: probably no subtitles on the picture. Leave the video as it was.
        if (good.length * 2 < rows.length) {
          log.append(h('li', {}, `⚠ ${video.title}: only ${good.length} of ${rows.length} loops could be read, so nothing was changed.`));
          continue;
        }
        for (const r of rows) {
          // Read before and unsure now: keep the earlier text. Never read: no text, so it is not asked.
          if (!r.fr && video.textVerified) continue;
          await api.updateLoop(video.id, r.loop.id, { fr: r.fr, en: r.fr ? r.en : '' });
        }
        await api.setTextVerified(video.id, true);
        const unsure = rows.length - good.length;
        log.append(h('li', {}, `✓ ${video.title}: ${good.length} of ${rows.length} loops saved${unsure ? `; ${unsure} unreadable` : ''}.`));
        for (const r of rows) {
          const fr = r.fr || (video.textVerified && r.loop.fr) || '';
          const en = r.en || (video.textVerified && r.loop.en) || '';
          if (!fr || !en) gaps.push({ video, ...r, fr, en });
        }
      } catch (err) {
        if (stopped) return;
        log.append(h('li', {}, `⚠ ${video.title}: ${err.message}`));
        if (!capture.alive()) break;
      }
    }
    if (stopped) return;
    capture.close();
    box.hidden = true;
    screen.querySelector('.ocr-mark')?.remove();
    status.textContent = 'Finished.';
    stopBtn.textContent = 'Done';
    if (gaps.length) fillGaps(gaps, gapsBox, stopBtn, close);
  }

  put(view,
    h('div', { class: 'page-header' }, h('h1', {}, '💬 Subtitles'), h('p', { class: 'sub' }, 'Reads the French (top of the picture) and the English (bottom) of each loop and saves them. Then the video can be tested and read.')),
    !canReadScreen() ? h('p', { class: 'warn-box' }, 'Reading the picture needs Chrome or Edge on a computer.') : null,
    videos.length
      ? h('section', { class: 'panel' },
          h('p', { class: 'muted small' }, 'Videos with loops marked as verified (✓) or test eligible (🎓) are listed. Press the button, share this tab once, and leave it in front until it finishes.'),
          h('ul', { class: 'subs-list' }, videos.map(row)),
          h('div', { class: 'controls' }, startBtn))
      : h('div', { class: 'empty' }, h('h2', {}, 'No verified videos yet'), h('p', {}, 'Open a video, check its loops and press ✓. It then appears here.')),
  );
  count();
}

/** The lines that could not be read, each with its pictures, to type in. */
function fillGaps(gaps, box, doneBtn, close) {
  const rows = gaps.map((g) => {
    const area = (lang, name, value) => {
      const el = h('textarea', { rows: 2, lang, 'aria-label': `${name} at ${formatTime(g.loop.a)}`, placeholder: `${name}…` });
      el.value = value;
      return el;
    };
    return { ...g, frBox: area('fr', 'French', g.fr), enBox: area('en', 'English', g.en) };
  });
  const save = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
    save.disabled = true;
    try {
      for (const r of rows) {
        const fr = r.frBox.value.trim();
        const en = r.enBox.value.trim();
        if (fr === r.fr && en === r.en) continue;
        await api.updateLoop(r.video.id, r.loop.id, { fr, en });
      }
      toast('Lines saved.');
      close();
    } catch (err) {
      save.disabled = false;
      toast(err.message, 'error');
    }
  } }, 'Save and close');
  doneBtn.textContent = 'Close without saving';
  box.append(
    h('h3', {}, `Missing lines (${rows.length})`),
    h('p', { class: 'muted small' }, 'Type what each picture shows. Leave a box empty if the slide has no such line.'),
    h('ol', {}, rows.map((r) => h('li', {},
      h('span', { class: 'muted small' }, `${r.video.title} · ${formatTime(r.loop.a)}`),
      h('img', { src: r.top, alt: 'Top of the picture' }), r.frBox,
      h('img', { src: r.bottom, alt: 'Bottom of the picture' }), r.enBox))),
    h('div', { class: 'controls' }, save),
  );
  rows[0].frBox.closest('li').scrollIntoView({ block: 'nearest' });
}

/**
 * Type or correct the French and English of each loop of a video, or of just
 * `loops`. The slide of the loop you are typing is shown at the top: the loop
 * plays once, then the picture stays on the slide. ▶ plays it again.
 */
function editTexts(video, onDone, loops = video.loops || []) {
  let player = null;
  let ready = false;
  let pending = null;
  let stop = null;
  let shown = [];
  const stage = h('div', { class: 'test-player' });
  const frame = h('div', { class: 'test-frame' }, stage);
  const run = () => {
    stop?.();
    const loop = pending;
    // The end of a loop can already show the next slide: go back to this one's.
    stop = playSegment(player, loop, 1, () => player.seek(readAt(loop)));
  };
  const show = (loop) => {
    pending = loop;
    for (const r of shown) r.li.classList.toggle('current', r.loop === loop);
    if (!player) player = createPlayer(stage, video, { startAt: loop.a, ownControls: true, subtitles: false, onReady: () => { ready = true; run(); }, onError: (m) => toast(m, 'error') });
    else if (ready) run();
  };
  return openModal((close) => {
    const rows = loops.map((loop) => {
      const fr = h('textarea', { rows: 2, lang: 'fr', 'aria-label': `French at ${formatTime(loop.a)}` });
      const en = h('textarea', { rows: 2, lang: 'en', 'aria-label': `English at ${formatTime(loop.a)}` });
      fr.value = loop.fr || '';
      en.value = loop.en || '';
      const li = h('li', {}, h('button', { class: 'btn small', type: 'button', 'aria-label': `Show ${formatTime(loop.a)}`, onclick: () => show(loop) }, '▶'), ' ', h('span', { class: 'muted' }, `${formatTime(loop.a)}–${formatTime(loop.b)}`), fr, en);
      // Typing in a line shows its slide (also when the dialog opens, on the first line).
      li.addEventListener('focusin', (e) => e.target.matches('textarea') && pending !== loop && show(loop));
      return { loop, fr, en, li };
    });
    shown = rows;
    const save = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
      save.disabled = true;
      try {
        for (const r of rows) {
          const fr = r.fr.value.trim();
          const en = r.en.value.trim();
          if (fr === (r.loop.fr || '') && en === (r.loop.en || '')) continue;
          await api.updateLoop(video.id, r.loop.id, { fr, en });
        }
        await refresh();
        close();
        onDone();
      } catch (err) {
        save.disabled = false;
        toast(err.message, 'error');
      }
    } }, 'Save');
    return h('div', { class: 'dialog-body test-texts' },
      h('header', { class: 'dialog-header' }, h('h2', {}, 'Subtitle texts')),
      h('p', { class: 'muted small' }, 'These are the answers in Test and the lines in Reading. A loop without French is left out.'),
      frame,
      h('ol', {}, rows.map((r) => r.li)),
      h('footer', { class: 'dialog-footer' }, h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Cancel'), save),
    );
  }).finally(() => {
    stop?.();
    player?.destroy();
  });
}
