// The "Owntube loops" bookmark. Clicked on a YouTube video page, it opens the
// Owntube loop helper (loop-helper.html) in a small window and then, for each
// video the helper asks for, loads that video in the YouTube page's own player
// (muted), turns on its captions and reads them, and sends the description and
// caption lines back to the helper. Only caption text and the description
// leave YouTube; the video and its sound are not downloaded.
//
// Why in your browser: YouTube now gives captions only to its own player (with
// a token the player makes), so Owntube's server can't fetch them itself.
//
// The function below is turned into the bookmark's text with toString(), so it
// must not use anything from outside itself.

/* eslint-disable no-alert */
function owntubeLoopHelper(OWNTUBE) {
  const HELPER = `${OWNTUBE}/loop-helper.html`;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  if (!/(^|\.)youtube\.com$/.test(location.hostname)) {
    alert('Open a YouTube video page (youtube.com/watch?v=…) first, then click the “Owntube loops” bookmark there.');
    return;
  }
  const player = () => document.getElementById('movie_player');
  if (!player() || typeof player().getPlayerResponse !== 'function') {
    alert('Open any YouTube video page (youtube.com/watch?v=…) first, then click the bookmark again.');
    return;
  }
  // Clicked again: reuse the helper window and the listener.
  if (window.__owntubeLoops && window.__owntubeLoops.win && !window.__owntubeLoops.win.closed) {
    window.__owntubeLoops.win.focus();
    return;
  }
  const win = window.open(HELPER, 'owntube-loop-helper', 'width=560,height=720');
  if (!win) {
    alert('The browser blocked the Owntube window. Allow pop-ups for youtube.com and click the bookmark again.');
    return;
  }

  // A small note on the YouTube page, so you can see it is working.
  const box = document.createElement('div');
  box.setAttribute('style', 'position:fixed;z-index:2147483647;right:16px;bottom:16px;max-width:360px;padding:10px 14px;border-radius:10px;background:#1b1f2a;color:#fff;font:14px/1.4 system-ui,sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.4)');
  box.textContent = 'Owntube loop helper: connecting…';
  document.body.append(box);
  const say = (t) => {
    box.textContent = `Owntube loop helper: ${t}`;
  };

  const pickTrack = (tracks, langs) => {
    const of = (t, l) => t.languageCode === l || t.languageCode.startsWith(`${l}-`);
    for (const l of langs) {
      const own = tracks.find((t) => of(t, l) && t.kind !== 'asr');
      if (own) return own;
      const auto = tracks.find((t) => of(t, l));
      if (auto) return auto;
    }
    return null;
  };

  // Caption addresses the player has asked for in this tab. It keeps captions it
  // already loaded and doesn't ask again (a dry run, or you watched the video).
  const known = [];
  const remember = () => {
    for (const e of performance.getEntriesByType('resource')) if (e.name.includes('/api/timedtext') && !known.includes(e.name)) known.push(e.name);
  };

  async function grab(youtubeId, langs) {
    const p = player();
    if (performance.setResourceTimingBufferSize) performance.setResourceTimingBufferSize(5000);
    remember();
    performance.clearResourceTimings();
    p.mute();
    p.loadVideoById(youtubeId);
    let pr = null;
    for (let i = 0; i < 80; i++) {
      await sleep(250);
      pr = p.getPlayerResponse();
      if (pr && pr.videoDetails && pr.videoDetails.videoId === youtubeId) break;
      pr = null;
    }
    if (!pr) return { error: 'YouTube did not load this video in time.' };
    const st = pr.playabilityStatus || {};
    const info = { description: pr.videoDetails.shortDescription || '', duration: Number(pr.videoDetails.lengthSeconds) || null, title: pr.videoDetails.title || '' };
    if (st.status && st.status !== 'OK') return { ...info, error: `YouTube: ${st.reason || st.status}` };
    const tracks = (pr.captions && pr.captions.playerCaptionsTracklistRenderer && pr.captions.playerCaptionsTracklistRenderer.captionTracks) || [];
    const track = pickTrack(tracks, langs);
    if (!track) return { ...info, error: `This video has no ${langs.join('/')} captions on YouTube.` };
    p.loadModule('captions');
    const want = track.kind ? { languageCode: track.languageCode, kind: track.kind } : { languageCode: track.languageCode };
    const isIt = (n) => n.includes('/api/timedtext') && n.includes(`v=${youtubeId}`) && n.includes(`lang=${track.languageCode}`);
    const seen = () => performance.getEntriesByType('resource').map((e) => e.name).find(isIt);
    const advert = () => p.classList.contains('ad-showing');
    // Captions only load once the video itself plays: start it, and sit out any advert.
    const play = () => p.playVideo && p.playVideo();
    play();
    for (let i = 0; i < 240 && advert(); i++) await sleep(250);
    // The player asks for the captions itself (with its token); use that address.
    // If it does not within a few seconds, switch the track off and on again, up to 4 times.
    let url = null;
    for (let attempt = 0; attempt < 4 && !url; attempt++) {
      if (attempt > 0) {
        p.setOption('captions', 'track', {});
        await sleep(600);
        p.loadModule('captions');
      }
      play();
      p.setOption('captions', 'track', want);
      for (let i = 0; i < 40 && !url; i++) {
        await sleep(250);
        url = seen();
        // Nothing new after 2 s: use the address from the last time this video played here.
        if (!url && i >= 8) url = [...known].reverse().find(isIt) || null;
      }
    }
    remember();
    const playing = !p.getPlayerState || p.getPlayerState() === 1;
    p.pauseVideo();
    if (!url) {
      let why = 'Reload the YouTube tab, open a different video there, click the bookmark again and retry.';
      if (advert()) why = 'An advert was still playing in the YouTube tab. Try again when it has finished.';
      else if (!playing) why = 'The video did not start playing: click the YouTube tab, press play once, then retry.';
      return { ...info, error: `The YouTube player did not load the captions in time. ${why}` };
    }
    const u = new URL(url);
    u.searchParams.set('fmt', 'json3');
    const res = await fetch(u.toString(), { credentials: 'include' });
    const text = await res.text();
    if (!res.ok || !text.trim()) return { ...info, error: `YouTube sent no captions (status ${res.status}).` };
    const json = JSON.parse(text);
    const cues = [];
    for (const e of json.events || []) {
      if (!e.segs) continue;
      const t = e.segs.map((s) => s.utf8 || '').join('').replace(/\s+/g, ' ').trim();
      if (!t) continue;
      cues.push({ a: e.tStartMs / 1000, b: (e.tStartMs + (e.dDurationMs || 0)) / 1000, text: t });
    }
    return { ...info, cues, track: { lang: track.languageCode, kind: track.kind === 'asr' ? 'asr' : 'manual' } };
  }

  let busy = false;
  async function onMessage(e) {
    if (e.origin !== OWNTUBE || e.source !== win) return;
    const m = e.data || {};
    if (m.owntube === 'ready') {
      say('connected. Choose what to do in the Owntube window.');
      win.postMessage({ owntube: 'hello', page: location.href }, OWNTUBE);
    } else if (m.owntube === 'fetch' && !busy) {
      busy = true;
      say(`reading captions of “${m.title || m.youtubeId}”…`);
      let out;
      try {
        out = await grab(String(m.youtubeId), Array.isArray(m.languages) && m.languages.length ? m.languages : ['fr']);
      } catch (err) {
        out = { error: String((err && err.message) || err) };
      }
      busy = false;
      win.postMessage({ owntube: 'captions', id: m.id, youtubeId: m.youtubeId, ...out }, OWNTUBE);
    } else if (m.owntube === 'done') {
      say(String(m.text || 'finished.'));
      setTimeout(() => box.remove(), 15000);
    }
  }
  window.addEventListener('message', onMessage);
  window.__owntubeLoops = { win };
  // Tidy up when the helper window is closed.
  const watch = setInterval(() => {
    if (win.closed) {
      clearInterval(watch);
      window.removeEventListener('message', onMessage);
      window.__owntubeLoops = null;
      box.remove();
    }
  }, 1000);
}

/** The bookmark's address (javascript:…) for this Owntube server. */
export function loopBookmarklet(origin = location.origin) {
  return `javascript:${encodeURIComponent(`(${owntubeLoopHelper.toString()})(${JSON.stringify(origin)});void 0`)}`;
}

export { owntubeLoopHelper };
