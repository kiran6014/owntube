// One player interface for three very different sources:
//  - YouTube: official IFrame Player API (privacy-enhanced youtube-nocookie.com host).
//    Never downloads the video; YouTube streams it as usual.
//  - Google Drive: Drive's own /preview embed. Drive offers no API for embedded
//    players, so speed, looping, time and "ended" are not available.
//  - Uploaded file: the browser's <video> element, with optional subtitle tracks.
//
// Every player exposes: controllable, getTime(), seek(t), play(), pause(), toggle(),
// setRate(r), getRate(), rates(), setSubtitles(on), destroy().

import { h } from './ui.js';

const LANGUAGE_CODES = {
  french: 'fr', français: 'fr', francais: 'fr', english: 'en', spanish: 'es', español: 'es', german: 'de', deutsch: 'de',
  italian: 'it', portuguese: 'pt', japanese: 'ja', korean: 'ko', chinese: 'zh', mandarin: 'zh', russian: 'ru', arabic: 'ar',
  hindi: 'hi', telugu: 'te', tamil: 'ta', dutch: 'nl', swedish: 'sv', turkish: 'tr', polish: 'pl', greek: 'el',
};
export function languageCode(language) {
  const l = String(language || '').trim().toLowerCase();
  if (!l) return '';
  if (/^[a-z]{2}(-[a-z]{2})?$/.test(l)) return l.slice(0, 2);
  return LANGUAGE_CODES[l] || '';
}

// ---------- YouTube ----------
let ytApi = null;
export function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!ytApi) {
    ytApi = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        ytApi = null;
        reject(new Error('YouTube did not respond. Check your internet connection or any content blocker.'));
      }, 15000);
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        clearTimeout(timer);
        prev?.();
        resolve(window.YT);
      };
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.onerror = () => {
        clearTimeout(timer);
        ytApi = null;
        reject(new Error('Could not load the YouTube player. Check your internet connection or any content blocker.'));
      };
      document.head.append(s);
    });
  }
  return ytApi;
}

export const YT_ERRORS = {
  2: 'YouTube says this video ID is invalid.',
  5: 'This video can’t be played in the embedded HTML5 player.',
  100: 'This video was removed or made private by its owner.',
  101: 'The owner of this video does not allow it to be played on other sites.',
  150: 'The owner of this video does not allow it to be played on other sites.',
  152: 'This video can’t be embedded.',
  153: 'YouTube blocked playback because the page did not send a referrer. Open Owntube via http://localhost, not a file:// path.',
};

function youTubePlayer(container, video, { onEnded, onError, onReady, subtitles, startAt }) {
  const target = h('div');
  container.append(target);
  let player = null;
  let ready = false;
  let destroyed = false;
  let pendingRate = null;
  const lang = languageCode(video.language);

  loadYouTubeApi()
    .then((YT) => {
      if (destroyed) return;
      player = new YT.Player(target, {
        host: 'https://www.youtube-nocookie.com',
        videoId: video.youtubeId,
        playerVars: {
          playsinline: 1,
          rel: 0,
          autoplay: 1,
          start: Math.floor(startAt ?? video.start ?? 0),
          cc_load_policy: subtitles ? 1 : 0,
          ...(lang ? { cc_lang_pref: lang, hl: lang } : {}),
          origin: window.location.origin,
        },
        events: {
          onReady: () => {
            ready = true;
            if (pendingRate) player.setPlaybackRate(pendingRate);
            if (!subtitles) unloadCaptions();
            onReady?.();
          },
          onStateChange: (e) => {
            if (e.data === YT.PlayerState.ENDED) onEnded?.();
          },
          onError: (e) => onError?.(YT_ERRORS[e.data] || `YouTube could not play this video (error ${e.data}).`, { youtube: true }),
        },
      });
    })
    .catch((err) => onError?.(err.message, { youtube: true }));

  function unloadCaptions() {
    try {
      player.unloadModule('captions');
      player.unloadModule('cc');
    } catch {
      /* not supported */
    }
  }

  return {
    kind: 'youtube',
    controllable: true,
    getTime: () => (ready ? player.getCurrentTime() : 0),
    getDuration: () => (ready ? player.getDuration() : 0),
    seek: (t) => ready && player.seekTo(Math.max(0, t), true),
    play: () => ready && player.playVideo(),
    pause: () => ready && player.pauseVideo(),
    isPaused: () => !ready || player.getPlayerState() !== 1,
    toggle() {
      if (!ready) return;
      if (player.getPlayerState() === 1) player.pauseVideo();
      else player.playVideo();
    },
    setRate(r) {
      pendingRate = r;
      if (ready) player.setPlaybackRate(r);
    },
    getRate: () => (ready ? player.getPlaybackRate() : pendingRate || 1),
    rates: () => (ready ? player.getAvailablePlaybackRates() : [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]),
    // YouTube has no official caption toggle for embeds. loadModule/unloadModule
    // work in practice; the player's own CC button always works too.
    setSubtitles(on) {
      if (!ready) return;
      try {
        if (on) {
          player.loadModule('captions');
          if (lang) player.setOption('captions', 'track', { languageCode: lang });
        } else unloadCaptions();
      } catch {
        /* ignore */
      }
    },
    destroy() {
      destroyed = true;
      try {
        player?.destroy();
      } catch {
        /* ignore */
      }
      container.replaceChildren();
    },
  };
}

/**
 * Reads the video IDs of a public or unlisted YouTube playlist using YouTube's
 * own embedded player (no API key, nothing downloaded). Resolves to an array of IDs.
 */
export async function readYouTubePlaylist(listId) {
  const YT = await loadYouTubeApi();
  return new Promise((resolve, reject) => {
    const holder = h('div', { style: 'position:fixed;left:-10000px;top:0;width:320px;height:180px;', 'aria-hidden': 'true' });
    const target = h('div');
    holder.append(target);
    document.body.append(holder);
    let done = false;
    let poll = null;
    let player = null;
    const finish = (fn, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearInterval(poll);
      try {
        player?.destroy();
      } catch {
        /* ignore */
      }
      holder.remove();
      fn(value);
    };
    const timer = setTimeout(
      () =>
        finish(
          reject,
          new Error('Could not read this playlist. Make sure it is set to Public or Unlisted on YouTube (private playlists can’t be read by other sites).'),
        ),
      20000,
    );
    player = new YT.Player(target, {
      host: 'https://www.youtube-nocookie.com',
      width: 320,
      height: 180,
      playerVars: { listType: 'playlist', list: listId, autoplay: 0, mute: 1, origin: window.location.origin },
      events: {
        onReady: () => {
          let last = -1;
          let stable = 0;
          poll = setInterval(() => {
            const ids = player.getPlaylist?.();
            if (Array.isArray(ids) && ids.length) {
              // wait until the list stops growing
              if (ids.length === last) stable += 1;
              else stable = 0;
              last = ids.length;
              if (stable >= 2) finish(resolve, [...new Set(ids)]);
            }
          }, 400);
        },
      },
    });
  });
}

// ---------- Google Drive ----------
function drivePlayer(container, video) {
  const iframe = h('iframe', {
    src: `https://drive.google.com/file/d/${encodeURIComponent(video.driveId)}/preview`,
    title: video.title,
    allow: 'autoplay; fullscreen; encrypted-media; picture-in-picture',
    allowfullscreen: true,
    referrerpolicy: 'strict-origin-when-cross-origin',
  });
  container.append(iframe);
  const noop = () => {};
  return {
    kind: 'drive',
    controllable: false,
    getTime: () => null,
    getDuration: () => null,
    seek: noop,
    play: noop,
    pause: noop,
    isPaused: () => true,
    toggle: noop,
    setRate: noop,
    getRate: () => 1,
    rates: () => [1],
    setSubtitles: noop,
    destroy: () => container.replaceChildren(),
  };
}

// ---------- Uploaded file ----------
function filePlayer(container, video, { onEnded, onError, onReady, subtitles, subtitleId, startAt }) {
  const el = h('video', {
    controls: true,
    playsInline: true,
    preload: 'metadata',
    autoplay: true,
    src: `/media/uploads/${encodeURIComponent(video.file.storedName)}`,
  });
  for (const s of video.subtitles || []) {
    el.append(
      h('track', {
        kind: 'subtitles',
        label: s.label || 'Subtitles',
        srclang: languageCode(s.lang) || 'und',
        src: `/media/subtitles/${encodeURIComponent(s.storedName)}`,
        dataset: { id: s.id },
      }),
    );
  }
  let activeSub = subtitleId || video.subtitles?.[0]?.id || null;
  const applyTracks = (on) => {
    for (const track of el.textTracks) {
      const id = [...el.querySelectorAll('track')].find((t) => t.track === track)?.dataset.id;
      track.mode = on && id === activeSub ? 'showing' : 'disabled';
    }
  };
  el.addEventListener('loadedmetadata', () => {
    applyTracks(subtitles);
    if (startAt) el.currentTime = startAt;
    onReady?.();
  });
  el.addEventListener('ended', () => onEnded?.());
  el.addEventListener('error', () => {
    const code = el.error?.code;
    const msg =
      code === 4
        ? 'Your browser can’t play this file’s format (some .mov, HEVC or AVI files won’t play in Chrome or Firefox). Convert it to MP4 with H.264 video and AAC audio, then upload it again.'
        : code === 2
          ? 'The video file could not be loaded. Is the Owntube server still running?'
          : 'This video file could not be played. It may be damaged, or it was removed from the data folder.';
    onError?.(msg, {});
  });
  container.append(el);
  return {
    kind: 'upload',
    controllable: true,
    element: el,
    getTime: () => el.currentTime,
    getDuration: () => el.duration,
    seek: (t) => {
      el.currentTime = Math.max(0, t);
    },
    play: () => el.play().catch(() => {}),
    pause: () => el.pause(),
    isPaused: () => el.paused,
    toggle: () => (el.paused ? el.play().catch(() => {}) : el.pause()),
    setRate: (r) => {
      el.playbackRate = r;
    },
    getRate: () => el.playbackRate,
    rates: () => [0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2],
    setSubtitles(on, id) {
      if (id) activeSub = id;
      applyTracks(on);
    },
    destroy() {
      el.pause();
      el.removeAttribute('src');
      el.load();
      container.replaceChildren();
    },
  };
}

export function createPlayer(container, video, options = {}) {
  container.replaceChildren();
  if (video.source === 'youtube') return youTubePlayer(container, video, options);
  if (video.source === 'drive') return drivePlayer(container, video, options);
  return filePlayer(container, video, options);
}
